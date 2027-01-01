export const paths = [
  "/",
  "/explore",
  "/friends",
  "/requests",
  "/loans",
  "/swaps",
  "/stats",
  "/dashboard",
  "/users",
  "/catalogue",
  "/database",
];

const tabs = {
  9: ["sets", "parts", "minifigures"],
  3: ["incoming", "outgoing", "history"],
  4: ["lent", "borrowed", "history"],
  5: ["incoming", "outgoing", "history"],
};

const cataloguePaths = {
  sets: "sets",
  parts: "parts",
  figures: "minifigures",
  colours: "colours",
};
export function catalogueUrl({ kind, id }) {
  return "/catalogue/" + cataloguePaths[kind] + "/" + encodeURIComponent(id);
}

export function readRoute({ pathname, search }) {
  const detail = pathname.match(
    /^\/catalogue\/(sets|parts|minifigures|colours)\/([^/]+)$/,
  );
  if (detail) {
    const kind = Object.keys(cataloguePaths).find(
      (k) => cataloguePaths[k] === detail[1],
    );
    let id;
    try {
      id = decodeURIComponent(detail[2]);
    } catch {
      id = detail[2];
    }
    return {
      page: 9,
      owner: "",
      tab: kind === "colours" ? 1 : tabs[9].indexOf(detail[1]),
      entry: { kind, id },
    };
  }
  const page = Math.max(0, paths.indexOf(pathname));
  const params = new URLSearchParams(search);
  return {
    page,
    owner: page === 2 ? params.get("owner") || "" : "",
    tab: Math.max(0, tabs[page]?.indexOf(params.get("tab")) ?? 0),
  };
}

export function routeUrl({ page, owner, tab, entry }) {
  if (page === 9 && entry) return catalogueUrl(entry);
  const params = new URLSearchParams();
  if (owner) params.set("owner", owner);
  if (tab) params.set("tab", tabs[page][tab]);
  return paths[page] + (params.size ? "?" + params : "");
}
