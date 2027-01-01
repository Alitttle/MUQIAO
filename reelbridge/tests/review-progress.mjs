// Deterministic UI-only snapshots. The real render and worker are exercised by browser.mjs.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
const base = process.env.REEL_BASE_URL;
assert.ok(
  /^http:\/\/127\.0\.0\.1:\d+$/.test(base || "") && !base.endsWith(":8716"),
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/review-progress");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: [
    process.env.REEL_BROWSER,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
  ].find((p) => p && existsSync(p)),
});
const page = await browser.newPage({
  viewport: { width: 1366, height: 768 },
  reducedMotion: "reduce",
});
page.setDefaultTimeout(12000);
const errors = [],
  checks = [];
page.on("pageerror", (e) => errors.push(e.message));
const id = "test-render";
function pass(label) {
  checks.push(label);
  console.log("PASS", label);
}
try {
  const api = base + "/api/v1";
  const headers = { "X-Reel-Request": "studio" };
  assert.ok(
    (await page.request.post(api + "/session/start", { headers })).ok(),
  );
  const w = await (
    await page.request.get(api + "/workspace", { headers })
  ).json();
  const ep = w.episodes.find((e) => e.sample && e.number === 1);
  const loc = w.localizations.find(
    (l) => l.episode === ep.id && l.locale === "ja-JP",
  );
  assert.ok(loc.latest);
  const job = {
    id,
    loc: loc.id,
    base: loc.latest,
    episode: ep.id,
    kind: "render",
    lip_sync: true,
    state: "queued",
    result: {},
    created: Date.now() / 1000,
    attempts: 1,
    error: "",
  };
  w.jobs = [job];
  w.media = [];
  w.job_counts = { queued: 1 };
  await page.route("**/api/v1/workspace", (route) =>
    route.fulfill({ json: w }),
  );
  await page.route("**/api/v1/media/*/notes", (route) =>
    route.fulfill({ json: [] }),
  );
  const refresh = () =>
    page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.goto(base + "/app/#/review");
  const notice = page.locator('[data-render="' + id + '"]');
  const text = (s) => notice.getByText(s, { exact: true }).waitFor();
  await text("成片合成已排队");
  assert.ok(
    await notice.locator("progress").evaluate((p) => !p.hasAttribute("value")),
  );
  job.state = "running";
  w.job_counts = { running: 1 };
  for (const [phase, done, total, label] of [
    ["scan", 30, 60, "正在定位说话人 · 50%"],
    ["load", 0, 0, "正在加载口型模型"],
    ["sync", 47, 78, "正在同步口型 · 47 / 78 帧"],
    ["compose", 0, 0, "正在写入字幕和音轨"],
  ]) {
    job.result.progress = { phase, done, total };
    await refresh();
    await text(label);
    assert.ok(
      !(await page.getByText("还没有待审成片", { exact: true }).count()),
    );
    const progress = notice.getByRole("progressbar", { name: label });
    assert.equal(
      await progress.evaluate((n) => n.position),
      total ? done / total : -1,
    );
    if (phase === "sync") {
      for (const width of [1440, 1024, 768, 390, 320]) {
        await page.setViewportSize({
          width,
          height: width === 320 ? 568 : width < 660 ? 760 : 900,
        });
        await progress.scrollIntoViewIfNeeded();
        assert.ok(
          await notice.evaluate((el) => {
            return (
              document.documentElement.scrollWidth <= innerWidth + 1 &&
              el.scrollWidth <= el.clientWidth + 1 &&
              [...el.querySelectorAll("button,progress,h2")].every((b) => {
                const r = b.getBoundingClientRect();
                return (
                  r.width > 0 &&
                  r.left >= -1 &&
                  r.right <= innerWidth + 1 &&
                  r.top >= 0 &&
                  r.bottom <= innerHeight + 1
                );
              })
            );
          }),
          "render status fits " + width,
        );
        await page.screenshot({
          path: resolve(out, "progress-" + width + ".jpg"),
          quality: 91,
        });
      }
    }
  }
  pass("模拟合成排队、定位、加载、重绘和写入，五种宽度不遮挡任务入口");
  job.state = "failed";
  job.error = "显存不足。请先关闭其他占用显卡的程序。";
  w.job_counts = { failed: 1 };
  await refresh();
  await text(job.error);
  assert.equal(await notice.locator("progress").count(), 0);
  await notice.getByRole("button", { name: "调整合成设置" }).waitFor();
  await page.screenshot({ path: resolve(out, "blocked.jpg"), quality: 91 });
  await notice.getByRole("button", { name: "查看失败任务" }).click();
  await page.waitForURL("**/#/tasks/" + id);
  await page.locator(".record[data-current]").waitFor();
  await page.locator(".record[data-current]").getByText(job.error).waitFor();
  pass("模拟失败时展示原因，直接定位到对应任务");
  const film = (n) => ({
    id: "review" + n,
    number: n,
    loc: loc.id,
    asset: ep.original,
    revision: loc.latest,
    review: "pending",
    created: Date.now() / 1000 + n,
    manifest: {
      qc: { ...ep.meta, duration: 36000 },
      subtitle_version: 1,
      takes: {},
      background: null,
    },
  });
  job.state = "running";
  job.error = "";
  job.result.progress = { phase: "sync", done: 215, total: 439 };
  w.job_counts = { running: 1 };
  w.media = [film(1)];
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(base + "/app/#/review");
  await text("正在同步口型 · 215 / 439 帧");
  const draft = page.getByPlaceholder("填写通过或返工意见");
  await draft.fill("第三句请再看一次。");
  await page.screenshot({ path: resolve(out, "reviewing.jpg"), quality: 91 });
  job.state = "succeeded";
  job.result = { media: "review2" };
  w.job_counts = {};
  w.media.unshift(film(2));
  await refresh();
  await notice.waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => document.querySelectorAll(".rc-item").length === 2,
  );
  assert.match(await page.locator(".rc-item.selected").innerText(), /V1/);
  assert.equal(await draft.inputValue(), "第三句请再看一次。");
  pass("模拟新成片到达时，保留当前审核版本和未保存意见");
  assert.deepEqual(errors, []);
} finally {
  writeFileSync(
    resolve(out, "checks.json"),
    JSON.stringify({ fixture: true, checks, errors }, null, 2),
  );
  await browser.close();
}
