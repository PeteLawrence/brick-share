import { mailEnabled } from "./mail.mjs";
import { randomUUID } from "node:crypto";

export async function installInbox(d) {
  if (!(await d.schema.hasColumn("members", "emailAlerts")))
    await d.schema.alterTable("members", (t) =>
      t.integer("emailAlerts").notNullable().defaultTo(1),
    );
  if (!(await d.schema.hasTable("notifications"))) {
    await d.schema.createTable("notifications", (t) => {
      t.string("id").primary();
      t.string("member").notNullable();
      t.string("activity").notNullable();
      t.string("event").notNullable();
      t.bigInteger("created").notNullable();
      t.integer("seen").defaultTo(0);
      t.string("heading");
      t.text("body");
      t.string("delivery").defaultTo("skipped");
      t.bigInteger("due").defaultTo(0);
      t.integer("attempts").defaultTo(0);
      t.index(["delivery", "due"]);
      t.index(["member", "created"]);
      t.index(["activity", "event"]);
    });
  }
  if (!(await d("notifications").first())) await backfill(d);
}
export async function backfill(t) {
  for (const trade of await t("trades")) await record(t, trade, null, true);
  for (const offer of await t("swaps")) await record(t, offer, null, true);
}

// Record both participants' histories in the same transaction as the action.
// Actions taken by the signed-in member do not trigger alerts for that member.
export async function record(t, row, actor, legacy = false) {
  const loan = !!row.copy;
  const from = loan ? row.borrower : row.sender;
  const to = loan
    ? (await t("copies").where({ id: row.copy }).first()).owner
    : row.recipient;
  const event = row.status;
  if (!legacy && actor)
    await t("notifications")
      .where({ member: actor, activity: row.id, seen: 0 })
      .update({ seen: 1 });
  const members = await t("members")
    .whereIn("id", [from, to])
    .select("id", "name", "emailAlerts", "disabled");
  const copies = await t("copies")
    .join("catalog", "catalog.code", "copies.code")
    .whereIn(
      "copies.id",
      loan ? [row.copy] : [row.offered, row.wanted].filter(Boolean),
    )
    .select("copies.id", "catalog.title");
  const title = (id) => copies.find((c) => c.id === id)?.title || "a set";
  const subject = loan
    ? title(row.copy)
    : row.wanted
      ? title(row.offered) + " ↔ " + title(row.wanted)
      : title(row.offered);
  const label = loan
    ? "Borrow request"
    : row.wanted
      ? "Swap"
      : "Ownership transfer";
  const heading =
    {
      Pending: "New " + label.toLowerCase(),
      Reserved: "Borrow request accepted",
      Lent: "Loan started",
      Returned: "Loan returned",
      Reminder: "Return reminder",
    }[event] || label + " " + event.toLowerCase();
  const entries = members.map(({ id: member, emailAlerts, disabled }) => {
    const other = members.find((m) => m.id !== member)?.name || "A member";
    const outgoing = member === from;
    const body =
      {
        Pending: loan
          ? (outgoing
              ? "You asked " + other + " to lend you "
              : "" + other + " wants to borrow ") + subject
          : (outgoing
              ? "You offered " + other + " a "
              : other + " offered you a ") +
            (row.wanted ? "swap" : "transfer") +
            " · " +
            subject,
        Reserved: outgoing
          ? other + " reserved " + subject + " for you."
          : "You reserved " + subject + " for " + other + ".",
        Lent: outgoing
          ? "You borrowed " + subject + " from " + other + "."
          : "You lent " + subject + " to " + other + ".",
        Returned:
          subject + " was returned " + (outgoing ? "to " : "by ") + other + ".",
        Reminder: outgoing
          ? other + " asked you to return " + subject + "."
          : "You reminded " + other + " to return " + subject + ".",
      }[event] || subject + " · " + other;
    return {
      id: randomUUID(),
      member,
      activity: row.id,
      event,
      created: row.updated,
      heading,
      body,
      delivery:
        !legacy && member !== actor && emailAlerts && !disabled && mailEnabled()
          ? "queued"
          : "skipped",
      seen: legacy
        ? +(event !== "Pending" || member !== to)
        : +(member === actor),
    };
  });
  if (!entries.length) return;
  await t("notifications").insert(entries);
}

export async function changeStatus(
  t,
  query,
  status,
  actor,
  updated = Date.now(),
) {
  const rows = await query.clone().forUpdate();
  if (!rows.length) return 0;
  const changed = await query.update({
    status,
    updated,
    ...(status === "Lent" ? { lent: updated } : {}),
  });
  for (const row of rows) await record(t, { ...row, status, updated }, actor);
  return changed;
}
export async function markSeen(d, member, ids, seen) {
  for (let i = 0; i < ids.length; i += 400)
    await d("notifications")
      .where({ member })
      .whereIn("id", ids.slice(i, i + 400))
      .update({ seen: +seen });
}
