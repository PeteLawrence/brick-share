import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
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
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-p", "3137", "-H", "127.0.0.1"],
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
  await click(a, "Add set");
  await a.getByPlaceholder("Set number, name or keyword").fill("21338");
  await a.locator(".results button").first().click();
  await a
    .getByRole("combobox", { name: "Sharing" })
    .selectOption("For sharing");
  await a
    .getByRole("combobox", { name: "Condition" })
    .selectOption("Incomplete");
  await a.getByLabel("Missing pieces").fill("1 red brick");
  await click(a, "Add to collection");
  await a.locator("article").waitFor();
  await click(a, "Friends");
  await click(a, "Invite member");
  await click(a, "Generate invitation");
  const invite = await a.getByLabel("Private link").inputValue();
  await register(b, invite, "Friend");
  await click(b, "Explore");
  await b.getByText("Add friends to explore their sets").waitFor();
  await click(b, "Friends");
  const friendCode = await a.getByLabel("Your friend code").inputValue();
  await b.getByLabel("Their friend code").fill(friendCode);
  await click(b, "Send friend request");
  await b.getByText("Request sent", { exact: true }).first().waitFor();
  await a.reload();
  await click(a, "Friends");
  await click(a, "Accept");
  await a.getByText("Friend request accepted").waitFor();
  await b.reload();
  await click(b, "Explore");
  await b.locator("article .card").click();
  await b.getByText(/1 red brick/).waitFor();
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
  await a.locator("input[type=file]").setInputFiles("public/sets/21338.webp");
  await a.getByText("Photo added").waitFor();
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
  await a.getByText("No sets yet").waitFor();
  await click(a, "Requests");
  await click(a, "History");
  await a.getByText(/Ownership transfer · Completed/).waitFor();
  await click(a, "My Collection");
  await click(a, "Add set");
  await click(a, "Add puzzle");
  await a.getByLabel("Item name").fill("Alpine Lake");
  await a.getByLabel("Brand").fill("Cloud Pictures");
  await a.getByLabel("Product number").fill("P-43");
  await a.getByLabel("Pieces", { exact: true }).fill("1000");
  await a
    .getByRole("combobox", { name: "Progress" })
    .selectOption({ label: "In progress" });
  await a
    .getByRole("combobox", { name: "Sharing" })
    .selectOption("For sharing");
  await click(a, "Add to collection");
  await a.getByText("Alpine Lake").waitFor();
  await a.locator("article .card").click();
  assert.equal(
    await a.getByText("Building instructions", { exact: false }).count(),
    0,
  );
  await click(a, "Lend set");
  await a.locator("dialog select").selectOption({ label: "Friend" });
  await click(a, "Mark as lent");
  await a.getByText("Loan recorded").waitFor();
  await click(a, "Loans");
  await click(a, "Mark returned");
  await a.getByText("No loans here yet.").waitFor();
  await click(a, "My Collection");
  await a.locator("article .card").click();
  await click(a, "Transfer ownership");
  await a.locator("dialog select").selectOption({ label: "Friend" });
  await click(a, "Send transfer");
  await a.getByText("Transfer sent").waitFor();
  await b.reload();
  await b.locator("nav button").filter({ hasText: "Requests" }).click();
  await click(b, "Accept transfer");
  await b.getByText("Ownership transferred").waitFor();
  await click(b, "My Collection");
  await click(b, "Add set");
  await click(b, "Other set");
  await b.getByLabel("Custom type").fill("Train set");
  await b.getByLabel("Item name").fill("Railway");
  await b.screenshot({ path: "work/manual.png" });
  await click(b, "Add to collection");
  await b.getByText("Railway").waitFor();
  await b.screenshot({ path: "work/mixed.png" });
  await click(b, "Filters");
  await b.getByRole("combobox", { name: "Item type" }).selectOption("Puzzle");
  await click(b, "Show 1 sets");
  await b.locator("article .card").click();
  await b.getByText(/P-43/).first().waitFor();
  await click(b, "Edit set");
  await b.getByLabel("Item name").fill("Lake in the Alps");
  await click(b, "Save changes");
  await b.getByText("Lake in the Alps").waitFor();
  await click(b, "Stats");
  await b.getByText("Sets by type").waitFor();
  await a.reload();
  await click(a, "Explore");
  await a.getByText("No sets yet").waitFor();
  await click(b, "My Collection");
  await b
    .locator("article")
    .filter({ hasText: "Lake in the Alps" })
    .locator(".card")
    .click();
  await click(b, "Edit set");
  await b
    .getByRole("combobox", { name: "Sharing" })
    .selectOption("For sharing");
  await click(b, "Save changes");
  await b.getByText("Changes saved", { exact: true }).waitFor();
  await a.reload();
  await click(a, "Explore");
  await a.locator("input[type=search]").fill("puzzle cloud P-43");
  await a.getByText("Lake in the Alps").waitFor();
  assert.equal(await a.locator("article").count(), 1);
  console.log("Two-account workflow passed");
} finally {
  await browser?.close();
  server.kill();
  smtp.close();
}
