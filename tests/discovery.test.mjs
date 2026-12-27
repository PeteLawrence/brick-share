import { test } from "node:test";
import assert from "node:assert/strict";
import {
  images,
  identify,
  secondary,
  remember,
  selected,
} from "../discovery.mjs";
import { lookup } from "../lookup.mjs";
import { connect, init } from "../db.mjs";

test("search suggestions exclude insecure links and stay scoped to the requester", async () => {
  const image = "https://example.org/box.jpg";
  const results = await images("Lakes", "fixture", async () =>
    Response.json({
      results: [
        { title: "Lakes 1,000 piece puzzle", properties: { url: image } },
        { properties: { url: "http://example.org/" } },
      ],
    }),
  );
  assert.equal(results.length, 1);
  assert.equal(results[0].pieces, 1000);
  remember("alice", results);
  assert.ok(selected("alice", image));
  assert.ok(!selected("bob", image));
});
test("box suggestions and secondary product lookup", async () => {
  const result = await identify("fixture", "test", async () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              title: "Lakes",
              category: "Puzzle",
              pieces: 500,
              age: 100,
            }),
          },
        },
      ],
    }),
  );
  assert.equal(result.pieces, 500);
  assert.equal(result.kind, "Puzzle");
  assert.equal(result.age, null);
  const extra = await secondary("036000291452", "test", async () =>
    Response.json({
      products: [
        { barcode_number: "123", title: "Wrong" },
        { barcode_number: "0036000291452", title: "Lakes" },
      ],
    }),
  );
  assert.equal(extra.title, "Lakes");
});
test("ISBN fallback works during provider outage and a local title survives cover enrichment", async () => {
  const d = await init(connect("sqlite", ":memory:"));
  try {
    const isbn = await lookup(
      d,
      "9780306406157",
      () => {},
      async (url) =>
        url.includes("openlibrary.org")
          ? Response.json({ title: "Edition", covers: [17] })
          : new Response(null, { status: 503 }),
    );
    assert.equal(isbn.source, "Open Library");
    assert.match(isbn.images[0], /17-L.jpg/);
    const barcode = "4005556125548";
    await d("catalog").insert({
      code: "local",
      barcode,
      title: "My puzzle",
      kind: "Puzzle",
      image: "/puzzle.svg",
    });
    await d("copies").insert({ id: "mine", owner: "member", code: "local" });
    const row = await lookup(
      d,
      barcode,
      () => {},
      async () =>
        Response.json({
          code: "OK",
          items: [
            {
              ean: barcode,
              title: "Other name",
              images: ["https://example.org/p.jpg"],
            },
          ],
        }),
    );
    assert.equal(row.title, "My puzzle");
    assert.deepEqual(row.images, ["https://example.org/p.jpg"]);
  } finally {
    await d.destroy();
  }
});
