/** Assemble the actual 24 fps A/B clips. Chromium only draws the type outside
 * the picture. FFmpeg keeps the frame count and original 48 kHz dialogue clock.
 * Usage: node scripts/lip_reel.mjs .qa/lips/四语口型对比.mp4
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  unlinkSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../", import.meta.url));
const target = resolve(
  process.argv[2] || join(root, ".qa/lips/四语口型对比.mp4"),
);
assert(
  target.endsWith(".mp4") &&
    !existsSync(target) &&
    !existsSync(target + ".json"),
  "Choose a new MP4 filename",
);
mkdirSync(dirname(target), { recursive: true });
const temp = mkdtempSync(join(dirname(target), "reel-"));
const ff = (name) => {
  const path = join(root, ".tools", name + ".exe");
  return existsSync(path) ? path : name;
};
const probe = (path) =>
  JSON.parse(
    execFileSync(
      ff("ffprobe"),
      ["-v", "error", "-print_format", "json", "-show_streams", path],
      { encoding: "utf8", windowsHide: true },
    ),
  ).streams;
const sha = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const languages = [
  ["ja-JP", "日语", 6],
  ["es-MX", "西班牙语", 4],
  ["pt-BR", "葡萄牙语", 5],
  ["en-US", "英语", 3],
];
const parts = [
  ["", 0, "末班车还没开吗？", 78],
  ["zhou-", 3, "这座站台二十年前就停用了。", 96],
];
const lines = JSON.parse(
  readFileSync(join(root, "samples/script.json"), "utf8"),
)[0].lines;
const logo = readFileSync(join(root, "public/muqiao-logo.png")).toString(
  "base64",
);
const readout = { fps: 24, audio_rate: 48000, clips: [] };
const styles = `
*{box-sizing:border-box}
html,body{margin:0;background:none}
body{color:#f3f6fb;font:500 34px/1.2 'Segoe UI','Microsoft YaHei',sans-serif}
header,footer{position:absolute;left:0;width:1080px;background:#0d1015}
header{top:0;height:164px}
.brand,.sides,.quote,nav{display:flex;align-items:center}
.brand{margin:0 44px;height:94px;gap:30px;border-bottom:2px solid #28313e}
.brand img{width:213px;filter:invert(1) hue-rotate(180deg)}
.brand b{font-size:35px;letter-spacing:1px;margin-left:auto}
.brand span{font-size:29px;color:#a9b1bf}
.sides{height:70px;justify-content:space-around;text-align:center}
.sides span{flex:1;color:#d3d9e2;font-weight:600}
.sides span+span{color:#94c6ff}
footer{top:772px;height:308px;text-align:center}
.phrase{font-size:48px;font-weight:600;white-space:nowrap;display:inline-block;line-height:1.3;letter-spacing:-.5px}
.phrase:lang(ja-JP){font-family:'Yu Gothic','Microsoft YaHei',sans-serif;font-weight:700}
.words{display:flex;align-items:center;justify-content:center;height:96px;padding-top:29px}
.quote{height:77px;gap:20px;justify-content:center;color:#c3cbd6;font-size:35px}
.quote b{font-weight:600;color:#95c5ff}
.quote i{height:28px;width:2px;background:#424c5b}
nav{position:absolute;top:195px;left:36px;width:1008px;gap:16px;color:#919aa8;font-size:33px}
nav span{width:240px;line-height:66px}
nav .selected{color:#a0ccff;font-weight:700}
`;
async function frame(page, file, role, translation, locale, phrase, index) {
  await page.setContent(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>${styles}</style>
 <body><header><div class="brand"><img src="data:image/png;base64,${logo}"/><b>数字人口型同步</b><span>《末班站台》</span></div>
 <div class="sides"><span>原画</span><span>同步后</span></div></header>
 <footer><div class="words"><div class="phrase"></div></div><div class="quote"><b></b><i></i><span></span></div>
 <nav>${languages.map(([, label], i) => '<span class="' + (i === index ? "selected" : "") + '">' + label + "</span>").join("")}</nav></footer></body></html>`);
  await page.evaluate(
    async ({ role, translation, phrase, locale }) => {
      const line = document.querySelector(".phrase");
      line.lang = locale;
      line.textContent = phrase;
      document.querySelector(".quote b").textContent = role;
      document.querySelector(".quote span").textContent = translation;
      await document.fonts.ready;
      for (let size = 48; line.scrollWidth > 1004 && size >= 38; size--)
        line.style.fontSize = size + "px";
      if (line.scrollWidth > 1004) throw new Error("Caption overflow");
    },
    { role, translation, phrase, locale },
  );
  await page.screenshot({ path: file, omitBackground: true });
}
const inputs = [],
  filters = [],
  av = [];
let start = 0;
try {
  const browser = await chromium.launch({
    headless: true,
    executablePath: [
      process.env.REEL_BROWSER,
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      "/usr/bin/chromium",
    ].find((p) => p && existsSync(p)),
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1080, height: 1080 },
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
    });
    for (const [prefix, idx, translation, n] of parts) {
      for (const [index, [locale, , column]] of languages.entries()) {
        const i = av.length;
        const file = prefix + locale + ".mp4";
        const path = join(root, "public/lips", file);
        const text = join(temp, "type" + i + ".png");
        const [v, a] = probe(path);
        assert.equal(v.r_frame_rate, "24/1");
        assert.equal(+v.nb_frames, n);
        assert.equal(+a.sample_rate, 48000);
        assert.equal(+a.channels, 1);
        assert.ok(
          Math.abs(+a.duration - n / 24) < 0.001 && +a.start_time === 0,
        );
        const role = lines[idx][2];
        const phrase = lines[idx][column];
        await frame(page, text, role, translation, locale, phrase, index);
        inputs.push(
          "-threads",
          "1",
          "-i",
          path,
          "-framerate",
          "24",
          "-i",
          text,
        );
        // The transparent aperture leaves 608 rows of moving picture untouched by the titles.
        const bars = languages
          .map(
            (_, j) =>
              "drawbox=x=" +
              (36 + j * 256) +
              ":y=1044:w=240:h=6:c=0x394557:t=fill",
          )
          .join(",");
        filters.push(
          `[${i * 2}:v]trim=end_frame=${n},setpts=N/(24*TB),scale=1080:608:flags=lanczos,setsar=1,pad=1080:1080:0:164[film${i}]`,
          `[${2 * i + 1}:v]format=yuva420p[title${i}]`,
          `[film${i}][title${i}]overlay=0:0:eof_action=repeat,drawbox=x=538:y=164:w=4:h=608:c=0x0d1015:t=fill,${bars}[stage${i}]`,
          `color=s=240x6:r=24:d=4:c=0x394557[track${i}]`,
          `color=s=240x6:r=24:d=4:c=0x97c7ff[fill${i}]`,
          `[track${i}][fill${i}]overlay=x='-w+w*n/${n}':y=0[bar${i}]`,
          `[stage${i}][bar${i}]overlay=x=${36 + index * 256}:y=1044:shortest=1[v${i}]`,
          `[${i * 2}:a]atrim=end_sample=${n * 2000},asetpts=N/SR/TB[a${i}]`,
        );
        av.push(`[v${i}][a${i}]`);
        readout.clips.push({
          file,
          role,
          locale,
          phrase,
          translation,
          start,
          frames: n,
          sha256: sha(path),
        });
        start += n;
      }
    }
  } finally {
    await browser.close();
  }
  filters.push(av.join("") + "concat=n=8:v=1:a=1[v][a]");
  const movie = join(temp, "comparison.mp4");
  execFileSync(
    ff("ffmpeg"),
    [
      "-nostdin",
      "-v",
      "error",
      "-filter_complex_threads",
      "2",
      ...inputs,
      "-filter_complex",
      filters.join(";"),
      "-map",
      "[v]",
      "-map",
      "[a]",
      "-map_metadata",
      "-1",
      "-metadata:s:a:0",
      "language=mul",
      "-metadata",
      "title=幕桥 · 数字人口型同步 · 末班站台",
      "-metadata",
      "comment=AI 短剧《末班站台》。左右画面同时使用对应语言的合成配音，右侧使用 MuseTalk 1.5 重绘口型。",
      "-c:v",
      "libx264",
      "-threads",
      "3",
      "-crf",
      "15",
      "-preset",
      "fast",
      "-pix_fmt",
      "yuv420p",
      "-r",
      "24",
      "-c:a",
      "aac",
      "-b:a",
      "160k",
      "-movflags",
      "+faststart",
      movie,
    ],
    { windowsHide: true, stdio: ["ignore", "inherit", "inherit"] },
  );
  const [v, a] = probe(movie);
  assert.equal(+v.nb_frames, start);
  assert.equal(+v.duration, 29);
  assert.equal(+a.duration, 29);
  assert.equal(+v.start_time, 0);
  assert.equal(+a.start_time, 0);
  readout.sha256 = sha(movie);
  readout.frames = start;
  readout.duration = 29;
  writeFileSync(target + ".json", JSON.stringify(readout, null, 2) + "\n", {
    flag: "wx",
  });
  renameSync(movie, target);
  console.log("PASS", start, "frames, 29 s, 8 matched clips", readout.sha256);
} finally {
  for (let i = 0; i < 8; i++) {
    const text = join(temp, "type" + i + ".png");
    if (existsSync(text)) unlinkSync(text);
  }
  if (!existsSync(join(temp, "comparison.mp4"))) rmdirSync(temp);
}
