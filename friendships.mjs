import { check } from "./db.mjs";
import { changeStatus } from "./notifications.mjs";

function pair(a, b) {
  const [first, second] = [a, b].sort();
  return { first, second };
}

export async function installFriends(d) {
  if (!(await d.schema.hasTable("friendships")))
    await d.schema.createTable("friendships", (t) => {
      t.string("first").notNullable();
      t.string("second").notNullable().index();
      t.string("sender").notNullable();
      t.integer("accepted").notNullable().defaultTo(0);
      t.primary(["first", "second"]);
    });
}

export async function friendInviter(t, inviter, member) {
  await t("friendships").insert({
    ...pair(inviter, member),
    sender: inviter,
    accepted: 1,
  });
}

export async function connections(d, me) {
  return d("friendships")
    .join(
      "members",
      "members.id",
      d.raw("case when ?? = ? then ?? else ?? end", [
        "friendships.first",
        me,
        "friendships.second",
        "friendships.first",
      ]),
    )
    .where((q) => q.where({ first: me }).orWhere({ second: me }))
    .where({ disabled: 0 })
    .select("members.id", "members.name", "sender", "accepted")
    .orderBy("members.name");
}

export function visibleCopies(query, me, friends) {
  return query.where((q) =>
    q
      .where({ "copies.owner": me })
      .orWhere((shared) =>
        shared
          .where({ "copies.removed": 0 })
          .whereIn("copies.sharing", [0, 1])
          .whereIn("copies.owner", friends),
      ),
  );
}

export async function requireFriend(t, me, other) {
  const relationship = await t("friendships")
    .where({ ...pair(me, other), accepted: 1 })
    .forUpdate()
    .first();
  check(
    relationship &&
      (await t("members").whereIn("id", [me, other]).where({ disabled: 0 }))
        .length === 2,
    "Sharing is available between friends",
  );
}

export async function changeFriend(d, me, other, action) {
  check(me !== other, "Enter another member’s friend code");
  const key = pair(me, other);
  if (action === "friendRequest") {
    check(
      await d("members").where({ id: other, disabled: 0 }).first(),
      "Friend code not found",
    );
    await d("friendships")
      .insert({ ...key, sender: me })
      .onConflict(["first", "second"])
      .ignore();
    return;
  }
  await d.transaction(async (t) => {
    const row = t("friendships").where(key);
    if (action === "friendAccept") {
      check(
        await row
          .where({ sender: other, accepted: 0 })
          .whereExists(
            t("members").where({ id: other, disabled: 0 }).select("id"),
          )
          .update({ accepted: 1 }),
        "Friend request unavailable",
      );
      return;
    }
    const accepted = action === "friendRemove";
    check(
      await row.where({ accepted: +accepted }).del(),
      "Friendship already changed",
    );
    if (!accepted) return;
    await changeStatus(
      t,
      t("trades")
        .where({ status: "Pending" })
        .where((q) => {
          q.where((side) =>
            side
              .where({ borrower: me })
              .whereIn(
                "copy",
                t("copies").where({ owner: other }).select("id"),
              ),
          );
          q.orWhere((side) =>
            side
              .where({ borrower: other })
              .whereIn("copy", t("copies").where({ owner: me }).select("id")),
          );
        }),
      "Declined",
      me,
    );
    await changeStatus(
      t,
      t("swaps")
        .where({ status: "Pending" })
        .where((q) =>
          q
            .where({ sender: me, recipient: other })
            .orWhere({ sender: other, recipient: me }),
        ),
      "Expired",
      me,
    );
  });
}
