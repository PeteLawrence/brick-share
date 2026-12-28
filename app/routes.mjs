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
];

const tabs = {
  3: ["incoming", "outgoing", "history"],
  4: ["lent", "borrowed", "history"],
  5: ["incoming", "outgoing", "history"],
};

export function readRoute({ pathname, search }) {
  const page = Math.max(0, paths.indexOf(pathname));
  const params = new URLSearchParams(search);
  return {
    page,
    owner: page === 2 ? params.get("owner") || "" : "",
    tab: Math.max(0, tabs[page]?.indexOf(params.get("tab")) ?? 0),
  };
}

export function routeUrl({ page, owner, tab }) {
  const params = new URLSearchParams();
  if (owner) params.set("owner", owner);
  if (tab) params.set("tab", tabs[page][tab]);
  return paths[page] + (params.size ? "?" + params : "");
}
