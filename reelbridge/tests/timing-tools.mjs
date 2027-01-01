import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const base = process.env.REEL_BASE_URL || "http://127.0.0.1:18747";
const out = resolve(process.env.REEL_UI_EVIDENCE || ".qa/timing");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: [
    process.env.REEL_BROWSER,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
  ].find((path) => path && existsSync(path)),
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 940 },
  reducedMotion: "reduce",
});
const checks = [],
  errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(11000);
const btn = (name) => page.getByRole("button", { name, exact: true });
const field = (name) =>
  /^(前段|后段)/.test(name)
    ? dialog.getByRole("textbox", { name, exact: true })
    : page.getByLabel(name, { exact: true });
const dialog = page.getByRole("dialog");
const source = page.getByLabel(/^原文 · /),
  target = page.getByLabel(/^译文 · /);
const shots = (name, fullPage = false) =>
  page.screenshot({ path: resolve(out, name + ".jpg"), quality: 89, fullPage });
async function api(path, method = "GET", data) {
  const response = await page.request.fetch(base + "/api/v1" + path, {
    method,
    data,
    headers: { "X-Reel-Request": "studio" },
  });
  assert.ok(response.ok(), path + " HTTP " + response.status());
  return response.json();
}
async function open(mode) {
  await btn("校时与剪辑").click();
  await dialog.waitFor();
  if (mode) await btn(mode).click();
}
async function checkLayout() {
  const issues = await dialog.evaluate((d) => {
    const result = [];
    if (
      document.documentElement.scrollWidth > innerWidth + 1 ||
      d.scrollWidth > d.clientWidth + 1
    )
      result.push("horizontal overflow");
    const nodes = [...d.querySelectorAll("button,input,textarea")].filter(
      (el) => el.getClientRects().length,
    );
    for (const [i, el] of nodes.entries()) {
      const a = el.getBoundingClientRect();
      if (a.x < 0 || a.right > innerWidth + 1)
        result.push("outside " + el.outerHTML.slice(0, 125));
      for (const other of nodes.slice(i + 1)) {
        const b = other.getBoundingClientRect();
        if (
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
        )
          result.push([
            el.outerHTML.slice(0, 95),
            other.outerHTML.slice(0, 95),
          ]);
      }
    }
    return result;
  });
  assert.deepEqual(issues, []);
}
try {
  await api("/session/start", "POST");
  const w = await api("/workspace");
  const ep = w.episodes.find((e) => e.sample && e.number === 1);
  const loc = w.localizations.find(
    (l) => l.episode === ep.id && l.locale === "es-MX",
  );
  const path = "/localizations/" + loc.id;
  const data = await api(path);
  const cues = data.revision.segments;
  const [first, second] = cues;
  await page.goto(base + "/app/#/studio/" + loc.id + "/text");
  await target.waitFor();
  await page.waitForFunction((start) => {
    const v = document.querySelector('video[aria-label="原片视频预览"]');
    return (
      v?.readyState >= 2 &&
      !v.seeking &&
      Math.abs(v.currentTime - start / 1000) < 0.08
    );
  }, first.start);
  await shots("editor", true);
  await btn("本地化成片").click();
  await page.waitForFunction(() => {
    const v = document.querySelector('video[aria-label="本地化成片预览"]');
    return v?.readyState >= 2 && !v.seeking;
  });
  const sampleTime = await field("本地化成片预览").evaluate(
    (v) => v.currentTime,
  );
  await target.fill("Me quedo en el andén.");
  await page.waitForFunction((t) => {
    const v = document.querySelector('video[aria-label="原片视频预览"]');
    return (
      v?.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - t) < 0.08
    );
  }, sampleTime);
  assert.equal(
    await page.locator(".overlay-caption").innerText(),
    "Me quedo en el andén.",
  );
  await btn("本地化成片").click();
  await field("本地化成片预览").waitFor();
  await btn("原片").click();
  await btn("撤销").click();
  assert.equal(await target.inputValue(), first.target);
  checks.push(
    "切到预制样片后编辑，自动保留播放位置并切回当前字幕，仍可主动对照或撤销",
  );
  await open("合并台词");
  assert.equal(await btn("合并为一段").isDisabled(), true);
  assert.match(await dialog.getByRole("alert").innerText(), /角色不同/);
  await btn("起止时间").click();
  for (const width of [1440, 768, 390, 320]) {
    const height = width > 500 ? 900 : 844;
    await page.setViewportSize({ width, height });
    for (const mode of ["起止时间", "整体平移", "拆分台词", "合并台词"]) {
      await btn(mode).click();
      await checkLayout();
      if ((width === 1440 || width === 390) && mode !== "合并台词")
        await shots(
          { 起止时间: "trim", 整体平移: "shift", 拆分台词: "split" }[mode] +
            "-" +
            width,
        );
    }
  }
  await btn("取消").click();
  await page.setViewportSize({ width: 1440, height: 940 });
  checks.push(
    "角色不同的片段禁止合并，四种工具在四种宽度均可操作，无输入框或按钮重叠",
  );
  const scale = field("时间轴显示范围"),
    slider = field("预览播放位置（秒）");
  await scale.selectOption("5000");
  assert.ok(
    Math.abs(
      Number(await slider.getAttribute("max")) -
        Number(await slider.getAttribute("min")) -
        5,
    ) < 0.001,
  );
  assert.equal(await page.locator(".rb-sub-block").count(), 1);
  await btn("下一段").click();
  await field("定位第 2 段").waitFor();
  assert.ok(Number(await slider.getAttribute("min")) > 0);
  await btn("上一段").click();
  await scale.selectOption("0");
  assert.equal(await page.locator(".rb-sub-block").count(), cues.length);
  await slider.fill("4.25");
  await page.waitForFunction(
    () =>
      Math.abs(document.querySelector(".rb-monitor video").currentTime - 4.25) <
      0.02,
  );
  await open();
  await btn("开始（秒）用播放位置").click();
  assert.equal(await field("开始（秒）").inputValue(), "4.25");
  await field("结束（秒）").fill(String(second.start / 1000 + 0.1));
  assert.equal(await btn("应用时间").isDisabled(), true);
  assert.match(await dialog.getByRole("alert").innerText(), /下一段/);
  await field("结束（秒）").fill("5.123");
  await btn("应用时间").click();
  assert.match(await btn("校时与剪辑").innerText(), /0:04\.250.*0:05\.123/);
  await btn("撤销").click();
  assert.equal(await page.locator(".rb-unsaved").count(), 0);
  assert.equal(await btn("保存新版本").isDisabled(), true);
  await btn("重做").click();
  assert.match(await btn("校时与剪辑").innerText(), /0:04\.250/);
  await page.keyboard.press("Control+z");
  assert.equal(await page.locator(".rb-unsaved").count(), 0);
  await page.keyboard.press("Control+Shift+z");
  assert.equal(await page.locator(".rb-unsaved").count(), 1);
  await btn("撤销").click();
  checks.push(
    "局部时间轴随播放位置移动，校时精确至毫秒，阻止重叠，按钮与键盘均可撤销重做",
  );
  await open("整体平移");
  const offset = field("平移量（秒）");
  await offset.fill("-999");
  assert.match(await dialog.getByRole("alert").innerText(), /早于片头/);
  await offset.fill("999");
  assert.match(await dialog.getByRole("alert").innerText(), /超出片尾/);
  await offset.fill("-0.345");
  await btn("平移 " + cues.length + " 段").click();
  assert.equal(await btn("重做").isDisabled(), true);
  await shots("shifted", true);
  await open("拆分台词");
  await field("拆分点（秒）").fill("0");
  assert.equal(await btn("拆成两段").isDisabled(), true);
  await field("拆分点（秒）").fill("3.623");
  for (const label of ["前段原文", "后段原文", "前段译文", "后段译文"])
    assert.ok((await field(label).inputValue()).trim());
  await field("前段原文").fill("The last train");
  await field("后段原文").fill("is still here.");
  await field("前段译文").fill("El último tren");
  await field("后段译文").fill("sigue aquí.");
  await btn("拆成两段").click();
  assert.equal(await page.locator(".cue-list .cue").count(), cues.length + 1);
  assert.equal(await target.inputValue(), "El último tren");
  await btn("下一段").click();
  assert.equal(await target.inputValue(), "sigue aquí.");
  assert.match(await btn("校时与剪辑").innerText(), /0:03\.623/);
  await btn("上一段").click();
  await open("合并台词");
  await btn("合并为一段").click();
  assert.equal(await source.inputValue(), "The last train is still here.");
  assert.equal(await target.inputValue(), "El último tren sigue aquí.");
  await btn("撤销").click();
  assert.equal(await page.locator(".cue-list .cue").count(), cues.length + 1);
  await btn("重做").click();
  assert.equal(await page.locator(".cue-list .cue").count(), cues.length);
  checks.push(
    "整体平移限制首尾边界，拆分时核对双语内容，合并和重做保留正确文本",
  );
  const saved = page.waitForResponse(
    (r) =>
      r.url().endsWith(path + "/revisions") && r.request().method() === "POST",
  );
  await btn("保存新版本").click();
  assert.equal((await saved).status(), 201);
  await page.locator(".rb-unsaved").waitFor({ state: "detached" });
  const next = await api(path);
  assert.equal(next.versions.length, data.versions.length + 1);
  assert.equal(next.revision.segments.length, cues.length);
  for (const [i, c] of next.revision.segments.entries()) {
    assert.equal(c.start, cues[i].start - 345);
    assert.equal(c.end, cues[i].end - 345);
    assert.equal(c.speaker, cues[i].speaker);
    assert.equal(c.lang, cues[i].lang);
  }
  assert.deepEqual(
    (await api(path + "?revision=" + data.revision.id)).revision.segments,
    cues,
  );
  assert.equal(await btn("撤销").count(), 0);
  await page.reload();
  await target.waitFor();
  assert.equal(await target.inputValue(), "El último tren sigue aquí.");
  await page.locator(".cue-list .cue").nth(1).click();
  page.once("dialog", (d) => d.accept());
  await btn("移除片段").click();
  assert.equal(await page.locator(".cue-list .cue").count(), cues.length - 1);
  await btn("撤销").click();
  assert.equal(await target.inputValue(), second.target);
  await target.fill("Otro texto");
  await btn("撤销").click();
  assert.equal(await target.inputValue(), second.target);
  assert.equal(await page.locator(".rb-unsaved").count(), 0);
  checks.push(
    "保存后核对每段语言、说话人和时间，旧版本不变，刷新后可撤销误删和文字替换",
  );
  await page.locator(".cue-list .cue").first().click();
  const localFirst = "El tren de mi borrador.";
  const localSecond = "La segunda frase, editada aquí.";
  const remoteThird = "La tercera frase, editada en otro lugar.";
  await target.fill(localFirst);
  await btn("下一段").click();
  await target.fill(localSecond);
  const alternative = next.revision.segments.map((cue, i) => ({
    ...cue,
    target:
      i === 0
        ? "El tren de otro borrador."
        : i === 2
          ? remoteThird
          : cue.target,
  }));
  const remote = await api(path + "/revisions", "POST", {
    base: next.revision.id,
    segments: alternative,
  });
  const conflict = page.waitForResponse(
    (r) =>
      r.url().endsWith(path + "/revisions") && r.request().method() === "POST",
  );
  await btn("保存新版本").click();
  assert.equal((await conflict).status(), 409);
  await btn("对照最新稿").click();
  assert.equal(await btn("应用到编辑稿").isDisabled(), true);
  await btn("查看全部差异").click();
  await checkLayout();
  await shots("compare-1440");
  await page.setViewportSize({ width: 390, height: 844 });
  await checkLayout();
  await shots("compare-390");
  assert.equal(await field("第 2 段台词采用我的草稿").isChecked(), true);
  assert.equal(
    await field("第 3 段台词采用最新稿 V" + remote.number).isChecked(),
    true,
  );
  await field("第 1 段台词采用我的草稿").check();
  await btn("应用到编辑稿").click();
  await page.setViewportSize({ width: 1440, height: 940 });
  assert.equal(await target.inputValue(), localSecond);
  await btn("下一段").click();
  assert.equal(await target.inputValue(), remoteThird);
  await btn("撤销").click();
  await btn("下一段").click();
  assert.equal(await target.inputValue(), cues[2].target);
  await btn("重做").click();
  const applied = page.waitForResponse(
    (r) =>
      r.url().endsWith(path + "/revisions") && r.request().method() === "POST",
  );
  await btn("保存新版本").click();
  assert.equal((await applied).status(), 201);
  const resolved = await api(path);
  assert.deepEqual(
    resolved.revision.segments.slice(0, 3).map((c) => c.target),
    [localFirst, localSecond, remoteThird],
  );
  assert.deepEqual(
    (await api(path + "?revision=" + remote.id)).revision.segments,
    alternative,
  );
  checks.push(
    "真实并发保存冲突返回 409，预选单方改动，同段冲突人工决定，撤销重做和再次保存保留双稿",
  );
  await page.reload();
  await target.waitFor();
  await target.fill("Una frase más.");
  const shorter = await api(path + "/revisions", "POST", {
    base: resolved.revision.id,
    segments: resolved.revision.segments.slice(1),
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await btn("对照最新稿").click();
  await dialog.getByText(/分段不同/).waitFor();
  assert.equal(await btn("应用到编辑稿").isDisabled(), true);
  await dialog
    .getByRole("radio", { name: new RegExp("最新稿 V" + shorter.number) })
    .check();
  await btn("采用最新稿").click();
  assert.equal(await target.inputValue(), localSecond);
  assert.equal(await page.locator(".rb-unsaved").count(), 0);
  await btn("撤销").click();
  assert.equal(await target.inputValue(), "Una frase más.");
  await btn("重做").click();
  assert.equal(await target.inputValue(), localSecond);
  checks.push("另一稿删段后不按行号强行合并，整稿选择后可撤销、重做");
  const version = page.getByRole("combobox", { name: "字幕版本", exact: true });
  await version.selectOption(next.revision.id);
  await page.getByText("正在使用历史字幕 V" + next.revision.number).waitFor();
  assert.equal(await target.inputValue(), "El último tren sigue aquí.");
  for (const stage of ["片段配音", "成片合成", "语言与字幕"]) {
    await btn(stage).click();
    await page.getByText("正在使用历史字幕 V" + next.revision.number).waitFor();
    assert.equal(await version.inputValue(), next.revision.id);
  }
  await btn("回到最新版本").click();
  assert.equal(await target.inputValue(), localSecond);
  assert.equal(await version.inputValue(), "");
  checks.push("历史稿在配音、合成及字幕工序间保持选中，可一键回到最新稿");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ checks, errors }));
  writeFileSync(
    resolve(out, "timing.json"),
    JSON.stringify({ checks, errors }, null, 2),
  );
} catch (e) {
  await shots("failure", true).catch(() => {});
  console.log(JSON.stringify({ checks, errors }));
  throw e;
} finally {
  await browser.close();
}
