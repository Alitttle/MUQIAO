// Chromium only ever sees a synthetic, in-memory test stream. No physical input or speakers.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
const base = process.env.REEL_BASE_URL;
assert.ok(
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base || "") &&
    !base.endsWith(":8716"),
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/human-voice");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: [
    process.env.REEL_BROWSER,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/usr/bin/chromium",
  ].find((s) => s && existsSync(s)),
  args: ["--use-fake-device-for-media-stream", "--mute-audio"],
});
const ctx = await browser.newContext({
  permissions: [],
  viewport: { width: 1366, height: 850 },
  reducedMotion: "reduce",
});
const page = await ctx.newPage();
page.setDefaultTimeout(12000);
const errors = [],
  passed = [];
page.on("pageerror", (e) => errors.push(e.message));
const pass = (label) => {
  passed.push(label);
  console.log("PASS", label);
};
const button = (name) => page.getByRole("button", { name, exact: true });
const api = async (path, body) => {
  const r = await ctx.request.fetch(base + "/api/v1" + path, {
    method: body ? "POST" : "GET",
    headers: { "X-Reel-Request": "studio" },
    data: body,
  });
  assert.ok(r.ok(), path + " " + r.status());
  return r.json();
};
const shot = async (name) =>
  await page.screenshot({ path: resolve(out, name + ".jpg"), quality: 90 });
const go = async (route) => await page.goto(base + "/app/#/" + route);
try {
  await ctx.addInitScript(() => {
    window.testTracks = [];
    window.simulate = "denied";
    window.requests = 0;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async (request) => {
        window.requests++;
        if (!request.audio || request.video || window.simulate === "denied")
          throw new DOMException("Test device", "NotAllowedError");
        const context = new AudioContext();
        await context.resume();
        const fixture = context.createOscillator(),
          gain = context.createGain(),
          end = context.createMediaStreamDestination();
        gain.gain.value = window.simulate === "silent" ? 0 : 0.1;
        fixture.frequency.value = 330;
        fixture.connect(gain);
        gain.connect(end);
        fixture.start();
        const [track] = end.stream.getAudioTracks();
        window.testTracks.push(track);
        const stop = track.stop.bind(track);
        track.stop = () => {
          if (track.readyState !== "ended") {
            stop();
            fixture.stop();
            void context.close();
          }
        };
        if (window.simulate !== "delay") {
          const time = performance.now();
          while (context.currentTime < 0.05 && performance.now() - time < 4000)
            await new Promise((resolve) => setTimeout(resolve, 25));
        }
        if (window.simulate === "delay")
          await new Promise((resolve) => setTimeout(resolve, 450));
        return end.stream;
      },
    });
  });
  await api("/session/start", {});
  const w = await api("/workspace");
  const ep = w.episodes.find((e) => e.sample && e.number === 1);
  const ja = w.localizations.find(
    (l) => l.episode === ep.id && l.locale === "ja-JP",
  );
  await api("/revisions/" + ja.latest + "/approve", {});
  await go("human");
  await page.getByLabel("筛选目标语言").selectOption("ja-JP");
  await page.getByLabel("只看待录音").check();
  await page.getByLabel("搜索剧集或文件名").fill(ep.title);
  const rows = page.locator(".queue-track");
  assert.equal(await rows.count(), 1);
  await rows.first().click();
  await page.waitForURL("**/studio/" + ja.id + "/voice/human");
  await button("录音或导入").click();
  assert.equal(await page.evaluate(() => window.requests), 0);
  await button("开始录音").click();
  await page
    .getByRole("alert")
    .filter({ hasText: "没有获得麦克风权限" })
    .waitFor();
  assert.ok(await button("保存音轨").isDisabled());
  assert.ok(await button("导入文件").isEnabled());
  pass("真人配音按剧集、语言及进度筛选，拒绝权限时仍可从文件导入");
  await page.evaluate(() => {
    window.simulate = "delay";
  });
  await button("开始录音").click();
  await button("取消录音").click();
  await page.waitForFunction(
    () =>
      window.testTracks.length === 1 &&
      window.testTracks.every((t) => t.readyState === "ended"),
  );
  await button("开始录音").click();
  await button("取消录音").waitFor();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await button("开始录音").waitFor();
  await page.waitForFunction(
    () =>
      window.testTracks.length === 2 &&
      window.testTracks.every((t) => t.readyState === "ended"),
  );
  await page.evaluate(() => {
    window.simulate = "silent";
  });
  await button("开始录音").click();
  await button("结束录音").waitFor();
  await page.waitForTimeout(760);
  await button("结束录音").click();
  await page
    .getByRole("alert")
    .filter({ hasText: "没有可听见的声音" })
    .waitFor();
  pass("取消授权等待后释放模拟音轨，静音样本提醒重试");
  await page.evaluate(() => {
    window.simulate = "voice";
  });
  const capture = async (first) => {
    await button(first ? "开始录音" : "重新录制").click();
    await button("结束录音").waitFor();
    await page.waitForTimeout(750);
    if (first) await shot("recording");
    await button("结束录音").click();
    await page.waitForFunction(
      () => document.querySelector(".voice-audio audio")?.duration > 0.4,
    );
    assert.equal(
      await page.evaluate(() =>
        window.testTracks.every((t) => t.readyState === "ended"),
      ),
      true,
    );
  };
  await capture(true);
  const consent = page.locator(".voice-form input[type=checkbox]");
  await consent.check();
  await capture(false);
  assert.ok(!(await consent.isChecked()));
  assert.ok(await button("保存音轨").isDisabled());
  await page.getByLabel("保存前试听").evaluate((a) => a.play());
  await page.waitForFunction(
    () => document.querySelector(".voice-audio audio").currentTime > 0.04,
  );
  await page.setViewportSize({ width: 320, height: 650 });
  await shot("recorded-mobile");
  assert.ok(
    await page
      .locator("dialog")
      .evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
  );
  await consent.check();
  const saved = page.waitForResponse((r) => r.url().endsWith("/recordings"));
  await button("保存音轨").click();
  assert.equal((await saved).status(), 201);
  await page.locator(".take").getByText("真人录音").waitFor();
  const state = await api("/localizations/" + ja.id);
  const take = state.takes[0];
  assert.equal(take.mode, "human");
  assert.equal(take.cue, state.revision.segments[0].key);
  assert.equal(take.approved, false);
  const clip = await (
    await ctx.request.get(base + "/api/v1/assets/" + take.asset)
  ).body();
  assert.equal(clip.toString("ascii", 0, 4), "RIFF");
  assert.equal(clip.readUInt32LE(24), 24000);
  assert.equal(clip.readUInt16LE(22), 1);
  assert.equal(clip.readUInt32LE(40), clip.length - 44);
  pass(
    "模拟设备采集、重录、保存前回听、授权重置、24 kHz 单声道 WAV、真人轨待审核及小屏布局",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await go("dub-review");
  await page.getByLabel("只看待审录音").check();
  assert.equal(await rows.count(), 1);
  await rows.first().click();
  await button("通过配音").click();
  await page.locator(".take").getByText("已通过", { exact: true }).waitFor();
  await button("录音或导入").click();
  const picker = page.locator(".voice-form input[type=file]");
  const long = Buffer.alloc(24 * 48000 + 44);
  clip.copy(long, 0, 0, 44);
  long.writeUInt32LE(long.length - 8, 4);
  long.writeUInt32LE(long.length - 44, 40);
  await picker.setInputFiles({
    name: "long.wav",
    mimeType: "audio/wav",
    buffer: long,
  });
  await page.getByText(/录音超过本段时长/).waitFor();
  await consent.check();
  assert.ok(await button("保存音轨").isDisabled());
  const endpoint = base + "/api/v1/revisions/" + ja.latest + "/recordings";
  const upload = (key, buffer) =>
    ctx.request.post(endpoint, {
      headers: { "X-Reel-Request": "studio" },
      multipart: {
        file: { name: "clip.wav", mimeType: "audio/wav", buffer },
        cue: key,
        rights: "true",
        background: "false",
      },
    });
  const rejected = await upload(take.cue, long);
  assert.ok([400, 422].includes(rejected.status()));
  assert.match(await rejected.text(), /超过本段时长/);
  await picker.setInputFiles({
    name: "take.wav",
    mimeType: "audio/wav",
    buffer: clip,
  });
  await page.getByText("take.wav", { exact: true }).waitFor();
  await consent.check();
  await button("保存音轨").click();
  await page.waitForFunction(
    () => document.querySelectorAll(".take").length === 2,
  );
  const latest = await api("/localizations/" + ja.id);
  assert.equal(latest.takes.filter((t) => t.approved).length, 1);
  assert.equal(latest.takes.filter((t) => !t.approved).length, 1);
  pass("审核队列定位、过长录音阻止提交、替换文件后原审核版本保留");
  await go("dub-review");
  await page.getByLabel("只看待审录音").check();
  assert.equal(await rows.count(), 1);
  await rows
    .first()
    .getByText(/1 条待审/)
    .waitFor();
  await rows.first().click();
  await button("通过配音").click();
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".take").length === 2 &&
      ![...document.querySelectorAll(".take button")].some((b) =>
        b.textContent.includes("通过配音"),
      ),
  );
  const second = state.revision.segments[1],
    third = state.revision.segments[2];
  for (const seg of [third, second])
    assert.equal((await upload(seg.key, clip)).status(), 201);
  await page.reload();
  await go("dub-review");
  await page.getByLabel("只看待审录音").check();
  await rows
    .first()
    .getByText(/2 条待审/)
    .waitFor();
  await rows.first().click();
  await page
    .locator(".cue.on")
    .getByText(second.target, { exact: true })
    .waitFor();
  await button("通过并继续").click();
  await page
    .locator(".cue.on")
    .getByText(third.target, { exact: true })
    .waitFor();
  await button("退回配音").click();
  await page.locator("dialog textarea").fill("请减慢语速。");
  await page.locator("dialog button.primary").click();
  await page
    .locator(".review-feedback")
    .getByText("请减慢语速。", { exact: false })
    .or(page.locator(".take .review-feedback"))
    .first()
    .waitFor();
  const final = (await api("/workspace")).localizations.find(
    (l) => l.id === ja.id,
  );
  assert.deepEqual(
    [final.recorded, final.approved_takes, final.pending_takes],
    [2, 2, 0],
  );
  pass(
    "备选录音单独计入待审，进入队列直达待审片段，通过后跳到下一条，退回后重新计入待录",
  );
  await button("选择音轨并合成").click();
  const tracks = page.locator(".mq-track");
  await tracks.first().waitFor();
  assert.equal(await tracks.count(), 6);
  await button("可切换 1").click();
  assert.equal(await tracks.count(), 1);
  const pickerTrack = page.getByRole("combobox", { name: "第 1 段配音选段" });
  const primaryId = await pickerTrack.inputValue();
  await pickerTrack.selectOption({ index: 1 });
  assert.notEqual(await pickerTrack.inputValue(), primaryId);
  await button("试听第 1 段已选配音").click();
  await page.waitForFunction(
    () => document.querySelector(".production audio")?.currentTime > 0,
  );
  await button("需处理 4").click();
  assert.equal(await tracks.count(), 4);
  await page.setViewportSize({ width: 320, height: 804 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    320,
  );
  await shot("choose-missing");
  await button("第 3 段补充配音").click();
  await page
    .locator(".edit-panel .quote")
    .filter({ hasText: third.target })
    .waitFor();
  await page.locator(".take .review-feedback").waitFor();
  await page.setViewportSize({ width: 1440, height: 900 });
  const job = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/jobs"),
  );
  await button("补齐 4 段配音").click();
  const submitted = await job;
  assert.equal(submitted.status(), 202);
  assert.deepEqual(
    submitted.request().postDataJSON().cues,
    state.revision.segments.slice(2).map((c) => c.key),
  );
  await page.waitForFunction(
    () => !!document.querySelector(".take[data-pending]"),
    null,
    { timeout: 75000 },
  );
  const filled = (await api("/localizations/" + ja.id)).takes;
  assert.equal(filled.filter((t) => t.mode === "synthetic").length, 4);
  assert.equal(filled.filter((t) => t.mode === "human").length, 4);
  assert.equal(filled.filter((t) => t.approved).length, 3);
  pass(
    "合成清单可试听、换轨并定位待补段，只重做缺少可用录音的四段，原有真人录音和审核保持不变",
  );
  assert.deepEqual(errors, []);
} catch (e) {
  await shot("failure");
  console.error((await page.locator("body").innerText()).slice(-520));
  throw e;
} finally {
  writeFileSync(
    resolve(out, "voice.json"),
    JSON.stringify({ passed, errors }, null, 2),
  );
  await browser.close();
}
