import { useEffect, useState } from "react";
import { Headphones, LoaderCircle } from "lucide-react";
import { apiRoot, langs, type Cue } from "./api";
import { Modal, Problem } from "./ui";
import { stopAudition } from "./Audition";

export function DraftDub({
  lid,
  locale,
  cues,
}: {
  lid: string;
  locale: string;
  cues: Cue[];
}) {
  const [snapshot, setSnapshot] = useState<Cue[] | null>(null);
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const name = langs[locale];
  useEffect(() => {
    if (!snapshot) return;
    const controller = new AbortController();
    let url = "";
    const started = Date.now();
    const interval = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    async function render() {
      try {
        const res = await fetch(
          apiRoot + "/localizations/" + lid + "/dub-preview",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Reel-Request": "studio",
            },
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
            body: JSON.stringify({ segments: snapshot }),
          },
        );
        if (!res.ok) {
          const reason = await res.json().catch(() => null);
          throw new Error(
            typeof reason?.detail === "string"
              ? reason.detail
              : "试配失败，请检查字幕与时间码。",
          );
        }
        if (
          res.headers.get("Content-Language") !== locale ||
          res.headers.get("Content-Type") !== "video/mp4"
        )
          throw new Error("试配语言或媒体格式不符合要求，请重试。");
        const file = await res.blob();
        if (!controller.signal.aborted) {
          url = URL.createObjectURL(file);
          setSrc(url);
        }
      } catch (e) {
        if (!controller.signal.aborted)
          setError(
            e instanceof Error && e.name === "Error"
              ? e.message
              : "无法准备试配，请检查本机服务。",
          );
      } finally {
        window.clearInterval(interval);
      }
    }
    void render();
    return () => {
      controller.abort();
      window.clearInterval(interval);
      if (url) URL.revokeObjectURL(url);
    };
  }, [lid, locale, snapshot]);
  function show() {
    stopAudition();
    for (const element of document.querySelectorAll<HTMLMediaElement>(
      "audio, video",
    ))
      element.pause();
    setSrc("");
    setElapsed(0);
    setError("");
    setSnapshot(cues);
  }
  return (
    <>
      <button className="rb-listen-dub" type="button" onClick={show}>
        <Headphones size={15} />
        试听整集{name}
      </button>
      {snapshot && (
        <Modal
          title={name + "试配 · 当前译稿"}
          onClose={() => setSnapshot(null)}
        >
          <div className="rb-dub-preview">
            {error ? (
              <Problem text={error} />
            ) : src ? (
              <video
                playsInline
                autoPlay
                controls
                controlsList="nodownload"
                src={src}
                aria-label={name + "整集试配"}
                onError={() => setError("浏览器无法播放试配，请重新生成。")}
              />
            ) : (
              <div className="rb-dub-loading" role="status">
                <LoaderCircle size={23} className="qt-spin" />
                <strong>
                  正在合成 {snapshot.length} 段{name}配音
                </strong>
                <span>已用 {elapsed} 秒</span>
              </div>
            )}
            <p>
              按当前字幕和角色声线临时试配。关闭后不会保存，也不会改变审核状态。
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}
