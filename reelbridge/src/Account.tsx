import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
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
const lang = preferredLanguage();
const t = localized(lang);
const titles = {
  login: t("登录幕桥", "Sign in to MUQIAO"),
  register: t("创建工作区", "Create a workspace"),
  forgot: t("找回密码", "Forgot your password?"),
  verify: t("验证邮箱", "Verify your email"),
  reset: t("设置新密码", "Reset your password"),
};
type Screen = keyof typeof titles;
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
    screen: (Object.hasOwn(titles, screen) ? screen : "login") as Screen,
    query: new URLSearchParams(query),
  };
}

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
  429: t("请求过于频繁，请稍后再试。", "Too many requests. Try again shortly."),
};

async function post(path: string, data: Record<string, string>) {
  const response = await fetch("/api/v1/" + path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Reel-Request": "studio" },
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
}

function AccountForm({ screen, query }: ReturnType<typeof route>) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false);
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
    const values = Object.fromEntries(
      new FormData(event.currentTarget),
    ) as Record<string, string>;
    setBusy(true);
    setError("");
    try {
      if (screen === "login") {
        await post("session/login", values);
        location.assign(nextWorkspace());
        return;
      }
      if (needsMail)
        await post("accounts/" + screen, { email: values.email, lang });
      else if (screen === "verify" && !token)
        await post("accounts/link", { lang });
      else if (screen === "verify" && legacy)
        await post("accounts/link/confirm", { token });
      else {
        if (values.password !== values.confirm)
          throw new Error(
            t("两次密码输入不一致。", "The passwords do not match."),
          );
        delete values.confirm;
        await post("accounts/" + screen, { ...values, token });
      }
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
    location.assign(url.href);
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
          <img src="/station.jpg" alt="" />
          <div>
            <span>{landingCopy[lang].sample}　 /　01:30</span>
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
          <h1 id="account-heading">{title}</h1>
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
                <div className="account-mail-help">
                  <strong>
                    {t(
                      "在哪里查看验证邮件？",
                      "Where can I find the verification email?",
                    )}
                  </strong>
                  <p>
                    {t(
                      "本机版不会向外发信。在项目文件夹中打开以下目录，找到收件人匹配的最新文本文件，将其中的完整链接复制到浏览器。",
                      "Local mode does not send external mail. In the project folder, open the directory below. Copy the full link from the latest text file addressed to you into your browser.",
                    )}
                  </p>
                  <code>.local-data/private-mail/</code>
                </div>
              )}
              <a
                className="account-submit"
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
                        "验证邮箱后，为团队建立独立的制作工作区。",
                        "Verify your email to set up a production workspace for your team.",
                      )
                    : screen === "forgot"
                      ? t(
                          "输入已验证的邮箱，申请一个有效期为 30 分钟的重置链接。",
                          "Enter your verified email to request a reset link valid for 30 minutes.",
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
                <form onSubmit={submit} aria-busy={busy}>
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
                    <label>
                      {screen === "login"
                        ? t("密码", "Password")
                        : t(
                            "新密码（8–128 个字符）",
                            "New password (8–128 characters)",
                          )}
                      <input
                        name="password"
                        type="password"
                        minLength={8}
                        maxLength={128}
                        required
                        autoComplete={
                          screen === "login"
                            ? "current-password"
                            : "new-password"
                        }
                      />
                    </label>
                  )}
                  {needsPassword && screen !== "login" && (
                    <label>
                      {t("确认新密码", "Confirm new password")}
                      <input
                        type="password"
                        name="confirm"
                        minLength={8}
                        maxLength={128}
                        required
                        autoComplete="new-password"
                      />
                    </label>
                  )}
                  {error && (
                    <p role="alert" className="account-error">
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
            <a className="account-demo" href="/app/?demo=1#/dashboard">
              {t("体验演示工作区", "Explore the demo workspace")}
              <ArrowRight size={15} />
            </a>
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
document.documentElement.lang = siteLanguages[lang].tag;
rememberLanguage(lang);
createRoot(document.getElementById("root")!).render(<Accounts />);
