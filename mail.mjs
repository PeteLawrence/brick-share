import { enabledAlerts } from "./set-types.mjs";
import nodemailer from "nodemailer";

export function mailEnabled() {
  return (
    process.env.BRICK_DEMO !== "1" &&
    !!(process.env.SMTP_HOST && process.env.SMTP_FROM && process.env.APP_URL)
  );
}
function transport() {
  const {
    SMTP_HOST: host,
    SMTP_PORT,
    SMTP_USER: user,
    SMTP_PASS: pass,
  } = process.env;
  const port = Number(SMTP_PORT || 587);
  const secure = port === 465;
  return nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: !secure && !["localhost", "127.0.0.1", "::1"].includes(host),
    auth: user ? { user, pass } : undefined,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 20000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

function suppressed(d, email) {
  return d("mailSuppressions")
    .where({ email: email.trim().toLowerCase() })
    .first("reason");
}

export async function deliver(d, now = Date.now()) {
  if (!mailEnabled()) return;
  const pending = await enabledAlerts(d("notifications"), d)
    .where({ delivery: "queued" })
    .where("due", "<=", now)
    .orderBy("created")
    .limit(20);
  if (!pending.length) return;
  const client = transport();
  for (const n of pending) {
    // A short lease prevents overlapping workers from sending the same message.
    const job = d("notifications").where({ id: n.id });
    if (
      !(await job
        .clone()
        .where({ delivery: "queued" })
        .where("due", "<=", now)
        .update({ due: Date.now() + 180000 }))
    )
      continue;
    const recipient = await d("members")
      .where({ id: n.member, disabled: 0, emailAlerts: 1 })
      .first();
    if (!recipient || (await suppressed(d, recipient.email))) {
      await job.update({ delivery: "skipped" });
      continue;
    }
    try {
      const url = new URL(process.env.APP_URL);
      if (!["https:", "http:"].includes(url.protocol))
        throw Error("Invalid URL");
      url.searchParams.set("activity", n.activity);
      await client.sendMail({
        from: process.env.SMTP_FROM,
        to: { address: recipient.email, name: "" },
        subject: "BrickShare · " + n.heading,
        text: [
          n.body,
          "Open in BrickShare",
          url.toString(),
          "You can turn off email alerts in Notifications → Preferences.",
        ].join("\n\n"),
        messageId: "<" + n.id + "@" + url.hostname + ">",
      });
    } catch (error) {
      const attempts = n.attempts + 1;
      const delay = [60000, 300000, 1800000, 7200000][attempts - 1];
      console.error(
        "BrickShare email delivery failed",
        error.code || "SMTP failure",
        error.responseCode || "",
        delay ? "retry scheduled" : "retries exhausted",
      );
      await job.update({
        delivery: delay ? "queued" : "failed",
        due: now + (delay || 0),
        attempts,
      });
      continue;
    }
    await job.update({ delivery: "sent" });
  }
}

export function startMailer(database) {
  if (globalThis.brickMailTimer || !mailEnabled()) return;
  let busy = false;
  globalThis.brickMailTimer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await deliver(await database());
    } catch {
      console.error("BrickShare email worker could not process the queue");
    } finally {
      busy = false;
    }
  }, 5000);
  globalThis.brickMailTimer.unref?.();
}

// Account links are delivered directly and never written to the notification queue.
export async function sendAccountLink(d, email, kind, secret) {
  if (!mailEnabled())
    throw new Error("Email delivery is not configured", { cause: "public" });
  if (await suppressed(d, email))
    throw new Error("Email delivery is suppressed for this address", {
      cause: "public",
    });
  const url = new URL(process.env.APP_URL);
  if (!["https:", "http:"].includes(url.protocol))
    throw new Error("Check APP_URL", { cause: "public" });
  url.search = "";
  url.hash = "";
  if (kind === "invite") url.searchParams.set("invite", secret);
  else url.hash = "reset=" + secret;
  const [subject, instruction] = {
    invite: [
      "Join your BrickShare group",
      "You’ve been invited to BrickShare. Register with this email address within seven days.",
    ],
    setup: [
      "Set up your BrickShare account",
      "An administrator created your account. Choose your password within seven days.",
    ],
    reset: [
      "Reset your BrickShare password",
      "A password reset was requested for your account. Choose a new password within one hour.",
    ],
  }[kind];
  try {
    await transport().sendMail({
      from: process.env.SMTP_FROM,
      to: { address: email, name: "" },
      subject,
      text: [
        instruction,
        url.toString(),
        "This link works once. Keep it private. If you weren’t expecting this email, you can ignore it.",
      ].join("\n\n"),
    });
  } catch (error) {
    // Raw SMTP replies can include addresses and account identifiers.
    const unverified =
      error.responseCode === 554 &&
      /email address is not verified/i.test(error.response);
    console.error(
      "BrickShare account email failed",
      kind,
      error.code || "SMTP failure",
      error.responseCode || "",
      error.command || "",
      unverified ? "unverified identity" : "",
    );
    throw new Error(
      unverified
        ? "Email provider rejected an unverified address. Check sender verification and SES sandbox restrictions."
        : "Email could not be sent. Check SMTP settings and try again.",
      { cause: "public" },
    );
  }
}
