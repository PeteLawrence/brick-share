import env from "@next/env";

const [command, argument] = process.argv.slice(2);
env.loadEnvConfig(process.cwd(), argument === "--dev");
const { configuredDatabase, connect, demo, init, migrate, seed } =
  await import("./db.mjs");
const db =
  command === "make" ? connect("sqlite", ":memory:") : configuredDatabase();
try {
  switch (command) {
    case "prepare":
      await init(db, demo);
      break;
    case "migrate":
      await migrate(db);
      console.log("Schema up to date");
      break;
    case "seed":
      await seed(db, demo);
      console.log("Seed complete");
      break;
    case "make":
      if (!/^[a-zA-Z0-9_-]+$/.test(argument || ""))
        throw Error("Usage: npm run db:make -- add_feature");
      console.log(await db.migrate.make(argument));
      break;
    case "status": {
      const [applied, pending] = await db.migrate.list();
      for (const row of applied) console.log("Applied", row.name);
      for (const row of pending) console.log("Pending", row.file);
      if (!pending.length) console.log("Schema up to date");
      break;
    }
    case "rollback": {
      const [, files] = await db.migrate.rollback();
      console.log("Rolled back", files);
      break;
    }
    default:
      throw Error("Unknown database command");
  }
} finally {
  await db.destroy();
}
