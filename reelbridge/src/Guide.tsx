import { useState } from "react";
import { ArrowRight, Check, Keyboard } from "lucide-react";
import { Modal, type Navigate } from "./ui";
import type { Workspace } from "./api";
const paths = [
  {
    name: "只有字幕",
    title: "翻译并下载",
    text: "选择 SRT、VTT 或粘贴对白。旧编码文件可先预览文字，再核对原文和目标语言。翻译后可以逐句试听，在「更多导出」中勾选「双语导出」可同时保留原文。",
    action: "打开字幕快译",
    route: "convert",
  },
  {
    name: "有一集视频",
    title: "从对白到成片",
    text: "在工作台点「导入视频」，选好目标语言。有字幕就和视频一起导入，没有字幕可自动识别。按照提示校对字幕、试听配音、预览下载。点顶部的语言名称可以换语言，也能用本版字幕转译。",
    action: "从视频开始",
    route: "start",
  },
  {
    name: "等审核或交付",
    title: "找到需要确认的版本",
    text: "在成片审核里按剧集和语言筛选。需要修改时，在画面对应的时间点留言。审核通过的成片可在交付管理里下载。",
    action: "打开成片审核",
    route: "review",
  },
];
export function Guide({
  w,
  go,
  close,
}: {
  w: Workspace;
  go: Navigate;
  close: () => void;
}) {
  const [index, select] = useState(0);
  const item = paths[index];
  const canEdit = ["Owner", "Editor"].includes(w.user.role);
  function visit(route: string) {
    close();
    go(route);
  }
  return (
    <Modal title="新手指南" onClose={close}>
      <div className="guide-content">
        <div className="tabs">
          {paths.map((p, i) => (
            <button
              className={i === index ? "selected" : ""}
              key={p.route}
              aria-pressed={i === index}
              onClick={() => select(i)}
            >
              {p.name}
            </button>
          ))}
        </div>
        <section>
          <h3>{item.title}</h3>
          <p>{item.text}</p>
          {canEdit || index === 2 ? (
            <button className="primary" onClick={() => visit(item.route)}>
              {item.action}
              <ArrowRight size={15} />
            </button>
          ) : (
            <p>编辑和上传需要项目所有者或编辑权限。</p>
          )}
        </section>
        {canEdit && (
          <section className="guide-example">
            <h3>手边没有文件？</h3>
            <button
              className="text-button"
              onClick={() => visit("convert/try")}
            >
              用六句西语对白试译日语 <ArrowRight size={15} />
            </button>
            {w.sample_edition && (
              <button className="text-button" onClick={() => visit("sample")}>
                用《末班站台》体验制作流程 <ArrowRight size={15} />
              </button>
            )}
          </section>
        )}
        <details>
          <summary>
            <Keyboard size={16} /> 键盘快捷键
          </summary>
          <p>
            按 Ctrl / ⌘ + K 搜索剧集、语言和工具，用方向键选择后按回车打开。按
            Esc 收起弹窗。
          </p>
          <p>
            在字幕编辑器中用 Ctrl / ⌘ + S 保存版本，Alt + ↑ / ↓ 切换对白，Alt +
            空格 播放或暂停。
          </p>
          <p>
            进入「精细编辑」，点击「校时与剪辑」调整时间、拆分或合并台词。离开文字输入框后，用
            Ctrl / ⌘ + Z 撤销，加 Shift 重做。保存新版本会清空本次撤销记录。
          </p>
        </details>
        <p className="muted">
          <Check size={14} /> 字幕与成片制作都在本机完成。跨平台发布须手动提交。
        </p>
      </div>
    </Modal>
  );
}
