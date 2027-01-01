// Reading and the full original notice work without JavaScript.
(() => {
  const $ = (q) => document.querySelector(q);
  const back = $(".return"),
    brand = $(".brand");
  if (location.protocol === "file:" && back.getAttribute("href") === "./") {
    // Opening the page directly on disk doesn't require the studio.
    back.href = brand.href = "http://127.0.0.1:8716/";
    back.querySelector("span").textContent = "本机首页";
  }
  if (
    location.protocol !== "file:" &&
    document.referrer &&
    new URL(document.referrer).origin === location.origin &&
    history.length > 1
  ) {
    back.querySelector("span").textContent = "返回上一页";
    back.addEventListener("click", (e) => {
      if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        history.back();
      }
    });
  }
  const copy = $("#copy"),
    text = $("#credit"),
    feedback = $("#feedback");
  let timer;
  copy.addEventListener("click", async () => {
    clearTimeout(timer);
    feedback.textContent = "";
    try {
      await navigator.clipboard.writeText(text.value);
      $("#manual").hidden = true;
      copy.querySelector("span").textContent = "已复制署名";
      feedback.textContent = "如改编过模型，请补充改动说明。";
      timer = setTimeout(() => {
        copy.querySelector("span").textContent = "复制署名";
        feedback.textContent = "";
      }, 3200);
    } catch {
      $("#manual").hidden = false;
      text.focus();
      text.select();
    }
  });
  copy.hidden = false;

  // RMS envelope of the short Mei performance, downsampled for the player.
  const envelope = [
    2, 2, 2, 2, 2, 2, 10, 27, 26, 69, 70, 66, 41, 69, 63, 53, 43, 78, 78, 48,
    66, 79, 37, 100, 72, 34, 66, 51, 2, 68, 68, 64, 72, 46, 75, 59, 22, 29, 75,
    65, 45, 9, 2, 16, 55, 57, 52, 26, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
    2, 2, 2, 2, 2, 2, 2, 2,
  ];
  const audio = $("audio"),
    play = $("#play"),
    wave = $("#wave"),
    error = $("#play-error");
  const bars = envelope.map((level) => {
    const b = document.createElement("span");
    b.style.height = level + "%";
    wave.append(b);
    return b;
  });
  let frame;
  function tick() {
    const fraction = audio.currentTime / (audio.duration || 3);
    bars.forEach((b, i) =>
      b.classList.toggle("past", fraction > i / bars.length),
    );
    $("#time").textContent =
      "0:0" +
      (audio.paused && (!audio.currentTime || audio.ended)
        ? 3
        : Math.min(3, Math.floor(audio.currentTime)));
    if (!audio.paused) frame = requestAnimationFrame(tick);
  }
  function state() {
    const active = !audio.paused;
    play.classList.toggle("playing", active);
    play.setAttribute("aria-label", active ? "暂停试听" : "试听 Mei 日语声线");
    play.querySelector(".caption").textContent = active
      ? "暂停试听"
      : "试听 Mei";
    cancelAnimationFrame(frame);
    tick();
  }
  audio.addEventListener("play", state);
  audio.addEventListener("pause", state);
  audio.addEventListener("ended", () => {
    audio.currentTime = 0;
    state();
  });
  play.addEventListener("click", async () => {
    error.hidden = true;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    try {
      await audio.play();
    } catch (e) {
      if (e.name !== "AbortError") error.hidden = false;
      state();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) audio.pause();
  });
  $(".listen").hidden = false;
})();
