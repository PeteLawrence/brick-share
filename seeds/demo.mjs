import { randomUUID } from "node:crypto";
import { starter } from "../catalog.mjs";
import { backfill } from "../notifications.mjs";
export async function seed(d) {
  if (!(await d("members").first()))
    await d.transaction(async (t) => {
      await t("members").insert(
        ["Alex Morgan", "Jamie Chen", "Sam Rivera", "Mia Patel"].map(
          (name, i) => ({
            id: "m" + i,
            name,
            email: "member" + i + "@example.invalid",
            isAdmin: i === 0 ? 1 : 0,
            role: i ? null : "admin",
          }),
        ),
      );
      for (let i = 0; i < 4; i++)
        for (let j = i + 1; j < 4; j++)
          await t("friendships").insert({
            first: "m" + i,
            second: "m" + j,
            sender: "m" + i,
            accepted: 1,
          });
      for (let i = 0; i < 27; i++)
        await t("copies").insert({
          id: "c" + i,
          owner: "m" + (i < 12 ? 0 : 1 + (i % 3)),
          code: starter[i].code,
          build: [
            "Built",
            "Built",
            "Building",
            "Unbuilt",
            "Built",
            "Building",
            "Built",
            "Built",
            "Unbuilt",
          ][i % 9],
          sharing: +![1, 6, 8, 11, 14].includes(i),
          complete: 1,
          missing: "",
          shortages: "[]",
          notes: "",
          created: Date.now() - i * 10000,
        });
      await t("trades").insert(
        [
          ["c3", "m1", "Lent"],
          ["c0", "m2", "Pending"],
          ["c4", "m3", "Pending"],
          ["c13", "m0", "Lent"],
        ].map(([copy, borrower, status]) => ({
          copy,
          borrower,
          status,
          id: randomUUID(),
          message:
            status === "Pending" ? "Could I borrow this for the weekend?" : "",
          updated: Date.now(),
          lent: status === "Lent" ? Date.now() : null,
        })),
      );

      await backfill(t);
    });
}
