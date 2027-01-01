import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

const scope = (globalThis.brickMetricScope ??= new AsyncLocalStorage());
const minute = 60000,
  week = 10080;
const names = new Map(
  Object.entries({
    state: "Load collection",
    parts: "Load inventory",
    spares: "Find spares",
    minifigs: "Load minifigures",
    markPart: "Update missing parts",
    attachAlternate: "Update replacement",
    browseCatalogue: "Browse catalogue",
    catalogueFilters: "Catalogue filters",
    search: "Search sets",
    photo: "View photo",
    login: "Sign in",
    refreshInventory: "Import",
    inventoryStatus: "Import",
    importJob: "Import",
    databasePerformance: null,
    databaseStatus: null,
  }),
);
export function measureRequest(action, fn) {
  // Never persist user-supplied action strings, queries, bindings or error messages.
  const label = names.has(action) ? names.get(action) : "Other requests";
  return scope.run({ label, countRequest: label !== "Import" }, fn);
}
function empty() {
  return {
    queries: 0,
    requests: 0,
    ms: 0,
    max: 0,
    errors: 0,
    locks: 0,
    slow: 0,
    wait: 0,
    acquires: 0,
    bins: {},
  };
}
const cutoff = Number(process.env.DB_SLOW_MS) || 100;
const round = (n) => Math.round(n * 100) / 100;
function add(target, row) {
  for (const key of [
    "queries",
    "requests",
    "ms",
    "errors",
    "locks",
    "slow",
    "wait",
    "acquires",
  ])
    target[key] += row[key];
  target.max = Math.max(target.max, row.max);
  for (const [key, count] of Object.entries(row.bins))
    target.bins[key] = (target.bins[key] || 0) + count;
}
function summary(r) {
  let left = Math.ceil(0.95 * r.queries),
    p95 = 0;
  // Log histogram, eight bins per doubling. Report the bucket upper bound.
  for (const key of Object.keys(r.bins)
    .map(Number)
    .sort((a, b) => a - b)) {
    left -= r.bins[key];
    if (left <= 0) {
      p95 = Math.min(r.max, 2 ** (key / 8));
      break;
    }
  }
  return {
    queries: r.queries,
    requests: r.requests,
    average: round(r.ms / (r.queries || 1)),
    max: round(r.max),
    p95: round(p95),
    slow: r.slow,
    errors: r.errors,
    locks: r.locks,
    wait: round(r.wait / (r.acquires || 1)),
  };
}
export function monitor(d, now = Date.now) {
  if (d.client.brickMetrics) return d.client.brickMetrics;
  const pending = new Map(),
    queries = new Map(),
    waits = new Map();
  function record(ctx) {
    const label = ctx ? ctx.label : "Background";
    if (!label) return;
    const time = Math.floor(now() / minute) * minute;
    if (!pending.has(time))
      pending.set(time, { id: randomUUID(), minute: time, metrics: {} });
    const row = (pending.get(time).metrics[label] ??= empty());
    if (ctx?.countRequest) {
      row.requests++;
      ctx.countRequest = false;
    }
    return row;
  }
  function start(map, id) {
    if (id == null || scope.getStore()?.label === null) return;
    map.set(id, { start: performance.now(), ctx: scope.getStore() });
  }
  function finish(map, id, error) {
    const item = map.get(id);
    if (!item) return;
    map.delete(id);
    const ms = performance.now() - item.start;
    const row = record(item.ctx);
    if (!row) return;
    if (error) {
      row.errors++;
      if (/^SQLITE_(BUSY|LOCKED)/.test(error.code)) row.locks++;
    }
    if (map === waits) {
      row.wait += ms;
      row.acquires++;
      return;
    }
    row.queries++;
    row.ms += ms;
    row.max = Math.max(ms, row.max);
    if (ms >= cutoff) row.slow++;
    const bin = Math.ceil(Math.log2(Math.max(ms, 0.001)) * 8);
    row.bins[bin] = (row.bins[bin] || 0) + 1;
  }
  d.on("query", (q) => start(queries, q.__knexQueryUid));
  d.on("query-response", (_, q) => finish(queries, q.__knexQueryUid));
  d.on("query-error", (e, q) => finish(queries, q.__knexQueryUid, e));
  const pool = d.client.pool;
  pool.on("acquireRequest", (id) => start(waits, id));
  pool.on("acquireSuccess", (id) => finish(waits, id));
  pool.on("acquireFail", (id, e) => finish(waits, id, e));
  let busy = false;
  async function flush() {
    if (busy) return;
    busy = true;
    try {
      await scope.run({ label: null }, async () => {
        const current = Math.floor(now() / minute) * minute;
        const rows = [];
        for (const [time, row] of pending) {
          if (time <= current - week * minute) pending.delete(time);
          else if (time < current)
            rows.push({ ...row, metrics: JSON.stringify(row.metrics) });
        }
        await d.transaction(async (t) => {
          for (let i = 0; i < rows.length; i += 50)
            await t("database_metrics")
              .insert(rows.slice(i, i + 50))
              .onConflict("id")
              .ignore();
          await t("database_metrics")
            .where("minute", "<=", current - week * minute)
            .del();
        });
        for (const r of rows) pending.delete(r.minute);
      });
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(
    () => flush().catch(() => console.warn("Database metric flush failed")),
    minute,
  );
  timer.unref();
  async function report(range) {
    return scope.run({ label: null }, async () => {
      const end = now(),
        from = Math.floor(end / minute) * minute - (range - 1) * minute;
      const rows = new Map(
        [...pending.values()]
          .filter((r) => r.minute >= from)
          .map((r) => [r.id, r]),
      );
      for (const r of await d("database_metrics").where("minute", ">=", from))
        rows.set(r.id, {
          minute: Number(r.minute),
          metrics: JSON.parse(r.metrics),
        });
      const step = Math.ceil(range / 60) * minute;
      const buckets = Array.from(
        { length: Math.ceil((range * minute) / step) },
        empty,
      );
      const operations = new Map(),
        total = empty();
      for (const r of rows.values()) {
        const bucket = buckets[Math.floor((r.minute - from) / step)];
        if (!bucket) continue;
        for (const [label, data] of Object.entries(r.metrics)) {
          if (!operations.has(label)) operations.set(label, empty());
          add(operations.get(label), data);
          if (label === "Import" || label === "Background") continue;
          add(total, data);
          add(bucket, data);
        }
      }
      return {
        at: end,
        from,
        step,
        cutoff,
        totals: summary(total),
        series: buckets.map((b, i) => ({
          time: from + i * step,
          ...summary(b),
        })),
        operations: [...operations]
          .map(([label, r]) => ({ label, ...summary(r) }))
          .sort((a, b) => b.slow - a.slow || b.max - a.max),
      };
    });
  }
  return (d.client.brickMetrics = {
    flush,
    report,
    stop: () => clearInterval(timer),
  });
}
