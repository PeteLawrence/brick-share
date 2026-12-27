import { Discovery } from "./discovery";
import { useState } from "react";

export const manual = (i) => !!i.kind && i.kind !== "LEGO";
export const identifier = (i) =>
  manual(i)
    ? [i.kind, i.brand, i.product && "#" + i.product]
        .filter(Boolean)
        .join(" · ")
    : "#" + i.code.replace(/-1$/, "") + " · " + i.theme;
export const stages = ["Unbuilt", "Building", "Built"];
export const progress = ["Not started", "In progress", "Finished"];
export const stage = (i) =>
  manual(i) ? progress[stages.indexOf(i.build)] : i.build;

const types = [
  "Puzzle",
  "Board game",
  "Model kit",
  "Building set",
  "Craft kit",
  "Playset",
  "Book",
];
export function ManualFields({ item, api, features = {}, disabled }) {
  const [kind, K] = useState(types.includes(item.kind) ? item.kind : "Other");
  return (
    <fieldset className="manual" disabled={disabled}>
      <Discovery
        item={item}
        api={api}
        features={features}
        types={types}
        changeKind={K}
      />
      <label>
        Item type
        <select value={kind} onChange={(e) => K(e.target.value)} name="type">
          {[...types, "Other"].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      {kind === "Other" && (
        <label>
          Custom type
          <input
            name="custom"
            maxLength={50}
            required
            placeholder="e.g. Train set"
            defaultValue={
              types.includes(item.kind) || item.kind === "Other"
                ? ""
                : item.kind
            }
          />
        </label>
      )}
      <label>
        Item name
        <input
          name="title"
          required
          maxLength={140}
          placeholder={
            kind === "Puzzle" ? "e.g. Sunset over Venice" : "Name of the set"
          }
          defaultValue={item.title}
        />
      </label>
      <label>
        Barcode
        <input
          inputMode="numeric"
          name="barcode"
          defaultValue={item.barcode || ""}
          placeholder="Optional UPC or EAN"
          maxLength={32}
        />
      </label>
      <div className="attributes">
        {[
          ["brand", "Brand", "Maker or publisher", 80],
          ["product", "Product number", "Optional ID", 60],
          ["pieces", "Pieces", "Optional", 99999999],
          ["age", "Minimum age", "Years", 99],
          ["theme", "Theme", "Optional", 80],
          ["launch", "Release year", "YYYY", 4],
        ].map(([field, label, placeholder, max]) => (
          <label key={field}>
            {label}
            <input
              name={field}
              placeholder={placeholder}
              defaultValue={item[field] ?? ""}
              {...(field === "pieces" || field === "age"
                ? { type: "number", min: 1, max }
                : { maxLength: max })}
              {...(field === "launch"
                ? { pattern: "[0-9]{4}", inputMode: "numeric" }
                : {})}
            />
          </label>
        ))}
      </div>
      <label>
        Description
        <textarea
          name="description"
          defaultValue={item.description || ""}
          maxLength={1500}
          placeholder="Optional product details"
        />
      </label>
      {disabled ? (
        <small>Finish the loan or reservation to edit these details.</small>
      ) : (
        <small>Only the name and type are required.</small>
      )}
    </fieldset>
  );
}
export function manualData(form) {
  const {
    barcode,
    description,
    cover,
    type,
    custom,
    title,
    brand,
    product,
    pieces,
    age,
    theme,
    launch,
  } = Object.fromEntries(new FormData(form));
  return {
    barcode,
    description,
    cover,
    kind: type === "Other" ? custom : type,
    title,
    brand,
    product,
    pieces: pieces ? Number(pieces) : null,
    age: age ? Number(age) : null,
    theme,
    launch,
  };
}
