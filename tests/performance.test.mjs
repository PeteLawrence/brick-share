import test from "node:test";
import assert from "node:assert/strict";
import { connect, init } from "../db.mjs";
import { monitor, measureRequest } from "../performance.mjs";
import { databaseStatus } from "../database-status.mjs";
test("monitor groups concurrent requests, counts failures, excludes itself and expires private-safe aggregates", async (t) => {
  const d = connect("sqlite", ":memory:");
  await init(d);
  let clock = Date.now();
  const m = monitor(d, () => clock);
  t.after(async () => {
    m.stop();
    await d.destroy();
  });
  assert.equal(m, monitor(d));
  await Promise.all([
    measureRequest("parts", () =>
      d.transaction(async (trx) => {
        await trx("catalog").first();
        await trx("catalog").count("*");
      }),
    ),
    measureRequest("secret-action", async () => {
      await d("catalog").where({ code: "secret-value" }).first();
    }),
    measureRequest("importJob", async () => {
      await d("imports").first();
    }),
  ]);
  await measureRequest(
    "spares",
    async () => await assert.rejects(d("secret_table").first()),
  );
  const status = await measureRequest("databaseStatus", () =>
    databaseStatus(d),
  );
  assert.ok(status.sqlite.pageSize);
  assert.match(status.sqlite.plans[0].steps[0], /INDEX/);
  const r = await m.report(15);
  assert.equal(r.totals.queries, 4);
  assert.equal(r.totals.errors, 1);
  assert.equal(r.totals.requests, 3);
  assert.ok(r.totals.p95 > 0);
  assert.equal(r.operations.find((o) => o.label === "Import").queries, 1);
  clock += 60000;
  await m.flush();
  const saved = await measureRequest(
    "databaseStatus",
    async () => await d("database_metrics").first(),
  );
  assert.doesNotMatch(saved.metrics, /secret|select |catalog/i);
  assert.deepEqual((await m.report(15)).totals, r.totals);
  clock += 3600000;
  assert.equal((await m.report(60)).totals.queries, 0);
  assert.equal((await m.report(1440)).totals.queries, 4);
  clock += 604800000;
  await m.flush();
  assert.equal(await d("database_metrics").first(), undefined);
});
