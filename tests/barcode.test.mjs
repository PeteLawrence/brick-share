import { test } from "node:test";
import assert from "node:assert/strict";
import { validBarcode, aliases } from "../barcode.mjs";
import { lookup, product, coverAllowed } from "../lookup.mjs";
import { connect, init } from "../db.mjs";
test("preserve padded GTINs and validate checksums", () => {
  for (const n of [
    "4005556125548",
    "036000291452",
    "0036000291452",
    "96385074",
    "00036000291452",
  ])
    assert.ok(validBarcode(n));
  for (const n of ["4005556125540", "01234", "00000000", "ABCD1234"])
    assert.ok(!validBarcode(n));
  assert.ok(aliases("036000291452").includes("0036000291452"));
});
test("preserve provider facts and infer puzzle details", () => {
  const item = product(
    {
      title: "Lake 1,000-piece puzzle ages 10+",
      images: ["https://example.org/p.jpg", "http://example.org/q.jpg"],
    },
    "4005556125548",
  );
  assert.equal(item.kind, "Puzzle");
  assert.equal(item.pieces, 1000);
  assert.equal(item.age, 10);
  assert.equal(item.images.length, 1);
});
test("fallback, quota and local reuse without personal information", async () => {
  const db = await init(connect("sqlite", ":memory:"));
  try {
    const barcode = "036000291452";
    const limit = () => {};
    assert.match(
      (await lookup(db, barcode, limit, async () => ({ status: 429 }))).warning,
      /limit/,
    );
    assert.match(
      (
        await lookup(db, barcode, limit, async () =>
          Response.json({ code: "OK", items: [] }),
        )
      ).warning,
      /No matching/,
    );
    await db("catalog").insert({
      code: "Test",
      barcode,
      title: "Second copy",
      kind: "Puzzle",
      image: "/puzzle.svg",
    });
    await db("copies").insert({
      id: "test",
      code: "Test",
      owner: "x",
      notes: "secret",
    });
    const result = await lookup(db, "0036000291452", () =>
      assert.fail("unexpected remote request"),
    );
    assert.equal(result.title, "Second copy");
    assert.equal(result.notes, undefined);
    assert.ok(!(await coverAllowed(db, barcode, "https://example.org/no")));
  } finally {
    await db.destroy();
  }
});
test("ISBN lookup accepts a matching UPCitemdb listing and covers", async () => {
  const db = await init(connect("sqlite", ":memory:"));
  try {
    const barcode = "9781472964618",
      image = "https://example.org/book.jpg";
    const result = await lookup(
      db,
      barcode,
      () => {},
      async () =>
        Response.json({
          code: "OK",
          items: [
            {
              ean: barcode,
              title: "RSPB Handbook of Garden Wildlife",
              category: "Media > Books",
              images: [image],
            },
          ],
        }),
    );
    assert.equal(result.source, "UPCitemdb");
    assert.equal(result.kind, "Book");
    assert.deepEqual(result.images, [image]);
    assert.ok(await coverAllowed(db, barcode, image));
  } finally {
    await db.destroy();
  }
});
