// Keep the reference tables in CSV format. Only the expanded inventory changes.
async function convert(d, numeric) {
  const client = d.client.config.client;
  if (client === "pg") {
    const color = numeric ? "integer" : "varchar(100)";
    const spare = numeric ? "boolean" : "integer";
    await d.raw(`ALTER TABLE set_parts
      ALTER COLUMN color_id TYPE ${color} USING color_id::${color},
      ALTER COLUMN is_spare TYPE ${spare} USING is_spare::${spare}`);
    return;
  }
  if (client === "mysql2") {
    await d.raw(`ALTER TABLE set_parts
      MODIFY color_id ${numeric ? "int" : "varchar(100)"} NOT NULL,
      MODIFY is_spare ${numeric ? "boolean" : "int"} NOT NULL`);
    return;
  }

  // SQLite requires a table rebuild. Copy once inside the migration transaction.
  if (
    numeric &&
    (await d("set_parts")
      .whereRaw(
        "color_id IS NULL OR CAST(CAST(color_id AS INTEGER) AS TEXT) <> color_id OR is_spare IS NULL OR is_spare NOT IN (0,1)",
      )
      .first("batch"))
  )
    throw Error("Invalid set_parts colour or spare flag");
  await d.schema.createTable("set_parts_converted", (t) => {
    t.string("batch", 36).notNullable();
    t.string("set_num", 100);
    t.string("part_num", 100);
    if (numeric) {
      t.integer("color_id").notNullable();
      t.boolean("is_spare").notNullable().checkIn([0, 1]);
    } else {
      t.string("color_id", 100);
      t.integer("is_spare");
    }
    t.integer("quantity");
    t.primary(["batch", "set_num", "part_num", "color_id", "is_spare"]);
  });
  // Column affinity converts canonical decimal strings on insert.
  await d.raw(`INSERT INTO set_parts_converted (batch,set_num,part_num,color_id,is_spare,quantity)
    SELECT batch,set_num,part_num,color_id,is_spare,quantity FROM set_parts`);
  await d.schema
    .dropTable("set_parts")
    .renameTable("set_parts_converted", "set_parts");
  await d.schema.alterTable("set_parts", (t) =>
    t.index(["batch", "part_num", "color_id", "is_spare", "set_num"]),
  );
}
export const up = (d) => convert(d, true);
export const down = (d) => convert(d, false);
