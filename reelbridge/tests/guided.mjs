import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL;
assert.ok(
  /^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(base || "") &&
    !base.endsWith(":8716"),
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/guided");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.REEL_BROWSER ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce",
});
const errors = [],
  passed = [],
  results = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(16000);
const btn = (name) => page.getByRole("button", { name, exact: true });
const link = (name) => page.getByRole("link", { name, exact: true });
const field = (name) => page.getByLabel(name, { exact: true });
const shot = (name) =>
  page.screenshot({
    path: resolve(out, name + ".jpg"),
    fullPage: true,
    quality: 93,
  });
const pass = (label) => {
  passed.push(label);
  console.log("PASS", label);
};
const workspace = async () =>
  (await page.request.get(base + "/api/v1/workspace")).json();
const get = async (path) =>
  (await page.request.get(base + "/api/v1" + path)).json();
const submit = async (name, segment) => {
  const req = page.waitForResponse(
    (r) => r.url().endsWith(segment) && r.request().method() === "POST",
  );
  await btn(name).click();
  const response = await req;
  assert.ok(response.ok(), await response.text());
  return response.json();
};
async function download(name, extension, check) {
  const done = page.waitForEvent("download");
  await link(name).click();
  const file = await done;
  assert.match(file.suggestedFilename(), extension);
  assert.equal(await file.failure(), null);
  const bytes = readFileSync(await file.path());
  check(bytes);
}
const widths = [
  [1440, 900],
  [1366, 768],
  [1024, 688],
  [820, 900],
  [768, 1024],
  [390, 844],
  [360, 740],
  [320, 640],
];
async function geometry(label) {
  const player = page.locator(".guided-watch video");
  await player.evaluate((v) => {
    v.pause();
    v.currentTime = 3.32;
  });
  await page.waitForFunction(() => {
    const v = document.querySelector(".guided-watch video");
    return (
      v &&
      !v.seeking &&
      v.readyState >= 2 &&
      Math.abs(v.currentTime - 3.32) < 0.1
    );
  });
  await page.waitForTimeout(1250);
  for (const [width, height] of widths) {
    await page.setViewportSize({ width, height });
    await page.evaluate(async () => {
      await document.fonts.ready;
      window.scrollTo(0, 0);
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
    });
    const geom = await page.evaluate(() => {
      const btn = document.querySelector(".guided-next");
      const video = document.querySelector(".guided-watch");
      const lines = document.querySelector(".guided-dialogue");
      const body = document.documentElement;
      const rect = btn?.getBoundingClientRect();
      const a = video?.getBoundingClientRect(),
        b = lines?.getBoundingClientRect();
      const hit =
        rect &&
        document.elementFromPoint(
          rect.x + rect.width / 2,
          rect.y + rect.height / 2,
        );
      return {
        width: body.scrollWidth,
        height: body.scrollHeight,
        overlap: !!(
          a &&
          b &&
          a.right > b.left + 1 &&
          a.bottom > b.top + 1 &&
          a.left < b.right - 1 &&
          a.top < b.bottom - 1
        ),
        bottom: rect ? Math.round(rect.bottom) : null,
        aboveFold: !!(hit && btn.contains(hit) && rect.bottom <= innerHeight),
      };
    });
    results.push({ label, width, height, geom });
    if ([1440, 390, 320].includes(width)) await shot(label + "-" + width);
    assert.equal(
      geom.width,
      width,
      label + " overflow " + JSON.stringify(geom),
    );
    assert.equal(geom.overlap, false, label + " video overlaps controls");
    assert.ok(geom.bottom, label + " missing next action");
    assert.ok(
      geom.aboveFold,
      label + " main action is hidden at " + width + "px",
    );
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}
try {
  await page.goto(base + "/app/?demo=1#/dashboard");
  await page.locator(".desk").waitFor();
  assert.equal(await page.locator(".sidebar").isVisible(), false);
  await btn("用样片体验").click();
  await page.waitForURL("**/#/produce/*");
  const route = page.url(),
    id = route.split("/").at(-1);
  const control = field("第 1 句日语译文");
  await control.waitFor();
  const sample = await get("/localizations/" + id);
  assert.ok(
    sample.episode.sample &&
      sample.locale === "ja-JP" &&
      sample.episode.number === 1,
  );
  assert.equal(sample.episode.filename, (await workspace()).sample_edition);
  const first = await control.inputValue();
  assert.match(first, /[ぁ-んァ-ヴ]/);
  const scrollable = page.locator(".guided-lines");
  await page.setViewportSize({ width: 390, height: 844 });
  await btn("向下翻阅台词").click();
  assert.ok(await scrollable.evaluate((el) => el.scrollTop > 0));
  await btn("向上翻阅台词").click();
  await page.waitForFunction(
    () => document.querySelector(".guided-lines")?.scrollTop === 0,
  );
  await geometry("text");
  await page.getByText("英语原声", { exact: true }).waitFor();
  await btn("播放第 1 句原声").click();
  await page.waitForFunction(
    () => document.querySelector(".guided video")?.currentTime > 2.5,
  );
  const end = sample.revision.segments[0].end / 1000;
  await page.waitForFunction((s) => {
    const player = document.querySelector(".guided video");
    return (
      player?.paused && player.currentTime >= s && player.currentTime < s + 0.2
    );
  }, end);
  await btn("播放第 1 句原声").waitFor();
  await control.fill("Where is the last train now?");
  assert.ok(await btn("确认字幕并生成配音").isDisabled());
  await page.getByText(/没有检测到日文/).click();
  assert.ok(await control.evaluate((el) => el === document.activeElement));
  await btn("撤销修改").click();
  assert.equal(await control.inputValue(), first);
  await control.fill(first + "…");
  await page.waitForFunction(() =>
    Object.keys(sessionStorage).some(
      (k) => k.startsWith("mq-studio:") && k.includes("guided-"),
    ),
  );
  page.once("dialog", (d) => d.accept());
  await page.reload();
  await btn("恢复修改").click();
  assert.equal(await control.inputValue(), first + "…");
  // Hold the real follow-up GET while the editor still displays the saved draft.
  // In that interval the download must not target the previous revision.
  const detailURL = base + "/api/v1/localizations/" + id;
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const gate = async (route) => {
    await held;
    await route.continue();
  };
  await page.route(detailURL, gate);
  const reading = page.waitForRequest(
    (req) => req.url() === detailURL && req.method() === "GET",
  );
  const updated = await submit("保存修改", "/revisions");
  try {
    await reading;
    await btn("保存修改").waitFor({ state: "hidden" });
    assert.equal(await link("下载字幕").count(), 0, "不能下载旧稿");
  } finally {
    release();
  }
  await link("下载字幕").waitFor();
  await page.unroute(detailURL, gate);
  assert(
    (await link("下载字幕").getAttribute("href")).endsWith(
      "/" + updated.id + "/export",
    ),
  );
  await download("下载字幕", /\.srt$/, (b) =>
    assert.ok(b.toString("utf8").includes(first + "…")),
  );
  pass(
    "从首页打开日语样片，核对原声，拦截非日文，刷新恢复草稿，保存并下载字幕",
  );
  await btn("精细编辑").click();
  await page.waitForURL("**/#/studio/" + id + "/text");
  await btn("返回简易制作").click();
  await page.waitForURL(route);
  await control.waitFor();
  await control.fill(first);
  const accepted = await submit("确认字幕并生成配音", "/confirm");
  assert.ok(accepted.job);
  await btn("确认配音并合成").waitFor({ timeout: 150000 });
  const step = await get("/localizations/" + id);
  assert.equal(step.revision.review, "approved");
  assert.equal(step.revision.segments[0].target, first);
  assert.equal(step.takes.length, step.revision.segments.length);
  assert.ok(step.takes.every((t) => !t.approved));
  const bed = page.getByRole("checkbox", { name: "合成时保留站台雨声" });
  assert.equal(await bed.isChecked(), true);
  await bed.uncheck();
  assert.equal(await bed.isChecked(), false);
  await bed.check();
  await geometry("voice");
  await btn("连续试听日语配音").click();
  await page.locator(".guided-track").filter({ hasText: "日语配音" }).waitFor();
  await page.waitForFunction(
    () => document.querySelector(".guided audio")?.currentTime > 0.1,
  );
  await page.waitForFunction(
    () =>
      document.querySelector(".guided-lines .current")?.querySelector("p")
        ?.textContent ===
      document.querySelectorAll(".guided-line")[1]?.querySelector("p")
        ?.textContent,
  );
  await btn("停止连播").click();
  assert.ok(await page.locator(".guided audio").evaluate((a) => a.paused));
  assert.ok(
    await page.locator(".guided video").evaluate((v) => !v.muted && v.paused),
  );
  await btn("试听第 1 句配音").click();
  await page.waitForFunction(
    () => document.querySelector(".guided audio")?.currentTime > 0.1,
  );
  await btn("停止试听第 1 句配音").click();
  await btn("返回字幕").click();
  await btn("返回配音").click();
  await btn("确认配音并合成").waitFor();
  assert.equal(
    (await get("/localizations/" + id)).takes.filter((t) => t.approved).length,
    0,
  );
  pass(
    "精细编辑往返，按修改稿生成日语配音，连续和单句试听，必须明确确认后通过录音",
  );
  const task = await submit("确认配音并合成", "/confirm");
  assert.ok(task.job);
  await btn("审核通过").waitFor({ timeout: 240000 });
  const state = await workspace();
  const media = state.media.find((m) => m.loc === id);
  assert.ok(
    media && media.review === "pending" && media.revision === step.revision.id,
  );
  const ambience = state.backgrounds.find(
    (a) => a.sample && a.project === sample.episode.project,
  );
  assert.ok(ambience?.id);
  assert.equal(media.manifest.background, ambience.id);
  assert.equal(media.manifest.qc.duration, 36_000);
  assert.equal(await link("下载成片").count(), 0);
  await page.locator(".guided-track").filter({ hasText: "日语成片" }).waitFor();
  const video = field("成片预览");
  await video.evaluate((v) => v.play());
  await page.waitForFunction(
    () => document.querySelector(".guided video")?.currentTime > 0.2,
  );
  await video.evaluate((v) => v.pause());
  await geometry("preview");
  await submit("审核通过", "/review");
  await link("下载成片").waitFor();
  await geometry("download");
  await download("下载成片", /\.mp4$/i, (b) =>
    assert.equal(b.subarray(4, 8).toString(), "ftyp"),
  );
  await download("下载交付包", /\.zip$/i, (b) =>
    assert.equal(b.subarray(0, 2).toString(), "PK"),
  );
  await page
    .locator(".guided-top")
    .getByRole("button", { name: "我的项目" })
    .click();
  await field("筛选目标语言").selectOption("ja-JP");
  await field("搜索项目或剧集").fill("第1集");
  await page.locator(".desk-resume").filter({ hasText: "下载成片" }).click();
  await link("下载成片").waitFor();
  assert.equal(page.url(), route);
  pass(
    "真实成片预览，审核前后下载权限，MP4 与 ZIP 文件头，从项目搜索返回已完成成片",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Geometry",
    results
      .filter((r) => !r.geom.aboveFold)
      .map((r) => [r.label, r.width, r.geom.bottom]),
  );
} catch (e) {
  console.log(
    "at",
    page.url(),
    await page
      .locator("body")
      .innerText()
      .then((s) => s.slice(-590)),
  );
  await shot("failure");
  throw e;
} finally {
  writeFileSync(
    resolve(out, "guided-checks.json"),
    JSON.stringify({ passed, results, errors }, null, 2),
  );
  await browser.close();
}
