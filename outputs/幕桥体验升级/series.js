"use strict";
// No requests to a server. The verification film has its own separate cues and timecodes.
(() => {
  const el = (name) => document.getElementById(name);
  const { drama, mediaRoot, previewAt } = window.MUQIAO;
  const story = el("story"),
    trailer = el("trailer"),
    sheet = el("preview"),
    select = el("episode");
  const list = el("dialogues"),
    next = el("nextEpisode");
  const names = {
    "ja-JP": "日语",
    "en-US": "英语",
    "es-MX": "西语",
    "pt-BR": "葡语",
  };
  const columns = { "en-US": 3, "es-MX": 4, "pt-BR": 5, "ja-JP": 6 };
  const stamp = (t) => "00:" + String(Math.floor(t)).padStart(2, "0");
  const players = [story, el("film"), trailer];
  const paragraph = (type, value) => {
    const node = document.createElement(type);
    node.textContent = value;
    return node;
  };
  let episode = 0,
    lang = "ja-JP",
    previewLanguage = lang,
    last = -1;
  const clips = new Map();
  // Chrome treats file:// links as separate origins. Keep the film open in
  // another tab, and download exact subtitle bytes without fetching local files.
  function externalFilm(link, label) {
    link.removeAttribute("download");
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = label + " ↗";
    link.title = "在新标签页打开视频，可用播放器菜单另存";
    link.onclick = () => players.forEach((video) => video.pause());
  }
  if (location.protocol === "file:") {
    externalFilm(
      document.querySelector('#translation a[href$=".mp4"]'),
      "打开日语成片",
    );
    for (const link of document.querySelectorAll(
      "#saveCaptions, #translation a[download]",
    )) {
      link.addEventListener("click", (event) => {
        const filename = decodeURIComponent(link.href.split("/").pop());
        const source = window.MUQIAO.captionFiles?.[filename];
        if (source == null) return;
        event.preventDefault();
        const file = document.createElement("a");
        file.download = link.download || filename;
        file.href =
          "data:application/octet-stream;charset=utf-8," +
          encodeURIComponent(source);
        document.body.append(file);
        file.click();
        file.remove();
      });
    }
  }
  function syncButtons(group, locale) {
    for (const b of el(group).children)
      b.setAttribute("aria-pressed", String(b.dataset.lang === locale));
  }
  function options(group, change) {
    for (const [key, name] of Object.entries(names)) {
      const button = paragraph("button", name);
      button.dataset.lang = key;
      button.onclick = () => change(key);
      el(group).append(button);
    }
  }
  for (const video of players)
    video.addEventListener("play", () => {
      for (const other of players) if (other !== video) other.pause();
    });
  const toolbar = el("lineReview");
  let review = null;
  function exitReview(back = false) {
    if (!review) return;
    const { video, button, rate, raf } = review;
    review = null;
    cancelAnimationFrame(raf);
    video.playbackRate = rate;
    video.controls = true;
    toolbar.hidden = true;
    if (back) {
      video.pause();
      if (sheet.open) sheet.close();
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }
  function followLine() {
    if (!review) return;
    const { video, end } = review;
    cancelAnimationFrame(review.raf);
    if (video.paused) return;
    if (video.readyState >= 2 && !video.seeking && video.currentTime >= end) {
      video.pause();
      video.currentTime = end;
      return;
    }
    review.raf = requestAnimationFrame(followLine);
  }
  function replayLine(speed) {
    if (!review) return;
    review.video.playbackRate = speed;
    el("lineSlow").setAttribute("aria-pressed", String(speed === 0.5));
    playVideo(review.video, review.start);
    followLine();
  }
  function updateControl() {
    if (!review) return;
    const { video, end } = review;
    el("linePlay").textContent = video.paused
      ? video.currentTime >= end - 0.04
        ? "播放"
        : "继续"
      : "暂停";
  }
  function toggleLine() {
    if (!review) return;
    const { video, end, start } = review;
    if (!video.paused) video.pause();
    else {
      playVideo(video, video.currentTime >= end - 0.04 ? start : undefined);
      followLine();
    }
  }
  for (const video of [story, trailer]) {
    for (const event of ["pause", "play", "seeked"])
      video.addEventListener(event, updateControl);
    video.addEventListener("click", () => {
      if (review?.video === video) toggleLine();
    });
  }
  el("linePlay").onclick = toggleLine;
  el("lineAgain").onclick = () => replayLine(1);
  el("lineSlow").onclick = () => replayLine(0.5);
  el("lineBack").onclick = () => exitReview(true);
  function issue(video, text) {
    el(video === story ? "playIssue" : "trailerIssue").textContent = text;
  }
  function playVideo(video, at) {
    const requested = clips.get(video);
    if (at !== undefined) video.currentTime = at;
    issue(video, "");
    video.play().catch((err) => {
      if (err.name !== "AbortError" && clips.get(video) === requested)
        issue(video, "无法自动播放，请点击视频上的播放按钮。");
    });
  }
  function load(video, path, resume, play) {
    exitReview();
    const url = mediaRoot + path;
    video.pause();
    issue(video, "");
    clips.set(video, url);
    video.onloadedmetadata = () => {
      if (clips.get(video) !== url) return;
      if (resume > 0 && Number.isFinite(video.duration))
        video.currentTime = Math.min(resume, video.duration - 0.05);
    };
    video.onerror = () => {
      if (clips.get(video) === url)
        issue(video, "无法读取视频。请先完整解压演示包，保留配套的样片目录。");
    };
    video.src = url;
    if (play) playVideo(video);
  }
  function sync() {
    el("progress").textContent = stamp(story.currentTime) + " / 00:36";
    const ms = Math.round(story.currentTime * 1000);
    const index = drama[episode].lines.findIndex(
      ([start, end]) => ms >= start && ms < end,
    );
    if (index === last) return;
    for (let i = 0; i < list.children.length; i++)
      list.children[i].setAttribute("aria-current", String(i === index));
    last = index;
    const focus = list.children[index];
    if (!focus) return;
    const r = focus.getBoundingClientRect(),
      box = list.getBoundingClientRect();
    if (r.top < box.top || r.bottom > box.bottom)
      list.scrollTop += r.top - box.top;
  }
  function selectStory(index, target, at, play) {
    last = -1;
    episode = index;
    lang = target;
    select.value = String(index);
    const chapter = drama[episode],
      stem = "localized/ep0" + (index + 1) + "-" + target;
    const title =
      "第 " + (index + 1) + " 集 · " + chapter.title + " · " + names[target];
    story.setAttribute("aria-label", title);
    story.poster = mediaRoot + "motion-ep" + (index + 1) + ".jpg";
    next.hidden = true;
    el("saveVideo").href = mediaRoot + stem + ".mp4";
    el("saveCaptions").href = mediaRoot + stem + ".srt";
    for (const node of [el("saveVideo"), el("saveCaptions")]) {
      node.download =
        "末班站台-第" +
        (index + 1) +
        "集-" +
        target +
        (node === el("saveVideo") ? ".mp4" : ".srt");
    }
    if (location.protocol === "file:")
      externalFilm(el("saveVideo"), "打开本集 MP4");
    syncButtons("languages", lang);
    list.replaceChildren();
    const nodes = chapter.lines.map((row) => {
      const button = paragraph("button", "");
      button.className = "cue";
      const phrase = paragraph("strong", row[columns[target]]);
      phrase.lang = target;
      button.append(
        paragraph("time", stamp(row[0] / 1000)),
        paragraph("span", row[7]),
        paragraph("small", row[2]),
        phrase,
      );
      button.onclick = () => {
        exitReview();
        next.hidden = true;
        playVideo(story, row[0] / 1000);
        const r = story.getBoundingClientRect();
        if (r.top < -32 || r.bottom > innerHeight)
          story.scrollIntoView({ block: "center" });
      };
      return button;
    });
    list.append(...nodes);
    list.scrollTop = 0;
    load(story, stem + ".mp4", at, play);
  }
  function chooseLanguage(target) {
    if (lang === target) return;
    const pos = story.currentTime;
    const line = drama[episode].lines.find(
      ([start, end]) => start <= pos * 1000 && end > pos * 1000,
    );
    const at = story.ended ? 0 : line ? line[0] / 1000 : pos;
    selectStory(episode, target, at, !story.paused);
  }
  function preview(target, at, play) {
    previewLanguage = target;
    syncButtons("trailerTracks", target);
    trailer.setAttribute("aria-label", "横屏预告片 · " + names[target]);
    load(trailer, "film/trailer-" + target + ".mp4", at, play);
  }
  options("languages", chooseLanguage);
  options("trailerTracks", (target) => {
    if (target === previewLanguage) return;
    const position = trailer.ended ? 0 : trailer.currentTime;
    const segment = previewAt.reduce(
      (prior, t) => (t <= position * 1000 ? t : prior),
      0,
    );
    preview(target, segment / 1000, !trailer.paused);
  });
  el("openTrailer").onclick = () => {
    for (const video of players) video.pause();
    sheet.showModal();
    preview(lang, 0, true);
  };
  el("lipChecks").addEventListener("click", (e) => {
    const button = e.target.closest("button[data-review]");
    if (!button) return;
    const name = button.dataset.review;
    const target = name.slice(name.indexOf("-") + 1, -4);
    const start = Number(button.dataset.at) / 1000;
    const end = Number(button.dataset.until) / 1000;
    exitReview();
    for (const video of players) video.pause();
    const video = name.startsWith("trailer-") ? trailer : story;
    const rate = video.playbackRate;
    if (video === trailer) {
      sheet.showModal();
      preview(target, start, true);
    } else {
      const episode = Number(name.slice(2, 4)) - 1;
      selectStory(episode, target, start, true);
    }
    review = { video, button, start, end, rate, raf: 0 };
    const controls =
      video === trailer ? el("trailerTracks") : el("languages").parentElement;
    controls.before(toolbar);
    toolbar.hidden = false;
    el("lineAgain").textContent = "重播第 " + button.dataset.cue + " 句";
    el("lineSlow").setAttribute("aria-pressed", "false");
    video.playbackRate = 1;
    video.controls = false;
    updateControl();
    el("linePlay").focus({ preventScroll: true });
    if (video === story)
      video.scrollIntoView({ block: "center", behavior: "instant" });
    followLine();
  });
  sheet.onclose = () => {
    if (sheet.open) return;
    trailer.pause();
    if (review?.video === trailer) exitReview(true);
  };
  sheet.onclick = (e) => {
    if (e.target === sheet) sheet.close();
  };
  el("closeTrailer").onclick = () => sheet.close();
  el("startStory").onclick = (e) => {
    e.preventDefault();
    exitReview();
    if (episode !== 0 || story.error) selectStory(0, lang, 0, true);
    else playVideo(story, 0);
    story.focus({ preventScroll: true });
    const target =
      innerWidth > 660 ? el("watch").querySelector(".headline") : el("watch");
    target.scrollIntoView({ block: "start", behavior: "instant" });
  };
  select.onchange = () => selectStory(Number(select.value), lang, 0, true);
  story.onloadeddata = sync;
  story.ontimeupdate = sync;
  story.onseeked = sync;
  story.onplay = () => {
    next.hidden = true;
  };
  story.onended = () => {
    next.hidden = episode >= drama.length - 1;
  };
  next.onclick = () => selectStory(episode + 1, lang, 0, true);
  selectStory(0, lang, 0, false);
  const hero = el("heroClip");
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  function animate() {
    if (preference.matches || navigator.connection?.saveData) {
      hero.pause();
      hero.hidden = true;
      return;
    }
    hero.hidden = false;
    hero.src = "opener.mp4";
    hero.muted = true;
    hero.onplaying = () => hero.classList.add("visible");
    hero.onerror = () => hero.classList.remove("visible");
    hero.play().catch(() => hero.classList.remove("visible"));
  }
  animate();
  preference.addEventListener("change", animate);
})();
