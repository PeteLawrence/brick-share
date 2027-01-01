import { measureRequest, monitor } from "../../performance.mjs";
import { shortagesByCopy } from "../../shortages.mjs";
import { databaseStatus } from "../../database-status.mjs";
import { browseCatalogue, catalogueFilters } from "../../catalogue.mjs";
import {
  beginImport,
  populate,
  partsFor,
  minifigsFor,
  searchSpares,
} from "../../inventory.mjs";
async function preparePhoto(data) {
  const bytes = Buffer.from(z.string().max(11200000).parse(data), "base64");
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
    check(false, "Choose a valid JPEG, PNG or WebP photo up to 50 megapixels");
  }
  return image.toString("base64");
}
import {
  enabledCodes,
  enabledCopies,
  enabledOffers,
  enabledAlerts,
  enabledKinds,
} from "../../set-types.mjs";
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
  sharing: z.number().int().min(0).max(2),
  notes: text,
  build: z.enum(["Unbuilt", "Building", "Built"]),
});
async function run(req) {
  check(req.headers.get("x-brick") === "1");
  const b = await req.json(),
    a = name.parse(b.action);
  return measureRequest(a, () => dispatch(req, b, a));
}
async function dispatch(req, b, a) {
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
        if (!admin) await consumeInvite(t, b.invite, email, id);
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
    const image = await preparePhoto(b.data);
    await savePhoto(d, me.id, name.parse(b.copy), image);
    return {};
  }
  if (a === "deletePhoto") {
    check(
      await d("photos")
        .where({ id: name.parse(b.id) })
        .whereIn("copy", enabledCopies(d).where({ owner: me.id }))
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
      const offers = await enabledOffers(t("swaps"), t, me.id)
        .where((q) => q.where({ sender: me.id }).orWhere({ recipient: me.id }))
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
        .whereIn("catalog.kind", enabledKinds)
        .where((q) =>
          q.where("copies.owner", me.id).orWhereIn("copies.sharing", [0, 1]),
        )
        .where((q) =>
          visibleCopies(q, me.id, friendIds).orWhereIn(
            "copies.id",
            activityCopies,
          ),
        )
        .select("copies.*", "catalog.*")
        .orderBy("copies.created", "desc");
      const tracked = await shortagesByCopy(
        t,
        items.filter((i) => !i.complete).map((i) => i.id),
      );
      const byId = new Map(items.map((i) => [i.id, i]));
      const canBrowse = (i) =>
        i.owner === me.id ||
        (!i.removed && i.sharing !== 2 && friendIds.includes(i.owner));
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
        .where((q) =>
          q.where("copies.owner", me.id).orWhere("copies.sharing", 1),
        )
        .whereIn("photos.copy", enabledCopies(t))
        .select("photos.id", "photos.copy")
        .orderBy("photos.created", "desc");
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
        notifications: await enabledAlerts(t("notifications"), t)
          .where({ member: me.id })
          .orderBy("created", "desc")
          .orderBy("id", "desc"),
        swaps: offers.filter((s) => s.wanted !== null),
        transfers: offers.filter((s) => s.wanted === null),
        photos,
        admin: !!me.isAdmin,
        management: me.isAdmin ? await adminView(t) : undefined,
        members,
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
            shortages: undefined,
            missingParts: i.complete
              ? undefined
              : (tracked.get(i.id) || []).map(
                  ({ missing, color, num, spare }) => ({
                    missing,
                    color,
                    num,
                    spare,
                  }),
                ),
            notes: owned ? i.notes : undefined,
          };
        }),
        trades: trades.map((r) =>
          participants(r) ? r : { copy: r.copy, status: r.status },
        ),
      };
    });
  }
  if (a === "databasePerformance") {
    check(me.isAdmin && !demo);
    const range = z
      .union([z.literal(15), z.literal(60), z.literal(1440), z.literal(10080)])
      .parse(b.range);
    return monitor(d).report(range);
  }
  if (a === "databaseStatus") {
    check(me.isAdmin && !demo);
    return databaseStatus(d);
  }
  if (a === "catalogueFilters") {
    check(me.isAdmin && !demo);
    return catalogueFilters(
      d,
      z.enum(["sets", "parts", "figures"]).parse(b.kind),
    );
  }
  if (a === "browseCatalogue") {
    check(me.isAdmin && !demo);
    return browseCatalogue(
      d,
      z
        .object({
          kind: z.enum(["sets", "parts", "figures", "colours"]),
          id: name.optional(),
          spareOnly: z.boolean().optional(),
          filters: z
            .object({
              theme: z.string().min(1).max(255),
              year: z.string().regex(/^\d{4}$/),
              minPieces: z.number().int().min(0).max(9999999),
              maxPieces: z.number().int().min(0).max(9999999),
              colour: z.string().regex(/^-?\d+$/),
              relationship: z.enum(["A", "M", "P", "T"]),
              appearances: z.enum(["one", "multiple"]),
            })
            .partial()
            .optional(),
          q: text.max(100).optional(),
          page: z.number().int().min(0).max(100000).optional(),
        })
        .parse(b),
    );
  }
  if (a === "refreshInventory" || a === "inventoryStatus") {
    check(me.isAdmin && !demo);
    if (a === "refreshInventory") {
      const job = await beginImport(d);
      check(job, "An import is already running");
      after(async () => {
        await measureRequest("importJob", () => populate(d, job)).catch(
          console.error,
        );
      });
    }
    const { updated, status, job, started } = await d("imports").first(
      "updated",
      "status",
      "job",
      "started",
    );
    return {
      updated,
      status,
      running: !!job && Date.now() - Number(started) < 3600000,
    };
  }
  if (["parts", "spares", "markPart", "attachAlternate"].includes(a)) {
    const copy = name.parse(b.copy);
    if (a === "attachAlternate") {
      await modify(d, me.id, a, {
        copy,
        key: text.parse(b.key),
        alternate: text.nullable().parse(b.alternate),
      });
      return {};
    }
    if (a === "markPart") {
      await modify(d, me.id, a, {
        copy,
        key: text.parse(b.key),
        quantity: z.number().int().nonnegative().parse(b.quantity),
      });
      return {};
    }
    const item = await d("copies")
      .where({ id: copy, owner: me.id, removed: 0 })
      .whereIn("code", enabledCodes(d))
      .first();
    check(item);
    return a === "parts"
      ? { parts: await partsFor(d, item) }
      : await searchSpares(
          d,
          item,
          text.parse(b.key),
          z
            .object({
              colour: z.enum(["exact", "similar", "ignore"]).optional(),
              prints: z.boolean().optional(),
              moulds: z.boolean().optional(),
              alternates: z.boolean().optional(),
            })
            .parse(b.options ?? {}),
        );
  }
  if (a === "minifigs") {
    const code = name.parse(b.code);
    check(await enabledCodes(d).where({ code }).first());
    return { figures: await minifigsFor(d, code) };
  }
  if (a === "search") {
    const q = text.max(100).parse(b.q).toLowerCase().replace(/^#/, "");
    const query = d("catalog").where({ kind: "LEGO" });
    for (const word of q.split(/\s+/).filter(Boolean)) {
      const pattern = "%" + word.replace(/[!%_]/g, "!$&") + "%";
      query.where((group) => {
        for (const col of ["code", "title", "theme"])
          group.orWhereRaw("lower(??) like ? escape '!'", [col, pattern]);
      });
    }
    if (q)
      query.orderByRaw("case when lower(code) in (?,?) then 0 else 1 end", [
        q,
        q + "-1",
      ]);
    return { results: await query.orderBy("title").limit(60) };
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
    check(!b.manual && !b.manualPhoto, "Choose a LEGO set from the catalogue");
    if (a === "add") {
      await d.transaction(async (t) => {
        const code = name.parse(b.code);
        check(
          await enabledCodes(t).where({ code }).first(),
          "Choose a LEGO set from the catalogue",
        );
        await t("copies").insert({
          id: uid(),
          owner: me.id,
          code,
          ...b.fields,
          complete: 1,
          missing: "",
          shortages: "[]",
          created: Date.now(),
        });
      });
      return {};
    }
  }
  check(
    [
      "edit",
      "remove",
      "request",
      "lend",
      "cancel",
      "decline",
      "accept",
      "handover",
      "remind",
      "return",
    ].includes(a),
    "Unknown action",
  );
  await modify(d, me.id, a, {
    copy: name.parse(b.copy),
    trade: text.parse(b.trade || ""),
    borrower: text.parse(b.borrower || ""),
    message: text.parse(b.message || ""),
    fields: b.fields,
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
  return measureRequest("photo", () => photoResponse(req));
}
async function photoResponse(req) {
  const { me, d } = await session();
  if (!me) return new Response(null, { status: 401 });
  const friends = await connections(d, me.id);
  const row = await visibleCopies(
    d("photos").join("copies", "photos.copy", "copies.id"),
    me.id,
    friends.filter((f) => f.accepted).map((f) => f.id),
  )
    .where((q) => q.where("copies.owner", me.id).orWhere("copies.sharing", 1))
    .whereIn("photos.copy", enabledCopies(d))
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
