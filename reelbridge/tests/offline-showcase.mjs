/** Exercise the actual file:// presentation, also after extraction outside the repo. */
import { chromium } from "playwright-core";
import { basename, resolve, join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const entry = resolve(process.argv[2] || "../outputs/幕桥体验升级/index.html");
const output = resolve(process.env.REEL_UI_EVIDENCE || ".qa/offline-showcase");
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.REEL_BROWSER,
  headless: true,
});
const errors = [],
  checks = [];
const page = await browser.newPage({
  reducedMotion: "reduce",
  acceptDownloads: true,
});
page.setDefaultTimeout(9000);
page.on("pageerror", (error) => errors.push(error.message));
page.on("requestfailed", (r) => {
  if (r.failure()?.errorText !== "net::ERR_ABORTED")
    errors.push([r.url(), r.failure()?.errorText]);
});
page.on("request", (r) => {
  if (/^https?:/.test(r.url()))
    errors.push("Unexpected network request " + r.url());
});
const click = (s) => page.locator("#" + s).click();
const testLayout = async (tag) => {
  const problems = await page.evaluate(() => {
    const faults = [];
    if (document.documentElement.scrollWidth > innerWidth + 1)
      faults.push("horizontal overflow");
    for (const element of document.querySelectorAll(
      "a,button,select,summary,h1,h2,video",
    )) {
      if (element.classList.contains("skip") || element.id === "heroClip")
        continue;
      const r = element.getBoundingClientRect();
      if (r.width && (r.left < -1 || r.right > innerWidth + 1))
        faults.push([element.id || element.innerText, r.left, r.right]);
    }
    return faults;
  });
  assert.deepEqual(problems, [], tag + " " + JSON.stringify(problems));
};
async function movie(id, file, duration, playing = true) {
  await page.waitForFunction(
    ({ id, file, duration, playing }) => {
      const video = document.getElementById(id);
      return (
        video.currentSrc.endsWith(file) &&
        video.readyState >= 2 &&
        !video.seeking &&
        (!playing || (!video.paused && video.currentTime > 0.06)) &&
        Math.abs(video.duration - duration) < 0.1 &&
        video.videoWidth > 0
      );
    },
    { id, file, duration, playing },
  );
}
async function playerControlsVisible() {
  const bounds = await page.evaluate(() =>
    ["episode", "story", "languages"].map((id) => {
      const { top, bottom } = document
        .getElementById(id)
        .getBoundingClientRect();
      return [id, Math.round(top), Math.round(bottom), innerHeight];
    }),
  );
  for (const [, top, bottom, h] of bounds)
    assert.ok(top >= -1 && bottom <= h + 1, JSON.stringify(bounds));
  return bounds;
}
const shot = (name) =>
  page.screenshot({ path: join(output, name + ".jpg"), quality: 89 });
const select = (group, key) =>
  page.locator("#" + group + ' [data-lang="' + key + '"]').click();
const names = ["ja-JP", "en-US", "es-MX", "pt-BR"];
async function download(id, source) {
  const [file] = await Promise.all([page.waitForEvent("download"), click(id)]);
  assert.ok(
    readFileSync(await file.path()).equals(readFileSync(source)),
    file.suggestedFilename(),
  );
}
try {
  for (const [width, height] of [
    [1440, 900],
    [1366, 768],
    [1024, 768],
    [844, 390],
    [768, 1024],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(pathToFileURL(entry).href);
    await page.locator("#dialogues button").first().waitFor();
    const data = await page.evaluate(() => window.MUQIAO);
    assert.equal(data.drama.length, 3);
    if (basename(entry) === "打开演示.html")
      assert.equal(data.mediaRoot, "media/");
    assert.ok(
      data.summary.tests.length >= 32 &&
        data.summary.tests.every((t) => t.code === 0),
    );
    assert.equal(await page.locator("#heroClip").isHidden(), true);
    assert.equal(await page.locator("#translation").getAttribute("open"), null);
    await testLayout("start");
    await shot("home-" + width);
    await click("startStory");
    await movie("story", "ep01-ja-JP.mp4", 36);
    const bounds = await playerControlsVisible();
    await page.evaluate(() => {
      const v = document.getElementById("story");
      v.currentTime = 3.17;
    });
    await page.waitForFunction(
      () =>
        !document.getElementById("story").seeking &&
        document
          .querySelector("#dialogues button")
          ?.getAttribute("aria-current") === "true",
    );
    await shot("film-" + width);
    await select("languages", "es-MX");
    await movie("story", "ep01-es-MX.mp4", 36);
    const from = data.drama[0].lines[0][0] / 1000;
    const switched = await page
      .locator("#story")
      .evaluate((v) => v.currentTime);
    assert.ok(Math.abs(switched - from) < 1.3, String(switched));
    await page.locator("#story").evaluate((v) => v.pause());
    await select("languages", "pt-BR");
    await movie("story", "ep01-pt-BR.mp4", 36, false);
    assert.ok(await page.locator("#story").evaluate((v) => v.paused));
    await click("openTrailer");
    for (const locale of names) {
      await select("trailerTracks", locale);
      await movie("trailer", "trailer-" + locale + ".mp4", 32);
      assert.ok(await page.locator("#story").evaluate((v) => v.paused));
    }
    await testLayout("preview");
    await shot("trailer-" + width);
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () =>
        document.getElementById("trailer").paused &&
        !document.getElementById("preview").open,
    );
    if (width === 1440 || width === 390) {
      for (const [i, ep] of data.drama.entries()) {
        await page.selectOption("#episode", String(i));
        for (const [col, lang] of names.entries()) {
          await select("languages", lang);
          const stem = "ep0" + (i + 1) + "-" + lang;
          await movie("story", stem + ".mp4", 36);
          const subtitles = await page
            .locator("#dialogues strong")
            .allTextContents();
          assert.deepEqual(
            subtitles,
            ep.lines.map((row) => row[[6, 3, 4, 5][col]]),
          );
          for (const [key, ext] of [
            ["saveVideo", ".mp4"],
            ["saveCaptions", ".srt"],
          ]) {
            const src = fileURLToPath(
              await page.locator("#" + key).evaluate((n) => n.href),
            );
            assert.equal(basename(src), stem + ext);
            assert.ok(existsSync(src));
            if (ext === ".srt")
              for (const text of subtitles)
                assert.ok(
                  readFileSync(src, "utf8").includes(text),
                  stem + " " + text,
                );
            if (i === 2 && col === 3) {
              if (ext === ".srt") await download(key, src);
              else {
                const [popup] = await Promise.all([
                  page.waitForEvent("popup"),
                  click(key),
                ]);
                await popup.waitForLoadState();
                assert.equal(fileURLToPath(popup.url()), src);
                await popup.locator("video").first().waitFor();
                await popup.close();
                assert.ok(
                  await page.locator("#story").evaluate((v) => v.paused),
                );
              }
            }
          }
          const k = (i + col + 1) % ep.lines.length;
          await page.locator("#dialogues .cue").nth(k).click();
          await page.waitForFunction(
            ({ k, at }) => {
              const video = document.getElementById("story");
              return (
                !video.paused &&
                !video.seeking &&
                Math.abs(video.currentTime - at) < 1.8 &&
                document.querySelectorAll("#dialogues .cue")[k].ariaCurrent ===
                  "true"
              );
            },
            { k, at: ep.lines[k][0] / 1000 },
          );
          await testLayout(stem);
        }
        await page.locator("#story").evaluate((v) => {
          v.currentTime = v.duration - 0.15;
          return v.play();
        });
        await page.waitForFunction(
          () => document.getElementById("story").ended,
        );
        const next = page.locator("#nextEpisode");
        assert.equal(await next.isVisible(), i < 2);
        if (i < 2) {
          await next.click();
          await movie("story", "ep0" + (i + 2) + "-pt-BR.mp4", 36);
        }
      }
      await click("startStory");
      await movie("story", "ep01-pt-BR.mp4", 36);
      await page.locator("#translation summary").click();
      for (const link of await page.locator("#translation a[download]").all()) {
        const path = fileURLToPath(await link.evaluate((a) => a.href));
        const [file] = await Promise.all([
          page.waitForEvent("download"),
          link.click(),
        ]);
        assert.ok(
          readFileSync(await file.path()).equals(readFileSync(path)),
          basename(path),
        );
      }
      for (const [k, segment] of data.lines.entries()) {
        await page.locator("#cueList button").nth(k).click();
        await page.waitForFunction(
          ({ k, at }) => {
            const v = document.getElementById("film");
            return (
              document.getElementById("story").paused &&
              !v.paused &&
              !v.seeking &&
              v.readyState >= 2 &&
              Math.abs(v.currentTime - at) < 1.9 &&
              document.querySelectorAll("#cueList button")[k].ariaCurrent ===
                "true"
            );
          },
          { k, at: segment.start / 1000 },
        );
      }
      await page.locator("#translation summary").click();
      await page.waitForFunction(() => document.getElementById("film").paused);
      for (const b of await page.locator("#routes button").all()) {
        await b.click();
        for (const device of ["desktop", "mobile"]) {
          await click(device);
          for (const state of ["before", "after"]) {
            await click(state);
            await page.locator("#photo").evaluate((img) => img.decode());
            await click("shot");
            await page.locator("#large").evaluate((img) => img.decode());
            await page.keyboard.press("Escape");
            await page.locator("#zoom").waitFor({ state: "hidden" });
          }
        }
      }
      await page.locator("details.more summary").click();
      for (const b of await page.locator("#tools button").all()) {
        await b.click();
        await page.locator("#large").evaluate((img) => img.decode());
        await click("close");
      }
    }
    for (const b of await page.locator("#evidence summary").all())
      await b.click();
    await testLayout("records");
    assert.equal(
      await page.locator("#groups .row").count(),
      data.summary.tests.length,
    );
    assert.equal(await page.locator("#sounds .row").count(), 30);
    assert.equal(await page.locator("#lipChecks .row").count(), 16);
    const checked = JSON.parse(
      readFileSync(new URL("evidence/lip-sync.json", page.url()), "utf8"),
    );
    assert.deepEqual(data.lips, checked.videos);
    const flagged = checked.videos.flatMap((v) =>
      v.dialogue.filter((q) => !q.windows || Math.abs(q.offset_ms) > 40),
    );
    assert.equal(
      await page.locator("#lipChecks button.line-check").count(),
      flagged.length,
    );
    if (width === 1440 || width === 390) {
      const reviewed = new Set();
      for (const button of await page
        .locator("#lipChecks button.line-check")
        .all()) {
        const file = await button.getAttribute("data-review");
        const seconds = Number(await button.getAttribute("data-at")) / 1000;
        const trailer = file.startsWith("trailer-");
        await button.click();
        await page.waitForFunction(
          ({ file, seconds, trailer }) => {
            const v = document.getElementById(trailer ? "trailer" : "story");
            return (
              v.readyState >= 2 &&
              !v.paused &&
              !v.seeking &&
              v.currentSrc.endsWith(file) &&
              Math.abs(v.currentTime - seconds) < 1.7
            );
          },
          { file, seconds, trailer },
        );
        const player = trailer ? "trailer" : "story";
        assert.ok(await page.locator("#lineReview").isVisible());
        if (!reviewed.has(player)) {
          reviewed.add(player);
          await testLayout("line review " + player);
          assert.ok(
            await page.locator("#" + player).evaluate((v) => !v.controls),
          );
          await click("linePlay");
          assert.ok(await page.locator("#" + player).evaluate((v) => v.paused));
          await shot("review-" + player + "-" + width);
          await page.keyboard.press("Space");
          assert.ok(
            await page.locator("#" + player).evaluate((v) => !v.paused),
          );
          const until = Number(await button.getAttribute("data-until")) / 1000;
          await page.waitForFunction(
            ({ player, until }) => {
              const v = document.getElementById(player);
              return (
                v.paused && !v.seeking && Math.abs(v.currentTime - until) < 0.09
              );
            },
            { player, until },
          );
          for (const [control, speed] of [
            ["lineSlow", 0.5],
            ["lineAgain", 1],
          ]) {
            await click(control);
            await page.waitForFunction(
              ({ player, seconds, speed }) => {
                const v = document.getElementById(player);
                return (
                  v.playbackRate === speed &&
                  !v.paused &&
                  !v.seeking &&
                  v.currentTime >= seconds &&
                  v.currentTime < seconds + 1
                );
              },
              { player, seconds, speed },
            );
          }
          await click("lineBack");
        } else if (trailer) await page.keyboard.press("Escape");
        else await click("lineBack");
        // Escape hides the dialog before its close event restores the player.
        // Wait for exitReview to hide the toolbar itself, even inside a closed dialog.
        await page.waitForFunction(() => document.getElementById("lineReview").hidden);
        await page.locator("#lineReview").waitFor({ state: "hidden" });
        assert.equal(
          await button.evaluate((b) => b === document.activeElement),
          true,
        );
        assert.ok(
          await page
            .locator("#" + player)
            .evaluate((v) => v.paused && v.controls),
        );
      }
    }
    assert.equal(await page.locator("#tools img[data-slug]").count(), 12);
    assert.match(
      await page.locator("#timingCheck").innerText(),
      /口型推迟 160 毫秒/,
    );
    assert.equal(
      await page
        .locator('#lipEvidence a[href="evidence/studio-alignment.json"]')
        .count(),
      1,
    );
    const hrefs = await page
      .locator("a[href]")
      .evaluateAll((links) => links.map((a) => a.href));
    for (const link of hrefs)
      if (link.startsWith("file:"))
        assert.ok(existsSync(fileURLToPath(link)), link);
    checks.push({
      width,
      height,
      bounds,
      links: hrefs.length,
      allFilms: width === 1440 || width === 390,
    });
    console.log("PASS", width, height);
  }
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(pathToFileURL(entry).href);
  await page.waitForFunction(
    () => document.getElementById("heroClip").currentTime > 0.1,
  );
  const home = page.url();
  await page.goto(new URL("#lipEvidence", home).href);
  await page.waitForFunction(() => document.getElementById("lipEvidence").open);
  await shot("review-flags");
  await page.goto(new URL("#translation", home).href);
  await page.waitForFunction(() => document.getElementById("translation").open);
  await page.goto(new URL("voice-credits.html", home).href);
  assert.ok(await page.locator("#original article").isHidden());
  const [notice] = await Promise.all([
    page.waitForEvent("download"),
    page.locator(".download").click(),
  ]);
  assert.ok(
    readFileSync(await notice.path()).equals(
      readFileSync("public/voice-credits.txt"),
    ),
  );
  await click("play");
  await page.waitForFunction(
    () => document.querySelector("audio").currentTime > 0.12,
  );
  await page.locator("#original summary").click();
  assert.ok(
    (await page.locator("#original article").innerText()).includes(
      "Some rights reserved",
    ),
  );
  await testLayout("credits");
  await page.getByText("返回演示").first().click();
  await page.locator("#startStory").waitFor();
  await click("compareLips");
  await page.locator("#watchReel").waitFor();
  await page.locator("#play").click();
  await page.waitForFunction(() => !document.querySelector("video").paused);
  const [reel] = await Promise.all([
    page.waitForEvent("popup"),
    click("watchReel"),
  ]);
  await reel.waitForLoadState();
  assert.equal(new URL(reel.url()).pathname.split("/").pop(), "compare.mp4");
  await reel.waitForFunction(() => {
    const movie = document.querySelector("video");
    return (
      movie?.readyState >= 2 &&
      movie.duration === 29 &&
      movie.videoWidth === 1080 &&
      movie.videoHeight === 1080
    );
  });
  assert.ok(await page.locator("video").evaluate((v) => v.paused));
  await reel.close();
  for (const [width, height] of [
    [1366, 768],
    [390, 844],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await testLayout("lip comparison");
    assert(
      await page.evaluate(() => {
        const video = document.querySelector("video");
        return (
          !video.controls &&
          document.querySelector(".bar").getBoundingClientRect().top >=
            video.getBoundingClientRect().bottom
        );
      }),
      "Playback controls must never cover the actors' mouths",
    );
    await page.getByRole("button", { name: "播放", exact: true }).click();
    await page.getByRole("button", { name: "暂停", exact: true }).click();
    await page.locator("#seek").focus();
    await page.keyboard.press("End");
    await page.getByRole("button", { name: "静音", exact: true }).click();
    assert(await page.locator("video").evaluate((v) => v.muted));
    await page.getByRole("button", { name: "打开配音", exact: true }).click();
    if (await page.locator("#full").isVisible()) {
      await page.locator("#full").click();
      await page.getByRole("button", { name: "退出全屏", exact: true }).click();
      await page.waitForFunction(() => !document.fullscreenElement);
    }
    await page.locator("#slow").click();
    assert.equal(
      await page.locator("video").evaluate((v) => v.playbackRate),
      0.5,
    );
    for (const actor of ["lin", "zhou"]) {
      await page.locator('[data-role="' + actor + '"]').click();
      for (const code of ["ja-JP", "es-MX", "pt-BR", "en-US"]) {
        const lang = page.locator('button[data-code="' + code + '"]');
        await lang.click();
        await page.waitForFunction(
          ({ code, actor }) => {
            const v = document.querySelector("video");
            const prefix = actor === "zhou" ? "zhou-" : "";
            return (
              v.currentSrc.endsWith("/lips/" + prefix + code + ".mp4") &&
              v.currentTime > 0.12 &&
              !v.paused &&
              !v.seeking &&
              v.videoWidth === 864 &&
              Math.abs(v.duration - (actor === "zhou" ? 4 : 3.25)) < 0.08
            );
          },
          { code, actor },
        );
        assert.equal(await page.locator(".line").getAttribute("lang"), code);
        assert.equal(
          await page.locator(".line").innerText(),
          await lang.getAttribute(actor === "zhou" ? "data-zhou" : "data-line"),
        );
        assert.equal(
          await page.locator("video").evaluate((v) => v.playbackRate),
          0.5,
        );
        await testLayout("lip-" + actor + "-" + code);
      }
      if (width !== 320) {
        await page.locator("video").evaluate((v) => {
          v.pause();
          v.currentTime = 1.6;
        });
        await page.waitForFunction(
          () => !document.querySelector("video").seeking,
        );
        await shot("compare-" + actor + "-" + width);
      }
    }
    await page.locator("#slow").click();
    await page.getByRole("button", { name: "暂停", exact: true }).click();
    assert.equal(
      await page.locator("video").evaluate((v) => v.playbackRate),
      1,
    );
  }
  await page.getByText("返回演示").first().click();
  await page.locator("#story").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS offline local media, language switching, cue seek, downloads, gallery and notice",
  );
} finally {
  writeFileSync(
    join(output, "results.json"),
    JSON.stringify({ checks, errors }, null, 2),
  );
  await browser.close();
}
