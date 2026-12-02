const assert = require("node:assert/strict");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");

async function main() {
  const environment = await mkdtemp(join(tmpdir(), "skyline-video-"));
  const browser = await chromium.launch({ headless: true,
    executablePath: process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
  try {
    const { createRun } = await import("./engine.mjs");
    const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, offline: true });
    const url = pathToFileURL(join(__dirname, "Skyline Switch.html")).href;
    await page.clock.install({ time: new Date("2026-12-01T17:00:00Z") });
    await page.clock.pauseAt(new Date("2026-12-01T17:00:01Z"));
    await page.goto(url);
    await page.evaluate(() => {
      const caption = document.createElement("div");
      caption.id = "demo-caption";
      Object.assign(caption.style, { position: "fixed", bottom: "18px", left: "50%", transform: "translateX(-50%)",
        background: "#152a33", border: "1px solid #50717b", borderRadius: "9px",
        color: "#fff1dd", padding: "12px 22px", font: "700 19px system-ui", whiteSpace: "nowrap" });
      document.body.append(caption);
    });

    const fps = 18;
    let index = 0;
    const changes = [];
    const switches = [0, 0];
    for (const p of createRun().packets) {
      const expected = [Math.floor(p.target / 2), p.target % 2];
      for (const slot of [0, 1]) {
        if (switches[slot] === expected[slot]) continue;
        switches[slot] = expected[slot];
        changes.push({ at: (slot ? p.second : p.first) - 330, key: slot ? "l" : "a" });
      }
    }
    changes.sort((a, b) => a.at - b.at);
    let elapsed = 0;
    let input = 0;

    async function to(target) {
      while (input < changes.length && changes[input].at <= target) {
        const change = changes[input++];
        if (change.at > elapsed) await page.clock.fastForward(change.at - elapsed);
        await page.keyboard.press(change.key);
        elapsed = change.at;
      }
      if (target > elapsed) {
        await page.clock.fastForward(target - elapsed);
        elapsed = target;
      }
    }

    async function caption(text) {
      await page.locator("#demo-caption").evaluate((node, value) => { node.textContent = value; }, text);
    }

    async function frame() {
      await page.screenshot({ path: join(environment, `f-${String(index++).padStart(5, "0")}.jpg`), type: "jpeg", quality: 87 });
    }

    async function hold(seconds) {
      const last = join(environment, `f-${String(index).padStart(5, "0")}.jpg`);
      await frame();
      const { link } = require("node:fs/promises");
      for (let i = 1; i < seconds * fps; i++) {
        await link(last, join(environment, `f-${String(index++).padStart(5, "0")}.jpg`));
      }
    }

    await caption("Two players. Two switches. 45 seconds at the switchyard.");
    await hold(2);
    await page.locator("#primary").click();
    await caption("Player 1 chooses North or South with A. Player 2 chooses Upper or Lower with L.");
    for (let i = 0; i < 7 * fps; i++) await to(Math.round(i * 1000 / fps)), await frame();
    await caption("The switch locks as each packet passes. Keep deliveries clean to build a streak.");
    for (let i = 7 * fps; i < 13 * fps; i++) await to(Math.round(i * 1000 / fps)), await frame();
    await caption("Later in the same run · shown at 4× speed");
    for (let i = 0; i < 8 * fps; i++) await to(13000 + Math.round(i * 4000 / fps)), await frame();
    await to(45050);
    assert.equal((await page.locator("#score").textContent()).trim(), "4750");
    await caption("25 delivered · 0 missed in this scripted demonstration. Replay with one press.");
    await hold(3);
    execFileSync(process.env.FFMPEG || "ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y", "-framerate", String(fps), "-i", join(environment, "f-%05d.jpg"),
      "-c:v", "libx264", "-preset", "fast", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
      join(__dirname, "Skyline Switch - Demo.mp4"),
    ]);
    console.log(`Captured ${index} frames of actual gameplay with synthetic inputs at ${fps} fps.`);
  } finally {
    await browser.close();
    await rm(environment, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
