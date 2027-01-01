import { saveShortages, shortagesByCopy } from "../shortages.mjs";

export async function up(d) {
  const { batch, job } = await d("imports")
    .where({ id: 1 })
    .first("batch", "job");
  if (job)
    throw Error("Finish the inventory refresh before applying migration 006.");
  if (batch) {
    for (const table of ["rb_sets", "set_parts", "rb_variants"]) {
      if (!(await d(table).where({ batch }).first("batch")))
        throw Error(
          "Refresh inventory on the previous release before applying migration 006. Published batch missing from " +
            table,
        );
    }
  }
  const hasShortages = await d.schema.hasColumn("copies", "shortages");
  if (hasShortages) {
    // Early exports could leave opaque keys in the old column after migration 002.
    // Never replace newer relational records with an older snapshot.
    for (const row of await d("copies")
      .whereNotNull("shortages")
      .whereNot("shortages", "[]")
      .select("id", "shortages")) {
      const parts = JSON.parse(row.shortages);
      const saved = (await shortagesByCopy(d, [row.id])).get(row.id);
      if (!saved) await saveShortages(d, row.id, parts);
      else
        for (const part of parts) {
          const current = saved.find((p) => p.key === part.key);
          if (
            !current ||
            current.missing !== part.missing ||
            current.alternate?.key !== part.alternate?.key
          )
            throw Error(
              "Resolve conflicting legacy shortage records before applying migration 006 for copy " +
                row.id,
            );
        }
    }
  }
  // Native DROP COLUMN avoids rebuilding copies through Knex, which can
  // cascade deletes into copy_shortages on SQLite.
  if (hasShortages) await d.raw("ALTER TABLE copies DROP COLUMN shortages");
  if (await d.schema.hasColumn("imports", "matching"))
    await d.raw("ALTER TABLE imports DROP COLUMN matching");
  await d.schema.dropTableIfExists("partUsage");
  await d.schema.dropTableIfExists("inventories");
}
export async function down() {
  throw Error("Restore a backup to recover the removed legacy inventory data.");
}
