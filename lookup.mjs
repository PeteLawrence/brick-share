import { book, secondary } from "./discovery.mjs";
import { aliases, validBarcode } from "./barcode.mjs";

const recent = (globalThis.brickBarcodeCache ??= new Map());
const key = (n) => n.padStart(14, "0");
import { product } from "./product.mjs";
export { product };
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
    .orderByRaw("case when catalog.image like 'https://%' then 0 else 1 end")
    .orderBy("copies.created", "desc")
    .first();
  const match = local && {
    ...local,
    code: undefined,
    image: undefined,
    source: "Group catalogue",
    images: local.image?.startsWith("https://") ? [local.image] : [],
  };
  if (match?.images.length) return match;
  try {
    const remote = await providers(barcode, limit, request);
    return match
      ? {
          ...match,
          images: remote.images || [],
          pieces: match.pieces ?? remote.pieces ?? null,
        }
      : remote;
  } catch (e) {
    if (match) return match;
    throw e;
  }
}
async function providers(barcode, limit, request) {
  const now = Date.now();
  for (const [id, entry] of recent) if (entry.expires < now) recent.delete(id);
  const id = key(barcode);
  if (recent.has(id)) return recent.get(id).result;
  limit("upcitemdb", 12);
  let result = await primary(barcode, request);
  if (!result.images?.length && /^97[89]\d{10}$/.test(barcode)) {
    try {
      const edition = await book(barcode, request);
      if (edition && (!result.title || edition.images.length)) result = edition;
    } catch {}
  }
  if (!result.images?.length && process.env.BARCODE_LOOKUP_KEY) {
    try {
      const extra = await secondary(
        barcode,
        process.env.BARCODE_LOOKUP_KEY,
        request,
      );
      if (extra && (!result.title || extra.images.length)) result = extra;
    } catch {}
  }
  if (result.title || result.warning?.startsWith("No matching"))
    recent.set(id, { expires: now + 3600000, result });
  return result;
}
async function primary(barcode, request) {
  let data;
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
    if (!response.ok)
      return {
        barcode,
        warning:
          "UPCitemdb returned HTTP " +
          response.status +
          ". Try again or choose a photo.",
      };
    data = await response.json();
  } catch (e) {
    const reason =
      e.name === "TimeoutError"
        ? "timed out"
        : e.name === "SyntaxError"
          ? "returned invalid data"
          : "could not be reached from the server";
    return {
      barcode,
      warning: "UPCitemdb " + reason + ". Try again or choose a photo.",
    };
  }
  if (data?.code !== "OK" || !Array.isArray(data.items))
    return {
      barcode,
      warning:
        "Unexpected response from UPCitemdb. Try again or choose a photo.",
    };
  const row = data.items?.find((i) =>
    [i.ean, i.upc, i.gtin].some(
      (n) => n && validBarcode(n) && key(String(n)) === key(barcode),
    ),
  );
  const result = row?.title
    ? { source: "UPCitemdb", ...product(row, barcode) }
    : {
        barcode,
        warning:
          "No matching product found. You can enter the details manually.",
      };
  return result;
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
