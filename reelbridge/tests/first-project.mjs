// Fresh project path. Exercises the real uploader, Whisper and both translation jobs.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
const base = process.env.REEL_BASE_URL;
assert.ok(
  base &&
    /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base) &&
    !base.endsWith(":8716"),
  "Use an isolated server with a media worker.",
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/first-project");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: [
    process.env.REEL_BROWSER,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].find((v) => v && existsSync(v)),
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(45000);
const errors = [],
  checks = [];
const button = (name) => page.getByRole("button", { name, exact: true });
const get = async (path) => {
  const res = await page.request.get(base + "/api/v1" + path);
  assert.ok(res.ok(), path);
  return res.json();
};
const pass = (t) => {
  checks.push(t);
  console.log("PASS", t);
};
const shot = async (name) =>
  page.screenshot({
    path: resolve(out, name + ".jpg"),
    quality: 90,
    fullPage: true,
  });
page.on("pageerror", (e) => errors.push(e.message));
async function waitForVersion() {
  await page
    .locator(".versionbar option")
    .filter({ hasText: "最新版本 · V1" })
    .waitFor({ state: "attached", timeout: 120000 });
}
try {
  await page.goto(base + "/app/?demo=1#/projects");
  await button("新建项目").click();
  await page.getByLabel("项目名称").fill("第一部作品");
  assert.equal(
    await page.getByRole("dialog").locator("input:checked").count(),
    1,
  );
  await button("创建项目").click();
  await page.getByRole("dialog", { name: "上传剧集" }).waitFor();
  await page
    .getByLabel("选择剧集文件")
    .setInputFiles(resolve("samples/ep1.mp4"));
  await page.getByRole("checkbox", { name: /我有权处理/ }).check();
  await page.getByRole("button", { name: /上传并检测/ }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: /ep1 墨西哥/ }).click();
  await page.locator(".rb-prepare").waitFor();
  await page.waitForFunction(() =>
    document.querySelector(".inspection-body")?.innerText.includes("h264"),
  );
  await shot("prepare");
  pass("仅选墨西哥创建项目，自动打开上传并检测 90 秒英语原片");
  await button("识别语言并转录").click();
  await page.getByLabel(/^译文/).waitFor({ timeout: 100000 });
  assert.equal(
    await page.locator(".inspection-body select").inputValue(),
    "en",
  );
  assert.ok(await button("机器翻译全稿").isDisabled());
  await shot("transcribed");
  await button("确认源语言").click();
  await page.waitForFunction(
    () => !document.querySelector(".rb-tools .primary")?.disabled,
  );
  const esId = await page.getByLabel("目标市场版本").inputValue();
  const src = await get("/localizations/" + esId);
  assert.equal(src.transcript.length, 6);
  assert.ok(
    src.transcript.every(
      (c, i, lines) =>
        c.end - c.start > 0 &&
        c.end - c.start < 7000 &&
        (!i || c.start > lines[i - 1].end),
    ),
    "Lines must not occupy the long silent gaps of ep1",
  );
  assert.ok(!src.revision);
  pass(
    "自动识别原声为英语，确认语言前禁止提交翻译，共 " +
      src.transcript.length +
      " 段",
  );
  await button("机器翻译全稿").click();
  await waitForVersion();
  const es = await get("/localizations/" + esId);
  assert.ok(
    es.revision.segments.every((c) => c.target.trim() && c.lang === "en"),
  );
  assert.ok(es.revision.segments.some((c) => c.target !== c.source));
  await shot("spanish");
  pass("根据转录结果生成西语 V1 草稿");
  const submit = page.waitForResponse((r) =>
    r.url().endsWith("/translate/ja-JP"),
  );
  await button("新增并翻译为日语").click();
  const res = await submit;
  assert.equal(res.status(), 202, await res.text());
  const jpId = (await res.json()).loc;
  assert.ok(jpId && esId !== jpId);
  await page.waitForURL("**/studio/" + jpId + "/text");
  await waitForVersion();
  const jp = await get("/localizations/" + jpId);
  assert.equal(jp.revision.segments.length, es.revision.segments.length);
  assert.equal(await page.getByLabel("目标市场版本").inputValue(), jpId);
  for (const [i, c] of jp.revision.segments.entries()) {
    const s = es.revision.segments[i];
    assert.deepEqual(
      [c.lang, c.source, c.start, c.end, c.key, c.speaker],
      ["es-MX", s.target, s.start, s.end, s.key, s.speaker],
    );
    assert.match(c.target, /[ぁ-ゖァ-ヺ一-鿿]/);
  }
  assert.equal(
    (await get("/localizations/" + esId)).revision.id,
    es.revision.id,
  );
  await shot("japanese");
  pass("一键新增日本市场，逐句使用西语译文，保留角色和时间码，西语版本未改动");
  assert.deepEqual(errors, []);
  writeFileSync(
    resolve(out, "result.json"),
    JSON.stringify(
      {
        checks,
        errors,
        transcript: src.transcript,
        es: es.revision.segments,
        ja: jp.revision.segments,
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.error((await page.locator("body").innerText()).slice(-1500));
  await shot("failed");
  throw e;
} finally {
  await browser.close();
}
