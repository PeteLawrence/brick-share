export async function up(d) {
  if (!(await d.schema.hasTable("database_metrics")))
    await d.schema.createTable("database_metrics", (t) => {
      t.string("id", 36).primary();
      t.bigInteger("minute").notNullable().index();
      t.text("metrics", "mediumtext").notNullable();
    });
}
export async function down(d) {
  await d.schema.dropTable("database_metrics");
}
