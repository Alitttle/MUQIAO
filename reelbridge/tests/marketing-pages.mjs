import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL;
assert.ok(
  base,
  "Set REEL_BASE_URL to an isolated instance. The test submits two local inquiries.",
);
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/marketing");
mkdirSync(out, { recursive: true });
const paths = [
  "",
  "product",
  ...[
    "localization",
    "subtitle-studio",
    "ai-dubbing",
    "video-production",
    "quality-control",
    "distribution",
  ].map((x) => "product/" + x),
  "solutions",
  ...[
    "drama-studios",
    "distribution-teams",
    "localization-agencies",
    "content-teams",
  ].map((x) => "solutions/" + x),
  "workflow",
  "resources",
  ...[
    "first-episode",
    "media-preparation",
    "market-adaptation",
    "questions",
    "local-edition",
  ].map((x) => "resources/" + x),
  "about",
  "demo",
  "contact",
  "privacy",
  "terms",
];
const browser = await chromium.launch({
  executablePath:
    process.env.REEL_BROWSER ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const results = [],
  errors = [],
  interactions = [];
const locales = {
  zh: "zh-CN",
  en: "en",
  "es-MX": "es-MX",
  "pt-BR": "pt-BR",
  "ja-JP": "ja-JP",
};
try {
  const ctx = await browser.newContext(),
    page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const publicApi = new Set();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/"))
      publicApi.add(new URL(r.url()).pathname);
  });
  const open = async (lang, path = "") => {
    await page.goto(base + "/#" + lang + (path ? "/" + path : ""));
    await page.waitForFunction(
      ({ lang, path, tag }) =>
        document.documentElement.lang === tag &&
        document.querySelector("main")?.dataset.route === path &&
        document.querySelector(".mp-bar select")?.value === lang,
      { lang, path, tag: locales[lang] },
    );
    await page.evaluate(() => document.fonts.ready);
  };
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const lang of Object.keys(locales)) {
      for (const path of paths) {
        await open(lang, path);
        const h1 = await page.locator("main h1").textContent();
        assert.ok(
          h1 &&
            ![
              "Page not found",
              "页面不存在",
              "Página no encontrada",
              "Página não encontrada",
              "ページが見つかりません",
            ].includes(h1),
          lang + "/" + path,
        );
        const scrollWidth = await page.evaluate(
          () => document.documentElement.scrollWidth,
        );
        assert.ok(
          scrollWidth <= width,
          lang + "/" + path + " overflow at " + width + " -> " + scrollWidth,
        );
        results.push({ lang, path: path || "home", width, h1, scrollWidth });
        if (!path) {
          assert.ok(
            await page.locator(".mp-bar").evaluate((bar) => {
              const box = bar.getBoundingClientRect();
              const controls = [
                ...bar.querySelectorAll("a, button, select"),
              ].filter((el) => el.getClientRects().length);
              return controls.every(
                (el) => el.getBoundingClientRect().right <= box.right,
              );
            }),
            lang + " navigation overflow at " + width,
          );
        }
        if (
          (width === 1440 || width === 390) &&
          (!path ||
            (lang === "zh" &&
              ["product/subtitle-studio", "workflow", "demo"].includes(path)))
        ) {
          await page.screenshot({
            path: resolve(
              out,
              (path || "home").replace("/", "-") +
                "-" +
                lang +
                "-" +
                width +
                ".png",
            ),
          });
        }
      }
    }
    console.log("Public routes checked at " + width + "px");
  }
  await open("zh");
  assert.equal(await page.locator("main section").count(), 7);
  assert.equal(await page.locator("footer").count(), 1);
  await page
    .locator('.mp-film .mp-film-controls button[data-locale="pt-BR"]')
    .click();
  assert.match(
    await page.locator(".mp-cue-track button[aria-pressed=true]").textContent(),
    /O último trem/,
  );
  await page.locator(".mp-cue-track button").nth(1).click();
  await page.waitForFunction(
    () =>
      document.querySelector(".mp-film video")?.readyState >= 2 &&
      document.querySelector(".mp-film video").currentTime >= 4 &&
      Math.abs(document.querySelector(".mp-film video").duration - 32) < 0.1,
  );
  assert.match(
    await page.locator(".mp-cue-track button[aria-pressed=true]").textContent(),
    /Partiu há/,
  );
  await page.locator(".mp-film video").evaluate((v) => v.pause());
  for (const locale of ["en-US", "es-MX", "ja-JP", "pt-BR"]) {
    await page
      .locator(
        '.mp-film .mp-film-controls button[data-locale="' + locale + '"]',
      )
      .click();
    await page.waitForFunction((locale) => {
      const v = document.querySelector(".mp-film video");
      return (
        v?.currentSrc.includes(locale) &&
        v.readyState >= 2 &&
        Math.abs(v.currentTime - 4) < 0.1 &&
        v.paused
      );
    }, locale);
    assert.equal(
      await page
        .locator(".mp-cue-track button[aria-pressed=true] span")
        .getAttribute("lang"),
      locale,
    );
  }
  for (let i = 0; i < 6; i++) {
    const cue = page.locator(".mp-cue-track button").nth(i);
    await cue.click();
    await page.waitForFunction(
      ([i, t]) => {
        const v = document.querySelector(".mp-film video");
        return (
          v &&
          !v.seeking &&
          !v.paused &&
          Math.abs(v.currentTime - t) < 1 &&
          document
            .querySelectorAll(".mp-cue-track button")
            [i]?.getAttribute("aria-pressed") === "true"
        );
      },
      [i, [0, 4, 10.25, 16.25, 21.5, 26.75][i]],
    );
    await page.locator(".mp-film video").evaluate((v) => v.pause());
  }
  assert.deepEqual(await page.locator(".mp-steps button").allTextContents(), [
    "导入视频",
    "校对字幕",
    "试听配音",
    "预览下载",
  ]);
  await page.locator(".mp-steps button").nth(2).click();
  assert.match(await page.locator(".mp-step-detail h3").textContent(), /配音/);
  await page.locator(".mp-faq summary").first().click();
  assert.equal(await page.locator(".mp-faq details[open]").count(), 1);
  interactions.push(
    "Subtitle switching; playable local video; timed cue seeking; workflow step switch; FAQ disclosure",
  );
  console.log("Sample, steps and disclosures passed");
  await page.getByRole("button", { name: "打开导航" }).click();
  await page.locator("dialog[open]").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await page.getByRole("button", { name: "打开导航" }).click();
  await page.locator("dialog nav a[href='#zh/product']").click();
  await page.getByRole("heading", { name: "产品", exact: true }).waitFor();
  await page.locator("main a[href='#zh/product/quality-control']").click();
  const expectedHeadings = {
    en: "Quality Control",
    "es-MX": "Control de calidad",
    "pt-BR": "Controle de qualidade",
    "ja-JP": "品質管理",
  };
  const options = await page
    .locator(".mp-actions select option")
    .allTextContents();
  assert.deepEqual(options, [
    "简体中文",
    "English",
    "Español (México)",
    "Português (Brasil)",
    "日本語",
  ]);
  for (const [lang, heading] of Object.entries(expectedHeadings)) {
    await page.locator(".mp-legal select").selectOption(lang);
    await page.getByRole("heading", { name: heading, exact: true }).waitFor();
    assert.equal(
      new URL(page.url()).hash,
      "#" + lang + "/product/quality-control",
    );
  }
  await page.reload();
  await page.getByRole("heading", { name: "品質管理", exact: true }).waitFor();
  await page.goto(base);
  await page
    .getByRole("heading", { name: "ショートドラマをAIで多言語化", exact: true })
    .waitFor();
  await open("en", "product/quality-control");
  await page
    .getByRole("heading", { name: "Quality Control", exact: true })
    .waitFor();
  assert.match(page.url(), /#en\/product\/quality-control$/);
  interactions.push(
    "Mobile drawer; Escape; five language choices; same-subpage language switching and persisted preference",
  );
  console.log("Navigation passed");
  assert.deepEqual([...publicApi], []);
  await open("en", "contact");
  const unsent = {
    name: "A QA",
    email: "qa@example.test",
    message: "Una consulta en español",
  };
  for (const [field, value] of Object.entries(unsent))
    await page.locator("[name=" + field + "]").fill(value);
  await open("ja-JP", "contact");
  await page.locator(".mp-form a").click();
  await page.locator('main[data-route="privacy"]').waitFor();
  await open("en", "demo");
  assert.equal(await page.locator("[name=message]").inputValue(), "");
  await open("en", "contact");
  for (const [field, value] of Object.entries(unsent))
    assert.equal(
      await page.locator("[name=" + field + "]").inputValue(),
      value,
    );
  interactions.push(
    "Contact draft retained when switching languages and reading policies, independent from demo",
  );
  for (const kind of ["contact", "demo"]) {
    await open("en", kind);
    await page.locator("[name=name]").fill("MUQIAO QA");
    await page.locator("[name=email]").fill("marketing-qa@example.test");
    await page
      .locator("[name=message]")
      .fill("Isolated browser acceptance for the " + kind + " form.");
    const pending = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/v1/inquiries") &&
        r.request().method() === "POST",
    );
    await page.locator("form button").click();
    const resp = await pending;
    assert.equal(resp.status(), 201, "Inquiry response status");
    await page.getByRole("heading", { name: "Request received" }).waitFor();
    assert.equal(resp.request().postDataJSON().kind, kind);
    interactions.push(kind + " form stored; HTTP 201");
    console.log(kind + " inquiry persisted");
  }
  await open("zh", "demo");
  assert.equal(await page.locator("[name=message]").inputValue(), "");
  await page.route("**/api/v1/inquiries", (route) =>
    route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
  );
  await page.locator("[name=name]").fill("QA");
  await page.locator("[name=email]").fill("marketing-qa@example.test");
  await page.locator("[name=message]").fill("Retry state");
  await page.locator("form button").click();
  await page.getByRole("alert").waitFor();
  assert.equal(
    await page.locator("[name=message]").inputValue(),
    "Retry state",
  );
  interactions.push(
    "Simulated unavailable inquiry service preserves form text for retry",
  );
  await page.unroute("**/api/v1/inquiries");
  await open("en");
  assert.equal(
    await page.locator(".mp-actions a").last().getAttribute("href"),
    "/app/?demo=1#/dashboard",
  );
  assert.equal(
    await page.locator(".mp-actions a[href$='#login']").getAttribute("href"),
    "/account/?lang=en#login",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  for (const path of ["", "workflow", "product/subtitle-studio", "contact"]) {
    await open("en", path);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "200% text zoom: " + path,
    );
  }
  interactions.push(
    "English account entry URLs; 200% text size across four marketing pages",
  );
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  await open("en");
  await page.locator(".mp-actions a").last().click();
  await page.waitForURL("**/#/dashboard");
  await page.locator(".desk .desk-stage").waitFor();
  await open("en");
  await page.locator(".mp-footer a[href$='#register']").click();
  await page.getByRole("heading", { name: "Create a workspace" }).waitFor();
  await page.locator(".account-brand").click();
  await page
    .getByRole("heading", { name: "AI localization for short dramas" })
    .waitFor();
  await page.locator(".mp-actions a[href$='#login']").click();
  await page.getByRole("heading", { name: "Sign in to MUQIAO" }).waitFor();
  interactions.push(
    "English account registration and login destinations; return to English home",
  );
  const old = new URL("/?source=legacy-test#/studio/example/text", base);
  const redirected = page.waitForRequest(
    (req) =>
      new URL(req.url()).pathname === "/app/" &&
      new URL(req.url()).search === old.search,
  );
  await page.goto(old.href);
  await redirected;
  await page
    .waitForURL(
      (u) =>
        u.pathname === "/app/" &&
        u.hash === old.hash &&
        u.search === old.search,
      { timeout: 5000 },
    )
    .catch(async () => {
      // An unauthenticated client can immediately follow the workspace's sign-in redirect.
      const next = new URL(page.url());
      assert.equal(next.pathname, "/account/");
      assert.ok(
        decodeURIComponent(next.search).includes(old.hash) ||
          decodeURIComponent(next.hash).includes(old.hash),
      );
    });
  interactions.push("Legacy workspace URL forwards its query and deep link");
  assert.deepEqual(errors, []);
  writeFileSync(
    resolve(out, "results.json"),
    JSON.stringify(
      {
        base,
        checkedAt: new Date().toISOString(),
        routes: paths.length,
        languages: Object.keys(locales).length,
        viewports: [1440, 768, 390, 320],
        interactions,
        errors,
        results,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      pages: paths.length,
      languages: Object.keys(locales).length,
      viewportChecks: results.length,
      interactions,
      out,
    }),
  );
} finally {
  await browser.close();
}
