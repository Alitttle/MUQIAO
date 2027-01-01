import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL;
assert.ok(
  base &&
    /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base) &&
    !base.endsWith(":8716"),
  "Use a separate local QA service",
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/language-journey");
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
  viewport: { width: 1366, height: 768 },
  acceptDownloads: true,
});
const errors = [],
  checks = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(90000);
const button = (name) => page.getByRole("button", { name, exact: true });
const get = async (path) => {
  const res = await page.request.get(base + "/api/v1" + path);
  assert.ok(res.ok(), path);
  return res.json();
};
const pass = (name) => {
  checks.push(name);
  console.log("PASS", name);
};
async function download(locator, name) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    locator.click(),
  ]);
  assert.match(file.suggestedFilename(), /ja-JP/);
  await file.saveAs(resolve(out, name));
  return readFileSync(resolve(out, name), "utf8");
}
try {
  await page.goto(base + "/#zh");
  await page
    .getByRole("link", { name: "只翻译字幕", exact: true })
    .first()
    .click();
  await page.locator(".qt h1").waitFor();
  await page.getByLabel("选择字幕文件").setInputFiles({
    name: "bad.srt",
    mimeType: "text/plain",
    buffer: Buffer.from("bad file"),
  });
  await page.getByRole("alert").filter({ hasText: "时间行" }).waitFor();
  const input =
    "1\r\n00:00:00,750 --> 00:00:03,070\r\nHola, ¿cómo estás?\r\n\r\n2\r\n00:00:04,550 --> 00:00:06,980\r\nGracias por tu ayuda.\r\n";
  await page.getByLabel("选择字幕文件").setInputFiles({
    name: "dialogue.es.srt",
    mimeType: "text/plain",
    buffer: Buffer.from(input),
  });
  await page.getByText("dialogue.es.srt").waitFor();
  assert.equal(await page.getByLabel("原文语言").inputValue(), "es");
  const r = page.waitForResponse((r) =>
    r.url().endsWith("/subtitles/translate"),
  );
  await button("一键翻译为日语").click();
  const response = await r;
  assert.equal(response.status(), 200, await response.text());
  const translation = await response.json();
  assert.equal(translation.segments.length, 2);
  assert.deepEqual(
    translation.segments.map((c) => [c.start, c.end]),
    [
      [750, 3070],
      [4550, 6980],
    ],
  );
  for (const cue of translation.segments)
    assert.match(cue.target, /[ぁ-ゖァ-ヺ一-鿿]/);
  await page.getByLabel("第 2 段译文").fill("助けてくれてありがとう。");
  const played = page.waitForResponse((r) =>
    r.url().endsWith("/subtitles/audition"),
  );
  await button("试听日语 · 第 2 段").click();
  const wav = await played;
  assert.equal(wav.status(), 200);
  assert.equal(wav.headers()["content-language"], "ja-JP");
  assert.equal(wav.request().postDataJSON().text, "助けてくれてありがとう。");
  const voice = await wav.body();
  assert.equal(voice.subarray(0, 4).toString(), "RIFF");
  assert.ok(voice.length > 10000);
  writeFileSync(resolve(out, "audition.wav"), voice);
  await button("停止试听 · 第 2 段").waitFor();
  await button("试听日语 · 第 2 段").waitFor();
  const srt = await download(button("下载 SRT"), "download.srt");
  await button("更多导出").click();
  const vtt = await download(button("下载 VTT"), "download.vtt");
  assert.ok(
    srt.includes("00:00:00,750 --> 00:00:03,070") &&
      srt.includes("助けてくれてありがとう。") &&
      !srt.includes("Hola"),
  );
  assert.ok(
    vtt.startsWith("WEBVTT") &&
      vtt.includes("00:00:04.550 --> 00:00:06.980") &&
      !vtt.includes("Gracias"),
  );
  await page.getByLabel("第 2 段译文").fill("");
  assert.ok(await button("下载 SRT").isDisabled());
  page.once("dialog", (d) => d.dismiss());
  await button("移除字幕文件").click();
  assert.equal(await page.getByLabel("第 2 段译文").inputValue(), "");
  page.once("dialog", (d) => d.accept());
  await button("移除字幕文件").click();
  await page.getByLabel("选择字幕文件").setInputFiles({
    name: "dialogue.ja.vtt",
    mimeType: "text/vtt",
    buffer: Buffer.from(vtt),
  });
  await page.getByText("dialogue.ja.vtt").waitFor();
  assert.equal(await page.getByLabel("原文语言").inputValue(), "ja");
  assert.ok(await button("一键翻译为日语").isDisabled());
  await page.getByLabel("翻译成").selectOption("es-MX");
  await button("一键翻译为西班牙语").click();
  await page.getByLabel("第 1 段译文").waitFor();
  assert.match(await page.getByLabel("第 1 段译文").inputValue(), /[a-zA-Z]/);
  await button("下载 SRT").click();
  pass(
    "文件快译：损坏文件、SRT 西译日、毫秒时间码、编辑、缺失译文拦截、VTT 回读及日译西",
  );
  await page.goto(base + "/app/#/dashboard");
  await button("全部项目").click();
  await page.getByLabel("筛选目标语言").selectOption("es-MX");
  await page.locator(".short-library .desk-resume").first().click();
  await page.waitForURL("**/produce/*");
  await button("精细编辑").click();
  const w = await get("/workspace");
  const ep = w.episodes.find((e) => e.number === 1);
  const es = w.localizations.find(
    (l) => l.episode === ep.id && l.locale === "es-MX",
  );
  const jp = w.localizations.find(
    (l) => l.episode === ep.id && l.locale === "ja-JP",
  );
  const before = await get("/localizations/" + es.id);
  const firstJa = await get("/localizations/" + jp.id);
  await page.getByLabel(/^译文/).waitFor();
  assert.equal(await page.getByLabel("目标市场版本").inputValue(), es.id);
  const originalEs = before.revision.segments[0].target;
  await page.getByLabel(/^译文/).fill("El tren sale mañana.");
  assert.ok(await button("一键转为日语").isDisabled());
  await button("保存新版本").click();
  await page
    .locator(".versionbar option")
    .filter({ hasText: "最新版本 · V2" })
    .waitFor({ state: "attached" });
  const submitted = page.waitForResponse((r) =>
    r.url().endsWith("/translate/ja-JP"),
  );
  await button("一键转为日语").click();
  const res = await submitted;
  assert.equal(res.status(), 202, await res.text());
  assert.equal(res.request().postDataJSON().base, jp.latest);
  await page.waitForURL("**/studio/" + jp.id + "/text");
  await page
    .locator(".versionbar option")
    .filter({ hasText: "最新版本 · V2" })
    .waitFor({ state: "attached", timeout: 75000 });
  const after = await get("/localizations/" + jp.id);
  const latestEs = await get("/localizations/" + es.id);
  assert.equal(latestEs.revision.number, 2);
  assert.equal(
    (await get("/localizations/" + es.id + "?revision=" + es.latest)).revision
      .segments[0].target,
    originalEs,
  );
  assert.deepEqual(
    (await get("/localizations/" + jp.id + "?revision=" + jp.latest)).revision
      .segments,
    firstJa.revision.segments,
  );
  assert.ok(after.revision.origin.includes("es-MX V2"));
  for (const [i, c] of after.revision.segments.entries()) {
    const e = latestEs.revision.segments[i];
    assert.deepEqual(
      [c.key, c.start, c.end, c.speaker, c.lang, c.source],
      [e.key, e.start, e.end, e.speaker, "es-MX", e.target],
    );
    assert.match(c.target, /[ぁ-ゖァ-ヺ一-鿿]/);
  }
  assert.match(after.revision.segments[0].target, /明日/);
  writeFileSync(
    resolve(out, "approved-script.json"),
    JSON.stringify(
      { number: after.revision.number, segments: after.revision.segments },
      null,
      2,
    ),
  );
  const previewAudio = page.waitForResponse((r) =>
    r.url().endsWith("/subtitles/audition"),
  );
  await button("试听日语").click();
  const actual = await previewAudio;
  assert.equal(actual.status(), 200);
  assert.equal(
    actual.request().postDataJSON().text,
    after.revision.segments[0].target,
  );
  await button("停止试听").waitFor();
  await button("停止试听").click();
  assert.deepEqual((await get("/localizations/" + jp.id)).takes, []);
  pass("字幕快译和项目均可即时朗读当前日文，试听没有写入正式音轨");
  const previewJob = page.waitForResponse((r) =>
    r.url().endsWith("/" + jp.id + "/dub-preview"),
  );
  await button("试听整集日语").click();
  const sample = await previewJob;
  assert.equal(sample.status(), 200);
  assert.equal(sample.headers()["content-language"], "ja-JP");
  assert.equal(sample.headers()["content-type"], "video/mp4");
  assert.equal(
    sample.request().postDataJSON().segments[0].target,
    after.revision.segments[0].target,
  );
  writeFileSync(resolve(out, "preview-ja.mp4"), await sample.body());
  const auditionVideo = page.getByLabel("日语整集试配");
  await auditionVideo.waitFor();
  await page.waitForFunction(
    () => document.querySelector(".rb-dub-preview video")?.readyState >= 2,
  );
  assert.equal(await auditionVideo.evaluate((v) => v.duration), 36);
  assert.ok(
    await auditionVideo.evaluate((v) => !v.muted && v.src.startsWith("blob:")),
  );
  await auditionVideo.evaluate(async (v) => {
    await v.play();
    v.currentTime = 3;
  });
  await page.waitForFunction(() => {
    const v = document.querySelector(".rb-dub-preview video");
    return v && !v.seeking && v.currentTime > 3;
  });
  await auditionVideo.evaluate((v) => v.pause());
  await page.screenshot({ path: resolve(out, "listen.jpg"), quality: 90 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: resolve(out, "listen-mobile.jpg"),
    quality: 90,
  });
  assert.ok(
    await auditionVideo.evaluate(
      (v) =>
        v.getBoundingClientRect().bottom <= innerHeight &&
        document.documentElement.scrollWidth === innerWidth,
    ),
  );
  await page.keyboard.press("Escape");
  await auditionVideo.waitFor({ state: "detached" });
  await page.setViewportSize({ width: 1366, height: 768 });
  assert.deepEqual((await get("/localizations/" + jp.id)).takes, []);
  assert.ok(!(await get("/workspace")).media.some((m) => m.loc === jp.id));
  pass(
    "当前译稿整集试配，实际解码 36 秒日语视频，桌面和手机可播放并关闭，正式音轨与成片记录均未增加",
  );
  await button("导出字幕").click();
  const exported = await download(
    page.getByRole("link", { name: "SRT", exact: true }),
    "project.srt",
  );
  assert.ok(
    exported.includes(after.revision.segments[0].target) &&
      !exported.includes("El tren"),
  );
  await button("关闭").click();
  await button("本地化成片").click();
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return v.currentSrc.endsWith("/1/ja-JP") && v.readyState >= 2;
  });
  await button("原片").click();
  pass(
    "项目转译：确实使用改写后的西语 V2，保留原片、角色、时间轴和两种语言旧稿；导出日文并切换日语样片",
  );
  await button("通过字幕审核").click();
  await button("开始配音").click();
  await page.getByLabel("合成声线").waitFor();
  page.once("dialog", (d) => d.accept());
  await button("生成全稿配音").click();
  await button("通过配音").waitFor({ timeout: 120000 });
  const takes = (await get("/localizations/" + jp.id)).takes;
  assert.equal(takes.length, 6);
  assert.ok(
    takes.every(
      (t) => t.voice.includes("ja-JP") && !t.voice.includes("eSpeak"),
    ),
  );
  for (let i = 0; i < takes.length; i++) {
    await page.locator(".cue-list .cue").nth(i).click();
    await button("通过配音").click();
    await page.locator(".take").getByText("已通过", { exact: true }).waitFor();
  }
  await button("选择音轨并合成").click();
  await button("合成审核片").click();
  let media;
  const maximum = (await get("/workspace")).lip_sync?.available ? 300 : 120;
  for (let round = 0; round < maximum; round++) {
    const snapshot = await get("/workspace");
    const failed = snapshot.jobs.find(
      (j) => j.kind === "render" && j.loc === jp.id && j.state === "failed",
    );
    assert.ok(!failed, failed?.error);
    media = snapshot.media.find(
      (m) => m.loc === jp.id && m.revision === after.revision.id,
    );
    if (media) break;
    await page.waitForTimeout(1000);
  }
  assert.ok(media, "Active revision was not rendered within " + maximum + "s");
  if (maximum === 300) {
    assert.equal(media.manifest.qc.lip_sync.segments, 6);
    assert.ok(media.manifest.qc.lip_sync.frames > 250);
  }
  assert.equal(media.revision, after.revision.id);
  const preview = page.getByLabel("日语审核片预览");
  await preview.waitFor();
  assert.ok(
    await preview.evaluate(
      (v) =>
        v.getBoundingClientRect().top >= 0 &&
        v.getBoundingClientRect().bottom <= innerHeight,
    ),
  );
  await page.waitForFunction(
    () => document.querySelector(".rb-rendered video")?.readyState >= 1,
  );
  assert.ok((await preview.getAttribute("src")).endsWith("/" + media.asset));
  await preview.evaluate((v) => {
    v.currentTime = 3;
  });
  await page.waitForFunction(
    () => document.querySelector(".rb-rendered video")?.readyState >= 2,
  );
  await page.screenshot({
    path: resolve(out, "render-result.jpg"),
    quality: 90,
  });
  const movie = await page.request.get(base + "/api/v1/assets/" + media.asset);
  assert.ok(movie.ok());
  writeFileSync(resolve(out, "converted-ja.mp4"), await movie.body());
  pass("从日语 V2 逐段生成并审核六条配音，合成 36 秒 MP4");
  await page.goto(base + "/app/#/convert");
  await button("载入西语样例").click();
  await button("翻译设置").click();
  await page.getByLabel("翻译方式").selectOption("fast");
  await button("一键翻译为日语").click();
  await page.getByLabel("第 1 段译文").fill("終電はもう出ましたか？");
  await button("保存到剧集").click();
  await button("保存并打开编辑器").click();
  await page.waitForURL("**/produce/" + jp.id);
  await page.getByRole("button", { name: "精细编辑", exact: true }).click();
  await page.waitForURL("**/studio/" + jp.id + "/text");
  await page
    .locator(".versionbar option")
    .filter({ hasText: "最新版本 · V3" })
    .waitFor({ state: "attached" });
  assert.equal(
    await page.getByLabel(/^译文/).inputValue(),
    "終電はもう出ましたか？",
  );
  const v3 = await get("/localizations/" + jp.id);
  assert.equal(v3.revision.segments[0].lang, "es");
  assert.equal(v3.revision.segments[0].target, "終電はもう出ましたか？");
  assert.equal(v3.takes.length, 0);
  assert.equal(
    (await get("/localizations/" + jp.id + "?revision=" + after.revision.id))
      .takes.length,
    6,
  );
  pass("快译改稿存为日语 V3，跳转到对应剧集，V2 及配音留存");
  await page.goto(base + "/app/#/review/" + media.id);
  await page.getByLabel("审核成片", { exact: true }).waitFor();
  await page.waitForFunction(
    () => document.querySelector(".rc-screen video")?.readyState >= 1,
  );
  await page
    .locator(".rc-screen video")
    .first()
    .evaluate((v) => {
      v.currentTime = 3;
    });
  await button("添加时间点批注").click();
  await page.getByLabel("时间点批注内容").fill("复核本句日语是否与画面对齐");
  const prompt = page.waitForEvent("dialog");
  const attempt = page.evaluate(() => {
    location.hash = "/delivery";
  });
  await (await prompt).dismiss();
  await attempt;
  assert.equal(
    await page.getByLabel("时间点批注内容").inputValue(),
    "复核本句日语是否与画面对齐",
  );
  await button("保存批注").click();
  await page
    .locator(".rc-note-list")
    .getByText("复核本句日语是否与画面对齐")
    .waitFor();
  const markAt = async (time, note, category = "comment") => {
    await page
      .locator(".rc-screen video")
      .first()
      .evaluate((v, t) => {
        v.currentTime = t;
      }, time);
    await button("添加时间点批注").click();
    await page.getByLabel("批注类别").selectOption(category);
    await page.getByLabel("时间点批注内容").fill(note);
    await button("保存批注").click();
    await page.locator(".rc-note-list").getByText(note).waitFor();
  };
  await markAt(3, "已核对首句字幕");
  await markAt(3.2, "检查呼吸声是否自然", "audio");
  await markAt(20, "复核双人对白的衔接");
  await markAt(35, "检查结尾留白");
  const markers = page.locator(".rc-markers button");
  for (const width of [1366, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await markers.first().getByText("3", { exact: true }).waitFor();
    await page.waitForFunction(
      () => document.querySelectorAll(".rc-markers button").length === 3,
    );
    assert.equal(
      await markers.evaluateAll((nodes) => {
        const rects = nodes.map((n) => n.getBoundingClientRect());
        return rects.every(
          (a, i) =>
            a.left >= 0 &&
            a.right <= innerWidth &&
            a.width >= 30 &&
            (!i || a.left > rects[i - 1].right),
        );
      }),
      true,
    );
  }
  await markers.first().click();
  await page
    .locator(".rc-marker-details")
    .getByText("检查呼吸声是否自然")
    .click();
  await page.waitForFunction(
    () =>
      Math.abs(document.querySelector(".rc-screen video").currentTime - 3.2) <
      0.03,
  );
  await page.getByRole("button", { name: /未解决问题/ }).click();
  assert.equal(await markers.count(), 1);
  await button("标记已解决").click();
  await page
    .locator(".rc-note-list")
    .getByText(/没有未解决/)
    .waitFor();
  assert.equal(await markers.count(), 0);
  await button("全部批注").click();
  await page.setViewportSize({ width: 1440, height: 900 });
  pass(
    "审核批注在窄屏下按位置合并，可精确跳转同一秒内的不同批注，未解决问题与时间轴同步",
  );
  await page.screenshot({
    path: resolve(out, "review-before.jpg"),
    quality: 93,
    fullPage: true,
  });
  await button("通过成片").click();
  await button("前往交付").waitFor();
  await page.getByRole("link", { name: "下载交付包" }).waitFor();
  await button("前往交付").click();
  const pinned = page.locator(".rc-deliveries [data-current]");
  await pinned.waitFor();
  assert.ok(page.url().endsWith("/delivery/" + media.id));
  const got = page.waitForEvent("download");
  await pinned.getByRole("link", { name: "下载交付包" }).click();
  const zip = await got;
  assert.match(zip.suggestedFilename(), /ja-JP-V\d+\.zip$/);
  await zip.saveAs(resolve(out, "delivery-ja.zip"));
  await page.setViewportSize({ width: 390, height: 844 });
  await pinned.locator("summary").click();
  assert.ok(
    (
      await pinned.getByRole("link", { name: "SRT 字幕" }).getAttribute("href")
    ).includes(after.revision.id),
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await page.screenshot({
    path: resolve(out, "delivery-mobile.jpg"),
    quality: 93,
    fullPage: true,
  });
  await pinned.getByRole("button", { name: "准备发布" }).click();
  await page.getByRole("dialog").waitFor();
  assert.equal(await page.getByLabel("已审核成片").inputValue(), media.id);
  assert.ok((await page.getByLabel("作品标题").inputValue()).length > 0);
  assert.equal((await get("/workspace")).publications.length, 0);
  await page.keyboard.press("Escape");
  await page.waitForURL("**/#/publish");
  pass(
    "V3 已创建后，审核并打包 V2 实际使用的日语字幕、音轨和成片，移动端带版本准备稿件，未发布",
  );
  assert.deepEqual(errors, []);
  writeFileSync(
    resolve(out, "checks.json"),
    JSON.stringify(
      {
        checks,
        errors,
        translation,
        voice: takes[0].voice,
        manifest: media.manifest.qc,
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.error((await page.locator("body").innerText()).slice(-1150));
  await page.screenshot({ path: resolve(out, "failed.png") });
  throw e;
} finally {
  await browser.close();
}
