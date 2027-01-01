import { useEffect, useRef, useState } from "react";
import { FileAudio, Mic, Square, Trash2 } from "lucide-react";
import { detail, upload, type Cue } from "./api";
import { Modal, Problem, type Run } from "./ui";
import { deviceIssue, voiceFile } from "./voiceFile";
import "./recording.css";

export type RecordingSession = { revision: string; cue?: Cue; locale: string };
type Props = {
  session: RecordingSession;
  run: Run;
  pending: boolean;
  onDirty: (v: boolean) => void;
  close: () => void;
};

export function RecordingDialog({
  session,
  run,
  pending,
  onDirty,
  close,
}: Props) {
  const { cue, locale, revision } = session;
  const [file, choose] = useState<File>();
  const [source, setSource] = useState("");
  const [length, setLength] = useState(0);
  const [error, setError] = useState("");
  const [rights, agree] = useState(false);
  const [captured, setCaptured] = useState(false);
  const [stage, setStage] = useState<
    "idle" | "asking" | "recording" | "encoding"
  >("idle");
  const [elapsed, setTime] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLAudioElement>(null);
  const asking = useRef(false),
    alive = useRef(true),
    generation = useRef(0);
  const slot = cue ? cue.end - cue.start : 0;
  const limit = Math.min(300000, slot ? slot * 2 : 300000);
  const ready = stage === "idle" && !pending;
  const over = length > limit;
  const canRecord =
    window.isSecureContext &&
    typeof MediaRecorder !== "undefined" &&
    typeof OfflineAudioContext !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function";
  function release() {
    const active = recorder.current;
    recorder.current = null;
    if (!active) return;
    if (active.state !== "inactive") active.stop();
    active.stream.getTracks().forEach((track) => track.stop());
  }
  useEffect(() => {
    alive.current = true;
    function hide() {
      if (document.hidden) {
        if (recorder.current?.state === "recording") release();
        else if (asking.current) {
          asking.current = false;
          generation.current++;
          setStage("idle");
        }
      }
    }
    document.addEventListener("visibilitychange", hide);
    return () => {
      alive.current = false;
      generation.current++;
      release();
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  useEffect(() => {
    if (stage !== "recording") return;
    const start = performance.now();
    const timer = setInterval(() => setTime(performance.now() - start), 80);
    const end = setTimeout(release, Math.max(100, limit - 100));
    return () => {
      clearInterval(timer);
      clearTimeout(end);
    };
  }, [stage, limit]);
  useEffect(() => {
    const url = file ? URL.createObjectURL(file) : "";
    setSource(url);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  const unsaved = captured || stage !== "idle" || pending;
  useEffect(() => {
    onDirty(unsaved);
    return () => onDirty(false);
  }, [unsaved, onDirty]);
  function change(next?: File, fromMic = false) {
    if (
      next &&
      (!/\.(wav|mp3|ogg|m4a)$/i.test(next.name) ||
        !next.size ||
        next.size > 250 * 1024 * 1024)
    ) {
      setError("请选择非空且不超过 250 MiB 的 WAV、MP3、M4A 或 OGG 文件。");
      return;
    }
    setError("");
    setLength(0);
    agree(false);
    setCaptured(fromMic);
    choose(next);
  }
  function cancel() {
    if (pending) return;
    if (
      (captured || stage === "recording" || stage === "encoding") &&
      !confirm("还没有保存本次录音，确定关闭吗？")
    )
      return;
    generation.current++;
    release();
    close();
  }
  async function start() {
    if (!canRecord || !ready || !cue) return;
    const turn = ++generation.current;
    preview.current?.pause();
    setError("");
    asking.current = true;
    setStage("asking");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current || turn !== generation.current || document.hidden) {
        stream.getTracks().forEach((t) => t.stop());
        if (alive.current && turn === generation.current) {
          asking.current = false;
          setStage("idle");
        }
        return;
      }
      asking.current = false;
      const media = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.current = media;
      media.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      media.onerror = () => {
        if (!alive.current || turn !== generation.current) return;
        generation.current++;
        release();
        setStage("idle");
        setError("录音已中断，请检查麦克风或改用文件。");
      };
      media.onstop = async () => {
        media.stream.getTracks().forEach((t) => t.stop());
        if (!alive.current || turn !== generation.current) return;
        recorder.current = null;
        setStage("encoding");
        try {
          const recorded = await voiceFile(
            new Blob(chunks, { type: media.mimeType }),
          );
          if (alive.current && turn === generation.current)
            change(recorded, true);
        } catch (reason) {
          if (alive.current && turn === generation.current)
            setError(deviceIssue(reason));
        } finally {
          if (alive.current && turn === generation.current) setStage("idle");
        }
      };
      setTime(0);
      media.start();
      setStage("recording");
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop());
      if (!alive.current || turn !== generation.current) return;
      asking.current = false;
      recorder.current = null;
      setStage("idle");
      setError(deviceIssue(e));
    }
  }
  async function save() {
    if (!file || over || !rights || !ready) return;
    preview.current?.pause();
    const form = new FormData();
    form.set("file", file);
    form.set("rights", "true");
    form.set("cue", cue?.key ?? "");
    form.set("background", String(!cue));
    setError("");
    const ok = await run(
      async () => {
        try {
          await upload("/revisions/" + revision + "/recordings", form);
        } catch (e) {
          setError(detail(e));
          throw e;
        }
      },
      cue ? "已保存真人录音，可以开始试听审核。" : "已导入独立背景音。",
    );
    if (ok) close();
  }
  return (
    <Modal title={cue ? "真人配音" : "导入独立背景音"} onClose={cancel}>
      <div className="voice-form">
        {cue && (
          <div className="voice-script">
            <strong>
              {cue.speaker || "当前角色"} · 台词时长 {(slot / 1000).toFixed(2)}{" "}
              秒
            </strong>
            <p lang={locale}>{cue.target}</p>
          </div>
        )}
        {stage === "idle" ? (
          <>
            <input
              hidden
              ref={filePicker}
              type="file"
              accept=".wav,.mp3,.ogg,.m4a"
              aria-label="音频文件"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) change(f);
                e.target.value = "";
              }}
            />
            <div className="voice-choices">
              {cue && canRecord && (
                <button
                  disabled={pending}
                  className={file ? "" : "primary"}
                  onClick={() => void start()}
                >
                  <Mic size={16} />
                  {captured ? "重新录制" : "开始录音"}
                </button>
              )}
              <button
                disabled={pending}
                onClick={() => filePicker.current?.click()}
              >
                <FileAudio size={16} />
                {file ? "更换文件" : "导入文件"}
              </button>
            </div>
            {!file && (
              <p className="hint">
                {cue
                  ? canRecord
                    ? "点击「开始录音」后才会请求麦克风权限。"
                    : "当前浏览器无法直接录音，请导入现有文件。"
                  : ""}
                支持 WAV、MP3、M4A 或 OGG。
                {cue ? "确认保存前，录音只留在本页。" : ""}
              </p>
            )}
          </>
        ) : stage === "asking" ? (
          <div className="actions">
            <span role="status">等待麦克风授权…</span>
            <button
              onClick={() => {
                asking.current = false;
                generation.current++;
                setStage("idle");
              }}
            >
              取消录音
            </button>
          </div>
        ) : stage === "recording" ? (
          <div className="voice-capture">
            <div>
              <strong>正在录音</strong>
              <span>{(elapsed / 1000).toFixed(1)} 秒</span>
            </div>
            <progress
              value={Math.min(elapsed, limit)}
              max={limit}
              aria-label="录音时长"
            />
            <small>
              最长 {(limit / 1000).toFixed(1)} 秒。切换到其他页面时会停止录音。
            </small>
            <button onClick={release}>
              <Square size={14} fill="currentColor" />
              结束录音
            </button>
          </div>
        ) : (
          <p role="status">正在准备试听…</p>
        )}
        {file && stage === "idle" && (
          <div className="voice-audio">
            <div>
              <strong>{captured ? "本次录音" : file.name}</strong>
              <button
                className="icon"
                aria-label="移除录音"
                disabled={pending}
                onClick={() => {
                  if (!captured || confirm("确定移除这段尚未保存的录音吗？"))
                    change();
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
            {source && (
              <audio
                key={source}
                ref={preview}
                controls
                preload="metadata"
                src={source}
                aria-label="保存前试听"
                onLoadedMetadata={(e) => {
                  if (e.currentTarget !== preview.current) return;
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d)) setLength(Math.round(d * 1000));
                }}
                onError={() =>
                  setError(
                    "当前浏览器无法试听这份文件。可尝试 WAV 或 MP3，或交由本机服务检查。",
                  )
                }
              />
            )}
            {!!length && (
              <small>
                录音 {(length / 1000).toFixed(2)} 秒
                {slot && length > slot && !over
                  ? "，合成时语速约为 " + (length / slot).toFixed(2) + " 倍。"
                  : ""}
              </small>
            )}
          </div>
        )}
        {over && stage === "idle" && (
          <Problem
            text={
              cue
                ? "录音超过本段时长的两倍，请缩短录音或重新调整字幕时间。"
                : "音频超过 5 分钟，请先剪短。"
            }
          />
        )}
        <Problem text={error} />
        {stage === "idle" && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={rights}
                disabled={pending || !file}
                onChange={(e) => agree(e.target.checked)}
              />
              我已取得这段录音的使用授权。
            </label>
            <button
              className="primary"
              disabled={!rights || !file || over || pending}
              onClick={save}
            >
              {pending ? "正在保存…" : "保存音轨"}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
