import { enabledAlerts } from "../set-types.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { connect, exchange, init, modify } from "../db.mjs";
import { changeFriend, connections, visibleCopies } from "../friendships.mjs";

test("sharing needs mutual consent and removal closes pending activity", async () => {
  const d = connect("sqlite", ":memory:");
  try {
    await init(d, true);
    await d("friendships").del();
    const change = (me, other, action) => changeFriend(d, me, other, action);
    const request = () =>
      modify(d, "m1", "request", { copy: "c2", message: "" });
    const lend = () => modify(d, "m0", "lend", { copy: "c2", borrower: "m1" });
    const transfer = () =>
      exchange(d, "m0", "transfer", {
        offered: "c1",
        wanted: null,
        recipient: "m1",
        message: "",
      });
    const swap = () =>
      exchange(d, "m0", "propose", {
        offered: "c2",
        wanted: "c15",
        message: "",
      });
    const visible = async () =>
      visibleCopies(
        d("copies"),
        "m1",
        (await connections(d, "m1")).filter((r) => r.accepted).map((r) => r.id),
      ).pluck("id");

    await assert.rejects(change("m0", "m0", "friendRequest"));
    await assert.rejects(change("m0", "unknown", "friendRequest"));
    await change("m0", "m1", "friendRequest");
    await change("m1", "m0", "friendRequest");
    assert.equal((await connections(d, "m1"))[0].accepted, 0);
    await assert.rejects(change("m0", "m1", "friendAccept"));
    assert.ok(!(await visible()).includes("c2"));
    for (const action of [request, lend, transfer, swap])
      await assert.rejects(action(), /between friends/);

    await change("m1", "m0", "friendAccept");
    const ids = await visible();
    assert.ok(ids.includes("c2"));
    assert.ok(ids.includes("c1"));
    assert.ok(!ids.includes("c13"));
    await request();
    await transfer();
    await swap();

    await change("m0", "m1", "friendRemove");
    assert.deepEqual(await connections(d, "m1"), []);
    assert.ok(!(await visible()).includes("c2"));
    assert.equal(
      (await d("trades").where({ copy: "c2" }).first()).status,
      "Declined",
    );
    for (const offer of await d("swaps")) {
      assert.equal(offer.status, "Expired");
      await assert.rejects(exchange(d, "m1", "approve", offer));
    }
    const loan = await d("trades")
      .where({ copy: "c3", status: "Lent" })
      .first();
    await modify(d, "m0", "return", { copy: loan.copy, trade: loan.id });
    assert.equal(
      (await d("trades").where({ id: loan.id }).first()).status,
      "Returned",
    );
  } finally {
    await d.destroy();
  }
});

test("only shareable copies can be borrowed and hidden copies disappear from activity", async () => {
  const d = connect("sqlite", ":memory:");
  try {
    await init(d, true);
    const copy = "c2";
    const request = () => modify(d, "m1", "request", { copy, message: "" });
    const visible = (me) =>
      visibleCopies(d("copies"), me, ["m0"]).where({ id: copy }).first();
    await request();
    const trade = await d("trades").where({ copy }).first();
    const alerts = (member) =>
      enabledAlerts(d("notifications"), d).where({
        member,
        activity: trade.id,
      });
    for (const sharing of [0, 2]) {
      await modify(d, "m0", "edit", { copy, fields: { sharing } });
      assert.ok(await visible("m0"));
      assert.equal(!!(await visible("m1")), sharing === 0);
      assert.equal(
        (await d("trades").where({ copy }).first()).status,
        "Declined",
      );
      assert.equal((await alerts("m1")).length > 0, sharing === 0);
      assert.ok((await alerts("m0")).length);
      await assert.rejects(request(), /unavailable/);
      await assert.rejects(
        modify(d, "m0", "lend", { copy, borrower: "m1" }),
        /unavailable/,
      );
    }
    await assert.rejects(
      exchange(d, "m0", "transfer", {
        offered: copy,
        wanted: null,
        recipient: "m1",
        message: "",
      }),
      /unavailable/,
    );
  } finally {
    await d.destroy();
  }
});
