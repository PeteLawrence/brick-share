import { aliases, validBarcode } from "./barcode.mjs";

const recent = (globalThis.brickBarcodeCache ??= new Map());
const key = (n) => n.padStart(14, "0");
const trim = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
export function product(row, barcode) {
  const title = trim(row.title, 140);
  const description = trim(row.description, 1500);
  const group = title + " " + trim(row.category, 250);
  const kind =
    [
      [/\bpuzzles?\b|jigsaw/i, "Puzzle"],
      [/board games?/i, "Board game"],
      [/model kits?/i, "Model kit"],
      [/lego|building (?:set|blocks|kit)/i, "Building set"],
      [/craft kit/i, "Craft kit"],
      [/play ?sets?/i, "Playset"],
    ].find(([pattern]) => pattern.test(group))?.[1] || "Other";
  const details = title + " " + description;
  const pieces = details.match(
    /\b(\d{1,3}(?:,\d{3})+|\d{1,7})[\s-]*(?:pieces?|pcs?|teile)\b/i,
  );
  const age = details.match(
    /\b(?:ages?\s*:?\s*|from age )(\d{1,2})\b|\b(\d{1,2})\+\s*(?:years|yrs)\b/i,
  );
  const images = [
    ...new Set(
      (Array.isArray(row.images) ? row.images : []).filter(
        (s) =>
          typeof s === "string" && s.length < 2048 && /^https:\/\//i.test(s),
      ),
    ),
  ];
  return {
    barcode,
    title,
    description,
    kind,
    brand: trim(row.brand, 80),
    product: trim(row.model, 60),
    pieces: Number(pieces?.[1].replaceAll(",", "")) || null,
    age: Number(age?.[1] || age?.[2]) || null,
    images,
  };
}
export async function lookup(
  d,
  barcode,
  limit,
  request = fetch,
  scope = (q) => q,
) {
  const local = await d("catalog")
    .join("copies", "copies.code", "catalog.code")
    .modify(scope)
    .where({ removed: 0 })
    .whereIn("barcode", aliases(barcode))
    .select("catalog.*")
    .orderBy("copies.created", "desc")
    .first();
  if (local) {
    const { code, image, ...fields } = local;
    return {
      source: "Group catalogue",
      ...fields,
      images: image?.startsWith("https://") ? [image] : [],
    };
  }
  const now = Date.now();
  for (const [id, entry] of recent) if (entry.expires < now) recent.delete(id);
  const id = key(barcode);
  if (recent.has(id)) return recent.get(id).result;
  limit("upcitemdb", 12);
  try {
    const response = await request(
      "https://api.upcitemdb.com/prod/trial/lookup?upc=" + barcode,
      {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8500),
        cache: "no-store",
      },
    );
    if (response.status === 429)
      return {
        barcode,
        warning:
          "UPCitemdb has reached its lookup limit. Try later or enter the details manually.",
      };
    if (!response.ok) throw Error();
    const data = await response.json();
    if (data.code !== "OK") throw Error();
    const row = data.items?.find((i) =>
      [i.ean, i.upc, i.gtin].some(
        (n) => n && validBarcode(n) && key(String(n)) === id,
      ),
    );
    const result = row?.title
      ? { source: "UPCitemdb", ...product(row, barcode) }
      : {
          barcode,
          warning:
            "No matching product found. You can enter the details manually.",
        };
    recent.set(id, { expires: now + 3600000, result });
    return result;
  } catch {
    return {
      barcode,
      warning:
        "UPCitemdb is unavailable. Try again or enter the details manually.",
    };
  }
}

// Only accept links returned by the provider or previously saved for this barcode.
export async function coverAllowed(d, barcode, image) {
  if (!barcode || !image?.startsWith("https://")) return false;
  if (recent.get(key(barcode))?.result.images?.includes(image)) return true;
  return !!(await d("catalog")
    .whereIn("barcode", aliases(barcode))
    .where({ image })
    .first());
}
