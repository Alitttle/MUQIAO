import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL,
  pass = process.env.OPS_QA_PASSWORD;
assert.ok(
  base && pass && process.env.OPS_QA_CUSTOMER_PASSWORD,
  "Use python -m tests.ops_browser.",
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/operations-browser");
mkdirSync(out, { recursive: true });
const chrome = [
  process.env.REEL_BROWSER,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/chromium",
].find((p) => p && existsSync(p));
const browser = await chromium.launch({ executablePath: chrome });
const ctx = await browser.newContext(),
  page = await ctx.newPage(),
  errors = [],
  checks = [];
const opts = { headers: { "X-Reel-Request": "studio" } };
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(6000);
const pages = {
  overview: "运营总览",
  organizations: "客户组织",
  users: "客户用户",
  providers: "AI 服务商",
  usage: "AI 用量与成本",
  tasks: "任务监控",
  media: "媒体处理",
  platforms: "平台接入",
  config: "系统配置",
  audit: "操作审计",
};
async function open(key) {
  await page.goto(base + "/admin/#/" + key);
  await page.getByRole("heading", { name: pages[key], exact: true }).waitFor();
  await page.waitForFunction(
    () =>
      !document
        .querySelector("#ops-content [role=status]")
        ?.textContent?.startsWith("正在读取"),
  );
}
async function login() {
  await page.getByLabel("运营登录名").fill("operator-qa");
  await page.getByLabel("运营密码").fill(pass);
  await page.getByRole("button", { name: "登录运营后台" }).click();
  await page.getByRole("heading", { name: pages.overview }).waitFor();
}
try {
  for (const area of ["organizations", "users", "tasks", "config", "audit"]) {
    assert.equal(
      (await ctx.request.get(base + "/api/v1/ops/" + area)).status(),
      401,
    );
  }
  assert.equal(
    (
      await ctx.request.post(base + "/api/v1/session/login", {
        ...opts,
        data: {
          login: "customer-qa",
          password: process.env.OPS_QA_CUSTOMER_PASSWORD,
        },
      })
    ).status(),
    200,
  );
  assert.equal(
    (await ctx.request.get(base + "/api/v1/ops/overview")).status(),
    401,
  );
  assert.equal(
    (await ctx.request.get(base + "/api/v1/workspace")).status(),
    200,
  );
  await ctx.request.post(base + "/api/v1/inquiries", {
    ...opts,
    data: {
      kind: "demo",
      name: "验收联系人",
      email: "ui@example.test",
      message: "验证官网咨询在运营端可读。",
    },
  });
  await page.goto(base + "/admin/");
  await page.getByRole("heading", { name: "运营员登录" }).waitFor();
  await page.screenshot({ path: resolve(out, "access.jpg") });
  await page.getByRole("button", { name: "显示密码" }).click();
  assert.equal(await page.getByLabel("运营密码").getAttribute("type"), "text");
  await page.getByRole("button", { name: "隐藏密码" }).click();
  assert.equal(
    await page.getByLabel("运营密码").getAttribute("type"),
    "password",
  );
  assert.equal(
    await page.getByRole("navigation", { name: "运营导航" }).count(),
    0,
  );
  await login();
  await page.getByText("验收联系人").waitFor();
  await page.getByRole("button", { name: "切换到浅色" }).click();
  assert.equal(
    await page.locator("html").getAttribute("data-appearance"),
    "light",
  );
  await page.screenshot({ path: resolve(out, "ops-light.jpg") });
  await page.getByRole("button", { name: "切换到深色" }).click();
  const query = page.getByRole("textbox", { name: "搜索记录" });
  await query.fill("nonexistent-987654");
  await query.press("Enter");
  await page.getByRole("button", { name: "返回全部记录" }).click();
  assert.equal(await query.inputValue(), "");
  await page.getByText("验收联系人").waitFor();
  await page.getByRole("link", { name: "查看全部客户用户" }).click();
  await page.getByRole("heading", { name: pages.users }).waitFor();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const key of Object.keys(pages)) {
      await open(key);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        key + " at " + width,
      );
      checks.push({ width, page: key });
    }
    if (width === 320 || width === 1440) {
      await open("overview");
      await page.getByText("验收联系人").waitFor();
      await page.screenshot({
        path: resolve(out, "overview-" + width + ".png"),
      });
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await open("overview");
  await page.getByRole("button", { name: "展开运营导航" }).click();
  await page.getByRole("link", { name: "客户组织", exact: true }).click();
  await page.getByRole("heading", { name: "客户组织" }).waitFor();
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const key of ["organizations", "users", "providers", "platforms"]) {
    await open(key);
    for (const verb of ["暂停", "启用"]) {
      await page
        .getByRole("button", { name: verb, exact: true })
        .first()
        .click();
      const dialog = page.getByRole("dialog");
      await dialog
        .getByLabel("变更原因")
        .fill("浏览器验收 " + key + " " + verb);
      await dialog.getByRole("button", { name: "确认" + verb }).click();
      await dialog.waitFor({ state: "hidden" });
      await page.getByText("状态已更新，变更原因已写入运营审计。").waitFor();
      if (key === "organizations" && verb === "暂停")
        assert.equal(
          (await ctx.request.get(base + "/api/v1/workspace")).ok(),
          false,
        );
    }
  }
  await open("config");
  await page.getByLabel("本机处理单价").fill("1.2345");
  await page.getByLabel("运营会话有效期").fill("7");
  await page.getByLabel("变更原因").fill("本机计价验收");
  for (const leave of [
    page.getByRole("button", { name: "刷新" }),
    page.getByRole("link", { name: "操作审计" }),
  ]) {
    const shown = page.waitForEvent("dialog");
    const change = leave.click();
    await (await shown).dismiss();
    await change;
    await page.waitForURL("**/#/config");
    assert.equal(
      await page.getByLabel("变更原因").inputValue(),
      "本机计价验收",
    );
    assert.equal(await page.getByLabel("本机处理单价").inputValue(), "1.2345");
  }
  await page.getByRole("button", { name: "保存系统配置" }).click();
  await page.getByText("系统配置已保存。").waitFor();
  assert.deepEqual(
    await (await ctx.request.get(base + "/api/v1/ops/config")).json(),
    { hourly_usd: 1.2345, session_hours: 7 },
  );
  await open("audit");
  await page.getByRole("textbox", { name: "搜索记录" }).fill("本机计价验收");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await page.getByText(/本机计价验收（USD/).waitFor();
  await page.getByRole("button", { name: "退出", exact: true }).click();
  await page.getByRole("heading", { name: "运营员登录" }).waitFor();
  assert.equal(
    (await ctx.request.get(base + "/api/v1/ops/session")).status(),
    401,
  );
  assert.deepEqual(errors, []);
  writeFileSync(
    resolve(out, "ops-browser.json"),
    JSON.stringify(
      {
        time: new Date().toISOString(),
        views: checks.length,
        checks,
        errors,
        flows: [
          "customer denied ops",
          "operator login",
          "contact inquiry read",
          "mobile navigation",
          "organization/user/provider/platform switches",
          "tenant suspended",
          "config saved",
          "audit search",
          "operator logout",
        ],
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS: 10 operator pages at four widths; separate identities, contact data, status toggles, pricing, audit, logout.",
  );
} finally {
  await browser.close();
}
