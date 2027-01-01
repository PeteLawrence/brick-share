import { shortagesByCopy, saveShortages } from "./shortages.mjs";
import { backfill } from "./notifications.mjs";
import { writeFile, readFile } from "node:fs/promises";
import { connect, init, tables } from "./db.mjs";
const [op, path] = process.argv.slice(2);
if (
  !["export", "import"].includes(op) ||
  !path ||
  process.env.BRICK_DEMO === "1"
)
  throw Error(
    "Use node transfer.mjs export|import file.json outside demo mode",
  );
const d = connect(
  process.env.DATABASE_PROVIDER || "sqlite",
  process.env.DATABASE_URL,
);
const keys = tables.filter(
  (t) => !["sessions", "invites", "passwordLinks"].includes(t),
);
try {
  if (op === "export") {
    await init(d);
    const rows = await d.transaction(async (t) => {
      const data = { version: 1 };
      for (const key of keys) data[key] = await t(key);
      const tracked = await shortagesByCopy(
        t,
        data.copies.map((c) => c.id),
      );
      for (const c of data.copies)
        c.shortages = JSON.stringify(tracked.get(c.id) || []);
      return data;
    });
    await writeFile(path, JSON.stringify(rows), { flag: "wx", mode: 0o600 });
  } else {
    const data = JSON.parse(await readFile(path, "utf8"));
    data.notifications ??= [];
    data.mailSuppressions ??= [];
    data.friendships ??= [];
    data.swaps ??= [];
    data.passkeys ??= [];
    data.photos ??= [];
    if (data.version !== 1 || !keys.every((k) => Array.isArray(data[k])))
      throw Error("Invalid export format");
    for (const m of data.members) m.isAdmin ??= +(m.role === "admin");
    for (const n of data.notifications)
      if (n.delivery === "queued") n.delivery = "skipped";
    const tracked = new Map();
    for (const copy of data.copies) {
      if (copy.shortages == null) {
        copy.missing = "";
        copy.complete = 1;
      } else if (copy.shortages !== "[]")
        tracked.set(copy.id, JSON.parse(copy.shortages));
      delete copy.shortages;
    }
    await init(d);
    await d.transaction(async (t) => {
      for (const key of tables)
        if (key !== "catalog" && (await t(key).first()))
          throw Error("Use an empty database");
      for (const key of keys)
        for (let i = 0; i < data[key].length; i += key === "photos" ? 1 : 40) {
          const q = t(key).insert(
            data[key].slice(i, i + (key === "photos" ? 1 : 40)),
          );
          await (key === "catalog" ? q.onConflict("code").merge() : q);
        }
      for (const [id, parts] of tracked) await saveShortages(t, id, parts);
      if (!data.notifications.length) await backfill(t);
    });
  }
  console.log(op + " complete");
} finally {
  await d.destroy();
}
