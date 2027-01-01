"use client";
import { Inventory, Catalogue, Minifigures } from "./inventory";
import { readRoute, routeUrl } from "./routes.mjs";
import { useState, useEffect, useRef } from "react";
import {
  Database,
  Search,
  Send,
  History,
  ChartColumn,
  Repeat2,
  Camera,
  Plus,
  SlidersHorizontal,
  ChevronDown,
  LayoutGrid,
  List,
  Ellipsis,
  Bell,
  Box,
  Boxes,
  Compass,
  Users,
  ArrowLeftRight,
  Inbox,
  X,
  CheckCircle2,
  Hammer,
  CircleDashed,
  Lock,
  EyeOff,
  HandHeart,
  Blocks,
  PersonStanding,
  Pencil,
  BrickWall,
  ArrowUpDown,
  Settings,
  LogOut,
  TriangleAlert,
  ChevronLeft,
  PackageOpen,
  ShieldCheck,
  LayoutDashboard,
  BookOpen,
  Shuffle,
} from "lucide-react";

import { Gallery, Stats, Swaps, SwapForm } from "./features";
import { identifier } from "./items";
import { Hero } from "./hero";
const nav = [
    "My Collection",
    "Explore",
    "Friends",
    "Requests",
    "Loans",
    "Swaps",
    "Stats",
  ],
  icons = [Boxes, Compass, Users, Inbox, ArrowLeftRight, Repeat2, ChartColumn];
const builds = ["Unbuilt", "Building", "Built"],
  sharingLabels = ["Not for sharing", "For sharing", "Hidden"],
  statuses = [
    sharingLabels[1],
    sharingLabels[0],
    "On loan",
    "Reserved",
    sharingLabels[2],
  ];
const empty = {
  theme: "",
  build: "",
  status: "",
  completeness: "",
  owner: "",
};
const num = (i) => i.code.replace(/-1$/, "");
const count = (n) => n.toLocaleString("en-US");
const date = (n) =>
  new Date(+n).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
async function api(action, props = {}) {
  const res = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-brick": "1" },
    body: JSON.stringify({ action, ...props }),
  });
  const data = await res.json();
  if (data.error) throw Error(data.error);
  return data;
}
function Logo() {
  return (
    <span className="logo">
      <img src="/icon.svg" alt="" />
      BrickShare
    </span>
  );
}
function Avatar({ person }) {
  return (
    <span
      className="avatar"
      style={{
        background: ["#ffdf76", "#c4e1ff", "#ccefd9", "#ffd8cd"][
          person.name.charCodeAt(0) % 4
        ],
      }}
    >
      {person.name
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((x) => x[0])
        .join("")
        .toUpperCase()}
    </span>
  );
}
function Photo({ item }) {
  return (
    <img
      referrerPolicy="no-referrer"
      src={item.image || "/icon.svg"}
      alt={item.title}
      onError={(e) => {
        const fallback = "/icon.svg";
        if (e.currentTarget.getAttribute("src") !== fallback)
          e.currentTarget.src = fallback;
      }}
    />
  );
}
function Badge({ status }) {
  return (
    <span className={"badge b" + statuses.indexOf(status)}>
      {status === "Hidden" ? (
        <EyeOff size={12} />
      ) : status === "Not for sharing" ? (
        <Lock size={12} />
      ) : (
        <i />
      )}
      {status}
    </span>
  );
}
function Build({ value, item }) {
  const Icon = [CircleDashed, Hammer, CheckCircle2][builds.indexOf(value)];
  return (
    <span className="flex">
      <Icon size={15} />
      {item.build}
    </span>
  );
}
function Select({ label, value, choices, change, all }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => change(e.target.value)}>
        {all && <option value="">{all}</option>}
        {choices.map((x) => (
          <option key={x.id || x} value={x.id || x}>
            {x.name || x}
          </option>
        ))}
      </select>
    </label>
  );
}
function Modal({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <div className="between">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
function Completeness({ item }) {
  if (item.complete) return <p>Complete</p>;
  const parts = item.missingParts || [];
  const count = parts.reduce((sum, p) => sum + p.missing, 0);
  return (
    <details className="missingParts">
      <summary>
        Incomplete ·{" "}
        {count
          ? count + " missing " + (count === 1 ? "piece" : "pieces")
          : "Missing pieces"}
      </summary>
      {parts.length ? (
        <ul>
          {parts.map((p) => (
            <li key={JSON.stringify([p.num, p.color, p.spare])}>
              {p.missing} × {p.color} {p.num}
              {p.spare ? " (spare)" : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p>{item.missing || "Missing pieces unspecified"}</p>
      )}
    </details>
  );
}
function Details({ i }) {
  return (
    <>
      <div className="preview">
        <Photo item={i} />
      </div>
      <p className="meta">
        #{num(i)} · {i.theme}
      </p>
      <h2>{i.title}</h2>
      <p>
        {count(i.pieces || 0)} pieces · {i.age ? i.age + "+" : "Age unknown"} ·
        Released{" "}
        {i.launch?.length === 10
          ? new Date(i.launch + "T12:00").toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            })
          : i.launch}
      </p>
    </>
  );
}
function BuildLinks({ i }) {
  const slug = i.title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const url =
    "https://rebrickable.com/sets/" +
    encodeURIComponent(i.code) +
    "/" +
    (slug ? slug + "/" : "") +
    "#alt_builds";
  return (
    <div className="buildLinks" role="group" aria-label="Building resources">
      <a
        className="outline"
        target="_blank"
        rel="noopener noreferrer"
        href={
          "https://www.lego.com/service/buildinginstructions/" +
          encodeURIComponent(num(i))
        }
      >
        <BookOpen /> Building instructions
      </a>
      <a
        className="outline"
        target="_blank"
        rel="noopener noreferrer"
        href={url}
        title="View alternate builds on Rebrickable"
      >
        <Shuffle /> Alternate builds
      </a>
    </div>
  );
}
function Editor({ i, save, active, remove }) {
  const [f, set] = useState({
    sharing: i.sharing ?? 0,
    build: i.build || "Unbuilt",

    notes: i.notes || "",
  });
  return (
    <>
      <Details i={i} />
      <BuildLinks i={i} />
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save(f);
        }}
      >
        <Select
          label="Build status"
          value={f.build}
          choices={builds}
          change={(build) => set({ ...f, build })}
        />
        {!active && (
          <Select
            label="Sharing"
            value={sharingLabels[f.sharing]}
            choices={[statuses[0], statuses[1], statuses[4]]}
            change={(v) => set({ ...f, sharing: sharingLabels.indexOf(v) })}
          />
        )}
        <label>
          Private notes
          <textarea
            value={f.notes}
            onChange={(e) => set({ ...f, notes: e.target.value })}
          />
        </label>
        <div className="between">
          {i.id && !active && (
            <button className="danger" type="button" onClick={remove}>
              Remove set
            </button>
          )}
          <button className="primary" type="submit">
            {i.id ? "Save changes" : "Add to collection"}
          </button>
        </div>
      </form>
    </>
  );
}
function Finder({ pick }) {
  const [q, Q] = useState(""),
    [data, D] = useState(null);
  useEffect(() => {
    let current = true;
    D(null);
    const timer = setTimeout(
      () =>
        api("search", { q })
          .then((r) => current && D(r))
          .catch((e) => current && D({ results: [], warning: e.message })),
      300,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q]);
  return (
    <>
      <strong>LEGO catalogue</strong>
      <div className="search">
        <Search />
        <input
          autoFocus
          placeholder="Set number, name or keyword"
          value={q}
          onChange={(e) => Q(e.target.value)}
        />
      </div>
      <p>{data?.warning || "Search the local LEGO catalogue"}</p>
      <div className="results">
        {!data
          ? "Searching…"
          : !data.results.length
            ? "No matching sets. Try another keyword."
            : data.results.map((i) => (
                <button key={i.code} onClick={() => pick(i)}>
                  <Photo item={i} />
                  <span>
                    {i.title}
                    <small>
                      #{num(i)} · {count(i.pieces || 0)} pieces
                    </small>
                  </span>
                  <Plus />
                </button>
              ))}
      </div>
    </>
  );
}
import { DatabaseStatus } from "./database-status";
import { Management, AddAccount, PrivateLink, Recovery } from "./management";
function Auth({ data, act }) {
  const invite = new URLSearchParams(location.search).get("invite");
  const [reg, R] = useState(!!invite || data.setup);
  const [forgot, setForgot] = useState(false);
  if (forgot) return <Recovery api={api} ready={data.mailReady} Logo={Logo} />;
  return (
    <div className="auth">
      <section>
        <Logo />
        <img className="art" src="/bricks.webp" alt="" />
        <h2>
          {data.demo
            ? "Try BrickShare"
            : data.setup
              ? "Create your administrator account"
              : reg
                ? "Join your group"
                : "Welcome back"}
        </h2>
        {(data.demo || !reg) && (
          <p>
            Catalogue your LEGO sets, see what your friends have, and arrange
            loans or swaps. <a href="/how-it-works">How BrickShare works</a>
          </p>
        )}
        {data.demo ? (
          <button className="primary" onClick={() => act("demo", { id: "m0" })}>
            Sign in to demo
          </button>
        ) : (
          <>
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                act(
                  reg ? "register" : "login",
                  Object.fromEntries(new FormData(e.target)),
                );
              }}
            >
              {reg && (
                <label>
                  Name
                  <input required name="name" maxLength="50" />
                </label>
              )}
              <label>
                Email
                <input required name="email" type="email" />
              </label>
              <label>
                Password
                <input
                  type="password"
                  required
                  name="password"
                  minLength="10"
                  placeholder="At least 10 characters"
                />
              </label>
              {reg && !data.setup && (
                <label>
                  Invitation code
                  <input name="invite" required defaultValue={invite || ""} />
                </label>
              )}
              <button className="primary">
                {reg ? "Create account" : "Sign in"}
              </button>
            </form>
            {!reg && !data.setup && (
              <>
                <button onClick={() => act("passkeyLogin")}>
                  Sign in with a passkey
                </button>
                <button onClick={() => setForgot(true)}>
                  Forgot password?
                </button>
              </>
            )}
            {!data.setup && (
              <button onClick={() => R(!reg)}>
                {reg ? "Back to sign in" : "Join with an invitation"}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
import { Inbox as NotificationInbox, useAlerts } from "./inbox";
export default function Home() {
  const [data, D] = useState(null),
    [{ page, owner, tab, entry }, setRoute] = useState({
      page: 0,
      owner: "",
      tab: 0,
    }),
    [q, Q] = useState(""),
    [filter, F] = useState(empty),
    [sort, S] = useState("Recently added"),
    [list, L] = useState(false),
    [panel, M] = useState(""),
    [selected, I] = useState(null),
    [toast, T] = useState(""),
    [invite, V] = useState(""),
    [menu, U] = useState(false);
  const timer = useRef(),
    busy = useRef(false);
  function say(s) {
    clearTimeout(timer.current);
    T(s);
    timer.current = setTimeout(() => T(""), 4000);
  }
  const sequence = useRef(0);
  const link = useRef(null);
  useAlerts(data, say, () => M("Notifications"));
  async function refresh() {
    const seq = ++sequence.current;
    let r = await api("state");
    if (r.retry) r = await api("state");
    if (seq !== sequence.current) return;
    if (!r.me) {
      M("");
      U(false);
    }
    D(r);
  }
  useEffect(() => {
    restoreRoute();
    window.addEventListener("popstate", restoreRoute);
    link.current = new URLSearchParams(location.search).get("activity");
    refresh().catch((e) => say(e.message));
    let polling = false;
    async function poll() {
      if (!busy.current && !polling) {
        polling = true;
        try {
          await refresh();
        } catch {
        } finally {
          polling = false;
        }
      }
    }
    const t = setInterval(poll, 12000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.removeEventListener("popstate", restoreRoute);
      clearInterval(t);
      document.removeEventListener("visibilitychange", poll);
    };
  }, []);
  async function mark(rows, seen) {
    const ids = rows.map((n) => n.id);
    try {
      await api("read", { ids, seen });
      await refresh();
    } catch (e) {
      say(e.message);
    }
  }
  function visit(n, replace = false) {
    const id = n.activity;
    const trade = data.trades.find((t) => t.id === id);
    const swap = data.swaps.find((s) => s.id === id);
    const offer = swap || data.transfers.find((s) => s.id === id);
    if (!trade && !offer) {
      say("This activity is no longer available.");
      return;
    }
    if (!n.seen)
      mark(
        data.notifications.filter((x) => x.activity === id && !x.seen),
        true,
      );
    go(
      swap ? 5 : trade?.lent ? 4 : 3,
      "",
      trade
        ? ["Lent", "Reserved", "Pending"].includes(trade.status)
          ? +(trade.borrower === data.me)
          : 2
        : offer.status === "Pending"
          ? +(offer.sender === data.me)
          : 2,
      replace,
    );
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const row = document.getElementById("activity-" + id);
        row?.scrollIntoView({ block: "center" });
        row?.classList.add("attention");
        setTimeout(() => row?.classList.remove("attention"), 3000);
      }),
    );
  }
  useEffect(() => {
    if (!data?.me || !link.current) return;
    const n = data.notifications.find((n) => n.activity === link.current);
    link.current = null;
    if (n) visit(n, true);
    else {
      go(0, "", 0, true);
      say("This notification isn’t available for this account.");
    }
  }, [data]);
  function showPage(route) {
    setRoute(route);
    M("");
    U(false);
    Q("");
    F(empty);
  }
  function restoreRoute() {
    showPage(readRoute(location));
  }
  function navigate(route, replace = false) {
    const url = routeUrl(route);
    if (replace) history.replaceState(null, "", url);
    else if (url !== location.pathname + location.search + location.hash)
      history.pushState(null, "", url);
  }
  function B(tab) {
    const route = { page, owner, tab };
    navigate(route);
    setRoute(route);
  }
  function go(page, owner = "", tab = 0, replace = false) {
    const route = { page, owner, tab };
    navigate(route, replace);
    showPage(route);
    window.scrollTo(0, 0);
  }
  async function act(a, b = {}, note) {
    if (busy.current) return;
    busy.current = true;
    try {
      if (a === "passkeyLogin" || a === "addPasskey") {
        const {
          browserSupportsWebAuthn,
          startRegistration,
          startAuthentication,
        } = await import("@simplewebauthn/browser");
        if (!browserSupportsWebAuthn())
          throw Error(
            "Passkeys require HTTPS or localhost and a supported browser.",
          );
        const { options } = await api(a, b);
        const start =
          a === "addPasskey" ? startRegistration : startAuthentication;
        try {
          b = { response: await start({ optionsJSON: options }) };
        } catch (error) {
          throw Error(
            error.name === "InvalidStateError"
              ? "This passkey is already registered."
              : "Passkey request cancelled or unavailable. Try again or use your password.",
          );
        }
      }
      const res = await api(a, b);
      if (res.fragment || res.warning) {
        await refresh();
        if (res.warning) {
          M("");
          say(res.warning);
          return;
        }
        V({
          value: location.origin + "/" + res.fragment,
          kind: res.kind,
          email: b.email?.trim(),
        });
        M(
          res.kind === "setup"
            ? "Account setup link"
            : res.kind === "reset"
              ? "Password reset link"
              : "Invitation link",
        );
        return;
      }
      if (["login", "passkeyLogin", "logout", "register", "demo"].includes(a)) {
        if (a === "logout" || a === "register") go(0, "", 0, true);
        V("");
      }
      if (a === "add") go(0);
      await refresh();
      if (a === "transfer") {
        go(3, "", 1);
      }
      if (a === "propose") {
        go(5, "", 1);
      }
      if (a === "approve") B(2);
      if (!["upload", "deletePhoto", "emailPreference"].includes(a)) M("");
      if (note) say(note);
      return true;
    } catch (e) {
      say(e.message);
    } finally {
      busy.current = false;
    }
  }
  const feedback = toast && (
    <div role="alert" className="toast">
      {toast}
    </div>
  );
  if (!data)
    return (
      <main>
        {toast || "Loading BrickShare…"}
        {toast && <button onClick={() => location.reload()}>Retry</button>}
      </main>
    );
  const secret = new URLSearchParams(location.hash.slice(1)).get("reset");
  if (!data.demo && secret)
    return (
      <Recovery api={api} ready={data.mailReady} secret={secret} Logo={Logo} />
    );
  if (!data.me)
    return (
      <>
        <Auth data={data} act={act} />
        {feedback}
      </>
    );
  const { me, members, items, trades } = data,
    person = (id) => members.find((m) => m.id === id),
    mine = person(me),
    friends = data.friends.filter((f) => f.accepted),
    isFriend = (id) => friends.some((f) => f.id === id),
    item = (id) => items.find((i) => i.id === id);
  const active = (i) =>
    trades.find(
      (t) => t.copy === i.id && ["Lent", "Reserved"].includes(t.status),
    );
  const status = (i) =>
    active(i)
      ? statuses[active(i).status === "Lent" ? 2 : 3]
      : sharingLabels[i.sharing];
  const collection = (id) =>
    items.filter(
      (i) => !i.removed && !i.activityOnly && (!id || id === i.owner),
    );
  const all = collection(page === 0 ? me : owner);
  const visible = all.filter(
    (i) =>
      q
        .toLowerCase()
        .split(/\s+/)
        .every((w) =>
          [i.title, i.theme, identifier(i), i.pieces, person(i.owner).name]
            .join(" ")
            .toLowerCase()
            .includes(w),
        ) &&
      Object.entries(filter).every(
        ([k, v]) =>
          !v ||
          v ===
            (k === "status"
              ? status(i)
              : k === "completeness"
                ? i.complete
                  ? "Complete"
                  : "Incomplete"
                : i[k]),
      ),
  );
  if (sort === "Name A–Z")
    visible.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "Most pieces") visible.sort((a, b) => b.pieces - a.pieces);
  if (sort === "Newest release")
    visible.sort((a, b) => (b.launch || "").localeCompare(a.launch || ""));
  const n = Object.values(filter).filter(Boolean).length;
  const relevant = trades.filter(
    (t) => item(t.copy).owner === me || t.borrower === me,
  );
  const transfersFor = (tab) =>
    data.transfers.filter((s) =>
      tab === 2
        ? s.status !== "Pending"
        : s.status === "Pending" && (s.sender === me) === (tab === 1),
    );
  const transfers = page === 3 ? transfersFor(tab) : [];
  const incomingFriends = data.friends.filter(
    (f) => !f.accepted && f.sender !== me,
  ).length;
  const incoming =
    data.transfers.filter((s) => s.recipient === me && s.status === "Pending")
      .length +
    relevant.filter((t) => t.borrower !== me && t.status === "Pending").length;
  const recordsFor = (tab) =>
    relevant.filter((t) =>
      page === 3
        ? !t.lent &&
          (tab === 2
            ? !["Pending", "Reserved"].includes(t.status)
            : ["Pending", "Reserved"].includes(t.status) &&
              (t.borrower === me) === (tab === 1))
        : t.lent &&
          (tab === 2
            ? t.status === "Returned"
            : t.status === "Lent" && (t.borrower === me) === (tab === 1)),
    );
  const records = recordsFor(tab);
  const open = (i, p = "Set details") => {
    if (i.activityOnly) return;
    I(i);
    M(p);
  };
  const i = selected?.id ? item(selected.id) : selected,
    r = i && active(i);
  const setPanel = [
    "Set details",
    "Manage set",
    "Parts",
    "Minifigures",
    "Edit set",
    "Remove set",
    "Lend set",
    "Request to borrow",
    "Permanent swap",
    "Transfer ownership",
    "Catalogue details",
  ].includes(panel);
  const showPanel = panel && (!setPanel || (i && !i.activityOnly));
  function actions(t) {
    const owner = item(t.copy).owner === me;
    const button = (a, label, primary = false) => (
      <button
        className={primary ? "primary" : "outline"}
        onClick={() =>
          act(a, { copy: t.copy, trade: t.id }, "Updated successfully")
        }
      >
        {label}
      </button>
    );
    return (
      <div className="flex wrap">
        {t.status === "Pending" ? (
          owner ? (
            <>
              {button("decline", "Decline")}
              {isFriend(t.borrower) && button("accept", "Accept", true)}
            </>
          ) : (
            button("cancel", "Cancel request")
          )
        ) : t.status === "Reserved" ? (
          <>
            {button("cancel", "Cancel reservation")}
            {owner && button("handover", "Mark as lent", true)}
          </>
        ) : (
          t.status === "Lent" &&
          owner && (
            <>
              <button
                className="outline"
                disabled={data.notifications.some(
                  (n) =>
                    n.activity === t.id &&
                    n.event === "Reminder" &&
                    Date.now() - Number(n.created) < 86400000,
                )}
                onClick={() =>
                  act(
                    "remind",
                    { copy: t.copy, trade: t.id },
                    "Return reminder sent",
                  )
                }
              >
                {data.notifications.some(
                  (n) =>
                    n.activity === t.id &&
                    n.event === "Reminder" &&
                    Date.now() - Number(n.created) < 86400000,
                )
                  ? "Reminder sent"
                  : "Send reminder"}
              </button>
              {button("return", "Mark returned", true)}
            </>
          )
        )}
      </div>
    );
  }
  const filterRow = (label, k, choices) => (
    <Select
      label={label}
      all="All"
      value={filter[k]}
      choices={choices}
      change={(v) => F({ ...filter, [k]: v })}
    />
  );
  const offers = data.swaps.filter(
    (s) => s.status === "Pending" && s.recipient === me,
  ).length;
  const unread = data.notifications.filter((n) => !n.seen).length;
  const overview = page < 2 || owner;
  return (
    <>
      <header>
        <div className="shell bar">
          <button onClick={() => go(0)}>
            <Logo />
          </button>
          <nav>
            {nav.map((v, k) => {
              const Icon = icons[k];
              return (
                <button
                  key={v}
                  aria-label={k === 0 || k === 2 ? v : undefined}
                  className={page === k ? "current" : ""}
                  onClick={() => go(k)}
                >
                  <Icon />
                  {v}
                  {k === 2 && !!incomingFriends && <b>{incomingFriends}</b>}
                  {k === 5 && !!offers && <b>{offers}</b>}
                  {k === 3 && !!incoming && <b>{incoming}</b>}
                </button>
              );
            })}
          </nav>
          <div className="flex account">
            <button
              aria-label="Notifications"
              className="bell"
              title={unread + " unread notifications"}
              onClick={() => {
                M("Notifications");
                refresh().catch((e) => say(e.message));
              }}
            >
              <Bell />
              {!!unread && (
                <b className="unread">{unread > 99 ? "99+" : unread}</b>
              )}
            </button>
            <button aria-label="Account" onClick={() => U(!menu)}>
              <Avatar person={mine} />
              <ChevronDown size={16} />
            </button>
            {menu && (
              <>
                <div className="veil" onClick={() => U(false)} />
                <aside>
                  <strong>{mine.name}</strong>
                  {data.admin && (
                    <button onClick={() => go(8)}>
                      <ShieldCheck />
                      User Management
                    </button>
                  )}
                  {data.admin && !data.demo && (
                    <button onClick={() => go(9)}>
                      <BookOpen />
                      Catalogue
                    </button>
                  )}
                  {data.admin && !data.demo && (
                    <button onClick={() => go(10)}>
                      <Database />
                      Database status
                    </button>
                  )}
                  <button onClick={() => go(7)}>
                    <LayoutDashboard />
                    Dashboard
                  </button>
                  <button
                    onClick={() => {
                      U(false);
                      M("Settings");
                    }}
                  >
                    <Settings />
                    Settings
                  </button>
                  <button onClick={() => act("logout")}>
                    <LogOut />
                    Sign out
                  </button>
                </aside>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="shell" onClick={() => menu && U(false)}>
        {overview ? (
          <>
            {owner && (
              <button className="back" onClick={() => go(2)}>
                <ChevronLeft />
                Friends
              </button>
            )}
            <Hero
              title={
                owner
                  ? (person(owner)?.name || "Friend") + "’s collection"
                  : page
                    ? "Explore sets"
                    : "My Collection"
              }
              stats={[
                [Box, all.length, "sets"],
                [Blocks, all.reduce((n, i) => n + i.pieces, 0), "pieces"],
                [
                  HandHeart,
                  all.filter((i) => status(i) === statuses[0]).length,
                  "for sharing",
                ],
                [
                  ArrowLeftRight,
                  all.filter((i) => status(i) === statuses[2]).length,
                  "on loan",
                ],
              ]}
            />
            <div className="tools">
              <div className="search">
                <Search />
                <input
                  type="search"
                  placeholder={
                    page === 0
                      ? "Search my collection…"
                      : "Search sets, themes or members…"
                  }
                  value={q}
                  onChange={(e) => Q(e.target.value)}
                />
              </div>
              <button
                className={"outline " + (n ? "filtered" : "")}
                onClick={() => M("Filters")}
              >
                <SlidersHorizontal />
                Filters{n ? " (" + n + ")" : ""}
              </button>
              <div className="sort outline">
                <ArrowUpDown />
                {sort}
                <ChevronDown size={15} />
                <select
                  aria-label="Sort sets"
                  value={sort}
                  onChange={(e) => S(e.target.value)}
                >
                  {[
                    "Recently added",
                    "Name A–Z",
                    "Most pieces",
                    "Newest release",
                  ].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </div>
              <div className="toggle">
                <button
                  className={!list ? "chosen" : ""}
                  aria-label="Grid view"
                  onClick={() => L(false)}
                >
                  <LayoutGrid />
                </button>
                <button
                  className={list ? "chosen" : ""}
                  aria-label="List view"
                  onClick={() => L(true)}
                >
                  <List />
                </button>
              </div>
              {!page && (
                <button className="primary" onClick={() => M("Add a set")}>
                  <Plus />
                  Add set
                </button>
              )}
            </div>
            <div className={list ? "rows" : "grid"}>
              {visible.map((i) => (
                <article key={i.id}>
                  <button className="card" onClick={() => open(i)}>
                    <div className="top">
                      <Badge status={status(i)} />
                      {data.photos.some((p) => p.copy === i.id) && (
                        <Camera size={15} className="camera" />
                      )}
                    </div>
                    <div className="photo">
                      <Photo item={i} />
                    </div>
                    <div className="caption">
                      <div className="meta">{identifier(i)}</div>
                      <h3>{i.title}</h3>
                      <div className="spec">
                        <span className="flex">
                          <Blocks size={16} />
                          {i.pieces ? count(i.pieces) + " pieces" : "LEGO"}
                        </span>
                        <Build value={i.build} item={i} />
                        {!i.complete && (
                          <TriangleAlert size={15} color="#bc7300" />
                        )}
                      </div>
                      {!!page && <small>{person(i.owner).name}</small>}
                    </div>
                  </button>
                  <button
                    className="more"
                    aria-label={"Options for " + i.title}
                    onClick={() =>
                      open(i, i.owner === me ? "Manage set" : "Set details")
                    }
                  >
                    <Ellipsis />
                  </button>
                </article>
              ))}
            </div>
            {!visible.length && (
              <section className="blank">
                <PackageOpen />
                <h2>{all.length ? "No matching sets" : "No sets yet"}</h2>
                {page === 1 && !friends.length && (
                  <button className="outline" onClick={() => go(2)}>
                    Add friends to explore their sets
                  </button>
                )}
                {all.length ? (
                  <button
                    onClick={() => {
                      Q("");
                      F(empty);
                    }}
                  >
                    Clear filters and search
                  </button>
                ) : (
                  !page && (
                    <button onClick={() => M("Add a set")}>
                      Add your first set
                    </button>
                  )
                )}
              </section>
            )}
          </>
        ) : (
          <>
            {page === 2 && (
              <Hero
                title={nav[page]}
                stats={[
                  [Users, friends.length, "friends"],
                  [
                    Box,
                    all.filter((i) => isFriend(i.owner)).length,
                    "visible sets",
                  ],
                  [Inbox, incomingFriends, "incoming"],
                  [
                    Send,
                    data.friends.length - friends.length - incomingFriends,
                    "sent",
                  ],
                ]}
              />
            )}
            {(page === 3 || page === 4) && (
              <Hero
                title={nav[page]}
                stats={(page === 3
                  ? ["incoming", "outgoing", "in history"]
                  : ["lent out", "borrowed", "returned"]
                ).map((label, k) => [
                  [Inbox, Send, History][k],
                  recordsFor(k).length +
                    (page === 3 ? transfersFor(k).length : 0),
                  label,
                ])}
              />
            )}
            {page === 7 && (
              <Hero
                title="Dashboard"
                stats={[
                  [Users, friends.length, "friends"],
                  [Box, all.length, "sets"],
                  [Bell, unread, "unread"],
                  [Repeat2, offers, "swap offers"],
                ]}
              />
            )}
            {page === 2 && data.admin && (
              <div className="directoryHeading">
                <button className="outline" onClick={() => go(8)}>
                  <ShieldCheck />
                  Manage users
                </button>
                {!data.demo && (
                  <button
                    className="primary"
                    onClick={() => M("Invite member")}
                  >
                    <Plus />
                    Invite member
                  </button>
                )}
              </div>
            )}
            {page === 10 ? (
              data.admin && !data.demo ? (
                <DatabaseStatus api={api} />
              ) : (
                <p>Administrator access required.</p>
              )
            ) : page === 9 ? (
              data.admin && !data.demo ? (
                <Catalogue
                  api={api}
                  tab={tab}
                  entry={entry}
                  changeTab={B}
                  onNavigate={restoreRoute}
                />
              ) : (
                <p>
                  {data.demo
                    ? "Inventory refresh is unavailable in demo mode."
                    : "Administrator access required."}
                </p>
              )
            ) : page === 8 ? (
              data.admin ? (
                <Management {...{ data, M, act, Avatar }} />
              ) : (
                <p>Administrator access required.</p>
              )
            ) : page === 5 ? (
              <Swaps {...{ data, item, person, tab, B, act, go }} />
            ) : page === 6 ? (
              <Stats
                mine={collection(me)}
                me={me}
                history={relevant}
                swaps={data.swaps}
                photos={data.photos
                  .filter((p) => item(p.copy).owner === me)
                  .map((p) => ({ ...p, copy: item(p.copy) }))}
                open={open}
              />
            ) : page === 2 ? (
              <>
                <div className="tile form">
                  <h2>Add a friend</h2>
                  <p>
                    {data.admin && !data.demo
                      ? "Choose Invite member to invite someone new. You’ll automatically become friends when they sign up through your link."
                      : "When you sign up through an invitation link, you automatically become friends with the person who invited you."}
                  </p>
                  <p>
                    For existing members, enter their friend code to send a
                    request.
                  </p>
                  <label>
                    Your friend code
                    <input
                      value={me}
                      readOnly
                      onFocus={(e) => e.target.select()}
                    />
                  </label>
                  <form
                    className="form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      const id = new FormData(form).get("code");
                      act("friendRequest", { id }, "Friend request sent").then(
                        (ok) => {
                          if (ok) form.reset();
                        },
                      );
                    }}
                  >
                    <label>
                      Their friend code
                      <input
                        name="code"
                        required
                        maxLength={50}
                        autoComplete="off"
                      />
                    </label>
                    <button className="primary">Send friend request</button>
                  </form>
                </div>
                {data.friends.some((f) => !f.accepted) && (
                  <div className="offers">
                    <h2>Friend requests</h2>
                    {data.friends
                      .filter((f) => !f.accepted)
                      .map((f) => (
                        <section className="tile between wrap" key={f.id}>
                          <div>
                            <h3>{f.name}</h3>
                            <p>
                              {f.sender === me
                                ? "Request sent"
                                : "Wants to become friends"}
                            </p>
                          </div>
                          <div className="flex wrap">
                            {f.sender !== me && (
                              <button
                                className="primary"
                                onClick={() =>
                                  act(
                                    "friendAccept",
                                    { id: f.id },
                                    "Friend request accepted",
                                  )
                                }
                              >
                                Accept
                              </button>
                            )}
                            <button
                              className="outline"
                              onClick={() =>
                                act(
                                  "friendDismiss",
                                  { id: f.id },
                                  "Friend request closed",
                                )
                              }
                            >
                              {f.sender === me ? "Cancel request" : "Decline"}
                            </button>
                          </div>
                        </section>
                      ))}
                  </div>
                )}
                <h2 className="heading">Your friends</h2>
                {!friends.length && (
                  <p>
                    Exchange friend codes with someone you know to share sets.
                  </p>
                )}
                <div className="grid">
                  {friends.map((f) => (
                    <section className="tile form" key={f.id}>
                      <button className="member" onClick={() => go(2, f.id)}>
                        <Avatar person={f} />
                        <h3>{f.name}</h3>
                        {collection(f.id).length} visible sets
                      </button>
                      <button
                        className="outline"
                        onClick={() => {
                          V(f);
                          M("Remove friend");
                        }}
                      >
                        Remove friend
                      </button>
                    </section>
                  ))}
                </div>
              </>
            ) : page === 7 ? (
              <>
                <div className="grid">
                  {[
                    ["My sets", collection(me).length, 0],
                    ["Incoming requests", incoming, 3],
                    [
                      "Lent out",
                      relevant.filter(
                        (t) => t.status === "Lent" && t.borrower !== me,
                      ).length,
                      4,
                    ],
                    [
                      "Borrowed",
                      relevant.filter(
                        (t) => t.status === "Lent" && t.borrower === me,
                      ).length,
                      4,
                    ],
                  ].map(([l, v, p]) => (
                    <button
                      key={l}
                      className="member"
                      onClick={() => {
                        go(p, "", l === "Borrowed" ? 1 : 0);
                      }}
                    >
                      {l}
                      <h2>{v}</h2>
                    </button>
                  ))}
                </div>
                <h2 className="heading">Recently added</h2>
                <div className="results">
                  {collection()
                    .slice(0, 8)
                    .map((i) => (
                      <button key={i.id} onClick={() => open(i)}>
                        <Photo item={i} />
                        {i.title}
                        <small>{person(i.owner).name}</small>
                      </button>
                    ))}
                </div>
              </>
            ) : (
              <>
                <div className="tabs">
                  {(page === 3
                    ? ["Incoming", "Outgoing", "History"]
                    : ["Lent out", "Borrowed", "History"]
                  ).map((v, k) => (
                    <button
                      key={v}
                      className={tab === k ? "chosen" : ""}
                      onClick={() => B(k)}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                {transfers.map((s) => {
                  const sent = s.sender === me,
                    copy = item(s.offered);
                  return (
                    <section
                      className="record"
                      id={"activity-" + s.id}
                      key={s.id}
                    >
                      <button
                        disabled={copy.activityOnly}
                        onClick={() => open(copy)}
                      >
                        <Photo item={copy} />
                      </button>
                      <div>
                        <small>
                          Ownership transfer · {s.status} · {date(s.updated)}
                        </small>
                        <h3>{copy.title}</h3>
                        <p>
                          {sent
                            ? "To " + person(s.recipient).name
                            : "From " + person(s.sender).name}{" "}
                          {!copy.activityOnly && (
                            <>
                              {" "}
                              · {copy.build} ·{" "}
                              {copy.complete ? "Complete" : "Incomplete"}
                            </>
                          )}
                        </p>
                        {copy.missing && <p>Missing pieces · {copy.missing}</p>}
                        {s.message && <p>{s.message}</p>}
                        {!sent && s.status === "Pending" && (
                          <p>
                            Accept to own this set permanently. Nothing is due
                            in return.
                          </p>
                        )}
                      </div>
                      {s.status === "Pending" && (
                        <div className="flex wrap">
                          {sent ? (
                            <button
                              className="outline"
                              onClick={() =>
                                act(
                                  "withdraw",
                                  { id: s.id },
                                  "Transfer withdrawn",
                                )
                              }
                            >
                              Withdraw transfer
                            </button>
                          ) : (
                            <>
                              <button
                                className="outline"
                                onClick={() =>
                                  act(
                                    "reject",
                                    { id: s.id },
                                    "Transfer declined",
                                  )
                                }
                              >
                                Decline
                              </button>
                              {isFriend(s.sender) && (
                                <button
                                  className="primary"
                                  onClick={() =>
                                    act(
                                      "approve",
                                      { id: s.id },
                                      "Ownership transferred",
                                    )
                                  }
                                >
                                  Accept transfer
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </section>
                  );
                })}
                {records.map((t) => (
                  <section
                    className="record"
                    id={"activity-" + t.id}
                    key={t.id}
                  >
                    <button
                      disabled={item(t.copy).activityOnly}
                      onClick={() => open(item(t.copy))}
                    >
                      <Photo item={item(t.copy)} />
                    </button>
                    <div>
                      <h3>{item(t.copy).title}</h3>
                      <p>
                        {t.borrower === me
                          ? "Owner · " + person(item(t.copy).owner).name
                          : "Borrower · " + person(t.borrower).name}{" "}
                        · {t.status} · {date(t.updated)}
                      </p>
                      {t.message}
                    </div>
                    {actions(t)}
                  </section>
                ))}
                {!records.length && !transfers.length && (
                  <div className="blank">
                    No {page === 3 ? "requests" : "loans"} here yet.
                  </div>
                )}
              </>
            )}
          </>
        )}
      </main>
      {!showPanel && feedback}
      {showPanel && (
        <Modal key={panel} title={panel} close={() => M("")}>
          {feedback}
          {["Parts", "Minifigures"].includes(panel) && (
            <>
              <button
                onClick={() => M(i.owner === me ? "Manage set" : "Set details")}
              >
                ← {i.title}
              </button>
              {panel === "Parts" ? (
                <Inventory key={i.id} api={api} item={i} refresh={refresh} />
              ) : (
                <Minifigures key={i.code} api={api} code={i.code} />
              )}
            </>
          )}
          {panel === "Remove friend" && (
            <div className="form">
              <p>
                Remove {invite.name}? This closes pending loans, swaps and
                transfers between you. You can still manage reservations and
                loans already in progress.
              </p>
              <button
                className="primary"
                onClick={() =>
                  act("friendRemove", { id: invite.id }, "Friend removed")
                }
              >
                Remove friend
              </button>
            </div>
          )}
          {panel === "Filters" && (
            <div className="form">
              {filterRow(
                "Theme",
                "theme",
                [...new Set(all.map((i) => i.theme).filter(Boolean))].sort(),
              )}
              {filterRow("Availability", "status", statuses)}
              {filterRow("Build status", "build", builds)}
              {filterRow("Parts", "completeness", ["Complete", "Incomplete"])}
              {page === 1 && filterRow("Owner", "owner", [mine, ...friends])}
              <div className="between">
                <button onClick={() => F(empty)}>Reset filters</button>
                <button className="primary" onClick={() => M("")}>
                  Show {visible.length} sets
                </button>
              </div>
            </div>
          )}
          {panel === "Add a set" && (
            <Finder pick={(x) => open(x, "Add to collection")} />
          )}
          {["Edit set", "Add to collection"].includes(panel) && (
            <Editor
              i={i}
              active={r}
              remove={() => M("Remove set")}
              save={(fields) =>
                act(
                  i.id ? "edit" : "add",
                  { fields, copy: i.id, code: i.code },
                  i.id ? "Changes saved" : "Added to collection",
                )
              }
            />
          )}
          {panel === "Remove set" && (
            <>
              <p>
                Remove {i.title} from your collection? Its photos will be
                deleted. This cannot be undone.
              </p>
              <button
                className="primary"
                onClick={() => act("remove", { copy: i.id }, "Set removed")}
              >
                Confirm removal
              </button>
            </>
          )}
          {["Set details", "Manage set"].includes(panel) && (
            <>
              <Details i={i} />
              <div className="between">
                <strong>{person(i.owner).name}</strong>
                <Badge status={status(i)} />
              </div>
              <Completeness key={"completeness-" + i.id} item={i} />
              <hr />
              {i.notes && <p>Private notes · {i.notes}</p>}
              <div
                className="setViews"
                role="group"
                aria-label="View set contents"
              >
                {!i.removed && i.owner === me && (
                  <button className="outline" onClick={() => M("Parts")}>
                    <Blocks /> View parts
                  </button>
                )}
                <button className="outline" onClick={() => M("Minifigures")}>
                  <PersonStanding /> View minifigures
                </button>
                <BuildLinks i={i} />
              </div>
              <div
                className="setSharing"
                role="group"
                aria-label="Loans and transfers"
              >
                {r?.borrower && (
                  <p>
                    {r.status === "Lent" ? "Lent to" : "Reserved for"}{" "}
                    {person(r.borrower).name}
                  </p>
                )}
                {r?.borrower && actions(r)}
                {!i.removed &&
                  i.owner === me &&
                  i.sharing !== 2 &&
                  (r ? (
                    <small>
                      Finish the loan or reservation before transferring
                      ownership.
                    </small>
                  ) : data.transfers.some(
                      (s) => s.offered === i.id && s.status === "Pending",
                    ) ? (
                    <button
                      className="outline"
                      onClick={() => {
                        go(3, "", 1);
                      }}
                    >
                      <ArrowLeftRight /> View pending transfer
                    </button>
                  ) : (
                    <button
                      className="outline"
                      onClick={() => M("Transfer ownership")}
                    >
                      <ArrowLeftRight />
                      Transfer ownership
                    </button>
                  ))}
                {!i.removed &&
                  (i.owner === me ? (
                    <>
                      {i.sharing === 1 && !r && friends.length > 0 && (
                        <button
                          className="primary"
                          onClick={() => M("Lend set")}
                        >
                          <HandHeart /> Lend set
                        </button>
                      )}
                      {trades.some(
                        (t) => t.copy === i.id && t.status === "Pending",
                      ) && (
                        <button className="outline" onClick={() => go(3)}>
                          <Inbox /> Requests
                        </button>
                      )}
                    </>
                  ) : (
                    i.sharing === 1 &&
                    !r &&
                    (relevant.some(
                      (t) => t.copy === i.id && t.status === "Pending",
                    ) ? (
                      <button
                        onClick={() => {
                          go(3, "", 1);
                        }}
                      >
                        <Inbox /> View pending request
                      </button>
                    ) : (
                      <button
                        className="primary"
                        onClick={() => M("Request to borrow")}
                      >
                        <HandHeart /> Request to borrow
                      </button>
                    ))
                  ))}
                {!i.removed &&
                  i.owner !== me &&
                  i.sharing === 1 &&
                  !r &&
                  !person(i.owner).disabled && (
                    <button
                      className="outline"
                      onClick={() => M("Permanent swap")}
                    >
                      <Repeat2 />
                      Propose permanent swap
                    </button>
                  )}
              </div>
              {!i.removed && i.owner === me && (
                <button className="outline" onClick={() => M("Edit set")}>
                  <Pencil /> Edit set
                </button>
              )}
              {data.admin && (
                <button
                  className="outline"
                  onClick={() => M("Catalogue details")}
                >
                  <BookOpen /> Edit catalogue details
                </button>
              )}
              <Gallery
                key={"gallery-" + i.id}
                copy={i}
                owned={i.owner === me}
                photos={data.photos.filter((p) => p.copy === i.id)}
                act={act}
              />
              {collection()
                .filter((x) => x.code === i.code && x.owner !== i.owner)
                .map((x) => (
                  <button key={x.id} onClick={() => open(x)}>
                    Also owned by {person(x.owner).name} · {status(x)}
                  </button>
                ))}
            </>
          )}
          {panel === "Permanent swap" && (
            <SwapForm
              wanted={i}
              choices={collection(me).filter(
                (c) => c.sharing === 1 && !active(c),
              )}
              person={person}
              act={act}
            />
          )}
          {data.admin && panel === "Catalogue details" && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                const meta = Object.fromEntries(new FormData(e.target));
                act(
                  "metadata",
                  { ...meta, age: meta.age || null, code: i.code },
                  "Catalogue updated",
                );
              }}
            >
              <p>These details apply to every copy of {i.title}.</p>
              <label>
                Theme
                <input name="theme" defaultValue={i.theme} required />
              </label>
              <label>
                Minimum age
                <input
                  name="age"
                  type="number"
                  min="1"
                  max="99"
                  defaultValue={i.age || ""}
                />
              </label>
              <label>
                Launch year or date (YYYY-MM-DD)
                <input name="launch" defaultValue={i.launch} required />
              </label>
              <button className="primary">Save details</button>
            </form>
          )}
          {["Lend set", "Request to borrow"].includes(panel) && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                act(
                  panel === "Lend set" ? "lend" : "request",
                  { copy: i.id, ...Object.fromEntries(new FormData(e.target)) },
                  panel === "Lend set" ? "Loan recorded" : "Request sent",
                );
              }}
            >
              <h3>{i.title}</h3>
              {panel === "Lend set" ? (
                <label>
                  Borrower
                  <select name="borrower" required>
                    <option value="">Select a friend</option>
                    {friends.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label>
                  Message to {person(i.owner).name} (optional)
                  <textarea name="message" />
                </label>
              )}
              <button className="primary">
                {panel === "Lend set" ? "Mark as lent" : "Send request"}
              </button>
            </form>
          )}
          {panel === "Transfer ownership" && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                act(
                  "transfer",
                  { copy: i.id, ...Object.fromEntries(new FormData(e.target)) },
                  "Transfer sent",
                );
              }}
            >
              <h3>
                {i.title} · {identifier(i)}
              </h3>
              <p>
                The recipient becomes the permanent owner when they accept.
                Progress and missing-piece details go with the set. Your photos
                and notes stay with you.
              </p>
              {friends.length > 0 ? (
                <>
                  <label>
                    New owner
                    <select required name="recipient" defaultValue="">
                      <option value="">Choose a friend</option>
                      {friends.map((m) => (
                        <option value={m.id} key={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Message (optional)
                    <textarea name="message" maxLength={1500} />
                  </label>
                  <p>
                    You can withdraw the transfer under Requests → Outgoing
                    until it’s accepted. Acceptance closes competing requests
                    and resets sharing to “Not for sharing”.
                  </p>
                  <button className="primary">Send transfer</button>
                </>
              ) : (
                <p>Add a friend to transfer this set.</p>
              )}
            </form>
          )}
          {panel === "Notifications" && (
            <NotificationInbox {...{ data, mark, visit, act }} />
          )}
          {panel === "Settings" && (
            <>
              <form
                className="form"
                onSubmit={(e) => {
                  e.preventDefault();
                  act(
                    "profile",
                    Object.fromEntries(new FormData(e.target)),
                    "Profile saved",
                  );
                }}
              >
                <label>
                  Display name
                  <input name="name" defaultValue={mine.name} required />
                </label>
                {!data.demo && (
                  <>
                    <label>
                      Current password
                      <input name="old" type="password" />
                    </label>
                    <label>
                      New password
                      <input name="password" type="password" minLength="10" />
                    </label>
                  </>
                )}
                <button className="primary">Save profile</button>
              </form>
              {!data.demo && (
                <section>
                  <h3>Passkeys</h3>
                  <p>
                    Sign in with your fingerprint, face, device PIN or security
                    key.
                  </p>
                  {data.passkeys.map((key) => (
                    <div className="flex" key={key.id}>
                      <span>
                        Added {new Date(Number(key.created)).toLocaleString()}
                      </span>
                      <button
                        onClick={() => {
                          if (confirm("Remove this passkey from your account?"))
                            act(
                              "removePasskey",
                              { id: key.id },
                              "Passkey removed",
                            );
                        }}
                      >
                        Remove passkey
                      </button>
                    </div>
                  ))}
                  <form
                    className="form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      act(
                        "addPasskey",
                        { password: e.currentTarget.elements.password.value },
                        "Passkey added",
                      );
                    }}
                  >
                    <label>
                      Confirm your password to add a passkey
                      <input
                        required
                        type="password"
                        name="password"
                        autoComplete="current-password"
                      />
                    </label>
                    <button>Add passkey</button>
                  </form>
                </section>
              )}
              {data.demo ? (
                <>
                  <h3>Switch demo account</h3>
                  {data.demoMembers.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => act("demo", { id: m.id })}
                    >
                      <Avatar person={m} />
                      {m.name}
                    </button>
                  ))}
                </>
              ) : (
                data.admin && (
                  <>
                    <button onClick={() => go(8)}>
                      <ShieldCheck />
                      User Management
                    </button>
                    <button onClick={() => go(9)}>
                      <BookOpen />
                      Catalogue
                    </button>
                    <button onClick={() => go(10)}>
                      <Database />
                      Database status
                    </button>
                  </>
                )
              )}
            </>
          )}
          {data.admin &&
            !data.demo &&
            ["Invite member", "Create user"].includes(panel) && (
              <AddAccount
                key={panel}
                create={panel === "Create user"}
                act={act}
                ready={data.mailReady}
              />
            )}
          {data.admin &&
            [
              "Invitation link",
              "Password reset link",
              "Account setup link",
            ].includes(panel) &&
            invite && <PrivateLink url={invite} say={say} />}
        </Modal>
      )}
    </>
  );
}
