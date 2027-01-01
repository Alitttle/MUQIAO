import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  MailOpen,
} from "lucide-react";
import { BrandLogo } from "./BrandLogo";
import { LanguagePicker } from "./LanguagePicker";
import { landingCopy } from "./landing-copy";
import {
  localized,
  preferredLanguage,
  rememberLanguage,
  siteLanguages,
  type Lang,
} from "./site-language";
import "./account.css";

const params = new URLSearchParams(location.search);
function pageTitles(lang: Lang) {
  const t = localized(lang);
  return {
    login: t("登录幕桥", "Sign in to MUQIAO"),
    register: t("创建工作区", "Create a workspace"),
    forgot: t("找回密码", "Forgot your password?"),
    verify: t("验证邮箱", "Verify your email"),
    reset: t("设置新密码", "Reset your password"),
  };
}
type Screen = keyof ReturnType<typeof pageTitles>;
const dashboard = "/app/#/dashboard";

function nextWorkspace() {
  const next = params.get("next");
  if (!next?.startsWith("/app/")) return dashboard;
  try {
    const url = new URL(next, location.origin);
    if (
      url.origin === location.origin &&
      !url.username &&
      !url.password &&
      url.pathname === "/app/"
    ) {
      return url.pathname + url.hash;
    }
  } catch {
    /* A malformed return address falls back to the dashboard. */
  }
  return dashboard;
}

function route() {
  const [screen = "", query = ""] = location.hash.slice(1).split("?");
  return {
    screen: (Object.hasOwn(pageTitles("zh"), screen)
      ? screen
      : "login") as Screen,
    query: new URLSearchParams(query),
  };
}

function createAccountClient(lang: Lang) {
  const t = localized(lang);
  const failure: Record<number, string> = {
    400: t(
      "链接已失效或已使用，请重新申请。",
      "This link has expired or has already been used. Request a new one.",
    ),
    401: t(
      "登录信息无效，请核对账号和密码。",
      "Check your account and password, then sign in again.",
    ),
    403: t(
      "当前账号或组织已暂停，请联系运营方。",
      "This account or workspace is suspended. Contact the operator.",
    ),
    409: t("该账号已完成绑定。", "This account has already been linked."),
    422: t(
      "请检查邮箱、用户名或密码格式。",
      "Check the format of your email, username or password.",
    ),
    429: t(
      "请求过于频繁，请稍后再试。",
      "Too many requests. Try again shortly.",
    ),
  };

  return async function post(path: string, data: Record<string, string>) {
    const response = await fetch("/api/v1/" + path, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Reel-Request": "studio",
      },
      body: JSON.stringify(data),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      const detail =
        lang === "zh" && typeof result?.detail === "string"
          ? result.detail
          : failure[response.status];
      throw new Error(
        detail ||
          t(
            "请求未完成，请稍后重试。",
            "The request could not be completed. Try again.",
          ),
      );
    }
  };
}
function MailMessage({
  screen,
  email,
  lang,
  onRetry,
}: {
  screen: Screen;
  email: string;
  lang: Lang;
  onRetry: () => void;
}) {
  const t = localized(lang);
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const reset = screen === "forgot";
  async function selectMessage(file: File | undefined) {
    if (!file) return;
    setInvalid(false);
    const requested = location.hash;
    try {
      if (file.size > 65536 || !file.name.toLowerCase().endsWith(".txt"))
        throw new Error();
      // Read only a manually selected file. Never navigate to an address supplied by the file.
      const message = (await file.text()).replace(/\r\n/g, "\n");
      const recipient = message
        .match(/^To: ([^\n]+)\n/)?.[1]
        .trim()
        .toLowerCase();
      const urls = message.match(/^https?:\/\/\S+$/gm);
      if (!recipient || (email && email !== recipient) || urls?.length !== 1)
        throw new Error();
      const url = new URL(urls[0]);
      const [route, suffix] = url.hash.split("?");
      const query = new URLSearchParams(suffix);
      const token = query.get("token");
      const link = screen === "verify";
      if (
        url.origin !== location.origin ||
        url.username ||
        url.password ||
        url.pathname !== "/account/" ||
        route !== (reset ? "#reset" : "#verify") ||
        !token ||
        !/^[A-Za-z0-9_-]{43}$/.test(token) ||
        (link ? query.get("mode") !== "link" : query.has("mode"))
      )
        throw new Error();
      if (location.hash === requested && input.current)
        location.hash = route + "?token=" + token + (link ? "&mode=link" : "");
    } catch {
      setInvalid(true);
    } finally {
      if (input.current) input.current.value = "";
    }
  }
  const label = reset
    ? t("打开重置邮件", "Open a reset message")
    : t("打开验证邮件", "Open a verification message");
  return (
    <div className="account-mail-help">
      <strong>
        {t("在哪里查看验证邮件？", "Where can I find the verification email?")}
      </strong>
      <p>
        {t(
          "邮件会保存在项目的以下目录。你也可以打开邮件，把里面的完整链接复制到浏览器。",
          "Local mode saves links in the project folder below. You can also open the message and copy its link into the browser.",
        )}
      </p>
      <code>.local-data/private-mail/</code>
      <input
        type="file"
        hidden
        accept=".txt,text/plain"
        aria-label={label}
        ref={input}
        onChange={(e) => void selectMessage(e.currentTarget.files?.[0])}
      />
      <button
        type="button"
        className="account-submit"
        onClick={() => input.current?.click()}
      >
        <MailOpen size={18} />
        {label}
      </button>
      <p className="account-note">
        {t(
          "请选择收件人匹配的最新 .txt 文件。只在本机读取链接，不上传邮件。",
          "Choose the latest .txt message for this address. Only the link is used, on this device.",
        )}
      </p>
      {invalid && (
        <p role="alert" className="account-error">
          {t(
            "这封邮件与本次申请不匹配。请核对收件人和邮件用途，选择最新的文件。",
            "This message doesn’t match the request. Select the latest message for the right address and action.",
          )}
        </p>
      )}
      {email && (
        <button className="account-plain" type="button" onClick={onRetry}>
          {t("换个邮箱", "Use another email")}
        </button>
      )}
    </div>
  );
}

function AccountForm({ screen, query }: ReturnType<typeof route>) {
  const [lang, setLang] = useState(preferredLanguage);
  const t = localized(lang),
    titles = pageTitles(lang),
    post = createAccountClient(lang);
  const [visible, setVisible] = useState(false),
    [email, setEmail] = useState(""),
    [mismatch, setMismatch] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.documentElement.lang = siteLanguages[lang].tag;
    rememberLanguage(lang);
  }, [lang]);

  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false);
  useEffect(() => {
    window.scrollTo(0, 0);
    if (done) heading.current?.focus({ preventScroll: true });
  }, [screen, done]);
  const token = query.get("token") || "";
  const legacy = query.get("mode") === "link";
  const registerDetails = screen === "verify" && !!token && !legacy;
  const needsMail = screen === "register" || screen === "forgot";
  const needsPassword =
    screen === "login" || registerDetails || (screen === "reset" && !!token);
  const noResetLink = screen === "reset" && !token;
  const verifyWithoutToken = screen === "verify" && !token;
  const home = lang === "zh" ? "/" : "/?lang=" + lang;
  const completed =
    done &&
    (registerDetails || screen === "reset" || (screen === "verify" && !!token));
  const title = done
    ? registerDetails
      ? t("工作区已创建", "Your workspace is ready")
      : completed
        ? screen === "reset"
          ? t("密码已更新", "Password updated")
          : t("邮箱已验证", "Email verified")
        : t("已收到申请", "Request received")
    : titles[screen];
  useEffect(() => {
    document.title = title + " · MUQIAO";
  }, [title]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form)) as Record<
      string,
      string
    >;
    setBusy(true);
    setMismatch(false);
    setVisible(false);
    for (const name of ["email", "login", "name", "organization"])
      if (values[name]) values[name] = values[name].trim();
    setError("");
    try {
      if (screen === "login") {
        await post("session/login", values);
        if (form.isConnected) location.assign(nextWorkspace());
        return;
      }
      if (needsMail)
        await post("accounts/" + screen, { email: values.email, lang });
      else if (screen === "verify" && !token)
        await post("accounts/link", { lang });
      else if (screen === "verify" && legacy)
        await post("accounts/link/confirm", { token });
      else {
        if (values.password !== values.confirm) {
          setMismatch(true);
          form.querySelector<HTMLInputElement>("[name=confirm]")?.focus();
          throw new Error(
            t("两次密码输入不一致。", "The passwords do not match."),
          );
        }
        delete values.confirm;
        await post("accounts/" + screen, { ...values, token });
      }
      if (!form.isConnected) return;
      setEmail(values.email?.trim().toLowerCase() || "");
      setDone(true);
      if (token)
        history.replaceState(
          null,
          "",
          location.pathname + location.search + "#" + screen,
        );
    } catch (e) {
      setError(
        e instanceof TypeError
          ? t(
              "连接失败，请检查本地服务。",
              "Connection failed. Check the local service.",
            )
          : e instanceof Error
            ? e.message
            : t("提交失败，请重试。", "Submission failed. Please retry."),
      );
    } finally {
      setBusy(false);
    }
  }

  function changeLanguage(next: Lang) {
    const url = new URL(location.href);
    url.searchParams.set("lang", next);
    history.replaceState(null, "", url.href);
    setLang(next);
    setError("");
    setMismatch(false);
    setVisible(false);
  }
  return (
    <div className="account-layout">
      <header className="account-head">
        <a className="account-brand" href={home}>
          <BrandLogo />
        </a>
        <LanguagePicker lang={lang} onChange={changeLanguage} />
      </header>
      <main className="account-stage">
        <aside className="account-still" aria-hidden="true">
          <img src="/platform-night.webp" fetchPriority="high" alt="" />
          <div>
            <span>{landingCopy[lang].sample}　 /　00:36</span>
            <strong>{landingCopy[lang].episode}</strong>
            <p>{landingCopy[lang].voices.join("　·　")}</p>
          </div>
        </aside>
        <section className="account-card" aria-labelledby="account-heading">
          <a className="account-back" href={home}>
            <ArrowLeft size={15} />
            {t("返回官网", "Back to MUQIAO")}
          </a>
          {done && (
            <CheckCircle2
              className="account-check"
              size={26}
              aria-hidden="true"
            />
          )}
          <h1 id="account-heading" tabIndex={-1} ref={heading}>
            {title}
          </h1>
          {done ? (
            <>
              <p role="status">
                {registerDetails
                  ? t(
                      "你的组织已就绪，现在可以创建第一个短剧项目。",
                      "Your organization is ready. Create your first drama project in the workspace.",
                    )
                  : screen === "reset"
                    ? t(
                        "请使用新密码重新登录。",
                        "Sign in again with your new password.",
                      )
                    : completed
                      ? t(
                          "今后可以通过这个邮箱找回密码。",
                          "You can now recover your account with this email address.",
                        )
                      : t(
                          "如该邮箱可用于此次操作，验证链接将写入本机开发信箱。",
                          "If this address is eligible, the link will be written to the local development mailbox.",
                        )}
              </p>
              {!completed && (
                <MailMessage
                  lang={lang}
                  screen={screen}
                  email={email}
                  onRetry={() => {
                    setDone(false);
                    setEmail("");
                  }}
                />
              )}
              <a
                className={
                  completed
                    ? "account-submit"
                    : "account-plain account-login-link"
                }
                href={
                  screen === "reset" || !completed ? "#login" : nextWorkspace()
                }
              >
                {screen === "reset" || !completed
                  ? t("前往登录", "Go to sign in")
                  : t("进入工作区", "Open workspace")}
                <ArrowRight size={16} />
              </a>
            </>
          ) : (
            <>
              <p>
                {screen === "login"
                  ? t(
                      "使用已注册的邮箱或团队分配的用户名。",
                      "Use your registered email or the username assigned by your team.",
                    )
                  : screen === "register"
                    ? t(
                        "本机版会将验证邮件保存在这台电脑上。打开邮件后即可完成注册。",
                        "Local edition. Open the message saved on this computer to finish setup.",
                      )
                    : screen === "forgot"
                      ? t(
                          "输入已验证的邮箱后，在这台电脑上打开重置邮件。链接 30 分钟内有效。",
                          "Open the message saved on this computer within 30 minutes to reset your password.",
                        )
                      : noResetLink
                        ? t(
                            "请先申请密码重置链接。",
                            "Request a password reset link first.",
                          )
                        : screen === "reset"
                          ? t(
                              "更新后，所有设备都需要重新登录。",
                              "After updating, sign in again on all devices.",
                            )
                          : registerDetails
                            ? t(
                                "填写团队信息并设置密码，完成邮箱验证与注册。",
                                "Enter your team details and choose a password to verify your email and finish registration.",
                              )
                            : legacy
                              ? t(
                                  "请在已登录该旧账号的浏览器中确认绑定。",
                                  "Confirm in the browser where you are signed in to the original account.",
                                )
                              : t(
                                  "旧工作区使用邮箱型用户名时，可在已登录状态下申请绑定该邮箱。",
                                  "If your existing workspace username is an email, sign in first to verify that address for recovery.",
                                )}
              </p>
              {noResetLink ? (
                <a className="account-submit" href="#forgot">
                  {t("申请重置链接", "Request reset link")}
                  <ArrowRight size={16} />
                </a>
              ) : (
                <form
                  onSubmit={submit}
                  aria-busy={busy}
                  onInput={() => {
                    if (error) setError("");
                    if (mismatch) setMismatch(false);
                  }}
                >
                  {screen === "login" && (
                    <label>
                      {t("邮箱或用户名", "Email or username")}
                      <input
                        autoComplete="username"
                        name="login"
                        minLength={3}
                        maxLength={100}
                        required
                      />
                    </label>
                  )}
                  {needsMail && (
                    <label>
                      {t("邮箱地址", "Email address")}
                      <input
                        type="email"
                        autoComplete="email"
                        name="email"
                        maxLength={100}
                        required
                      />
                    </label>
                  )}
                  {registerDetails && (
                    <>
                      <label>
                        {t("你的姓名", "Your name")}
                        <input
                          name="name"
                          autoComplete="name"
                          maxLength={120}
                          required
                        />
                      </label>
                      <label>
                        {t("组织名称", "Organization name")}
                        <input
                          name="organization"
                          autoComplete="organization"
                          maxLength={120}
                          required
                        />
                      </label>
                    </>
                  )}
                  {needsPassword && (
                    <>
                      <div className="account-password">
                        <label htmlFor="account-password">
                          {screen === "login"
                            ? t("密码", "Password")
                            : t(
                                "新密码（8–128 个字符）",
                                "New password (8–128 characters)",
                              )}
                        </label>
                        <div>
                          <input
                            id="account-password"
                            name="password"
                            type={visible ? "text" : "password"}
                            minLength={8}
                            maxLength={128}
                            required
                            autoComplete={
                              screen === "login"
                                ? "current-password"
                                : "new-password"
                            }
                          />
                          <button
                            type="button"
                            className="account-reveal"
                            aria-controls={
                              screen === "login"
                                ? "account-password"
                                : "account-password account-confirm"
                            }
                            aria-label={
                              screen === "login"
                                ? visible
                                  ? t("隐藏密码", "Hide password")
                                  : t("显示密码", "Show password")
                                : visible
                                  ? t(
                                      "隐藏两次输入的密码",
                                      "Hide both passwords",
                                    )
                                  : t(
                                      "显示两次输入的密码",
                                      "Show both passwords",
                                    )
                            }
                            onClick={() => setVisible((v) => !v)}
                          >
                            {visible ? <EyeOff size={19} /> : <Eye size={19} />}
                          </button>
                        </div>
                      </div>
                      {screen !== "login" && (
                        <label>
                          {t("确认新密码", "Confirm new password")}
                          <input
                            id="account-confirm"
                            type={visible ? "text" : "password"}
                            name="confirm"
                            minLength={8}
                            maxLength={128}
                            required
                            autoComplete="new-password"
                            aria-invalid={mismatch || undefined}
                            aria-describedby={
                              mismatch ? "account-problem" : undefined
                            }
                          />
                        </label>
                      )}
                    </>
                  )}
                  {error && (
                    <p
                      id="account-problem"
                      role="alert"
                      className="account-error"
                    >
                      {error}
                    </p>
                  )}
                  <button className="account-submit" disabled={busy}>
                    {busy
                      ? t("正在提交…", "Submitting…")
                      : screen === "login"
                        ? t("登录", "Sign in")
                        : screen === "forgot"
                          ? t("申请重置链接", "Request reset link")
                          : screen === "reset"
                            ? t("保存新密码", "Save new password")
                            : needsMail || verifyWithoutToken
                              ? t("申请验证链接", "Request verification link")
                              : registerDetails
                                ? t(
                                    "验证并创建工作区",
                                    "Verify and create workspace",
                                  )
                                : t("确认绑定", "Confirm verification")}
                    <ArrowRight size={16} />
                  </button>
                </form>
              )}
              {screen === "login" && (
                <nav className="account-links">
                  <a href="#register">{t("创建账号", "Create an account")}</a>
                  <a href="#forgot">{titles.forgot}</a>
                </nav>
              )}
              {screen !== "login" && (
                <nav className="account-links">
                  <a href="#login">{t("返回登录", "Back to sign in")}</a>
                  {screen === "forgot" && (
                    <a href="#verify">
                      {t("绑定旧账号邮箱", "Verify a legacy email")}
                    </a>
                  )}
                  {token && !legacy && (
                    <a href={screen === "reset" ? "#forgot" : "#register"}>
                      {t("重新申请链接", "Request a new link")}
                    </a>
                  )}
                </nav>
              )}
            </>
          )}
          {(screen === "login" || screen === "register") && !done && (
            <div className="account-sample">
              <a className="account-demo" href="/app/?demo=1#/dashboard">
                {t("体验演示工作区", "Explore the demo workspace")}
                <ArrowRight size={15} />
              </a>
              <p>
                {t(
                  "免注册，可用样片或自己的文件开始。",
                  "No sign-up needed. Start with the sample or your own file.",
                )}
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function Accounts() {
  const [fragment, setFragment] = useState(location.hash);
  useEffect(() => {
    const update = () => setFragment(location.hash);
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return <AccountForm key={fragment} {...route()} />;
}
createRoot(document.getElementById("root")!).render(<Accounts />);
