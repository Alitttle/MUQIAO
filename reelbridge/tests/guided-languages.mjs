// Run both paths with a new QA workspace, including real video ASR and Spanish -> Japanese MT.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
const base = process.env.REEL_BASE_URL;
assert.ok(
  /^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(base || "") &&
    !base.endsWith(":8716"),
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/guided-languages");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.REEL_BROWSER ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce",
});
const errors = [],
  passed = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(16000);
const button = (name) => page.getByRole("button", { name, exact: true });
const field = (name) => page.getByLabel(name, { exact: true });
const shot = async (name) => {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: resolve(out, name + ".jpg"),
    fullPage: !name.startsWith("language-"),
    quality: 92,
  });
};
const get = async (path) => {
  const response = await page.request.get(base + "/api/v1" + path);
  assert.ok(response.ok());
  return response.json();
};
const pass = (label) => {
  passed.push(label);
  console.log("PASS", label);
};
const width = async (w) =>
  page.setViewportSize({ width: w, height: w < 600 ? 812 : 900 });
const switchLanguage = (lang) => button("切换或翻译语言，当前" + lang).click();
async function verifyMenu(size) {
  await width(size);
  await page.waitForFunction(() =>
    document.querySelector("dialog[open] .rb-convert-button"),
  );
  const geometry = await page.locator("dialog[open]").evaluate((d) => {
    const items = Array.from(d.querySelectorAll("button,select")).filter(
      (n) => n.offsetWidth && n.offsetHeight,
    );
    const hit = items.every((n) => {
      const r = n.getBoundingClientRect();
      return n.contains(
        document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
      );
    });
    return {
      hit,
      fit:
        d.clientWidth + 1 >= d.scrollWidth &&
        document.documentElement.scrollWidth <= innerWidth + 1,
    };
  });
  await shot("language-" + size);
  assert.deepEqual(
    geometry,
    { hit: true, fit: true },
    "Language menu " + size + "px",
  );
}
try {
  await page.goto(base + "/app/?demo=1#/sample");
  const jp = field("第 1 句日语译文");
  await jp.waitFor();
  const first = await jp.inputValue();
  const originalURL = page.url();
  const original = await get("/localizations/" + originalURL.split("/").at(-1));
  assert.equal(original.episode.filename, "motion-ep1.mp4");
  assert.equal(original.episode.meta.duration, 36000);
  await switchLanguage("日语");
  await button("西班牙语").click();
  const spanish = field("第 1 句西班牙语译文");
  await spanish.waitFor();
  const es = await get("/localizations/" + page.url().split("/").at(-1));
  assert.equal(es.episode.id, original.episode.id);
  assert.equal(es.revision.segments[0].target, await spanish.inputValue());
  await spanish.fill("El tren sale mañana.");
  await switchLanguage("西班牙语");
  assert.equal(await button("一键转为日语").count(), 0);
  await button("保存当前字幕").click();
  await button("一键转为日语").waitFor();
  const saved = await get("/localizations/" + es.id);
  assert.equal(saved.revision.number, es.revision.number + 1);
  assert.equal(saved.revision.segments[0].target, "El tren sale mañana.");
  assert.equal(await field("字幕转换目标语言").inputValue(), "ja-JP");
  for (const size of [1440, 768, 390, 320]) await verifyMenu(size);
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "hidden" });
  assert.equal(await spanish.inputValue(), "El tren sale mañana.");
  await switchLanguage("西班牙语");
  const request = page.waitForResponse(
    (r) =>
      r.url().endsWith("/translate/ja-JP") && r.request().method() === "POST",
  );
  await button("一键转为日语").click();
  const accepted = await request;
  assert.equal(accepted.status(), 202);
  assert.equal(accepted.request().postDataJSON().base, original.revision.id);
  assert.equal(
    accepted.request().postDataJSON().from_revision,
    saved.revision.id,
  );
  await page.waitForURL(originalURL);
  await page.waitForFunction(
    () => document.querySelector("#guided-word-0")?.value.includes("明日"),
    null,
    { timeout: 120000 },
  );
  const translated = await get("/localizations/" + original.id);
  assert.equal(translated.revision.number, 2);
  assert.match(translated.revision.origin, /es-MX V2/);
  assert.equal(
    translated.revision.segments.length,
    saved.revision.segments.length,
  );
  for (const [i, line] of translated.revision.segments.entries()) {
    const src = saved.revision.segments[i];
    assert.deepEqual(
      [line.key, line.source, line.lang, line.speaker, line.start, line.end],
      [src.key, src.target, "es-MX", src.speaker, src.start, src.end],
    );
    assert.match(line.target, /[ぁ-ゖァ-ヺ一-鿿]/);
  }
  assert.equal(
    (
      await get(
        "/localizations/" + original.id + "?revision=" + original.revision.id,
      )
    ).revision.segments[0].target,
    first,
  );
  assert.equal(
    (await get("/localizations/" + es.id + "?revision=" + es.revision.id))
      .revision.segments[0].target,
    es.revision.segments[0].target,
  );
  assert.ok(await page.locator(".guided-next").isEnabled());
  await page.getByText("英语原声", { exact: true }).waitFor();
  const audition = page.waitForResponse(
    (r) => r.url().endsWith("/dub-preview"),
    { timeout: 90000 },
  );
  await button("试听整集日语").click();
  const reply = await audition;
  assert.equal(reply.status(), 200);
  assert.equal(reply.headers()["content-language"], "ja-JP");
  assert.deepEqual(
    reply.request().postDataJSON().segments,
    translated.revision.segments,
  );
  const dub = page.getByLabel("日语整集试配", { exact: true });
  await dub.waitFor();
  await dub.evaluate((v) => v.play());
  await page.waitForFunction(
    () => document.querySelector("dialog video")?.currentTime > 0.1,
  );
  assert.equal(await dub.evaluate((v) => v.duration), 36);
  assert.ok(await field("原片预览").evaluate((v) => v.paused));
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "detached" });
  const afterTrial = await get("/localizations/" + original.id);
  assert.equal(afterTrial.revision.review, "draft");
  assert.equal(afterTrial.takes.length, 0);
  pass(
    "英语原声与整集日语试配显示分开，确认试听读取刚转换的六句译文，关闭时仍保留草稿",
  );
  await shot("translated");
  pass(
    "语言菜单可保存西语改动，手机一键西译日，核对原文、6 句日语、时间码、角色和两种语言的旧版",
  );
  await width(1366);
  await page.goto(base + "/app/#/dashboard");
  await field("选择字幕或视频").setInputFiles("samples/motion-ep1.mp4");
  await field("目标语言").selectOption("ja-JP");
  assert.ok(await button("导入并识别对白").isDisabled());
  await page.getByRole("checkbox", { name: /我有权处理/ }).check();
  const response = page.waitForResponse((r) =>
    r.url().endsWith("/api/v1/start"),
  );
  await button("导入并识别对白").click();
  const result = await response;
  assert.equal(result.status(), 202);
  const id = (await result.json()).loc;
  await page.waitForURL("**/produce/" + id);
  await button("确认并翻译为日语").waitFor({ timeout: 120000 });
  assert.equal(await field("视频原声语言").inputValue(), "en");
  const data = await get("/localizations/" + id);
  assert.equal(data.episode.sample, false);
  assert.ok(!data.revision);
  assert.equal(data.transcript.length, 6);
  assert.equal(new Set(data.transcript.map((c) => c.speaker)).size, 2);
  await shot("confirm-original");
  await button("确认并翻译为日语").click();
  await jp.waitFor({ timeout: 120000 });
  const imported = await get("/localizations/" + id);
  assert.equal(imported.revision.review, "draft");
  assert.equal(imported.revision.segments.length, 6);
  assert.ok(
    imported.revision.segments.every((c) => /[ぁ-ゖァ-ヺ一-鿿]/.test(c.target)),
  );
  assert.equal(imported.takes.length, 0);
  assert.equal(await field("合成时保留站台雨声").count(), 0);
  await shot("imported");
  const direct = button("同步口型试播");
  const supported = (await get("/workspace")).lip_sync?.available;
  assert.equal(await direct.count(), supported ? 1 : 0);
  if (supported) {
    for (const w of [1440, 390, 320]) {
      await width(w);
      await direct.click({ trial: true });
      assert(
        await direct.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return (
            rect.x >= 0 &&
            rect.right <= innerWidth + 1 &&
            document.documentElement.scrollWidth <= innerWidth + 1
          );
        }),
      );
    }
    const beforeEdit = imported.revision.segments[0].target;
    const newLine =
      beforeEdit === "終電はもう出ましたか？"
        ? "終電はまだですか？"
        : "終電はもう出ましたか？";
    await field("第 1 句日语译文").fill(newLine);
    const requests = [];
    const observe = (r) => {
      if (r.url().endsWith("/dub-preview")) requests.push(r.postDataJSON());
    };
    page.on("request", observe);
    const response = page.waitForResponse(
      (r) => r.url().endsWith("/" + id + "/dub-preview"),
      { timeout: 300000 },
    );
    await direct.click();
    const res = await response;
    if (!res.ok()) throw Error((await res.text()).slice(0, 120));
    assert.equal(requests.length, 1);
    assert.equal(requests[0].lip_sync, true);
    assert.equal(requests[0].segments[0].target, newLine);
    assert.equal(res.headers()["content-language"], "ja-JP");
    assert(Number(res.headers()["x-lip-frames"]) > 300);
    await page.waitForFunction(
      () =>
        document.querySelector('.mq-screen [aria-label="日语整集试配"]')
          ?.readyState >= 2,
    );
    await page
      .locator("dialog .mq-screen")
      .getByRole("button", { name: "原画", exact: true })
      .click();
    await page
      .locator("dialog .mq-screen")
      .getByRole("button", { name: "同步后", exact: true })
      .click();
    assert.equal(requests.length, 1);
    page.off("request", observe);
    const controls = page.locator("dialog .mq-screen");
    const pause = controls.getByRole("button", { name: "暂停片段" });
    if (await pause.isVisible()) await pause.click();
    await controls.getByRole("slider", { name: "片段进度" }).fill("3.42");
    await page.waitForFunction(() => {
      const v = document.querySelector(
        '.mq-screen [aria-label="日语整集试配"]',
      );
      return (
        v?.readyState >= 2 &&
        !v.seeking &&
        Math.abs(v.currentTime - 3.42) < 0.05
      );
    });
    for (const w of [1440, 390]) {
      await width(w);
      await page.waitForTimeout(160);
      await page.screenshot({
        path: resolve(out, "draft-" + w + ".jpg"),
        quality: 92,
      });
    }
    await page.keyboard.press("Escape");
    assert.equal(await field("第 1 句日语译文").inputValue(), newLine);
    const unchanged = await get("/localizations/" + id);
    assert.equal(unchanged.revision.segments[0].target, beforeEdit);
    assert.equal(unchanged.takes.length, 0);
    pass(
      "上传视频后直接试播当前改稿的日语口型，无需先做普通试配，未保存的修改保留在编辑框",
    );
  }
  pass(
    "在简易制作导入 36 秒原片，自动检测 2 名说话人和 6 句英语，确认原声后生成真实日语草稿",
  );
  assert.deepEqual(errors, []);
} catch (e) {
  console.error(
    "URL",
    page.url(),
    (await page.locator("body").innerText()).slice(-740),
  );
  await shot("failure").catch(() => {});
  throw e;
} finally {
  writeFileSync(
    resolve(out, "summary.json"),
    JSON.stringify({ errors, passed }, null, 2),
  );
  await browser.close();
}
