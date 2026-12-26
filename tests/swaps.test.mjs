import { test } from "node:test";
import assert from "node:assert/strict";
import { init, connect, exchange, savePhoto, modify } from "../db.mjs";

test("photo permissions and overlapping permanent swaps", async () => {
  const db = connect("sqlite", ":memory:");
  try {
    await init(db, true);
    await init(db, true);
    await assert.rejects(savePhoto(db, "m1", "c2", "data"));
    await savePhoto(db, "m0", "c2", "data");
    await db("copies").where({ id: "c2" }).update({ notes: "private" });
    const propose = (offered, wanted) =>
      exchange(db, "m0", "propose", { offered, wanted, message: "hello" });
    await assert.rejects(propose("c3", "c12"));
    await assert.rejects(propose("c1", "c12"));
    await assert.rejects(propose("c2", "c4"));
    await assert.rejects(propose("c2", "c13"));
    await assert.rejects(propose("c12", "c2"));
    await propose("c2", "c12");
    await assert.rejects(propose("c2", "c12"));
    const first = await db("swaps").first();
    await assert.rejects(exchange(db, "m0", "approve", first));
    await assert.rejects(exchange(db, "m2", "approve", first));
    await modify(db, "m1", "lend", {
      copy: "c12",
      borrower: "m2",
      message: "",
    });
    await assert.rejects(exchange(db, "m1", "approve", first));
    assert.equal((await db("swaps").first()).status, "Expired");
    await propose("c2", "c15");
    await propose("c2", "c16");
    const pending = await db("swaps").where({ status: "Pending" });
    const result = await Promise.allSettled(
      pending.map((s) => exchange(db, s.recipient, "approve", s)),
    );
    assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal((await db("swaps").where({ status: "Pending" })).length, 0);
    assert.equal((await db("copies").where({ removed: 0 })).length, 27);
    const original = await db("copies").where({ id: "c2" }).first();
    assert.equal(original.removed, 1);
    const current = await db("copies")
      .where({ removed: 0, code: original.code })
      .first();
    assert.notEqual(current.owner, original.owner);
    assert.equal(current.notes, "");
    assert.equal(current.build, original.build);
    assert.equal(current.sharing, 0);
    assert.equal((await db("photos").first()).copy, original.id);
  } finally {
    await db.destroy();
  }
});
