import { catalogueUrl } from "./routes.mjs";
import { useState, useEffect, useRef } from "react";
import {
  Palette,
  Layers,
  ArrowLeftRight,
  BrickWall,
  BadgeCheck,
  Boxes,
  Blocks,
  PersonStanding,
  ChevronLeft,
  ChevronRight,
  Search,
  SlidersHorizontal,
  ImageOff,
} from "lucide-react";
import { Hero } from "./hero";

const sections = [
  ["sets", "Sets", Boxes],
  ["parts", "Parts", Blocks],
  ["figures", "Minifigures", PersonStanding],
];
const metrics = {
  sets: [
    [Boxes, "sets", "set"],
    [Layers, "themes", "theme"],
    [BrickWall, "pieces", "piece"],
  ],
  parts: [
    [Blocks, "parts", "part"],
    [Palette, "colours", "colour"],
    [ArrowLeftRight, "withAlternates", "with alternates", true],
  ],
  figures: [
    [PersonStanding, "figures", "minifigure"],
    [Boxes, "figureSets", "set with figures", "sets with figures"],
    [BadgeCheck, "singleSet", "in one set only", true],
  ],
};
function Picture({ item }) {
  const [broken, fail] = useState(false);
  if (item.image && !broken)
    return (
      <img src={item.image} alt="" loading="lazy" onError={() => fail(true)} />
    );
  return item.rgb ? (
    <span
      className="colourSample"
      style={{ backgroundColor: "#" + item.rgb }}
    />
  ) : (
    <ImageOff aria-label="No image" />
  );
}
function ItemHero({ data }) {
  const { item, groups, usage } = data;
  const sum = (rows) => rows.reduce((total, r) => total + r.qty, 0);
  const metric = (Icon, count, label) => [
    Icon,
    count,
    label + (count === 1 ? "" : "s"),
  ];
  let stats, type;
  if (item.kind === "sets") {
    type = "Set";
    stats = [metric(BrickWall, item.pieces ?? "—", "piece")];
    if (
      groups.Parts.length ||
      groups.Spares.length ||
      groups.Minifigures.length
    ) {
      stats.push(
        metric(Blocks, sum(groups.Spares), "spare"),
        metric(PersonStanding, sum(groups.Minifigures), "minifigure"),
      );
    }
  } else if (item.kind === "parts") {
    type = "Part";
    stats = [
      metric(Boxes, usage.builds + usage.spares, "set"),
      metric(Palette, data.Colours.length, "colour"),
      metric(ArrowLeftRight, data.Alternates.length, "alternate"),
    ];
  } else {
    type = "Minifigure";
    stats = [
      metric(Blocks, item.pieces, "piece"),
      metric(Boxes, groups.Sets.length, "set"),
      [PersonStanding, sum(groups.Sets), "across all sets"],
    ];
  }
  return (
    <Hero
      eyebrow={[type + " " + item.id, item.theme, item.year]
        .filter(Boolean)
        .join(" · ")}
      title={item.name}
      stats={stats}
      artwork={
        <div className="itemArtwork">
          <Picture item={item} />
        </div>
      }
    />
  );
}

function Card({ item, open }) {
  return (
    <a
      href={catalogueUrl(item)}
      className="catalogueCard"
      onClick={(e) => open(e, item)}
    >
      <div className="cataloguePhoto">
        <Picture item={item} />
        {item.qty && <b>× {item.qty}</b>}
      </div>
      <small>{item.id}</small>
      <strong>{item.name}</strong>
      {!!item.spares && (
        <small>
          {item.onlySpares
            ? "Spare only"
            : "+" + item.spares + " spare" + (item.spares === 1 ? "" : "s")}
        </small>
      )}
      <small>
        {item.rgb && <i style={{ backgroundColor: "#" + item.rgb }} />}
        {item.detail}
      </small>
    </a>
  );
}
function PartSection({ title, items, open, empty }) {
  if (!items) return null;
  if (!items.length) return <p>{empty}</p>;
  return (
    <details className="partSection">
      <summary>
        {title} ({items.length})
      </summary>
      <div className="catalogueGrid">
        {items.map((item) => (
          <Card key={item.id + ":" + item.detail} item={item} open={open} />
        ))}
      </div>
    </details>
  );
}
function Pager({ page, total, change }) {
  const pages = Math.ceil(total / 24);
  if (pages <= 1) return null;
  return (
    <div className="flex">
      <button
        aria-label="Previous page"
        className="outline"
        disabled={!page}
        onClick={() => change(page - 1)}
      >
        <ChevronLeft />
      </button>
      <span>
        {page + 1} / {pages}
      </span>
      <button
        aria-label="Next page"
        className="outline"
        disabled={page + 1 >= pages}
        onClick={() => change(page + 1)}
      >
        <ChevronRight />
      </button>
    </div>
  );
}

function CatalogueFilters({ api, kind, updated, filters, change }) {
  const [choices, setChoices] = useState({});
  const [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    api("catalogueFilters", { kind })
      .then((r) => {
        if (active) {
          setChoices(r);
          fail("");
        }
      })
      .catch((e) => active && fail(e.message));
    return () => {
      active = false;
    };
  }, [api, kind, updated]);
  function update(key, value) {
    const next = { ...filters };
    if (value === "") delete next[key];
    else next[key] = value;
    change(next);
  }
  function select(key, label, all, options = []) {
    return (
      <label>
        {label}
        <select
          value={filters[key] ?? ""}
          onChange={(e) => update(key, e.target.value)}
        >
          <option value="">{all}</option>
          {options.map((option) => {
            const [value, text] = Array.isArray(option)
              ? option
              : [option, option];
            return (
              <option key={value} value={value}>
                {text}
              </option>
            );
          })}
        </select>
      </label>
    );
  }
  function quantity(key, label) {
    return (
      <label>
        {label}
        <input
          type="number"
          min="0"
          max="9999999"
          placeholder="Any"
          value={filters[key] ?? ""}
          onChange={(e) => {
            if (e.target.value === "") update(key, "");
            else if (e.target.validity.valid)
              update(key, e.target.valueAsNumber);
          }}
        />
      </label>
    );
  }
  return (
    <div
      className="catalogueFilters"
      role="group"
      aria-label="Catalogue filters"
    >
      {kind === "parts" ? (
        <>
          {select("colour", "Colour", "All colours", choices.colours)}
          {select("relationship", "Related parts", "Any relationship", [
            ["A", "Has alternates"],
            ["M", "Mould variations"],
            ["P", "Print variations"],
            ["T", "Pattern variations"],
          ])}
        </>
      ) : (
        <>
          {select("theme", "Theme", "All themes", choices.themes)}
          {select("year", "Release year", "All years", choices.years)}
          {quantity("minPieces", "Min pieces")}
          {quantity("maxPieces", "Max pieces")}
          {kind === "figures" &&
            select("appearances", "Set appearances", "Any number", [
              ["one", "One set"],
              ["multiple", "Multiple sets"],
            ])}
        </>
      )}
      <button
        className="outline"
        disabled={!Object.keys(filters).length}
        onClick={() => change({})}
      >
        Clear filters
      </button>
      {kind === "figures" && (
        <small>
          Theme and year apply to sets containing the minifigure. Piece counts
          refer to the minifigure itself.
        </small>
      )}
      {filters.minPieces > filters.maxPieces && (
        <small role="alert">
          Minimum pieces must be less than or equal to maximum pieces.
        </small>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}

export function Browser({
  api,
  tab,
  changeTab,
  children,
  updated,
  entry,
  onNavigate,
}) {
  const [kind, label] = sections[tab];
  const [current, navigate] = useState(() => ({
    kind,
    page: 0,
    q: "",
    filters: {},
    ...entry,
    ...history.state?.catalogueView,
  }));
  const previous = history.state?.catalogueParent;
  const [data, set] = useState(null),
    [error, fail] = useState("");
  const anchor = useRef();
  const { id, q, page, group, filters } = current;
  const activeFilters = Object.keys(filters).length;
  const [showFilters, toggleFilters] = useState(activeFilters > 0);
  const partPage = id && current.kind === "parts";
  const spareOnly = partPage && group === "spares";
  const results = useRef();
  const local = id && !partPage && current.kind !== "colours";
  const query = local ? "" : q,
    offset = local ? 0 : page;
  useEffect(() => {
    let active = true;
    if (!partPage) set(null);
    else set((old) => old && { ...old, loading: true, rows: [] });
    fail("");
    const timer = setTimeout(
      () =>
        api("browseCatalogue", {
          kind: current.kind,
          id,
          filters,
          spareOnly: !!spareOnly,
          q: query,
          page: offset,
        })
          .then((r) => {
            if (active) set(r);
          })
          .catch((e) => {
            if (active) fail(e.message);
          }),
      query || activeFilters ? 220 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    api,
    current.kind,
    id,
    query,
    offset,
    updated,
    spareOnly,
    partPage,
    filters,
    activeFilters,
  ]);
  const [counts, remember] = useState({});
  useEffect(() => {
    if (data?.counts) remember(data.counts);
  }, [data]);
  function update(values) {
    navigate({ ...current, ...values });
  }
  function scroll() {
    anchor.current?.scrollIntoView({ block: "start" });
  }
  function open(e, item) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0)
      return;
    e.preventDefault();
    history.replaceState(
      { ...history.state, catalogueView: { q, page, group, filters } },
      "",
    );
    history.pushState({ catalogueParent: id || label }, "", catalogueUrl(item));
    onNavigate();
    window.scrollTo(0, 0);
  }
  const groups = Object.entries(data?.groups || {}).filter(
    ([, items]) => items.length,
  );
  const selected = group || groups[0]?.[0];
  const filtered = data?.groups?.[selected]?.filter((r) =>
    [r.name, r.id, r.detail]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  const total = filtered?.length ?? data?.total ?? 0;
  const rows = filtered?.slice(page * 24, page * 24 + 24) || data?.rows || [];
  const pager = (
    <Pager
      page={page}
      total={total}
      change={(n) => {
        update({ page: n });
        if (partPage) results.current?.scrollIntoView({ block: "start" });
        else scroll();
      }}
    />
  );
  return (
    <>
      {data?.item && data.item.kind !== "colours" ? (
        <ItemHero data={data} />
      ) : (
        <Hero
          eyebrow="Catalogue"
          title={label}
          stats={metrics[kind].map(([Icon, key, singular, plural]) => [
            Icon,
            counts[key] ?? "…",
            plural === true || counts[key] === 1
              ? singular
              : plural || singular + "s",
          ])}
        />
      )}
      <div className="catalogueBrowser" ref={anchor}>
        {!id && (
          <div className="catalogueTabs">
            {sections.map(([k, l, Icon], n) => (
              <button
                key={k}
                aria-pressed={tab === n}
                onClick={() => {
                  if (tab === n) return;
                  navigate({ kind: k, page: 0, q: "", filters: {} });
                  changeTab(n);
                  window.scrollTo(0, 0);
                }}
              >
                <Icon />
                {l}
              </button>
            ))}
          </div>
        )}
        {children}
        {!!id && (
          <button
            className="back"
            onClick={() => {
              if (previous) history.back();
              else changeTab(tab);
              scroll();
            }}
          >
            <ChevronLeft />
            Back to {previous || label}
          </button>
        )}
        {data?.item?.kind === "colours" && (
          <div className="catalogueHeading">
            <div className="cataloguePhoto">
              <Picture item={data.item} />
            </div>
            <div>
              <small>{data.item.id}</small>
              <h2>{data.item.name}</h2>
              <p>{data.item.detail}</p>
            </div>
          </div>
        )}
        {!!data?.Alternates?.length && (
          <>
            <h3>Alternates ({data.Alternates.length})</h3>
            <p>Check the fit for your build before substituting.</p>
            <div className="catalogueGrid">
              {data.Alternates.map((r) => (
                <Card key={r.id} item={r} open={open} />
              ))}
            </div>
          </>
        )}
        <PartSection
          title="Available colours"
          empty="No colours are listed for this part."
          items={data?.Colours}
          open={open}
        />
        {data?.Colours?.length === 1 && (
          <p>No alternative colours are listed for this part.</p>
        )}
        <PartSection
          title="Variations"
          empty="No variations are listed for this part."
          items={data?.Variations}
          open={open}
        />
        {data?.usage && (
          <>
            <h3 ref={results} style={{ scrollMarginTop: 120 }}>
              Sets containing this part ({data.usage.builds + data.usage.spares}
              )
            </h3>
            {!!(data.usage.builds || data.usage.spares) && (
              <div className="tabs wrap">
                <button
                  disabled={!data.usage.builds}
                  className={!data.usage.onlySpares ? "chosen" : ""}
                  onClick={() => update({ group: "builds", q: "", page: 0 })}
                >
                  Used in build ({data.usage.builds})
                </button>
                <button
                  disabled={!data.usage.spares}
                  className={data.usage.onlySpares ? "chosen" : ""}
                  onClick={() => update({ group: "spares", q: "", page: 0 })}
                >
                  Spare only ({data.usage.spares})
                </button>
              </div>
            )}
          </>
        )}
        {groups.length > 0 && (
          <div className="tabs wrap">
            {groups.map(([name, items]) => (
              <button
                key={name}
                className={name === selected ? "chosen" : ""}
                onClick={() => update({ group: name, q: "", page: 0 })}
              >
                {name} ({items.length})
              </button>
            ))}
          </div>
        )}
        {(partPage
          ? !!(data?.usage?.builds || data?.usage?.spares)
          : !local || groups.length > 0) && (
          <div className="catalogueTools">
            <div className="search">
              <Search />
              <input
                type="search"
                maxLength={100}
                aria-label="Search catalogue"
                placeholder={
                  partPage || (current.kind === "sets" && !id)
                    ? "Set number, name, theme or year"
                    : "Name or number"
                }
                value={q}
                onChange={(e) => update({ q: e.target.value, page: 0 })}
              />
            </div>
            {!id && (
              <button
                className="outline"
                aria-expanded={showFilters}
                onClick={() => toggleFilters(!showFilters)}
              >
                <SlidersHorizontal />
                Filters{activeFilters ? " (" + activeFilters + ")" : ""}
              </button>
            )}
            {data && (
              <small>
                {total.toLocaleString()} {total === 1 ? "result" : "results"}
              </small>
            )}
            {pager}
          </div>
        )}
        {!id && showFilters && (
          <CatalogueFilters
            {...{ api, kind, updated, filters }}
            change={(filters) => update({ filters, page: 0 })}
          />
        )}
        {error ? (
          <p role="alert">{error}</p>
        ) : !data || data.loading ? (
          <p role="status">Loading catalogue…</p>
        ) : data.missing ? (
          <p>That entry is no longer listed.</p>
        ) : partPage && !rows.length ? (
          <p>{q ? "No matching sets." : "No sets are listed for this part."}</p>
        ) : !rows.length ? (
          <p>
            {q || activeFilters
              ? "No matching entries."
              : !updated
                ? "Refresh inventory to load Rebrickable data."
                : "No entries listed."}
          </p>
        ) : (
          <>
            <div className="catalogueGrid">
              {rows.map((r, i) => (
                <Card key={r.id + "-" + i} item={r} open={open} />
              ))}
            </div>
            {pager}
          </>
        )}
      </div>
    </>
  );
}
