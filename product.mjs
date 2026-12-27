const trim = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
export function product(row, barcode) {
  const title = trim(row.title, 140);
  const description = trim(row.description, 1500);
  const group = title + " " + trim(row.category, 250);
  const kind =
    [
      [/\bpuzzles?\b|jigsaw/i, "Puzzle"],
      [/\bbooks?\b/i, "Book"],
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
