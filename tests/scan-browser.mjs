// UPCitemdb integration test with the same EAN-13 rendered as a photo and webcam stream.
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import sharp from "sharp";
import assert from "node:assert/strict";
mkdirSync("work", { recursive: true });
const ean = "4005556125548";
const L =
  "0001101 0011001 0010011 0111101 0100011 0110001 0101111 0111011 0110111 0001011".split(
    " ",
  );
const R = L.map((s) => [...s].map((x) => (x === "1" ? "0" : "1")).join(""));
const G = R.map((s) => [...s].reverse().join(""));
const bars =
  "101" +
  [L, G, L, L, G, G].map((t, i) => t[ean[i + 1]]).join("") +
  "01010" +
  [...ean.slice(7)].map((n) => R[n]).join("") +
  "101";
const w = 640,
  h = 480,
  Y = Buffer.alloc(w * h, 235);
for (let y = 140; y < 340; y++)
  for (let x = 0; x < 95; x++)
    if (bars[x] === "1") Y.fill(16, w * y + 82 + 5 * x, w * y + 87 + 5 * x);
await sharp(Y, { raw: { width: w, height: h, channels: 1 } })
  .png()
  .toFile("work/ean.png");
const frame = Buffer.concat([
  Buffer.from("FRAME\n"),
  Y,
  Buffer.alloc((w * h) / 2, 128),
]);
writeFileSync(
  "work/ean.y4m",
  Buffer.concat([
    Buffer.from("YUV4MPEG2 W640 H480 F15:1 Ip A1:1 C420jpeg\n"),
    ...Array(15).fill(frame),
  ]),
);
const server = spawn(
  process.execPath,
  [
    ...(process.env.LIVE_UPC ? [] : ["--import", "./tests/upc-fixture.mjs"]),
    "node_modules/next/dist/bin/next",
    "start",
    "-p",
    "3148",
    "-H",
    "127.0.0.1",
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_USE_ENV_PROXY: "1",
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
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--use-file-for-fake-video-capture=" + resolve("work/ean.y4m"),
    ],
  });
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p.on("pageerror", console.error);
  if (!process.env.LIVE_UPC)
    await p.route("https://example.org/puzzle.jpg", (route) =>
      route.fulfill({
        path: "public/puzzle.svg",
        contentType: "image/svg+xml",
      }),
    );
  p.setDefaultTimeout(18000);
  const root = "http://127.0.0.1:3148";
  for (let i = 0; i < 50; i++) {
    if (await fetch(root).catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  await p.goto(root);
  await p.getByLabel("Name", { exact: true }).fill("Tester");
  await p.getByLabel("Email").fill("scanner@example.org");
  await p.getByLabel("Password").fill("example-test-pass");
  await click("Create account");
  for (const mode of ["camera", "photo", "manual"]) {
    await click("Add set");
    await click("Scan barcode");
    if (mode === "camera") await click("Start camera");
    if (mode === "photo")
      await p.locator("input[type=file]").setInputFiles("work/ean.png");
    if (mode === "manual") {
      await p.getByLabel("Barcode number").fill("4005556125540");
      await click("Find product");
      await p.getByText(/Check all digits/).waitFor();
      await p.getByLabel("Barcode number").fill(ean);
      await click("Find product");
    }
    try {
      await p
        .getByText(mode === "camera" ? "UPCitemdb" : "Group catalogue", {
          exact: true,
        })
        .waitFor();
    } catch (e) {
      console.log(await p.locator("body").innerText());
      throw e;
    }
    assert.equal(await p.locator("[name=barcode]").inputValue(), ean);
    assert.equal(await p.locator("[name=pieces]").inputValue(), "216");
    assert.equal(await p.locator("[name=type]").inputValue(), "Puzzle");
    assert.equal(await p.locator("[name=brand]").inputValue(), "Ravensburger");
    console.log(mode, "passed");
    if (mode === "camera") {
      await p.waitForTimeout(1500);
      await p.screenshot({ path: "work/barcode-review.png" });
      await click("Add to collection");
      await p.locator("article").waitFor();
    } else await click("Close");
  }
  assert.equal(await p.locator("article").count(), 1);
  if (!process.env.LIVE_UPC) {
    await click("Add set");
    await click("Add puzzle");
    await p.getByLabel("Find a cover").fill("Big Ben");
    await click("Search group");
    await p.locator(".matches button").first().click();
    assert.equal(await p.locator("[name=pieces]").inputValue(), "216");
    await p
      .locator(".discovery input[type=file]")
      .setInputFiles("work/ean.png");
    await p.locator("canvas").waitFor();
    await p.getByText("Crop photo", { exact: true }).click();
    await p.locator("input[type=range]").first().fill("10");
    await p.locator("canvas[width='576']").waitFor();
    await click("Add to collection");
    await p.locator('article img[src^="/api?photo="]').first().waitFor();
    console.log("group cover, crop and save passed");
  }
} finally {
  await browser?.close();
  server.kill();
}
