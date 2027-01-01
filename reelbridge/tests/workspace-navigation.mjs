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
    ["dashboard", "AI 短剧出海本地化"],
    ["library", "我的项目"],
    ["start", "从视频开始"],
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
  assert.equal(await nav.locator(".nav-group").count(), 12);
  for (const group of await nav.locator("details.nav-group").all()) {
    assert.ok((await group.locator("button").count()) <= 6);
  }
  assert.equal(await nav.locator(".nav-group button").count(), 31);
  assert.equal(await nav.locator(".nav-start").count(), 1);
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
  await page.keyboard.press("Control+k");
  const query = dialog.getByLabel("搜索工作区内容");
  await query.fill("第1集 日文");
  const option = dialog.getByRole("option").first();
  await option.waitFor();
  assert.match(await option.innerText(), /ja-JP/);
  await query.fill("下载成片");
  assert.match(await option.innerText(), /交付管理/);
  await query.fill("西语转日语");
  assert.match(await option.innerText(), /字幕快译/);
  await query.press("Enter");
  await page.waitForURL("**/#/convert");
  await page.locator(".qt h1").waitFor();
  await page.setViewportSize({ width: 320, height: 640 });
  const guide = page.getByRole("button", { name: "新手指南", exact: true });
  await guide.click();
  await page.getByRole("dialog", { name: "新手指南", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "搜索工作区", exact: true }).click();
  await query.waitFor();
  assert.ok(await query.evaluate((e) => e === document.activeElement));
  await page.keyboard.insertText("配音");
  assert.equal(await query.inputValue(), "配音");
  await option.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.ok(
    await page
      .locator(".topbar .global-search")
      .evaluate((e) => e === document.activeElement),
  );
  const toggle = page.getByRole("button", { name: "打开导航", exact: true });
  await toggle.click();
  const sidebar = page.locator("#workspace-sidebar");
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-current") === "page",
  );
  await sidebar.locator(".mq-home-link").focus();
  await page.keyboard.press("Tab");
  assert.ok(
    await sidebar
      .locator(".brand-home")
      .evaluate((e) => e === document.activeElement),
  );
  await page.keyboard.press("Shift+Tab");
  assert.ok(
    await sidebar
      .locator(".mq-home-link")
      .evaluate((e) => e === document.activeElement),
  );
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "打开导航",
  );
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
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
          "六个常用入口和五组可展开工具",
          "320 像素下从快译打开指南、搜索和导航，键盘焦点循环与关闭后还原",
          "素材搜索、展开和下载",
          "快捷键搜索和回车跳转",
          "按集数与语言组合查找，按操作名称直达快译与交付",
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
