import { installInventory, partsFor, alternativesFor } from "./inventory.mjs";
import { enabledCodes, enabledCopies } from "./set-types.mjs";
import { installFriends, requireFriend } from "./friendships.mjs";
import { installInbox, changeStatus, record } from "./notifications.mjs";
import knex from "knex";
import { mkdirSync } from "node:fs";
import {
  randomUUID,
  randomBytes,
  scrypt,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
import { starter } from "./catalog.mjs";
export const uid = randomUUID,
  demo = process.env.BRICK_DEMO === "1";
export const digest = (s) => createHash("sha256").update(s).digest("hex");
export async function hash(password, salt = randomBytes(16).toString("hex")) {
  return (
    salt +
    ":" +
    (
      await promisify(scrypt)(password, salt, 64, {
        N: 32768,
        maxmem: 67108864,
      })
    ).toString("hex")
  );
}
export async function valid(password, stored) {
  const h = await hash(password, stored?.split(":")[0]);
  return !!stored && timingSafeEqual(Buffer.from(h), Buffer.from(stored));
}
export function connect(provider, url) {
  const client = {
    sqlite: "better-sqlite3",
    mysql: "mysql2",
    postgresql: "pg",
  }[provider];
  if (!client) throw Error("Unknown DATABASE_PROVIDER");
  if (provider === "sqlite") {
    mkdirSync("data", { recursive: true });
    return knex({
      client,
      connection: {
        filename: (url || "data/brickshare.db").replace(/^file:/, ""),
      },
      useNullAsDefault: true,
      pool: { min: 1, max: 1 },
    });
  }
  if (!url) throw Error("Missing DATABASE_URL");
  return knex({ client, connection: url });
}
export const tables = [
  "members",
  "friendships",
  "catalog",
  "copies",
  "trades",
  "invites",
  "passwordLinks",
  "sessions",
  "passkeys",
  "photos",
  "swaps",
  "notifications",
  "mailSuppressions",
];
export async function clearConditionNotes(d) {
  // Only structured shortages can establish that a copy is incomplete.
  await d("copies")
    .whereNull("shortages")
    .update({ missing: "", complete: 1, shortages: "[]" });
}

export async function init(d, seed = false) {
  if (!(await d.schema.hasTable("members"))) {
    await d.schema
      .createTable("members", (t) => {
        t.string("id").primary();
        t.string("name");
        t.string("email").unique();
        t.string("password");
        t.string("role").unique();
        t.integer("disabled").defaultTo(0);
      })
      .createTable("catalog", (t) => {
        t.string("code").primary();
        t.text("title");
        t.string("theme");
        t.integer("pieces");
        t.string("launch");
        t.integer("age");
        t.text("image");
      })
      .createTable("copies", (t) => {
        t.string("id").primary();
        t.string("owner");
        t.string("code");
        t.string("build");
        t.integer("sharing");
        t.integer("complete");
        t.text("missing");
        t.text("notes");
        t.bigInteger("created");
        t.integer("revision").defaultTo(0);
        t.integer("removed").defaultTo(0);
      })
      .createTable("trades", (t) => {
        for (const k of ["id", "copy", "borrower", "status"]) t.string(k);
        t.primary(["id"]);
        t.text("message");
        t.bigInteger("updated");
        t.bigInteger("lent");
        t.index(["copy", "status"]);
      })
      .createTable("invites", (t) => {
        t.string("token").primary();
        t.bigInteger("expires");
      })
      .createTable("sessions", (t) => {
        t.string("token").primary();
        t.string("member");
        t.bigInteger("expires");
      });
  }
  // Older catalogues predate kind. Keep type-specific metadata intact on upgrade.
  for (const field of ["kind", "brand", "product", "barcode"]) {
    if (!(await d.schema.hasColumn("catalog", field)))
      await d.schema.alterTable("catalog", (t) =>
        t
          .string(field)
          .notNullable()
          .defaultTo(field === "kind" ? "LEGO" : ""),
      );
  }
  if (!(await d.schema.hasColumn("catalog", "description")))
    await d.schema.alterTable("catalog", (t) => t.text("description"));
  if (!(await d.schema.hasTable("photos")))
    await d.schema.createTable("photos", (t) => {
      t.string("id").primary();
      t.string("copy").index();
      t.text("content", "mediumtext");
      t.bigInteger("created");
    });
  if (!(await d.schema.hasTable("swaps")))
    await d.schema.createTable("swaps", (t) => {
      t.string("id").primary();
      for (const k of ["sender", "recipient", "offered", "wanted", "status"])
        t.string(k).index();
      t.text("message");
      t.bigInteger("updated");
    });
  await installInventory(d);
  await clearConditionNotes(d);
  await installFriends(d);
  await d("catalog").insert(starter).onConflict("code").ignore();
  if (seed && !(await d("members").first()))
    await d.transaction(async (t) => {
      await t("members").insert(
        ["Alex Morgan", "Jamie Chen", "Sam Rivera", "Mia Patel"].map(
          (name, i) => ({
            id: "m" + i,
            name,
            email: "member" + i + "@example.invalid",
            role: i ? null : "admin",
          }),
        ),
      );
      for (let i = 0; i < 4; i++)
        for (let j = i + 1; j < 4; j++)
          await t("friendships").insert({
            first: "m" + i,
            second: "m" + j,
            sender: "m" + i,
            accepted: 1,
          });
      for (let i = 0; i < 27; i++)
        await t("copies").insert({
          id: "c" + i,
          owner: "m" + (i < 12 ? 0 : 1 + (i % 3)),
          code: starter[i].code,
          build: [
            "Built",
            "Built",
            "Building",
            "Unbuilt",
            "Built",
            "Building",
            "Built",
            "Built",
            "Unbuilt",
          ][i % 9],
          sharing: +![1, 6, 8, 11, 14].includes(i),
          complete: 1,
          missing: "",
          shortages: "[]",
          notes: "",
          created: Date.now() - i * 10000,
        });
      await t("trades").insert(
        [
          ["c3", "m1", "Lent"],
          ["c0", "m2", "Pending"],
          ["c4", "m3", "Pending"],
          ["c13", "m0", "Lent"],
        ].map(([copy, borrower, status]) => ({
          copy,
          borrower,
          status,
          id: uid(),
          message:
            status === "Pending" ? "Could I borrow this for the weekend?" : "",
          updated: Date.now(),
          lent: status === "Lent" ? Date.now() : null,
        })),
      );
    });
  // Preserve the unique first-registration marker. Access is managed independently.
  if (!(await d.schema.hasColumn("members", "isAdmin"))) {
    await d.schema.alterTable("members", (t) =>
      t.integer("isAdmin").notNullable().defaultTo(0),
    );
    await d("members").where({ role: "admin" }).update({ isAdmin: 1 });
  }
  if (!(await d.schema.hasTable("passwordLinks")))
    await d.schema.createTable("passwordLinks", (t) => {
      t.string("token").primary();
      t.string("member").unique();
      t.bigInteger("expires");
    });
  if (!(await d.schema.hasColumn("invites", "inviter")))
    await d.schema.alterTable("invites", (t) => t.string("inviter"));
  if (!(await d.schema.hasColumn("invites", "ref")))
    await d.schema.alterTable("invites", (t) => {
      t.string("ref");
      t.string("email");
    });
  for (const row of await d("invites").whereNull("ref"))
    await d("invites").where({ token: row.token }).update({ ref: uid() });
  if (!(await d.schema.hasTable("passkeys")))
    await d.schema.createTable("passkeys", (t) => {
      t.string("id", 64).primary();
      t.string("member").notNullable().index();
      t.text("credential").notNullable();
      t.text("publicKey").notNullable();
      t.bigInteger("counter").notNullable();
      t.bigInteger("created").notNullable();
    });
  await installInbox(d);
  if (!(await d.schema.hasTable("mailSuppressions")))
    await d.schema.createTable("mailSuppressions", (t) => {
      t.string("email").primary();
      t.string("reason").notNullable();
      t.bigInteger("created").notNullable();
    });
  return d;
}
export function database() {
  return (globalThis.brickDB ??= init(
    demo
      ? connect("sqlite", "data/demo.db")
      : connect(
          process.env.DATABASE_PROVIDER || "sqlite",
          process.env.DATABASE_URL,
        ),
    demo,
  ));
}
export function check(ok, message = "Action unavailable") {
  if (!ok) throw new Error(message, { cause: "public" });
}
export async function modify(d, me, a, b) {
  return d.transaction(async (t) => {
    // Serialize edits, reservations and handovers per physical copy before reading state.
    const changed = await t("copies")
      .whereIn("code", enabledCodes(t))
      .where({ id: b.copy, removed: 0 })
      .increment("revision");
    check(changed, "Set no longer available");
    const item = await t("copies").where({ id: b.copy }).first();
    const owner = me === item.owner;
    if (a === "markPart" || a === "attachAlternate") {
      check(owner);
      const parts = await partsFor(t, item);
      const part = parts.find((p) => p.key === b.key);
      if (a === "attachAlternate") {
        check(part?.missing, "This part is no longer missing");
        if (b.alternate === null) delete part.alternate;
        else {
          const candidates = await alternativesFor(t, part, {
            colour: "ignore",
            prints: true,
            moulds: true,
            alternates: true,
          });
          const choice = candidates?.get(b.alternate);
          check(choice?.reasons.length, "Choose a valid alternate");
          part.alternate = choice;
        }
        await t("copies")
          .where({ id: item.id })
          .update({
            shortages: JSON.stringify(parts.filter((p) => p.missing)),
          });
        return;
      }
      check(
        part &&
          Number.isInteger(b.quantity) &&
          b.quantity >= 0 &&
          b.quantity <= part.qty,
        "Check the available quantity",
      );
      part.missing = b.quantity;
      const missing = parts.filter((p) => p.missing);
      await closeOffers(t, [item.id], me);
      await t("copies")
        .where({ id: item.id })
        .update({
          shortages: JSON.stringify(missing),
          complete: +!missing.length,
          missing: missing
            .map(
              (p) =>
                p.missing +
                " × " +
                p.color +
                " " +
                p.num +
                (p.spare ? " (spare)" : ""),
            )
            .join(", ")
            .slice(0, 4000),
        });
      return;
    }
    const trades = t("trades").where({ copy: item.id });
    const active = await trades
      .clone()
      .whereIn("status", ["Reserved", "Lent"])
      .first();
    const pending = () => trades.clone().where({ status: "Pending" });
    const now = Date.now();
    const update = (query, status) => changeStatus(t, query, status, me, now);
    if (["edit", "remove"].includes(a)) await closeOffers(t, [item.id], me);
    if (a === "edit" || a === "remove") {
      check(owner);
      check(
        !active || (a === "edit" && b.fields.sharing === item.sharing),
        "Finish the reservation or loan first",
      );
      if (a === "remove") await t("photos").where({ copy: item.id }).del();
      if (a === "remove" || b.fields.sharing !== 1)
        await update(pending(), "Declined");
      return t("copies")
        .where({ id: item.id })
        .update(a === "remove" ? { removed: 1 } : b.fields);
    }
    if (a === "request" || a === "lend") {
      const borrower = a === "request" ? me : b.borrower;
      check(
        !active && borrower !== item.owner && item.sharing === 1,
        "Set unavailable for sharing",
      );
      if (a === "lend") check(owner);
      await requireFriend(t, item.owner, borrower);
      if (a === "lend") {
        await closeOffers(t, [item.id], me);
        await update(pending(), "Declined");
      } else
        check(
          !(await pending().where({ borrower }).first()),
          "Already requested",
        );
      const trade = {
        id: uid(),
        copy: item.id,
        borrower,
        status: a === "request" ? "Pending" : "Lent",
        message: b.message,
        updated: now,
        lent: a === "lend" ? now : null,
      };
      await t("trades").insert(trade);
      return record(t, trade, me);
    }
    const row = trades.clone().where({ id: b.trade });
    const r = await row.clone().first();
    check(r);
    const isPending = r.status === "Pending",
      reserved = r.status === "Reserved";
    if (
      a === "cancel" &&
      (isPending || reserved) &&
      (me === r.borrower || (owner && reserved))
    )
      return update(row, "Cancelled");
    check(owner);
    if (a === "decline" && isPending) return update(row, "Declined");
    if (a === "accept" && isPending && !active && item.sharing === 1) {
      await requireFriend(t, me, r.borrower);
      await closeOffers(t, [item.id], me);
      await update(row, "Reserved");
      return update(pending(), "Declined");
    }
    if (a === "handover" && reserved) return update(row, "Lent");
    if (a === "remind" && r.status === "Lent") {
      const recent = await t("notifications")
        .where({ activity: r.id, event: "Reminder" })
        .where("created", ">", now - 86400000)
        .first();
      check(!recent, "A reminder has already been sent in the last 24 hours");
      return record(t, { ...r, status: "Reminder", updated: now }, me);
    }
    if (a === "return" && r.status === "Lent") return update(row, "Returned");
    check(false, "This request has already changed");
  });
}

function closeOffers(t, ids, actor) {
  return changeStatus(
    t,
    t("swaps")
      .where({ status: "Pending" })
      .where((q) => q.whereIn("offered", ids).orWhereIn("wanted", ids)),
    "Expired",
    actor,
  );
}
export async function exchange(d, me, action, input) {
  const proposal = action === "propose" || action === "transfer";
  const s = proposal ? input : await d("swaps").where({ id: input.id }).first();
  check(s && s.offered !== s.wanted, "Invalid exchange");
  return d.transaction(async (t) => {
    const now = Date.now();
    const ids = [s.offered, s.wanted].filter(Boolean);
    check(
      (await enabledCopies(t).whereIn("id", ids)).length === ids.length,
      "One of the sets is unavailable",
    );
    if (action === "withdraw" || action === "reject") {
      check(me === (action === "withdraw" ? s.sender : s.recipient));
      check(
        await t("swaps")
          .where({ id: s.id, status: "Pending" })
          .update({
            status: action === "withdraw" ? "Withdrawn" : "Declined",
            updated: now,
          }),
        "Offer already closed",
      );
      return record(
        t,
        {
          ...s,
          status: action === "withdraw" ? "Withdrawn" : "Declined",
          updated: now,
        },
        me,
      );
    }
    // A null wanted copy represents a one-way transfer initiated by the owner.
    const transfer = s.wanted === null;
    ids.sort();
    // Lock in stable order before checking either copy, even for reciprocal offers.
    for (const id of ids)
      check(
        await t("copies")
          .where({ id, removed: 0, ...(transfer ? {} : { sharing: 1 }) })
          .whereNot("sharing", 2)
          .increment("revision"),
        "One of the sets is unavailable",
      );
    const copies = await t("copies").whereIn("id", ids);
    const from = copies.find((c) => c.id === s.offered),
      to = copies.find((c) => c.id === s.wanted);
    const recipient = transfer ? s.recipient : to?.owner;
    check(
      from && recipient && recipient !== from.owner,
      "Choose another member",
    );
    if (proposal) check(from.owner === me);
    await requireFriend(t, from.owner, recipient);
    check(
      (
        await t("members")
          .whereIn("id", [from.owner, recipient])
          .where({ disabled: 0 })
      ).length === 2,
    );
    check(
      !(await t("trades")
        .whereIn("copy", ids)
        .whereIn("status", ["Lent", "Reserved"])
        .first()),
      "Finish the loan or reservation first",
    );
    if (proposal) {
      if (transfer) {
        check(
          !(await t("swaps")
            .where({ offered: from.id, status: "Pending" })
            .whereNull("wanted")
            .first()),
          "A transfer is already pending",
        );
      } else
        check(
          !(await t("swaps")
            .where({ status: "Pending" })
            .whereIn("offered", ids)
            .whereIn("wanted", ids)
            .first()),
          "This exchange is already pending",
        );
      const offer = {
        id: uid(),
        sender: me,
        recipient,
        offered: from.id,
        wanted: transfer ? null : to.id,
        message: s.message,
        status: "Pending",
        updated: now,
      };
      await t("swaps").insert(offer);
      return record(t, offer, me);
    }
    check(
      action === "approve" &&
        s.recipient === me &&
        recipient === me &&
        from.owner === s.sender,
    );
    check(
      await t("swaps")
        .where({ id: s.id, status: "Pending" })
        .update({ status: "Completed", updated: now }),
      "Offer already closed",
    );
    await record(t, { ...s, status: "Completed", updated: now }, me);
    await closeOffers(t, ids, me);
    await changeStatus(
      t,
      t("trades").whereIn("copy", ids).where({ status: "Pending" }),
      "Declined",
      me,
      now,
    );
    // Preserve prior ownership records for loan history and private photos.
    await t("copies").whereIn("id", ids).update({ removed: 1 });
    for (const { code, build, complete, missing, shortages, owner } of copies) {
      await t("copies").insert({
        id: uid(),
        owner: owner === me ? s.sender : me,
        code,
        build,
        complete,
        missing,
        shortages,
        notes: "",
        sharing: 0,
        created: now,
      });
    }
  });
}
export async function savePhoto(d, me, copy, content) {
  return d.transaction(async (t) => {
    check(
      await t("copies")
        .whereIn("code", enabledCodes(t))
        .where({ id: copy, owner: me, removed: 0 })
        .increment("revision"),
    );
    check(
      (await t("photos").where({ copy }).select("id")).length < 8,
      "Limit of eight photos per copy",
    );
    await t("photos").insert({ id: uid(), copy, content, created: Date.now() });
  });
}
