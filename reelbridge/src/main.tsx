import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Menu, Search, X } from "lucide-react";
import { BrandLogo } from "./BrandLogo";
import { Breadcrumb, Sidebar, WorkspaceSearch, navItems } from "./WorkspaceNav";
import { api, ApiError, detail, type Workspace } from "./api";
import { Projects } from "./Projects";
import { Studio } from "./Studio";
import { Settings, Tasks } from "./Operations";
import { Distribution } from "./Distribution";
import { Review, Delivery } from "./ReviewCenter";
import { Empty, Loading, Problem, Title } from "./ui";
import { Dashboard } from "./Dashboard";
import { QuickTranslate } from "./QuickTranslate";
import { WorkspaceTools, toolRoutes } from "./WorkspaceTools";
import "./typography.css";
import "./style.css";
import "./workspace.css";
import "./workspace-frame.css";

const hash = () => location.hash.slice(1).replace(/^\//, "") || "dashboard";
function App() {
  const [w, setW] = useState<Workspace | null>(null),
    [error, setError] = useState(""),
    [route, setRoute] = useState(hash),
    [menu, setMenu] = useState(false),
    [searchOpen, setSearchOpen] = useState(false),
    [toast, setToast] = useState("");
  const [project, choose] = useState(
    () => localStorage.getItem("reel-project") || "",
  );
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
        !confirm("离开将丢失未保存或未下载的字幕，继续吗？")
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
    if (project) localStorage.setItem("reel-project", project);
  }, [project]);
  const [page, lid, tab] = route.split("/");
  const ready = w !== null;
  const hasJobs = !!w?.jobs.some(
    (j) => j.state === "queued" || j.state === "running",
  );
  useEffect(() => {
    const watchReview = page === "review";
    const watchPage =
      watchReview ||
      [
        "publish",
        "calendar",
        "channels",
        "analytics",
        "delivery",
        "tasks",
        "versions",
      ].includes(page);
    if (!ready || (!hasJobs && !watchPage)) return;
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
    if (watchPage) void sync();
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
  }, [page, ready, hasJobs, refresh]);
  useEffect(() => {
    if (!menu) return;
    const trigger = document.activeElement as HTMLElement | null;
    const sidebar = document.getElementById("workspace-sidebar");
    const controls = () =>
      Array.from(
        sidebar?.querySelectorAll<HTMLElement>("button, summary, a[href]") ||
          [],
      ).filter((b) => b.offsetParent !== null);
    (
      sidebar?.querySelector<HTMLButtonElement>('[aria-current="page"]') ||
      controls()[0]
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
    location.hash = "/" + to;
    setMenu(false);
  };
  const p = w?.projects.find((x) => x.id === project),
    currentLoc = w?.localizations.find((x) => x.id === lid),
    ep = w?.episodes.find((e) => e.id === currentLoc?.episode);
  const editingProject = page === "studio" ? ep?.project : undefined;
  useEffect(() => {
    if (editingProject) choose(editingProject);
  }, [editingProject]);
  useEffect(() => {
    if (currentLoc && page === "studio" && ep)
      localStorage.setItem("mq-last-" + ep.project, currentLoc.id);
  }, [currentLoc, page, ep]);
  const active =
    page === "studio"
      ? tab === "make"
        ? "make"
        : tab === "voice"
          ? "voice"
          : "text"
      : page;
  const title = navItems.find((n) => n.key === active)?.label || "项目工作台";
  function open(key: string) {
    if (["voice", "text", "make"].includes(key)) {
      const episode = w?.episodes.find((e) => e.project === project);
      const first = w?.localizations.find(
        (l) => l.episode === episode?.id && l.locale === p?.locales[0],
      );
      const last = localStorage.getItem("mq-last-" + project);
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
        active={active}
        menu={menu}
        close={() => setMenu(false)}
        open={open}
        pending={w?.media.filter((m) => m.review === "pending").length || 0}
      />
      <div className="shell-main" inert={menu}>
        <header className="topbar">
          <button
            className="icon menu-toggle"
            aria-label="打开导航"
            aria-controls="workspace-sidebar"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            <Menu size={20} />
          </button>
          <Breadcrumb
            org={w?.organization ?? "本地制作组"}
            title={title}
            episode={ep?.title}
          />
          <div className="global-actions">
            <button
              className="global-search"
              aria-label="搜索工作区"
              onClick={() => setSearchOpen(true)}
            >
              <Search size={16} />
              <span>搜索工作区</span>
              <kbd>Ctrl K</kbd>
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
                page={page}
                selected={project}
                choose={choose}
              />
            ) : page === "convert" ? (
              <QuickTranslate {...props} onDirty={onDirty} />
            ) : page === "dashboard" ? (
              <Dashboard {...props} selected={project} choose={choose} />
            ) : page === "studio" ? (
              lid ? (
                <Studio
                  key={route}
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
              <Tasks {...props} />
            ) : page === "review" ? (
              <Review {...props} initialMedia={lid} />
            ) : page === "delivery" ? (
              <Delivery {...props} />
            ) : page === "publish" ||
              page === "calendar" ||
              page === "channels" ||
              page === "analytics" ? (
              <Distribution
                key={route}
                {...props}
                view={page}
                prepare={page === "publish" && lid === "new"}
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
      {searchOpen && w && (
        <WorkspaceSearch
          w={w}
          choose={choose}
          open={open}
          go={go}
          close={() => setSearchOpen(false)}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button aria-label="关闭提示" onClick={() => setToast("")}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
