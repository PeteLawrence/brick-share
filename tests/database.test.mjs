import { changeFriend } from "../friendships.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { connect, init, modify, uid } from "../db.mjs";
for (const [provider, url] of [
  ["sqlite", ":memory:"],
  ["postgresql", process.env.TEST_POSTGRES],
  ["mysql", process.env.TEST_MYSQL],
]) {
  test(
    provider +
      " copy permissions, concurrent requests, direct loans and returns",
    { skip: !url },
    async () => {
      const db = connect(provider, url);
      const copy = uid(),
        base = { copy, message: "" };
      try {
        await init(db);
        const owner = uid(),
          a = uid(),
          b = uid();
        await db("members").insert(
          [owner, a, b].map((id) => ({
            id,
            email: id + "@example.invalid",
            name: "Test",
          })),
        );
        await db("copies").insert({
          id: copy,
          owner,
          code: "21338-1",
          sharing: 0,
        });
        const run = (who, action, x) =>
          modify(db, who, action, { ...base, ...x });
        await assert.rejects(run(a, "request"));
        await assert.rejects(run(b, "remove"));
        await run(owner, "edit", { fields: { sharing: 1 } });
        await assert.rejects(run(owner, "request"));
        await assert.rejects(run(a, "request"), /between friends/);
        for (const member of [a, b]) {
          await changeFriend(db, member, owner, "friendRequest");
          await changeFriend(db, owner, member, "friendAccept");
        }
        await Promise.all([run(a, "request"), run(b, "request")]);
        await assert.rejects(run(a, "request"));
        const req = await db("trades").where({ copy });
        assert.equal(req.length, 2);
        await assert.rejects(run(a, "accept", { trade: req[0].id }));
        const result = await Promise.allSettled(
          req.map((t) => run(owner, "accept", { trade: t.id })),
        );
        assert.equal(result.filter((x) => x.status === "fulfilled").length, 1);
        const current = await db("trades")
          .where({ copy, status: "Reserved" })
          .first();
        const trade = current.id;
        await run(owner, "handover", { trade });
        await assert.rejects(run(owner, "remove"));
        await assert.rejects(run(owner, "lend", { borrower: b }));
        await assert.rejects(run(a, "return", { trade }));
        await run(owner, "return", { trade });
        await run(owner, "lend", { borrower: a });
        assert.equal(
          (await db("trades").where({ copy, status: "Lent" })).length,
          1,
        );
        assert.equal(
          (await db("trades").where({ copy, status: "Returned" })).length,
          1,
        );
      } finally {
        await db.destroy();
      }
    },
  );
}
