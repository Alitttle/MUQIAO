import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL || "http://127.0.0.1:18747";
const out = resolve(process.env.REEL_STUDIO_EVIDENCE || ".qa/redesign-studio");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: [
    process.env.REEL_BROWSER,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
  ].find((path) => path && existsSync(path)),
});
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const checks = [],
  errors = [],
  widths = [];
page.on("pageerror", (error) => errors.push(error.message));
page.setDefaultTimeout(12000);
const ctx = page.context();
async function request(path, method = "GET", data) {
  const r = await ctx.request.fetch(base + "/api/v1" + path, {
    method,
    data,
    headers: { "X-Reel-Request": "studio" },
  });
  assert.ok(
    r.ok(),
    path + " returned " + r.status() + " " + (await r.text()).slice(0, 180),
  );
  return r.json();
}
const btn = (name) => page.getByRole("button", { name, exact: true });
try {
  await request("/session/start", "POST");
  const workspace = await request("/workspace"),
    ep = workspace.episodes.find((e) => e.number === 1);
  const loc = workspace.localizations.find(
    (l) => l.episode === ep.id && l.locale === "es-MX",
  );
  const endpoint = "/localizations/" + loc.id,
    { revision } = await request(endpoint);
  await request("/revisions/" + revision.id + "/approve", "POST");
  const segments = revision.segments.map((c, i) => ({
    ...c,
    target: i === 0 ? "¿El último tren sigue en el andén?" : c.target,
  }));
  assert.notEqual(segments[0].target, revision.segments[0].target);
  await request(endpoint + "/revisions", "POST", {
    base: revision.id,
    segments,
  });
  await page.goto(base + "/#/studio/" + loc.id + "/text");
  await page.getByLabel(/^译文/).waitFor();
  await page.waitForFunction((start) => {
    const v = document.querySelector('video[aria-label="原片视频预览"]');
    return (
      v &&
      !v.seeking &&
      v.readyState >= 2 &&
      Math.abs(v.currentTime - start / 1000) < 0.1
    );
  }, segments[0].start);
  for (const [width, height] of [
    [1440, 960],
    [1024, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    const layout = await page.evaluate(() => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return {
          x: Math.round(r.x),
          y: Math.round(r.y),
          w: Math.round(r.width),
          h: Math.round(r.height),
        };
      };
      return {
        width: innerWidth,
        scroll: document.documentElement.scrollWidth,
        rail: box(document.querySelector(".rb-rail")),
        preview: box(document.querySelector(".rb-monitor")),
        editor: box(document.querySelector(".edit-panel")),
      };
    });
    assert.equal(layout.scroll, width);
    if (width === 1440) {
      assert.ok(
        layout.rail.x < layout.editor.x && layout.editor.x < layout.preview.x,
      );
      assert.ok(layout.preview.w > layout.editor.w);
    }
    if (width === 390) {
      assert.equal(layout.rail.w, 0);
      assert.ok(layout.preview.y > layout.editor.y);
    }
    widths.push(layout);
    await page.screenshot({ path: resolve(out, "after-" + width + ".png") });
  }
  await btn("校时与剪辑").click();
  const timingField = page.getByLabel("开始（秒）", { exact: true });
  const timingColors = () =>
    timingField.evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.backgroundColor, style.color, style.borderColor];
    });
  const dark = await timingColors();
  assert.deepEqual(dark.slice(0, 2), ["rgb(19, 20, 22)", "rgb(245, 245, 246)"]);
  await btn("取消").click();
  await btn("切换浅色").click();
  await page.waitForFunction(
    () => document.documentElement.dataset.appearance === "light",
  );
  await btn("校时与剪辑").click();
  const light = await timingColors();
  assert.deepEqual(light.slice(0, 2), [
    "rgb(246, 247, 249)",
    "rgb(22, 23, 26)",
  ]);
  assert.notDeepEqual(light, dark);
  await btn("取消").click();
  await btn("切换深色").click();
  await page.waitForFunction(
    () => document.documentElement.dataset.appearance === "dark",
  );
  await btn("校时与剪辑").click();
  assert.deepEqual(await timingColors(), dark);
  await btn("取消").click();
  const fieldSurface = dark[0];
  await page.getByRole("button", { name: /剧集与对白/ }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel("筛选对白片段").fill(segments[1].source);
  await drawer.locator(".cue").first().click();
  assert.equal(await drawer.count(), 0);
  assert.equal(await page.getByLabel(/^译文/).inputValue(), segments[1].target);
  checks.push("三种宽度无横向溢出，移动素材面板能搜索并定位对白");
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByLabel("定位第 1 段", { exact: true }).click();
  await btn("对照").click();
  await page.waitForFunction(
    () =>
      document.querySelector('video[aria-label="同步成片画面"]')?.readyState >=
      2,
  );
  const p = page.getByLabel("原片视频预览"),
    pair = page.getByLabel("同步成片画面");
  await p.evaluate((v) => {
    v.currentTime = 4;
  });
  await page.waitForFunction(
    () =>
      Math.abs(
        document.querySelector('video[aria-label="同步成片画面"]').currentTime -
          4,
      ) < 0.2,
  );
  await p.evaluate((v) => v.play());
  await page.waitForFunction(
    () =>
      document.querySelector('video[aria-label="同步成片画面"]').currentTime >
      4.25,
  );
  await p.evaluate((v) => v.pause());
  assert.ok(await pair.evaluate((v) => v.muted));
  await btn("本地化成片").click();
  const master = page.getByLabel("本地化成片预览");
  await page.waitForFunction(
    () =>
      document.querySelector('video[aria-label="本地化成片预览"]')
        ?.currentTime >= 4,
  );
  assert.ok(await master.evaluate((v) => v.paused));
  checks.push("同一播放点原片/成片双屏、同步播放及静音对照");
  await btn("原片").click();
  await page.getByLabel("定位第 1 段", { exact: true }).click();
  await page.getByText("字幕版本对比", { exact: true }).click();
  await page.getByLabel("选择对照字幕版本").selectOption(revision.id);
  const comparison = page.locator(".rb-comparison");
  await comparison.getByText(segments[0].target, { exact: true }).waitFor();
  await comparison
    .getByText(revision.segments[0].target, { exact: true })
    .waitFor();
  await page.getByText("术语与翻译记忆", { exact: true }).click();
  await btn("查找已审核译例").click();
  await page
    .locator(".rb-hit")
    .getByText(revision.segments[0].target, { exact: true })
    .first()
    .waitFor();
  await btn("采用此译文").first().click();
  await page.getByText("有未保存修改", { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel(/^译文/).inputValue(),
    revision.segments[0].target,
  );
  await btn("保存新版本").click();
  await page
    .locator(".versionbar option")
    .filter({ hasText: "最新版本 · V3" })
    .waitFor({ state: "attached" });
  assert.equal(
    (await request(endpoint)).revision.segments[0].target,
    revision.segments[0].target,
  );
  checks.push("审核历史译文检索、逐句版本对照、采用后保存为独立新版本");
  await btn("片段配音").click();
  await page.getByLabel("合成语速").selectOption("1.25");
  assert.equal(await page.getByLabel("合成语速").inputValue(), "1.25");
  if (process.env.REEL_STUDIO_FULL === "1") {
    const latest = (await request(endpoint)).revision;
    await request("/revisions/" + latest.id + "/approve", "POST");
    await page.reload();
    await page.getByLabel("合成语速").selectOption("1.25");
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith(endpoint + "/jobs") && r.request().method() === "POST",
    );
    await btn("生成本段配音").click();
    const submitted = await response;
    assert.equal(submitted.status(), 202);
    assert.equal(submitted.request().postDataJSON().speed, 1.25);
    await page.locator(".take").getByText(/1.25/).waitFor({ timeout: 120000 });
    await page
      .getByRole("button", { name: "试听第 1 段配音", exact: true })
      .click();
    await page.waitForFunction(
      () =>
        document.querySelector('audio[aria-label="当前片段配音轨试听"]')
          ?.currentTime > 0,
    );
    await page.getByLabel("当前片段配音轨试听").evaluate((a) => a.pause());
    const lips = page.getByRole("switch", { name: "数字人口型同步" });
    await lips.waitFor();
    if (await lips.isEnabled()) {
      await btn("试看片段").click();
      await page.getByLabel("选择对白", { exact: true }).waitFor();
      await btn("画外音").click();
      assert.equal(await btn("画外音").getAttribute("aria-pressed"), "true");
      assert.equal(await btn("生成这句口型").count(), 0);
      await btn("自动").click();
      assert.ok(await btn("生成这句口型").isEnabled());
      await btn("完成设置").click();
      checks.push("1.25 倍速 TTS 实际返回新录音，口型说话人和画外音选择");
    } else {
      await page.getByRole("link", { name: "如何启用" }).waitFor();
      checks.push("1.25 倍速 TTS 实际返回新录音，未安装口型模型时提供启用说明");
    }
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    resolve(out, "studio-functional.json"),
    JSON.stringify(
      {
        ended: new Date().toISOString(),
        checks,
        widths,
        uncaught_errors: errors,
      },
      null,
      2,
    ),
  );
  console.log(checks.join("\n"));
} finally {
  await browser.close();
}
