// Decode the real H.264 shot and poster fallbacks on an isolated server.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL;
assert.ok(
  /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(base || "") &&
    !base.endsWith(":8716"),
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/hero-motion");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.REEL_BROWSER ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const errors = [],
  checks = [];
function pass(message) {
  console.log("PASS", message);
  checks.push(message);
}
async function test(size, site) {
  const width = size[0],
    height = size[1],
    page = await browser.newPage({
      viewport: { width, height },
      reducedMotion: "no-preference",
    });
  const media = [],
    section = site ? ".prem-hero" : ".desk-stage",
    shot = section + " video",
    url = base + (site ? "/#zh" : "/app/?demo=1#/dashboard");
  const snap = (name) =>
    page.screenshot({
      path: resolve(
        out,
        (site ? "site" : "desk") + "-" + width + "-" + name + ".jpg",
      ),
      quality: 92,
    });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.endsWith(".mp4"))
      media.push(new URL(r.url()).pathname);
  });
  page.setDefaultTimeout(15000);
  try {
    await page.goto(url);
    await page.waitForFunction((s) => {
      const v = document.querySelector(s);
      return v && v.currentTime > 0.25 && v.readyState >= 2 && !v.paused;
    }, shot);
    await page.evaluate(() => document.fonts.ready);
    assert.equal(
      await page
        .locator(shot)
        .evaluate(
          (v) =>
            v.muted &&
            !v.loop &&
            v.duration < 5 &&
            v.videoWidth === 960 &&
            v.videoHeight === 416 &&
            !v.controls,
        ),
      true,
    );
    await snap("start");
    if (site) {
      await page.evaluate(() =>
        window.scrollTo({
          top: document.body.scrollHeight,
          behavior: "instant",
        }),
      );
      await page.waitForFunction(
        (s) => document.querySelector(s)?.paused,
        shot,
      );
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: "instant" }),
      );
    }
    await page.waitForFunction((s) => document.querySelector(s)?.ended, shot);
    await snap("end");
    const geometry = await page.locator(section).evaluate((s) => {
      const buttons = [...s.querySelectorAll("button,a")].filter(
        (e) => e.offsetWidth > 0,
      );
      return {
        fit: document.documentElement.scrollWidth <= innerWidth + 1,
        visible: buttons.every((b) => {
          const r = b.getBoundingClientRect();
          return (
            r.bottom > innerHeight ||
            b.contains(
              document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
            )
          );
        }),
        heading: s.querySelector("h1").textContent,
      };
    });
    assert.ok(geometry.fit && geometry.visible, JSON.stringify(geometry));
    assert.match(geometry.heading, /AI 短剧出海本地化/);
    assert.ok(
      media.length > 0 && media.every((n) => n === "/platform-motion.mp4"),
      JSON.stringify(media),
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator(shot).waitFor({ state: "detached" });
    assert.ok(
      await page
        .locator(section + " img")
        .evaluate((i) => i.naturalWidth > 0 && !!i.offsetHeight),
    );
    pass(
      (site ? "官网" : "工作台") +
        " " +
        width +
        "px 播放静音片段一次，按钮可用，切换减弱动态后保留封面",
    );
  } finally {
    await page.close();
  }
}
async function fallback(settings) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: settings === "reduce" ? "reduce" : "no-preference",
  });
  const paths = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.endsWith(".mp4")) paths.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  if (settings === "data")
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "connection", {
        value: Object.assign(new EventTarget(), { saveData: true }),
      });
    });
  if (settings === "fail")
    await page.route("**/platform-motion.mp4", (r) => r.abort());
  try {
    await page.goto(base + "/#zh");
    await page.locator(".prem-hero img").evaluate((i) => i.decode());
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    if (settings === "fail") {
      await page.waitForFunction(
        () => document.querySelector(".prem-hero video")?.error,
      );
      assert.equal(
        await page
          .locator(".prem-hero video")
          .evaluate((v) => getComputedStyle(v).opacity),
        "0",
      );
    } else {
      assert.deepEqual(paths, []);
      assert.equal(await page.locator(".prem-hero video").count(), 0);
    }
    assert.ok(await page.locator(".prem-hero img").isVisible());
    assert.equal(
      await page.locator(".prem-hero .primary").getAttribute("href"),
      "/app/?demo=1#/start",
    );
    pass("封面降级 " + settings);
  } finally {
    await page.close();
  }
}
try {
  for (const site of [true, false])
    for (const size of [
      [1440, 900],
      [390, 844],
    ])
      await test(size, site);
  for (const m of ["reduce", "data", "fail"]) await fallback(m);
  assert.deepEqual(errors, []);
} finally {
  writeFileSync(
    resolve(out, "summary.json"),
    JSON.stringify({ errors, checks }, null, 2),
  );
  await browser.close();
}
