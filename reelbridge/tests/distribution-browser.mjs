import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL;
assert.ok(
  process.env.REEL_TEST_TICKET && base,
  "Run python tests/distribution.py --browser",
);
const out = resolve(
  process.env.REEL_TEST_OUTPUT || ".qa/ui-redesign/distribution",
);
mkdirSync(out, { recursive: true });
const chrome = [
  process.env.REEL_BROWSER,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/chromium",
].find((p) => p && existsSync(p));
const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
});
await ctx.addCookies([
  {
    name: "reelbridge_session",
    value: process.env.REEL_TEST_TICKET,
    url: base,
  },
]);
const p = await ctx.newPage();
p.setDefaultTimeout(8500);
const errors = [];
p.on("pageerror", (err) => errors.push(err.message));
const events = [];
const button = (name, parent = p) =>
  parent.getByRole("button", { name, exact: true });
const dialog = () => p.getByRole("dialog");
async function go(route, title) {
  await p.goto(base + "/#/" + route);
  await p.getByRole("heading", { name: title, exact: true }).waitFor();
}
async function workspace() {
  const response = await ctx.request.get(base + "/api/v1/workspace");
  assert.equal(response.status(), 200);
  return response.json();
}
async function submit(name, path, method, code) {
  const res = p.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/api/v1" + path &&
      r.request().method() === method,
  );
  await button(name, dialog()).click();
  const reply = await res;
  assert.equal(reply.status(), code, await reply.text());
  return reply.json();
}
try {
  await go("channels", "渠道账号");
  await button("登记渠道账号").click();
  await dialog().getByLabel("账号名称").fill("发行演示号");
  await submit("保存账号", "/channels", "POST", 201);
  await p
    .getByRole("cell", { name: "发行演示号" })
    .or(p.getByRole("rowheader", { name: "发行演示号" }))
    .or(p.getByText("发行演示号", { exact: true }))
    .first()
    .waitFor();
  events.push("渠道账号跨页可用");
  await go("publish", "人工分发");
  const w = await workspace();
  const source = w.publications.find((r) => r.title === "Original title").media;
  const localized = w.publications.find(
    (r) => r.title === "English title",
  ).media;
  const date = new Date();
  const today = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
  await button("准备发布").click();
  await dialog().getByLabel("已审核成片").selectOption(source);
  await dialog().getByLabel("发布账号").fill("发行演示号");
  await dialog().getByLabel("作品标题").fill("新排期·西语");
  await dialog().getByLabel("发布封面（可选）").selectOption({ index: 1 });
  await dialog()
    .getByLabel("计划发布时间（本地时间）")
    .fill(today + "T09:35");
  await button("添加平台稿", dialog()).click();
  await dialog().getByLabel("已审核成片").selectOption(localized);
  await dialog().getByLabel("发布账号").fill("YouTube QA");
  await dialog().getByLabel("作品标题").fill("新排期·英语");
  await dialog().getByLabel("发布封面（可选）").selectOption({ index: 2 });
  await dialog()
    .getByLabel("计划发布时间（本地时间）")
    .fill(today + "T11:30");
  await dialog().getByLabel("渠道预览").waitFor();
  await p.screenshot({ path: resolve(out, "分发编辑器.png") });
  const { ids } = await submit(
    "保存发布资料",
    "/publication-batches",
    "POST",
    201,
  );
  const all = (await workspace()).publications;
  assert.equal(all.find((x) => x.id === ids[0]).media, source);
  assert.equal(all.find((x) => x.id === ids[1]).media, localized);
  assert.notEqual(
    all.find((x) => x.id === ids[0]).cover,
    all.find((x) => x.id === ids[1]).cover,
  );
  events.push("双平台稿件与独立本地化版本、封面、账号与日期持久化");
  await go("calendar", "发布日历");
  await p.getByRole("button", { name: /^09:35.*新排期·西语/ }).waitFor();
  await button("周").click();
  assert.equal(await p.locator(".dp-day").count(), 7);
  await button("日").click();
  assert.equal(await p.locator(".dp-day").count(), 0);
  await button("月").click();
  assert.ok((await p.locator(".dp-day").count()) >= 28);
  await p.getByLabel("市场筛选").selectOption("墨西哥");
  await p.getByRole("button", { name: /^09:35.*新排期·西语/ }).click();
  await button("调整排期", dialog()).click();
  await dialog()
    .getByLabel("计划发布时间（本地时间）")
    .fill(today + "T15:40");
  await submit("保存排期", "/publications/" + ids[0] + "/schedule", "PUT", 200);
  await p.getByRole("button", { name: /^15:40.*新排期·西语/ }).waitFor();
  events.push("日、周、月切换，按市场筛选，日程内改时并回写");
  await go("publish", "人工分发");
  const article = p
    .locator("article")
    .filter({ has: p.getByText("新排期·英语", { exact: true }) });
  await button("登记结果", article).click();
  await dialog().getByLabel("作品链接").fill("https://youtu.be/qa-release");
  await submit("保存回执", "/publications/" + ids[1], "PUT", 200);
  await go("analytics", "分发分析");
  await p.getByLabel("搜索发行内容").fill("新排期");
  assert.deepEqual(await p.locator(".dp-metrics strong").allTextContents(), [
    "1",
    "1",
    "100%",
    "0",
  ]);
  for (const group of ["市场", "剧集", "语言版本", "平台"])
    await button(group).click();
  assert.equal(
    await p
      .locator(".dp-unavailable dd")
      .allTextContents()
      .then((v) => v.join(",")),
    "暂无,暂无",
  );
  events.push("真实回执统计、四种维度与缺失平台指标");
  const widths = [];
  for (const width of [1440, 768, 390]) {
    await p.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    await go("calendar", "发布日历");
    const actual = await p.evaluate(() => [
      innerWidth,
      document.documentElement.scrollWidth,
    ]);
    assert.equal(actual[1], actual[0]);
    widths.push(actual[0]);
    await p.screenshot({ path: resolve(out, "发布日历-" + width + ".png") });
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    resolve(out, "分发浏览器验收.json"),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        events,
        widths,
        browser: browser.version(),
        errors,
      },
      null,
      2,
    ),
  );
  console.log("PASS", events.join(" / "), widths);
} catch (error) {
  await p.screenshot({ path: resolve(out, "调试.png") });
  throw error;
} finally {
  await browser.close();
}
