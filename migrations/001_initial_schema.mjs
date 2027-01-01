import { randomUUID } from "node:crypto";
import { backfill } from "../notifications.mjs";

// Pre-Knex databases have no version marker. Apply only missing legacy upgrades.
export async function up(d) {
  if (await d.schema.hasTable("members")) {
    // Reject incomplete or unrelated databases before recording a baseline.
    for (const [table, columns] of Object.entries({
      members: ["id", "name", "email", "password", "role", "disabled"],
      catalog: ["code", "title", "theme", "pieces", "launch", "age", "image"],
      copies: [
        "id",
        "owner",
        "code",
        "build",
        "sharing",
        "complete",
        "missing",
        "notes",
        "created",
        "revision",
        "removed",
      ],
      trades: [
        "id",
        "copy",
        "borrower",
        "status",
        "message",
        "updated",
        "lent",
      ],
      invites: ["token", "expires"],
      sessions: ["token", "member", "expires"],
    })) {
      const info = await d(table).columnInfo();
      const missing = columns.filter((column) => !(column in info));
      if (missing.length)
        throw Error(
          `Incomplete legacy table ${table}. Missing ${missing.join(", ")}`,
        );
    }
  } else {
    await d.schema
      .createTable("members", (t) => {
        t.string("id").primary();
        t.string("name");
        t.string("email").unique();
        t.string("password");
        t.string("role").unique();
        t.integer("disabled").defaultTo(0);
      })
      .createTable("catalog", (t) => {
        t.string("code").primary();
        t.text("title");
        t.string("theme");
        t.integer("pieces");
        t.string("launch");
        t.integer("age");
        t.text("image");
      })
      .createTable("copies", (t) => {
        t.string("id").primary();
        t.string("owner");
        t.string("code");
        t.string("build");
        t.integer("sharing");
        t.integer("complete");
        t.text("missing");
        t.text("notes");
        t.bigInteger("created");
        t.integer("revision").defaultTo(0);
        t.integer("removed").defaultTo(0);
      })
      .createTable("trades", (t) => {
        for (const k of ["id", "copy", "borrower", "status"]) t.string(k);
        t.primary(["id"]);
        t.text("message");
        t.bigInteger("updated");
        t.bigInteger("lent");
        t.index(["copy", "status"]);
      })
      .createTable("invites", (t) => {
        t.string("token").primary();
        t.bigInteger("expires");
      })
      .createTable("sessions", (t) => {
        t.string("token").primary();
        t.string("member");
        t.bigInteger("expires");
      });
  }
  // Older catalogues predate kind. Keep type-specific metadata intact on upgrade.
  for (const field of ["kind", "brand", "product", "barcode"]) {
    if (!(await d.schema.hasColumn("catalog", field)))
      await d.schema.alterTable("catalog", (t) =>
        t
          .string(field)
          .notNullable()
          .defaultTo(field === "kind" ? "LEGO" : ""),
      );
  }
  if (!(await d.schema.hasColumn("catalog", "description")))
    await d.schema.alterTable("catalog", (t) => t.text("description"));
  if (!(await d.schema.hasTable("photos")))
    await d.schema.createTable("photos", (t) => {
      t.string("id").primary();
      t.string("copy").index();
      t.text("content", "mediumtext");
      t.bigInteger("created");
    });
  if (!(await d.schema.hasTable("swaps")))
    await d.schema.createTable("swaps", (t) => {
      t.string("id").primary();
      for (const k of ["sender", "recipient", "offered", "wanted", "status"])
        t.string(k).index();
      t.text("message");
      t.bigInteger("updated");
    });
  await installInventory(d);
  await d("copies")
    .whereNull("shortages")
    .update({ missing: "", complete: 1, shortages: "[]" });
  await installFriends(d);
  // Preserve the unique first-registration marker. Access is managed independently.
  if (!(await d.schema.hasColumn("members", "isAdmin"))) {
    await d.schema.alterTable("members", (t) =>
      t.integer("isAdmin").notNullable().defaultTo(0),
    );
    await d("members").where({ role: "admin" }).update({ isAdmin: 1 });
  }
  if (!(await d.schema.hasTable("passwordLinks")))
    await d.schema.createTable("passwordLinks", (t) => {
      t.string("token").primary();
      t.string("member").unique();
      t.bigInteger("expires");
    });
  if (!(await d.schema.hasColumn("invites", "inviter")))
    await d.schema.alterTable("invites", (t) => t.string("inviter"));
  if (!(await d.schema.hasColumn("invites", "ref")))
    await d.schema.alterTable("invites", (t) => {
      t.string("ref");
      t.string("email");
    });
  for (const row of await d("invites").whereNull("ref"))
    await d("invites")
      .where({ token: row.token })
      .update({ ref: randomUUID() });
  if (!(await d.schema.hasTable("passkeys")))
    await d.schema.createTable("passkeys", (t) => {
      t.string("id", 64).primary();
      t.string("member").notNullable().index();
      t.text("credential").notNullable();
      t.text("publicKey").notNullable();
      t.bigInteger("counter").notNullable();
      t.bigInteger("created").notNullable();
    });
  await installInbox(d);
  if (!(await d.schema.hasTable("mailSuppressions")))
    await d.schema.createTable("mailSuppressions", (t) => {
      t.string("email").primary();
      t.string("reason").notNullable();
      t.bigInteger("created").notNullable();
    });
}
export async function down() {
  throw new Error(
    "The baseline may contain pre-existing data. Restore a backup instead.",
  );
}

async function installInventory(d) {
  if (!(await d.schema.hasColumn("copies", "shortages")))
    await d.schema.alterTable("copies", (t) =>
      t.text("shortages", "mediumtext"),
    );
  if (!(await d.schema.hasTable("inventories")))
    await d.schema.createTable("inventories", (t) => {
      t.string("batch", 36);
      t.string("code", 100);
      t.primary(["batch", "code"]);
      t.text("parts", "mediumtext");
    });
  if (!(await d.schema.hasColumn("inventories", "minifigs")))
    await d.schema.alterTable("inventories", (t) =>
      t.text("minifigs", "mediumtext"),
    );
  if (!(await d.schema.hasTable("partUsage")))
    await d.schema.createTable("partUsage", (t) => {
      t.string("batch", 36);
      t.string("num", 100);
      t.primary(["batch", "num"]);
      t.text("sets", "mediumtext").notNullable();
    });
  if (!(await d.schema.hasTable("imports")))
    await d.schema.createTable("imports", (t) => {
      t.integer("id").primary();
      t.string("batch");
      t.string("job");
      t.bigInteger("started");
      t.bigInteger("updated");
      t.string("status");
    });
  if (!(await d.schema.hasColumn("imports", "matching")))
    await d.schema.alterTable("imports", (t) =>
      t.text("matching", "mediumtext"),
    );
  await d("imports").insert({ id: 1 }).onConflict("id").ignore();
}

async function installFriends(d) {
  if (!(await d.schema.hasTable("friendships")))
    await d.schema.createTable("friendships", (t) => {
      t.string("first").notNullable();
      t.string("second").notNullable().index();
      t.string("sender").notNullable();
      t.integer("accepted").notNullable().defaultTo(0);
      t.primary(["first", "second"]);
    });
}

async function installInbox(d) {
  if (!(await d.schema.hasColumn("members", "emailAlerts")))
    await d.schema.alterTable("members", (t) =>
      t.integer("emailAlerts").notNullable().defaultTo(1),
    );
  if (!(await d.schema.hasTable("notifications"))) {
    await d.schema.createTable("notifications", (t) => {
      t.string("id").primary();
      t.string("member").notNullable();
      t.string("activity").notNullable();
      t.string("event").notNullable();
      t.bigInteger("created").notNullable();
      t.integer("seen").defaultTo(0);
      t.string("heading");
      t.text("body");
      t.string("delivery").defaultTo("skipped");
      t.bigInteger("due").defaultTo(0);
      t.integer("attempts").defaultTo(0);
      t.index(["delivery", "due"]);
      t.index(["member", "created"]);
      t.index(["activity", "event"]);
    });
  }
  if (!(await d("notifications").first())) await backfill(d);
}
