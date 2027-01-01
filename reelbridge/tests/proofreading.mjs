import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
const base = process.env.REEL_BASE_URL;
assert.ok(
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base ?? "") &&
    !base.endsWith(":8716"),
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/proofreading");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.REEL_BROWSER ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce",
});
page.setDefaultTimeout(8500);
const checks = [],
  errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const btn = (name) => page.getByRole("button", { name, exact: true });
const label = (name) => page.getByLabel(name, { exact: true });
const line = (n) => label("第 " + n + " 段译文");
const dialog = page.getByRole("dialog");
async function testViews(name) {
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width > 500 ? 900 : 780 });
    await page.evaluate(() => document.fonts.ready);
    assert.ok(
      await dialog.evaluate(
        (d) =>
          d.scrollWidth <= d.clientWidth + 1 &&
          document.documentElement.scrollWidth <= innerWidth &&
          [...d.querySelectorAll("input,button,select")].every((el) => {
            const r = el.getBoundingClientRect();
            return r.left >= -1 && r.right <= innerWidth + 1;
          }),
      ),
      name + " overflow " + width,
    );
    if ([1440, 390].includes(width))
      await page.screenshot({
        path: resolve(out, name + "-" + width + ".jpg"),
        quality: 91,
      });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}
try {
  await page.goto(base + "/app/?demo=1#/convert");
  await btn("载入西语样例").click();
  await page.route("**/api/v1/subtitles/translate", (r) =>
    r.fulfill({ status: 503, json: { detail: "本机翻译服务暂不可用。" } }),
  );
  await btn("一键翻译为日语").click();
  await page
    .getByText(/翻译服务暂不可用/)
    .first()
    .waitFor();
  await btn("手动填写译文").click();
  await line(1).waitFor();
  assert.ok(await btn("下载 SRT").isDisabled());
  const words = [
    "次の電車ですか？",
    "We should leave now.",
    "電車は10分後です。",
    "電車に乗りましょう。",
    "時計はまだ動いている。",
    "",
  ];
  for (const [i, word] of words.entries()) await line(i + 1).fill(word);
  await page.reload();
  await line(2).waitFor();
  assert.equal(await line(3).inputValue(), words[2]);
  await btn("校对与替换").click();
  for (const kind of ["译文为空", "未检测到日文", "原文与译文的数字不同"])
    assert.ok((await dialog.innerText()).includes(kind), kind);
  await testViews("check");
  await label("按检查项筛选").selectOption("foreign");
  assert.equal(await dialog.locator(".mq-proof-item").count(), 1);
  await btn("定位第 2 段").click();
  await page.waitForFunction(() => document.activeElement?.id === "qt-word-1");
  await line(2).fill("電車はすでに出たよ。");
  await line(6).fill("聞いて。誰かが来るよ。");
  checks.push(
    "模拟翻译接口不可用，保留原文和时间轴手填，刷新恢复，筛选并定位缺句、日语中的英文和数字差异",
  );
  await btn("校对与替换").click();
  await btn("查找替换").click();
  await label("查找译文").fill("電車");
  await label("替换为").fill("列車");
  await label("替换第 3 段").uncheck();
  await testViews("replace");
  await btn("替换选中 3 段").click();
  assert.match(await line(1).inputValue(), /列車/);
  assert.equal(await line(3).inputValue(), words[2]);
  await btn("撤销替换").click();
  assert.equal(await line(1).inputValue(), words[0]);
  await btn("校对与替换").click();
  await btn("查找替换").click();
  await label("查找译文").fill(words[0]);
  assert.ok(await btn("替换选中 1 段").isDisabled());
  await label("替换为").fill("$&列車ですか？");
  await btn("替换选中 1 段").click();
  assert.equal(await line(1).inputValue(), "$&列車ですか？");
  const finished = page.waitForEvent("download");
  await btn("下载 SRT").click();
  const srt = readFileSync(await (await finished).path(), "utf8");
  assert.ok(
    srt.includes("$&amp;列車ですか？") &&
      srt.includes("00:00:02,500 --> 00:00:05,500"),
  );
  checks.push(
    "选择性替换、撤销、空行保护、特殊字符和原始毫秒时间码下载，四种宽度无越界",
  );
  const w = await (await page.request.get(base + "/api/v1/workspace")).json();
  const ep = w.episodes.find((e) => e.number === 1 && e.sample);
  const loc = w.localizations.find(
    (l) => l.episode === ep.id && l.locale === "es-MX",
  );
  const path = base + "/api/v1/localizations/" + loc.id;
  const data = await (await page.request.get(path)).json();
  const initial = data.revision.segments[0];
  await page.goto(base + "/app/#/studio/" + loc.id + "/text");
  const target = page.getByLabel(/^译文 · /);
  await target.waitFor();
  await btn("校对与替换").click();
  await btn("查找替换").click();
  await label("查找译文").fill(initial.target);
  const newText = "¿El último tren sigue aquí?";
  await label("替换为").fill(newText);
  await btn("替换选中 1 段").click();
  assert.equal(await target.inputValue(), newText);
  await btn("撤销").click();
  assert.equal(await target.inputValue(), initial.target);
  await btn("重做").click();
  await btn("保存新版本").click();
  await page
    .locator(".versionbar option")
    .filter({ hasText: "最新版本 · V2" })
    .waitFor({ state: "attached" });
  const current = await (await page.request.get(path)).json();
  assert.deepEqual(current.revision.segments[0], {
    ...initial,
    target: newText,
  });
  assert.deepEqual(
    current.revision.segments.slice(1),
    data.revision.segments.slice(1),
  );
  checks.push(
    "编辑器替换可撤销、重做，保存到 V2 仅改变所选译文，保留角色、时间码和原文",
  );
  assert.deepEqual(errors, []);
  writeFileSync(
    resolve(out, "report.json"),
    JSON.stringify({ checks, errors }, null, 2),
  );
  console.log(JSON.stringify({ checks, errors }));
} finally {
  await browser.close();
}
