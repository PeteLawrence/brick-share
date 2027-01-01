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
  await db("copies").insert({ id: "later", shortages: null, missing: "keep" });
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
