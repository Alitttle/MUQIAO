// Capture real interactions in an isolated sample organization. No platform calls.
import assert from "node:assert/strict";
import { mkdirSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
const base = process.env.REEL_BASE_URL;
assert.ok(
  base && /^http:\/\/127\.0\.0\.1:\d+$/.test(base) && !base.endsWith(":8716"),
  "Use the local QA server",
);
const out = resolve(".qa/workspace-captures");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: [
    process.env.REEL_BROWSER,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
  ].find((p) => p && existsSync(p)),
});
const page = await browser.newPage({
  viewport: { width: 1376, height: 1160 },
  deviceScaleFactor: 1,
});
page.setDefaultTimeout(15000);
const cdp = await page.context().newCDPSession(page);
const api = async (path, data) => {
  const res = await page.request.fetch(base + "/api/v1" + path, {
    method: data ? "POST" : "GET",
    headers: { "X-Reel-Request": "studio" },
    data,
  });
  if (!res.ok()) throw Error(await res.text());
  return res.json();
};
const button = (name) => page.getByRole("button", { name, exact: true });
async function view(route, wait) {
  await page.goto(base + "/app/#/" + route);
  await page.locator(wait).first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(320);
}
async function shoot(name, selector, maxHeight = 840, pad = 12) {
  const bounds = await page.evaluate((selector) => {
    const list = Array.from(document.querySelectorAll(selector), (el) =>
      el.getBoundingClientRect(),
    ).filter((r) => r.width > 0 && r.height > 0);
    if (!list.length) throw Error("Missing " + selector);
    return {
      x: Math.min(...list.map((r) => r.left)) + scrollX,
      y: Math.min(...list.map((r) => r.top)) + scrollY,
      b: Math.max(...list.map((r) => r.bottom)) + scrollY,
      r: Math.max(...list.map((r) => r.right)) + scrollX,
    };
  }, selector);
  const clip = {
    x: Math.max(0, Math.floor(bounds.x) - pad),
    y: Math.max(0, Math.floor(bounds.y) - pad),
    width: Math.ceil(bounds.r - bounds.x) + pad * 2,
    height: Math.min(maxHeight, Math.ceil(bounds.b - bounds.y) + pad * 2),
    scale: 1,
  };
  const screen = await cdp.send("Page.captureScreenshot", {
    format: "webp",
    quality: 96,
    clip,
    captureBeyondViewport: true,
  });
  writeFileSync(
    resolve(out, name + ".webp"),
    Buffer.from(screen.data, "base64"),
  );
  console.log(name, clip.width, clip.height);
}
async function settleVideo(sec = 3) {
  await page.waitForFunction(
    () => document.querySelector("video")?.readyState >= 1,
  );
  await page
    .locator("video")
    .first()
    .evaluate((v, s) => {
      v.pause();
      v.currentTime = s;
    }, sec);
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return v && !v.seeking && v.readyState >= 2;
  });
  // Let the browser finish the native buffering indicator before taking a still.
  await page.waitForTimeout(650);
}
try {
  await api("/session/start", {});
  let w = await api("/workspace");
  const ep = w.episodes.find((e) => e.number === 1);
  const es = w.localizations.find(
    (l) => l.locale === "es-MX" && l.episode === ep.id,
  );
  const ja = w.localizations.find(
    (l) => l.locale === "ja-JP" && l.episode === ep.id,
  );
  async function submit(loc, kind, extra = {}) {
    const j = await api("/localizations/" + loc.id + "/jobs", {
      kind,
      base: loc.latest,
      key: crypto.randomUUID(),
      ...extra,
    });
    for (let n = 0; n < 100; n++) {
      const state = (await api("/workspace")).jobs.find((x) => x.id === j.id);
      if (state.state === "succeeded") return state.result;
      if (state.state === "failed") throw Error(state.error);
      await page.waitForTimeout(500);
    }
    throw Error(kind + " timeout");
  }
  await view("projects", ".market-cell");
  await button("上传剧集").click();
  await page
    .getByLabel("选择剧集文件")
    .setInputFiles(resolve("samples/ep1.mp4"));
  await page.getByRole("checkbox", { name: /我有权处理/ }).check();
  await page.waitForTimeout(270);
  await shoot("upload", "dialog", 960, 0);
  await button("关闭").click();
  await view("studio/" + es.id + "/text", ".editor-grid");
  await settleVideo();
  await shoot(
    "subtitles",
    ".editor-grid .edit-panel,.rb-rail,.rb-monitor",
    790,
  );
  await shoot(
    "localize",
    ".rb-action-row,.editor-grid .edit-panel,.rb-rail,.rb-monitor",
    792,
  );
  await submit(es, "asr");
  await view("studio/" + es.id + "/text/detection", ".inspection-body");
  await settleVideo();
  await shoot("detect", ".rb-context,.inspect,.editor-grid .edit-panel", 645);
  await api("/revisions/" + ja.latest + "/approve", {});
  await submit(ja, "tts", { voice: "project" });
  const takes = (await api("/localizations/" + ja.id)).takes;
  for (let i = 1; i < takes.length; i++)
    await api("/takes/" + takes[i].id + "/approve", {});
  await view("studio/" + ja.id + "/voice", ".take");
  await settleVideo();
  const draftIndex = (
    await api("/localizations/" + ja.id)
  ).revision.segments.findIndex((c) => c.key === takes[0].cue);
  await page.locator(".cue-list .cue").nth(draftIndex).click();
  await page.waitForTimeout(550);
  await shoot("voice", ".editor-grid .edit-panel,.rb-monitor,.rb-rail", 820);
  await api("/takes/" + takes[0].id + "/approve", {});
  await view("studio/" + ja.id + "/make", ".manifest-row");
  await shoot("produce", ".production", 800);
  const media = await submit(ja, "render", {
    takes: Object.fromEntries(takes.map((t) => [t.cue, t.id])),
  });
  await view("review/" + media.media, ".rc-view video");
  await settleVideo();
  await shoot("review", ".rc-view,.rc-comments", 795);
  await api("/media/" + media.media + "/review", { decision: "approved" });
  const accounts = [
    ["YouTube", "幕桥短剧 · 日本語"],
    ["Instagram", "幕桥劇場"],
    ["TikTok", "末班站台"],
    ["Facebook", "幕桥放映室"],
  ];
  const variants = accounts.map(([platform, account], i) => {
    const d = new Date();
    d.setDate([5, 12, 18, 24][i]);
    d.setHours([10, 15, 17, 20][i], 0, 0, 0);
    return {
      media: media.media,
      platform,
      account,
      cover: ep.poster,
      scheduled_at: Math.floor(d.getTime() / 1000),
      title: "終電のホーム · 第1話　忘れられた切符",
      tags: "#短編ドラマ #終電のホーム",
    };
  });
  await api("/publication-batches", { variants });
  await view("publish", ".dp-record");
  await shoot("distribute", ".dp-workspace", 840);
  await view("calendar", ".dp-calendar");
  await button("月").click();
  await page.waitForTimeout(380);
  await shoot("calendar", ".dp-calendar", 915);
} catch (e) {
  console.error((await page.locator("body").innerText()).slice(-360));
  throw e;
} finally {
  await browser.close();
}
