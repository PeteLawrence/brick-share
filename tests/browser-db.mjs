import { connect, init } from "../db.mjs";

// Browser tests launch Next directly, bypassing the npm startup hooks.
export async function prepareBrowserDatabase(filename) {
  const db = connect("sqlite", filename);
  try {
    await init(db);
  } finally {
    await db.destroy();
  }
}
