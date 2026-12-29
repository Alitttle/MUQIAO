import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEventHandler,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  Clapperboard,
  Languages,
  AudioLines,
  CalendarDays,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Menu,
  Play,
  Plus,
  X,
} from "lucide-react";
import script from "../samples/script.json";
import timeline from "../samples/film/timeline.json";
import { landingCopy } from "./landing-copy";
import { BrandLogo } from "./BrandLogo";
import { LanguagePicker } from "./LanguagePicker";
import {
  localized,
  parseLanguage,
  preferredLanguage,
  read,
  rememberLanguage,
  siteLanguages,
  type Lang,
} from "./site-language";
import {
  faq,
  groups,
  products,
  resources,
  solutions,
  steps,
  type Visual,
} from "./marketing-content";
import "./typography.css";
import "./marketing.css";

type Props = { lang: Lang };
const route = (lang: Lang, path = "") => "#" + lang + (path ? "/" + path : "");
const account = (lang: Lang, page: "register" | "login") =>
  "/account/?lang=" + lang + "#" + page;
const screens = {
  upload: new URL("./marketing-media/upload.webp", import.meta.url).href,
  detect: new URL("./marketing-media/detect.webp", import.meta.url).href,
  localize: new URL("./marketing-media/localize.webp", import.meta.url).href,
  subtitles: new URL("./marketing-media/subtitles.webp", import.meta.url).href,
  voice: new URL("./marketing-media/voice.webp", import.meta.url).href,
  produce: new URL("./marketing-media/produce.webp", import.meta.url).href,
  review: new URL("./marketing-media/review.webp", import.meta.url).href,
  distribute: new URL("./marketing-media/distribute.webp", import.meta.url)
    .href,
  calendar: new URL("./marketing-media/calendar.webp", import.meta.url).href,
};
const markets = ["en-US", "pt-BR", "es-MX", "ja-JP"] as const;
const marketColumn = [3, 5, 4, 6];

const clips = [
  new URL("../samples/film/trailer-en-US.mp4", import.meta.url).href,
  new URL("../samples/film/trailer-pt-BR.mp4", import.meta.url).href,
  new URL("../samples/film/trailer-es-MX.mp4", import.meta.url).href,
  new URL("../samples/film/trailer-ja-JP.mp4", import.meta.url).href,
];
const navKeys = Object.keys(groups) as (keyof typeof groups)[];

function Brand({
  lang,
  onClick,
}: Props & { onClick?: MouseEventHandler<HTMLAnchorElement> }) {
  return (
    <a
      className="mp-brand"
      href={route(lang)}
      aria-label={localized(lang)("幕桥首页", "MUQIAO home")}
      onClick={onClick}
    >
      <BrandLogo />
    </a>
  );
}
function Header({ lang, path }: Props & { path: string }) {
  const t = localized(lang),
    drawer = useRef<HTMLDialogElement>(null);

  const goHome: MouseEventHandler<HTMLAnchorElement> = (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    drawer.current?.close();
    if (location.hash === route(lang)) {
      event.preventDefault();
      window.scrollTo(0, 0);
    }
  };
  const links = navKeys.map((key) => (
    <a
      key={key}
      className="mp-nav-link"
      aria-current={path.split("/")[0] === key ? "page" : undefined}
      href={route(lang, key)}
    >
      {read(groups[key], lang)}
    </a>
  ));
  const actions = (
    <>
      <a href={account(lang, "login")}>{t("登录", "Log in")}</a>
      <a className="mp-button primary" href={account(lang, "register")}>
        {t("免费开始", "Start free")}
        <ArrowRight size={16} aria-hidden="true" />
      </a>
    </>
  );
  const languagePicker = (
    <LanguagePicker
      lang={lang}
      onChange={(next) => {
        drawer.current?.close();
        location.hash = route(next, path);
      }}
    />
  );
  return (
    <header className="mp-header" lang={siteLanguages[lang].tag}>
      <div className="mp-wrap mp-bar">
        <Brand lang={lang} onClick={goHome} />
        <nav className="mp-nav" aria-label={t("主导航", "Main navigation")}>
          {links}
        </nav>
        <div className="mp-actions">
          {languagePicker}
          {actions}
        </div>
        <button
          className="mp-menu"
          aria-haspopup="dialog"
          aria-controls="mp-navigation-menu"
          onClick={() => drawer.current?.showModal()}
          aria-label={t("打开导航", "Open menu")}
        >
          <Menu />
        </button>
      </div>
      <dialog
        id="mp-navigation-menu"
        className="mp-drawer"
        ref={drawer}
        onClick={(e) => {
          if (e.target === e.currentTarget) drawer.current?.close();
        }}
        aria-label={t("导航菜单", "Navigation menu")}
      >
        <div>
          <div className="mp-drawer-head">
            <Brand lang={lang} onClick={goHome} />
            <button
              aria-label={t("关闭导航", "Close menu")}
              onClick={() => drawer.current?.close()}
            >
              <X />
            </button>
          </div>
          <nav
            onClick={(event) => {
              if (
                event.target instanceof Element &&
                event.target.closest("a")
              ) {
                drawer.current?.close();
              }
            }}
          >
            {links}
            {languagePicker}
            {actions}
          </nav>
        </div>
      </dialog>
    </header>
  );
}
function Link({
  lang,
  path,
  children,
}: Props & { path: string; children: ReactNode }) {
  return (
    <a className="mp-link" href={route(lang, path)}>
      {children}
      <ArrowUpRight size={16} />
    </a>
  );
}
function Start({ lang, demo = false }: Props & { demo?: boolean }) {
  const t = localized(lang);
  return (
    <div className="mp-cta">
      <a className="mp-button primary" href={account(lang, "register")}>
        {demo ? t("免费开始", "Start free") : t("开始使用幕桥", "Get started")}
        <ArrowRight size={17} />
      </a>
      <a
        className="mp-button secondary"
        href={route(lang, demo ? "demo" : "contact")}
      >
        {demo ? t("预约演示", "Request a demo") : t("联系我们", "Contact us")}
      </a>
    </div>
  );
}
function FinalCTA({ lang }: Props) {
  const t = localized(lang);
  return (
    <section className="mp-final">
      <div className="mp-wrap">
        <h2>
          {t(
            "让你的下一部短剧，走向更广阔的世界。",
            "Take your next short drama to a wider world.",
          )}
        </h2>
        <Start lang={lang} />
      </div>
    </section>
  );
}
function Footer({ lang, path }: Props & { path: string }) {
  const t = localized(lang);
  return (
    <footer className="mp-footer">
      <div className="mp-wrap">
        <div className="mp-footer-grid">
          <div>
            <Brand lang={lang} />
            <p lang="en">AI-Powered Global Drama Studio</p>
          </div>
          <nav aria-label={t("产品导航", "Product links")}>
            <strong>{read(groups.product, lang)}</strong>
            {products.map((p) => (
              <a key={p.slug} href={route(lang, "product/" + p.slug)}>
                {read(p.name, lang)}
              </a>
            ))}
          </nav>
          <nav aria-label={t("解决方案导航", "Solutions links")}>
            <strong>{read(groups.solutions, lang)}</strong>
            {solutions.map((s) => (
              <a key={s.slug} href={route(lang, "solutions/" + s.slug)}>
                {read(s.name, lang)}
              </a>
            ))}
          </nav>
          <nav aria-label={t("资源与联系", "Resources and contact")}>
            <strong>{t("资源与联系", "Resources & contact")}</strong>
            {["workflow", "resources", "about", "contact"].map((k, i) => (
              <a key={k} href={route(lang, k)}>
                {
                  [
                    read(groups.workflow, lang),
                    read(groups.resources, lang),
                    read(groups.about, lang),
                    t("联系我们", "Contact us"),
                  ][i]
                }
              </a>
            ))}
          </nav>
        </div>
        <div className="mp-legal">
          <span>© {new Date().getFullYear()} MUQIAO 幕桥</span>
          <a href="/voice-credits.txt">HTS Voice “Mei” · CC BY 3.0</a>
          <a href={route(lang, "privacy")}>{t("隐私政策", "Privacy")}</a>
          <a href={route(lang, "terms")}>{t("服务条款", "Terms")}</a>
          <LanguagePicker
            lang={lang}
            onChange={(next) => {
              location.hash = route(next, path);
            }}
          />
        </div>
      </div>
    </footer>
  );
}
function Shot({ kind, caption }: { kind: Visual; caption: string }) {
  return (
    <figure className={"mp-shot mp-shot-" + kind}>
      <div>
        <img
          src={screens[kind]}
          loading="lazy"
          decoding="async"
          alt={caption}
        />
      </div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
function Film({ lang }: Props) {
  const t = localized(lang),
    copy = landingCopy[lang];
  const [market, select] = useState(
    lang === "zh" || lang === "ja-JP"
      ? 3
      : lang === "es-MX"
        ? 2
        : lang === "pt-BR"
          ? 1
          : 0,
  );
  const [playing, play] = useState(false);
  const [at, setAt] = useState(0);
  const [mediaError, setMediaError] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const initialSeek = useRef(0);
  const resume = useRef(false);
  const lines = script[0].lines.map((line, i) => [
    timeline.starts[i],
    ...line.slice(1),
  ]);
  const active = Math.max(
    0,
    lines.reduce(
      (last, line, i) => (Number(line[0]) <= at * 1000 + 30 ? i : last),
      0,
    ),
  );
  const start = (seconds: number) => {
    setMediaError(false);
    initialSeek.current = seconds;
    resume.current = true;
    setAt(seconds);
    if (video.current) {
      video.current.currentTime = seconds;
      void video.current.play().catch(() => {});
    } else play(true);
  };
  const changeLanguage = (i: number) => {
    if (market === i) return;
    const v = video.current;
    resume.current = !!v && !v.paused;
    initialSeek.current = Number(lines[active][0]) / 1000;
    v?.pause();
    select(i);
    setMediaError(false);
    setAt(initialSeek.current);
  };
  return (
    <figure className="mp-film" data-ui>
      <div className={"mp-screen" + (playing ? " is-playing" : "")}>
        {playing ? (
          <video
            key={market}
            controls
            ref={video}
            playsInline
            aria-label={
              t("原创样片第一集", "Original sample, episode one") +
              " · " +
              copy.voices[market]
            }
            src={clips[market]}
            preload="metadata"
            onLoadedMetadata={(e) => {
              const current = e.currentTarget;
              current.currentTime = initialSeek.current;
              if (resume.current) void current.play().catch(() => {});
            }}
            onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
            onEnded={() => {
              play(false);
              setAt(0);
            }}
            onError={() => {
              setMediaError(true);
              play(false);
            }}
          />
        ) : (
          <>
            <img
              src="/station.jpg"
              width="1100"
              height="734"
              fetchPriority="high"
              alt={t(
                "雨夜车站，林夏手握车票望向远处的列车员",
                "At a rain-soaked station, Lin Xia holds a ticket and looks toward the conductor.",
              )}
            />
            <button
              onClick={() => start(Number(lines[active][0]) / 1000)}
              aria-label={t(
                "播放《末班站台》第一集",
                "Play The Last Platform, episode one",
              )}
            >
              <Play size={18} fill="currentColor" />
              {copy.play}
              <span>00:{timeline.duration / 1000}</span>
            </button>
          </>
        )}
        {mediaError && (
          <p role="alert">
            {t(
              "样片暂时无法加载。请再次播放。",
              "The sample could not load. Please try again.",
            )}
          </p>
        )}
      </div>
      <figcaption className="mp-film-caption">
        <div className="mp-film-name">
          <strong>{copy.episode}</strong>
          <span>{copy.sample}</span>
        </div>
        <div className="mp-film-controls">
          <span>{copy.audio}</span>
          <div role="group" aria-label={copy.audio}>
            {markets.map((m, i) => (
              <button
                key={m}
                data-locale={m}
                aria-pressed={market === i}
                onClick={() => changeLanguage(i)}
              >
                {copy.voices[i]}
              </button>
            ))}
          </div>
        </div>
        <div
          className="mp-cue-track"
          role="group"
          aria-label={t("跳至对白片段", "Jump to a dialogue cue")}
        >
          {lines.map((line, i) => {
            const seconds = Number(line[0]) / 1000;
            const label =
              String(Math.floor(seconds / 60)).padStart(2, "0") +
              ":" +
              String(Math.floor(seconds % 60)).padStart(2, "0");
            return (
              <button
                key={seconds}
                onClick={() => start(seconds)}
                aria-pressed={active === i}
              >
                <time>{label}</time>
                <span lang={markets[market]}>{line[marketColumn[market]]}</span>
                <Play size={12} fill="currentColor" />
              </button>
            );
          })}
        </div>
        <small>{copy.looking}</small>
      </figcaption>
    </figure>
  );
}
function FAQ({ lang }: Props) {
  return (
    <div className="mp-faq">
      {faq.map(([q, a]) => (
        <details key={q[0]}>
          <summary>
            {read(q, lang)}
            <Plus size={18} />
          </summary>
          <p>{read(a, lang)}</p>
        </details>
      ))}
    </div>
  );
}
function Process({ lang, full = false }: Props & { full?: boolean }) {
  const t = localized(lang),
    [current, select] = useState(0),
    active = steps[current];
  if (full)
    return (
      <div className="mp-process-list">
        {steps.map((s, i) => (
          <article key={s.id}>
            <div>
              <p className="mp-caption">
                {t("制作步骤", "Production step")} {i + 1} / {steps.length}
              </p>
              <h2>{read(s.name, lang)}</h2>
              <p>{read(s.text, lang)}</p>
              {s.id === "localize" && (
                <p>
                  {t(
                    "生成译稿后，由审核员检查字幕时间和用词。需要修改的稿件退回编辑，另存新版本后再审。",
                    "A reviewer checks timing and word choice. Returned scripts are revised and saved as a new version before another review.",
                  )}
                </p>
              )}
            </div>
            <Shot
              kind={s.visual}
              caption={
                read(s.name, lang) + t(" · 工作界面", " · workspace view")
              }
            />
          </article>
        ))}
      </div>
    );
  return (
    <>
      <div
        className="mp-steps"
        role="group"
        aria-label={t("查看制作步骤", "Explore production steps")}
      >
        {steps.map((s, i) => (
          <button
            key={s.id}
            aria-pressed={current === i}
            onClick={() => select(i)}
          >
            {read(s.name, lang)}
          </button>
        ))}
      </div>
      <div className="mp-step-detail">
        <div>
          <h3>{read(active.name, lang)}</h3>
          <p>{read(active.text, lang)}</p>
          <Link lang={lang} path="workflow">
            {t("查看完整流程", "See the full workflow")}
          </Link>
        </div>
        <Shot
          kind={active.visual}
          caption={
            read(active.name, lang) + t(" · 工作界面", " · workspace view")
          }
        />
      </div>
    </>
  );
}
function Home({ lang }: Props) {
  const t = localized(lang),
    copy = landingCopy[lang];
  return (
    <>
      <section className="mp-hero">
        <div className="mp-wrap">
          <div className="mp-hero-copy">
            <div>
              <h1>{copy.title}</h1>
              <p className="mp-lead">{copy.lead}</p>
            </div>
            <div className="mp-cta">
              <a className="mp-button primary" href="/app/?demo=1#/dashboard">
                {copy.tryDemo}
                <ArrowRight size={17} />
              </a>
              <a className="mp-button secondary" href="/app/?demo=1#/convert">
                {copy.file}
              </a>
            </div>
          </div>
          <Film lang={lang} />
        </div>
      </section>
      <section className="mp-band">
        <div className="mp-wrap">
          <div className="mp-section-head">
            <h2>
              {t(
                "为短剧出海而建的制作工具",
                "Production tools for global short drama",
              )}
            </h2>
            <Link lang={lang} path="product">
              {t("查看全部产品", "Explore all products")}
            </Link>
          </div>
          <div className="mp-capabilities">
            {[0, 2, 3, 5].map((idx, i) => {
              const p = products[idx];
              const Icon = [Languages, AudioLines, Clapperboard, CalendarDays][
                i
              ];
              return (
                <a href={route(lang, "product/" + p.slug)} key={p.slug}>
                  <Icon size={24} strokeWidth={1.6} aria-hidden="true" />
                  <h3>
                    {read(p.name, lang)}
                    <ArrowUpRight size={18} />
                  </h3>
                  <p>
                    {read(
                      [
                        p.features[0],
                        p.features[1],
                        p.features[1],
                        p.features[1],
                      ][i],
                      lang,
                    )}
                  </p>
                </a>
              );
            })}
          </div>
        </div>
      </section>
      <section className="mp-band mp-tint">
        <div className="mp-wrap">
          <h2>
            {t(
              "从一集原片到一次发布",
              "From a locked cut to a published episode",
            )}
          </h2>
          <Process lang={lang} />
        </div>
      </section>
      <section className="mp-band mp-dark">
        <div className="mp-wrap mp-feature">
          <div>
            <h2>
              {t(
                "在画面里校对每一句台词",
                "Review every line against the picture",
              )}
            </h2>
            <p>
              {t(
                "字幕工作台把原片、源语言和角色上下文放在一起。点选时间轴上的对白，对照原文修改译文，再保存为独立版本供人工审核。",
                "The subtitle studio connects the original picture with source language and character context. Pick a timed line, compare the original and translation, then save a revision for human review.",
              )}
            </p>
            <Link lang={lang} path="product/subtitle-studio">
              {t("走进字幕工作台", "Explore Subtitle Studio")}
            </Link>
          </div>
          <Shot
            kind="subtitles"
            caption={t(
              "《末班站台》· 西语字幕编辑界面",
              "The Last Platform · Spanish subtitle editing",
            )}
          />
        </div>
      </section>
      <section className="mp-band">
        <div className="mp-wrap">
          <h2>{t("按团队找到合适的工作方式", "Workflows for your team")}</h2>
          <SolutionLinks lang={lang} />
        </div>
      </section>
      <section className="mp-band mp-tint">
        <div className="mp-wrap mp-faq-layout">
          <h2>{t("常见问题", "Frequently asked questions")}</h2>
          <FAQ lang={lang} />
        </div>
      </section>
      <FinalCTA lang={lang} />
    </>
  );
}
function SolutionLinks({ lang }: Props) {
  return (
    <div className="mp-index-list">
      {solutions.map((s) => (
        <a key={s.slug} href={route(lang, "solutions/" + s.slug)}>
          <h3>{read(s.name, lang)}</h3>
          <p>{read(s.need, lang)}</p>
          <ArrowDownRight size={21} />
        </a>
      ))}
    </div>
  );
}
function PageIntro({
  lang,
  parent,
  title,
  lead,
}: Props & { parent?: keyof typeof groups; title: string; lead?: string }) {
  const t = localized(lang);
  return (
    <div className="mp-page-intro">
      <div className="mp-wrap">
        <nav aria-label={t("页面路径", "Breadcrumb")}>
          <a href={route(lang)}>{t("首页", "Home")}</a>
          {parent && (
            <>
              {" "}
              / <a href={route(lang, parent)}>{read(groups[parent], lang)}</a>
            </>
          )}
        </nav>
        <h1>{title}</h1>
        {lead && <p className="mp-lead">{lead}</p>}
      </div>
    </div>
  );
}
function Page({ lang, path }: Props & { path: string }) {
  const t = localized(lang),
    [page, id, ...rest] = path.split("/");
  const product = page === "product" && products.find((p) => p.slug === id),
    solution = page === "solutions" && solutions.find((s) => s.slug === id),
    resource = page === "resources" && resources.find((r) => r.slug === id);
  if (!path) return <Home lang={lang} />;
  if (!rest.length && product)
    return (
      <>
        <PageIntro
          lang={lang}
          parent="product"
          title={read(product.name, lang)}
          lead={read(product.aim, lang)}
        />
        <section className="mp-band">
          <div className="mp-wrap mp-feature">
            <div>
              <h2>{t("团队面对的问题", "The production challenge")}</h2>
              <p>{read(product.problem, lang)}</p>
              <h3>{t("核心能力", "What you can do")}</h3>
              <ul className="mp-bullets">
                {product.features.map((f) => (
                  <li key={f[0]}>{read(f, lang)}</li>
                ))}
              </ul>
            </div>
            <Shot
              kind={product.visual}
              caption={
                read(product.name, lang) +
                t(" · 本地示例项目实拍界面", " · local demo project interface")
              }
            />
          </div>
        </section>
        <section className="mp-band mp-tint">
          <div className="mp-wrap mp-columns">
            <div>
              <h2>{t("实际工作流程", "How it works")}</h2>
              <p>{read(product.process, lang)}</p>
            </div>
            <div>
              <h2>{t("典型使用场景", "When to use it")}</h2>
              <p>{read(product.context, lang)}</p>
            </div>
          </div>
        </section>
        <FinalCTA lang={lang} />
      </>
    );
  if (!rest.length && solution) {
    const p = products[solution.product];
    return (
      <>
        <PageIntro
          lang={lang}
          parent="solutions"
          title={read(solution.name, lang)}
          lead={read(solution.need, lang)}
        />
        <section className="mp-band">
          <div className="mp-wrap mp-feature">
            <div>
              <h2>{t("团队如何协作", "Team workflow")}</h2>
              <ol className="mp-bullets">
                {solution.flow.map((f) => (
                  <li key={f[0]}>{read(f, lang)}</li>
                ))}
              </ol>
              <h3>{t("交付结果", "What the team gets")}</h3>
              <p>{read(solution.result, lang)}</p>
              <Link lang={lang} path={"product/" + p.slug}>
                {read(p.name, lang)}
              </Link>
            </div>
            <Shot
              kind={p.visual}
              caption={
                read(p.name, lang) + t(" · 示例工作界面", " · sample workspace")
              }
            />
          </div>
        </section>
        <FinalCTA lang={lang} />
      </>
    );
  }
  if (!rest.length && resource)
    return (
      <>
        <PageIntro
          lang={lang}
          parent="resources"
          title={read(resource.title, lang)}
          lead={read(resource.group, lang)}
        />
        <section className="mp-band">
          <div className="mp-wrap mp-reading">
            {resource.slug === "questions" ? (
              <FAQ lang={lang} />
            ) : (
              resource.body.map((text) => (
                <p key={text[0]}>{read(text, lang)}</p>
              ))
            )}
            <Link lang={lang} path="resources">
              {t("返回资源中心", "Back to resources")}
            </Link>
          </div>
        </section>
      </>
    );
  if (!id && !rest.length)
    switch (page) {
      case "product":
        return (
          <>
            <PageIntro
              lang={lang}
              title={t("产品", "Products")}
              lead={t(
                "为翻译、配音、成片与发行团队连接每一步制作决定。",
                "Connect translation, voice, finishing and release decisions across the production team.",
              )}
            />
            <div className="mp-band">
              <div className="mp-wrap mp-index-list">
                {products.map((p) => (
                  <a key={p.slug} href={route(lang, "product/" + p.slug)}>
                    <h3>{read(p.name, lang)}</h3>
                    <p>{read(p.aim, lang)}</p>
                    <ArrowDownRight />
                  </a>
                ))}
              </div>
            </div>
          </>
        );
      case "solutions":
        return (
          <>
            <PageIntro
              lang={lang}
              title={read(groups.solutions, lang)}
              lead={t(
                "围绕不同团队的交付任务安排制作流程。",
                "Shape the production workflow around what each team has to deliver.",
              )}
            />
            <div className="mp-band">
              <div className="mp-wrap">
                <SolutionLinks lang={lang} />
              </div>
            </div>
          </>
        );
      case "workflow":
        return (
          <>
            <PageIntro
              lang={lang}
              title={read(groups.workflow, lang)}
              lead={t(
                "跟随《末班站台》样片，从原片检测、译文审核一路走到成片发行。",
                "Follow The Last Platform from media inspection and subtitle approval through to release.",
              )}
            />
            <div className="mp-band">
              <div className="mp-wrap">
                <Process lang={lang} full />
              </div>
            </div>
            <FinalCTA lang={lang} />
          </>
        );
      case "resources":
        return (
          <>
            <PageIntro
              lang={lang}
              title={read(groups.resources, lang)}
              lead={t(
                "使用教程、素材准备指南与本地版技术说明。",
                "Practical tutorials, preparation notes and technical details for the local edition.",
              )}
            />
            <div className="mp-band">
              <div className="mp-wrap mp-index-list">
                {resources.map((r) => (
                  <a key={r.slug} href={route(lang, "resources/" + r.slug)}>
                    <span className="mp-caption">{read(r.group, lang)}</span>
                    <h3>{read(r.title, lang)}</h3>
                    <ArrowDownRight />
                  </a>
                ))}
              </div>
            </div>
          </>
        );
      case "about":
        return (
          <>
            <PageIntro
              lang={lang}
              title={t("关于幕桥", "About MUQIAO")}
              lead={t(
                "让好故事，跨越语言与文化。",
                "Stories Without Language Barriers.",
              )}
            />
            <section className="mp-band">
              <div className="mp-wrap mp-feature">
                <div>
                  <h2>
                    {t("为短剧本地化团队而做", "Built for short drama teams")}
                  </h2>
                  <p>
                    {t(
                      "幕桥围绕一集短剧在一个市场的版本展开协作。我们的愿景是让翻译、配音、审核和发行人员在同一条制作记录上工作，同时保留每个市场的表达选择。",
                      "MUQIAO organizes work around one episode in one market. Our aim is to give translators, voice editors, reviewers and publishers a shared production record while preserving local editorial choices.",
                    )}
                  </p>
                  <h3>{t("项目与团队", "Project and team")}</h3>
                  <p>
                    {t(
                      "幕桥目前是本地开发的毕业设计项目。产品以原创短剧《末班站台》演示制作流程。欢迎制作和发行团队通过表单留下反馈或演示需求。",
                      "MUQIAO is a locally developed graduation project. Its original short drama, The Last Platform, illustrates the production workflow. Production and distribution teams can submit feedback or a demo request through the contact form.",
                    )}
                  </p>
                  <Link lang={lang} path="contact">
                    {t("联系项目团队", "Contact the project team")}
                  </Link>
                </div>
                <figure className="mp-about-still">
                  <img
                    src="/station.jpg"
                    width="1100"
                    height="734"
                    alt={t(
                      "《末班站台》原创分镜",
                      "Original still from The Last Platform",
                    )}
                  />
                </figure>
              </div>
            </section>
          </>
        );
      case "contact":
      case "demo":
        return <Inquiry lang={lang} demo={page === "demo"} />;
      case "privacy":
      case "terms":
        return <LocalPolicy lang={lang} privacy={page === "privacy"} />;
    }
  return (
    <>
      <PageIntro lang={lang} title={t("页面不存在", "Page not found")} />
      <div className="mp-band">
        <div className="mp-wrap">
          <Link lang={lang} path="">
            {t("返回首页", "Back to home")}
          </Link>
        </div>
      </div>
    </>
  );
}
function Inquiry({ lang, demo }: Props & { demo: boolean }) {
  const t = localized(lang),
    [status, set] = useState<"idle" | "sending" | "done" | "error">("idle"),
    [detail, setDetail] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (status === "sending") return;
    const data = new FormData(e.currentTarget);
    set("sending");
    setDetail("");
    try {
      const response = await fetch("/api/v1/inquiries", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Reel-Request": "studio",
        },
        body: JSON.stringify({
          kind: demo ? "demo" : "contact",
          name: String(data.get("name")).trim(),
          email: String(data.get("email")).trim(),
          message: String(data.get("message")).trim(),
        }),
      });
      if (!response.ok) {
        setDetail(
          response.status === 422
            ? t(
                "请核对姓名、邮箱和留言长度。",
                "Check the name, email and message length.",
              )
            : t(
                "服务暂时无法接收，请稍后重试。",
                "The service could not receive this request. Please retry.",
              ),
        );
        set("error");
        return;
      }
      set("done");
    } catch {
      setDetail(
        t(
          "网络连接失败，请保留填写内容并重试。",
          "Connection failed. Your entries are preserved; please retry.",
        ),
      );
      set("error");
    }
  }
  return (
    <>
      <PageIntro
        lang={lang}
        title={
          demo ? t("预约演示", "Request a demo") : t("联系我们", "Contact us")
        }
        lead={
          demo
            ? t(
                "说明你最想了解的制作环节，方便团队准备对应的演示。",
                "Tell us which part of production you want to see so the team can prepare the right demonstration.",
              )
            : t(
                "产品使用、项目反馈和合作需求都可在这里留言。",
                "Send a product question, project feedback or a collaboration inquiry.",
              )
        }
      />
      <div className="mp-band">
        <div className="mp-wrap mp-reading">
          {status === "done" ? (
            <div role="status">
              <h2>{t("已收到留言", "Request received")}</h2>
              <p>
                {t(
                  "你的信息已保存在本地系统，可由项目团队查看。",
                  "Your message has been stored in this local system for the project team.",
                )}
              </p>
              <Link lang={lang} path="">
                {t("返回首页", "Back to home")}
              </Link>
            </div>
          ) : (
            <form className="mp-form" onSubmit={submit}>
              <label>
                {t("姓名", "Name")}
                <input
                  name="name"
                  autoComplete="name"
                  required
                  maxLength={120}
                />
              </label>
              <label>
                {t("联系邮箱", "Contact email")}
                <input
                  name="email"
                  autoComplete="email"
                  type="email"
                  required
                  maxLength={100}
                />
              </label>
              <label>
                {demo
                  ? t("希望演示的内容", "What would you like to see?")
                  : t("留言", "Message")}
                <textarea name="message" rows={5} required maxLength={4000} />
              </label>
              <p className="mp-caption">
                {t(
                  "提交后，信息将保存在本机开发环境。",
                  "Submissions are stored in this local development environment.",
                )}{" "}
                <a href={route(lang, "privacy")}>
                  {t("隐私政策", "Privacy policy")}
                </a>
              </p>
              {status === "error" && (
                <p className="mp-error" role="alert">
                  {detail}
                </p>
              )}
              <button
                className="mp-button primary"
                disabled={status === "sending"}
              >
                {status === "sending"
                  ? t("正在提交…", "Sending…")
                  : t("提交留言", "Send request")}
                <ArrowRight size={16} />
              </button>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
function LocalPolicy({ lang, privacy }: Props & { privacy: boolean }) {
  const t = localized(lang);
  return (
    <>
      <PageIntro
        lang={lang}
        title={
          privacy
            ? t("隐私政策", "Privacy policy")
            : t("服务条款", "Terms of use")
        }
        lead={t(
          "适用于当前本地开发版本",
          "For the current local development edition",
        )}
      />
      <section className="mp-band">
        <div className="mp-wrap mp-reading">
          {privacy ? (
            <>
              <h2>{t("本机保存哪些资料", "What is stored locally")}</h2>
              <p>
                {t(
                  "联系表单保存姓名、邮箱、留言与请求类型。使用工作台时，账号、组织资料、上传的媒体、译文、配音、审核及发布回执会保存在配置的数据库和媒体目录，用于完成相应操作。",
                  "The contact form stores your name, email, message and request type. Workspace accounts, organization records, uploaded media, translations, audio, reviews and release receipts are stored in the configured database and media location to support those operations.",
                )}
              </p>
              <h3>{t("访问与资料处理", "Access and data requests")}</h3>
              <p>
                {t(
                  "工作台使用登录会话区分用户与组织。使用共享设备时请退出账户。需要核对或处理资料时，请向本机实例管理员说明相关组织或留言。",
                  "The workspace uses sessions to identify users and organizations. Sign out on shared devices. To review or manage records, identify the organization or inquiry to the administrator of this instance.",
                )}
              </p>
            </>
          ) : (
            <>
              <h2>{t("素材与审核责任", "Media and review")}</h2>
              <p>
                {t(
                  "请只上传有权使用的视频、音频、剧本和角色资料。提交配音、翻译和最终成片前，由团队核对内容、授权和适用的发布要求。",
                  "Upload only video, audio, scripts and character material you may use. Your team should check the content, permissions and publishing requirements before approving voices, translations and final cuts.",
                )}
              </p>
              <h3>
                {t("发布与实验功能", "Publishing and experimental features")}
              </h3>
              <p>
                {t(
                  "当前平台发布由操作者到对应平台完成。工作台保存发布准备资料与人工回执。口型同步仅为提供样片的概念验证，具体功能以当前实例和已配置的模型为准。",
                  "Operators publish on the relevant platforms. The workspace stores prepared packages and manual receipts. Lip sync is a sample-based proof of concept. Available features depend on the instance and its configured models.",
                )}
              </p>
            </>
          )}
          <Link lang={lang} path="contact">
            {t("联系项目团队", "Contact the project team")}
          </Link>
        </div>
      </section>
    </>
  );
}
const getHash = () => location.hash.slice(1);
const legacyPaths = new Set([
  "convert",
  "projects",
  "studio",
  "tasks",
  "review",
  "delivery",
  "publish",
  "calendar",
  "channels",
  "analytics",
  "settings",
  "environment",
  "versions",
  "assets",
]);
function Marketing() {
  const [hash, change] = useState(getHash);
  useEffect(() => {
    const sync = () => change(getHash());
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const parts = hash.replace(/^[\/]+/, "").split("/");
  const pathLanguage = parseLanguage(parts[0]);
  const legacy = legacyPaths.has(parts[0]);
  const lang = pathLanguage ?? preferredLanguage();
  const path = (pathLanguage ? parts.slice(1) : parts).join("/");
  useEffect(() => {
    if (legacy) {
      location.replace("/app/" + location.search + location.hash);
      return;
    }
    document.documentElement.lang = siteLanguages[lang].tag;
    rememberLanguage(lang);
    const [page, id] = path.split("/"),
      t = localized(lang);
    const item =
      page === "product"
        ? products.find((p) => p.slug === id)?.name
        : page === "solutions"
          ? solutions.find((p) => p.slug === id)?.name
          : page === "resources"
            ? resources.find((p) => p.slug === id)?.title
            : undefined;
    const titles: Record<string, string> = {
      demo: t("预约演示", "Request a demo"),
      contact: t("联系我们", "Contact"),
      privacy: t("隐私政策", "Privacy"),
      terms: t("服务条款", "Terms"),
    };
    const name = item
      ? read(item, lang)
      : Object.hasOwn(groups, page)
        ? read(groups[page as keyof typeof groups], lang)
        : titles[page];
    document.title =
      (name ? name + " · " : "") +
      "MUQIAO 幕桥 · AI-Powered Global Drama Studio";
    window.scrollTo(0, 0);
  }, [hash, lang, path, legacy]);
  if (legacy) return null;
  return (
    <div className="mp-site">
      <a
        className="mp-skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("content")?.focus();
        }}
      >
        {localized(lang)("跳到正文", "Skip to content")}
      </a>
      <Header key={hash} lang={lang} path={path} />
      <main id="content" data-route={path} tabIndex={-1}>
        <Page key={hash} lang={lang} path={path} />
      </main>
      <Footer lang={lang} path={path} />
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Marketing />);
