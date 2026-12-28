import { verify } from "node:crypto";

const certificates = new Map();
async function download(url) {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error("SNS request failed");
  return response.text();
}
async function certificate(url) {
  const cached = certificates.get(url);
  if (cached?.expires > Date.now()) return cached.pem;
  const pem = await download(url);
  if (certificates.size >= 8)
    certificates.delete(certificates.keys().next().value);
  certificates.set(url, { pem, expires: Date.now() + 3600000 });
  return pem;
}

function parse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export async function receive(
  request,
  database,
  getCertificate = certificate,
  confirm = download,
) {
  // SNS uses text/plain by default. Bound the body even for chunked requests.
  const chunks = [];
  let length = 0;
  for await (const chunk of request.body ?? []) {
    length += chunk.length;
    if (length > 1024 * 1024) return 413;
    chunks.push(chunk);
  }
  const m = parse(Buffer.concat(chunks).toString());
  if (
    !m ||
    ![
      "Notification",
      "SubscriptionConfirmation",
      "UnsubscribeConfirmation",
    ].includes(m.Type)
  )
    return 400;
  const topics = process.env.SES_TOPIC_ARNS?.split(",").map((s) => s.trim());
  const region = /^arn:aws:sns:([a-z0-9-]+):\d{12}:[\w-]+$/.exec(
    m.TopicArn,
  )?.[1];
  if (!region || !topics?.includes(m.TopicArn)) return 403;
  const origin = "https://sns." + region + ".amazonaws.com/";
  if (
    typeof m.SigningCertURL !== "string" ||
    !m.SigningCertURL.startsWith(origin) ||
    !/^SimpleNotificationService-[a-zA-Z0-9]+\.pem$/.test(
      m.SigningCertURL.slice(origin.length),
    )
  )
    return 403;

  const fields = ["Message", "MessageId"];
  if (m.Type === "Notification") {
    if (Object.hasOwn(m, "Subject")) fields.push("Subject");
  } else fields.push("SubscribeURL");
  fields.push("Timestamp");
  if (m.Type !== "Notification") fields.push("Token");
  fields.push("TopicArn", "Type");
  if (
    fields.some((k) => typeof m[k] !== "string") ||
    typeof m.Signature !== "string" ||
    !["1", "2"].includes(m.SignatureVersion)
  )
    return 400;
  const signed = fields.map((k) => k + "\n" + m[k] + "\n").join("");
  if (
    !verify(
      m.SignatureVersion === "2" ? "RSA-SHA256" : "RSA-SHA1",
      Buffer.from(signed),
      await getCertificate(m.SigningCertURL),
      Buffer.from(m.Signature, "base64"),
    )
  )
    return 403;

  if (m.Type === "SubscriptionConfirmation") {
    // Build the request from the trusted topic instead of following supplied URLs.
    const query = new URLSearchParams({
      Action: "ConfirmSubscription",
      TopicArn: m.TopicArn,
      Token: m.Token,
    });
    await confirm(origin + "?" + query);
    return 204;
  }
  if (m.Type !== "Notification") return 204;
  const event = parse(m.Message);
  if (!event) return 400;
  const reason = event.notificationType ?? event.eventType;
  let recipients;
  if (reason === "Bounce") {
    if (!event.bounce?.bounceType) return 400;
    if (event.bounce.bounceType !== "Permanent") return 204;
    recipients = event.bounce.bouncedRecipients;
  } else if (reason === "Complaint") {
    if (event.complaint?.complaintFeedbackType === "not-spam") return 204;
    recipients = event.complaint?.complainedRecipients;
  } else return 204;
  if (!Array.isArray(recipients) || !recipients.length) return 400;
  const emails = new Set();
  for (const recipient of recipients) {
    if (typeof recipient?.emailAddress !== "string") return 400;
    const email = recipient.emailAddress.trim().toLowerCase();
    if (!email || email.length > 255) return 400;
    emails.add(email);
  }
  const d = await database();
  const created = Date.now();
  await d("mailSuppressions")
    .insert([...emails].map((email) => ({ email, reason, created })))
    .onConflict("email")
    .ignore();
  return 204;
}
