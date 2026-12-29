import SQLite from "better-sqlite3";
import { parse } from "csv-parse";
import { pipeline } from "node:stream/promises";
import { createGunzip, gzipSync, gunzipSync } from "node:zlib";
import { randomUUID } from "node:crypto";

export async function installInventory(d) {
  if (!(await d.schema.hasColumn("copies", "shortages")))
    await d.schema.alterTable("copies", (t) =>
      t.text("shortages", "mediumtext"),
    );
  if (!(await d.schema.hasTable("inventories")))
    await d.schema.createTable("inventories", (t) => {
      t.string("batch", 36);
      t.string("code", 100);
      t.primary(["batch", "code"]);
      t.text("parts", "mediumtext");
    });
  if (!(await d.schema.hasColumn("inventories", "minifigs")))
    await d.schema.alterTable("inventories", (t) =>
      t.text("minifigs", "mediumtext"),
    );
  if (!(await d.schema.hasTable("partUsage")))
    await d.schema.createTable("partUsage", (t) => {
      t.string("batch", 36);
      t.string("num", 100);
      t.primary(["batch", "num"]);
      t.text("sets", "mediumtext").notNullable();
    });
  if (!(await d.schema.hasTable("imports")))
    await d.schema.createTable("imports", (t) => {
      t.integer("id").primary();
      t.string("batch");
      t.string("job");
      t.bigInteger("started");
      t.bigInteger("updated");
      t.string("status");
    });
  if (!(await d.schema.hasColumn("imports", "matching")))
    await d.schema.alterTable("imports", (t) =>
      t.text("matching", "mediumtext"),
    );
  await d("imports").insert({ id: 1 }).onConflict("id").ignore();
}

async function download(file) {
  const res = await fetch(
    "https://cdn.rebrickable.com/media/downloads/" + file + ".csv.gz",
    { cache: "no-store", signal: AbortSignal.timeout(300000) },
  );
  if (!res.ok) throw Error(file + " " + res.status);
  return res.body;
}

export async function beginImport(d) {
  const job = randomUUID();
  const changed = await d("imports")
    .where({ id: 1 })
    .where((q) =>
      q.whereNull("job").orWhere("started", "<", Date.now() - 3600000),
    )
    .update({ job, started: Date.now(), status: "Starting download…" });
  return changed ? job : null;
}

// Aggregate the exact inventories shown on set pages, including nested sets
// and minifigures. Count different colours together, but keep spares separate.
function recordUsage(usage, code, parts) {
  const totals = new Map();
  for (const p of parts) {
    if (!totals.has(p.num)) totals.set(p.num, [0, 0]);
    totals.get(p.num)[p.spare ? 1 : 0] += p.qty;
  }
  for (const [num, [regular, spare]] of totals) {
    if (!usage.has(num)) usage.set(num, []);
    usage.get(num).push(code, regular, spare);
  }
}

async function saveUsage(d, batch, usage) {
  let rows = [];
  for (const [num, sets] of usage) {
    rows.push({ batch, num, sets: JSON.stringify(sets) });
    if (rows.length === 150) {
      await d("partUsage").insert(rows);
      rows = [];
    }
  }
  if (rows.length) await d("partUsage").insert(rows);
}

// Older published inventories can be indexed locally without redownloading.
async function backfillUsage(d, batch) {
  if (await d("partUsage").where({ batch }).first("num")) return;
  const usage = new Map();
  let last = "";
  while (true) {
    const rows = await d("inventories")
      .where({ batch })
      .where("code", ">", last)
      .orderBy("code")
      .limit(100)
      .select("code", "parts");
    if (!rows.length) break;
    for (const row of rows) recordUsage(usage, row.code, unpack(row));
    last = rows.at(-1).code;
  }
  await d.transaction(async (t) => {
    if (await t("imports").where({ batch }).first("id"))
      await saveUsage(t, batch, usage);
  });
}

export async function partUsage(d, index, num) {
  if (!index.usageReady)
    index.usageReady = backfillUsage(d, index.batch).catch((e) => {
      delete index.usageReady;
      throw e;
    });
  await index.usageReady;
  const row = await d("partUsage")
    .where({ batch: index.batch, num })
    .first("sets");
  const values = JSON.parse(row?.sets || "[]");
  const usage = new Map();
  for (let i = 0; i < values.length; i += 3)
    usage.set(values[i], { regular: values[i + 1], spare: values[i + 2] });
  return usage;
}

export async function populate(d, job, source = download) {
  // Use a temporary on-disk index so millions of rows needn't fit in JS memory.
  const tmp = new SQLite("");
  try {
    const themes = new Map(),
      colors = new Map(),
      names = new Map(),
      ids = new Map(),
      children = new Map(),
      sets = [];
    async function read(file, consume) {
      if (
        !(await d("imports")
          .where({ job })
          .update({ status: "Reading " + file + "…" }))
      )
        throw Error("Import superseded");
      let count = 0;
      await pipeline(
        await source(file),
        createGunzip(),
        parse({ columns: true, bom: true }),
        async (rows) => {
          for await (const row of rows) {
            consume(row);
            count++;
          }
        },
      );
      if (!count) throw Error("Empty " + file);
    }
    await read("themes", (r) => themes.set(r.id, r.name));
    const palette = [],
      links = [];
    await read("colors", (r) => {
      colors.set(r.id, r.name);
      palette.push([r.id, r.name, r.rgb, r.is_trans]);
    });
    await read("part_relationships", (r) => {
      if (["P", "T", "M", "A"].includes(r.rel_type))
        links.push([r.child_part_num, r.parent_part_num, r.rel_type]);
    });
    await read("parts", (r) => names.set(r.part_num, r.name));
    await read("sets", (r) =>
      sets.push({
        code: r.set_num,
        title: r.name,
        theme: themes.get(r.theme_id) || "Unknown",
        launch: r.year,
        pieces: +r.num_parts,
        image: r.img_url,
      }),
    );
    const figures = new Map();
    await read("minifigs", (r) =>
      figures.set(r.fig_num, {
        number: r.fig_num,
        name: r.name,
        pieces: +r.num_parts,
        image: r.img_url,
      }),
    );
    await read("inventories", (r) => {
      if (!ids.has(r.set_num) || +r.version > +ids.get(r.set_num).version)
        ids.set(r.set_num, r);
    });
    for (const file of ["inventory_minifigs", "inventory_sets"])
      await read(file, (r) => {
        if (!children.has(r.inventory_id)) children.set(r.inventory_id, []);
        children
          .get(r.inventory_id)
          .push([r.fig_num || r.set_num, +r.quantity]);
      });
    tmp.exec(
      "CREATE TABLE pieces(id INTEGER, num TEXT, color TEXT, qty INTEGER, spare INTEGER, image TEXT); BEGIN",
    );
    const insert = tmp.prepare("INSERT INTO pieces VALUES(?,?,?,?,?,?)");
    await read("inventory_parts", (r) =>
      insert.run(
        +r.inventory_id,
        r.part_num,
        r.color_id,
        +r.quantity,
        +/^true$/i.test(r.is_spare),
        r.img_url,
      ),
    );
    tmp.exec("COMMIT; CREATE INDEX by_id ON pieces(id)");
    // Index only colour combinations that actually occur in the download.
    const variants = [];
    // Keep one non-empty photo per part and colour, including non-spares.
    for (const { num, color, image } of tmp
      .prepare(
        "SELECT num,color,max(image) AS image FROM pieces GROUP BY num,color ORDER BY num",
      )
      .iterate()) {
      if (variants.at(-1)?.[0] !== num)
        variants.push([num, names.get(num) || num, [], []]);
      const [, , ids, images] = variants.at(-1);
      ids.push(color);
      images.push(image);
    }
    const matching = gzipSync(JSON.stringify({ palette, links, variants }), {
      level: 1,
    }).toString("base64");
    const query = tmp.prepare("SELECT * FROM pieces WHERE id=?");
    function collect(code, scale, map, minifigs, path) {
      const id = ids.get(code)?.id;
      if (!id || path.includes(id)) return;
      for (const r of query.iterate(+id)) {
        const key = JSON.stringify([r.num, r.color, r.spare]);
        if (!map.has(key))
          map.set(key, {
            key,
            num: r.num,
            color: colors.get(r.color) || r.color,
            name: names.get(r.num) || r.num,
            spare: r.spare,
            image: r.image,
            qty: 0,
          });
        map.get(key).qty += r.qty * scale;
      }
      for (const [child, n] of children.get(id) || []) {
        if (figures.has(child)) {
          if (!minifigs.has(child))
            minifigs.set(child, { ...figures.get(child), qty: 0 });
          minifigs.get(child).qty += n * scale;
        }
        collect(child, n * scale, map, minifigs, [...path, id]);
      }
    }
    const usage = new Map();
    let total = 0;
    for (let i = 0; i < sets.length; i += 40) {
      const chunk = sets.slice(i, i + 40);
      const rows = chunk.map(({ code }) => {
        const map = new Map();
        const minifigs = new Map();
        collect(code, 1, map, minifigs, []);
        recordUsage(usage, code, map.values());
        total += map.size;
        return {
          batch: job,
          code,
          minifigs: JSON.stringify([...minifigs.values()]),
          parts: gzipSync(JSON.stringify([...map.values()]), {
            level: 1,
          }).toString("base64"),
        };
      });
      await d.transaction(async (t) => {
        if (
          i % 1000 === 0 &&
          !(await t("imports")
            .where({ job })
            .update({
              status: "Indexing " + i + " of " + sets.length + " sets…",
            }))
        )
          throw Error("Import superseded");
        await t("inventories").insert(rows);
      });
    }
    if (!total) throw Error("No parts matched");
    await saveUsage(d, job, usage);
    await d.transaction(async (t) => {
      if (
        !(await t("imports")
          .where({ job })
          .update({
            batch: job,
            matching,
            updated: Date.now(),
            status: sets.length + " sets imported",
          }))
      )
        throw Error("Import superseded");
      for (let i = 0; i < sets.length; i += 60)
        await t("catalog")
          .insert(sets.slice(i, i + 60))
          .onConflict("code")
          .ignore();
    });
    // Publication has committed. A cleanup failure can wait for the next refresh.
    for (const table of ["inventories", "partUsage"])
      await d(table).whereNot({ batch: job }).del().catch(console.error);
    await d("imports").where({ job }).update({ job: null });
  } catch (e) {
    await d("imports").where({ job }).update({
      job: null,
      status: "Refresh failed. Check server logs and retry.",
    });
    for (const table of ["inventories", "partUsage"])
      await d(table)
        .where({ batch: job })
        .whereNotIn("batch", d("imports").select("batch").whereNotNull("batch"))
        .del()
        .catch(console.error);
    throw e;
  } finally {
    tmp.close();
  }
}

function unpack(row) {
  return row ? JSON.parse(gunzipSync(Buffer.from(row.parts, "base64"))) : [];
}
function current(d, field = "parts") {
  return d("inventories")
    .join("imports", "imports.batch", "inventories.batch")
    .select("code", field);
}
export async function minifigsFor(d, code) {
  const row = await current(d, "minifigs").where({ code }).first();
  return JSON.parse(row?.minifigs || "[]");
}
export async function partsFor(d, item) {
  const rows = unpack(await current(d).where({ code: item.code }).first());
  const missing = new Map(
    JSON.parse(item.shortages || "[]").map((p) => [p.key, p]),
  );
  const saved = [...missing.values()].filter((p) => p.alternate);
  if (saved.length) {
    const index = await matchingIndex(d);
    for (const { alternate } of saved) {
      const [num, id] = JSON.parse(alternate.key);
      const part = index?.parts.get(num);
      alternate.image =
        part?.images[part.colors.indexOf(id)] || alternate.image;
    }
  }
  for (const row of rows) {
    row.missing = missing.get(row.key)?.missing || 0;
    row.alternate = missing.get(row.key)?.alternate;
    missing.delete(row.key);
  }
  return [...missing.values()].map((p) => ({ ...p, qty: 0 })).concat(rows);
}
// The published batch is immutable. Rebuild the in-memory index only on refresh.
let cache;
export async function matchingIndex(d) {
  const { batch } = await d("imports").first("batch");
  if (!batch) return null;
  if (cache?.batch === batch) return cache;
  const row = await d("imports").where({ batch }).first("matching");
  if (!row?.matching) return null;
  const { palette, links, variants } = JSON.parse(
    gunzipSync(Buffer.from(row.matching, "base64")),
  );
  const graph = new Map();
  function link(a, b, type) {
    if (!graph.has(a)) graph.set(a, []);
    graph.get(a).push([b, type]);
  }
  for (const [a, b, type] of links) {
    link(a, b, type);
    link(b, a, type);
  }
  cache = {
    batch,
    graph,
    colors: new Map(
      palette.map(([id, name, rgb, transparent]) => [
        id,
        { name, rgb, transparent },
      ]),
    ),
    parts: new Map(
      variants.map(([num, name, colors, images = []]) => [
        num,
        { name, colors, images },
      ]),
    ),
  };
  return cache;
}

function related(graph, num, options) {
  // Prints and moulds form families. Cross at most one alternate link:
  // replacements of a replacement are not necessarily compatible.
  const found = new Map([[num, ""]]);
  function expand(queue) {
    for (const n of queue) {
      for (const [to, type] of graph.get(n) || []) {
        if (
          found.has(to) ||
          !(type === "M"
            ? options.moulds
            : ["P", "T"].includes(type) && options.prints)
        )
          continue;
        found.set(to, found.get(n) + type);
        queue.push(to);
      }
    }
  }
  expand([num]);
  if (options.alternates) {
    const next = [];
    for (const n of [...found.keys()])
      for (const [to, type] of graph.get(n) || []) {
        if (type === "A" && !found.has(to)) {
          found.set(to, found.get(n) + "A");
          next.push(to);
        }
      }
    expand(next);
  }
  return found;
}
function similar(a, b) {
  if (!a || !b || a.transparent !== b.transparent) return false;
  const channels = (c) => c.rgb.match(/../g).map((v) => parseInt(v, 16));
  const rgb = channels(b);
  return Math.hypot(...channels(a).map((v, i) => v - rgb[i])) <= 65;
}
export async function alternativesFor(d, target, options = {}) {
  const index = await matchingIndex(d);
  if (!index) return null;
  const [, original] = JSON.parse(target.key);
  const matches = new Map();
  for (const [num, path] of related(index.graph, target.num, options)) {
    const part = index.parts.get(num);
    if (!part) continue;
    for (const [i, id] of part.colors.entries()) {
      const color = index.colors.get(id);
      if (
        id !== original &&
        options.colour !== "ignore" &&
        !(
          options.colour === "similar" &&
          similar(index.colors.get(original), color)
        )
      )
        continue;
      const key = JSON.stringify([num, id, 1]);
      const reasons = [];
      if (path.includes("A")) reasons.push("Alternate");
      if (path.includes("M")) reasons.push("Mould");
      if (/[PT]/.test(path)) reasons.push("Print or pattern");
      if (id !== original) reasons.push("Different colour");
      matches.set(key, {
        key,
        num,
        name: part.name,
        image: part.images[i],
        color: color?.name || id,
        reasons,
      });
    }
  }
  return matches;
}
export async function searchSpares(d, item, key, options = {}) {
  const target = (await partsFor(d, item)).find(
    (p) => p.key === key && p.missing,
  );
  if (!target) return { matches: [], catalogue: [] };
  const exact = JSON.stringify([...JSON.parse(key).slice(0, 2), 1]);
  const candidates = await alternativesFor(d, target, options);
  const availableKeys = candidates || new Map();
  availableKeys.set(exact, {
    key: exact,
    num: target.num,
    name: target.name,
    color: target.color,
    reasons: [],
  });
  const copies = await d("copies")
    .join("catalog", "catalog.code", "copies.code")
    .where({ owner: item.owner, removed: 0, kind: "LEGO" })
    .whereNot("copies.id", item.id)
    .select("copies.code", "shortages", "title");
  const matches = [],
    owned = new Set();
  for (let i = 0; i < copies.length; i += 50) {
    const chunk = copies.slice(i, i + 50);
    const rows = await current(d).whereIn(
      "code",
      chunk.map((c) => c.code),
    );
    const spares = new Map(
      rows.map((r) => [
        r.code,
        unpack(r).filter((p) => p.spare && availableKeys.has(p.key)),
      ]),
    );
    for (const c of chunk) {
      const missing = new Map(
        JSON.parse(c.shortages || "[]").map((p) => [p.key, p.missing]),
      );
      for (const p of spares.get(c.code) || []) {
        const qty = p.qty - (missing.get(p.key) || 0);
        if (qty <= 0) continue;
        owned.add(p.key);
        matches.push({
          ...availableKeys.get(p.key),
          image: p.image || availableKeys.get(p.key).image,
          qty,
          code: c.code,
          title: c.title,
        });
      }
    }
  }
  const rank = (p) =>
    p.reasons.length + (p.reasons.includes("Alternate") ? 10 : 0);
  matches.sort((a, b) => rank(a) - rank(b));
  const catalogue = [...availableKeys.values()]
    .filter((p) => p.key !== exact && !owned.has(p.key))
    .sort((a, b) => rank(a) - rank(b));
  return { matches, catalogue, needsRefresh: !candidates };
}
