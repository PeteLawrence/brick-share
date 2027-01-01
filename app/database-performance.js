import { useState, useEffect } from "react";
const windows = [
  [15, "15 min"],
  [60, "1 hour"],
  [1440, "24 hours"],
  [10080, "7 days"],
];
const number = (n) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const rate = (n) => (n > 0 && n < 0.01 ? "<0.01" : number(n));
function stamp(time, long) {
  return new Date(time).toLocaleString(undefined, {
    ...(long ? { month: "short", day: "numeric" } : {}),
    hour: "numeric",
    minute: "2-digit",
  });
}
function Trend({ data }) {
  const [key, setKey] = useState("p95");
  const [point, setPoint] = useState(null);
  const { series, step, at } = data;
  const values = series.map((b) =>
    key === "rate"
      ? (b.queries * 1000) / Math.max(1000, Math.min(step, at - b.time))
      : b[key],
  );
  const max = Math.max(0.01, ...values);
  const i = point ?? series.length - 1;
  const unit = key === "p95" ? " ms" : key === "rate" ? " /s" : " slow";
  const long = step >= 1440000;
  return (
    <section className="dbTrend">
      <div className="between">
        <select
          aria-label="Chart metric"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        >
          <option value="p95">P95 query time</option>
          <option value="rate">Queries per second</option>
          <option value="slow">Slow queries</option>
        </select>
        <span>
          {stamp(series[i].time, long)} ·{" "}
          <strong>
            {key === "p95" && !series[i].queries ? "—" : rate(values[i]) + unit}
          </strong>
        </span>
      </div>
      <div className="dbPlot" onPointerLeave={() => setPoint(null)}>
        {values.map((v, j) => (
          <button
            type="button"
            key={j}
            aria-label={stamp(series[j].time, long) + ", " + rate(v) + unit}
            aria-pressed={i === j}
            onFocus={() => setPoint(j)}
            onPointerEnter={() => setPoint(j)}
            onClick={() => setPoint(j)}
          >
            <span
              style={{
                height: v ? Math.max(3, (100 * v) / max) + "%" : "2px",
                opacity: v ? 1 : 0.2,
              }}
            />
          </button>
        ))}
      </div>
      <div className="between">
        <span>{stamp(series[0].time, long)}</span>
        <span>{step / 60000} min per bar</span>
        <span>Now</span>
      </div>
    </section>
  );
}
export function DatabasePerformance({ api, attempt }) {
  const [range, setRange] = useState(15),
    [data, setData] = useState(null),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true,
      timer;
    async function poll() {
      try {
        if (!document.hidden) {
          const result = await api("databasePerformance", { range });
          if (active) {
            setData(result);
            setFailed(false);
          }
        }
      } catch {
        if (active) setFailed(true);
      }
      if (active) timer = setTimeout(poll, 30000);
    }
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, range, attempt]);
  const t = data?.totals;
  return (
    <section className="adminList databaseTables dbPerformance">
      <header className="between">
        <h2>Performance</h2>
        <select
          aria-label="Performance history"
          value={range}
          onChange={(e) => {
            setData(null);
            setRange(Number(e.target.value));
          }}
        >
          {windows.map(([value, label]) => (
            <option value={value} key={value}>
              {label}
            </option>
          ))}
        </select>
      </header>
      {failed && (
        <p role="alert">
          Couldn’t update performance data. Retrying in 30 seconds.
        </p>
      )}
      {!data && !failed && <p>Loading measurements…</p>}
      {data && (
        <>
          <p>
            Interactive requests · Updated {stamp(data.at)} · Refreshes every 30
            seconds
          </p>
          <dl className="dbMetrics">
            {[
              [
                "Queries / sec",
                rate((t.queries * 1000) / (data.at - data.from || 1)),
              ],
              ["Average", t.queries ? t.average + " ms" : "—"],
              ["P95 (est.)", t.queries ? t.p95 + " ms" : "—"],
              ["Slow queries", number(t.slow)],
              [
                "Queries / request",
                t.requests ? number(t.queries / t.requests) : "—",
              ],
              ["Avg. pool wait", t.requests ? t.wait + " ms" : "—"],
              ["DB errors", number(t.errors)],
              ["SQLite locks", number(t.locks)],
            ].map(([title, value]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {t.queries ? (
            <Trend data={data} key={range} />
          ) : (
            <p>No interactive queries recorded in this period.</p>
          )}
          <h2>Queries by operation</h2>
          <p>
            Slow queries take at least {data.cutoff} ms. P95 estimates the time
            within which 95% of queries finish. Import and background activity
            appear only in the table.
          </p>
          {data.operations.length > 0 && (
            <div tabIndex={0} role="region" aria-label="Query timings">
              <table>
                <thead>
                  <tr>
                    {[
                      "Operation",
                      "Queries",
                      "Slow",
                      "Avg (ms)",
                      "P95 (ms)",
                      "Max (ms)",
                      "Errors",
                    ].map((h) => (
                      <th key={h} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.operations.map((o) => (
                    <tr key={o.label}>
                      <th scope="row">{o.label}</th>
                      <td>{number(o.queries)}</td>
                      <td>{o.slow}</td>
                      <td>{o.average}</td>
                      <td>{o.p95}</td>
                      <td>{o.max}</td>
                      <td>{o.errors}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
