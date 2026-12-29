import { useState } from "react";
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
import { epLabel, type Workspace } from "./api";
import { BrandLogo } from "./BrandLogo";
import { Empty, Modal } from "./ui";

export const groups = [
  {
    name: "总览",
    items: [{ key: "dashboard", label: "工作区总览", icon: LayoutDashboard }],
  },
  {
    name: "项目",
    items: [{ key: "projects", label: "项目工作台", icon: FolderOpen }],
  },
  {
    name: "素材",
    items: [{ key: "assets", label: "剧集与素材", icon: Clapperboard }],
  },
  {
    name: "快译",
    items: [{ key: "convert", label: "字幕快译", icon: Languages }],
  },
  {
    name: "本地化",
    items: [
      { key: "detection", label: "语言识别", icon: Globe2 },
      { key: "translation", label: "多语言翻译", icon: ListVideo },
      { key: "text", label: "字幕与翻译", icon: Subtitles },
      { key: "glossary", label: "项目术语库", icon: FolderOpen },
    ],
  },
  {
    name: "配音",
    items: [
      { key: "voices", label: "角色声音", icon: UsersRound },
      { key: "voice", label: "配音与口型", icon: AudioLines },
      { key: "human", label: "真人配音", icon: AudioLines },
      { key: "dub-review", label: "配音审核", icon: ClipboardCheck },
    ],
  },
  {
    name: "生产",
    items: [
      { key: "tasks", label: "制作任务", icon: ListVideo },
      { key: "make", label: "视频合成", icon: Clapperboard },
      { key: "versions", label: "多语言版本", icon: Globe2 },
      { key: "delivery", label: "交付管理", icon: PackageCheck },
    ],
  },
  {
    name: "质量控制",
    items: [
      { key: "review", label: "成片审核", icon: ClipboardCheck },
      { key: "review-history", label: "审核历史", icon: Activity },
      { key: "quality-reports", label: "质量报告", icon: ClipboardCheck },
    ],
  },
  {
    name: "全球分发",
    items: [
      { key: "channels", label: "渠道账号", icon: UsersRound },
      { key: "prepare", label: "发布准备", icon: Send },
      { key: "publish", label: "发布任务", icon: Send },
      { key: "publish-history", label: "发布历史", icon: Activity },
      { key: "calendar", label: "发布日历", icon: CalendarDays },
      { key: "analytics", label: "分发分析", icon: ChartNoAxesCombined },
    ],
  },
  {
    name: "设置",
    items: [
      { key: "organization", label: "组织资料", icon: UsersRound },
      { key: "settings", label: "工作区设置", icon: Settings2 },
      { key: "environment", label: "本地制作环境", icon: Monitor },
      { key: "markets", label: "语言与市场", icon: Globe2 },
      { key: "audit", label: "操作审计", icon: Activity },
    ],
  },
];
export const navItems = groups.flatMap((g) => g.items);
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
        <div>
          <BrandLogo />
          <span>制作工作台</span>
        </div>
        <button
          className="icon menu-close"
          aria-label="关闭导航"
          onClick={close}
        >
          <X size={19} />
        </button>
      </div>
      <nav aria-label="工作区导航">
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
              open={
                group.items.some((i) => i.key === active) ||
                (group.name === "本地化" &&
                  ["dashboard", "projects", "assets"].includes(active))
              }
            >
              <summary className="nav-head">{group.name}</summary>
              {links}
            </details>
          );
        })}
        <a className="mq-home-link" href="/">
          幕桥官网 <ArrowUpRight size={14} />
        </a>
      </nav>
    </aside>
  );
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
  const results = [
    ...navItems.map((n) => ({
      id: "page" + n.key,
      title: n.label,
      meta: "工作区",
      icon: n.icon,
      select: () => open(n.key),
    })),
    ...w.projects.map((p) => ({
      id: p.id,
      title: p.name,
      meta: "项目",
      icon: FolderOpen,
      select: () => {
        choose(p.id);
        go("projects");
      },
    })),
    ...w.episodes.map((e) => ({
      id: e.id,
      title: e.title,
      meta:
        epLabel(e.number) +
        " · " +
        (w.projects.find((p) => p.id === e.project)?.name ?? ""),
      icon: FileVideo,
      select: () => {
        choose(e.project);
        const l = w.localizations.find((l) => l.episode === e.id);
        go(l ? "studio/" + l.id + "/text" : "assets/" + e.id);
      },
    })),
    ...w.localizations.map((l) => {
      const e = w.episodes.find((e) => e.id === l.episode);
      return {
        id: l.id,
        title: (e?.title ?? "剧集") + " · " + (w.markets[l.locale] ?? l.locale),
        meta: l.locale + " · " + l.stage,
        icon: Activity,
        select: () => {
          if (e) choose(e.project);
          go("studio/" + l.id + "/text");
        },
      };
    }),
  ].filter((r) =>
    (r.title + " " + r.meta).toLowerCase().includes(q.trim().toLowerCase()),
  );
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
          autoFocus
          type="search"
          aria-label="搜索工作区内容"
          placeholder="搜索页面、项目、剧集或语言版本"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              visit();
            }
          }}
        />
      </div>
      <div className="command-results">
        {results.slice(0, 40).map((r, i) => (
          <button key={r.id} onClick={() => visit(i)}>
            <r.icon size={16} />
            <span>
              {r.title}
              <small>{r.meta}</small>
            </span>
            <ArrowUpRight size={14} />
          </button>
        ))}
        {!results.length && <Empty>没有匹配的页面或制作内容。</Empty>}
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
