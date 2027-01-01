import { useEffect, useState } from "react";
import { Database, Timer, RefreshCw } from "lucide-react";
import { Hero } from "./hero";

function storage(bytes) {
  if (bytes == null) return "Unavailable";
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let i = 0;
  while (value >= 1000 && i < units.length - 1) {
    value /= 1000;
    i++;
  }
  return (
    value.toLocaleString(undefined, { maximumFractionDigits: 2 }) +
    " " +
    units[i]
  );
}

export function DatabaseStatus({ api }) {
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState(null);
  useEffect(() => {
    let active = true;
    api("databaseStatus").then(
      (result) => active && setStatus(result),
      () => active && setStatus(false),
    );
    return () => {
      active = false;
    };
  }, [api, attempt]);

  return (
    <div>
      <Hero
        title="Database status"
        stats={
          status
            ? [
                [Database, status.engine, "engine"],
                [Timer, status.latency, "ms query time"],
              ]
            : []
        }
      />
      <div className="adminIntro between">
        <div role="status">
          <h2>
            {status
              ? "Connected"
              : status === null
                ? "Checking connection…"
                : "Couldn’t check the database"}
          </h2>
          {status && (
            <p>Last checked {new Date(status.checkedAt).toLocaleString()}</p>
          )}
          {status === false && (
            <p>Check your connection and sign-in, then try again.</p>
          )}
        </div>
        <button
          className="primary"
          disabled={status === null}
          onClick={() => {
            setStatus(null);
            setAttempt(attempt + 1);
          }}
        >
          <RefreshCw /> Refresh
        </button>
      </div>
      {status && (
        <>
          <dl className="adminList databaseDetails">
            {[
              ["Total database size", storage(status.bytes)],
              ["Server version", status.version],
              ["Last applied migration", status.migration ?? "Unavailable"],
              [
                "App connection pool",
                status.used +
                  " in use · " +
                  status.idle +
                  " idle · " +
                  status.max +
                  " max",
              ],
              ["Waiting for a connection", status.waiting],
            ].map(([label, value]) => (
              <div className="between" key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <section className="adminList databaseTables">
            <h2>Tables{status.tables && " (" + status.tables.length + ")"}</h2>
            {!status.tables ? (
              <p>Table details are unavailable.</p>
            ) : (
              <>
                <p>
                  Largest tables first.{" "}
                  {status.engine === "MySQL"
                    ? "Row counts and sizes are estimates."
                    : status.engine === "PostgreSQL"
                      ? "Row counts are estimates for the current schema."
                      : "Row counts are exact."}{" "}
                  A dash means the metric is unavailable.
                </p>
                <div tabIndex={0} role="region" aria-label="Table storage">
                  <table>
                    <thead>
                      <tr>
                        {["Table", "Rows", "Data", "Indexes", "Total"].map(
                          (label) => (
                            <th scope="col" key={label}>
                              {label}
                            </th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {status.tables.map((t) => (
                        <tr key={t.name}>
                          <th scope="row">{t.name}</th>
                          <td>{t.rows?.toLocaleString() ?? "—"}</td>
                          <td>{t.data == null ? "—" : storage(t.data)}</td>
                          <td>
                            {t.indexes == null ? "—" : storage(t.indexes)}
                          </td>
                          <td>
                            {t.data == null || t.indexes == null
                              ? "—"
                              : storage(t.data + t.indexes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
