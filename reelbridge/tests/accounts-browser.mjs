import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL,
  data = process.env.REEL_TEST_ACCOUNT_DATA;
assert.ok(
  base && data,
  "Specify the isolated REEL_BASE_URL and its REEL_TEST_ACCOUNT_DATA directory.",
);
const out = resolve(
  process.env.REEL_UI_EVIDENCE || ".qa/accounts-browser/evidence",
);
mkdirSync(out, { recursive: true });
const chromepath = [
  process.env.REEL_BROWSER,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/chromium",
].find((p) => p && existsSync(p));
const browser = await chromium.launch({ executablePath: chromepath });
const errors = [],
  viewports = [],
  email = "browser-" + randomUUID() + "@example.test";
const password = "UI-test-" + randomUUID(),
  newPassword = "Changed-" + randomUUID();
const locales = ["zh", "en", "es-MX", "pt-BR", "ja-JP"];
function mail(action, recipient = email, lang = "en", subject) {
  const dir = resolve(data, "private-mail");
  for (const name of readdirSync(dir)) {
    const message = readFileSync(resolve(dir, name), "utf8").replace(
      /\r\n/g,
      "\n",
    );
    if (!message.startsWith("To: " + recipient + "\n")) continue;
    const address = message.match(/^http:\/\/[^\n]+/m)?.[0];
    if (!address) continue;
    const url = new URL(address);
    if (url.hash.startsWith("#" + action + "?")) {
      assert.equal(url.origin, new URL(base).origin);
      assert.equal(url.searchParams.get("lang"), lang);
      if (subject) assert.ok(message.includes("Subject: " + subject));
      return url.href;
    }
  }
  throw Error("Private message with expected action missing.");
}
try {
  const ctx = await browser.newContext(),
    page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const lang of locales) {
      for (const screen of ["login", "register", "forgot", "verify", "reset"]) {
        await page.goto(base + "/account/?lang=" + lang + "#" + screen);
        await page.locator("#account-heading").waitFor();
        await page.evaluate(() => document.fonts.ready);
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        viewports.push({ width, lang, screen });
      }
    }
    if (width === 390 || width === 1440) {
      await page.goto(base + "/account/#login");
      await page.locator("#account-heading").waitFor();
      await page.screenshot({ path: resolve(out, "login-" + width + ".png") });
    }
  }
  await page.goto(base + "/account/#register");
  await page.locator("input[name=email]").fill(email);
  await page.locator(".account-head select").selectOption("en");
  await page.waitForURL("**/account/?lang=en#register");
  assert.match(page.url(), /lang=en#register$/);
  assert.equal(await page.getByLabel("Email address").inputValue(), email);
  await page.getByRole("button", { name: "Request verification link" }).click();
  await page.getByRole("heading", { name: "Request received" }).waitFor();
  const chooseMail = async (action) => {
    const dir = resolve(data, "private-mail");
    const link = mail(action);
    const name = readdirSync(dir).find((f) =>
      readFileSync(resolve(dir, f), "utf8").includes(link),
    );
    assert.ok(name);
    const input = page.locator(".account-mail-help input[type=file]");
    const before = page.url();
    const message = readFileSync(resolve(dir, name), "utf8");
    for (const wrong of [
      message.replace(email, "different@example.test"),
      message.replace(new URL(link).origin, "https://example.invalid"),
      message.replace(
        "#" + action + "?",
        action === "reset" ? "#verify?" : "#reset?",
      ),
      message + "\n" + link,
    ]) {
      await input.setInputFiles({
        name: "wrong.txt",
        mimeType: "text/plain",
        buffer: Buffer.from(wrong),
      });
      await page
        .getByRole("alert")
        .filter({ hasText: "match the request" })
        .waitFor();
      assert.ok(page.url() === before);
    }
    const chooser = page.waitForEvent("filechooser");
    await page.locator(".account-mail-help button.account-submit").click();
    await (await chooser).setFiles(resolve(dir, name));
    await page.waitForFunction(
      (s) => location.hash.startsWith("#" + s + "?token="),
      action,
    );
    assert.equal(new URL(page.url()).origin, new URL(base).origin);
  };
  await chooseMail("verify");

  await page.getByLabel("Your name").fill("Browser QA");
  await page.getByLabel("Organization name").fill("Isolated Browser QA");
  await page.getByLabel("New password (", { exact: false }).fill(password);
  await page.getByLabel("Confirm new password").fill(password);
  await page.getByRole("button", { name: "Show both passwords" }).click();
  assert.equal(
    await page.locator("input[name=confirm]").getAttribute("type"),
    "text",
  );
  await page.locator(".account-head select").selectOption("ja-JP");
  assert.ok(
    (await page.locator("input[name=password]").inputValue()) === password,
  );
  assert.equal(
    await page.locator("input[name=confirm]").getAttribute("type"),
    "password",
  );
  await page.locator(".account-head select").selectOption("en");
  assert.equal(await page.getByLabel("Your name").inputValue(), "Browser QA");
  await page
    .getByRole("button", { name: "Verify and create workspace" })
    .click();
  await page
    .getByRole("heading", { name: "Your workspace is ready" })
    .waitFor();
  assert.ok(!page.url().includes("token="));
  const workspace = await (
    await ctx.request.get(base + "/api/v1/workspace")
  ).json();
  assert.deepEqual(workspace.projects, []);
  await page.getByRole("link", { name: "Open workspace" }).click();
  await page.waitForURL("**/app/#/dashboard");
  await page.goto(base + "/account/?lang=en#forgot");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Request reset link" }).click();
  await page.getByRole("heading", { name: "Request received" }).waitFor();
  await chooseMail("reset");
  await page.getByLabel("New password (", { exact: false }).fill(newPassword);
  await page.getByLabel("Confirm new password").fill(password);
  await page.getByRole("button", { name: "Save new password" }).click();
  await page.getByRole("alert").filter({ hasText: "do not match" }).waitFor();
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("name")),
    "confirm",
  );
  await page.getByLabel("Confirm new password").fill(newPassword);
  await page.getByRole("button", { name: "Save new password" }).click();
  await page.getByRole("heading", { name: "Password updated" }).waitFor();
  assert.equal(
    (await ctx.request.get(base + "/api/v1/workspace")).status(),
    401,
  );
  const login = async (value) => {
    await page.getByLabel("Email or username").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(value);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  };
  for (const [next, expected] of [
    ["/app/#/assets", "/app/#/assets"],
    ["https://example.invalid/", "/app/#/dashboard"],
  ]) {
    await page.goto(
      base + "/account/?lang=en&next=" + encodeURIComponent(next) + "#login",
    );
    await login(password);
    await page
      .getByRole("alert")
      .filter({ hasText: "Check your account" })
      .waitFor();
    await login(newPassword);
    await page.waitForURL(
      (u) => u.pathname + u.hash === expected && u.origin === base,
    );
  }
  const localizedMail = [
    [
      "es-MX",
      "Verifica tu correo en MUQIAO",
      "Restablece tu contraseña de MUQIAO",
      "Solicitud recibida",
      "Tu espacio de trabajo está listo",
    ],
    [
      "pt-BR",
      "Verifique seu e-mail na MUQIAO",
      "Redefina sua senha da MUQIAO",
      "Solicitação recebida",
      "Seu espaço de trabalho está pronto",
    ],
    [
      "ja-JP",
      "幕橋のメールアドレス確認",
      "幕橋のパスワード再設定",
      "リクエストを受け付けました",
      "ワークスペースの作成が完了しました",
    ],
  ];
  for (const [
    lang,
    verifySubject,
    resetSubject,
    receipt,
    ready,
  ] of localizedMail) {
    const recipient = "locale-" + randomUUID() + "@example.test";
    await page.goto(base + "/account/?lang=" + lang + "#register");
    await page.locator("input[name='email']").fill(recipient);
    await page.locator("form button").click();
    await page.getByRole("heading", { name: receipt }).waitFor();
    await page.goto(mail("verify", recipient, lang, verifySubject));
    await page.locator("input[name='name']").fill("Locale QA");
    await page.locator("input[name='organization']").fill("Isolated locale QA");
    await page.locator("input[name='password']").fill(password);
    await page.locator("input[name='confirm']").fill(password);
    await page.locator("form button.account-submit").click();
    await page.getByRole("heading", { name: ready }).waitFor();
    await page.goto(base + "/account/?lang=" + lang + "#forgot");
    await page.locator("input[name='email']").fill(recipient);
    await page.locator("form button").click();
    await page.getByRole("heading", { name: receipt }).waitFor();
    await page.goto(mail("reset", recipient, lang, resetSubject));
    assert.equal(await page.locator("html").getAttribute("lang"), lang);
    await page.locator("input[name='confirm']").waitFor();
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    resolve(out, "accounts-browser.json"),
    JSON.stringify(
      {
        time: new Date().toISOString(),
        views: viewports.length,
        viewports,
        errors,
        flows: [
          "language switch with in-memory form retention and password re-masking",
          "local verification and reset files, wrong recipient, purpose, host and ambiguous message",
          "registration",
          "empty workspace",
          "password mismatch and reset",
          "session revoked",
          "wrong password",
          "login deep link",
          "invalid redirect fallback",
          "localized verification and recovery mail with language-preserving links",
        ],
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS: " +
      viewports.length +
      " account layouts, registration and empty workspace, localized verification and recovery, login redirects.",
  );
} finally {
  await browser.close();
}
