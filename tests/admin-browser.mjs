import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
mkdirSync("work", { recursive: true });
const root = "http://127.0.0.1:3154";
import { SMTPServer } from "smtp-server";
const mailbox = [];
const smtp = new SMTPServer({
  disabledCommands: ["AUTH", "STARTTLS"],
  onData(stream, session, done) {
    let message = "";
    stream.on("data", (chunk) => (message += chunk));
    stream.on("end", () => {
      mailbox.push(message.replace(/=\r?\n/g, "").replace(/=3D/g, "="));
      done();
    });
  },
});
await new Promise((resolve) => smtp.listen(0, "127.0.0.1", resolve));
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-p", "3154", "-H", "127.0.0.1"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      SMTP_HOST: "127.0.0.1",
      SMTP_USER: "",
      SMTP_PORT: String(smtp.server.address().port),
      SMTP_FROM: "alerts@example.invalid",
      APP_URL: root,
      DATABASE_PROVIDER: "sqlite",
      DATABASE_URL: "work/" + randomUUID() + ".db",
      BRICK_DEMO: "0",
      SECURE_COOKIE: "0",
    },
  },
);
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  for (let i = 0; i < 40; i++) {
    if (await fetch(root).catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  const a = await browser.newPage();
  const b = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const p of [a, b]) {
    p.setDefaultTimeout(15000);
    p.on("pageerror", console.error);
  }
  const click = (p, name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  async function register(p, url, name) {
    await p.goto(url);
    await p.getByLabel("Name", { exact: true }).fill(name);
    await p.getByLabel("Email").fill(name + "@example.org");
    await p.getByLabel("Password").fill("test-password-123");
    await click(p, "Create account");
    await p.getByText("No sets yet").waitFor();
  }
  await register(a, root, "Owner");
  await click(a, "Account");
  await click(a, "User Management");
  await click(a, "Invite member");
  await a.getByLabel("Email address").fill("friend@example.org");
  await click(a, "Send invitation");
  await a.getByText("Invitation sent", { exact: true }).waitFor();
  assert.equal(mailbox.length, 1);
  const invite = mailbox[0].match(
    /http:\/\/127\.0\.0\.1:3154\/\?invite=[\da-f-]+/,
  )[0];
  await register(b, invite, "Friend");
  await b.getByRole("button", { name: "Account" }).click();
  assert.equal(await b.getByText("User Management").count(), 0);
  await click(b, "Sign out");
  await click(b, "Forgot password?");
  await b.getByLabel("Email address").fill("friend@example.org");
  await click(b, "Send reset link");
  await b.getByText("Check your email").waitFor();
  for (let i = 0; mailbox.length < 2 && i < 100; i++)
    await b.waitForTimeout(100);
  async function setPassword(page, index) {
    assert.ok(mailbox[index], "Missing email " + index);
    const url = mailbox[index].match(
      /http:\/\/127\.0\.0\.1:3154\/#reset=[\da-f-]+/,
    )[0];
    await page.goto(url);
    await page.getByLabel("New password").fill("new-password-456");
    await page.getByLabel("Confirm password").fill("new-password-456");
    await click(page, "Save password");
    await page.getByText("Password saved").waitFor();
    await click(page, "Back to sign in");
  }
  await setPassword(b, 1);
  await b.getByLabel("Email", { exact: true }).fill("friend@example.org");
  await b.getByLabel("Password", { exact: true }).fill("new-password-456");
  await click(b, "Sign in");
  await b.getByText("No sets yet").waitFor();
  await a.reload();
  await click(a, "Account");
  await click(a, "User Management");
  await click(a, "Create user");
  await a.getByLabel("Display name").fill("Taylor");
  await a.getByLabel("Email address").fill("taylor@example.org");
  await click(a, "Create and email setup link");
  await a.getByText("Setup pending").waitFor();
  const c = await browser.newPage();
  await setPassword(c, 2);
  a.on("dialog", (d) => d.accept());
  const friend = a.locator(".userRow").filter({ hasText: "Friend" });
  await friend.getByText("Make admin").click();
  await friend.getByText("Make member").waitFor();
  await b.reload();
  await b.getByText("Welcome back").waitFor();
  await a.waitForTimeout(4300);
  await a.screenshot({ path: "work/admin-desktop.png" });
  await a.setViewportSize({ width: 390, height: 844 });
  await a.screenshot({ path: "work/admin-mobile.png" });
  await friend.getByText("Make member").click();
  await friend.getByText("Make admin").waitFor();
  await friend.getByText("Disable access").click();
  await friend.getByText("Enable access").waitFor();
  await friend.getByText("Enable access").click();
  await friend.getByText("Reset password").click();
  await a.getByText("Link sent", { exact: true }).waitFor();
  assert.ok(mailbox[3].includes("#reset="));
  await click(a, "Invite member");
  async function checkDraft(email, fragment) {
    const link = await a.getByLabel("Private link").inputValue();
    assert.ok(link.includes(fragment));
    const draft = new URL(
      await a.getByRole("link", { name: /Email link/ }).getAttribute("href"),
    );
    assert.equal(draft.protocol, "mailto:");
    assert.equal(decodeURIComponent(draft.pathname), email);
    assert.ok(draft.searchParams.get("body").includes(link));
    assert.equal(mailbox.length, 4);
  }
  await click(a, "Generate invitation");
  await checkDraft("", "?invite=");
  await click(a, "Close");
  await click(a, "Invitations (1)");
  await click(a, "New link");
  await a.getByLabel("Private link").waitFor();
  await click(a, "Close");
  await click(a, "Revoke");
  await a.getByText("No invitations", { exact: true }).waitFor();
  await a.reload();
  await click(a, "Account");
  await click(a, "User Management");
  await click(a, "Invite member");
  await a.getByLabel("Email address").fill("guest+one@example.org");
  await click(a, "Generate invitation");
  await checkDraft("guest+one@example.org", "?invite=");
  await click(a, "Close");
  await click(a, "Create user");
  await a.getByLabel("Display name").fill("Robin");
  await a.getByLabel("Email address").fill("robin@example.org");
  await click(a, "Create and get setup link");
  await checkDraft("robin@example.org", "#reset=");
  console.log("Admin and recovery flow passed");
} finally {
  await browser?.close();
  server.kill();
  smtp.close();
}
