"use strict";
const id = (value) => document.getElementById(value);
const create = (tag, text) => {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
};
const report = window.MUQIAO;
const film = id("film");
const time = (seconds) =>
  [Math.floor(seconds / 60), Math.floor(seconds % 60)]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
function play(at) {
  if (at != null) film.currentTime = at;
  film.play().catch((e) => {
    if (e.name !== "AbortError")
      id("filmDesc").textContent =
        "当前浏览器未能播放，请下载下方的 MP4 文件查看。";
  });
}
function openProof() {
  if (!["#translation", "#lipEvidence"].includes(location.hash)) return;
  const proof = id(location.hash.slice(1));
  proof.open = true;
  proof.scrollIntoView({ block: "start", behavior: "instant" });
}
addEventListener("hashchange", openProof);
if (location.hash) requestAnimationFrame(openProof);
id("translation").addEventListener("toggle", () => {
  if (!id("translation").open) film.pause();
});
const lines = report.lines.map((c) => {
  const b = document.createElement("button");
  b.className = "cue";
  const es = create("span", c.source),
    ja = create("strong", c.target);
  es.lang = "es-MX";
  ja.lang = "ja";
  b.append(
    create("time", time(c.start / 1000)),
    es,
    create("small", c.speaker),
    ja,
  );
  b.onclick = () => {
    play(c.start / 1000);
    if (film.getBoundingClientRect().top < 0)
      film.scrollIntoView({ block: "center" });
  };
  id("cueList").append(b);
  return b;
});
let last = -1;
function sync() {
  id("clock").textContent = time(film.currentTime) + " / 00:36";
  const ms = film.currentTime * 1000;
  const i = report.lines.findIndex((c) => c.start <= ms && ms < c.end);
  if (i === last) return;
  last = i;
  lines.forEach((b, n) => b.setAttribute("aria-current", String(n === i)));
  if (i >= 0) {
    const box = id("cueList"),
      r = lines[i].getBoundingClientRect(),
      br = box.getBoundingClientRect();
    if (r.bottom > br.bottom || r.top < br.top)
      box.scrollTop += r.top - br.top - 4;
  }
}
film.addEventListener("timeupdate", sync);
film.addEventListener("seeked", sync);
const routes = [
  [
    "dashboard",
    "工作台",
    "导入视频、只翻译字幕、用样片体验。上次编辑到哪一步，下面就显示下一步。",
  ],
  [
    "text",
    "校对字幕",
    "左侧听原声，右侧直接改译文。点击「试听整集日语」预听当前稿，切换语言可以转译。",
  ],
  [
    "voice",
    "试听配音",
    "打开「数字人口型同步」，点「试看片段」放大嘴部。多人同框可指定说话人，旁白选「画外音」。",
  ],
  [
    "make",
    "预览下载",
    "点击口型结果可跳到保留原画的位置。已有多种语言的成片时，可在同一秒来回切换。审核通过即可下载。",
  ],
  [
    "convert",
    "字幕快译",
    "只有文件或对白就能翻译。检查漏译、批量替换、导出双语字幕都留在同一页。",
  ],
  [
    "projects",
    "我的项目",
    "先看每部剧的进度，需要时展开其他剧集与语言，或按名称、剧集和目标语言筛选。",
  ],
  [
    "home",
    "官网",
    "四语预告和三集短剧均能直接播放。点「进入工作台」开始制作。",
  ],
];
const selected = (el, yes) => el.setAttribute("aria-pressed", String(yes));
let route = 0,
  before = false,
  mobile = matchMedia("(max-width:660px)").matches;
function render() {
  const [file, label, note] = routes[route];
  for (const [key, active] of [
    ["before", before],
    ["after", !before],
    ["mobile", mobile],
    ["desktop", !mobile],
  ])
    selected(id(key), active);
  [...id("routes").children].forEach((b, i) => selected(b, i === route));
  id("caption").textContent = before
    ? "上一版截图。切换到「新版」查看同一环节的变化。"
    : note;
  id("photo").src =
    "screens/" +
    (before ? "before-" : "") +
    file +
    "-" +
    (mobile ? 390 : 1440) +
    ".jpg";
  for (const img of id("tools").querySelectorAll("img[data-slug]"))
    img.src =
      "screens/" + img.dataset.slug + (mobile ? "-390.jpg" : "-1440.jpg");
  id("photo").alt = [
    label,
    before ? "改版前" : "新版",
    mobile ? "手机" : "桌面",
  ].join(" · ");
}
function enlarge(src, name) {
  id("story").pause();
  film.pause();
  id("large").src = src;
  id("large").alt = name;
  id("large").className = "";
  id("zoomTitle").textContent = name;
  id("zoom").showModal();
  id("large").parentNode.scrollTo(0, 0);
}
routes.forEach(([, label], i) => {
  const b = create("button", label);
  b.onclick = () => {
    route = i;
    render();
  };
  id("routes").append(b);
});
id("before").onclick = () => {
  before = true;
  render();
};
id("after").onclick = () => {
  before = false;
  render();
};
id("mobile").onclick = () => {
  mobile = true;
  render();
};
id("desktop").onclick = () => {
  mobile = false;
  render();
};
id("shot").onclick = () => enlarge(id("photo").src, id("photo").alt);
id("large").onclick = () => id("large").classList.toggle("full");
id("close").onclick = () => id("zoom").close();
for (const [slug, name] of [
  ["synced", "试做单句与放大口型"],
  ["timing", "微调一句的嘴部动作"],
  ["draft", "直接试播修改后的译文"],
  ["compare", "同一时刻切换四种语言"],
  ["render", "同步进度与成片审核"],
  ["start", "从视频开始"],
  ["editor-text-top", "精细编辑与校时"],
  ["language", "西语一键转日语"],
  ["dashboard-guide", "新手指南"],
  ["dashboard-search", "快捷搜索"],
  ["check", "扫描漏译与数字差异"],
  ["replace", "预览批量替换"],
]) {
  const b = create("button", ""),
    img = create("img", "");
  img.loading = "lazy";
  img.dataset.slug = slug;
  img.alt = "";
  b.append(img, create("span", name + " ↗"));
  b.onclick = () =>
    enlarge(
      "screens/" + slug + "-" + (mobile ? 390 : 1440) + ".jpg",
      name + (mobile ? " · 手机" : " · 桌面"),
    );
  id("tools").append(b);
}
render();
const { totals: t, summary: s } = report;
id("date").textContent = new Date(s.finished).toLocaleDateString("zh-CN");
id("result").textContent =
  s.tests.filter((x) => x.code === 0).length +
  " / " +
  s.tests.length +
  " 组测试通过";
id("scope").textContent =
  "在独立数据库和本机制作进程中复验。三集、四种语言共生成 " +
  report.renderCount +
  " 条新成片。另有一次从改写西语字幕到日语交付包的完整操作，解码识别为日语。";
id("geometry").textContent =
  "使用 Chrome " +
  t.browser +
  " 检查官网 " +
  t.pages +
  " 页、" +
  t.languages +
  " 种语言、" +
  t.widths.join(" / ") +
  " 像素四种宽度，另查账号页 " +
  t.accounts +
  " 组和运营后台 " +
  t.operations +
  " 组。工作区检查 " +
  t.pairs.toLocaleString("zh-CN") +
  " 对控件位置并执行 " +
  t.hits.toLocaleString("zh-CN") +
  " 次点击命中检查。简易制作四个环节共检查 " +
  t.guided +
  " 组布局，下一步按钮均在首屏内。";
for (const [n, title] of [
  [t.public, "官网布局组合"],
  [t.studio, "工作区布局组合"],
  [report.renderCount, "新生成的四语成片"],
  [report.audioCount, "解码复核的音轨"],
]) {
  const el = create("div", "");
  el.className = "stat";
  el.append(create("b", n), create("small", title));
  id("stats").append(el);
}
const names = {
  "guided.mjs": "简易制作、试听和交付",
  "guided-languages.mjs": "简易制作换语言与导入原片",
  "hero-motion.mjs": "动态封面和节省流量模式",
  "voice-credits.mjs": "声线授权、试听与英文原文",
  "guided.py": "分步确认与权限控制",
  "layout-stress.mjs": "控件遮挡、越界和点击区域",
  "language-journey.mjs": "西语改稿转日语并打包",
  "lip-sync.mjs": "单句、整集口型与换语对比",
  "lip_selection.py": "多人物、画外音与照片保护",
  "lip_import.py": "横屏视频上传与口型处理",
  "first-project.mjs": "空白项目到首个译制版本",
  "onboarding.mjs": "文件、试译和新手引导",
  "human-recording.mjs": "模拟录音、试听、取消与保存",
  "production-tools.mjs": "单句重译、音轨与审核",
  "browser.mjs": "工作区核心操作",
  "review-progress.mjs": "合成进度、失败与批注保留（模拟状态）",
  "studio-workbench.mjs": "编辑器双主题与交互",
  "timing-tools.mjs": "校时、撤销与两份稿件冲突",
  "proofreading.mjs": "手动补译、定位问题与批量替换",
  "subtitle-import.mjs": "多编码字幕和异常文件",
  "workspace-navigation.mjs": "导航、键盘焦点与搜索",
  "project-resources.mjs": "素材、项目与版式",
  "marketing-pages.mjs": "官网五语页面",
  "premiere.mjs": "四语试听与样片互动",
  "accounts-browser.mjs": "注册、验证和重置密码",
  "quick_start.py": "成对导入、转录和异常回滚",
  "translation.py": "翻译语种、原文和版本保护",
  "accounts.py": "账号与权限",
  "project_resources.py": "项目术语、声线与多人修改",
  "review_notes.py": "按时间点批注和复审",
  "ops.py": "运营后台权限和操作",
  "ops_browser.py": "运营后台浏览器检查",
  "distribution.py": "人工分发与回执模拟",
  "check_delivery.py": "审核版本交付包核对",
  "acceptance.py": "三集四语完整制作",
  "check_samples.py": "素材摘要、解码和语种复检",
};
function row(parent, label, file, result, detail) {
  const r = create("div", "");
  r.className = "row";
  const description = create("div", label);
  description.append(create("small", file));
  r.append(description, create("span", result), create("time", detail));
  id(parent).append(r);
  return description;
}
s.tests.forEach((test) =>
  row(
    "groups",
    names[test.name] || test.name,
    test.name,
    test.code === 0 ? "通过" : "需检查",
    test.seconds.toFixed(1) + " 秒",
  ),
);
const lang = { ja: "日语", es: "西班牙语", pt: "葡萄牙语", en: "英语" };
const checked = report.lips || [];
const improved = checked.filter(
  (r) => r.localized.score > r.source.score,
).length;
const total = checked.reduce((sum, r) => sum + r.processed_frames, 0);
id("lipScope").textContent =
  "三集正片和一支预告片，四种配音，共 " +
  checked.length +
  " 条视频。共调整 " +
  total.toLocaleString("zh-CN") +
  " 帧，" +
  improved +
  " 条视频的匹配分差比同步前高。";
const timing = report.timingCheck;
if (timing) {
  id("timingCheck").textContent =
    "在工作台用同一句日语试做两次，第二次只把口型推迟 " +
    timing.requested_delay_ms +
    " 毫秒。两版音轨完全相同，检测到的口型变化为 " +
    timing.observed_delay_ms +
    " 毫秒。";
}
// A whole-film score can hide short, uncertain lines. Link back to the
// actual local files so a reviewer can inspect the actor at that time.
const cuesToCheck = (item) =>
  item.dialogue.filter((cue) => !cue.windows || Math.abs(cue.offset_ms) > 40);
const cueCount = checked.reduce((sum, item) => sum + item.dialogue.length, 0);
const needsReview = checked.reduce(
  (sum, item) => sum + cuesToCheck(item).length,
  0,
);
id("lineScope").textContent =
  "逐句检查 " +
  cueCount +
  " 段，建议复看 " +
  needsReview +
  " 段。点对白编号，单独播放这一句。转身和停顿会影响测量，建议结合画面判断。";
for (const item of checked) {
  const [cut, locale] = item.video.split("-");
  const title =
    cut === "trailer" ? "预告" : "第 " + Number(cut.slice(2)) + " 集";
  const detail = row(
    "lipChecks",
    title + " · " + lang[locale],
    "重绘 " + item.processed_frames + " 帧",
    item.source.score.toFixed(2) + " → " + item.localized.score.toFixed(2),
    item.localized.offset_ms + " 毫秒",
  );
  for (const entry of cuesToCheck(item)) {
    const button = create("button", "复看第 " + entry.cue + " 句");
    button.className = "line-check";
    button.setAttribute(
      "aria-label",
      title + " · " + lang[locale] + " · " + button.textContent,
    );
    button.dataset.review = item.video;
    button.dataset.at = String(entry.from_ms);
    button.dataset.until = String(entry.to_ms);
    button.dataset.cue = entry.cue;
    detail.append(button);
  }
}
report.matrix.forEach(([filename, language, ms, p], i) => {
  const type =
    i < 12
      ? "预制样片"
      : i < 24
        ? "本轮重制"
        : i < 28
          ? "官网精剪"
          : filename.startsWith("preview")
            ? "整集试配"
            : "交付成片";
  row(
    "sounds",
    type + " · " + lang[language],
    filename,
    time(ms / 1000),
    (p * 100).toFixed(1) + "%",
  );
});
