// Preloaded only by the isolated scanner browser test.
const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (input, ...args) => {
  const url = new URL(input.url || input);
  if (url.hostname !== "api.upcitemdb.com")
    return fetchOriginal(input, ...args);
  if (url.searchParams.get("upc") !== "4005556125548")
    return Response.json({ code: "OK", items: [] });
  return Response.json({
    code: "OK",
    items: [
      {
        ean: "4005556125548",
        title:
          "Ravensburger - 3D Puzzle - Big Ben London - 216 Piece - Jigsaw Puzzle",
        brand: "Ravensburger",
        model: "RVB12554",
        category: "Toys & Games > Puzzles",
        description: "Big Ben 3D Puzzle",
        images: ["https://example.org/puzzle.jpg"],
      },
    ],
  });
};
