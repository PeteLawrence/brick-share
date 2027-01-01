import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

test("version 1 portable backups preserve missing parts and substitutes after cleanup", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "brick-transfer-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const env = {
    ...process.env,
    BRICK_DEMO: "0",
    DATABASE_PROVIDER: "sqlite",
    DATABASE_URL: join(dir, "test.db"),
  };
  const part = {
    num: "3001",
    spare: 0,
    key: '["3001","4",0]',
    missing: 1,
    alternate: { key: '["3002","1",1]', num: "3002" },
  };
  const data = {
    version: 1,
    members: [],
    catalog: [],
    trades: [],
    copies: [
      { id: "saved", shortages: JSON.stringify([part]), complete: 0 },
      { id: "old", shortages: null, missing: "legacy", complete: 0 },
    ],
  };
  await writeFile(join(dir, "before.json"), JSON.stringify(data));
  for (const [op, file] of [
    ["import", "before.json"],
    ["export", "after.json"],
  ])
    execFileSync(process.execPath, ["transfer.mjs", op, join(dir, file)], {
      env,
    });
  const { copies } = JSON.parse(
    await readFile(join(dir, "after.json"), "utf8"),
  );
  assert.deepEqual(JSON.parse(copies.find((c) => c.id === "saved").shortages), [
    part,
  ]);
  assert.equal(copies.find((c) => c.id === "old").complete, 1);
});
