import { prepareBrowserDatabase } from "./browser-db.mjs";
import { connect, savePhoto } from "../db.mjs";
import { beginImport, populate } from "../inventory.mjs";
import { fixture } from "./parts-fixture.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
mkdirSync("work", { recursive: true });
const root = "http://127.0.0.1:3137";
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
const filename = "work/" + randomUUID() + ".db";
await prepareBrowserDatabase(filename);
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    ...(process.argv.includes("--dev") ? ["dev", "--webpack"] : ["start"]),
    "-p",
    "3137",
    "-H",
    "127.0.0.1",
  ],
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
      DATABASE_URL: filename,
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
  const duplicateKeys = [];
  for (const p of [a, b]) {
    p.on("console", (message) => {
      if (message.text().includes("two children with the same key"))
        duplicateKeys.push(message.text());
    });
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
  await click(a, "Add set");
  await a.getByPlaceholder("Set number, name or keyword").fill("21338");
  await a.locator(".results button").first().click();
  await a
    .getByRole("combobox", { name: "Sharing" })
    .selectOption("For sharing");
  await click(a, "Add to collection");
  await a.locator("article").waitFor();
  const db = connect("sqlite", filename);
  try {
    await populate(db, await beginImport(db), fixture);
  } finally {
    await db.destroy();
  }
  await a.locator("article .card").click();
  assert.equal(await a.getByText("Cabin guest").count(), 0);
  await click(a, "View minifigures");
  await a.getByText("Minifigures (2)").waitFor();
  await a.getByText("Cabin guest").waitFor();
  await a.getByRole("button", { name: /^← / }).click();
  for (const [name, url] of [
    [
      "Building instructions",
      "https://www.lego.com/service/buildinginstructions/21338",
    ],
    [
      "Alternate builds",
      "https://rebrickable.com/sets/21338-1/a-frame-cabin/#alt_builds",
    ],
  ]) {
    const link = a
      .locator(".setViews")
      .getByRole("link", { name, exact: true });
    assert.equal(await link.getAttribute("href"), url);
    assert.equal(await link.getAttribute("target"), "_blank");
  }
  await click(a, "View parts");
  await click(a, "Increase missing 3001");
  await a.setViewportSize({ width: 375, height: 812 });
  await click(a, "Find spares");
  await a.getByText(/No matching spares/).waitFor();
  await a.getByLabel("Include alternate parts").check();
  await a.getByText(/Other catalogue options/).click();
  await a.getByText("3010", { exact: true }).waitFor();
  const thumbnail = a.getByRole("img", { name: "Red 3010" });
  await thumbnail.scrollIntoViewIfNeeded();
  assert.ok(
    await thumbnail.evaluate(async (img) => {
      await img.decode();
      return img.naturalWidth > 0;
    }),
  );
  assert.ok(
    await a
      .getByRole("dialog")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await click(a, "Attach");
  await a.getByText("Attached alternate").waitFor();
  await thumbnail.waitFor();
  await a.setViewportSize({ width: 1280, height: 720 });
  await click(a, "Remove reference");
  await a.getByText("Attached alternate").waitFor({ state: "hidden" });
  await a.getByRole("dialog").getByLabel("Close").click();
  await a.locator("article .card").click();
  const dialog = a.getByRole("dialog");
  await dialog.getByText("Incomplete · 1 missing piece").waitFor();
  assert.equal(await dialog.getByText(/1 × Red 3001/).isVisible(), false);
  assert.equal(await dialog.getByText(/Unbuilt/).count(), 0);
  assert.equal(await dialog.locator(".setViews + .setSharing").count(), 1);
  await dialog.getByLabel("Close").click();
  await click(a, "Friends");
  assert.equal(a.url(), root + "/friends");
  await a.goto(root + "/loans?tab=borrowed");
  await a.locator(".tabs .chosen", { hasText: "Borrowed" }).waitFor();
  await click(a, "History");
  assert.equal(a.url(), root + "/loans?tab=history");
  await a.goBack();
  await a.locator(".tabs .chosen", { hasText: "Borrowed" }).waitFor();
  await a.goForward();
  await a.locator(".tabs .chosen", { hasText: "History" }).waitFor();
  await click(a, "Friends");
  await a.reload();
  const friendCode = await a.getByLabel("Your friend code").inputValue();
  await click(a, "Invite member");
  await click(a, "Generate invitation");
  const invite = await a.getByLabel("Private link").inputValue();
  await register(b, invite, "Friend");
  await click(b, "Explore");
  await b.locator("article .card").click();
  await b.getByRole("dialog").waitFor();
  assert.equal(await b.getByText("Edit catalogue details").count(), 0);
  await click(b, "View minifigures");
  await b.getByText("Cabin guest").waitFor();
  await b.getByRole("button", { name: /^← / }).click();
  const summary = b.getByText("Incomplete · 1 missing piece");
  await summary.click();
  await b.getByText(/1 × Red 3001/).waitFor();
  await summary.click();
  await b.getByText(/1 × Red 3001/).waitFor({ state: "hidden" });
  await click(b, "Request to borrow");
  await click(b, "Send request");
  await b.getByText("Request sent").waitFor();
  for (let tick = 0; tick < 100 && !mailbox.length; tick++)
    await a.waitForTimeout(150);
  assert.equal(mailbox.length, 1);
  assert.match(mailbox[0], /owner@example.org/i);
  const link = mailbox[0].match(
    /http:\/\/127\.0\.0\.1:3137\/\?activity=[a-f0-9-]+/,
  )[0];
  await a.goto(link);
  await a.getByText("Incoming", { exact: true }).waitFor();
  console.log("SMTP delivery and activity link passed");
  await click(a, "Accept");
  await click(a, "Mark as lent");
  await a.getByText("No requests here yet.").waitFor();
  await click(a, "Loans");
  await click(a, "Send reminder");
  await a.getByText("Return reminder sent").waitFor();
  await b.reload();
  await click(b, "Notifications");
  await b.getByText("Return reminder", { exact: true }).waitFor();
  await b.screenshot({ path: "work/notification-mobile.png" });
  await click(b, "Mark all as read");
  await b.getByText("Unread (0)").waitFor();
  await click(b, "Preferences");
  await b.getByLabel("Email alerts").uncheck();
  await b.locator("input[type=checkbox]:enabled").first().waitFor();
  await b.waitForFunction(
    () => !document.querySelector(".preference input").disabled,
  );
  await b.reload();
  await click(b, "Notifications");
  await click(b, "Preferences");
  assert.equal(await b.getByLabel("Email alerts").isChecked(), false);
  await click(b, "Close");
  await click(a, "Mark returned");
  await a.getByText("No loans here yet.").waitFor();
  await click(a, "History");
  await a.getByText(/Returned/).waitFor();
  await click(a, "Account");
  await click(a, "Sign out");
  await a.getByLabel("Email").fill("Owner@example.org");
  await a.getByLabel("Password").fill("test-password-123");
  await click(a, "Sign in");
  assert.equal(
    await a.locator("article h3").first().innerText(),
    "A-Frame Cabin",
  );
  await a.locator("article .card").click();
  await dialog
    .locator("button.outline")
    .filter({ hasText: "Edit catalogue details" })
    .waitFor();
  assert.equal(await dialog.locator("input[type=file]").count(), 0);
  assert.equal(await dialog.getByText("Add photo").count(), 0);
  assert.equal(await dialog.locator(".gallery").count(), 0);
  const photoDb = connect("sqlite", filename);
  try {
    const copy = await photoDb("copies").where({ code: "21338-1" }).first();
    await savePhoto(
      photoDb,
      copy.owner,
      copy.id,
      readFileSync("public/sets/21338.webp", "base64"),
    );
  } finally {
    await photoDb.destroy();
  }
  await a.reload();
  await a.locator("article .card").click();
  await click(a, "View photo 1");
  const photo = await a.locator(".full").getAttribute("src");
  assert.equal((await b.request.get(root + photo)).status(), 200);
  assert.equal(
    (await (await browser.newContext()).request.get(root + photo)).status(),
    401,
  );
  await click(a, "Close");
  await click(a, "Friends");
  await click(a, "Remove friend");
  await a
    .getByRole("dialog")
    .getByRole("button", { name: "Remove friend" })
    .click();
  await a.getByText("Friend removed", { exact: true }).waitFor();
  assert.equal((await b.request.get(root + photo)).status(), 404);
  await b.reload();
  await click(b, "Explore");
  await b.getByText("Add friends to explore their sets").waitFor();
  await click(b, "Friends");
  await b.getByLabel("Their friend code").fill(friendCode);
  await click(b, "Send friend request");
  await b.getByText("Friend request sent", { exact: true }).waitFor();
  await a.reload();
  await click(a, "Friends");
  await click(a, "Accept");
  await a.getByText("Friend request accepted").waitFor();
  await click(a, "Stats");
  await a.getByText("Sets by theme").waitFor();
  await a.screenshot({ path: "work/stats.png" });
  await b.reload();
  await click(b, "My Collection");
  await click(b, "Add set");
  await b.getByPlaceholder("Set number, name or keyword").fill("10295");
  await b.locator(".results button").first().click();
  await b
    .getByRole("combobox", { name: "Sharing" })
    .selectOption("For sharing");
  await click(b, "Add to collection");
  await b.locator("article").waitFor();
  await click(b, "Explore");
  await b
    .locator("article")
    .filter({ hasText: "Cabin" })
    .locator(".card")
    .click();
  await click(b, "Propose permanent swap");
  await b.locator("dialog select").selectOption({ index: 1 });
  await click(b, "Send permanent swap offer");
  await b.getByText("Swap offer sent").waitFor();
  await b.screenshot({ path: "work/swap.png" });
  await a.reload();
  await a.locator("nav button").filter({ hasText: "Swaps" }).click();
  await click(a, "Review swap");
  await click(a, "Confirm permanent swap");
  await a.getByText("Swap completed").waitFor();
  await click(a, "My Collection");
  assert.equal(await a.locator("article h3").innerText(), "Porsche 911");
  await b.reload();
  await click(b, "My Collection");
  assert.equal(await b.locator("article h3").innerText(), "A-Frame Cabin");
  assert.equal((await b.request.get(root + photo)).status(), 404);
  assert.equal((await a.request.get(root + photo)).status(), 200);
  await click(a, "Stats");
  await a.locator(".album button").click();
  await click(a, "View photo 1");
  a.once("dialog", (d) => d.accept());
  await click(a, "Delete photo");
  await a.getByText("Photo deleted").waitFor();
  assert.equal((await a.request.get(root + photo)).status(), 404);
  await click(a, "Close");
  await click(a, "My Collection");
  await a.locator("article .card").click();
  await click(a, "Transfer ownership");
  await a.locator("dialog select").selectOption({ label: "Friend" });
  await click(a, "Send transfer");
  await a.getByText("Transfer sent").waitFor();
  await a.getByText("Withdraw transfer").waitFor();
  await b.reload();
  await b.locator("nav button").filter({ hasText: "Requests" }).click();
  await click(b, "Accept transfer");
  await b.getByText("Ownership transferred").waitFor();
  await click(b, "My Collection");
  assert.equal(await b.locator("article").count(), 2);
  await b
    .locator("article")
    .filter({ hasText: "Porsche 911" })
    .getByText("Not for sharing")
    .waitFor();
  await a.reload();
  await click(a, "My Collection");
  await a.getByText("No sets yet").waitFor();
  await click(a, "Requests");
  await click(a, "History");
  await a.getByText(/Ownership transfer · Completed/).waitFor();
  await click(a, "My Collection");
  await click(a, "Add set");
  await a.getByPlaceholder("Set number, name or keyword").waitFor();
  assert.equal(
    await a
      .getByRole("button", { name: /Add puzzle|Other set|Scan barcode/ })
      .count(),
    0,
  );
  await click(a, "Close");
  await click(b, "Stats");
  await b.getByText("Sets by theme").waitFor();
  assert.equal(await b.getByText("Sets by type").count(), 0);
  assert.deepEqual(duplicateKeys, []);
  console.log("Two-account workflow passed");
} finally {
  await browser?.close();
  server.kill();
  smtp.close();
}
