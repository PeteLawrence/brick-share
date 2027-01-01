export async function up(d) {
  for (const field of ["durationMs", "optimizedAt"]) {
    if (!(await d.schema.hasColumn("imports", field)))
      await d.schema.alterTable("imports", (t) => t.bigInteger(field));
  }
}
export async function down(d) {
  await d.schema.alterTable("imports", (t) =>
    t.dropColumns("durationMs", "optimizedAt"),
  );
}
