import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  Menu,
  Moon,
  Sun,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
  Clock3,
  CircleHelp,
} from "lucide-react";
import { BrandLogo } from "./BrandLogo";
import { Breadcrumb, Sidebar, WorkspaceSearch, navItems } from "./WorkspaceNav";
import { api, ApiError, detail, type Workspace } from "./api";
import { Projects } from "./Projects";
import { Studio } from "./Studio";
import { Settings, Tasks } from "./Operations";
import { Distribution } from "./Distribution";
import { Review, Delivery } from "./ReviewCenter";
import { Empty, Loading, Problem, Title } from "./ui";
import { GuidedStudio } from "./GuidedStudio";
import { SampleIntro } from "./SampleIntro";
import { Dashboard, Library } from "./Dashboard";
import { StartVideo, isSub } from "./StartVideo";
import { Guide } from "./Guide";
import { QuickTranslate } from "./QuickTranslate";
import { WorkspaceTools, toolRoutes } from "./WorkspaceTools";
import "./typography.css";
import "./style.css";
import "./workspace.css";
import "./workspace-frame.css";
import { preference, remember, useAppearance } from "./preferences";
import "./studio-theme.css";
import "./completion.css";
import "./workspace-start.css";
import "./project-flow.css";
import "./simple-flow.css";

// Keep status messages in normal flow. On long pages use a visible slot near the work, never cover controls.
function Notice({
  message,
  dismiss,
}: {
  message: string;
  dismiss: () => void;
}) {
  const [slot, place] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const bar = document.querySelector(".topbar")?.getBoundingClientRect();
    if (!bar || bar.top >= -4) return;
    const candidates = [
      ...document.querySelectorAll<HTMLElement>("[data-notice-slot]"),
    ];
    const local = candidates.find((el) => {
      const box = el.getBoundingClientRect();
      return (
        !!el.getClientRects().length &&
        box.top > 0 &&
        box.top < innerHeight - 100
      );
    });
    if (local) place(local);
  }, [message]);
  const view = (
    <div className="toast" role="status">
      <span>{message}</span>
      <button aria-label="关闭提示" onClick={dismiss}>
        <X size={16} />
      </button>
    </div>
  );
  return slot && slot.isConnected ? createPortal(view, slot) : view;
}

const hash = () => location.hash.slice(1).replace(/^\//, "") || "dashboard";
function App() {
  const [w, setW] = useState<Workspace | null>(null),
    [error, setError] = useState(""),
    [route, setRoute] = useState(hash),
    [menu, setMenu] = useState(false),
    [searchOpen, setSearchOpen] = useState(false),
    [toast, setToast] = useState("");
  const [project, choose] = useState(() => preference("reel-project") || "");
  const [incoming, setIncoming] = useState<{ file: File; subtitle?: File }>();
  const [guide, setGuide] = useState(false);
  const [fold, setFold] = useState(() => preference("mq-sidebar") === "fold");
  const [light, setLight] = useAppearance();
  useEffect(() => {
    remember("mq-sidebar", fold ? "fold" : "full");
  }, [fold]);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [entering, setEntering] = useState(false);
  const dirty = useRef(false),
    current = useRef(hash()),
    timer = useRef(0),
    request = useRef(0);
  const onDirty = useCallback((v: boolean) => {
    dirty.current = v;
  }, []);
  const notify = useCallback((m: string) => {
    setToast(m);
    clearTimeout(timer.current);
    if (!m) return;
    timer.current = window.setTimeout(() => setToast(""), 5500);
  }, []);
  const refresh = useCallback(async () => {
    const seq = ++request.current;
    let data: Workspace;
    try {
      data = await api<Workspace>("/workspace");
    } catch (e) {
      if (
        seq === request.current &&
        e instanceof ApiError &&
        [401, 403].includes(e.status)
      ) {
        setW(null);
        setNeedsLogin(true);
      }
      throw e;
    }
    if (seq !== request.current) return;
    setW(data);
    setError("");
    choose((p) =>
      data.projects.some((x) => x.id === p)
        ? p
        : (data.projects.find((x) => !x.archived)?.id ??
          data.projects[0]?.id ??
          ""),
    );
  }, []);
  async function enter(demo = false) {
    setEntering(true);
    try {
      if (demo) await api("/session/start", "POST");
      await refresh();
      setNeedsLogin(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setNeedsLogin(true);
      else setError(detail(e));
    } finally {
      setEntering(false);
    }
  }
  useEffect(() => {
    const url = new URL(location.href);
    const demo = url.searchParams.get("demo") === "1";
    if (demo) {
      url.searchParams.delete("demo");
      history.replaceState(null, "", url);
    }
    void enter(demo);
    const navigate = () => {
      const next = hash();
      if (next === current.current) return;
      if (
        dirty.current &&
        !confirm("有未保存修改或正在处理的文件，确定离开吗？")
      ) {
        history.replaceState(null, "", "#/" + current.current);
        return;
      }
      dirty.current = false;
      current.current = next;
      setRoute(next);
      setMenu(false);
      window.scrollTo(0, 0);
    };
    const unload = (e: BeforeUnloadEvent) => {
      if (dirty.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    addEventListener("hashchange", navigate);
    addEventListener("beforeunload", unload);
    return () => {
      removeEventListener("hashchange", navigate);
      removeEventListener("beforeunload", unload);
    };
  }, []);
  useEffect(() => {
    if (project) remember("reel-project", project);
  }, [project]);
  const [page, lid, tab] = route.split("/");
  const simple = [
    "dashboard",
    "start",
    "sample",
    "convert",
    "library",
    "produce",
  ].includes(page);
  // Resolve the sample within this session. Never assume a public ID or replace a signed-in workspace.
  useEffect(() => {
    if (page !== "sample" || !w) return;
    const first = w.episodes.find(
      (e) =>
        e.sample &&
        e.filename === w.sample_edition &&
        e.number === 1 &&
        w.projects.some((p) => p.id === e.project && !p.archived),
    );
    const tracks = first
      ? w.localizations.filter((l) => l.episode === first.id)
      : [];
    const target = tracks.find((l) => l.locale === "ja-JP") || tracks[0];
    if (!target) return;
    const next = "produce/" + target.id;
    current.current = next;
    history.replaceState(null, "", "#/" + next);
    setRoute(next);
  }, [w, page, notify]);
  const ready = w !== null;
  // A worker can finish between the episode and job queries. Keep checking
  // the imported episode even if the recent job list already says "done".
  const attaching = page === "convert" && lid === "attach" && !!tab;
  const hasJobs =
    !!w &&
    (!!(w.job_counts?.queued || w.job_counts?.running) ||
      w.jobs.some((j) => j.state === "queued" || j.state === "running") ||
      (attaching &&
        w.episodes.some((ep) => ep.id === tab && ep.state === "inspecting")));
  useEffect(() => {
    const watchReview = page === "review";
    const watchPage =
      watchReview ||
      attaching ||
      [
        "publish",
        "calendar",
        "channels",
        "analytics",
        "delivery",
        "tasks",
        "versions",
      ].includes(page);
    if (!ready) return;
    let active = true,
      fetching = false;
    async function sync() {
      if (document.hidden || fetching) return;
      fetching = true;
      try {
        await refresh();
      } catch (e) {
        if (active) setError(detail(e));
      } finally {
        fetching = false;
      }
    }
    if (watchPage || page === "studio" || page === "produce") void sync();
    const id =
      hasJobs || watchReview
        ? window.setInterval(sync, hasJobs ? 1500 : 5000)
        : undefined;
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      active = false;
      window.clearInterval(id);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [page, route, ready, hasJobs, attaching, refresh]);
  useEffect(() => {
    if (!menu) return;
    const trigger = document.activeElement as HTMLElement | null;
    const sidebar = document.getElementById("workspace-sidebar");
    const controls = () =>
      Array.from(
        sidebar?.querySelectorAll<HTMLElement>("button, summary, a[href]") ||
          [],
      ).filter((b) => !b.matches(":disabled") && b.getClientRects().length > 0);
    const available = controls();
    (
      available.find((b) => b.getAttribute("aria-current") === "page") ??
      available[0]
    )?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
      if (e.key === "Tab") {
        const buttons = controls(),
          first = buttons[0],
          last = buttons.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        }
        if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    const wide = window.matchMedia("(min-width: 941px)");
    const resize = () => {
      if (wide.matches) setMenu(false);
    };
    wide.addEventListener("change", resize);
    addEventListener("keydown", key);
    return () => {
      removeEventListener("keydown", key);
      wide.removeEventListener("change", resize);
      if (trigger?.isConnected) trigger.focus();
    };
  }, [menu]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        setSearchOpen(true);
        setMenu(false);
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  const go = (to: string) => {
    notify("");
    location.hash = "/" + to;
    setMenu(false);
  };
  function onFile(file: File, subtitle?: File) {
    setIncoming({ file, subtitle });
    go(isSub(file) ? "convert" : "start");
  }
  const p = w?.projects.find((x) => x.id === project),
    currentLoc = w?.localizations.find((x) => x.id === lid),
    ep = w?.episodes.find((e) => e.id === currentLoc?.episode);
  const editingProject = ["studio", "produce"].includes(page)
    ? ep?.project
    : undefined;
  useEffect(() => {
    if (editingProject) choose(editingProject);
  }, [editingProject]);
  useEffect(() => {
    if (currentLoc && (page === "studio" || page === "produce") && ep)
      remember("mq-last-" + ep.project, currentLoc.id);
  }, [currentLoc, page, ep]);
  const active =
    page === "studio"
      ? tab === "make"
        ? "make"
        : tab === "voice"
          ? "voice"
          : "text"
      : page;
  const title =
    page === "library"
      ? "我的项目"
      : page === "produce"
        ? "短剧制作"
        : navItems.find((n) => n.key === active)?.label || "项目工作台";
  useEffect(() => {
    document.title = [ep?.title, title, "幕桥 MUQIAO"]
      .filter(Boolean)
      .join(" · ");
  }, [title, ep?.title]);
  const queue = (w?.job_counts.running || 0) + (w?.job_counts.queued || 0);
  function open(key: string) {
    if (["voice", "text", "make"].includes(key)) {
      const episode = w?.episodes.find((e) => e.project === project);
      const first = w?.localizations.find(
        (l) => l.episode === episode?.id && l.locale === p?.locales[0],
      );
      const last = preference("mq-last-" + project);
      const previous = w?.localizations.find(
        (l) =>
          l.id === last &&
          w.episodes.some((e) => e.id === l.episode && e.project === project),
      );
      const target = currentLoc?.id || previous?.id || first?.id;
      go(target ? "studio/" + target + "/" + key : "studio");
    } else go(key);
  }
  const props = w ? { w, refresh, notify, go } : null;
  if (!w)
    return (
      <main className="mq-gate">
        <a href="/" className="mq-wordmark">
          <BrandLogo />
        </a>
        {needsLogin ? (
          <>
            <h1>进入制作工作台</h1>
            <p>登录自己的组织，或用《末班站台》的三集样片体验完整制作流程。</p>
            <div className="actions">
              <a
                className="button-link primary"
                href={
                  "/account/?next=" +
                  encodeURIComponent("/app/" + location.hash) +
                  "#login"
                }
              >
                登录工作台
              </a>
              <button disabled={entering} onClick={() => void enter(true)}>
                {entering ? "正在准备…" : "开始样片演示"}
              </button>
            </div>
            <a href="/account/#register">注册新组织</a>
          </>
        ) : (
          !error && <Loading />
        )}
        {error && (
          <>
            <Problem text={error} />
            <button disabled={entering} onClick={() => void enter()}>
              重试
            </button>
          </>
        )}
      </main>
    );
  return (
    <div
      className={
        "shell " +
        (simple ? "flow-shell " : fold ? "is-folded " : "") +
        (page === "studio" && lid ? "creative-shell" : "management-shell")
      }
    >
      <a
        href="#main"
        className="skip"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        跳至工作区
      </a>
      {menu && (
        <button
          className="nav-backdrop"
          aria-label="收起导航"
          onClick={() => setMenu(false)}
        />
      )}
      <Sidebar
        active={page === "produce" ? "text" : active}
        menu={menu}
        close={() => setMenu(false)}
        open={open}
        pending={w?.media.filter((m) => m.review === "pending").length || 0}
      />
      <div className="shell-main" inert={menu}>
        <header className="topbar">
          {simple && (
            <a className="flow-logo" aria-label="幕桥工作台" href="#/dashboard">
              <BrandLogo />
            </a>
          )}
          {simple && (
            <nav className="flow-hubs" aria-label="常用入口">
              <a
                aria-current={page === "dashboard" ? "page" : undefined}
                href="#/dashboard"
              >
                工作台
              </a>
              <a
                aria-current={page === "library" ? "page" : undefined}
                href="#/library"
              >
                我的项目
              </a>
            </nav>
          )}
          <button
            className="icon menu-toggle"
            aria-label="打开导航"
            aria-controls="workspace-sidebar"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            <Menu size={simple ? 17 : 20} />
            {simple && <span>全部工具</span>}
          </button>
          {!simple && (
            <>
              <button
                className="icon nav-resize"
                aria-label={fold ? "展开侧栏" : "收起侧栏"}
                aria-controls="workspace-sidebar"
                aria-expanded={!fold}
                title={fold ? "展开侧栏" : "收起侧栏，专注编辑"}
                onClick={() => setFold(!fold)}
              >
                {fold ? (
                  <PanelLeftOpen size={18} />
                ) : (
                  <PanelLeftClose size={18} />
                )}
              </button>
              <Breadcrumb
                org={w.organization}
                title={title}
                episode={ep?.title}
              />
            </>
          )}
          {toast && (
            <Notice
              key={toast + route}
              message={toast}
              dismiss={() => setToast("")}
            />
          )}
          <div className="global-actions">
            <button
              className="global-search"
              aria-label="搜索工作区"
              onClick={() => setSearchOpen(true)}
            >
              <Search size={16} />
              <span>{simple ? "搜索" : "搜索工作区"}</span>
              <kbd>Ctrl K</kbd>
            </button>
            <button
              className="icon task-link"
              onClick={() => go("tasks")}
              title="制作任务"
              aria-label={"查看制作任务，" + queue + " 项处理中"}
            >
              <Clock3 size={17} />
              {queue > 0 && <small>{queue}</small>}
            </button>
            <button
              className="icon theme-toggle"
              onClick={() => setLight(!light)}
              title={light ? "切换深色" : "切换浅色"}
              aria-label={light ? "切换深色" : "切换浅色"}
            >
              {light ? <Moon size={17} /> : <Sun size={17} />}
            </button>
            <button
              className="icon guide-toggle"
              onClick={() => setGuide(true)}
              aria-label="新手指南"
              title="新手指南"
            >
              <CircleHelp size={18} />
              {simple && <span>帮助</span>}
            </button>
            <button
              className="user-control"
              aria-label={(w?.user.name || "本机成员") + " · 工作区设置"}
              onClick={() => go("settings")}
            >
              <span className="user-initial" aria-hidden="true">
                {(w?.user.name || "本").slice(0, 1)}
              </span>
              <span>{w?.user.name || "本机成员"}</span>
            </button>
          </div>
        </header>
        <main className="sheet" tabIndex={-1} id="main">
          <div className="canvas">
            {error && (
              <>
                <Problem text={error} />
                <button onClick={() => void enter()}>重新连接</button>
              </>
            )}
            {!w || !props ? (
              <Loading />
            ) : toolRoutes.has(page) ? (
              <WorkspaceTools
                key={page}
                {...props}
                onDirty={onDirty}
                page={page}
                selected={project}
                choose={choose}
              />
            ) : page === "convert" ? (
              <QuickTranslate
                key={w.user.id}
                {...props}
                onDirty={onDirty}
                incoming={incoming?.file}
                consume={() => setIncoming(undefined)}
                example={lid === "try"}
                attach={lid === "attach" ? tab : undefined}
              />
            ) : page === "start" ? (
              <StartVideo
                key={route}
                {...props}
                translated={lid === "translated"}
                choose={choose}
                onDirty={onDirty}
                incoming={incoming?.file}
                incomingSubtitle={incoming?.subtitle}
                consume={() => setIncoming(undefined)}
                onFile={onFile}
              />
            ) : page === "dashboard" ? (
              <Dashboard
                {...props}
                selected={project}
                choose={choose}
                onFile={onFile}
              />
            ) : page === "sample" ? (
              <SampleIntro {...props} choose={choose} />
            ) : page === "produce" ? (
              <GuidedStudio
                key={w.user.id + "/" + lid}
                lid={lid}
                {...props}
                onDirty={onDirty}
              />
            ) : page === "library" ? (
              <Library {...props} selected={project} choose={choose} />
            ) : page === "studio" ? (
              lid ? (
                <Studio
                  key={w.user.id + "/" + lid}
                  {...props}
                  lid={lid}
                  tab={tab || "text"}
                  onDirty={onDirty}
                  focusTool={route.split("/")[3]}
                />
              ) : (
                <>
                  <Title title="本地化制作" />
                  <Empty>请在项目工作台上传剧集并选择目标市场。</Empty>
                  <button onClick={() => go("projects")}>打开项目工作台</button>
                </>
              )
            ) : page === "tasks" ? (
              <Tasks key={route} {...props} jobId={lid} />
            ) : page === "review" ? (
              <Review {...props} initialMedia={lid} onDirty={onDirty} />
            ) : page === "delivery" ? (
              <Delivery key={route} {...props} initialMedia={lid} />
            ) : page === "publish" ||
              page === "calendar" ||
              page === "channels" ||
              page === "analytics" ? (
              <Distribution
                key={route}
                {...props}
                view={page}
                prepare={page === "publish" && lid === "new"}
                initialMedia={
                  page === "publish" && lid === "new" ? tab : undefined
                }
                onDirty={onDirty}
              />
            ) : page === "settings" || page === "environment" ? (
              <Settings
                key={page}
                {...props}
                environment={page === "environment"}
              />
            ) : page === "projects" ||
              page === "versions" ||
              page === "assets" ? (
              <Projects
                onDirty={onDirty}
                key={page}
                {...props}
                selected={project}
                choose={choose}
                view={page}
                initial={lid}
              />
            ) : (
              <>
                <Title title="页面不存在" />
                <button onClick={() => go("projects")}>返回项目工作台</button>
              </>
            )}
          </div>
        </main>
      </div>
      {guide && <Guide w={w} go={go} close={() => setGuide(false)} />}
      {searchOpen && w && (
        <WorkspaceSearch
          w={w}
          choose={choose}
          open={open}
          go={go}
          close={() => setSearchOpen(false)}
        />
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
