import { migrateShortages } from "../shortages.mjs";

// Column types and composite keys for the imported CSV subset.
const schema = {
  rb_themes: ["id name parent_id", "id"],
  rb_sets: ["set_num name year theme_id num_parts img_url", "set_num"],
  rb_parts: ["part_num name part_cat_id", "part_num"],
  rb_colors: ["id name rgb is_trans", "id"],
  rb_minifigs: ["fig_num name num_parts img_url", "fig_num"],
  rb_inventories: ["id version set_num", "id", "set_num version"],
  rb_inventory_parts: [
    "inventory_id part_num color_id quantity is_spare img_url",
    null,
    "inventory_id",
  ],
  rb_inventory_sets: ["inventory_id set_num quantity", null, "inventory_id"],
  rb_inventory_minifigs: [
    "inventory_id fig_num quantity",
    null,
    "inventory_id",
  ],
  rb_part_relationships: [
    "child_part_num parent_part_num rel_type",
    null,
    "child_part_num",
  ],
  rb_variants: ["part_num color_id img_url", "part_num color_id"],
  set_parts: [
    "set_num part_num color_id is_spare quantity",
    "set_num part_num color_id is_spare",
    "part_num color_id is_spare set_num",
  ],
  set_minifigs: [
    "set_num fig_num quantity",
    "set_num fig_num",
    "fig_num set_num",
  ],
};
export async function up(d) {
  for (const [name, [fields, key, index]] of Object.entries(schema)) {
    if (await d.schema.hasTable(name)) continue;
    await d.schema.createTable(name, (t) => {
      t.string("batch", 36).notNullable();
      for (const field of fields.split(" ")) {
        if (
          ["quantity", "is_spare", "num_parts", "version", "year"].includes(
            field,
          )
        )
          t.integer(field);
        else if (["img_url", "name"].includes(field)) t.text(field);
        else t.string(field, 100);
      }
      if (key) t.primary(["batch", ...key.split(" ")]);
      if (index) t.index(["batch", ...index.split(" ")]);
    });
  }
  if (!(await d.schema.hasTable("copy_shortages")))
    await d.schema.createTable("copy_shortages", (t) => {
      t.string("copy").references("id").inTable("copies").onDelete("CASCADE");
      for (const col of ["num", "color_id", "replacement", "replacement_color"])
        t.string(col, 100);
      t.integer("spare");
      t.integer("missing");
      t.text("detail");
      t.text("alternate");
      t.primary(["copy", "num", "color_id", "spare"]);
      t.index(["num", "color_id"]);
    });
  await migrateShortages(d);
}
export async function down() {
  throw Error("Restore a backup to revert relational inventory storage");
}
