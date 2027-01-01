import { prepareBrowserDatabase } from "./browser-db.mjs";
import { connect } from "../db.mjs";
import { beginImport, populate } from "../inventory.mjs";
import { fixture } from "./parts-fixture.mjs";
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
const filename = "work/" + randomUUID() + ".db";
await prepareBrowserDatabase(filename);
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
  await click(a, "Database status");
  assert.equal(a.url(), root + "/database");
  await a.getByText("SQLite", { exact: true }).waitFor();
  await a.getByRole("rowheader", { name: "members", exact: true }).waitFor();
  const total = a
    .locator(".databaseDetails .between")
    .filter({ hasText: "Total database size" })
    .locator("dd");
  assert.match(await total.innerText(), /[\d.,]+ [KMGT]B/);
  assert.equal(
    await a.locator(".adminIntro").getByText("Total database size").count(),
    0,
  );
  await a.setViewportSize({ width: 390, height: 844 });
  await a.reload();
  await total.waitFor();
  await a.getByRole("rowheader", { name: "Load collection" }).waitFor();
  await a.getByLabel("Performance history").selectOption("10080");
  await a.getByLabel("Chart metric").selectOption("rate");
  await a.locator(".dbPlot button").last().click();
  assert.equal(
    await a.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await a.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const bounds = await total.boundingBox();
  assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 844);
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390);
  await a.setViewportSize({ width: 1280, height: 720 });
  await click(a, "Refresh");
  await a.getByText("Connected", { exact: true }).waitFor();
  await click(a, "Account");
  await click(a, "Catalogue");
  assert.equal(a.url(), root + "/catalogue");
  await a.reload();
  async function checkHeader(name, metrics) {
    const hero = a.locator(".inventoryRefresh .hero");
    await hero.getByRole("heading", { name, exact: true }).waitFor();
    await hero.locator(".stats span").filter({ hasText: metrics }).waitFor();
    await a.waitForFunction(
      () =>
        !document
          .querySelector(".inventoryRefresh .stats")
          .textContent.includes("…"),
    );
    assert.equal(await hero.locator(".stats span").count(), 3);
    assert.equal(
      await a.locator(".catalogueTabs").count(),
      a.url().includes("/catalogue/") ? 0 : 1,
    );
    await hero.screenshot({
      path: "work/catalogue-" + name.replaceAll("/", "-") + ".png",
    });
    assert.ok(
      await hero.evaluate((el) => {
        const bounds = el.getBoundingClientRect();
        return [...el.querySelectorAll("h1,.stats span")].every((node) => {
          const rect = node.getBoundingClientRect();
          return (
            rect.top >= bounds.top &&
            rect.bottom <= bounds.bottom &&
            rect.left >= bounds.left &&
            rect.right <= bounds.right
          );
        });
      }),
    );
  }
  await checkHeader("Sets", /themes/);
  assert.deepEqual(await a.locator(".catalogueTabs button").allTextContents(), [
    "Sets",
    "Parts",
    "Minifigures",
  ]);

  await a.getByText("Never", { exact: true }).waitFor();
  const refresh = a.getByRole("button", { name: "Refresh inventory" });
  assert.ok(await refresh.isEnabled());
  await a.goto(root + "/catalogue/sets/21338-1");
  await a.locator(".itemHero").waitFor();
  assert.equal(await a.locator(".itemHero .stats span").count(), 1);
  const db = connect("sqlite", filename);
  try {
    await populate(db, await beginImport(db), fixture);
  } finally {
    await db.destroy();
  }
  await a.goto(root + "/inventory-refresh");
  assert.equal(a.url(), root + "/catalogue");
  await click(a, "Filters");
  await a
    .getByRole("combobox", { name: "Theme", exact: true })
    .selectOption("Ideas");
  await a.getByLabel("Release year").selectOption("2023");
  await a.getByLabel("Min pieces").fill("2082");
  await a.getByLabel("Max pieces").fill("2082");
  await a.getByText("1 result", { exact: true }).waitFor();
  await a.getByLabel("Search catalogue").fill("21338");
  await a.locator(".catalogueCard").filter({ hasText: "21338-1" }).click();
  assert.equal(a.url(), root + "/catalogue/sets/21338-1");
  await a.goBack();
  await a.getByRole("button", { name: "Filters (4)" }).waitFor();
  await a.waitForFunction(
    () => document.querySelector(".catalogueFilters select")?.value === "Ideas",
  );
  await click(a, "Clear filters");
  assert.equal(await a.getByLabel("Search catalogue").inputValue(), "21338");
  await a.setViewportSize({ width: 375, height: 812 });
  await click(a, "Parts");
  await checkHeader("Parts", /with alternates/);
  await click(a, "Filters");
  await a
    .getByRole("combobox", { name: "Colour", exact: true })
    .selectOption({ label: "Blue" });
  await a.getByLabel("Related parts").selectOption({ label: "Has alternates" });
  await a
    .locator(".catalogueCard")
    .getByText("Blue", { exact: true })
    .waitFor();
  await a.waitForFunction(
    () => document.body.scrollWidth <= document.body.clientWidth,
  );
  await click(a, "Minifigures");
  await checkHeader("Minifigures", /in one set only/);
  await click(a, "Filters");
  await a.getByLabel("Set appearances").selectOption("multiple");
  await a.getByText("No matching entries.").waitFor();
  await a.getByLabel("Set appearances").selectOption("one");
  await a.getByText("Cabin guest", { exact: true }).waitFor();
  await a.setViewportSize({ width: 1280, height: 720 });
  await a.goto(root + "/catalogue/sets/21338-1");
  await checkHeader("A-Frame Cabin", /pieces/);
  await click(a, "Minifigures (1)");
  await a.getByText("Cabin guest", { exact: true }).click();
  await checkHeader("Cabin guest", /across all sets/);
  await a.setViewportSize({ width: 360, height: 800 });
  await a.locator(".itemHero h1").evaluate((el) => {
    el.textContent =
      "Red Torso, Dark Tan/Reddish Brown Legs, Dark Brown Hair, Backpack";
  });
  await checkHeader(
    "Red Torso, Dark Tan/Reddish Brown Legs, Dark Brown Hair, Backpack",
    /across all sets/,
  );
  await a.setViewportSize({ width: 1280, height: 720 });
  await a.getByText("Sets (1)").waitFor();
  await a.goBack();
  await a.getByText("Cabin guest", { exact: true }).waitFor();
  await click(a, "Parts (1)");
  const part = a.locator('a[href="/catalogue/parts/3001"]');
  await part.click();
  await a.getByRole("heading", { name: "Alternates (1)" }).waitFor();
  assert.equal(a.url(), root + "/catalogue/parts/3001");
  await a.reload();
  await a.setViewportSize({ width: 375, height: 812 });
  await a.waitForFunction(
    () => document.body.scrollWidth <= document.body.clientWidth,
  );
  await a
    .getByRole("heading", { name: "Sets containing this part (2)" })
    .waitFor();
  await checkHeader("Brick, 2 x 4", /alternate/);
  await click(a, "Spare only (1)");
  await a
    .locator('a[href="/catalogue/sets/10295-1"]')
    .getByText("× 7")
    .waitFor();
  await click(a, "Used in build (1)");
  await a.getByLabel("Search catalogue").fill("21338");
  await a.locator('a[href="/catalogue/sets/21338-1"]').getByText("× 2").click();
  await a.getByText("Parts (1)").waitFor();
  await a.goBack();
  await a.locator('a[href="/catalogue/parts/3010"]').click();
  await a
    .locator(".itemHero")
    .getByText("3010", { exact: true })
    .first()
    .waitFor();
  await a
    .getByText("No alternative colours are listed for this part.")
    .waitFor();
  await a.getByText("No variations are listed for this part.").waitFor();
  await a.goBack();
  const variations = a.locator("details").filter({ hasText: "Variations (3)" });
  await variations.locator("summary").click();
  await variations.locator('a[href="/catalogue/parts/3001b"]').click();
  await a.waitForURL(root + "/catalogue/parts/3001b");
  await a.goBack();
  await a.getByText(/Available colours/).click();
  await a.locator(".catalogueCard").filter({ hasText: "Crimson" }).click();
  await a.locator(".catalogueHeading").getByText("Crimson").waitFor();
  await a.goto(root + "/catalogue/parts/9001");
  await a.getByText("No colours are listed for this part.").waitFor();
  await a.getByText("No variations are listed for this part.").waitFor();
  await a.goto(root + "/catalogue/parts/3001");
  await click(a, "Back to Parts");
  await a.getByLabel("Search catalogue").fill("3001");
  await part.click();
  await a.goBack();
  await a.waitForFunction(
    () =>
      document.querySelector('[aria-label="Search catalogue"]')?.value ===
      "3001",
  );
  await a.setViewportSize({ width: 1280, height: 720 });
  await click(a, "Account");
  await click(a, "User Management");
  assert.equal(await refresh.count(), 0);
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
  assert.equal(await b.getByText("Catalogue").count(), 0);
  assert.equal(await b.getByText("Database status").count(), 0);
  await b.goto(root + "/database");
  await b.getByText("Administrator access required.").waitFor();
  const denied = await b.request.post(root + "/api", {
    headers: { "x-brick": "1" },
    data: { action: "databaseStatus" },
  });
  assert.deepEqual(await denied.json(), { error: "Action unavailable" });
  const metrics = await b.request.post(root + "/api", {
    headers: { "x-brick": "1" },
    data: { action: "databasePerformance", range: 15 },
  });
  assert.deepEqual(await metrics.json(), { error: "Action unavailable" });
  await b.goto(root + "/inventory-refresh");
  await b.getByText("Administrator access required.").waitFor();
  await click(b, "Account");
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
