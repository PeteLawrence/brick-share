import {
  changeFriend,
  connections,
  visibleCopies,
} from "../../friendships.mjs";
import { after } from "next/server";
import {
  address,
  manage,
  adminActions,
  forgot,
  reset,
  consumeInvite,
  adminView,
} from "../../accounts.mjs";
import { mailEnabled } from "../../mail.mjs";
import { markSeen } from "../../notifications.mjs";
import { digits, validBarcode } from "../../barcode.mjs";
import { lookup, coverAllowed } from "../../lookup.mjs";
import sharp from "sharp";
import { cookies } from "next/headers";
import { z } from "zod";
import {
  database,
  uid,
  demo,
  digest,
  valid,
  hash,
  modify,
  exchange,
  savePhoto,
  check,
} from "../../db.mjs";
import { passkey } from "../../passkeys.mjs";
const rates = (globalThis.brickRates ??= new Map());
function limit(key, n) {
  const minute = Math.floor(Date.now() / 60000);
  for (const [k, r] of rates) if (r.minute !== minute) rates.delete(k);
  const count = (rates.get(key)?.count || 0) + 1;
  rates.set(key, { count, minute });
  check(count <= n, "Please try again in a minute");
}
const text = z.string().trim().max(1500),
  name = text.max(50).min(1),
  pass = z.string().min(10, "Use at least 10 characters").max(150);
const fields = z.object({
  sharing: z.number().int().min(0).max(1),
  complete: z.number().int().min(0).max(1),
  missing: text,
  notes: text,
  build: z.enum(["Unbuilt", "Building", "Built"]),
});
const manualEntry = z
  .object({
    title: text.max(140).min(1, "Enter a name"),
    kind: name.refine(
      (v) => v.toLowerCase() !== "lego",
      "Use the LEGO catalogue to add a LEGO set",
    ),
    brand: text.max(80),
    barcode: text
      .default("")
      .transform(digits)
      .refine(
        (v) => !v || validBarcode(v),
        "Check the barcode digits and check digit",
      ),
    description: text.default(""),
    product: text.max(60),
    theme: text.max(80),
    pieces: z.number().int().min(1).max(99999999).nullable(),
    age: z.number().int().min(1).max(99).nullable(),
    launch: z.union([
      z.literal(""),
      z.string().regex(/^\d{4}$/, "Enter a four-digit year"),
    ]),
  })
  .transform((row) => ({
    ...row,
    image: row.kind === "Puzzle" ? "/puzzle.svg" : "/kit.svg",
  }));
const key = process.env.REBRICKABLE_API_KEY;
async function remote(d, q) {
  try {
    let path = "sets/?page_size=30&search=" + encodeURIComponent(q);
    if (/^\d+(-\d+)?$/.test(q))
      path = "sets/" + q + (q.includes("-") ? "" : "-1") + "/";
    const res = await fetch("https://rebrickable.com/api/v3/lego/" + path, {
      headers: { Authorization: "key " + key },
      signal: AbortSignal.timeout(7000),
      cache: "no-store",
    });
    if (res.status === 404) return {};
    if (!res.ok) throw Error();
    const data = await res.json();
    if (!globalThis.themeNames) {
      const themes = await fetch(
        "https://rebrickable.com/api/v3/lego/themes/?page_size=1000",
        {
          headers: { Authorization: "key " + key },
          signal: AbortSignal.timeout(4500),
        },
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (themes)
        globalThis.themeNames = new Map(
          themes.results.map((x) => [x.id, x.name]),
        );
    }
    const list = (data.results || [data]).map((x) => ({
      code: x.set_num,
      title: x.name,
      theme: globalThis.themeNames?.get(x.theme_id) || "LEGO",
      pieces: x.num_parts,
      launch: String(x.year),
      age: null,
      image: x.set_img_url || "",
    }));
    if (list.length)
      await d("catalog").insert(list).onConflict("code").ignore();
    return { codes: list.map((x) => x.code) };
  } catch {
    return { warning: "Live catalogue unavailable. Showing cached matches." };
  }
}
async function run(req) {
  check(req.headers.get("x-brick") === "1");
  const b = await req.json(),
    a = name.parse(b.action);
  const { jar, cookie, token, d, me } = await session();
  async function login(member) {
    const value = uid() + uid();
    await d("sessions")
      .where("expires", "<", Date.now())
      .orWhere({ token })
      .del();
    await d("sessions").insert({
      member,
      token: digest(value),
      expires: Date.now() + 2592000000,
    });
    jar.set(cookie, value, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.SECURE_COOKIE === "1",
      maxAge: 2592000,
      path: "/",
    });
  }
  if (["addPasskey", "passkeyLogin", "removePasskey"].includes(a)) {
    check(!demo);
    limit(a, a === "addPasskey" ? 20 : 60);
    return passkey(
      { d, me, token, jar, origin: req.headers.get("origin"), login },
      b,
    );
  }
  if (a === "logout") {
    await d("sessions").where({ token }).del();
    jar.set(cookie, "out");
    return {};
  }
  if (a === "demo" && demo) {
    check(/^m[0-3]$/.test(name.parse(b.id)));
    await login(b.id);
    return {};
  }
  if (a === "forgot") {
    check(
      !demo && mailEnabled(),
      "Contact your group administrator for a password reset",
    );
    const email = address.parse(b.email);
    limit("recovery", 15);
    limit("forgot:" + email, 2);
    after(async () => {
      try {
        await forgot(d, email);
      } catch {
        console.error("Password recovery email delivery failed");
      }
    });
    return {};
  }
  if (a === "reset") {
    check(!demo);
    limit("reset", 20);
    await reset(d, b.secret, pass.parse(b.password));
    await d("sessions").where({ token }).del();
    jar.set(cookie, "out");
    return {};
  }
  if (a === "login" || a === "register") {
    check(!demo);
    limit("login", 30);
    const email = address.parse(b.email),
      password = pass.parse(b.password);
    limit(email, 8);
    if (a === "login") {
      const user = await d("members").where({ email, disabled: 0 }).first();
      check(
        await valid(password, user?.password),
        "Incorrect email or password",
      );
      await login(user.id);
    } else {
      const id = uid(),
        passwordHash = await hash(password);
      await d.transaction(async (t) => {
        const admin = !(await t("members").first());
        if (!admin) await consumeInvite(t, b.invite, email);
        check(
          !(await t("members").where({ email }).first()),
          "Email already in use",
        );
        await t("members").insert({
          id,
          name: name.parse(b.name),
          email,
          password: passwordHash,
          isAdmin: +admin,
          role: admin ? "admin" : null,
        });
      });
      await login(id);
    }
    return {};
  }
  if (!me && a === "state") {
    if (demo && !jar.has(cookie)) {
      await login("m0");
      return { retry: true };
    }
    return {
      setup: !(await d("members").first()),
      demo,
      mailReady: mailEnabled(),
    };
  }
  check(me, "Please sign in again");
  if (a === "upload") {
    limit("photo-" + me.id, 20);
    const bytes = Buffer.from(z.string().max(11200000).parse(b.data), "base64");
    check(bytes.length <= 8388608, "Use a photo under 8 MB");
    let image;
    try {
      const source = sharp(bytes, { limitInputPixels: 50000000 });
      check(["jpeg", "png", "webp"].includes((await source.metadata()).format));
      image = await source
        .rotate()
        .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
    } catch {
      check(
        false,
        "Choose a valid JPEG, PNG or WebP photo up to 50 megapixels",
      );
    }
    await savePhoto(d, me.id, name.parse(b.copy), image.toString("base64"));
    return {};
  }
  if (a === "deletePhoto") {
    check(
      await d("photos")
        .where({ id: name.parse(b.id) })
        .whereIn("copy", d("copies").where({ owner: me.id }).select("id"))
        .del(),
    );
    return {};
  }
  if (["transfer", "propose", "approve", "withdraw", "reject"].includes(a)) {
    await exchange(
      d,
      me.id,
      a,
      a === "transfer"
        ? {
            offered: name.parse(b.copy),
            recipient: name.parse(b.recipient),
            wanted: null,
            message: text.parse(b.message || ""),
          }
        : a === "propose"
          ? {
              offered: name.parse(b.offered),
              wanted: name.parse(b.wanted),
              message: text.parse(b.message || ""),
            }
          : { id: name.parse(b.id) },
    );
    return {};
  }
  if (a === "emailPreference") {
    const enabled = z.boolean().parse(b.enabled);
    await d.transaction(async (t) => {
      await t("members").where({ id: me.id }).update({ emailAlerts: +enabled });
      if (!enabled)
        await t("notifications")
          .where({ member: me.id, delivery: "queued" })
          .update({ delivery: "skipped" });
    });
    return {};
  }
  if (a === "read") {
    const ids = z.array(name).parse(b.ids);
    await markSeen(d, me.id, ids, z.boolean().parse(b.seen));
    return {};
  }
  if (
    ["friendRequest", "friendAccept", "friendDismiss", "friendRemove"].includes(
      a,
    )
  ) {
    limit("friends:" + me.id, 20);
    await changeFriend(d, me.id, name.parse(b.id), a);
    return {};
  }
  if (a === "state") {
    return d.transaction(async (t) => {
      const friends = await connections(t, me.id);
      const friendIds = friends.filter((f) => f.accepted).map((f) => f.id);
      const offers = await t("swaps")
        .where({ sender: me.id })
        .orWhere({ recipient: me.id })
        .orderBy("updated", "desc");
      const borrowed = await t("trades").where({ borrower: me.id });
      const activityCopies = [
        ...new Set([
          ...borrowed.map((r) => r.copy),
          ...offers.flatMap((r) => [r.offered, r.wanted].filter(Boolean)),
        ]),
      ];
      const items = await t("copies")
        .join("catalog", "catalog.code", "copies.code")
        .where((q) =>
          visibleCopies(q, me.id, friendIds).orWhereIn(
            "copies.id",
            activityCopies,
          ),
        )
        .select("copies.*", "catalog.*")
        .orderBy("copies.created", "desc");
      const byId = new Map(items.map((i) => [i.id, i]));
      const canBrowse = (i) =>
        i.owner === me.id ||
        (!i.removed && i.sharing && friendIds.includes(i.owner));
      const trades = await t("trades")
        .whereIn("copy", [...byId.keys()])
        .where((q) =>
          q
            .where({ borrower: me.id })
            .orWhereIn("copy", t("copies").where({ owner: me.id }).select("id"))
            .orWhere((active) =>
              active.whereIn("status", ["Reserved", "Lent"]).whereIn(
                "copy",
                items.filter(canBrowse).map((i) => i.id),
              ),
            ),
        )
        .orderBy("updated", "desc");
      const participants = (r) =>
        r.borrower === me.id || byId.get(r.copy).owner === me.id;
      const memberIds = new Set([
        me.id,
        ...friends.map((f) => f.id),
        ...items.map((i) => i.owner),
        ...trades.filter(participants).map((r) => r.borrower),
        ...offers.flatMap((r) => [r.sender, r.recipient]),
      ]);
      const members = await t("members")
        .whereIn("id", [...memberIds])
        .select("id", "name", "disabled");
      const photos = await visibleCopies(
        t("photos").join("copies", "photos.copy", "copies.id"),
        me.id,
        friendIds,
      )
        .select("photos.id", "photos.copy")
        .orderBy("photos.created", "desc");
      const covers = new Map([...photos].reverse().map((p) => [p.copy, p.id]));
      return {
        me: me.id,
        passkeys: demo
          ? []
          : await t("passkeys")
              .where({ member: me.id })
              .select("id", "created")
              .orderBy("created", "desc"),
        friends,
        mailReady: mailEnabled(),
        emailAlerts: !!me.emailAlerts,
        notifications: await t("notifications")
          .where({ member: me.id })
          .orderBy("created", "desc")
          .orderBy("id", "desc"),
        swaps: offers.filter((s) => s.wanted !== null),
        transfers: offers.filter((s) => s.wanted === null),
        photos,
        admin: !!me.isAdmin,
        management: me.isAdmin ? await adminView(t) : undefined,
        members,
        live: !!key,
        demo,
        demoMembers: demo ? await t("members").select("id", "name") : undefined,
        items: items.map((i) => {
          const owned = i.owner === me.id;
          if (!canBrowse(i))
            return {
              id: i.id,
              owner: i.owner,
              title: i.title,
              activityOnly: true,
            };
          return {
            ...i,
            image:
              i.kind !== "LEGO" && covers.has(i.id)
                ? "/api?photo=" + covers.get(i.id)
                : i.image,
            cover: i.barcode && i.image?.startsWith("https://") ? i.image : "",
            notes: owned ? i.notes : undefined,
          };
        }),
        trades: trades.map((r) =>
          participants(r) ? r : { copy: r.copy, status: r.status },
        ),
      };
    });
  }
  if (a === "barcode") {
    const barcode = digits(text.max(32).parse(b.barcode));
    check(validBarcode(barcode), "Check the barcode number");
    const friends = await connections(d, me.id);
    return lookup(d, barcode, limit, fetch, (q) =>
      visibleCopies(
        q,
        me.id,
        friends.filter((f) => f.accepted).map((f) => f.id),
      ),
    );
  }
  if (a === "search") {
    const q = text.max(100).parse(b.q).toLowerCase().replace(/^#/, "");
    let result = {};
    if (key && q.length >= 2) {
      limit("remote", 40);
      result = await remote(d, q);
    }
    const matches = (await d("catalog").where({ kind: "LEGO" })).filter(
      (x) =>
        result.codes?.includes(x.code) ||
        q
          .split(/\s+/)
          .every((w) =>
            (x.code + " " + x.title + " " + x.theme).toLowerCase().includes(w),
          ),
    );
    return { results: matches.slice(0, 60), warning: result.warning };
  }
  if (a === "metadata") {
    check(me.isAdmin);
    const meta = z
      .object({
        theme: name,
        age: z.coerce.number().int().min(1).max(99).nullable(),
        launch: z.union([z.iso.date(), z.string().regex(/^\d{4}$/)]),
      })
      .parse(b);
    await d("catalog")
      .where({ code: name.parse(b.code), kind: "LEGO" })
      .update(meta);
    return {};
  }
  if (a === "profile") {
    const edit = { name: name.parse(b.name) };
    if (b.password && !demo) {
      limit("password", 10);
      check(
        await valid(z.string().max(150).parse(b.old), me.password),
        "Incorrect password",
      );
      edit.password = await hash(pass.parse(b.password));
      await d("passwordLinks").where({ member: me.id }).del();
      await d("sessions").where({ member: me.id }).whereNot({ token }).del();
    }
    await d("members").where({ id: me.id }).update(edit);
    return {};
  }
  if (adminActions.includes(a)) {
    limit("management:" + me.id, 30);
    return manage(d, me, a, b);
  }
  if (a === "edit" || a === "add") {
    b.fields = fields.parse(b.fields);
    if (b.fields.complete) b.fields.missing = "";
    const cover = b.manual?.cover;
    b.manual = b.manual ? manualEntry.parse(b.manual) : null;
    if (
      b.manual &&
      typeof cover === "string" &&
      cover.length <= 2048 &&
      (await coverAllowed(d, b.manual.barcode, cover))
    )
      b.manual.image = cover;
    if (a === "add") {
      await d.transaction(async (t) => {
        const code = b.manual ? uid() : name.parse(b.code);
        if (b.manual) await t("catalog").insert({ code, ...b.manual });
        else check(await t("catalog").where({ code, kind: "LEGO" }).first());
        await t("copies").insert({
          id: uid(),
          owner: me.id,
          code,
          ...b.fields,
          created: Date.now(),
        });
      });
      return {};
    }
  }
  await modify(d, me.id, a, {
    copy: name.parse(b.copy),
    trade: text.parse(b.trade || ""),
    borrower: text.parse(b.borrower || ""),
    message: text.parse(b.message || ""),
    fields: b.fields,
    manual: a === "edit" ? b.manual : null,
  });
  return {};
}
export async function POST(req) {
  try {
    return Response.json(await run(req));
  } catch (e) {
    if (e instanceof z.ZodError)
      return Response.json({ error: e.issues[0].message }, { status: 400 });
    if (e.cause !== "public") console.error(e);
    return Response.json(
      {
        error:
          e.cause === "public"
            ? e.message
            : "Unable to save. Refresh and try again.",
      },
      { status: 400 },
    );
  }
}

async function session() {
  const jar = await cookies(),
    cookie = demo ? "demo" : "brick";
  const token = digest(jar.get(cookie)?.value || "");
  const d = await database();
  const me = await d("sessions")
    .join("members", "members.id", "sessions.member")
    .where({ token, disabled: 0 })
    .where("expires", ">", Date.now())
    .first();
  return { jar, cookie, token, d, me };
}
export async function GET(req) {
  const { me, d } = await session();
  if (!me) return new Response(null, { status: 401 });
  const friends = await connections(d, me.id);
  const row = await visibleCopies(
    d("photos").join("copies", "photos.copy", "copies.id"),
    me.id,
    friends.filter((f) => f.accepted).map((f) => f.id),
  )
    .where({ "photos.id": new URL(req.url).searchParams.get("photo") || "" })
    .select("content")
    .first();
  if (!row) return new Response(null, { status: 404 });
  return new Response(Buffer.from(row.content, "base64"), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, no-store",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
