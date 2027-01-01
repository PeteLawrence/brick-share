import {
  matchingIndex,
  figureRows,
  partUsage,
  partsFor,
  minifigsFor,
} from "./inventory.mjs";

const labels = { A: "Alternate", M: "Mould", P: "Print", T: "Pattern" };
const pageSize = 24;

// Build the reverse minifigure lookup once per published inventory.
async function figureIndex(d, { batch, legacy }) {
  const figures = new Map();
  const rows = legacy
    ? (
        await d("inventories")
          .where({ batch })
          .whereNot("minifigs", "[]")
          .select("code", "minifigs")
      ).flatMap((row) =>
        JSON.parse(row.minifigs).map((f) => ({ ...f, code: row.code })),
      )
    : await figureRows(d, batch).select("s.set_num as code");
  for (const f of rows) {
    if (!figures.has(f.number))
      figures.set(f.number, {
        id: f.number,
        name: f.name,
        image: f.image,
        pieces: f.pieces,
        sets: new Map(),
      });
    figures.get(f.number).sets.set(f.code, f.qty);
  }
  return figures;
}

// These totals depend only on the published Rebrickable batch.
function inventoryTotals(parts, graph, figures) {
  let withAlternates = 0,
    singleSet = 0;
  const figureSets = new Set();
  for (const num of parts.keys()) {
    if (graph.get(num)?.some(([, type]) => type === "A")) withAlternates++;
  }
  for (const figure of figures.values()) {
    if (figure.sets.size === 1) singleSet++;
    for (const code of figure.sets.keys()) figureSets.add(code);
  }
  return { withAlternates, singleSet, figureSets: figureSets.size };
}

export async function catalogueFilters(d, kind) {
  if (kind === "parts") {
    const index = await matchingIndex(d);
    return {
      colours: Array.from(index?.colors || [], ([id, c]) => [id, c.name]).sort(
        (a, b) => a[1].localeCompare(b[1]),
      ),
    };
  }
  const rows = await d("catalog")
    .where({ kind: "LEGO" })
    .distinct("theme", "launch");
  const themes = new Set(),
    years = new Set();
  for (const { theme, launch } of rows) {
    if (theme) themes.add(theme);
    if (/^\d{4}/.test(launch)) years.add(launch.slice(0, 4));
  }
  return {
    themes: [...themes].sort((a, b) => a.localeCompare(b)),
    years: [...years].sort().reverse(),
  };
}

export async function browseCatalogue(
  d,
  { kind, id, q = "", page = 0, spareOnly = false, filters = {} },
) {
  const index = await matchingIndex(d);
  const parts = index?.parts || new Map(),
    colors = index?.colors || new Map(),
    graph = index?.graph || new Map();
  if (index && !index.figureIndex) {
    index.figureIndex = figureIndex(d, index).catch((e) => {
      delete index.figureIndex;
      throw e;
    });
  }
  const figures = index ? await index.figureIndex : new Map();
  const sets = d("catalog").where({ kind: "LEGO" });
  const [{ total, themes, pieces }] = await sets
    .clone()
    .count({ total: "*" })
    .countDistinct({ themes: "theme" })
    .sum({ pieces: "pieces" });
  if (index) index.totals ??= inventoryTotals(parts, graph, figures);
  const counts = {
    sets: Number(total),
    themes: Number(themes),
    pieces: Number(pieces || 0),
    ...(index?.totals ?? { withAlternates: 0, singleSet: 0, figureSets: 0 }),
    parts: parts.size,
    figures: figures.size,
    colours: colors.size,
  };
  const {
    theme,
    year,
    minPieces,
    maxPieces,
    colour,
    relationship,
    appearances,
  } = id ? {} : filters;
  if (theme) sets.where({ theme });
  if (year) sets.where("launch", "like", year + "%");
  const part = (num, color) => {
    const p = parts.get(num);
    const image = color
      ? p?.images[p.colors.indexOf(color)]
      : p?.images.find(Boolean);
    return {
      kind: "parts",
      id: num,
      name: p?.name || num,
      image,
      detail: color
        ? colors.get(color)?.name
        : plural(p?.colors.length || 0, "colour"),
    };
  };
  function plural(n, label) {
    return n + " " + label + (n === 1 ? "" : "s");
  }
  const figure = (f) => ({
    kind: "figures",
    id: f.id,
    name: f.name,
    image: f.image,
    detail: plural(f.pieces, "piece") + " · " + plural(f.sets.size, "set"),
  });
  const swatch = (id) => {
    const c = colors.get(id);
    return {
      kind: "colours",
      id,
      name: c.name,
      rgb: c.rgb,
      detail: "#" + c.rgb + (c.transparent === "True" ? " · Transparent" : ""),
    };
  };
  const setCard = (r) => ({
    kind: "sets",
    id: r.code,
    name: r.title,
    image: r.image,
    detail: [r.theme, r.launch?.slice(0, 4), plural(r.pieces, "piece")]
      .filter(Boolean)
      .join(" · "),
  });
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const includes = (...fields) =>
    !words.length ||
    words.every((w) => fields.join(" ").toLowerCase().includes(w));
  const start = page * pageSize;
  function list(items, render) {
    return {
      counts,
      total: items.length,
      rows: items.slice(start, start + pageSize).map(render),
    };
  }
  const columns = ["code", "title", "image", "theme", "launch", "pieces"];
  if (kind === "sets") {
    if (id) {
      const set = await sets.where({ code: id }).first(...columns);
      if (!set) return { counts, missing: true };
      const pieces = await partsFor(d, set);
      const figs = await minifigsFor(d, id);
      const groups = {};
      for (const spare of [0, 1])
        groups[spare ? "Spares" : "Parts"] = pieces
          .filter((p) => p.spare === spare)
          .map((p) => ({
            kind: "parts",
            id: p.num,
            name: p.name,
            image: p.image,
            detail: p.color,
            qty: p.qty,
          }));
      groups.Minifigures = figs.map((f) => ({
        kind: "figures",
        id: f.number,
        name: f.name,
        image: f.image,
        qty: f.qty,
      }));
      return {
        counts,
        item: {
          ...setCard(set),
          pieces: set.pieces,
          theme: set.theme,
          year: set.launch?.slice(0, 4),
        },
        groups,
      };
    }
    if (minPieces != null) sets.where("pieces", ">=", minPieces);
    if (maxPieces != null) sets.where("pieces", "<=", maxPieces);
    return setList();
  }
  async function setList(usage) {
    if (usage) sets.whereIn("code", [...usage.keys()]);
    for (const word of words) {
      const pattern = "%" + word.replace(/[!%_]/g, "!$&") + "%";
      sets.where((g) => {
        for (const col of ["code", "title", "theme", "launch"])
          g.orWhereRaw("lower(??) like ? escape '!'", [col, pattern]);
      });
    }
    const n =
      usage ||
      words.length ||
      theme ||
      year ||
      minPieces != null ||
      maxPieces != null
        ? Number((await sets.clone().count({ n: "*" }).first()).n)
        : counts.sets;
    if (q)
      sets.orderByRaw("case when lower(code) in (?,?) then 0 else 1 end", [
        q.toLowerCase(),
        q.toLowerCase() + "-1",
      ]);
    const rows = await sets
      .select(columns)
      .orderBy("pieces", "desc")
      .orderBy("code")
      .offset(start)
      .limit(pageSize);
    return {
      counts,
      total: n,
      rows: rows.map((row) => {
        const card = setCard(row);
        if (!usage) return card;
        const { regular, spare } = usage.get(row.code);
        return {
          ...card,
          qty: regular || spare,
          spares: spare,
          onlySpares: !regular,
        };
      }),
    };
  }
  if (kind === "figures") {
    if (!id) {
      // A figure must occur in a single set satisfying both filters.
      const eligible = theme || year ? new Set(await sets.pluck("code")) : null;
      return list(
        [...figures.values()].filter((f) => {
          if (
            (minPieces != null && f.pieces < minPieces) ||
            (maxPieces != null && f.pieces > maxPieces)
          )
            return false;
          if (
            (appearances === "one" && f.sets.size !== 1) ||
            (appearances === "multiple" && f.sets.size < 2)
          )
            return false;
          if (
            eligible &&
            ![...f.sets.keys()].some((code) => eligible.has(code))
          )
            return false;
          return includes(f.id, f.name);
        }),
        figure,
      );
    }
    const f = figures.get(id);
    if (!f) return { counts, missing: true };
    const rows = [];
    const codes = [...f.sets.keys()];
    for (let i = 0; i < codes.length; i += 500)
      rows.push(
        ...(await sets
          .clone()
          .whereIn("code", codes.slice(i, i + 500))
          .select(columns)),
      );
    return {
      counts,
      item: { ...figure(f), pieces: f.pieces },
      groups: {
        Sets: rows.map((r) => ({ ...setCard(r), qty: f.sets.get(r.code) })),
      },
    };
  }
  if (kind === "parts" && id) {
    const p = parts.get(id);
    if (!p && !graph.has(id)) return { counts, missing: true };
    const usage = await partUsage(d, index, id);
    const builds = new Map(),
      spares = new Map();
    for (const [code, qty] of usage)
      (qty.regular ? builds : spares).set(code, qty);
    const onlySpares = spares.size > 0 && (spareOnly || !builds.size);
    const related = (graph.get(id) || []).map(([num, type]) => ({
      ...part(num),
      detail: labels[type],
    }));
    const variants = (p?.colors || [])
      .filter((c) => colors.has(c))
      .map((c) => ({ ...swatch(c), image: part(id, c).image }));
    return {
      ...(await setList(onlySpares ? spares : builds)),
      usage: { builds: builds.size, spares: spares.size, onlySpares },
      item: part(id),
      Alternates: related.filter((r) => r.detail === "Alternate"),
      Colours: variants,
      Variations: related.filter((r) => r.detail !== "Alternate"),
    };
  }
  const nums = [];
  const selectedColour = id || colour;
  for (const [num, p] of parts) {
    if (selectedColour && !p.colors.includes(selectedColour)) continue;
    if (
      relationship &&
      !graph.get(num)?.some(([, type]) => type === relationship)
    )
      continue;
    if (includes(num, p.name)) nums.push(num);
  }
  const exact = nums.indexOf(q);
  if (exact > 0) nums.unshift(...nums.splice(exact, 1));
  return {
    ...list(nums, (n) => part(n, selectedColour)),
    item: id && colors.has(id) ? swatch(id) : undefined,
  };
}
