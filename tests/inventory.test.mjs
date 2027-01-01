import { browseCatalogue } from "../catalogue.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { init, connect, modify } from "../db.mjs";
import {
  populate,
  beginImport,
  partsFor,
  minifigsFor,
  searchSpares,
} from "../inventory.mjs";
import { fixture } from "./parts-fixture.mjs";

test("refresh preserves per-copy shortages and finds available same-colour spares", async (t) => {
  const d = connect("sqlite", ":memory:");
  t.after(() => d.destroy());
  await init(d);
  const job = await beginImport(d);
  assert.equal(await beginImport(d), null);
  await populate(d, job, fixture);
  assert.deepEqual(await minifigsFor(d, "21338-1"), [
    {
      number: "fig-1",
      name: "Cabin guest",
      qty: 2,
      image: "/icon.svg",
      pieces: 4,
    },
  ]);
  assert.deepEqual(await minifigsFor(d, "10295-1"), []);
  const item = (id) => d("copies").where({ id }).first();
  for (const id of ["source", "duplicate", "donor", "other", "removed"])
    await d("copies").insert({
      id,
      code: ["source", "duplicate"].includes(id) ? "21338-1" : "10295-1",
      owner: id === "other" ? "b" : "a",
      removed: +(id === "removed"),
      complete: 1,
    });
  const [brick] = await partsFor(d, await item("source"));
  assert.equal(brick.qty, 2);
  assert.equal(brick.name, "Brick, 2 x 4");
  const mark = (quantity, owner = "a") =>
    modify(d, owner, "markPart", { copy: "source", key: brick.key, quantity });
  await assert.rejects(mark(3));
  await assert.rejects(mark(1, "b"));
  await mark(1);
  assert.equal((await item("duplicate")).complete, 1);
  const matches = async (options) =>
    (await searchSpares(d, await item("source"), brick.key, options)).matches;
  assert.deepEqual(
    (await matches({ colour: "similar" })).map((m) => m.color),
    ["Red", "Crimson"],
  );
  assert.equal((await matches({ colour: "ignore" })).length, 4);
  assert.equal((await matches({ prints: true })).length, 3);
  assert.equal((await matches({ moulds: true })).length, 2);
  const choices = await matches({ alternates: true });
  assert.deepEqual(
    choices.map((m) => m.num),
    ["3001", "3010"],
  );
  assert.equal(choices[1].image, "/icon.svg");
  const attach = (alternate, who = "a") =>
    modify(d, who, "attachAlternate", {
      copy: "source",
      key: brick.key,
      alternate,
    });
  await assert.rejects(attach(choices[1].key, "b"));
  await assert.rejects(attach(choices[0].key));
  await assert.rejects(attach("invalid"));
  await attach(choices[1].key);
  await mark(2);
  await mark(1);
  assert.deepEqual(
    (await matches()).map((m) => m.qty),
    [1],
  );
  const [spare] = await partsFor(d, await item("donor"));
  await modify(d, "a", "markPart", {
    copy: "donor",
    key: spare.key,
    quantity: 1,
  });
  assert.deepEqual(await matches(), []);
  await assert.rejects(
    populate(d, await beginImport(d), () => {
      throw Error("offline");
    }),
  );
  assert.equal((await d("imports").first()).batch, job);
  await populate(d, await beginImport(d), fixture);
  assert.equal((await partsFor(d, await item("source")))[0].missing, 1);
  const saved = async () =>
    (await partsFor(d, await item("source")))[0].alternate;
  assert.equal((await saved()).num, "3010");
  assert.equal((await saved()).image, "/icon.svg");
  await attach(null);
  assert.equal(await saved(), undefined);
  await attach(choices[1].key);
  await mark(0);
  assert.equal(await saved(), undefined);
  assert.equal((await item("source")).complete, 1);
});

test("upgrade discards condition notes and preserves private notes and tracked shortages", async (t) => {
  const d = connect("sqlite", ":memory:");
  t.after(() => d.destroy());
  await init(d);
  // Simulate the unversioned schema from before Knex migrations.
  await d.schema.dropTable("knex_migrations");
  const tracked = JSON.stringify([{ key: "brick", missing: 1 }]);
  await d("copies").insert([
    {
      id: "old",
      notes: "Private",
      complete: 0,
      missing: "Two grey tiles",
      shortages: null,
    },
    {
      id: "new",
      notes: "Private",
      complete: 0,
      missing: "1 × Red 3001",
      shortages: tracked,
    },
  ]);
  await init(d);
  assert.deepEqual(
    await d("copies")
      .select("id", "notes", "complete", "missing", "shortages")
      .orderBy("id"),
    [
      {
        id: "new",
        notes: "Private",
        complete: 0,
        missing: "1 × Red 3001",
        shortages: tracked,
      },
      {
        id: "old",
        notes: "Private",
        complete: 1,
        missing: "",
        shortages: "[]",
      },
    ],
  );
});

test("part pages link to sets by exact part, with build quantities and spares separated", async (t) => {
  const d = connect("sqlite", ":memory:");
  t.after(() => d.destroy());
  await init(d);
  const browse = (options = {}) =>
    browseCatalogue(d, { kind: "parts", id: "3001", ...options });
  for (const legacy of [true, false]) {
    await populate(d, await beginImport(d), fixture);
    if (legacy) await d("partUsage").del();
    const builds = await browse();
    assert.deepEqual(builds.usage, { builds: 1, spares: 1, onlySpares: false });
    assert.deepEqual(
      builds.rows.map((r) => [r.id, r.qty]),
      [["21338-1", 2]],
    );
    const spares = await browse({ spareOnly: true });
    assert.deepEqual(
      spares.rows.map((r) => [r.id, r.qty]),
      [["10295-1", 7]],
    );
    assert.equal((await browse({ q: "10295" })).total, 0);
    assert.equal((await browse({ id: "3010" })).usage.onlySpares, true);
    assert.equal((await browse({ id: "9001" })).total, 0);
  }
});

test("catalogue filters combine with search before pagination", async (t) => {
  const d = connect("sqlite", ":memory:");
  t.after(() => d.destroy());
  await init(d);
  await populate(d, await beginImport(d), fixture);
  const browse = (kind, filters, q = "", page = 0) =>
    browseCatalogue(d, { kind, filters, q, page });
  const sets = await browse(
    "sets",
    { theme: "Ideas", year: "2023", minPieces: 2082, maxPieces: 2082 },
    "cabin",
  );
  assert.deepEqual(
    sets.rows.map((r) => r.id),
    ["21338-1"],
  );
  assert.equal(sets.total, 1);
  const all = await browse("sets", { minPieces: 1 }, "", 1);
  assert.equal(all.rows.length, all.total - 24);
  const parts = await browse("parts", { colour: "2", relationship: "A" });
  assert.deepEqual(
    parts.rows.map((r) => [r.id, r.detail]),
    [["3001", "Blue"]],
  );
  assert.equal(
    (await browse("parts", { colour: "2", relationship: "A" }, "3010")).total,
    0,
  );
  assert.equal(
    (
      await browse("figures", {
        theme: "Ideas",
        year: "2023",
        appearances: "one",
        minPieces: 4,
        maxPieces: 4,
      })
    ).total,
    1,
  );
  for (const filters of [
    { minPieces: 5 },
    { year: "2021" },
    { theme: "Icons" },
    { appearances: "multiple" },
  ])
    assert.equal((await browse("figures", filters)).total, 0);
});
