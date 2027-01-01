import { useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  AudioLines,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  ClipboardCheck,
  Clapperboard,
  FileVideo,
  FolderOpen,
  Globe2,
  LayoutDashboard,
  Languages,
  ListVideo,
  Monitor,
  PackageCheck,
  Search,
  Send,
  Settings2,
  Subtitles,
  UsersRound,
  X,
} from "lucide-react";
import { epLabel, langs, type Workspace } from "./api";
import { BrandLogo } from "./BrandLogo";
import { Empty, Modal } from "./ui";

const shortcut = (key: string, label: string, icon: typeof Activity) => ({
  name: label,
  items: [{ key, label, icon }],
});
export const groups = [
  shortcut("dashboard", "工作台", LayoutDashboard),
  shortcut("library", "我的项目", FolderOpen),
  shortcut("convert", "字幕快译", Languages),
  shortcut("projects", "项目工作台", FolderOpen),
  shortcut("assets", "剧集与素材", Clapperboard),
  shortcut("review", "成片审核", ClipboardCheck),
  shortcut("delivery", "交付管理", PackageCheck),
  {
    name: "制作工具",
    items: [
      { key: "tasks", label: "制作任务", icon: ListVideo },
      { key: "text", label: "字幕与翻译", icon: Subtitles },
      { key: "voice", label: "配音与口型", icon: AudioLines },
      { key: "make", label: "视频合成", icon: Clapperboard },
      { key: "versions", label: "多语言版本", icon: Globe2 },
    ],
  },
  {
    name: "语言与角色",
    items: [
      { key: "detection", label: "语言识别", icon: Globe2 },
      { key: "translation", label: "多语言翻译", icon: ListVideo },
      { key: "glossary", label: "项目术语库", icon: FolderOpen },
      { key: "voices", label: "角色声音", icon: UsersRound },
      { key: "human", label: "真人配音", icon: AudioLines },
    ],
  },
  {
    name: "审核记录",
    items: [
      { key: "dub-review", label: "配音审核", icon: ClipboardCheck },
      { key: "review-history", label: "审核历史", icon: Activity },
      { key: "quality-reports", label: "质量报告", icon: ClipboardCheck },
    ],
  },
  {
    name: "发布与数据",
    items: [
      { key: "prepare", label: "发布准备", icon: Send },
      { key: "publish", label: "发布任务", icon: Send },
      { key: "calendar", label: "发布日历", icon: CalendarDays },
      { key: "channels", label: "渠道账号", icon: UsersRound },
      { key: "publish-history", label: "发布历史", icon: Activity },
      { key: "analytics", label: "分发分析", icon: ChartNoAxesCombined },
    ],
  },
  {
    name: "工作区管理",
    items: [
      { key: "settings", label: "工作区设置", icon: Settings2 },
      { key: "organization", label: "组织资料", icon: UsersRound },
      { key: "environment", label: "本地制作环境", icon: Monitor },
      { key: "markets", label: "语言与市场", icon: Globe2 },
      { key: "audit", label: "操作审计", icon: Activity },
    ],
  },
];
export const navItems = [
  { key: "start", label: "从视频开始", icon: FileVideo },
  ...groups.flatMap((g) => g.items),
];
export function Sidebar({
  active,
  menu,
  close,
  open,
  pending,
}: {
  active: string;
  menu: boolean;
  close: () => void;
  open: (key: string) => void;
  pending: number;
}) {
  return (
    <aside id="workspace-sidebar" className={"sidebar " + (menu ? "open" : "")}>
      <div className="brand">
        <a className="brand-home" href="/" aria-label="幕桥官网">
          <BrandLogo />
        </a>
        <button
          className="icon menu-close"
          aria-label="关闭导航"
          onClick={close}
        >
          <X size={19} />
        </button>
      </div>
      <nav aria-label="工作区导航">
        <button
          className={
            "nav-item nav-start" + (active === "start" ? " selected" : "")
          }
          aria-current={active === "start" ? "page" : undefined}
          onClick={() => open("start")}
        >
          <FileVideo size={17} />
          从视频开始
        </button>
        {groups.map((group) => {
          const links = group.items.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              className={"nav-item " + (active === key ? "selected" : "")}
              aria-current={active === key ? "page" : undefined}
              aria-label={key === "publish" ? "发布任务 · 人工分发" : undefined}
              onClick={() => open(key)}
            >
              <Icon size={16} strokeWidth={1.7} />
              {label}
              {key === "review" && pending > 0 && <small>{pending}</small>}
            </button>
          ));
          if (group.items.length === 1)
            return (
              <div className="nav-group nav-single" key={group.name}>
                {links}
              </div>
            );
          return (
            <details
              className="nav-group"
              key={group.name + active}
              open={group.items.some((i) => i.key === active)}
            >
              <summary className="nav-head">{group.name}</summary>
              {links}
            </details>
          );
        })}
        <a className="mq-home-link" href="/">
          官网与使用指南 <ArrowUpRight size={14} />
        </a>
      </nav>
    </aside>
  );
}
const terms: Record<string, string> = {
  start: "视频上传 导入视频 新建项目 拖入原片 MP4 MOV 字幕和视频 配字幕",
  convert:
    "srt vtt 字幕翻译 翻译字幕文件 西语转日语 西班牙语转日语 字幕转换 粘贴对白 双语导出",
  library: "继续制作 最近项目 已有项目 我的剧集",
  projects: "新建项目 剧集列表 批量上传 项目管理",
  assets: "下载原片 视频库 素材库",
  tasks: "任务进度 队列 失败重试",
  text: "字幕编辑器 时间轴 校时 拆分 合并 调整时间 字幕审核 片段 重译",
  voice: "配音工作台 录音 试音 音轨 对嘴 数字人 口型同步 嘴型",
  make: "成片合成 审核片 导出视频 渲染",
  human: "录制 上传配音 麦克风",
  detection: "语音转文字 音频转字幕 原声语言 转录 ASR",
  translation: "批量翻译 多语种",
  delivery: "交付包 下载成片 打包 ZIP 导出成片",
  glossary: "术语表 名词 人名 字典 翻译规则",
  voices: "声线 角色配音 人物",
  review: "审片 修改建议 批注",
  settings: "个人设置 偏好设置 账户 帐号",
  environment: "模型 服务 运行状态",
};
const languageNames: Record<string, string> = {
  "ja-JP": "日文 日语 日本 日本語 japanese",
  "es-MX": "西语 西班牙语 墨西哥 español spanish",
  "en-US": "英文 英语 美国 english",
  "pt-BR": "葡语 葡萄牙语 巴西 português portuguese",
};
function normalized(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\bep\s*0*(\d+)\b/g, (_, n) => "ep" + n.padStart(2, "0"));
}
export function WorkspaceSearch({
  w,
  go,
  open,
  choose,
  close,
}: {
  w: Workspace;
  go: (r: string) => void;
  open: (r: string) => void;
  choose: (id: string) => void;
  close: () => void;
}) {
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const [limit, setLimit] = useState(40);
  const projects = new Map(w.projects.map((p) => [p.id, p]));
  const episodes = new Map(w.episodes.map((e) => [e.id, e]));
  const query = normalized(q.trim());
  const words = query.split(/[\s、，,·]+/).filter(Boolean);
  useEffect(() => {
    document
      .getElementById("command-" + cursor)
      ?.scrollIntoView({ block: "nearest" });
  }, [cursor, q]);
  const results = [
    ...navItems.map((n) => ({
      id: "page" + n.key,
      title: n.label,
      meta: "工作区",
      tags: terms[n.key] || "",
      icon: n.icon,
      select: () => open(n.key),
    })),
    ...w.projects.map((p) => ({
      id: p.id,
      title: p.name,
      meta: p.archived ? "已归档项目" : "项目",
      tags: "",
      icon: FolderOpen,
      select: () => {
        choose(p.id);
        go("projects");
      },
    })),
    ...w.episodes.map((e) => ({
      id: e.id,
      title: e.title,
      meta: epLabel(e.number) + " · " + (projects.get(e.project)?.name ?? ""),
      tags: "第" + e.number + "集 " + e.filename,
      icon: FileVideo,
      select: () => {
        choose(e.project);
        const l = w.localizations.find((l) => l.episode === e.id);
        go(l ? "produce/" + l.id : "assets/" + e.id);
      },
    })),
    ...w.localizations.map((l) => {
      const e = episodes.get(l.episode);
      return {
        id: l.id,
        title: (e?.title ?? "剧集") + " · " + (w.markets[l.locale] ?? l.locale),
        meta: [
          e && epLabel(e.number),
          e && projects.get(e.project)?.name,
          l.locale,
          l.stage,
        ]
          .filter(Boolean)
          .join(" · "),
        tags: [
          langs[l.locale],
          languageNames[l.locale],
          e && "第" + e.number + "集",
          e?.filename,
        ].join(" "),
        icon: Activity,
        select: () => {
          if (e) choose(e.project);
          go("produce/" + l.id);
        },
      };
    }),
  ]
    .map((r) => {
      const title = normalized(r.title);
      const body = normalized(r.meta);
      const all = title + " " + body + " " + normalized(r.tags);
      const match = words.every((term) => all.includes(term));
      const score =
        query === title
          ? 0
          : title.startsWith(query)
            ? 1
            : title.includes(query)
              ? 2
              : body.includes(query)
                ? 3
                : 4;
      return { ...r, match, score };
    })
    .filter((r) => r.match)
    .sort((a, b) => a.score - b.score);
  const count = Math.min(limit, results.length);
  const selected = Math.min(cursor, Math.max(count - 1, 0));
  function visit(i = 0) {
    const r = results[i];
    if (r) {
      close();
      r.select();
    }
  }
  return (
    <Modal title="搜索工作区" onClose={close}>
      <div className="search-command">
        <Search size={18} />
        <input
          data-initial-focus=""
          type="search"
          aria-label="搜索工作区内容"
          placeholder="试试「第1集 日语」或「下载成片」"
          value={q}
          role="combobox"
          aria-expanded="true"
          aria-controls="workspace-matches"
          aria-activedescendant={
            results.length ? "command-" + selected : undefined
          }
          onChange={(e) => {
            setCursor(0);
            setLimit(40);
            setQ(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              e.preventDefault();
              close();
              return;
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const n = count;
              if (n)
                setCursor(
                  (c) => (c + (e.key === "ArrowDown" ? 1 : -1) + n) % n,
                );
            }
            if (e.key === "Enter") {
              e.preventDefault();
              visit(selected);
            }
          }}
        />
      </div>
      <div
        className="command-results"
        role="listbox"
        aria-label="搜索结果"
        id="workspace-matches"
      >
        {results.slice(0, limit).map((r, i) => (
          <button
            key={r.id}
            role="option"
            aria-selected={i === selected}
            tabIndex={-1}
            id={"command-" + i}
            onClick={() => visit(i)}
          >
            <r.icon size={16} />
            <span>
              {r.title}
              <small>{r.meta}</small>
            </span>
            <ArrowUpRight size={14} />
          </button>
        ))}
      </div>
      {!results.length && (
        <Empty>
          没有匹配结果。试试剧集名称、语言或「配音」「导入视频」等操作。
        </Empty>
      )}
      <div className="mq-search-footer">
        <span aria-live="polite">
          {q.trim()
            ? "找到 " + results.length + " 项"
            : "可组合项目名、集数和语言"}
        </span>
        {count < results.length ? (
          <button
            className="text-button"
            onClick={() => {
              setLimit((n) => n + 40);
              setCursor(count);
              document
                .querySelector<HTMLInputElement>(".search-command input")
                ?.focus();
            }}
          >
            显示更多
          </button>
        ) : (
          <span>↑ ↓ 选择　↵ 打开</span>
        )}
      </div>
    </Modal>
  );
}
export function Breadcrumb({
  org,
  title,
  episode,
}: {
  org: string;
  title: string;
  episode?: string;
}) {
  return (
    <div className="crumb">
      <span>{org}</span>
      <ChevronRight size={13} />
      <strong>{title}</strong>
      {episode && (
        <>
          <ChevronRight size={13} />
          <span>{episode}</span>
        </>
      )}
    </div>
  );
}
