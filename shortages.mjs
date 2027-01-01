export async function saveShortages(d, copy, parts) {
  await d("copy_shortages").where({ copy }).del();
  const rows = parts
    .filter((p) => p.missing)
    .map(({ key, missing, alternate, ...detail }) => {
      // Some early exports have opaque keys rather than a part/colour tuple.
      const tuple = key.startsWith("[") ? JSON.parse(key) : null;
      const [num, color_id, spare] = tuple || [key, "", 0];
      if (!tuple) detail.key = key;
      const [replacement, replacement_color] = alternate
        ? JSON.parse(alternate.key)
        : [null, null];
      return {
        copy,
        num,
        color_id,
        spare,
        missing,
        replacement,
        replacement_color,
        detail: JSON.stringify(detail),
        alternate: alternate ? JSON.stringify(alternate) : null,
      };
    });
  for (let i = 0; i < rows.length; i += 90)
    await d("copy_shortages").insert(rows.slice(i, i + 90));
}

export async function shortagesByCopy(d, ids) {
  const result = new Map();
  for (let i = 0; i < ids.length; i += 500) {
    for (const {
      copy,
      num,
      color_id,
      spare,
      missing,
      detail,
      alternate,
    } of await d("copy_shortages").whereIn("copy", ids.slice(i, i + 500))) {
      if (!result.has(copy)) result.set(copy, []);
      result.get(copy).push({
        ...JSON.parse(detail),
        num,
        spare,
        missing,
        key: color_id === "" ? num : JSON.stringify([num, color_id, spare]),
        ...(alternate ? { alternate: JSON.parse(alternate) } : {}),
      });
    }
  }
  return result;
}

export async function migrateShortages(d) {
  for (const row of await d("copies")
    .whereNotNull("shortages")
    .whereNot("shortages", "[]")
    .select("id", "shortages")) {
    const parts = JSON.parse(row.shortages);
    await saveShortages(d, row.id, parts);
    if (parts.every((p) => p.key.startsWith("[")))
      await d("copies").where({ id: row.id }).update({ shortages: "[]" });
  }
}
