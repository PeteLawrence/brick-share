"use client";
import { Hero } from "./hero";
import { useState, useRef } from "react";
import {
  Camera,
  Inbox,
  Send,
  History,
  ArrowRightLeft,
  Blocks,
  PackageCheck,
  Boxes,
  ChartColumn,
  Trash2,
} from "lucide-react";

import { identifier, stage, progress, stages } from "./items";
export function Stats({ mine, history, me, swaps, photos, open }) {
  const themes = new Map();
  const types = new Map();
  for (const i of mine) types.set(i.kind, (types.get(i.kind) || 0) + 1);
  for (const i of mine)
    if (i.theme) themes.set(i.theme, (themes.get(i.theme) || 0) + 1);
  const biggest = mine
    .filter((i) => i.pieces)
    .sort((a, b) => b.pieces - a.pieces)[0];
  function bars(title, rows) {
    return (
      <section className="tile">
        <h3>{title}</h3>
        {rows.map(([label, n, color]) => (
          <div key={label}>
            <div className="between">
              {label}
              <strong>{n}</strong>
            </div>
            <div className="track">
              <div
                style={{
                  width: (100 * n) / Math.max(1, mine.length) + "%",
                  background: color || "#447bd6",
                }}
              />
            </div>
          </div>
        ))}
      </section>
    );
  }
  const complete = mine.filter((i) => i.complete).length;
  return (
    <>
      <Hero
        title="Stats"
        stats={[
          [Boxes, mine.length, "sets"],
          [Blocks, mine.reduce((n, i) => n + i.pieces, 0), "pieces"],
          [ChartColumn, themes.size, "themes"],
          [
            PackageCheck,
            swaps.filter((s) => s.status === "Completed").length,
            "swaps",
          ],
        ]}
      />
      <div className="charts">
        <div>
          {bars(
            "Collection progress",
            ["Built", "Building", "Unbuilt"].map((label, k) => [
              types.size === 1 && types.has("LEGO")
                ? label
                : progress[stages.indexOf(label)],
              mine.filter((i) => i.build === label).length,
              ["#18a876", "#f7b733", "#97a6bc"][k],
            ]),
          )}
          {bars("Condition", [
            ["Complete", complete, "#18a876"],
            ["Incomplete", mine.length - complete, "#ef6856"],
          ])}
          <section className="tile">
            <h3>Sharing history</h3>
            <div className="between">
              Loans made
              <strong>
                {history.filter((t) => t.lent && t.borrower !== me).length}
              </strong>
            </div>
            <div className="between">
              Times borrowed
              <strong>
                {history.filter((t) => t.lent && t.borrower === me).length}
              </strong>
            </div>
          </section>
        </div>
        <div>
          {biggest && (
            <button className="tile largest" onClick={() => open(biggest)}>
              <img src={biggest.image} alt="" />
              <div>
                Largest set<h3>{biggest.title}</h3>
                {biggest.pieces.toLocaleString("en-US")} pieces
              </div>
            </button>
          )}
          {types.size > 0 &&
            bars(
              "Sets by type",
              [...types].sort((a, b) => b[1] - a[1]),
            )}
          {themes.size ? (
            bars(
              "Sets by theme",
              [...themes].sort((a, b) => b[1] - a[1]),
            )
          ) : (
            <section className="tile">
              Add a theme to your sets to see a breakdown.
            </section>
          )}
        </div>
      </div>
      {photos.length > 0 && (
        <section className="tile">
          <h3>My photos</h3>
          <p>
            Photos of swapped or transferred sets remain visible only to you.
          </p>
          <div className="album">
            {photos.map(({ id, copy }) => (
              <button key={id} onClick={() => open(copy)}>
                <img loading="lazy" src={"/api?photo=" + id} alt={copy.title} />
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

export function Gallery({ photos, owned, copy, act }) {
  const input = useRef();
  const [selected, set] = useState(""),
    [error, E] = useState(""),
    [loading, L] = useState(false);
  const chosen = photos.find((x) => x.id === selected);
  async function add(e) {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = "";
    if (file.size > 8388608) return E("Select a photo up to 8 MB.");
    E("");
    L(true);
    try {
      const reader = new FileReader();
      const data = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      await act("upload", { copy: copy.id, data }, "Photo added");
      set("");
    } catch {
      E("Could not read that photo.");
    } finally {
      L(false);
    }
  }
  if (!owned && !photos.length) return null;
  return (
    <section className="gallery">
      <div className="between">
        <strong>Photos ({photos.length})</strong>
        {owned && !copy.removed && photos.length < 8 && (
          <button disabled={loading} onClick={() => input.current.click()}>
            <Camera />
            {loading ? "Uploading…" : "Add photo"}
          </button>
        )}
      </div>
      {owned && !copy.removed && (
        <>
          <input
            ref={input}
            type="file"
            hidden
            accept="image/jpeg,image/png,image/webp"
            aria-label="Upload set photo"
            onChange={add}
          />
          <small>
            Visible to friends when the set is marked For sharing · JPEG, PNG or
            WebP · 8 MB max
          </small>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="album">
        {photos.map(({ id }, k) => (
          <button
            key={id}
            aria-label={"View photo " + (k + 1)}
            onClick={() => set(id === selected ? "" : id)}
          >
            <img src={"/api?photo=" + id} alt="" />
          </button>
        ))}
      </div>
      {chosen && (
        <>
          <img
            className="full"
            src={"/api?photo=" + chosen.id}
            alt={copy.title}
          />
          <div className="between">
            <button onClick={() => set("")}>Collapse</button>
            {owned && (
              <button
                className="danger"
                onClick={() => {
                  if (confirm("Permanently delete this photo?"))
                    act("deletePhoto", { id: chosen.id }, "Photo deleted");
                }}
              >
                <Trash2 />
                Delete photo
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Pair({ give, get }) {
  return (
    <div className="pair">
      {[give, get].map((i, k) => (
        <div key={i.id}>
          <small>{k ? "You get" : "You give"}</small>
          <img src={i.image || "/icon.svg"} alt="" />
          <strong>{i.title}</strong>
          {!i.activityOnly && (
            <>
              <small>
                {identifier(i)} · {stage(i)}
              </small>
              <small>
                {i.complete
                  ? "Complete"
                  : "Incomplete · " + (i.missing || "Details unknown")}
              </small>
            </>
          )}
        </div>
      ))}
      <ArrowRightLeft />
    </div>
  );
}
export function SwapForm({ wanted, choices, person, act }) {
  const [id, S] = useState("");
  if (!choices.length)
    return (
      <p>
        Mark one of your available sets “For sharing” before proposing a swap.
        Reserved and lent sets can’t be exchanged.
      </p>
    );
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        act(
          "propose",
          {
            offered: id,
            wanted: wanted.id,
            message: e.target.elements.message.value,
          },
          "Swap offer sent",
        );
      }}
    >
      <label>
        Offer a set to {person(wanted.owner).name}
        <select required value={id} onChange={(e) => S(e.target.value)}>
          <option value="">Choose your set</option>
          {choices.map((i, k) => (
            <option key={i.id} value={i.id}>
              {i.title} · {stage(i)} · Copy {k + 1}
            </option>
          ))}
        </select>
      </label>
      {id && choices.some((i) => i.id === id) && (
        <Pair give={choices.find((i) => i.id === id)} get={wanted} />
      )}
      <label>
        Message (optional)
        <textarea name="message" maxLength={1500} />
      </label>
      <p>
        Once accepted, both sets permanently change owners. Photos and private
        notes stay with you. You can withdraw a pending offer in Swaps.
      </p>
      <button className="primary" disabled={!choices.some((i) => i.id === id)}>
        Send permanent swap offer
      </button>
    </form>
  );
}
export function Swaps({ data, item, person, tab, B, act, go }) {
  const [review, R] = useState("");
  const rowsFor = (tab) =>
    data.swaps.filter((s) =>
      tab === 2
        ? s.status !== "Pending"
        : s.status === "Pending" && (s.sender === data.me) === (tab === 1),
    );
  const rows = rowsFor(tab);
  return (
    <>
      <Hero
        title="Swaps"
        stats={[
          [Inbox, rowsFor(0).length, "incoming"],
          [Send, rowsFor(1).length, "outgoing"],
          [History, rowsFor(2).length, "in history"],
        ]}
      />
      <div className="tabs">
        {["Incoming", "Outgoing", "History"].map((label, k) => (
          <button
            key={k}
            className={tab === k ? "chosen" : ""}
            onClick={() => {
              B(k);
              R("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {!rows.length && (
        <div className="blank">
          <ArrowRightLeft />
          <h2>
            No {["incoming offers", "outgoing offers", "swap history"][tab]}
          </h2>
          <p>
            Open a shareable set in another collection to propose a permanent
            exchange.
          </p>
          <button className="outline" onClick={() => go(1)}>
            Explore sets
          </button>
        </div>
      )}
      <div className="offers">
        {rows.map((s) => {
          const sent = s.sender === data.me,
            give = item(sent ? s.offered : s.wanted),
            get = item(sent ? s.wanted : s.offered);
          const run = (a, msg) => {
            R("");
            act(a, { id: s.id }, msg);
          };
          return (
            <section className="tile" id={"activity-" + s.id} key={s.id}>
              <div className="between">
                <h3>
                  {sent ? "To" : "From"}{" "}
                  {person(sent ? s.recipient : s.sender).name}
                </h3>
                <span>
                  {s.status} · {new Date(+s.updated).toLocaleDateString()}
                </span>
              </div>
              <Pair give={give} get={get} />
              {s.message && <p>{s.message}</p>}
              {s.status === "Pending" &&
                (sent ? (
                  <button
                    className="outline"
                    onClick={() => run("withdraw", "Offer withdrawn")}
                  >
                    Withdraw offer
                  </button>
                ) : review === s.id ? (
                  <>
                    <p>
                      This permanently exchanges both sets and closes competing
                      offers and requests. Photos and private notes stay with
                      their original owners. Both sets become “Not for sharing”.
                    </p>
                    <div className="between wrap">
                      <button onClick={() => R("")}>Back</button>
                      <button
                        className="primary"
                        onClick={() => run("approve", "Swap completed")}
                      >
                        Confirm permanent swap
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="between">
                    <button onClick={() => run("reject", "Offer declined")}>
                      Decline
                    </button>
                    {data.friends.some(
                      (f) => f.id === s.sender && f.accepted,
                    ) && (
                      <button className="primary" onClick={() => R(s.id)}>
                        Review swap
                      </button>
                    )}
                  </div>
                ))}
            </section>
          );
        })}
      </div>
    </>
  );
}
