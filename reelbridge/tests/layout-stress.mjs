// Observe real layout, including the widths on either side of navigation/grid breakpoints.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
const base = process.env.REEL_BASE_URL;
assert.ok(
  base &&
    /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base) &&
    !base.endsWith(":8716"),
  "Use a disposable local service.",
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/layout-stress");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: [
    process.env.REEL_BROWSER,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].find((v) => v && existsSync(v)),
});
const page = await browser.newPage({ reducedMotion: "reduce" });
const errors = [],
  views = [],
  issues = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(15000);
const widths = [
  320, 360, 375, 390, 430, 600, 660, 685, 720, 768, 820, 900, 939, 940, 941,
  960, 1024, 1100, 1140, 1152, 1180, 1280, 1366, 1440, 1680, 1920,
];
const variants = widths
  .map((width) => ({
    width,
    height: width < 600 ? 812 : width < 1200 ? 720 : width < 1450 ? 768 : 980,
    zoom: 1,
  }))
  .concat([
    { width: 1280, height: 720, zoom: 1.5 },
    { width: 1440, height: 900, zoom: 2 },
    { width: 1024, height: 640, zoom: 2 },
    { width: 667, height: 375, zoom: 1 },
  ]);
const button = (name) => page.getByRole("button", { name, exact: true });
const get = async (path) =>
  (await page.request.get(base + "/api/v1" + path)).json();
async function measure(mode, dims, modal = false) {
  const result = await page.evaluate(async (modal) => {
    const root = document.querySelector(modal ? "dialog[open]" : ".rb-studio");
    const notes = new Set();
    const name = (el) =>
      el.className ||
      el.getAttribute("aria-label") ||
      el.tagName + ":" + el.innerText?.slice(0, 10);
    const valid = (el) =>
      el.offsetWidth > 1 &&
      el.offsetHeight > 1 &&
      !el.matches(".sr-only,.rb-playhead") &&
      el.checkVisibility({
        contentVisibilityAuto: true,
        visibilityProperty: true,
      });
    const groups =
      ".rb-context,.rb-choices,.rb-title,.rb-phase,.rb-phase-next,.rb-recover,.rb-transport,.rb-transport>div,.rb-action-row,.tabs,.rb-convert,.rb-convert-main,.versionbar,.rb-scope,.editor-grid,.rb-tools,.edit-panel,.actions,.rb-translation-form,.rb-cue-state,.rb-jump,.form-pair,.rb-monitor,.rb-sourcebar,.rb-segments,.rb-monitor-meta,.rb-screens,.rb-timeboard,.rb-ruler,.rb-track,.manifest-row,.toolstrip,.production,.panel-title,.form,.rb-cue-settings[open],.take,.rb-cue-filter,.cue-panel,.rb-rail";
    const panels = [root, ...root.querySelectorAll(groups)].filter(valid);
    if (document.documentElement.scrollWidth > innerWidth + 1) {
      const offenders = [...document.querySelectorAll(".shell *")]
        .filter(
          (el) =>
            valid(el) && el.getBoundingClientRect().right > innerWidth + 1,
        )
        .map((el) => [
          name(el),
          Math.round(el.getBoundingClientRect().right - innerWidth),
        ]);
      notes.add(
        "page x-overflow " +
          (document.documentElement.scrollWidth - innerWidth) +
          " " +
          JSON.stringify(offenders.slice(0, 15)),
      );
    }
    let pairs = 0,
      hits = 0;
    for (const el of panels) {
      if (el.scrollWidth > el.clientWidth + 3)
        notes.add(name(el) + " overflow " + (el.scrollWidth - el.clientWidth));
      const nodes = [...el.children].filter(
        (c) =>
          !c.matches("dialog") &&
          valid(c) &&
          !["fixed", "absolute"].includes(getComputedStyle(c).position),
      );
      const rects = nodes.map((c) => c.getBoundingClientRect());
      for (let i = 0; i < nodes.length; i++)
        for (let j = 0; j < i; j++) {
          const a = rects[i],
            b = rects[j];
          pairs++;
          const dx = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const dy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (dx > 1.25 && dy > 1.25)
            notes.add(
              name(el) +
                " collision " +
                name(nodes[i]) +
                " / " +
                name(nodes[j]) +
                " (" +
                Math.round(dx) +
                "×" +
                Math.round(dy) +
                ")",
            );
        }
    }
    for (const ratio of [0, 0.5, 1]) {
      const scroller = modal ? root : document.scrollingElement;
      scroller.scrollTo({
        left: 0,
        top: (scroller.scrollHeight - scroller.clientHeight) * ratio,
        behavior: "instant",
      });
      await new Promise((r) => requestAnimationFrame(r));
      for (const el of root.querySelectorAll(
        "button,select,textarea,input,summary",
      )) {
        if (
          !valid(el) ||
          el.closest(".cue-list,.rb-track-lane") ||
          (el.closest("dialog") && !modal)
        )
          continue;
        const a = el.getBoundingClientRect(),
          x = a.left + a.width / 2,
          y = a.top + a.height / 2;
        if (y < 0 || y >= innerHeight || x < 0 || x >= innerWidth) continue;
        const rect = root.getBoundingClientRect();
        if (modal && (y < rect.top + 6 || y > rect.bottom - 6)) continue;
        if (el.tagName === "BUTTON" && el.scrollWidth > el.clientWidth + 4)
          notes.add(name(el) + " button clipped");
        const top = document.elementFromPoint(x, y);
        hits++;
        if (
          top &&
          !el.contains(top) &&
          !top.contains(el) &&
          !el.matches(":disabled")
        )
          notes.add(name(el) + " covered by " + name(top));
      }
    }
    return { panels: panels.length, pairs, hits, notes: [...notes] };
  }, modal);
  const item = { mode, ...dims, ...result };
  views.push(item);
  if (item.notes.length) {
    if (issues.length < 4)
      await page.screenshot({
        path: resolve(out, mode + "-" + dims.width + "-" + dims.zoom + ".jpg"),
        quality: 90,
        fullPage: true,
      });
    issues.push(item);
  }
}
try {
  const session = await page.request.post(base + "/api/v1/session/start", {
    headers: { "X-Reel-Request": "studio" },
  });
  assert.ok(session.ok());
  const w = await get("/workspace");
  const loc = w.localizations.find(
    (l) => l.episode === w.episodes[0].id && l.locale === "es-MX",
  );
  for (const mode of ["text", "voice", "make", "extended"]) {
    const tab = mode === "extended" ? "text" : mode;
    await page.goto(base + "/app/#/studio/" + loc.id + "/" + tab);
    await page.locator(".rb-studio[data-tab=" + tab + "]").waitFor();
    await page
      .locator(tab === "make" ? ".production" : ".editor-grid")
      .waitFor();
    await page.evaluate(() => document.fonts.ready);
    if (mode === "extended") {
      await page.locator(".rb-cue-settings summary").click();
      await page
        .getByLabel(/^译文/)
        .fill(
          "Una estación sin nombre, se guarda la última palabra. ".repeat(10) +
            "ABCDEFGHIJKLMN".repeat(28),
        );
      await button("对照").click();
      await page.locator(".rb-two").waitFor();
    }
    for (const dims of variants) {
      const { width, height, zoom } = dims;
      await page.setViewportSize({ width, height });
      await page.evaluate((z) => {
        document.documentElement.style.zoom = String(z);
        window.scrollTo(0, 0);
      }, zoom);
      await measure(mode, dims);
      if (
        mode === "text" &&
        [320, 390, 768, 1024].includes(width) &&
        zoom === 1 &&
        (await page.locator(".rb-compact-nav").isVisible())
      ) {
        await page.locator(".rb-compact-nav").click();
        await page.locator("dialog[open] .cue-list").waitFor();
        await measure("drawer", dims, true);
        await page.keyboard.press("Escape");
        await page.locator("dialog[open]").waitFor({ state: "detached" });
      }
    }
    console.log(mode, "verified", views.length, "issues", issues.length);
  }
  const results = {
    browser: browser.version(),
    views: views.length,
    pairs: views.reduce((n, v) => n + v.pairs, 0),
    hits: views.reduce((n, v) => n + v.hits, 0),
    errors,
    issues,
    details: views,
  };
  writeFileSync(resolve(out, "layout.json"), JSON.stringify(results, null, 2));
  console.log(
    JSON.stringify({
      ...results,
      details: undefined,
      issues: issues.slice(0, 3),
    }),
  );
  assert.deepEqual(errors, []);
  assert.equal(issues.length, 0);
} finally {
  await browser.close();
}
