import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { connect, init } from "../db.mjs";
import { receive } from "../ses.mjs";
import { sendAccountLink } from "../mail.mjs";

const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const topic = "arn:aws:sns:eu-west-1:123456789012:feedback";
process.env.SES_TOPIC_ARNS = topic;
const origin = "https://sns.eu-west-1.amazonaws.com/";
function signed(event) {
  const fields = {
    Message: JSON.stringify(event),
    MessageId: "id",
    ...(event
      ? { Subject: "SES" }
      : { SubscribeURL: origin + "?Action=ConfirmSubscription" }),
    Timestamp: new Date().toISOString(),
    ...(!event && { Token: "token" }),
    TopicArn: topic,
    Type: event ? "Notification" : "SubscriptionConfirmation",
  };
  const bytes = Buffer.from(Object.entries(fields).flat().join("\n") + "\n");
  return {
    ...fields,
    SignatureVersion: "2",
    SigningCertURL: origin + "SimpleNotificationService-abc.pem",
    Signature: sign("RSA-SHA256", bytes, privateKey).toString("base64"),
  };
}
function post(message, d, confirm) {
  return receive(
    new Request("https://example.org/api/ses", {
      method: "POST",
      body: JSON.stringify(message),
    }),
    () => d,
    () => publicKey,
    confirm,
  );
}
test("only signed, trusted SNS subscriptions are confirmed", async () => {
  const m = signed(null);
  let calls = [];
  const confirm = (url) => calls.push(url);
  for (const patch of [
    { Token: "other" },
    { TopicArn: topic + "other" },
    { SigningCertURL: "https://example.org/cert.pem" },
  ])
    assert.equal(await post({ ...m, ...patch }, null, confirm), 403);
  assert.equal(await post(m, null, confirm), 204);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0]).origin + "/", origin);
  assert.equal(new URL(calls[0]).searchParams.get("Token"), "token");
});
test("SES suppresses only affected addresses and handles retries", async (t) => {
  const d = connect("sqlite", ":memory:");
  t.after(() => d.destroy());
  await init(d);
  const bounce = (bounceType) =>
    signed({
      notificationType: "Bounce",
      mail: { destination: ["other@example.org"] },
      bounce: {
        bounceType,
        bouncedRecipients: [{ emailAddress: "A@example.org" }],
      },
    });
  for (const m of [bounce("Transient"), signed({ eventType: "Delivery" })])
    assert.equal(await post(m, d), 204);
  assert.deepEqual(await d("mailSuppressions"), []);
  const hard = bounce("Permanent");
  assert.equal(await post({ ...hard, Message: "{}" }, d), 403);
  for (const m of [
    hard,
    hard,
    signed({
      eventType: "Complaint",
      complaint: {
        complainedRecipients: [
          { emailAddress: "b@example.org" },
          { emailAddress: "c@example.org" },
        ],
      },
    }),
  ])
    assert.equal(await post(m, d), 204);
  assert.deepEqual(
    await d("mailSuppressions").orderBy("email").pluck("email"),
    ["a@example.org", "b@example.org", "c@example.org"],
  );
  Object.assign(process.env, {
    SMTP_HOST: "localhost",
    SMTP_FROM: "x@example.org",
    APP_URL: "https://example.org",
    BRICK_DEMO: "0",
  });
  await assert.rejects(
    sendAccountLink(d, "B@example.org", "reset", "token"),
    /suppressed/,
  );
});
