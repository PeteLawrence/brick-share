// Catalogue codes identify products globally. A copy inherits its type from the catalogue.
export const enabledKinds = ["LEGO"];

export function enabledCodes(db) {
  return db("catalog").whereIn("kind", enabledKinds).select("code");
}

export function enabledCopies(db) {
  return db("copies").whereIn("code", enabledCodes(db)).select("id");
}

export function enabledOffers(query, db) {
  return query
    .whereIn("offered", enabledCopies(db))
    .where((q) => q.whereNull("wanted").orWhereIn("wanted", enabledCopies(db)));
}

export function enabledAlerts(query, db) {
  return query.where((q) =>
    q
      .whereIn(
        "activity",
        db("trades").whereIn("copy", enabledCopies(db)).select("id"),
      )
      .orWhereIn("activity", enabledOffers(db("swaps"), db).select("id")),
  );
}
