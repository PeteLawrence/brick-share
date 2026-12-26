import test from "node:test";
import assert from "node:assert/strict";
import { init, connect, exchange, modify, savePhoto } from "../db.mjs";

test("only the intended member can accept a single permanent transfer", async () => {
  const db = connect("sqlite", ":memory:");
  try {
    await init(db, true);
    const propose = (offered, recipient = "m1", sender = "m0") =>
      exchange(db, sender, "transfer", {
        offered,
        wanted: null,
        recipient,
        message: "Enjoy!",
      });
    const pending = (offered) =>
      db("swaps").where({ offered, status: "Pending" }).first();
    await assert.rejects(propose("c1", "m0"));
    await assert.rejects(propose("c1", "m1", "m2"));
    await assert.rejects(propose("c3"));
    await assert.rejects(propose("c1", "unknown"));
    const copy = "c1";
    await db("copies")
      .where({ id: copy })
      .update({ notes: "Private", missing: "2 tiles", complete: 0 });
    await savePhoto(db, "m0", copy, "private photo");
    await propose(copy);
    await assert.rejects(propose(copy, "m2"));
    const first = await pending(copy);
    await assert.rejects(exchange(db, "m2", "approve", first));
    await assert.rejects(exchange(db, "m0", "approve", first));
    await exchange(db, "m0", "withdraw", first);
    await assert.rejects(exchange(db, "m1", "approve", first));
    await propose(copy);
    await exchange(db, "m1", "reject", await pending(copy));
    await propose(copy);
    const current = await pending(copy);
    const outcomes = await Promise.allSettled(
      [1, 2].map(() => exchange(db, "m1", "approve", current)),
    );
    assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
    const original = await db("copies").where({ id: copy }).first();
    assert.equal(original.removed, 1);
    const received = await db("copies").where({
      removed: 0,
      code: original.code,
    });
    assert.equal(received.length, 1);
    assert.equal(received[0].owner, "m1");
    assert.equal(received[0].notes, "");
    assert.equal(received[0].sharing, 0);
    assert.equal(received[0].missing, "2 tiles");
    assert.equal(received[0].complete, 0);
    assert.equal(received[0].build, original.build);
    assert.equal((await db("photos").first()).copy, copy);
    await propose("c0");
    const expired = await pending("c0");
    const request = await db("trades").where({ copy: "c0" }).first();
    await modify(db, "m0", "accept", { copy: "c0", trade: request.id });
    await assert.rejects(exchange(db, "m1", "approve", expired));
    await assert.rejects(propose("c0"));
    assert.equal(
      (await db("swaps").where({ id: expired.id }).first()).status,
      "Expired",
    );
  } finally {
    await db.destroy();
  }
});
