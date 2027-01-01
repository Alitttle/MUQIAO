// Use a fresh organization and the actual sample clips, workspace and translation endpoint.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const base = process.env.REEL_BASE_URL;
assert.ok(
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base || "") &&
    !base.endsWith(":8716"),
  "Select a disposable QA instance.",
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/premiere");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.REEL_BROWSER ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const context = await browser.newContext({
  acceptDownloads: true,
  reducedMotion: "reduce",
  viewport: { width: 1440, height: 900 },
});
const page = await context.newPage();
page.setDefaultTimeout(14000);
const errors = [],
  passed = [],
  requests = [];
const pass = (label) => {
  passed.push(label);
  console.log("PASS", label);
};
page.on("pageerror", (err) => errors.push(err.message));
page.on("request", (r) => requests.push(new URL(r.url()).pathname));
const home = async () => {
  await page.goto(base + "/#zh");
  await page.locator(".prem-watch").waitFor();
  await page.evaluate(() => document.fonts.ready);
};
const shot = async (name) =>
  await page.screenshot({ path: resolve(out, name + ".jpg"), quality: 92 });
const loading = () =>
  page.waitForFunction(() => {
    const v = document.querySelector(".mp-film video");
    return (
      v?.readyState >= 2 && !v.paused && v.currentTime > 0 && v.currentTime < 6
    );
  });
try {
  await home();
  assert.equal(await page.locator(".mp-film video").count(), 1);
  assert.equal(
    requests.filter((k) => k.endsWith(".mp4")).length,
    0,
    "No clip downloads before a gesture",
  );
  await shot("home");
  await page.locator(".prem-watch").click();
  await loading();
  assert.equal(
    await page
      .locator(".prem-screening")
      .evaluate((el) => document.activeElement === el),
    true,
  );
  await page.waitForFunction(
    () =>
      document.querySelector(".mp-film video").getBoundingClientRect().top >= 0,
  );
  await shot("screening");
  await page.locator('.mp-film [data-locale="es-MX"]').click();
  await page.waitForFunction(() => {
    const v = document.querySelector(".mp-film video");
    return v.currentSrc.includes("es-MX") && !v.paused && v.currentTime > 0;
  });
  const actors = page.locator(".prem-portraits button");
  await actors.nth(1).click();
  await page.waitForFunction(() => {
    const a = document.querySelector("audio");
    return (
      a.currentTime >= 4 &&
      a.currentTime < 10.25 &&
      !a.paused &&
      document.querySelector(".mp-film video").paused
    );
  });
  assert.ok(
    (
      await page
        .locator(".prem-portraits figcaption span")
        .first()
        .textContent()
    ).includes("終電"),
  );
  await page.locator('.prem-cast [data-locale="pt-BR"]').click();
  await page.waitForFunction(() => document.querySelector("audio").paused);
  await actors.nth(0).click();
  await page.waitForFunction(() => {
    const a = document.querySelector("audio");
    return a.currentSrc.includes("pt-BR") && !a.paused && a.currentTime > 0.05;
  });
  await page.waitForFunction(() => document.querySelector("audio").paused);
  assert.ok(
    await page
      .locator("audio")
      .evaluate((a) => a.currentTime >= 3.95 && a.currentTime < 4.45),
    "The audition must stop before the next actor",
  );
  assert.equal(
    await page.locator(".prem-portraits [aria-pressed=true]").count(),
    0,
  );
  await actors.nth(1).click();
  await page.locator(".mp-cue-track button").nth(1).click();
  await loading();
  await page.waitForFunction(() => document.querySelector("audio").paused);
  await page.locator(".mp-film video").evaluate((v) => v.pause());
  pass("首屏按需播放、换语种续播、两位角色试听及自动停止、音画互斥");
  const script = JSON.parse(
    readFileSync(resolve("samples/script.json"), "utf8"),
  );
  const picker = page.getByRole("combobox", { name: "选择剧集" });
  const choice = page.locator(".mp-cue-track button");
  const media = page.locator(".mp-film video");
  const player = await media.elementHandle();
  for (const [i, episode] of script.entries()) {
    await picker.selectOption(String(i + 1));
    assert.equal(await choice.count(), episode.lines.length);
    await page.locator(".mp-screen button").click();
    await loading();
    await choice.nth(1).click();
    await page.waitForFunction(
      (sec) => document.querySelector(".mp-film video").currentTime >= sec,
      episode.lines[1][0] / 1000,
    );
    for (const [locale, col] of [
      ["ja-JP", 6],
      ["en-US", 3],
      ["pt-BR", 5],
      ["es-MX", 4],
    ]) {
      await page.locator('.mp-film [data-locale="' + locale + '"]').click();
      await page.waitForFunction(
        ({ name, at }) => {
          const v = document.querySelector(".mp-film video");
          return (
            v &&
            v.currentSrc.includes(name) &&
            v.readyState >= 2 &&
            !v.paused &&
            v.duration === 36 &&
            v.currentTime >= at - 0.05 &&
            v.currentTime < at + 2.5 &&
            v.videoWidth === 540 &&
            v.videoHeight === 960
          );
        },
        {
          name: "ep0" + (i + 1) + "-" + locale,
          at: episode.lines[1][0] / 1000,
        },
      );
      assert(
        await player.evaluate(
          (v) => v === document.querySelector(".mp-film video"),
        ),
        "Release old video transfers by reusing the player",
      );
      assert.deepEqual(
        await choice.locator("span").allTextContents(),
        episode.lines.map((row) => row[col]),
      );
    }
    await media.evaluate((v) => v.pause());
    await picker.scrollIntoViewIfNeeded();
    if (i === 0) await shot("episode");
    if (i === 1) await page.setViewportSize({ width: 390, height: 844 });
    if (i === 2) await shot("episode-mobile");
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await media.evaluate((v) => {
    v.currentTime = 14.7;
  });
  await page.waitForFunction(() => {
    const v = document.querySelector(".mp-film video");
    return !v.seeking && Math.abs(v.currentTime - 14.7) < 0.05;
  });
  await page.locator('.mp-film [data-locale="ja-JP"]').click();
  await page.waitForFunction(() => {
    const v = document.querySelector(".mp-film video");
    return (
      v.currentSrc.includes("ep03-ja-JP") && v.readyState >= 2 && !v.seeking
    );
  });
  assert.ok(
    await media.evaluate(
      (v) => v.paused && Math.abs(v.currentTime - 14.7) < 0.05,
    ),
    "A paused language comparison should stay at the chosen frame",
  );
  pass("暂停在对白中间从西班牙语切到日语，保持暂停和画面位置");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(".prem-watch").click();
  await loading();
  assert.equal(await picker.inputValue(), "0");
  assert.equal(await media.evaluate((v) => v.duration), 32);
  await media.evaluate((v) => v.pause());
  assert.equal(
    await page.locator(".mp-edit-sample").getAttribute("href"),
    "/app/?demo=1#/sample",
  );
  pass(
    "官网不登录观看全部三集，核对 12 条视频尺寸、时长、语种和跳转，返回横屏预告",
  );
  const zoom = page.locator(".mp-zoom");
  const height = (await zoom.boundingBox()).height;
  await page.locator(".mp-steps button").nth(2).click();
  await zoom.click();
  await page.waitForFunction(
    () => document.querySelector("dialog[open] img")?.naturalWidth > 0,
  );
  assert(
    Math.abs((await zoom.boundingBox()).height - height) < 1.5,
    "Preview button must not move under the pointer",
  );
  assert(
    await page
      .locator("dialog[open] img")
      .evaluate((img) => img.currentSrc.includes("listen-")),
  );
  await shot("workspace-preview");
  await page.keyboard.press("Escape");
  assert.equal(
    await zoom.evaluate((el) => document.activeElement === el),
    true,
  );
  const d = page.waitForEvent("download");
  await page.locator(".prem-subtitles button").click();
  const download = await d;
  assert.match(download.suggestedFilename(), /es\.srt$/);
  const source = readFileSync(await download.path(), "utf8");
  assert.match(
    source,
    /00:00:02,500 --> 00:00:05,500\n¿Todavía está aquí el último tren\?/,
  );
  assert.equal(source.match(/-->/g)?.length, 6);
  assert.ok(!requests.some((k) => k.startsWith("/api/")));
  pass("工作台大图、键盘返回、下载带原时间码的 6 句西语 SRT、无后台请求");
  await page.locator(".prem-type a[href$='#/convert']").click();
  await page.locator(".qt-load").waitFor();
  assert.equal(new URL(page.url()).hash, "#/convert");
  const workspace = async () => {
    const response = await context.request.get(base + "/api/v1/workspace");
    assert.ok(response.ok());
    return response.json();
  };
  const user = (await workspace()).user.id;
  await home();
  await page.locator(".prem-type a[href$='#/start']").click();
  await page.locator(".qs-page").waitFor();
  assert.equal(new URL(page.url()).hash, "#/start");
  await home();
  await page.locator(".prem-outro a.secondary").click();
  await page.waitForURL("**/produce/*");
  await page.getByLabel("第 1 句日语译文").waitFor();
  const data = await workspace();
  const target = data.localizations.find(
    (l) => l.id === new URL(page.url()).hash.split("/")[2],
  );
  assert.equal(data.user.id, user);
  assert.ok(
    target?.locale === "ja-JP" &&
      data.episodes.some(
        (ep) => ep.sample && ep.number === 1 && target.episode === ep.id,
      ),
    "The link opens the first episode in the same workspace",
  );
  pass("字幕、视频两条独立路径，样片入口复用同一工作区");
  await home();
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("home-mobile");
  const result = page.waitForResponse(
    (r) => r.url().endsWith("/subtitles/translate"),
    { timeout: 120000 },
  );
  await page.locator(".prem-subtitles a").click();
  const response = await result;
  assert.ok(response.ok(), String(response.status()));
  const cues = (await response.json()).segments;
  assert.equal(cues.length, 6);
  assert.ok(
    cues.every(
      (c) => /[ぁ-ゖァ-ヺ一-鿿]/.test(c.target) && source.includes(c.source),
    ),
  );
  assert.equal(cues[0].start, 2500);
  assert.equal(cues.at(-1).end, 33320);
  await page.getByLabel("第 1 段译文", { exact: true }).waitFor();
  await shot("translated-mobile");
  assert.deepEqual(errors, []);
  pass("手机首页直接试译西语对白，6 句日语均含日文且时间码保留");
} finally {
  writeFileSync(
    resolve(out, "premiere.json"),
    JSON.stringify({ passed, errors }, null, 2),
  );
  await browser.close();
}
