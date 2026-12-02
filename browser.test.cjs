const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const { createServer } = require("node:http");
const { readFile } = require("node:fs/promises");
const { chromium } = require("playwright");

const proofDir = path.join(__dirname, "evidence");
const url = pathToFileURL(path.join(__dirname, "Skyline Switch.html")).href;
let browser;
let engine;
before(async () => {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  });
  engine = await import("./engine.mjs");
});
after(async () => browser?.close());

async function open(t, viewport, mobile = false) {
  const context = await browser.newContext({ viewport, offline: true, hasTouch: mobile, reducedMotion: "reduce" });
  const page = await context.newPage();
  const errors = [];
  const network = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", req => { if (!req.url().startsWith("file:")) network.push(req.url()); });
  await page.clock.install({ time: new Date("2026-12-01T17:00:00Z") });
  await page.clock.pauseAt(new Date("2026-12-01T17:00:01Z"));
  await page.goto(url);
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
  });
  return page;
}

async function content(page, id) {
  return (await page.locator("#" + id).textContent()).trim();
}

function optimalInputs(packets) {
  let switches = [0, 0];
  let changes = [];
  for (const packet of packets) {
    const target = [Math.floor(packet.target / 2), packet.target % 2];
    for (const i of [0, 1]) {
      if (switches[i] === target[i]) continue;
      changes.push({ at: (i === 0 ? packet.first : packet.second) - 180, key: i === 0 ? "a" : "l" });
      switches[i] = target[i];
    }
  }
  return changes.sort((a, b) => a.at - b.at);
}

test("offline desktop game works through completion and remembers the score on reload", async t => {
  const page = await open(t, { width: 1440, height: 900 });
  assert.equal(await content(page, "station"), "Yard ready");
  assert.equal(await content(page, "destination"), "B · North · Lower");
  assert.equal(await content(page, "level-action"), "Switch to Lower");
  await page.screenshot({ path: path.join(proofDir, "Desktop.png"), fullPage: true });
  await page.locator("#primary").click();
  const run = engine.createRun();
  let elapsed = 0;
  for (const { at, key } of optimalInputs(run.packets)) {
    await page.clock.fastForward(at - elapsed);
    await page.keyboard.press(key);
    elapsed = at;
    if (elapsed === run.packets[0].second - 180) {
      await page.screenshot({ path: path.join(proofDir, "First-delivery.png"), fullPage: true });
    }
  }
  await page.clock.fastForward(engine.DURATION - elapsed + 25);
  assert.equal(await content(page, "station"), "Run complete");
  assert.equal(await content(page, "time"), "0.0");
  assert.equal(await content(page, "score"), "4750");
  assert.equal(await content(page, "streak"), "25");
  assert.equal(await content(page, "direction"), "25 delivered · 0 missed");
  await page.screenshot({ path: path.join(proofDir, "Completed-run.png"), fullPage: true });
  await page.reload();
  assert.equal(await content(page, "best"), "4750");
  assert.equal(await content(page, "score"), "0");
});

test("phone touch controls, resizing, pause and manual reset work", async t => {
  const page = await open(t, { width: 390, height: 844 }, true);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(overflow, false);
  const controls = await page.locator(".switch").evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
  assert.ok(controls.every(height => height >= 44));
  await page.screenshot({ path: path.join(proofDir, "Phone.png"), fullPage: true });
  await page.locator("#primary").tap();
  await page.clock.fastForward(1200);
  await page.locator("#switch-two").tap();
  assert.equal(await content(page, "level"), "Lower");
  await page.locator("#primary").tap();
  const pausedTime = await content(page, "time");
  await page.clock.fastForward(2500);
  assert.equal(await content(page, "time"), pausedTime);
  assert.equal(await content(page, "station"), "Paused");
  await page.locator("#primary").tap();
  await page.clock.fastForward(2300);
  assert.equal(await content(page, "score"), "100");
  await page.locator("#primary").tap();
  await page.locator("#restart").tap();
  assert.equal(await content(page, "score"), "0");
  assert.equal(await content(page, "time"), "45.0");
  assert.equal(await content(page, "level"), "Upper");
  assert.equal(await page.locator("#primary").evaluate(node => node === document.activeElement), true);
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
});

test("ten consecutive runs return to start with clean state and distinct course records", async t => {
  const page = await open(t, { width: 1024, height: 768 });
  for (let i = 0; i < 10; i++) {
    const stage = engine.STAGES[i % engine.STAGES.length];
    await page.locator("#course").selectOption(stage.id);
    await page.locator("#primary").click();
    assert.equal(await content(page, "score"), "0");
    assert.equal(await content(page, "station"), "Yard live");
    await page.clock.fastForward(engine.DURATION + 25);
    assert.equal(await content(page, "station"), "Run complete");
    assert.equal(await page.locator("#primary").isEnabled(), true);
    assert.equal(await page.locator("#course").isEnabled(), true);
  }
  assert.equal(await page.locator("#course option").count(), 3);
  await page.locator("#primary").click();
  await page.keyboard.press("Escape");
  assert.equal(await content(page, "station"), "Paused");
});

test("players can preset a route and keep their shortcuts after clicking the board", async t => {
  const page = await open(t, { width: 1100, height: 780 });
  await page.locator("#switch-two").click();
  assert.equal(await content(page, "level"), "Lower");
  await page.locator("#primary").click();
  assert.equal(await content(page, "level"), "Lower");
  await page.locator("#map").click();
  await page.keyboard.press("a");
  assert.equal(await content(page, "group"), "South");
  await page.getByRole("heading", { name: "Skyline Switch" }).click();
  await page.keyboard.press("a");
  assert.equal(await content(page, "group"), "North");
  await page.clock.fastForward(3500);
  assert.equal(await content(page, "score"), "100");
  await page.keyboard.press("Escape");
  assert.equal(await content(page, "station"), "Paused");
});

test("the source modules boot and play from a standard static web server", async t => {
  const contentTypes = { "/index.html": "text/html", "/style.css": "text/css",
    "/engine.mjs": "text/javascript", "/ui.mjs": "text/javascript", "/map.mjs": "text/javascript" };
  const server = createServer(async (req, res) => {
    if (!Object.hasOwn(contentTypes, req.url)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": contentTypes[req.url] });
    res.end(await readFile(path.join(__dirname, req.url.slice(1))));
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject).listen(0, "127.0.0.1", resolve);
  });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  const faults = [];
  page.on("pageerror", error => faults.push(error.message));
  const origin = `http://127.0.0.1:${server.address().port}`;
  await page.route("**/*", route => route.request().url().startsWith(origin + "/") ? route.continue() : route.abort());
  await page.goto(origin + "/index.html");
  assert.equal(await content(page, "destination"), "B · North · Lower");
  await page.locator("#primary").click();
  assert.equal(await content(page, "station"), "Yard live");
  assert.deepEqual(faults, []);
});
