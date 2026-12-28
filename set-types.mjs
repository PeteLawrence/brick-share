// Catalogue codes identify products globally. A copy inherits its type from the catalogue.
export const enabledKinds = ["LEGO"];

export function enabledCodes(db) {
  return db("catalog").whereIn("kind", enabledKinds).select("code");
}

export function enabledCopies(db, viewer) {
  const copies = db("copies").whereIn("code", enabledCodes(db)).select("id");
  // Activity history may include former friends and removed copies, but never another member's hidden set.
  if (viewer !== undefined)
    copies.where((q) => q.where("owner", viewer).orWhereIn("sharing", [0, 1]));
  return copies;
}

export function enabledOffers(query, db, viewer) {
  return query
    .whereIn("offered", enabledCopies(db, viewer))
    .where((q) =>
      q.whereNull("wanted").orWhereIn("wanted", enabledCopies(db, viewer)),
    );
}

export function enabledAlerts(query, db) {
  const viewer = db.ref("notifications.member");
  return query.where((q) =>
    q
      .whereIn(
        "activity",
        db("trades").whereIn("copy", enabledCopies(db, viewer)).select("id"),
      )
      .orWhereIn(
        "activity",
        enabledOffers(db("swaps"), db, viewer).select("id"),
      ),
  );
}
