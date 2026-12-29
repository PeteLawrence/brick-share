import { useState, useEffect } from "react";

import { RefreshCw } from "lucide-react";
import { Browser } from "./catalogue";

export function Catalogue({ api, tab, changeTab, entry, onNavigate }) {
  const [expanded, expand] = useState(null);
  const [info, set] = useState(null),
    [error, fail] = useState("");
  useEffect(() => {
    let timer,
      active = true;
    async function poll() {
      try {
        const r = await api("inventoryStatus");
        if (active) {
          fail("");
          set(r);
        }
      } catch (e) {
        if (active) {
          fail(e.message);
          timer = setTimeout(poll, 5000);
        }
      }
    }
    if (info?.running) timer = setTimeout(poll, 3000);
    else if (!info) poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [info]);
  return (
    <div className="inventoryRefresh">
      <Browser
        key={entry ? entry.kind + ":" + entry.id : tab}
        {...{ api, tab, changeTab, entry, onNavigate }}
        updated={info?.updated}
      >
        <details
          className="catalogueUpdate"
          open={expanded ?? !!(info && (info.running || !info.updated))}
          onToggle={(e) => expand(e.currentTarget.open)}
        >
          <summary>
            <RefreshCw size={16} />
            Inventory refresh
            {info?.running && <small role="status">{info.status}</small>}
          </summary>
          <section className="tile catalogueRefresh">
            <p>
              Download the latest sets, parts, minifigures and spare quantities.
              Your collection, missing pieces and catalogue edits are preserved.
            </p>
            <div>
              <strong>Last successful refresh</strong>
              <p>
                {info?.updated
                  ? new Date(+info.updated).toLocaleString()
                  : info
                    ? "Never"
                    : "Checking…"}
              </p>
            </div>
            <div role="status">
              <p>{error || info?.status || "Source · Rebrickable"}</p>
              {info?.running && (
                <small>You can leave this page while the refresh runs.</small>
              )}
            </div>
            <button
              className="primary"
              disabled={!info || info.running}
              onClick={async () => {
                fail("");
                set({ ...info, running: true, status: "Starting…" });
                try {
                  set(await api("refreshInventory"));
                } catch (e) {
                  fail(e.message);
                  set(null);
                }
              }}
            >
              <RefreshCw />
              {info?.running ? "Refreshing inventory…" : "Refresh inventory"}
            </button>
          </section>
        </details>
      </Browser>
    </div>
  );
}

function AlternateImage({ part }) {
  const [failed, setFailed] = useState(null);
  if (!part.image || failed === part.image)
    return <small className="noPartImage">No image</small>;
  return (
    <img
      loading="lazy"
      src={part.image}
      alt={part.color + " " + part.num}
      onError={() => setFailed(part.image)}
    />
  );
}

function SpareSearch({ api, copy, part, options, change, busy, attach }) {
  const [result, set] = useState(null),
    [limit, show] = useState(12),
    [q, search] = useState("");
  const key = part.key;
  useEffect(() => {
    let active = true;
    set(null);
    show(12);
    const timer = setTimeout(
      () =>
        api("spares", { copy, key, options })
          .then((data) => active && set(data))
          .catch((e) => active && set({ error: e.message })),
      150,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [copy, key, options, api]);
  const catalogue =
    result?.catalogue?.filter((m) =>
      [m.num, m.color, m.name]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
    ) || [];
  function candidate(m, i) {
    return (
      <div className="candidate" key={i}>
        <AlternateImage part={m} />
        <div>
          <strong>
            {m.color} · {m.num}
          </strong>
          <p>{m.name}</p>
          {m.code && (
            <p>
              {m.qty} spare{m.qty === 1 ? "" : "s"} in {m.title} ({m.code})
            </p>
          )}
          <small>{m.reasons.join(" · ") || "Exact match"}</small>
        </div>
        {m.reasons.length > 0 &&
          (part.alternate?.key === m.key ? (
            <small>Attached</small>
          ) : (
            <button disabled={busy} onClick={() => attach(m.key)}>
              {part.alternate ? "Replace" : "Attach"}
            </button>
          ))}
      </div>
    );
  }
  return (
    <div className="spareSearch">
      <strong>Match spares</strong>
      <div className="tabs" role="group" aria-label="Colour matching">
        {["exact", "similar", "ignore"].map((v, i) => (
          <button
            key={v}
            aria-pressed={options.colour === v}
            className={options.colour === v ? "chosen" : ""}
            onClick={() => change({ ...options, colour: v })}
          >
            {["Exact colour", "Similar", "Any colour"][i]}
          </button>
        ))}
      </div>
      {options.colour === "similar" && (
        <small>Matches nearby RGB colours with the same transparency.</small>
      )}
      {Object.entries({
        prints: "Ignore prints and patterns",
        moulds: "Ignore mould variations",
        alternates: "Include alternate parts",
      }).map(([k, label]) => (
        <label key={k}>
          <input
            type="checkbox"
            checked={!!options[k]}
            onChange={(e) => change({ ...options, [k]: e.target.checked })}
          />
          {label}
        </label>
      ))}
      {options.alternates && (
        <small>
          Check the fit before using an alternate. Some parts work only in
          certain builds.
        </small>
      )}
      <small>
        Attaching a reference keeps the original marked missing and leaves
        spares available.
      </small>
      {!result ? (
        <p role="status">Checking your collection…</p>
      ) : result.error ? (
        <p role="alert">{result.error}</p>
      ) : (
        <>
          {result.needsRefresh && (
            <p>
              Ask an admin to refresh inventory to enable alternate matching.
            </p>
          )}
          <strong>In your other sets</strong>
          {result.matches.length ? (
            result.matches.map(candidate)
          ) : (
            <p>No matching spares in your other sets.</p>
          )}
          {!!result.catalogue.length && (
            <details>
              <summary>
                Other catalogue options ({result.catalogue.length})
              </summary>
              <input
                type="search"
                placeholder="Filter by part or colour"
                aria-label="Filter catalogue options"
                value={q}
                onChange={(e) => {
                  search(e.target.value);
                  show(12);
                }}
              />
              {catalogue.slice(0, limit).map(candidate)}
              {!catalogue.length && <p>No options match this filter.</p>}
              {catalogue.length > limit && (
                <button onClick={() => show(limit + 12)}>
                  Show more options
                </button>
              )}
            </details>
          )}
        </>
      )}
    </div>
  );
}

export function Inventory({ api, item, refresh }) {
  const [parts, set] = useState(null),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [q, search] = useState(""),
    [filter, select] = useState("All"),
    [limit, show] = useState(50),
    [expanded, expand] = useState(null),
    [options, change] = useState({ colour: "exact" });
  const copy = item.id;
  useEffect(() => {
    let active = true;
    api("parts", { copy })
      .then((r) => active && set(r.parts))
      .catch((e) => active && fail(e.message));
    return () => {
      active = false;
    };
  }, [copy, item.revision]);
  async function run(key, quantity, alternate) {
    wait(true);
    fail("");
    try {
      if (quantity === undefined)
        await api("attachAlternate", { copy, key, alternate });
      else await api("markPart", { copy, key, quantity });
      expand(null);
      await refresh();
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  const rows = parts?.filter(
    (p) =>
      (filter === "All" || (filter === "Missing" ? p.missing : p.spare)) &&
      [p.num, p.name, p.color]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  return (
    <div className="form">
      {error && <p role="alert">{error}</p>}
      {!parts ? (
        !error && "Loading parts…"
      ) : !parts.length ? (
        <p>
          No parts listed. An administrator can refresh the Rebrickable
          catalogue.
        </p>
      ) : (
        <>
          <input
            type="search"
            aria-label="Search parts"
            placeholder="Part number, name or colour"
            value={q}
            onChange={(e) => {
              search(e.target.value);
              show(50);
            }}
          />
          <div className="tabs">
            {["All", "Missing", "Spares"].map((v) => (
              <button
                className={filter === v ? "chosen" : ""}
                key={v}
                onClick={() => {
                  select(v);
                  show(50);
                }}
              >
                {v}
              </button>
            ))}
          </div>
          <small>
            {rows.length} entries · Changes save immediately and close pending
            ownership offers.
          </small>
          {rows.slice(0, limit).map((p) => (
            <div className="piece" key={p.key}>
              {p.image ? (
                <img
                  loading="lazy"
                  alt={p.num}
                  src={p.image}
                  onError={(e) => (e.target.style.visibility = "hidden")}
                />
              ) : (
                <small>No image</small>
              )}
              <div>
                <strong>{p.name}</strong>
                <br />
                <small>
                  {p.color} · {p.num}
                  {!!p.spare && " · Spare"}
                </small>
                <div>{p.qty ? p.qty + " in set" : "No longer listed"}</div>
                {!!p.missing && (
                  <button
                    aria-expanded={expanded === p.key}
                    disabled={busy}
                    onClick={() => expand(expanded === p.key ? null : p.key)}
                  >
                    {expanded === p.key ? "Close search" : "Find spares"}
                  </button>
                )}
              </div>
              <div className="missingCount">
                <small>Missing</small>
                <div className="counter">
                  <button
                    aria-label={"Decrease missing " + p.num}
                    disabled={busy || !p.missing}
                    onClick={() => run(p.key, Math.min(p.qty, p.missing - 1))}
                  >
                    −
                  </button>
                  <strong>{p.missing}</strong>
                  <button
                    aria-label={"Increase missing " + p.num}
                    disabled={busy || p.missing >= p.qty}
                    onClick={() => run(p.key, p.missing + 1)}
                  >
                    +
                  </button>
                </div>
              </div>
              {p.alternate && (
                <div className="candidate savedPart">
                  <AlternateImage part={p.alternate} />
                  <div>
                    <small>Attached alternate</small>
                    <p>
                      <strong>
                        {p.alternate.color} · {p.alternate.num}
                      </strong>{" "}
                      {p.alternate.name}
                    </p>
                  </div>
                  <button
                    disabled={busy}
                    onClick={() => run(p.key, undefined, null)}
                  >
                    Remove reference
                  </button>
                </div>
              )}
              {!!p.missing && expanded === p.key && (
                <SpareSearch
                  {...{ api, copy, options, change, busy }}
                  part={p}
                  attach={(choice) => run(p.key, undefined, choice)}
                />
              )}
            </div>
          ))}
          {rows.length > limit && (
            <button onClick={() => show(limit + 50)}>Show more parts</button>
          )}
        </>
      )}
    </div>
  );
}

export function Minifigures({ api, code }) {
  const [figures, set] = useState(null);
  const [error, fail] = useState(false);
  useEffect(() => {
    let active = true;
    api("minifigs", { code })
      .then((r) => active && set(r.figures))
      .catch(() => active && fail(true));
    return () => {
      active = false;
    };
  }, [code]);
  if (error) return <small>Couldn’t load minifigures.</small>;
  if (!figures) return <p role="status">Loading minifigures…</p>;
  if (!figures.length) return <p>No minifigures listed for this set.</p>;
  return (
    <div>
      <h3>Minifigures ({figures.reduce((sum, f) => sum + f.qty, 0)})</h3>
      <ul className="minifigures">
        {figures.map((f) => (
          <li key={f.number}>
            {f.image ? (
              <img
                src={f.image}
                alt={f.name}
                loading="lazy"
                onError={(e) => (e.currentTarget.hidden = true)}
              />
            ) : null}
            <div>
              <strong>{f.name}</strong>
              <br />
              <small>
                {f.number} · {f.pieces} {f.pieces === 1 ? "piece" : "pieces"}{" "}
                each
              </small>
            </div>
            <strong>× {f.qty}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
