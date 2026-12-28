import test from "node:test";
import assert from "node:assert/strict";
import { init, connect, modify, exchange } from "../db.mjs";
import { markSeen } from "../notifications.mjs";
import { deliver } from "../mail.mjs";
import { SMTPServer } from "smtp-server";

test("activity, read state, return reminders, delivery retries and privacy", async () => {
  const d = connect("sqlite", ":memory:");
  const mail = [];
  let fail = true;
  const smtp = new SMTPServer({
    disabledCommands: ["AUTH", "STARTTLS"],
    onData(stream, session, done) {
      let message = "";
      stream.on("data", (b) => (message += b));
      stream.on("end", () => {
        if (fail) return done(new Error("temporary failure"));
        mail.push(message);
        done();
      });
    },
  });
  await new Promise((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  Object.assign(process.env, {
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtp.server.address().port),
    SMTP_USER: "",
    SMTP_FROM: "brick@example.invalid",
    BRICK_DEMO: "0",
    APP_URL: "http://localhost:3000",
  });
  try {
    await init(d, true);
    const inbox = (member) => d("notifications").where({ member, seen: 0 });
    assert.equal((await inbox("m0")).length, 2);
    assert.equal(
      (await d("notifications").where({ delivery: "queued" })).length,
      0,
    );
    await modify(d, "m1", "request", {
      copy: "c2",
      message: "keep this out of email",
    });
    const r = await d("trades").where({ copy: "c2" }).first();
    const n = await inbox("m0").where({ activity: r.id }).first();
    await markSeen(d, "m1", [n.id], true);
    assert.equal((await inbox("m0")).length, 3);
    await markSeen(d, "m0", [n.id], true);
    assert.equal((await inbox("m0")).length, 2);
    const time = Date.now();
    await deliver(d, time);
    assert.equal(
      (await d("notifications").where({ id: n.id }).first()).attempts,
      1,
    );
    fail = false;
    await deliver(d, time + 61000);
    assert.equal(mail.length, 1);
    assert.match(mail[0], /member0@example.invalid/);
    assert.ok(mail[0].replace(/=\r?\n/g, "").includes(r.id));
    assert.ok(!mail[0].includes("keep this out"));
    await d("mailSuppressions").insert({
      email: "member0@example.invalid",
      reason: "Complaint",
      created: time,
    });
    await d("notifications")
      .where({ id: n.id })
      .update({ delivery: "queued", due: time });
    await deliver(d);
    assert.equal(
      (await d("notifications").where({ id: n.id }).first()).delivery,
      "skipped",
    );
    assert.equal(mail.length, 1);
    const input = { copy: "c2", trade: r.id };
    await modify(d, "m0", "accept", input);
    await modify(d, "m0", "handover", input);
    await assert.rejects(modify(d, "m1", "remind", input));
    await modify(d, "m0", "remind", input);
    await assert.rejects(modify(d, "m0", "remind", input));
    await modify(d, "m0", "return", input);
    await assert.rejects(modify(d, "m0", "remind", input));
    assert.equal((await inbox("m1").where({ activity: r.id })).length, 4);
    await d("members").where({ id: "m1" }).update({ emailAlerts: 0 });
    await deliver(d);
    assert.equal(mail.length, 1);
    await exchange(d, "m0", "transfer", {
      offered: "c2",
      wanted: null,
      recipient: "m2",
    });
    const offer = await d("swaps").first();
    await exchange(d, "m2", "approve", offer);
    assert.equal((await inbox("m0").where({ event: "Completed" })).length, 1);
    await exchange(d, "m0", "propose", { offered: "c4", wanted: "c12" });
    assert.ok((await inbox("m1")).some((n) => n.heading === "New swap"));
  } finally {
    smtp.close();
    await d.destroy();
  }
});
