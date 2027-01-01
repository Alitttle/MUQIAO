import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
const base = process.env.REEL_BASE_URL;
assert.ok(/^http:\/\/(?:127\.0\.0\.1|localhost):[0-9]+$/.test(base || ""));
const output = resolve(process.env.REEL_UI_EVIDENCE || ".qa/mei");
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.REEL_BROWSER ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const page = await browser.newPage({ reducedMotion: "reduce" });
page.setDefaultTimeout(6000);
const source = readFileSync("public/voice-credits.txt");
const normalize = (s) =>
  s
    .replace(/#/g, "")
    .replace(/^\s*(?:-{10,}|[*-]\s+)/gm, "")
    .replace(/\s+/g, " ")
    .trim();
const original = normalize(source.toString());
const errors = [],
  checks = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("response", (r) => {
  if (r.status() >= 400) errors.push([r.url().slice(0, 80), r.status()]);
});
await page.addInitScript(() => {
  // Don't touch the machine's clipboard. Test the value and the permission fallback.
  Object.defineProperty(navigator, "clipboard", {
    value: {
      writeText: async (value) => {
        if (window.testRefuse) throw new Error("not allowed");
        window.testValue = value;
      },
    },
  });
});
async function snap(file, fullPage = true) {
  await page.screenshot({
    path: resolve(output, file + ".jpg"),
    fullPage,
    quality: 90,
  });
}
async function openNotice() {
  await page.getByRole("heading", { name: "日语声线授权说明" }).waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
  assert.equal(await page.locator("#original article").isVisible(), false);
  assert.ok(
    !(await page.locator("body").innerText()).includes("Some rights reserved"),
  );
  assert.ok(
    await page.evaluate(() =>
      [...document.images].every((i) => i.naturalWidth > 0),
    ),
  );
}
async function viewTest() {
  assert.deepEqual(
    await page.evaluate(() => {
      const e = [];
      if (document.documentElement.scrollWidth > innerWidth + 1)
        e.push(["overflow", innerWidth, document.documentElement.scrollWidth]);
      for (const el of document.querySelectorAll(
        "button,summary,a,dd,p,li,h1,h2,h3",
      )) {
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        if (r.left < -0.5 || r.right > innerWidth + 0.5)
          e.push(["outside", el.innerText.slice(0, 26)]);
        if (
          el.matches("button,summary,.download") &&
          r.top >= 0 &&
          r.bottom <= innerHeight
        ) {
          const hit = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          if (!el.contains(hit)) e.push(["covered", el.innerText]);
        }
      }
      return e;
    }),
    [],
  );
}
async function expand() {
  const toggle = page.locator("#original summary");
  await toggle.focus();
  await toggle.press("Enter");
  await page.locator("#original article").waitFor();
  assert.equal(
    normalize(await page.locator("#original article").innerText()),
    original,
  );
  await viewTest();
  await toggle.press("Space");
  await page.locator("#original article").waitFor({ state: "hidden" });
}
async function listen() {
  await page.locator("#play").click();
  await page.waitForFunction(
    () => document.querySelector("audio").currentTime > 0.1,
  );
  await page.locator("#play").click();
  assert.ok(await page.locator("audio").evaluate((a) => a.paused));
  await page.locator("#play").click();
  await page.waitForFunction(
    () =>
      document.querySelector("audio").paused &&
      document.querySelector("audio").currentTime < 0.05,
  );
  assert.equal(await page.locator("#play-error").isVisible(), false);
}
async function download() {
  const got = page.waitForEvent("download");
  await page.locator(".download").click();
  const dl = await got;
  assert.deepEqual(readFileSync(await dl.path()), source);
}
try {
  for (const lang of ["zh", "en", "es-MX", "pt-BR", "ja-JP"]) {
    await page.goto(base + "/#" + lang);
    await page.waitForFunction(
      (l) => document.querySelector(".mp-legal select")?.value === l,
      lang,
    );
    assert.equal(
      await page.locator('footer a[href="/voice-credits.html"]').count(),
      1,
    );
    assert.equal(await page.locator('a[href*="voice-credits.txt"]').count(), 0);
  }
  await page.goto(base + "/#zh");
  await page
    .getByRole("link", { name: "日语声线授权说明", exact: true })
    .click();
  await page.waitForURL("**/voice-credits.html");
  await openNotice();
  await page.locator(".return").click();
  await page.waitForURL("**/#zh");
  await page.goto(base + "/voice-credits.txt");
  await page.waitForURL("**/voice-credits.html");
  assert.deepEqual(
    await (await page.request.get(base + "/voice-credits.txt")).body(),
    source,
  );
  checks.push("官网五语入口、返回上一页、浏览器旧 TXT 书签和直接读取原始文件");
  for (const width of [1440, 1024, 768, 600, 390, 320]) {
    await page.setViewportSize({ width, height: width > 600 ? 900 : 820 });
    await page.goto(base + "/voice-credits.html");
    await openNotice();
    await viewTest();
    await snap("notice-" + width);
    await page.locator(".extra summary").click();
    await expand();
    if (width === 390 || width === 1440) {
      await page.locator("#original summary").click();
      await snap("details-" + width);
    }
    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
    await viewTest();
  }
  checks.push("六个宽度及两倍字号，键盘展开英文与原授权逐词核对");
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(base + "/voice-credits.html");
  await page.locator("#copy").click();
  assert.match(
    await page.evaluate(() => window.testValue),
    /MMDAgent[\s\S]+Nagoya Institute[\s\S]+creativecommons.org\/licenses\/by\/3.0/,
  );
  await page.evaluate(() => {
    window.testRefuse = true;
  });
  await page.locator("#copy").click();
  await page.locator("#credit").waitFor();
  assert.ok(
    await page
      .locator("#credit")
      .evaluate(
        (t) => t.selectionEnd === t.value.length && t.selectionStart === 0,
      ),
  );
  await download();
  await listen();
  checks.push(
    "复制署名、剪贴板被拒时手动复制、下载原文逐字节一致、播放暂停与自然结束",
  );
  for (const folder of ["幕桥体验升级", "幕桥重构验收"]) {
    const path = resolve("../outputs", folder, "voice-credits.html");
    if (!existsSync(path)) continue;
    await page.goto(pathToFileURL(path).href);
    await openNotice();
    await expand();
    await download();
    await listen();
    assert.ok(
      await page
        .locator(".return")
        .evaluate(
          (a) => a.href.startsWith("file:") && a.href.endsWith(".html"),
        ),
    );
    checks.push(folder + " 离线授权页");
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    resolve(output, "notice.json"),
    JSON.stringify({ checks, errors }, null, 2),
  );
  console.log({ checks, errors });
} finally {
  await browser.close();
}
