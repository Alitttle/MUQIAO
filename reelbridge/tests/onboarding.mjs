// Test the short, first-time routes using a disposable service, real files and the real local models.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
const base = process.env.REEL_BASE_URL;
assert.ok(
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base ?? "") &&
    !base.endsWith(":8716"),
  "Use a test server on a disposable port.",
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/first-run");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.REEL_BROWSER ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  acceptDownloads: true,
  reducedMotion: "reduce",
});
const page = await ctx.newPage(),
  errors = [],
  checks = [];
page.setDefaultTimeout(14000);
page.on("pageerror", (e) => errors.push(e.message));
const button = (name) => page.getByRole("button", { name, exact: true });
const go = async (route) => {
  await page.goto(base + "/app/#/" + route);
  await page.waitForURL("**/#/" + route);
};
const get = async (path) => {
  const r = await page.request.get(base + "/api/v1" + path);
  assert.ok(r.ok(), String(r.status()));
  return r.json();
};
const pass = (msg) => {
  console.log("PASS", msg);
  checks.push(msg);
};
const shot = async (name) => {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: resolve(out, name + ".jpg"),
    fullPage: true,
    quality: 91,
  });
};
async function size(width) {
  await page.setViewportSize({ width, height: width > 1000 ? 900 : 844 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );
  });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    width,
    "overflow at " + width,
  );
}
const source = page.getByLabel("原文语言", { exact: true });
const target = page.getByLabel("翻译成", { exact: true });
const line = (i) => page.getByLabel("第 " + i + " 段译文", { exact: true });
const jp = /[ぁ-ゖァ-ヺ一-鿿]/;
const input =
  "1\r\n00:00:00,320 --> 00:00:01,900\r\nHola, ¿cómo estás?\r\n\r\n2\r\n00:00:02,100 --> 00:00:04,000\r\nGracias por tu ayuda.\r\n";
const snippet = {
  name: "prueba.es.srt",
  mimeType: "text/plain",
  buffer: Buffer.from(input),
};
const waitRevision = async (n) =>
  page
    .locator(".versionbar option")
    .filter({ hasText: "最新版本 · V" + n })
    .waitFor({ state: "attached", timeout: 120000 });
async function quickTranslate(trigger) {
  const response = page.waitForResponse(
    (res) => res.url().endsWith("/subtitles/translate"),
    { timeout: 120000 },
  );
  await trigger();
  const r = await response;
  assert.ok(r.ok(), await r.text());
  const result = await r.json();
  await line(1).waitFor();
  return result.segments;
}
async function download(name) {
  const got = page.waitForEvent("download");
  await button(name).click();
  const d = await got;
  return readFileSync(await d.path(), "utf8");
}
try {
  await page.goto(base + "/app/?demo=1#/dashboard");
  await page
    .getByRole("heading", { name: "AI 短剧出海本地化", exact: true })
    .waitFor();
  await button("切换浅色").click();
  await page.reload();
  await button("切换深色").waitFor();
  assert.equal(
    await page.locator("html").getAttribute("data-appearance"),
    "light",
  );
  assert.ok(!(await page.locator(".sidebar").isVisible()));
  await button("打开导航").click();
  await page.locator(".sidebar").waitFor();
  await button("关闭导航").click();
  await page.locator(".sidebar").waitFor({ state: "hidden" });
  await shot("desk-light");
  await button("切换深色").click();
  await shot("desk-dark");
  await button("新手指南").click();
  const guide = page.getByRole("dialog");
  await guide.getByRole("button", { name: "有一集视频" }).click();
  await guide.getByText("从对白到成片", { exact: true }).waitFor();
  await guide.getByRole("button", { name: "只有字幕" }).click();
  await guide.getByRole("button", { name: "打开字幕快译" }).click();
  await page.locator(".qt-load").waitFor();
  if (await button("翻译设置").count()) {
    await button("翻译设置").click();
    await page.getByLabel("翻译方式").selectOption("fast");
    await button("翻译设置").click();
  }
  await shot("subtitle-start");
  pass("主题记忆、侧栏开合和新手指南直达快译");
  await button("粘贴字幕或对白").click();
  await page
    .getByRole("dialog")
    .locator("textarea")
    .fill("Hola, ¿cómo estás?\nGracias por tu ayuda.");
  await button("导入对白").click();
  assert.match(
    await page.locator(".qt-file small").first().innerText(),
    /每句 3 秒/,
  );
  assert.equal(await source.inputValue(), "es");
  assert.equal(await target.inputValue(), "ja-JP");
  const lines = await quickTranslate(() => button("一键翻译为日语").click());
  assert.deepEqual(
    lines.map((c) => [c.start, c.end]),
    [
      [0, 3000],
      [3000, 6000],
    ],
  );
  assert.ok(lines.every((c) => jp.test(c.target)));
  const edited = "手伝ってくれてありがとう。";
  await line(2).fill(edited);
  await target.selectOption("pt-BR");
  await button("一键翻译为葡萄牙语").waitFor();
  await target.selectOption("ja-JP");
  assert.equal(await line(2).inputValue(), edited);
  await page.reload();
  await line(2).waitFor();
  assert.equal(await line(2).inputValue(), edited);
  await button("查找与筛选").click();
  await page.getByLabel("筛选快译对白").selectOption("edited");
  assert.equal(await page.locator(".qt-line").count(), 1);
  await line(2).fill("");
  assert.ok(await button("下载 SRT").isDisabled());
  await page.locator(".qt-attention").click();
  await page.waitForFunction(() => document.activeElement?.id === "qt-word-1");
  await line(2).fill(edited);
  await button("更多导出").click();
  await page.getByLabel("双语导出").check();
  const bilingual = await download("下载双语 SRT");
  assert.match(bilingual, /00:00:03,000 --> 00:00:06,000/);
  assert.ok(bilingual.includes(edited + "\nGracias por tu ayuda."));
  await page.getByLabel("双语导出").uncheck();
  await button("更多导出").click();
  await shot("quick-edit");
  for (const width of [320, 390, 768, 1024, 1440]) {
    await size(width);
    if (width === 390) await shot("quick-mobile");
  }
  pass("纯文本分段、西译日、跨语言和刷新保留、缺译定位、双语文件及五种宽度");
  await quickTranslate(() => button("重新翻译为日语").click());
  await button("撤销重译").click();
  assert.equal(await line(2).inputValue(), edited);
  const reverse = await quickTranslate(() =>
    button("以译文为原文，反向翻译").click(),
  );
  assert.equal(reverse[1].source, edited);
  assert.equal(await source.inputValue(), "ja");
  assert.equal(await target.inputValue(), "es-MX");
  assert.ok(reverse.some((c) => /[A-Za-zÁÉÍÓÚ]/.test(c.target)));
  await page.reload();
  await button("返回原稿").waitFor();
  page.once("dialog", (d) => d.accept());
  await button("返回原稿").click();
  assert.equal(await line(2).inputValue(), edited);
  await button("移除字幕文件").click();
  pass("重译撤销、从实际日文译稿反向翻译、保留并恢复西语原稿");
  await go("dashboard");
  const transfer = await page.evaluateHandle((raw) => {
    const data = new DataTransfer();
    data.items.add(new File([raw], "prueba.es.srt", { type: "text/plain" }));
    return data;
  }, input);
  await page
    .locator(".desk-drop")
    .dispatchEvent("drop", { dataTransfer: transfer });
  await transfer.dispose();
  await page.getByText(snippet.name, { exact: true }).waitFor();
  const translated = await quickTranslate(() =>
    button("一键翻译为日语").click(),
  );
  assert.equal(translated[0].start, 320);
  await button("保存到剧集").click();
  await button("导入新视频").click();
  await page
    .locator(".qs-pair-ready")
    .filter({ hasText: "日语译稿" })
    .waitFor();
  assert.equal(await page.locator(".qs-options").count(), 0);
  await page
    .locator(".qs-page input[type=file]")
    .setInputFiles("samples/ep1.mp4");
  await page.locator(".qs-linked").waitFor();
  assert.equal(
    await page.getByLabel("目标语言", { exact: true }).inputValue(),
    "ja-JP",
  );
  await page.getByLabel("项目名称").fill("译稿关联测试");
  await page.getByRole("checkbox").check();
  const send = page.waitForResponse((r) => r.url().endsWith("/api/v1/start"));
  await button("导入并关联译稿").click();
  const attached = await (await send).json();
  await page.getByRole("dialog").waitFor({ timeout: 30000 });
  assert.equal(
    await page.getByLabel("选择剧集").inputValue(),
    attached.episode,
  );
  await page.getByLabel("请确认视频原声语言").selectOption("en");
  await button("保存并打开编辑器").click();
  await page.waitForURL("**/produce/" + attached.loc);
  await page.getByRole("button", { name: "精细编辑", exact: true }).click();
  await page.waitForURL("**/studio/" + attached.loc + "/text");
  await waitRevision(1);
  const stored = await get("/localizations/" + attached.loc);
  assert.equal(stored.revision.segments[0].lang, "es");
  assert.equal(stored.revision.segments[0].target, translated[0].target);
  assert.equal(stored.revision.segments[0].start, 320);
  assert.equal(stored.revision.review, "draft");
  assert.equal(stored.transcript.length, 0);
  assert.equal(
    await page.evaluate(() =>
      Object.keys(sessionStorage).some((k) => k.startsWith("mq-qt-v2:")),
    ),
    false,
    "saved handoff must release the quick-translation slot",
  );
  pass(
    "工作区拖入 SRT，带译稿创建视频项目，原声与字幕语种分别保存，保留毫秒时间码",
  );
  const editor = page.getByLabel(/^译文 · /);
  await editor.fill("駅で待っています。");
  await page.keyboard.press("Alt+ArrowDown");
  assert.equal(await editor.inputValue(), translated[1].target);
  await page.keyboard.press("Alt+ArrowUp");
  assert.equal(await editor.inputValue(), "駅で待っています。");
  page.once("dialog", (d) => d.accept());
  await page.reload();
  await button("恢复草稿").click();
  assert.equal(await editor.inputValue(), "駅で待っています。");
  await page.keyboard.press("Control+s");
  await waitRevision(2);
  const latest = await get("/localizations/" + attached.loc);
  assert.equal(latest.revision.segments[0].target, "駅で待っています。");
  assert.equal(latest.revision.review, "draft");
  await page.reload();
  await waitRevision(2);
  assert.equal(await button("恢复草稿").count(), 0);
  await page.keyboard.press("Alt+Space");
  await button("暂停预览").waitFor();
  await page.keyboard.press("Alt+Space");
  await button("播放预览").waitFor();
  await button("循环当前对白").click();
  await page.getByLabel("预览倍速").selectOption("2");
  const video = page.getByLabel("原片视频预览");
  await page.waitForFunction(() => {
    const v = document.querySelector(".rb-player video");
    return v && !v.paused && v.currentTime > 1.2;
  });
  await page.waitForFunction(() => {
    const v = document.querySelector(".rb-player video");
    return v && !v.paused && v.currentTime < 1;
  });
  assert.equal(await video.evaluate((v) => v.playbackRate), 2);
  await button("静音预览").click();
  assert.ok(await video.evaluate((v) => v.muted));
  await button("暂停预览").click();
  await button("循环当前对白").click();
  await size(390);
  await button("切换剧集、语言与版本").click();
  assert.ok(await page.locator(".versionbar").isVisible());
  await button("切换剧集、语言与版本").click();
  assert.ok(!(await page.locator(".versionbar").isVisible()));
  await shot("editing-mobile");
  await size(1440);
  pass(
    "逐句快捷键、刷新手动恢复、保存为独立版本、暂停、循环、倍速、静音和手机折叠",
  );
  await go("dashboard");
  await page.getByLabel("选择字幕或视频").setInputFiles("samples/ep1.mp4");
  await page.locator(".qs-page video").waitFor();
  assert.equal(await page.getByLabel("项目名称").inputValue(), "ep1");
  assert.ok(await button("导入并识别对白").isDisabled());
  await page.getByRole("checkbox").check();
  await shot("start-with-video");
  const started = page.waitForResponse((r) =>
    r.url().endsWith("/api/v1/start"),
  );
  await button("导入并识别对白").click();
  const r = await started;
  assert.equal(r.status(), 202);
  const item = await r.json();
  await page.waitForURL("**/produce/" + item.loc);
  await page.getByRole("button", { name: "精细编辑", exact: true }).click();
  await page.waitForURL("**/studio/" + item.loc + "/text");
  await button("确认并翻译为日语").waitFor({ timeout: 90000 });
  await page.waitForFunction(
    () => document.querySelector(".inspection-body select")?.value === "en",
  );
  assert.ok(!(await get("/localizations/" + item.loc)).revision);
  await shot("recognition");
  await button("确认并翻译为日语").click();
  await waitRevision(1);
  const generated = await get("/localizations/" + item.loc);
  assert.equal(generated.revision.segments.length, 6);
  assert.ok(generated.revision.segments.every((c) => jp.test(c.target)));
  assert.equal(generated.revision.review, "draft");
  assert.equal(generated.takes.length, 0);
  await shot("generated-ja");
  pass("一集直达、素材授权、真实转录、确认并翻译日语 6 段、审核前无配音");
  await go("dashboard");
  await page.getByText("用西语样例一键译日语").waitFor();
  const example = await quickTranslate(() =>
    page.locator(".desk-trial").click(),
  );
  assert.equal(example.length, 6);
  assert.ok(example.every((c) => jp.test(c.target)));
  await shot("example");
  pass("总览直接一键西译日");
  assert.deepEqual(errors, []);
} catch (e) {
  console.error("Location", page.url(), "errors", errors);
  await shot("failure").catch(() => {});
  throw e;
} finally {
  writeFileSync(
    resolve(out, "checks.json"),
    JSON.stringify({ checks, errors }, null, 2),
  );
  await browser.close();
}
