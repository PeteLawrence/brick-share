import { shortagesByCopy } from "./shortages.mjs";
import SQLite from "better-sqlite3";
import { parse } from "csv-parse";
import { pipeline } from "node:stream/promises";
import { createGunzip, gunzipSync } from "node:zlib";
import { randomUUID } from "node:crypto";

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
  if (!index.legacy) {
    const usage = new Map();
    for (const row of await d("set_parts")
      .where({ batch: index.batch, part_num: num })
      .select("set_num", "is_spare")
      .sum({ qty: "quantity" })
      .groupBy("set_num", "is_spare")) {
      if (!usage.has(row.set_num))
        usage.set(row.set_num, { regular: 0, spare: 0 });
      usage.get(row.set_num)[row.is_spare ? "spare" : "regular"] = Number(
        row.qty,
      );
    }
    return usage;
  }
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

const batchTables = [
  "inventories",
  "partUsage",
  "rb_themes",
  "rb_sets",
  "rb_parts",
  "rb_colors",
  "rb_minifigs",
  "rb_inventories",
  "rb_inventory_parts",
  "rb_inventory_sets",
  "rb_inventory_minifigs",
  "rb_part_relationships",
  "rb_variants",
  "set_parts",
  "set_minifigs",
];
async function insertRows(t, table, rows) {
  for (let i = 0; i < rows.length; i += 120)
    await t(table).insert(rows.slice(i, i + 120));
}
export async function populate(d, job, source = download) {
  // Use a temporary on-disk index so millions of rows needn't fit in JS memory.
  const tmp = new SQLite("");
  try {
    const themes = new Map(),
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
      const table = "rb_" + file;
      const fields = Object.keys(await d(table).columnInfo()).filter(
        (k) => k !== "batch",
      );
      let pending = [];
      async function flush() {
        if (pending.length)
          await d.transaction((t) => insertRows(t, table, pending));
        pending = [];
      }
      await pipeline(
        await source(file),
        createGunzip(),
        parse({ columns: true, bom: true }),
        async (rows) => {
          for await (const row of rows) {
            consume?.(row);
            const record = { batch: job };
            for (const field of fields)
              record[field] =
                field === "is_spare"
                  ? +/^true$/i.test(row[field])
                  : (row[field] ?? null);
            pending.push(record);
            if (pending.length === 2400) await flush();
            count++;
          }
        },
      );
      await flush();
      if (!count) throw Error("Empty " + file);
    }
    await read("themes", (r) => themes.set(r.id, r.name));
    await read("colors");
    await read("part_relationships");
    await read("parts");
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
    const figures = new Set();
    await read("minifigs", (r) => figures.add(r.fig_num));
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
    let variants = [];
    for (const row of tmp
      .prepare(
        "SELECT num as part_num,color as color_id,max(image) AS img_url FROM pieces GROUP BY num,color",
      )
      .iterate()) {
      variants.push({ batch: job, ...row });
      if (variants.length === 2400) {
        await d.transaction((t) => insertRows(t, "rb_variants", variants));
        variants = [];
      }
    }
    await insertRows(d, "rb_variants", variants);
    const query = tmp.prepare("SELECT * FROM pieces WHERE id=?");
    function collect(code, scale, map, minifigs, path, codeRoot = code) {
      const id = ids.get(code)?.id;
      if (!id || path.includes(id)) return;
      for (const r of query.iterate(+id)) {
        const key = JSON.stringify([r.num, r.color, r.spare]);
        if (!map.has(key))
          map.set(key, {
            batch: job,
            set_num: codeRoot,
            part_num: r.num,
            color_id: Number(r.color),
            is_spare: Boolean(r.spare),
            quantity: 0,
          });
        map.get(key).quantity += r.qty * scale;
      }
      for (const [child, n] of children.get(id) || []) {
        if (figures.has(child)) {
          minifigs.set(child, (minifigs.get(child) || 0) + n * scale);
        }
        collect(child, n * scale, map, minifigs, [...path, id], codeRoot);
      }
    }
    let total = 0;
    for (let i = 0; i < sets.length; i += 40) {
      const rows = [],
        figRows = [];
      for (const { code } of sets.slice(i, i + 40)) {
        const map = new Map(),
          minifigs = new Map();
        collect(code, 1, map, minifigs, []);
        for (const row of map.values()) rows.push(row);
        for (const [fig_num, quantity] of minifigs)
          figRows.push({ batch: job, set_num: code, fig_num, quantity });
        total += map.size;
      }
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
        await insertRows(t, "set_parts", rows);
        await insertRows(t, "set_minifigs", figRows);
      });
    }
    if (!total) throw Error("No parts matched");

    await d.transaction(async (t) => {
      if (
        !(await t("imports")
          .where({ job })
          .update({
            batch: job,
            matching: null,
            updated: Date.now(),
            durationMs: t.raw("? - ??", [Date.now(), "started"]),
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
    for (const table of batchTables)
      await d(table)
        .whereNot({ batch: job })
        .whereExists(d("imports").where({ batch: job, job }))
        .del()
        .catch(console.error);
    if (d.client.config.client === "better-sqlite3") {
      try {
        await d.raw("PRAGMA optimize");
        await d("imports").where({ job }).update({ optimizedAt: Date.now() });
      } catch {
        console.warn("SQLite optimisation check failed");
      }
    }
    await d("imports").where({ job }).update({ job: null });
  } catch (e) {
    await d("imports").where({ job }).update({
      job: null,
      status: "Refresh failed. Check server logs and retry.",
    });
    for (const table of batchTables)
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
async function relationalBatch(d) {
  const row = await d("imports").first("batch");
  return row?.batch &&
    (await d("rb_sets").where({ batch: row.batch }).first("set_num"))
    ? row.batch
    : null;
}
export function figureRows(d, batch) {
  return d("set_minifigs as s")
    .join("rb_minifigs as f", function () {
      this.on("s.batch", "f.batch").andOn("s.fig_num", "f.fig_num");
    })
    .where("s.batch", batch)
    .select(
      "f.fig_num as number",
      "f.name",
      "f.num_parts as pieces",
      "f.img_url as image",
      "s.quantity as qty",
    );
}
export async function minifigsFor(d, code) {
  const batch = await relationalBatch(d);
  if (batch) return figureRows(d, batch).where("s.set_num", code);
  const row = await current(d, "minifigs").where({ code }).first();
  return JSON.parse(row?.minifigs || "[]");
}
async function loadParts(d, codes, candidates) {
  const batch = await relationalBatch(d);
  if (!batch)
    return new Map(
      (await current(d).whereIn("code", codes)).map((r) => [r.code, unpack(r)]),
    );
  // Cast the inventory side so the CSV reference indexes remain usable.
  const colorKey = d.raw(
    d.client.config.client === "mysql2"
      ? "CAST(?? AS CHAR)"
      : "CAST(?? AS TEXT)",
    ["s.color_id"],
  );
  const query = d("set_parts as s")
    .where("s.batch", batch)
    .whereIn("s.set_num", codes)
    .leftJoin("rb_parts as p", function () {
      this.on("p.batch", "s.batch").andOn("p.part_num", "s.part_num");
    })
    .leftJoin("rb_colors as c", function () {
      this.on("c.batch", "s.batch").andOn("c.id", colorKey);
    })
    .leftJoin("rb_variants as v", function () {
      this.on("v.batch", "s.batch")
        .andOn("v.part_num", "s.part_num")
        .andOn("v.color_id", colorKey);
    })
    .select(
      "s.set_num",
      "s.part_num as num",
      "s.color_id",
      "s.quantity as qty",
      "s.is_spare as spare",
      "p.name",
      "c.name as color",
      "v.img_url as image",
    );
  if (candidates)
    query
      .where("s.is_spare", true)
      .whereIn("s.part_num", [
        ...new Set([...candidates.values()].map((p) => p.num)),
      ]);
  const result = new Map();
  for (const { set_num, color_id, ...p } of await query) {
    // Existing shortage keys use string colour IDs and numeric spare flags.
    p.spare = Number(p.spare);
    p.key = JSON.stringify([p.num, String(color_id), p.spare]);
    p.name ||= p.num;
    p.color ||= String(color_id);
    if (!result.has(set_num)) result.set(set_num, []);
    result.get(set_num).push(p);
  }
  return result;
}
export async function partsFor(d, item) {
  const rows = (await loadParts(d, [item.code])).get(item.code) || [];
  const tracked = item.id
    ? (await shortagesByCopy(d, [item.id])).get(item.id)
    : [];
  const missing = new Map((tracked || []).map((p) => [p.key, p]));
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
  const legacy = !(await relationalBatch(d));
  let palette = [],
    links = [],
    variants = [];
  if (legacy) {
    const row = await d("imports").where({ batch }).first("matching");
    if (!row?.matching) return null;
    ({ palette, links, variants } = JSON.parse(
      gunzipSync(Buffer.from(row.matching, "base64")),
    ));
  } else {
    for (const r of await d("rb_colors").where({ batch }))
      palette.push([r.id, r.name, r.rgb, r.is_trans]);
    for (const r of await d("rb_part_relationships")
      .where({ batch })
      .whereIn("rel_type", ["P", "T", "M", "A"]))
      links.push([r.child_part_num, r.parent_part_num, r.rel_type]);
    const names = new Map(
      (await d("rb_parts").where({ batch }).select("part_num", "name")).map(
        (p) => [p.part_num, p.name],
      ),
    );
    for (const r of await d("rb_variants")
      .where({ batch })
      .orderBy(["part_num", "color_id"])) {
      if (variants.at(-1)?.[0] !== r.part_num)
        variants.push([
          r.part_num,
          names.get(r.part_num) || r.part_num,
          [],
          [],
        ]);
      variants.at(-1)[2].push(r.color_id);
      variants.at(-1)[3].push(r.img_url);
    }
  }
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
    legacy,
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
    .select("copies.code", "copies.id", "title");
  const matches = [],
    owned = new Set();
  for (let i = 0; i < copies.length; i += 50) {
    const chunk = copies.slice(i, i + 50);
    const spares = await loadParts(
      d,
      chunk.map((c) => c.code),
      availableKeys,
    );
    const shortages = await shortagesByCopy(
      d,
      chunk.map((c) => c.id),
    );
    for (const c of chunk) {
      const missing = new Map(
        (shortages.get(c.id) || []).map((p) => [p.key, p.missing]),
      );
      for (const p of spares.get(c.code) || []) {
        if (!p.spare || !availableKeys.has(p.key)) continue;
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
