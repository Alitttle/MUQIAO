import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
const base = process.env.REEL_BASE_URL;
assert.ok(
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base || "") &&
    !base.endsWith(":8716"),
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/subtitle-import");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: [
    process.env.REEL_BROWSER,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/usr/bin/chromium",
  ].find((path) => path && existsSync(path)),
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce",
});
const checks = [],
  errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(9000);
const dialog = page.getByRole("dialog");
const button = (name) => page.getByRole("button", { name, exact: true });
const field = (name) =>
  ["文件编码", "文件原文语言"].includes(name)
    ? dialog.getByRole("combobox", { name, exact: true })
    : page.getByLabel(name, { exact: true });
const go = (route) => page.goto(base + "/app/#/" + route);
const file = (name, buffer) => ({
  name,
  mimeType: "text/plain",
  buffer: Buffer.from(buffer),
});
const first = "1\n00:00:02,125 --> 00:00:03,155\n";
const sample =
  first +
  "¿Dónde está el tren?\n2\n00:00:03,155-->00:00:04,456\nEn la estación.\n";
const legacy = file("andén.es.srt", Buffer.from(sample, "latin1"));
const choose = (data) => field("选择字幕文件").setInputFiles(data);
const shot = (name) =>
  page.screenshot({ path: resolve(out, name + ".jpg"), quality: 88 });
const get = async (path) =>
  (await page.request.get(base + "/api/v1" + path)).json();
try {
  const boot = await page.request.post(base + "/api/v1/session/start", {
    headers: { "X-Reel-Request": "studio" },
  });
  assert.ok(boot.ok());
  await go("convert");
  const rows = page.locator(".qt-line .qt-original p");
  await choose(legacy);
  assert.equal(await field("文件编码").inputValue(), "windows-1252");
  assert.equal(await field("文件原文语言").inputValue(), "es");
  await dialog.getByText("¿Dónde está el tren?").waitFor();
  await shot("western");
  await field("文件编码").selectOption("utf-8");
  assert.equal(await button("确认导入").isDisabled(), true);
  await field("文件编码").selectOption("windows-1252");
  await button("确认导入").click();
  await rows.first().waitFor();
  assert.deepEqual(await rows.allTextContents(), [
    "¿Dónde está el tren?",
    "En la estación.",
  ]);
  assert.match(
    await page.locator(".qt-original small").last().textContent(),
    /00:00:03\.155.*00:00:04\.456/,
  );
  await choose(
    file(
      "second.es.srt",
      first + "Una línea.\n42\n00:00:04,150 --> 00:00:06,245\nHola.",
    ),
  );
  await page.getByRole("alert").filter({ hasText: "空行" }).waitFor();
  assert.equal(await rows.count(), 2);
  checks.push(
    "Windows 西语预览、编码切换和输入保护，缺少空行的连续编号正确分段，数字对白不误删",
  );
  for (const [code, hex, encoding, word] of [
    [
      "ja",
      "82b182f182c982bf82cd8141897782cd82c782b182c582b782a98148",
      "shift_jis",
      "こんにちは、駅はどこですか？",
    ],
    ["zh", "b3b5d5bebbb9d3d0c8cbc2f0a3bf", "gb18030", "车站还有人吗？"],
  ]) {
    const raw = Buffer.concat([Buffer.from(first), Buffer.from(hex, "hex")]);
    await choose(file("ep1." + code + ".srt", raw));
    assert.equal(await field("文件编码").inputValue(), encoding);
    await dialog.getByText(word).waitFor();
    await button("确认导入").click();
    await page.locator(".qt-original p").filter({ hasText: word }).waitFor();
    assert.equal(await field("原文语言").inputValue(), code);
  }
  await page.setViewportSize({ width: 320, height: 780 });
  await choose(legacy);
  await dialog.waitFor();
  assert.ok(
    await dialog.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth + 1 &&
        document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  await shot("mobile");
  await button("取消").click();
  assert.equal(await rows.first().textContent(), "车站还有人吗？");
  for (const end of ["le", "be"]) {
    const raw = Buffer.from(
      "\ufeff" + first + "Bonjour le monde !\nDeuxième ligne.",
      "utf16le",
    );
    await choose(file(end + ".fr.srt", end === "le" ? raw : raw.swap16()));
    assert.equal(await field("文件编码").inputValue(), "utf-16" + end);
    await button("确认导入").click();
    assert.equal(
      await rows.first().textContent(),
      "Bonjour le monde !\nDeuxième ligne.",
    );
  }
  checks.push(
    "日语 Shift JIS、中文 GB18030、UTF-16 LE 和 BE 均能预览，手机取消后保留原稿",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await choose(
    file(
      "j.vtt",
      "WEBVTT\n\nNOTE ignored\n\n00:01.000 --> 00:03.000 align:start\n<v 林夏>こんにちは！\n\n00:04.500 --> 00:05.990\n<b>またね</b>",
    ),
  );
  await page.getByText("またね", { exact: true }).waitFor();
  assert.deepEqual(await rows.allTextContents(), ["こんにちは！", "またね"]);
  await choose(
    file(
      "broken.vtt",
      "WEBVTT\n\n00:01.000 --> 00:03.000\nOne\n00:04.500 --> 00:05.990\nTwo",
    ),
  );
  await page
    .getByRole("alert")
    .filter({ hasText: "VTT 字幕间留一个空行" })
    .waitFor();
  assert.equal(await rows.count(), 2);
  checks.push("VTT 对白与注释、字体标签分开读取，损坏的 VTT 有明确提示");
  await go("dashboard");
  await field("选择字幕或视频").setInputFiles([
    legacy,
    {
      name: "train.mp4",
      mimeType: "video/mp4",
      buffer: readFileSync("samples/ep1.mp4"),
    },
  ]);
  await button("确认导入").click();
  await page.locator(".qs-attachment").waitFor();
  assert.equal(await field("字幕原文语言").inputValue(), "es");
  await field("视频原声语言").selectOption("en");
  assert.equal(await field("字幕原文语言").inputValue(), "es");
  checks.push("视频与非 UTF-8 字幕一起拖入，字幕和原声可选择不同语言");
  page.once("dialog", (d) => d.accept());
  const w = await get("/workspace");
  const ep = w.episodes.find((e) => e.sample && e.number === 1);
  const loc = w.localizations.find(
    (l) => l.episode === ep.id && l.locale === "ja-JP",
  );
  const path = "/localizations/" + loc.id;
  await go("studio/" + loc.id + "/text");
  const target = page.getByLabel(/^译文 · /);
  const before = await target.inputValue();
  const picker = field("导入原文字幕文件");
  await button("字幕工具").click();
  const [fileDialog] = await Promise.all([
    page.waitForEvent("filechooser"),
    button("导入 SRT / VTT").click(),
  ]);
  await fileDialog.setFiles(file("revised.es.srt", sample));
  assert.equal(await field("文件原文语言").inputValue(), "es");
  await shot("editor-preview");
  await button("载入编辑区").click();
  assert.equal(
    await page.getByLabel(/^原文 · /).inputValue(),
    "¿Dónde está el tren?",
  );
  assert.equal(await target.inputValue(), "");
  await button("撤销").click();
  assert.equal(await target.inputValue(), before);
  await button("重做").click();
  await picker.setInputFiles(
    file(
      "overlap.es.srt",
      first + "Hola.\n\n2\n00:00:02,999 --> 00:00:05,123\nBuenas.",
    ),
  );
  await page
    .getByText(/第 2 段与上一段时间重叠/)
    .first()
    .waitFor();
  assert.equal(
    await page.getByLabel(/^原文 · /).inputValue(),
    "¿Dónde está el tren?",
  );
  const persisted = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && r.url().endsWith(path + "/revisions"),
  );
  await button("保存新版本").click();
  assert.equal((await persisted).status(), 201);
  const result = await get(path);
  assert.equal(result.episode.source, ep.source);
  assert.equal(result.revision.language, ep.source);
  assert.deepEqual(
    result.revision.segments.map((c) => [c.start, c.end, c.lang]),
    [
      [2125, 3155, "es"],
      [3155, 4456, "es"],
    ],
  );
  checks.push(
    "日语项目导入西语原文，能撤销、重做和定位重叠错误，保存后英语原声不变，毫秒时间与西语标记完整",
  );
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ checks, errors }));
  writeFileSync(
    resolve(out, "imports.json"),
    JSON.stringify({ checks, errors }, null, 2),
  );
} catch (e) {
  console.log(JSON.stringify({ checks, errors }));
  await shot("failure").catch(() => {});
  throw e;
} finally {
  await browser.close();
}
