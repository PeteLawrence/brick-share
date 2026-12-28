import { test } from "node:test";
import assert from "node:assert/strict";
import { connect, init, modify, exchange, savePhoto } from "../db.mjs";
import {
  enabledCodes,
  enabledCopies,
  enabledOffers,
  enabledAlerts,
} from "../set-types.mjs";

test("disabled catalogue types survive upgrades without appearing in LEGO activity", async () => {
  const d = await init(connect("sqlite", ":memory:"), true);
  try {
    assert.equal((await d("catalog").first()).kind, "LEGO");
    await d("catalog").insert({
      code: "legacy",
      kind: "Puzzle",
      title: "Sunset",
      barcode: "123",
    });
    await d("copies").insert({
      id: "p1",
      code: "legacy",
      owner: "m1",
      sharing: 1,
    });
    await d("swaps").insert({
      id: "mixed",
      offered: "c2",
      wanted: "p1",
      sender: "m0",
      recipient: "m1",
      status: "Pending",
    });
    await d("trades").insert({
      id: "hidden",
      copy: "p1",
      borrower: "m2",
      status: "Lent",
    });
    await d("notifications").insert(
      ["hidden", "mixed"].map((activity) => ({
        id: activity,
        member: "m1",
        activity,
        event: "Pending",
        created: 1,
      })),
    );
    await init(d, true);
    assert.equal(
      await enabledCodes(d).where({ code: "legacy" }).first(),
      undefined,
    );
    assert.equal(await enabledCopies(d).where({ id: "p1" }).first(), undefined);
    assert.equal(
      await enabledOffers(d("swaps"), d).where({ id: "mixed" }).first(),
      undefined,
    );
    assert.deepEqual(
      await enabledAlerts(d("notifications"), d).whereIn("activity", [
        "hidden",
        "mixed",
      ]),
      [],
    );
    for (const action of ["request", "edit", "remove"])
      await assert.rejects(
        modify(d, "m1", action, { copy: "p1", fields: { sharing: 0 } }),
        /no longer available/,
      );
    await assert.rejects(
      exchange(d, "m1", "approve", { id: "mixed" }),
      /unavailable/,
    );
    await assert.rejects(
      exchange(d, "m1", "transfer", {
        offered: "p1",
        wanted: null,
        recipient: "m0",
      }),
      /unavailable/,
    );
    await assert.rejects(savePhoto(d, "m1", "p1", "test"));
    assert.equal(
      (await d("catalog").where({ code: "legacy" }).first()).barcode,
      "123",
    );
    assert.equal((await d("copies").where({ id: "p1" }).first()).removed, 0);
  } finally {
    await d.destroy();
  }
});
