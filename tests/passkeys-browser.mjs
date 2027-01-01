import { prepareBrowserDatabase } from "./browser-db.mjs";
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = await mkdtemp(join(tmpdir(), "brick-passkeys-"));
const root = "http://localhost:3157";
await prepareBrowserDatabase(join(dir, "test.db"));
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-p", "3157", "-H", "127.0.0.1"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      APP_URL: root,
      DATABASE_PROVIDER: "sqlite",
      DATABASE_URL: join(dir, "test.db"),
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
    await new Promise((r) => setTimeout(r, 250));
  }
  const p = await browser.newPage();
  p.setDefaultTimeout(6000);
  const c = await p.context().newCDPSession(p);
  await c.send("WebAuthn.enable");
  await c.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const settings = async () => {
    await click("Account");
    await click("Settings");
  };
  const logout = async () => {
    await click("Account");
    await click("Sign out");
  };
  await p.goto(root);
  await p.getByLabel("Name", { exact: true }).fill("Owner");
  await p.getByLabel("Email").fill("owner@example.org");
  await p.getByLabel("Password").fill("test-password-123");
  await click("Create account");
  await settings();
  const password = p.getByLabel("Confirm your password");
  await password.fill("wrong-password");
  await click("Add passkey");
  await p.getByText("Incorrect password").waitFor();
  await password.fill("test-password-123");
  await click("Add passkey");
  await p.getByText("Passkey added").waitFor();
  await logout();
  await click("Sign in with a passkey");
  await settings();
  p.once("dialog", (d) => d.accept());
  await click("Remove passkey");
  await p.getByText("Passkey removed").waitFor();
  await logout();
  await click("Sign in with a passkey");
  await p.getByText(/Could not verify this passkey/).waitFor();
} finally {
  await browser?.close();
  server.kill();
  await rm(dir, { recursive: true, force: true });
}
