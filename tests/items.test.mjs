import { test } from "node:test";
import assert from "node:assert/strict";
import { connect, init, modify, exchange } from "../db.mjs";
test("puzzles can be requested and swapped for LEGO without changing the original record", async () => {
  const d = connect("sqlite", ":memory:");
  try {
    await init(d, true);
    await init(d, true);
    assert.equal((await d("catalog").first()).kind, "LEGO");
    const puzzle = {
      title: "Sunset",
      kind: "Puzzle",
      brand: "Lake",
      product: "P-42",
      pieces: 500,
      theme: "Nature",
      launch: "2020",
      age: 8,
      image: "/puzzle.svg",
    };
    await d("catalog").insert({ ...puzzle, code: "puzzle" });
    await d("copies").insert({
      id: "p1",
      code: "puzzle",
      owner: "m1",
      sharing: 1,
      complete: 0,
      missing: "1 edge piece",
      build: "Building",
    });
    await modify(d, "m2", "request", { copy: "p1", message: "Please" });
    await exchange(d, "m1", "propose", {
      offered: "p1",
      wanted: "c2",
      message: "Trade?",
    });
    await exchange(d, "m0", "approve", await d("swaps").first());
    assert.equal(
      (await d("trades").where({ copy: "p1" }).first()).status,
      "Declined",
    );
    const received = await d("copies")
      .where({ code: "puzzle", removed: 0 })
      .first();
    assert.equal(received.owner, "m0");
    assert.equal(received.missing, "1 edge piece");
    assert.equal(received.sharing, 0);
    assert.equal(received.build, "Building");
    const edit = {
      copy: received.id,
      fields: { sharing: 1 },
      manual: { ...puzzle, title: "A sunset" },
    };
    await assert.rejects(modify(d, "m1", "edit", edit));
    await modify(d, "m0", "edit", edit);
    const current = await d("copies").where({ id: received.id }).first();
    assert.equal(
      (await d("catalog").where({ code: current.code }).first()).title,
      "A sunset",
    );
    assert.equal(
      (await d("catalog").where({ code: "puzzle" }).first()).title,
      "Sunset",
    );
  } finally {
    await d.destroy();
  }
});
