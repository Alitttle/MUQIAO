import { useEffect, useRef, useState } from "react";
import { Volume2, Square, LoaderCircle } from "lucide-react";
import { apiRoot, langs } from "./api";

let closeCurrent: (() => void) | undefined;
export function stopAudition() {
  closeCurrent?.();
}

export function Audition({
  text,
  target,
  voice = "A",
  disabled = false,
  index,
}: {
  text: string;
  target: string;
  voice?: string;
  disabled?: boolean;
  index?: number;
}) {
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const [error, setError] = useState("");
  const cleanup = useRef<() => void>(undefined);
  useEffect(() => {
    setError("");
    setState("idle");
    return () => cleanup.current?.();
  }, [text, target, voice, disabled, index]);
  async function toggle() {
    if (state !== "idle") {
      cleanup.current?.();
      return;
    }
    closeCurrent?.();
    for (const el of document.querySelectorAll<HTMLMediaElement>("video,audio"))
      el.pause();
    const controller = new AbortController();
    const audio = new Audio();
    let url = "";
    const stop = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      if (url) URL.revokeObjectURL(url);
      if (closeCurrent === stop) closeCurrent = undefined;
      cleanup.current = undefined;
      setState("idle");
    };
    closeCurrent = cleanup.current = stop;
    document.addEventListener("play", stop, {
      capture: true,
      once: true,
      signal: controller.signal,
    });
    setState("loading");
    setError("");
    try {
      const res = await fetch(apiRoot + "/subtitles/audition", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Reel-Request": "studio",
        },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ text, target, voice }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const message = await res.json().catch(() => null);
        throw new Error(
          typeof message?.detail === "string"
            ? message.detail
            : "无法生成试听，请检查译文。",
        );
      }
      const data = await res.blob();
      if (controller.signal.aborted) return;
      audio.src = url = URL.createObjectURL(data);
      audio.onended = stop;
      audio.onerror = () => {
        setError("音频无法播放，请重新试听。");
        stop();
      };
      await audio.play();
      if (!controller.signal.aborted) setState("playing");
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(
          e instanceof Error && e.name === "Error"
            ? e.message
            : "试听失败，请检查本机服务或浏览器音频权限。",
        );
        stop();
      }
    }
  }
  const label =
    state === "loading"
      ? "取消加载"
      : state === "playing"
        ? "停止试听"
        : "试听" + langs[target];
  return (
    <div className="mq-audition">
      <button
        type="button"
        disabled={disabled || !text.trim()}
        aria-label={
          index == null ? label : label + " · 第 " + (index + 1) + " 段"
        }
        onClick={toggle}
        title="朗读当前译文，仅供试听，不保存为配音"
      >
        {state === "loading" ? (
          <LoaderCircle className="qt-spin" size={14} />
        ) : state === "playing" ? (
          <Square size={13} />
        ) : (
          <Volume2 size={15} />
        )}
        {label}
      </button>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
