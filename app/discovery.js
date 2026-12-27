import { useState, useRef, useEffect } from "react";
import { Cover } from "./scanner";

function Crop({ bitmap, canvas }) {
  const [edges, set] = useState([0, 0, 0, 0]);
  useEffect(() => {
    const [left, right, top, bottom] = edges;
    const w = bitmap.width / 100,
      h = bitmap.height / 100;
    const width = w * (100 - left - right),
      height = h * (100 - top - bottom);
    const c = canvas.current,
      scale = Math.min(1, 1600 / Math.max(width, height));
    c.width = Math.max(1, Math.round(width * scale));
    c.height = Math.max(1, Math.round(height * scale));
    c.getContext("2d").drawImage(
      bitmap,
      left * w,
      top * h,
      width,
      height,
      0,
      0,
      c.width,
      c.height,
    );
  }, [edges, bitmap, canvas]);
  return (
    <>
      <canvas ref={canvas} aria-label="Cropped box preview" />
      <details>
        <summary>Crop photo</summary>
        <div className="attributes">
          {["Left", "Right", "Top", "Bottom"].map((label, i) => (
            <label key={label}>
              {label} · {edges[i]}%
              <input
                type="range"
                min="0"
                max="45"
                value={edges[i]}
                onChange={(e) =>
                  set(
                    edges.map((n, j) => (i === j ? Number(e.target.value) : n)),
                  )
                }
              />
            </label>
          ))}
        </div>
      </details>
    </>
  );
}

export function Discovery({ item, api, features, changeKind, types }) {
  const file = useRef(),
    canvas = useRef(),
    root = useRef();
  const [photo, setPhoto] = useState(null),
    [query, setQuery] = useState(item.title || item.barcode || ""),
    [results, setResults] = useState([]),
    [busy, setBusy] = useState(false),
    [message, say] = useState(""),
    [choice, choose] = useState(null);
  useEffect(() => () => photo?.close(), [photo]);
  function suggest(row) {
    const form = root.current.closest("form").elements;
    for (const field of ["title", "brand", "product", "pieces", "age"])
      if (row[field] && !form[field].value) form[field].value = row[field];
    if (
      form.type.value === "Other" &&
      !form.custom?.value &&
      types.includes(row.kind)
    )
      changeKind(row.kind);
    setQuery(
      [form.brand.value, form.title.value, form.product.value]
        .filter(Boolean)
        .join(" ")
        .slice(0, 300) || query,
    );
  }
  async function run(action) {
    say("");
    setBusy(true);
    try {
      await action();
    } catch (e) {
      say(e.message);
    } finally {
      setBusy(false);
    }
  }
  function search(online) {
    run(async () => {
      setResults([]);
      const response = await api("covers", { online, q: query });
      setResults(response.results);
      if (!response.results.length)
        say("No covers found. Try a name or reference, or add your own photo.");
    });
  }
  return (
    <div ref={root} className="discovery">
      {!item.id && (
        <>
          <input
            hidden
            ref={file}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const f = e.target.files[0];
              e.target.value = "";
              if (f)
                run(async () => {
                  if (f.size > 8388608)
                    throw Error("Choose a photo under 8 MB.");
                  const bitmap = await createImageBitmap(f);
                  if (bitmap.width * bitmap.height > 50000000) {
                    bitmap.close();
                    throw Error("Choose a smaller photo.");
                  }
                  setPhoto(bitmap);
                });
            }}
          />
          <button
            type="button"
            disabled={busy}
            className="outline"
            onClick={() => file.current.click()}
          >
            Photograph or upload box
          </button>
          {photo && (
            <>
              <Crop bitmap={photo} canvas={canvas} />
              <small>
                This photo will be saved as your cover. Remove it to use a
                catalogue image.
              </small>
              {features.vision && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const row = await api("identify", {
                        data: canvas.current
                          .toDataURL("image/jpeg", 0.9)
                          .split(",")[1],
                      });
                      suggest(row);
                      say(
                        row.title
                          ? "Review the suggested details before saving."
                          : "No title found. Check the fields below.",
                      );
                    })
                  }
                >
                  Send crop to OpenAI to fill blank details
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => setPhoto(null)}
              >
                Remove box photo
              </button>
            </>
          )}
        </>
      )}
      {!photo && (
        <>
          <Cover
            key={choice?.image || "original"}
            item={
              choice
                ? {
                    images: [choice.image],
                    source: choice.source || "Catalogue",
                  }
                : item
            }
          />
          {choice && (
            <button type="button" onClick={() => choose(null)}>
              Restore original cover
            </button>
          )}
          <label>
            Find a cover
            <input
              maxLength={300}
              value={query}
              placeholder="Name, reference or barcode"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (query.trim() && !busy) search(false);
                }
              }}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="add-types">
            <button
              type="button"
              disabled={busy || !query.trim()}
              onClick={() => search(false)}
            >
              Search group
            </button>
            {features.online ? (
              <button
                type="button"
                disabled={busy || !query.trim()}
                onClick={() => search(true)}
              >
                Search online
              </button>
            ) : (
              <a
                target="_blank"
                rel="noreferrer"
                href={
                  "https://search.brave.com/images?q=" +
                  encodeURIComponent(query) +
                  "&safesearch=strict"
                }
              >
                Find images ↗
              </a>
            )}
          </div>
          {!features.online && (
            <small>
              Online results open in a new tab. Upload only images you may use.
            </small>
          )}
          {!!results.length && (
            <>
              <small>
                Choose a cover to fill blank details. Check image permissions
                first.
              </small>
              <div className="matches">
                {results.map((row, index) => (
                  <button
                    type="button"
                    key={row.image + index}
                    onClick={() => {
                      choose(row);
                      suggest(row);
                      setResults([]);
                    }}
                  >
                    <img
                      src={row.image}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={(e) =>
                        (e.currentTarget.parentElement.hidden = true)
                      }
                    />
                    {row.title || row.source || "Select cover"}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
      <small role="status">{busy ? "Working…" : message}</small>
    </div>
  );
}
