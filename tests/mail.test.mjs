import { connect, init } from "../db.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { SMTPServer } from "smtp-server";
import { sendAccountLink } from "../mail.mjs";

test("account mail identifies SES verification failures without logging private data", async (t) => {
  const d = connect("sqlite", ":memory:");
  t.after(() => d.destroy());
  await init(d);
  const log = t.mock.method(console, "error", () => {});
  const smtp = new SMTPServer({
    disabledCommands: ["AUTH", "STARTTLS"],
    onData(stream, session, done) {
      stream.resume();
      stream.on("end", () =>
        done(
          Object.assign(
            new Error(
              "Message rejected: Email address is not verified. private@example.org",
            ),
            { responseCode: 554 },
          ),
        ),
      );
    },
  });
  await new Promise((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  t.after(() => smtp.close());
  Object.assign(process.env, {
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtp.server.address().port),
    SMTP_USER: "",
    SMTP_FROM: "brick@example.invalid",
    BRICK_DEMO: "0",
    APP_URL: "http://localhost:3000",
  });
  await assert.rejects(
    sendAccountLink(d, "private@example.org", "invite", "secret-token"),
    /unverified address/,
  );
  const output = JSON.stringify(log.mock.calls[0].arguments);
  assert.match(output, /554/);
  assert.doesNotMatch(output, /private@example|secret-token/);
});
