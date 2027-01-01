// File pairing, translation and reference data on an isolated local service.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
const base = process.env.REEL_BASE_URL;
assert.ok(
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base || "") &&
    !base.endsWith(":8716"),
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/production-tools");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: [
    process.env.REEL_BROWSER,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/usr/bin/chromium",
  ].find((p) => p && existsSync(p)),
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce",
});
const passed = [],
  errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(15000);
const go = async (route) => {
  await page.goto(base + "/app/#/" + route);
  await page.waitForURL("**/#/" + route);
};
const button = (name) => page.getByRole("button", { name, exact: true });
const field = (name) => page.getByLabel(name, { exact: true });
const shot = async (name) =>
  page.screenshot({
    path: resolve(out, name + ".jpg"),
    fullPage: true,
    quality: 92,
  });
const pass = (s) => {
  passed.push(s);
  console.log("PASS", s);
};
const project = async (id) =>
  (await get("/workspace")).projects.find((p) => p.id === id);
async function get(path) {
  const r = await page.request.get(base + "/api/v1" + path);
  assert.ok(r.ok());
  return r.json();
}
async function size(width) {
  await page.setViewportSize({ width, height: width > 1000 ? 900 : 844 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    width,
  );
}
const video = {
  name: "末班站台.mp4",
  mimeType: "video/mp4",
  buffer: readFileSync("samples/ep1.mp4"),
};
const sub = {
  name: "第一集.es.srt",
  mimeType: "text/plain",
  buffer: Buffer.from(
    "1\n00:00:02,320 --> 00:00:04,880\n¿Dónde está la estación?\n\n2\n00:00:06,020 --> 00:00:08,230\nMuchas gracias.\n",
  ),
};
async function start(name) {
  const result = page.waitForResponse((r) => r.url().endsWith("/api/v1/start"));
  await button(name).click();
  const r = await result;
  assert.equal(r.status(), 202, await r.text());
  const data = await r.json();
  await page.waitForURL("**/produce/" + data.loc);
  await page.getByRole("button", { name: "精细编辑", exact: true }).click();
  await page.waitForURL("**/studio/" + data.loc + "/text");
  await page
    .locator(".versionbar option")
    .filter({ hasText: "最新版本 · V1" })
    .waitFor({ state: "attached", timeout: 120000 });
  return data;
}
try {
  const made = await page.request.post(base + "/api/v1/session/start", {
    headers: { "X-Reel-Request": "studio" },
    data: {},
  });
  assert.ok(made.ok());
  await go("dashboard");
  const picker = field("选择字幕或视频");
  await picker.setInputFiles([sub, sub]);
  await page
    .getByRole("alert")
    .filter({ hasText: "一集视频和一份字幕" })
    .waitFor();
  await picker.setInputFiles([sub, video]);
  await page.locator(".qs-attachment").waitFor();
  assert.equal(await field("项目名称").inputValue(), "末班站台");
  assert.equal(await field("字幕原文语言").inputValue(), "es");
  assert.equal(await field("视频原声语言").inputValue(), "");
  assert.equal(await field("目标语言").inputValue(), "ja-JP");
  const rights = page.getByRole("checkbox");
  await rights.check();
  assert.ok(await page.locator(".qs-options .primary").isDisabled());
  await button("原声也是西班牙语").click();
  assert.equal(await field("视频原声语言").inputValue(), "es");
  await field("视频原声语言").selectOption("en");
  const changeTarget = field("目标语言");
  await changeTarget.selectOption("es-MX");
  await button("导入并保存字幕").waitFor();
  await changeTarget.selectOption("ja-JP");
  await page.locator(".qs-page video").evaluate((v) => {
    v.currentTime = 4;
  });
  await page.waitForFunction(
    () => document.querySelector(".qs-page video")?.readyState >= 2,
  );
  await page.waitForTimeout(1500);
  for (const width of [320, 390, 768, 1024, 1440]) {
    await size(width);
    if ([390, 1440].includes(width)) await shot("pair-" + width);
  }
  await button("移除随片字幕").click();
  assert.ok(!(await rights.isChecked()));
  const file = field("随视频导入字幕文件");
  await file.setInputFiles({ ...sub, buffer: Buffer.from("invalid") });
  await page.locator(".qs-page [role=alert]").waitFor();
  assert.equal(await field("项目名称").inputValue(), "末班站台");
  await file.setInputFiles({
    ...sub,
    buffer: Buffer.from("1\n00:00:05,001 --> 00:01:39,500\nHola.\n"),
  });
  await page.getByText(/字幕的结束时间超过视频/).waitFor();
  await button("移除随片字幕").click();
  await file.setInputFiles(sub);
  await field("视频原声语言").selectOption("en");
  await rights.check();
  page.once("dialog", (d) => d.dismiss());
  await button("只翻译字幕文件").click();
  await page.waitForURL("**/#/start");
  assert.equal(await field("视频原声语言").inputValue(), "en");
  pass(
    "双文件顺序自动区分、同语种免翻、语言确认、五种宽度、错误文件与超时长校验、取消离开保留输入",
  );
  const selected = await start("导入并翻译为日语");
  const snapshot = await get("/localizations/" + selected.loc);
  const lines = snapshot.revision.segments;
  assert.equal(snapshot.episode.source, "en");
  assert.equal(snapshot.revision.language, "en");
  assert.deepEqual(
    lines.map((c) => [c.lang, c.start, c.end]),
    [
      ["es", 2320, 4880],
      ["es", 6020, 8230],
    ],
  );
  assert.ok(lines.every((c) => /[ぁ-ヺ一-鿿]/.test(c.target)));
  const workspace = await get("/workspace");
  assert.deepEqual(
    workspace.jobs
      .filter((j) => j.episode === selected.episode)
      .map((j) => j.kind)
      .sort(),
    ["inspect", "translate"],
  );
  assert.equal(snapshot.revision.review, "draft");
  await shot("paired-japanese");
  pass("英语原声、外部西语字幕直接译成日语，不重复转录，保留时间码和待审状态");
  await go("glossary");
  await button("添加术语").click();
  await field("术语1的原文").fill("Estación Central");
  await field("术语1的译法").fill("中央駅");
  await field("术语1的适用市场").selectOption("ja-JP");
  await button("按行编辑").click();
  const raw = page.locator(".mq-reference textarea");
  assert.equal(await raw.inputValue(), "ja-JP | Estación Central = 中央駅");
  await raw.fill("保留原来的特殊写法");
  await button("表格编辑").click();
  await page.locator(".mq-reference [role=alert]").waitFor();
  assert.equal(await raw.inputValue(), "保留原来的特殊写法");
  await raw.fill("* | Lin = 林\nja-JP | Estación Central = 中央駅");
  await button("表格编辑").click();
  await button("删除术语1").click();
  await button("保存到项目").click();
  await page
    .getByText(/译法已保存/)
    .first()
    .waitFor();
  assert.equal(
    (await project(selected.project)).glossary,
    "ja-JP | Estación Central = 中央駅",
  );
  await shot("glossary");
  await button("添加术语").click();
  await field("术语2的原文").fill("estación central");
  await field("术语2的译法").fill("本駅");
  await button("保存到项目").click();
  await page
    .getByRole("alert")
    .filter({ hasText: "同一市场重复设置" })
    .waitFor();
  await button("删除术语2").click();
  await field("术语1的译法").fill("中央駅舎");
  const foreign = await page.request.patch(
    base + "/api/v1/projects/" + selected.project + "/references",
    {
      headers: { "X-Reel-Request": "studio" },
      data: { glossary: "ja-JP | Estación Central = 中央ターミナル" },
    },
  );
  assert.ok(foreign.ok());
  await button("保存到项目").click();
  await page.getByText("其他窗口更新了项目设置", { exact: true }).waitFor();
  assert.equal(await field("术语1的译法").inputValue(), "中央駅舎");
  assert.equal(
    (await project(selected.project)).glossary,
    "ja-JP | Estación Central = 中央ターミナル",
  );
  await button("继续编辑我的版本").click();
  const resolved = page.waitForResponse(
    (r) => r.url().endsWith("/references") && r.ok(),
  );
  await button("保存到项目").click();
  await resolved;
  await button("保存到项目").waitFor();
  assert.equal(
    (await project(selected.project)).glossary,
    "ja-JP | Estación Central = 中央駅舎",
  );
  await page.waitForFunction(
    () => !document.querySelector(".mq-ref-panel button.primary").disabled,
  );
  pass(
    "同一市场重复设置提示，另一窗口更新时展示最新内容，当前输入与远端值都保留到明确处理",
  );
  await go("voices");
  await button("添加角色").click();
  await field("角色1的名字").fill("林夏");
  await field("角色1的声线").selectOption("B");
  await button("添加角色").click();
  await field("角色2的名字").fill("林夏");
  await button("保存到项目").click();
  await page.getByRole("alert").filter({ hasText: "多个声线设置" }).waitFor();
  await field("角色2的名字").fill("周叔");
  await size(320);
  await size(390);
  await button("保存到项目").click();
  await page
    .getByText(/角色声线已保存/)
    .first()
    .waitFor();
  await shot("voice-settings-mobile");
  await size(1440);
  assert.deepEqual((await project(selected.project)).voices, {
    林夏: "B",
    周叔: "A",
  });
  assert.deepEqual(
    (await get("/localizations/" + selected.loc)).revision.segments,
    lines,
  );
  pass(
    "术语表格与按行编辑可互换，不丢失自定义原文，角色重复提醒与修正保存，已存字幕不被改写",
  );
  await go("convert");
  await field("选择字幕文件").setInputFiles(sub);
  await button("一键翻译为日语").click();
  await field("第 1 段译文").waitFor({ timeout: 120000 });
  const firstLine = field("第 1 段译文"),
    secondLine = field("第 2 段译文");
  const manual = "本当にありがとうございます。";
  await secondLine.fill(manual);
  await firstLine.fill("Thank you!");
  assert.ok(await button("下载 SRT").isDisabled());
  await button("查找与筛选").click();
  await field("筛选快译对白").selectOption("review");
  assert.equal(await page.locator(".qt-line").count(), 1);
  await firstLine.fill("");
  await firstLine.pressSequentially("東京駅で待ちます。");
  assert.equal(await firstLine.inputValue(), "東京駅で待ちます。");
  await field("筛选快译对白").selectOption("all");
  await firstLine.fill("Good morning.");
  if (await button("翻译设置").count()) {
    await button("翻译设置").click();
    await field("翻译方式").selectOption("auto");
  }
  await button("重译第 1 段").click();
  const modal = page.getByRole("dialog");
  await modal
    .getByText("候选译文", { exact: true })
    .waitFor({ timeout: 90000 });
  await size(320);
  assert.equal(
    await modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
  );
  await shot("line-mobile");
  await modal.getByRole("button", { name: "返回", exact: true }).click();
  assert.equal(await firstLine.inputValue(), "Good morning.");
  await size(1440);
  const only = page.waitForResponse(
    (r) => r.url().endsWith("/subtitles/translate"),
    { timeout: 120000 },
  );
  await button("重译第 1 段").click();
  const proposed = await only;
  assert.equal(proposed.request().postDataJSON().translation_mode, "fast");
  assert.equal(proposed.request().postDataJSON().segments.length, 1);
  await button("采用译文").click();
  assert.equal(
    await firstLine.inputValue(),
    (await proposed.json()).segments[0].target,
  );
  assert.equal(await secondLine.inputValue(), manual);
  assert.ok(await button("下载 SRT").isEnabled());
  pass(
    "短英文混入日语会提示，修正时筛选行保持焦点，单句重译可取消或接受，其他手改译文不变",
  );
  await firstLine.fill("駅はどこですか？");
  await button("保存到剧集").click();
  await button("导入新视频").click();
  await field("选择原片").setInputFiles(video);
  await field("视频原声语言").selectOption("en");
  await rights.check();
  const other = await start("导入并保存字幕");
  const imported = await get("/localizations/" + other.loc);
  assert.equal(imported.revision.segments[0].target, "駅はどこですか？");
  assert.equal(imported.revision.segments[0].lang, "es");
  assert.equal(imported.revision.language, "en");
  assert.equal(imported.revision.review, "draft");
  assert.deepEqual(
    (await get("/workspace")).jobs
      .filter((j) => j.episode === other.episode)
      .map((j) => j.kind),
    ["inspect"],
  );
  pass("手动修改的快译译稿随视频直接保存，跳过二次转录或重译");
  const editor = page.getByLabel(/^译文 · /);
  await editor.fill("Hello");
  await page
    .getByText(/第 1 段未检测到日文/)
    .first()
    .waitFor();
  const provision = page.waitForResponse(
    (r) => r.url().endsWith("/subtitles/translate"),
    { timeout: 120000 },
  );
  await button("重译第 1 段").click();
  const response = await provision;
  assert.equal(response.request().postDataJSON().project, other.project);
  await modal.getByText("候选译文", { exact: true }).waitFor();
  await shot("one-line");
  await button("采用译文").click();
  assert.equal(
    await editor.inputValue(),
    (await response.json()).segments[0].target,
  );
  assert.equal(
    (await get("/localizations/" + other.loc)).revision.segments[0].target,
    "駅はどこですか？",
  );
  await button("保存新版本").click();
  await page
    .locator(".versionbar option")
    .filter({ hasText: "最新版本 · V2" })
    .waitFor({ state: "attached" });
  assert.equal(
    (await get("/localizations/" + other.loc)).revision.segments[1].target,
    manual,
  );
  pass("工作台重译使用所属项目，先修改草稿，保存新版本后写入");
  await page.addInitScript(() => {
    for (const key of ["localStorage", "sessionStorage"])
      Object.defineProperty(window, key, {
        get: () => {
          throw new DOMException("Storage unavailable", "SecurityError");
        },
      });
  });
  await page.reload();
  await page.locator(".editor-grid").waitFor();
  await go("dashboard");
  await button("切换浅色").click();
  await go("convert");
  await field("选择字幕文件").setInputFiles(sub);
  await page.getByText(sub.name, { exact: true }).waitFor();
  await page.locator(".qt-bar").waitFor();
  await shot("storage-blocked");
  pass("浏览器禁用本地和会话存储时，工作区、配色和字幕文件仍可操作");
  assert.deepEqual(errors, []);
} catch (e) {
  await shot("failure");
  console.error((await page.locator("body").innerText()).slice(-470), errors);
  throw e;
} finally {
  writeFileSync(
    resolve(out, "tools.json"),
    JSON.stringify({ passed, errors }, null, 2),
  );
  await browser.close();
}
