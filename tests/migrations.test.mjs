import test from "node:test";
import assert from "node:assert/strict";
import { connect, init } from "../db.mjs";

test("adopts an unversioned group and runs legacy backfills only once", async (t) => {
  const db = connect("sqlite", ":memory:");
  t.after(() => db.destroy());
  await init(db);
  await db.schema
    .dropTable("knex_migrations")
    .dropTable("knex_migrations_lock");
  await db.schema.alterTable("members", (table) => table.dropColumn("isAdmin"));
  await db.schema.alterTable("invites", (table) =>
    table.dropColumns("ref", "email"),
  );
  await db("members").insert({ id: "first", role: "admin", name: "First" });
  await db("invites").insert({ token: "existing" });
  await init(db);
  assert.equal((await db("members").first()).isAdmin, 1);
  const invitation = await db("invites").first();
  assert.ok(invitation.ref);
  await db("members").where({ id: "first" }).update({ isAdmin: 0 });
  await db("copies").insert({ id: "later", missing: "keep" });
  await init(db);
  assert.equal((await db("members").first()).isAdmin, 0);
  assert.deepEqual(await db("invites").first(), invitation);
  assert.equal((await db("copies").first()).missing, "keep");
  const [applied, pending] = await db.migrate.list();
  assert.equal(applied[0].name, "001_initial_schema.mjs");
  assert.deepEqual(pending, []);
});

test("baseline rollback refuses to drop user data", async (t) => {
  const db = connect("sqlite", ":memory:");
  t.after(() => db.destroy());
  await db.migrate.up({ name: "001_initial_schema.mjs" });
  await db("members").insert({ id: "saved" });
  await assert.rejects(db.migrate.rollback(), /Restore a backup/);
  assert.equal((await db("members").first()).id, "saved");
});

test("an incomplete schema is not marked as migrated", async (t) => {
  const db = connect("sqlite", ":memory:");
  t.after(() => db.destroy());
  await db.schema.createTable("members", (table) => table.string("id"));
  await assert.rejects(init(db), /Incomplete legacy table members/);
  assert.deepEqual(await db("knex_migrations"), []);
});

test("set_parts conversion keeps colour zero, quantities and spare distinctions", async (t) => {
  const d = connect("sqlite", ":memory:");
  t.after(() => d.destroy());
  await d.migrate.up({ name: "001_initial_schema.mjs" });
  await d.migrate.up({ name: "002_relational_inventory.mjs" });
  const rows = [0, 1].map((is_spare) => ({
    batch: "active",
    set_num: "123-1",
    part_num: "3001",
    color_id: "0",
    is_spare,
    quantity: 2 - is_spare,
  }));
  await d("set_parts").insert(rows);
  await d.migrate.up({ name: "003_set_part_types.mjs" });
  const columns = await d("set_parts").columnInfo();
  assert.equal(columns.color_id.type, "integer");
  assert.equal(columns.is_spare.type, "boolean");
  assert.deepEqual(
    await d("set_parts").orderBy("is_spare"),
    rows.map((r) => ({ ...r, color_id: 0 })),
  );
  await assert.rejects(
    d("set_parts").insert({ ...rows[0], is_spare: 2 }),
    /CHECK/,
  );
  await d.migrate.rollback();
  assert.deepEqual(await d("set_parts").orderBy("is_spare"), rows);
});

test("cleanup blocks unfinished imports and conflicting shortage snapshots", async (t) => {
  const d = connect("sqlite", ":memory:");
  t.after(() => d.destroy());
  for (const { file } of (await d.migrate.list())[1]) {
    if (file.startsWith("006_")) break;
    await d.migrate.up({ name: file });
  }
  await d("imports").update({ job: "running" });
  await assert.rejects(init(d), /Finish the inventory refresh/);
  await d("imports").update({ job: null });
  const part = { key: JSON.stringify(["3001", "4", 0]), missing: 2 };
  await d("copies").insert({
    id: "conflict",
    shortages: JSON.stringify([part]),
  });
  const { saveShortages } = await import("../shortages.mjs");
  await saveShortages(d, "conflict", [{ ...part, missing: 1 }]);
  await assert.rejects(init(d), /conflicting legacy shortage/);
  assert.equal((await d("copy_shortages").first()).missing, 1);
  assert.equal(await d.schema.hasColumn("copies", "shortages"), true);
  assert.equal(await d.schema.hasTable("partUsage"), true);
});
