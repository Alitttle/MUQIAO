import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL;
assert.ok(base, "请指定隔离服务 REEL_BASE_URL。");
const out = resolve(
  process.env.REEL_UI_EVIDENCE || ".qa/muqiao-product/customer",
);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.REEL_BROWSER ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(base + "/#/projects");
  await page.waitForURL("**/app/#/projects");
  assert.equal(
    (await ctx.request.get(base + "/api/v1/workspace")).status(),
    401,
  );
  await page.getByRole("button", { name: "开始样片演示" }).click();
  await page
    .getByRole("heading", { name: "项目工作台", exact: true })
    .waitFor();
  await page
    .locator("details.mq-project-team > summary")
    .filter({ hasText: "项目成员" })
    .click();
  await page.getByLabel("项目职责").selectOption("译审");
  await page.getByRole("button", { name: "保存分工" }).click();
  await page.getByRole("button", { name: "移除", exact: true }).waitFor();
  await page.goto(base + "/app/#/assets");
  await page.getByLabel("素材类别").selectOption("script");
  await page.getByLabel("选择文件", { exact: true }).setInputFiles({
    name: "片尾剧本.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("第一稿"),
  });
  await page.getByRole("button", { name: "上传素材", exact: true }).click();
  const summary = page
    .locator(".mq-resources summary")
    .filter({ hasText: "片尾剧本.txt" });
  await summary.first().click();
  await page.getByText("第一稿", { exact: true }).waitFor();
  await page
    .getByLabel("保存位置")
    .selectOption({ label: "片尾剧本.txt · V2" });
  await page.getByLabel("选择文件", { exact: true }).setInputFiles({
    name: "片尾剧本.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("第二稿"),
  });
  await page.getByRole("button", { name: "上传素材", exact: true }).click();
  await summary.filter({ hasText: "V2" }).click();
  await page.getByText("第二稿", { exact: true }).waitFor();
  const data = await (await ctx.request.get(base + "/api/v1/workspace")).json();
  const loc = data.localizations.find((l) => l.locale === "es-MX");
  const layouts = [];
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of [
      "dashboard",
      "projects",
      "assets",
      "studio/" + loc.id + "/text",
    ]) {
      await page.goto(base + "/app/#/" + route);
      await page.locator("main h1").waitFor();
      if (route.startsWith("studio")) await page.getByLabel(/^译文/).waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
        route + " " + width,
      );
      if (route.startsWith("studio") && width === 1440) {
        const rect = await page.evaluate(() =>
          Object.fromEntries(
            [".rb-rail", ".edit-panel", ".rb-monitor", ".rb-timeboard"].map(
              (s) => {
                const r = document.querySelector(s).getBoundingClientRect();
                return [s, { x: r.x, y: r.y, width: r.width }];
              },
            ),
          ),
        );
        assert.ok(
          rect[".rb-rail"].x < rect[".edit-panel"].x &&
            rect[".edit-panel"].x < rect[".rb-monitor"].x,
        );
        assert.ok(
          rect[".rb-timeboard"].y > rect[".rb-monitor"].y &&
            rect[".rb-timeboard"].width > rect[".edit-panel"].width * 2,
        );
      }
      const style = await page.locator("main h1").evaluate((el) => ({
        px: parseFloat(getComputedStyle(el).fontSize),
        weight: getComputedStyle(el).fontWeight,
        tracking: getComputedStyle(el).letterSpacing,
      }));
      const hero = route === "dashboard";
      const expectedSize = hero
        ? Math.min(
            48,
            width <= 565
              ? Math.max(23, width * 0.07)
              : 32 <= width * 0.034
                ? width * 0.034
                : 32,
          )
        : route.startsWith("studio")
          ? width <= 620
            ? 20
            : 22
          : width <= 620
            ? 22
            : 24.8;
      assert.ok(
        Math.abs(style.px - expectedSize) < 0.1 &&
          style.weight === (hero ? "650" : "600") &&
          (hero
            ? Math.abs(parseFloat(style.tracking) + 0.035 * style.px) < 0.01
            : ["normal", "0px"].includes(style.tracking)),
        route + " " + width + " " + JSON.stringify(style),
      );
      layouts.push({ width, route: route.split("/")[0], ...style });
      if (
        [390, 1440].includes(width) &&
        (route === "dashboard" || route.startsWith("studio"))
      )
        await page.screenshot({
          path: resolve(out, route.split("/")[0] + "-" + width + ".png"),
        });
    }
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    resolve(out, "项目与排版验收.json"),
    JSON.stringify(
      {
        layouts,
        errors,
        verified: [
          "原工作区深链",
          "访客鉴权",
          "显式演示",
          "项目分工",
          "素材上传/新版本/预览",
          "三栏编辑与下方时间轴",
        ],
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS project assignments, versioned asset upload, legacy route, 16 layouts, editor column order, timeline and actual title styles",
  );
} finally {
  await browser.close();
}
