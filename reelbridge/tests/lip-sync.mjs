// Isolated real browser + worker. No media or model responses are stubbed.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL;
assert(
  base &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(base) &&
    new URL(base).port !== "8716",
  "Use a disposable local instance via tests/verify_studio.py",
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/lip-browser");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: [
    process.env.REEL_BROWSER,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
  ].find((p) => p && existsSync(p)),
});
const ctx = await browser.newContext({
  viewport: { width: 1366, height: 768 },
  reducedMotion: "reduce",
});
const page = await ctx.newPage();
const errors = [],
  checks = [];
page.on("pageerror", (err) => errors.push(err.message));
page.setDefaultTimeout(20000);
const button = (name) => page.getByRole("button", { name, exact: true });
const control = page.getByRole("switch", {
  name: "数字人口型同步",
  exact: true,
});
const shot = (name) =>
  page.screenshot({
    path: resolve(out, name + ".jpg"),
    quality: 94,
    fullPage: true,
  });
function pass(label) {
  checks.push(label);
  console.log("PASS", label);
}
async function request(path, data) {
  const r = await ctx.request.fetch(base + "/api/v1" + path, {
    method: data ? "POST" : "GET",
    data,
    headers: { "X-Reel-Request": "studio" },
  });
  assert(
    r.ok(),
    path + " " + r.status() + " " + (await r.text()).slice(0, 180),
  );
  return r.json();
}
const state = () => request("/workspace");
const responseFor = (suffix) =>
  page.waitForResponse((r) => r.url().endsWith("/" + suffix), {
    timeout: 300000,
  });
const sizes = [
  [1366, 768],
  [1024, 728],
  [390, 844],
  [320, 640],
];
async function geometry(stage, dialog = false) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(140);
    const metrics = await page.evaluate((modal) => {
      const root = modal
        ? document.querySelector("dialog[open]")
        : document.documentElement;
      const rect = root.getBoundingClientRect();
      return {
        client: root.clientWidth,
        content: root.scrollWidth,
        left: rect.left,
        right: rect.right,
      };
    }, dialog);
    assert(
      metrics.content - metrics.client <= 2 &&
        metrics.left >= -1 &&
        metrics.right <= width + 1,
      JSON.stringify({ stage, width, metrics }),
    );
    const controls = dialog
      ? [button("完成设置"), button("生成这句口型"), button("画外音")]
      : [control, button("试看片段")];
    for (const elt of controls) await elt.click({ trial: true });
    if (width === 390 || width === 1366) await shot(stage + "-" + width);
  }
  await page.setViewportSize({ width: 1366, height: 768 });
}
try {
  await request("/session/start", {});
  const w = await state(),
    ep = w.episodes.find((e) => e.number === 1);
  const id = w.localizations.find(
    (l) => l.episode === ep.id && l.locale === "ja-JP",
  ).id;
  const path = "/localizations/" + id;
  const { revision } = await request(path);
  const first = revision.segments[0].key;
  const uri = base + "/app/#/produce/" + id;
  await page.goto(uri);
  await button("看四语样片").click();
  const panel = page.getByRole("dialog", { name: "四语口型对比" });
  const track = (name) => panel.getByRole("button", { name, exact: true });
  const physical = panel.locator('video[aria-label="对比版本视频"]');
  async function playingLocale(locale) {
    await page.waitForFunction((code) => {
      const video = document.querySelector('video[aria-label="对比版本视频"]');
      return (
        video?.readyState >= 2 &&
        video.currentSrc.endsWith("/examples/1/" + code) &&
        !video.seeking
      );
    }, locale);
  }
  await playingLocale("ja-JP");
  await page.waitForFunction(
    () =>
      document.querySelector('video[aria-label="对比版本视频"]')?.currentTime >
      2.75,
  );
  await track("暂停片段").click();
  await track("半速回看").click();
  const t = await physical.evaluate((v) => v.currentTime);
  for (const [label, code, width] of [
    ["西班牙语", "es-MX", 1366],
    ["葡萄牙语", "pt-BR", 390],
    ["英语", "en-US", 320],
    ["日语", "ja-JP", 768],
    ["西班牙语", "es-MX", 1440],
    ["日语", "ja-JP", 1366],
  ]) {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 820 });
    await track(label).click();
    await playingLocale(code);
    const pos = await physical.evaluate((v) => [
      v.currentTime,
      v.paused,
      v.playbackRate,
      v.muted,
    ]);
    assert(Math.abs(pos[0] - t) < 0.05, JSON.stringify(pos));
    assert.deepEqual(pos.slice(1), [true, 0.5, false]);
    await track("原画").click();
    assert.equal(await physical.getAttribute("data-visible"), "false");
    await track("同步后").click();
    assert.equal(await physical.getAttribute("data-visible"), "true");
    assert(
      await panel.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 &&
          el.getBoundingClientRect().right <= innerWidth + 0.5,
      ),
    );
    assert.equal(await track("恢复原速").innerText(), "0.5×");
    await page.screenshot({
      path: resolve(out, "compare-" + width + ".jpg"),
      quality: 94,
    });
  }
  await track("播放片段").click();
  await track("西班牙语").click();
  await playingLocale("es-MX");
  await page.waitForFunction((time) => {
    const dub = document.querySelector('video[aria-label="对比版本视频"]');
    return (
      !dub.paused &&
      dub.currentTime > time + 0.12 &&
      [...document.querySelectorAll("video,audio")].filter(
        (v) => !v.muted && !v.paused,
      ).length === 1
    );
  }, t);
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "detached" });
  assert.equal(page.url(), uri);
  assert.equal(
    await page.getByLabel("第 1 句日语译文").inputValue(),
    revision.segments[0].target,
  );
  await page.setViewportSize({ width: 1366, height: 768 });
  pass("同一时间点切换四语样片，保留暂停、半速和续播，编辑语种及译文不变");
  if (w.lip_sync.available) {
    const preview = responseFor("dub-preview");
    await button("试听整集日语").click();
    const plain = await preview;
    assert.equal(plain.status(), 200);
    assert.equal(plain.headers()["x-lip-frames"], undefined);
    const trial = page.getByLabel("日语整集试配", { exact: true });
    await page.waitForFunction(
      () => document.querySelector(".rb-dub-preview video")?.readyState >= 2,
    );
    await trial.evaluate((v) => {
      v.pause();
      v.currentTime = 3.52;
      v.muted = true;
      v.playbackRate = 0.5;
    });
    await page.waitForFunction(
      () => !document.querySelector(".rb-dub-preview video").seeking,
    );
    let syncedRequests = 0;
    const count = (r) => {
      if (r.url().endsWith("/dub-preview")) syncedRequests++;
    };
    page.on("request", count);
    const whole = responseFor("dub-preview");
    await button("同步整集口型试播").click();
    const dubbed = await whole;
    if (!dubbed.ok()) throw Error((await dubbed.text()).slice(0, 200));
    assert.equal(dubbed.headers()["content-language"], "ja-JP");
    assert.equal(dubbed.request().postDataJSON().lip_sync, true);
    assert(Number(dubbed.headers()["x-lip-frames"]) > 300);
    await page.waitForFunction(() => {
      const v = document.querySelector(
        '.mq-screen video[aria-label="日语整集试配"]',
      );
      return (
        v?.readyState >= 2 &&
        !v.seeking &&
        Math.abs(v.currentTime - 3.52) < 0.045
      );
    });
    assert.equal(await trial.evaluate((v) => v.duration), 36);
    const previewPane = page.locator("dialog .mq-screen");
    await previewPane
      .getByRole("button", { name: "原画", exact: true })
      .click();
    await page.waitForFunction(() => {
      const list = document.querySelectorAll(".mq-screen video");
      return (
        list.length === 2 &&
        [...list].every(
          (v) =>
            v.readyState >= 2 &&
            v.paused &&
            v.muted &&
            v.playbackRate === 0.5 &&
            !v.seeking &&
            Math.abs(v.currentTime - 3.52) < 0.05,
        )
      );
    });
    await previewPane
      .getByRole("button", { name: "同步后", exact: true })
      .click();
    assert.equal(await trial.getAttribute("data-visible"), "true");
    assert.equal(syncedRequests, 1);
    page.off("request", count);
    pass("整集试配保留暂停位置、静音和半速，原画与同步后共用配音，不重复生成");
    await page.keyboard.press("Escape");
    await page.locator("dialog[open]").waitFor({ state: "detached" });
    assert.deepEqual((await request(path)).takes, []);
    assert.deepEqual((await state()).media, w.media);
    pass("整集试播按需同步日语口型，不写入配音或成片");
  }
  await request(path + "/confirm", {
    base: revision.id,
    key: crypto.randomUUID(),
    stage: "subtitles",
    start_next: true,
  });
  await page.goto(uri);
  await page.reload();
  await button("确认配音并合成").waitFor({ timeout: 160000 });
  if (!w.lip_sync.available) {
    assert(await control.isDisabled());
    assert.equal(await control.getAttribute("aria-checked"), "false");
    const help = page.getByRole("link", { name: "如何启用" });
    assert.equal(await help.getAttribute("href"), "/lip-sync.html");
    assert.equal(
      (await ctx.request.get(base + "/lip-sync.html")).status(),
      200,
    );
    assert(await button("确认配音并合成").isEnabled());
    await shot("disabled");
    pass("未配置模型时说明原因、提供安装指引并允许普通合成");
  } else {
    const before = await request(path);
    assert.equal(await control.getAttribute("aria-checked"), "true");
    await control.click();
    assert.equal(await button("试看片段").count(), 0);
    await control.click();
    await geometry("voices");
    await button("试看片段").click();
    await page.getByLabel("选择对白", { exact: true }).selectOption("0");
    await page.waitForFunction(
      () =>
        document.querySelector('video[aria-label="口型原画"]')?.readyState >= 2,
    );
    await geometry("dialog", true);
    await button("画外音").click();
    assert.equal(await button("生成这句口型").count(), 0);
    await button("下一句").click();
    await button("右侧").click();
    await button("上一句").click();
    assert.equal(await button("画外音").getAttribute("aria-pressed"), "true");
    await button("自动").click();
    await button("下一句").click();
    assert.equal(await button("右侧").getAttribute("aria-pressed"), "true");
    await button("自动").click();
    await button("上一句").click();
    pass("手机与桌面无横向溢出，按钮能点，逐句人选相互独立");
    const firstTry = page.waitForRequest((r) =>
      r.url().endsWith("/lip-preview"),
    );
    await button("生成这句口型").click();
    await firstTry;
    await page.getByText(/正在同步口型 · 已用 [12] 秒/).waitFor();
    await button("停止生成").click();
    await button("生成这句口型").waitFor();
    await page.waitForTimeout(1400);
    const clip = responseFor("lip-preview");
    await button("生成这句口型").click();
    const sample = await clip;
    if (!sample.ok()) throw Error((await sample.text()).slice(0, 180));
    const head = sample.headers(),
      start = Number(head["x-clip-start"]) / 1000;
    assert.equal(head["content-type"], "video/mp4");
    assert.equal(head["content-language"], "ja-JP");
    assert.equal(start, 2.34);
    assert.equal(Number(head["x-lip-frames"]), 78);
    writeFileSync(resolve(out, "preview-ja.mp4"), await sample.body());
    assert(JSON.parse(head["x-lip-crop"]).length > 0);
    assert.match(head["cache-control"], /no-store/);
    await button("同步后").waitFor();
    await button("看全景").click();
    assert.equal(
      await page
        .locator('video[aria-label="口型原画"]')
        .evaluate((v) => v.style.transform),
      "",
    );
    await button("放大口型").click();
    const lenses = await page
      .locator("dialog video")
      .evaluateAll((v) => v.map((a) => a.style.transform));
    assert(lenses[0].includes("scale(") && lenses[0] === lenses[1]);
    await button("半速回看").click();
    await button("恢复原速").waitFor();
    assert.deepEqual(
      await page
        .locator("dialog video")
        .evaluateAll((v) => v.map((a) => a.playbackRate)),
      [0.5, 0.5],
    );
    await button("播放片段").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[aria-label="同步口型预览"]').currentTime >
        0.96,
    );
    await button("暂停片段").click();
    await shot("synced");
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(190);
      await page.screenshot({
        path: resolve(out, "synced-" + width + ".jpg"),
        quality: 94,
      });
    }
    await button("恢复原速").click();
    assert.equal(await button("半速回看").innerText(), "1×");
    await page.setViewportSize({ width: 320, height: 640 });
    await button("看全景").click({ trial: true });
    await button("半速回看").click({ trial: true });
    assert(
      await page
        .locator("dialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    await shot("synced-320");
    await page.setViewportSize({ width: 1366, height: 768 });
    await button("原画").click();
    await page.waitForTimeout(200);
    await shot("original");
    const [raw, dub] = await page.locator("dialog video").evaluateAll((vs) =>
      vs.map((v) => ({
        muted: v.muted,
        paused: v.paused,
        t: v.currentTime,
        seconds: v.duration,
        ready: v.readyState,
      })),
    );
    assert(
      raw.muted &&
        !dub.muted &&
        raw.paused &&
        dub.paused &&
        raw.ready >= 2 &&
        dub.ready >= 2 &&
        dub.seconds <= 6.1,
    );
    assert(
      Math.abs(raw.t - start - dub.t) < 0.045,
      JSON.stringify({ raw, dub }),
    );
    await button("同步后").click();
    const resultVideo = page.locator('dialog video[aria-label="同步口型预览"]');
    const clipURL = await resultVideo.getAttribute("src");
    assert(clipURL?.startsWith("blob:"));
    await button("下一句").click();
    assert.equal(await resultVideo.count(), 0);
    await button("上一句").click();
    assert.equal(await resultVideo.getAttribute("src"), clipURL);
    await button("右侧").click();
    assert.equal(await resultVideo.count(), 0);
    await button("自动").click();
    assert.equal(await resultVideo.getAttribute("src"), clipURL);
    pass("中途停止后能重试，切换对白和人物只复用匹配的本次预览");
    const timing = page.locator(".mq-lip-timing");
    const timingValue = timing.getByRole("status");
    assert.equal(await timingValue.textContent(), "自动");
    await timing.locator("summary").click();
    const early = button("提前 40 毫秒"),
      late = button("推迟 40 毫秒");
    await early.click();
    assert.equal(await timingValue.textContent(), "提前 40 毫秒");
    assert.equal(await resultVideo.count(), 0);
    await button("重置").click();
    assert.equal(await resultVideo.getAttribute("src"), clipURL);
    for (let k = 0; k < 6; k++) await late.click();
    assert.equal(await timingValue.textContent(), "推迟 240 毫秒");
    assert(await late.isDisabled());
    await early.click();
    await early.click();
    for (const [width, height] of [[1440, 900], ...sizes, [320, 568]]) {
      await page.setViewportSize({ width, height });
      await early.click({ trial: true });
      await button("重置").click({ trial: true });
      await late.click({ trial: true });
      assert(
        await page
          .locator("dialog")
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      const done = button("完成设置");
      await page
        .locator("dialog")
        .evaluate((el) => (el.scrollTop = el.scrollHeight));
      assert(
        await done.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.top >= 0 &&
            r.bottom <= innerHeight + 1 &&
            el.contains(
              document.elementFromPoint(
                r.left + r.width / 2,
                r.top + r.height / 2,
              ),
            )
          );
        }),
        "Completion remains visible even at the end of the dialog",
      );
      await page.locator("dialog").evaluate((el) => (el.scrollTop = 0));
      if (width === 390 || width === 1440)
        await page.screenshot({
          path: resolve(out, "timing-" + width + ".jpg"),
          quality: 92,
        });
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    const adjusted = responseFor("lip-preview");
    await button("生成这句口型").click();
    const tuned = await adjusted;
    if (!tuned.ok()) throw Error((await tuned.text()).slice(0, 180));
    assert.equal(tuned.request().postDataJSON().delay_ms, 160);
    assert.equal(tuned.headers()["x-lip-frames"], head["x-lip-frames"]);
    writeFileSync(resolve(out, "preview-delay160.mp4"), await tuned.body());
    await button("同步后").waitFor();
    assert.notEqual(await resultVideo.getAttribute("src"), clipURL);
    await button("重置").click();
    assert.equal(await resultVideo.getAttribute("src"), clipURL);
    await early.click();
    await button("画外音").click();
    assert.equal(await timing.count(), 0);
    await button("自动").click();
    assert.equal(await timingValue.textContent(), "自动");
    await button("画外音").click();
    await button("下一句").click();
    await timing.locator("summary").click();
    await early.click();
    await button("上一句").click();
    await button("完成设置").click();
    assert.deepEqual((await state()).media, w.media);
    assert.deepEqual((await request(path)).takes, before.takes);
    pass("单句试做 78 帧，两种画面共用目标配音，预览不改变审核状态");
    await page.reload();
    await button("试看片段").click();
    assert.equal(await button("画外音").getAttribute("aria-pressed"), "true");
    await button("下一句").click();
    assert.equal(await timingValue.textContent(), "提前 40 毫秒");
    await button("完成设置").click();
    async function render(label, omit, previous = []) {
      const output = omit ? responseFor("confirm") : responseFor("jobs");
      await button(label).click();
      const submitted = await output;
      assert(submitted.ok(), (await submitted.text()).slice(0, 160));
      const spec = submitted.request().postDataJSON();
      assert.equal(!!spec.lip_sync, omit);
      if (omit) {
        assert.deepEqual(spec.lip_targets, { [first]: "skip" });
        assert.deepEqual(spec.lip_delays, { [revision.segments[1].key]: -40 });
      } else assert(!spec.lip_delays);
      const phases = new Set(),
        until = Date.now() + 300000;
      while (Date.now() < until) {
        const s = await state();
        const j = s.jobs.find(
          (j) => j.loc === id && j.kind === "render" && j.state !== "succeeded",
        );
        if (j?.state === "failed") throw Error(j.error);
        if (j?.result?.progress?.phase) phases.add(j.result.progress.phase);
        const m = s.media.find((m) => m.loc === id && !previous.includes(m.id));
        if (m) {
          if (omit) assert(phases.has("sync"), JSON.stringify([...phases]));
          await button("返回配音").waitFor();
          console.log("render", m.number, [...phases]);
          return m;
        }
        await page.waitForTimeout(800);
      }
      throw Error("Render timeout");
    }
    await page.getByLabel("合成时保留站台雨声").uncheck();
    const film = await render("确认配音并合成", true);
    assert.equal(film.manifest.background, null);
    const report = film.manifest.qc.lip_sync;
    assert.deepEqual(film.manifest.lip_delays, {
      [revision.segments[1].key]: -40,
    });
    assert.deepEqual(report.delay_ms, film.manifest.lip_delays);
    assert.equal(report.segments, 5);
    assert.equal(report.total, 6);
    assert.equal(report.skipped[first], "skip");
    assert(report.ranges.every((r) => r.key !== first));
    const reviewCount =
      Object.keys(report.partial).length +
      Object.values(report.skipped).filter((reason) => reason !== "skip")
        .length;
    await page
      .locator(".mq-lip-result summary")
      .filter({ hasText: "建议复查 " + reviewCount + " 句" })
      .click();
    await page.getByText(/第 1 句.*已设为画外音/).waitFor();
    await page
      .locator(".mq-lip-reviews")
      .getByText(/第 2 句.*口型提前 40 毫秒/)
      .waitFor();
    pass(
      "单句口型可提前、推迟、重置，试做缓存按时间区分，刷新后沿用到成片，画外音自动清除微调",
    );
    await shot("report");
    const preserved = report.partial[revision.segments[1].key];
    assert(preserved.preserved > 0);
    await page.getByRole("button", { name: /^复查第 2 句/ }).click();
    await page.waitForFunction((expected) => {
      const v = document.querySelector('video[aria-label="成片预览"]');
      return (
        v?.paused && !v.seeking && Math.abs(v.currentTime - expected) < 0.025
      );
    }, preserved.first / report.fps);
    pass("部分处理的对白能直接定位到成片中首个保留原画的帧");
    await button("与原画对比").click();
    const review = page.getByRole("dialog", { name: "成片对比" });
    await review.getByRole("button", { name: "原画", exact: true }).click();
    await page.waitForFunction((id) => {
      const v = document.querySelector('video[aria-label="对比版本视频"]');
      return (
        v?.readyState >= 2 &&
        v.currentSrc.endsWith(id) &&
        v.dataset.visible === "false" &&
        !v.muted
      );
    }, film.asset);
    await page.keyboard.press("Escape");
    await page.reload();
    await button("返回配音").click();
    await control.click();
    const second = await render("按新设置合成", false, [film.id]);
    assert(!second.manifest.qc.lip_sync);
    assert.equal(second.manifest.background, null);
    assert.equal(second.manifest.quality, film.manifest.quality);
    assert.deepEqual(second.manifest.takes, film.manifest.takes);
    await button("补做口型").click();
    assert.equal(await control.getAttribute("aria-checked"), "true");
    await button("按新设置合成").waitFor();
    assert.equal((await state()).media.filter((m) => m.loc === id).length, 2);
    await control.click();
    await button("返回成片").click();
    pass("关闭背景音后刷新并切换口型会保留混音、画质和配音，原画版可补做口型");

    assert(second.number > film.number);
    assert.deepEqual(
      (await state()).media.find((m) => m.id === film.id),
      film,
    );
    pass("整集合成有进度、画外音保留原画、关闭口型后另存版本");
  }
  async function newRender(lid) {
    const endpoint = "/localizations/" + lid;
    async function confirm(stage, options = {}) {
      const { revision: r } = await request(endpoint);
      const { job } = await request(endpoint + "/confirm", {
        base: r.id,
        key: crypto.randomUUID(),
        stage,
        start_next: true,
        ...options,
      });
      const until = Date.now() + 180000;
      while (Date.now() < until) {
        const j = (await state()).jobs.find((row) => row.id === job);
        if (j?.state === "failed") throw Error(j.error);
        if (j?.state === "succeeded") return;
        await page.waitForTimeout(600);
      }
      throw Error(stage + " timed out");
    }
    if ((await request(endpoint)).revision.review !== "approved")
      await confirm("subtitles");
    const takes = Object.fromEntries(
      (await request(endpoint)).takes.map((t) => [t.cue, t.id]),
    );
    await confirm("voices", { takes });
    return (await state()).media.find((m) => m.loc === lid);
  }
  const current =
    (await state()).media.find((m) => m.loc === id) ?? (await newRender(id));
  const es = await newRender(
    w.localizations.find((l) => l.episode === ep.id && l.locale === "es-MX").id,
  );
  await page.reload();
  await button("对比多语成片").click();
  const real = page.getByRole("dialog", { name: "成片对比" });
  const target = real.locator('video[aria-label="对比版本视频"]');
  await page.waitForFunction((id) => {
    const v = document.querySelector('video[aria-label="对比版本视频"]');
    return (
      v?.readyState >= 2 &&
      !v.paused &&
      v.currentSrc.endsWith(id) &&
      v.currentTime > 2
    );
  }, current.asset);
  await real.getByRole("button", { name: "暂停片段", exact: true }).click();
  const stamp = await target.evaluate((v) => v.currentTime);
  await real.getByRole("button", { name: "西班牙语", exact: true }).click();
  await page.waitForFunction((id) => {
    const v = document.querySelector('video[aria-label="对比版本视频"]');
    return (
      v?.readyState >= 2 && v.paused && !v.seeking && v.currentSrc.endsWith(id)
    );
  }, es.asset);
  assert(
    Math.abs((await target.evaluate((v) => v.currentTime)) - stamp) < 0.045,
  );
  await shot("rendered-versions");
  await page.keyboard.press("Escape");
  assert(
    (await page.getByLabel("成片预览").getAttribute("src")).endsWith(
      current.asset,
    ),
  );
  pass("在项目内比较已合成的日语和西语版本，不会改动原成片或当前交付版本");
  assert.deepEqual(errors, []);
  writeFileSync(
    resolve(out, "report.json"),
    JSON.stringify({ support: w.lip_sync, checks, errors }, null, 2),
  );
} catch (error) {
  await shot("failure");
  throw error;
} finally {
  await browser.close();
}
