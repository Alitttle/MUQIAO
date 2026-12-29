import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL;
assert.ok(base, "请通过 REEL_BASE_URL 指定隔离工作台。");
const out = resolve(
  process.env.REEL_UI_EVIDENCE || ".qa/ui-redesign/navigation",
);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.REEL_BROWSER ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
const errors = [],
  results = [];
try {
  const ctx = await browser.newContext(),
    page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/app/#/projects");
  await page.getByRole("button", { name: "开始样片演示" }).click();
  await page
    .getByRole("heading", { name: "项目工作台", exact: true })
    .waitFor();
  const data = await (await ctx.request.get(base + "/api/v1/workspace")).json();
  const ep = data.episodes.find((e) => e.number === 1),
    loc = data.localizations.find(
      (l) => l.episode === ep.id && l.locale === "es-MX",
    );
  const pages = [
    ["dashboard", "工作区总览"],
    ["convert", "字幕快译"],
    ["detection", "语言识别"],
    ["translation", "多语言翻译"],
    ["human", "真人配音"],
    ["dub-review", "配音审核"],
    ["glossary", "项目术语库"],
    ["voices", "角色声音"],
    ["review-history", "审核历史"],
    ["quality-reports", "质量报告"],
    ["publish-history", "发布历史"],
    ["prepare", "发布准备"],
    ["markets", "语言与市场"],
    ["organization", "组织资料"],
    ["audit", "操作审计"],
    ["projects", "项目工作台"],
    ["assets", "剧集与素材"],
    ["tasks", "制作任务"],
    ["studio/" + loc.id + "/text", ep.title],
    ["studio/" + loc.id + "/voice", ep.title],
    ["studio/" + loc.id + "/make", ep.title],
    ["versions", "多语言版本"],
    ["review", "成片审核"],
    ["delivery", "交付管理"],
    ["calendar", "发布日历"],
    ["channels", "渠道账号"],
    ["publish", "人工分发"],
    ["analytics", "分发分析"],
    ["settings", "工作区设置"],
    ["environment", "本地制作环境"],
  ];
  for (const width of [1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [route, heading] of pages) {
      await page.goto(base + "/app/#/" + route);
      await page.locator("h1").filter({ hasText: heading }).waitFor();
      if (route === "versions") {
        await page.locator(".rb-workflow li").first().waitFor();
        assert.equal(await page.locator(".rb-workflow li").count(), 12);
      }
      if (route === "projects") {
        const stats = await page.locator(".rb-totals dd").allTextContents();
        assert.deepEqual(stats.map(Number), [
          data.projects.length,
          data.episodes.length,
          new Set(
            data.projects.flatMap((p) => p.locales.map((l) => data.markets[l])),
          ).size,
          data.localizations.length,
          data.media.filter((m) => m.review === "pending").length,
        ]);
        assert.equal(
          await page.evaluate(() => document.fonts.check("16px Inter")),
          true,
        );
      }
      const dimensions = await page.evaluate(() => [
        innerWidth,
        document.documentElement.scrollWidth,
      ]);
      assert.ok(
        dimensions[1] <= dimensions[0],
        route + " overflow " + dimensions.join("/"),
      );
      results.push({ width, route, heading, documentWidth: dimensions[1] });
      if (route === "projects" && (width === 1440 || width === 390))
        await page.screenshot({
          path: resolve(out, "项目总览-" + width + ".png"),
        });
    }
  }
  await page.goto(base + "/#/projects");
  await page.getByRole("button", { name: "打开导航", exact: true }).click();
  const nav = page.getByRole("navigation", { name: "工作区导航" });
  assert.equal(await nav.locator(".nav-group").count(), 10);
  assert.equal(await nav.locator(".nav-group button").count(), 30);
  await nav.getByRole("button", { name: "剧集与素材", exact: true }).click();
  await page
    .getByRole("heading", { name: "剧集与素材", exact: true })
    .waitFor();
  await page.getByLabel("搜索素材").fill(ep.filename);
  const asset = page
    .locator(".rb-library details")
    .filter({ hasText: ep.title });
  await asset.locator("summary").click();
  assert.ok(
    (
      await asset.getByRole("link", { name: "下载原片" }).getAttribute("href")
    ).includes(ep.original),
  );
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("搜索工作区内容").fill("多语言版本");
  await dialog.getByLabel("搜索工作区内容").press("Enter");
  await page
    .getByRole("heading", { name: "多语言版本", exact: true })
    .waitFor();
  await page.getByLabel("选择流程版本").selectOption(loc.id);
  await page.getByRole("button", { name: /翻译与本地化/ }).click();
  await page.waitForURL("**/#/studio/" + loc.id + "/text");
  await page.getByLabel(/^译文/).waitFor();
  assert.deepEqual(errors, []);
  writeFileSync(
    resolve(out, "导航验收.json"),
    JSON.stringify(
      {
        time: new Date().toISOString(),
        routes: pages.length,
        widths: [1440, 1024, 768, 390],
        checks: results,
        interaction: [
          "九组业务导航",
          "素材搜索、展开和下载",
          "快捷键搜索和回车跳转",
          "12 步流程进入对应剧集与语言",
          "真实数据总览与本地 Inter 字体",
        ],
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    results.length + " 个视口与路由组合通过，素材、搜索、流程跳转通过",
  );
} finally {
  await browser.close();
}
