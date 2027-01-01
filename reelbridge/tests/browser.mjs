import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL;
assert.ok(
  base,
  "Set REEL_BASE_URL to an isolated workspace with its media worker running.",
);
const out = resolve(
  process.env.REEL_UI_EVIDENCE || ".qa/muqiao-product/business-browser",
);
const executablePath = [
  process.env.REEL_BROWSER,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((p) => p && existsSync(p));
if (!executablePath)
  throw new Error("Set REEL_BROWSER to a Chrome or Edge executable.");
const browser = await chromium.launch({ executablePath, headless: true });
const checks = [],
  errors = [];
const record = (name) => {
  checks.push(name);
  console.log("PASS", name);
};
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
});
const page = await context.newPage();
page.setDefaultTimeout(45000);
page.on("pageerror", (e) => errors.push(e.message));
const button = (name) => page.getByRole("button", { name, exact: true });
async function submitJob(name, kind) {
  const response = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      new URL(r.url()).pathname.endsWith("/jobs") &&
      r.request().postDataJSON()?.kind === kind,
  );
  await button(name).click();
  const accepted = await response;
  if (accepted.status() !== 202)
    throw new Error(
      kind +
        " job returned HTTP " +
        accepted.status() +
        ": " +
        (await accepted.text()),
    );
  const { id } = await accepted.json();
  assert.ok(id, "The worker must accept a specific job");
  return { id, lips: accepted.request().postDataJSON()?.lip_sync === true };
}
async function awaitCut({ id, lips }) {
  const notice = page.locator('[data-render="' + id + '"]');
  const deadline = Date.now() + (lips ? 300000 : 90000);
  let shot = false;
  let state, phase;
  while (Date.now() < deadline) {
    const res = await context.request.get(base + "/api/v1/workspace", {
      headers: { "X-Reel-Request": "studio" },
    });
    assert.ok(res.ok(), "Read the render status: " + res.status());
    const workspace = await res.json();
    const job = workspace.jobs.find((j) => j.id === id);
    assert.ok(job, "The exact render job should remain visible");
    state = job.state;
    phase = job.result?.progress?.phase;
    if (["failed", "cancelled"].includes(state))
      throw Error(
        "Render " +
          state +
          " (" +
          (phase || "waiting") +
          ") " +
          (job.error || ""),
      );
    if (state === "succeeded") {
      const film = workspace.media.find((m) => m.id === job.result.media);
      if (film) {
        if (lips) {
          assert.ok(
            shot,
            "Review should show lip progress before the movie is ready",
          );
          assert.ok(film.manifest.qc.lip_sync.frames > 250);
        }
        await media.waitFor({ timeout: 18000 });
        await notice.waitFor({ state: "hidden" });
        return;
      }
    }
    if (lips && !shot && phase === "sync") {
      const live = notice.getByRole("progressbar", { name: /正在同步口型/ });
      await live.waitFor({ timeout: 10000 });
      assert.equal(
        await page.getByText("还没有待审成片", { exact: true }).count(),
        0,
      );
      await notice.getByRole("button", { name: "查看任务详情" }).waitFor();
      assert.match(await notice.textContent(), /西班牙语/);
      for (const [width, height] of [
        [1440, 900],
        [390, 844],
        [320, 568],
      ]) {
        await page.setViewportSize({ width, height });
        await live.scrollIntoViewIfNeeded();
        assert.ok(
          await notice.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.left >= -1 &&
              r.right <= innerWidth + 1 &&
              el.scrollWidth <= el.clientWidth + 1 &&
              document.documentElement.scrollWidth <= innerWidth + 1
            );
          }),
          "Visible, readable render status at " + width,
        );
        await page.screenshot({
          path: resolve(out, "render-" + width + ".jpg"),
          quality: 90,
        });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      record("在成片审核里跟踪当前口型任务，检查桌面、手机的进度条与任务入口");
      shot = true;
    }
    await page.waitForTimeout(1250);
  }
  throw Error("Timed out during render: " + state + " / " + phase);
}
async function playForMoment(video) {
  await video.evaluate((v) => v.play());
  await page.waitForFunction(
    (v) => v.currentTime > 0.15,
    await video.elementHandle(),
  );
  await video.evaluate((v) => v.pause());
}
async function navigate(name) {
  const group = page
    .locator(".nav-group")
    .filter({ has: page.locator("button").filter({ hasText: name }) });
  if (await group.evaluate((el) => el.tagName === "DETAILS" && !el.open))
    await group.locator("summary").click();
  await group.getByRole("button", { name: new RegExp(name) }).click();
}
const media = page.getByLabel("审核成片", { exact: true });
mkdirSync(out, { recursive: true });
try {
  await page.goto(base + "/app/#/projects");
  await button("开始样片演示").click();
  await page.getByRole("heading", { name: "项目工作台" }).waitFor();
  const viewports = [];
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.locator(".cover img").evaluate((img) => img.decode());
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    const file =
      width === 1440
        ? resolve(out, "项目工作台.png")
        : resolve(out, "home-" + width + ".png");
    await page.screenshot({ path: file, fullPage: true });
    viewports.push(width);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await button("观看样片").click();
  await page.waitForFunction(
    () => document.querySelector("dialog video")?.readyState >= 1,
  );
  assert.ok(
    Math.abs(
      (await page.locator("dialog video").evaluate((v) => v.duration)) - 36,
    ) < 0.3,
  );
  await playForMoment(page.locator("dialog video"));
  await page.getByLabel("示例剧集").selectOption("3");
  await page.getByLabel("示例市场").selectOption("ja-JP");
  await page.waitForFunction(() => {
    const video = document.querySelector("dialog video");
    return (
      video?.currentSrc.endsWith("/3/ja-JP") &&
      video.readyState >= 1 &&
      Math.abs(video.duration - 36) < 0.3
    );
  });
  await playForMoment(page.locator("dialog video"));
  await button("关闭").click();
  record("首页选择剧集与市场，播放西语及日语实际成片");
  await page.getByRole("button", { name: /遗落的车票 墨西哥/ }).click();
  const translation = page.getByLabel(/^译文/);
  await translation.waitFor();
  const rewrite = "¿Aún está aquí el último tren?";
  assert.notEqual(await translation.inputValue(), rewrite);
  await translation.fill(rewrite);
  await page.getByText("有未保存修改", { exact: true }).waitFor();
  page.once("dialog", (d) => d.dismiss());
  await navigate("制作任务");
  await page.getByText("有未保存修改", { exact: true }).waitFor();
  assert.equal(await translation.inputValue(), rewrite);
  await button("保存新版本").click();
  await page
    .locator(".versionbar select option")
    .filter({ hasText: "最新版本 · V2" })
    .waitFor({ state: "attached" });
  await button("通过字幕审核").click();
  await page
    .locator(".versionbar")
    .getByText("已通过", { exact: true })
    .waitFor();
  await page.screenshot({
    path: resolve(out, "字幕工作台.png"),
    fullPage: true,
  });
  record("字幕编辑、离开提醒、新版本和审核");
  await button("片段配音").click();
  page.once("dialog", (d) => d.accept());
  await submitJob("生成全稿配音", "tts");
  await button("通过配音").waitFor({ timeout: 100000 });
  const cues = page.locator(".cue-list .cue");
  const count = await cues.count();
  assert.ok(count >= 2);
  for (let i = 0; i < count; i++) {
    await cues.nth(i).click();
    await button("通过配音").click();
    await page.locator(".take").getByText("已通过", { exact: true }).waitFor();
  }
  record("浏览器提交真实工作进程，完成 " + count + " 个片段的配音和逐段审核");
  await button("成片合成").click();
  const submitted = await submitJob("合成审核片", "render");
  await navigate("成片审核");
  await awaitCut(submitted);
  await page.waitForFunction(
    () => document.querySelector("video")?.readyState >= 1,
  );
  const duration = await media.evaluate((v) => v.duration);
  assert.ok(Math.abs(duration - 36) < 0.3);
  await playForMoment(media);
  await button("通过成片").click();
  await page.getByText("成片审核结论已保存。", { exact: true }).waitFor();
  await navigate("发布任务");
  await button("准备发布").click();
  await page.getByLabel("发布账号").fill("浏览器验收");
  await page.getByLabel("作品标题").fill("本地验收样片");
  await button("保存发布资料").click();
  const publication = page.locator("article").filter({
    has: page.getByText("本地验收样片", { exact: true }),
  });
  await publication.getByText("准备就绪", { exact: true }).waitFor();
  await publication.getByRole("button", { name: "登记结果" }).click();
  await page.getByRole("dialog").getByLabel("状态").selectOption("manual");
  await button("保存回执").click();
  await publication.getByText("人工发布中", { exact: true }).waitFor();
  await page.screenshot({
    path: resolve(out, "人工分发回执.png"),
    fullPage: true,
  });
  record("36 秒成片浏览器解码、人工审核及分发回执");
  await navigate("项目工作台");
  await button("新建项目").click();
  await page.getByLabel("项目名称").fill("浏览器上传验收");
  await button("创建项目").click();
  await page.getByRole("heading", { name: "浏览器上传验收" }).waitFor();
  await page.getByRole("dialog", { name: "上传剧集" }).waitFor();
  await page
    .getByLabel("选择剧集文件")
    .setInputFiles(resolve("samples/ep2.mp4"));
  await page.getByRole("checkbox", { name: /我有权处理/ }).check();
  await page.getByRole("button", { name: /上传并检测/ }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: /ep2 墨西哥/ }).click();
  await page.getByText(/条内封字幕轨/).waitFor();
  await page.waitForFunction(() =>
    document.querySelector(".inspection-body")?.innerText.includes("h264"),
  );
  record("新建项目、授权上传真实视频及后台媒体检测");
  await page.setViewportSize({ width: 390, height: 844 });
  await button("打开导航").click();
  await navigate("项目工作台");
  await page.getByRole("heading", { name: "项目工作台" }).waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  assert.deepEqual(errors, []);
  record("移动端导航、无横向溢出、无浏览器脚本异常");
  writeFileSync(
    resolve(out, "browser.json"),
    JSON.stringify(
      {
        checked_at: new Date().toISOString(),
        base,
        browser: browser.version(),
        checks,
        viewport_widths: viewports,
        clip_count: count,
        playback_seconds: duration,
        uncaught_errors: errors,
      },
      null,
      2,
    ) + "\n",
  );
} catch (error) {
  await page.screenshot({
    path: resolve(out, "failure-" + Date.now() + ".png"),
  });
  console.error(
    (
      await page
        .locator("main")
        .innerText()
        .catch(() => page.locator("body").innerText())
    ).slice(-1800),
  );
  throw error;
} finally {
  await browser.close();
}
