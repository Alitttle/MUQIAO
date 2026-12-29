import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import {
  localDay,
  scheduledDate,
  type PublishingRow,
} from "./DistributionData";

type Span = "day" | "week" | "month";
const dayNames = ["一", "二", "三", "四", "五", "六", "日"];
function addDays(d: Date, days: number) {
  const n = new Date(d);
  n.setDate(n.getDate() + days);
  return n;
}
function weekStart(d: Date) {
  return addDays(d, -((d.getDay() + 6) % 7));
}
function offsetMonth(d: Date, diff: number) {
  const result = new Date(d.getFullYear(), d.getMonth() + diff, 1);
  const last = new Date(
    result.getFullYear(),
    result.getMonth() + 1,
    0,
  ).getDate();
  result.setDate(Math.min(d.getDate(), last));
  return result;
}
function clock(s: number) {
  return new Date(s * 1000).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
export function DistributionCalendar({
  rows,
  add,
  open,
  can,
}: {
  rows: PublishingRow[];
  can: boolean;
  add: (day: string) => void;
  open: (id: string) => void;
}) {
  const [span, setSpan] = useState<Span>("month"),
    [date, setDate] = useState(() => new Date());
  const key = localDay(date),
    today = localDay(new Date());
  const scheduled = rows
    .filter((r) => r.post.scheduled_at !== null)
    .sort((a, b) => a.post.scheduled_at! - b.post.scheduled_at!);
  const groups = new Map<string, PublishingRow[]>();
  for (const row of scheduled) {
    const day = localDay(scheduledDate(row.post)!);
    groups.set(day, [...(groups.get(day) || []), row]);
  }
  const start =
    span === "month"
      ? weekStart(new Date(date.getFullYear(), date.getMonth(), 1))
      : span === "week"
        ? weekStart(date)
        : date;
  const nextMonth = new Date(date.getFullYear(), date.getMonth() + 1, 1);
  // Local civil days may span 23 or 25 hours at daylight-saving boundaries.
  const days: Date[] = [];
  for (
    let d = start;
    span === "month"
      ? d < nextMonth || days.length % 7 !== 0
      : days.length < (span === "week" ? 7 : 1);
    d = addDays(d, 1)
  )
    days.push(d);
  const selected = groups.get(key) || [];
  function step(n: number) {
    setDate(
      span === "month"
        ? offsetMonth(date, n)
        : addDays(date, n * (span === "week" ? 7 : 1)),
    );
  }
  return (
    <section className="dp-calendar">
      <header className="dp-cal-head">
        <div className="dp-month-name">
          <CalendarDays size={20} />
          <h2>
            {date.toLocaleDateString("zh-CN", {
              year: "numeric",
              month: "long",
              ...(span === "day" ? { day: "numeric" } : {}),
            })}
          </h2>
        </div>
        <div className="dp-cal-tools">
          <button aria-label="上一时段" onClick={() => step(-1)}>
            <ChevronLeft size={16} />
          </button>
          <button onClick={() => setDate(new Date())}>今天</button>
          <button aria-label="下一时段" onClick={() => step(1)}>
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="dp-segments">
          {(["day", "week", "month"] as const).map((p, i) => (
            <button
              key={p}
              aria-pressed={p === span}
              onClick={() => setSpan(p)}
            >
              {["日", "周", "月"][i]}
            </button>
          ))}
        </div>
      </header>
      {span !== "day" && (
        <>
          <div className="dp-weekdays">
            {dayNames.map((d) => (
              <span key={d}>周{d}</span>
            ))}
          </div>
          <div className={"dp-grid dp-grid-" + span}>
            {days.map((d) => {
              const stamp = localDay(d),
                posts = groups.get(stamp) || [];
              return (
                <button
                  key={stamp}
                  aria-label={stamp + "，" + posts.length + " 项排期"}
                  aria-pressed={key === stamp}
                  className={
                    "dp-day " +
                    (d.getMonth() !== date.getMonth() ? "dp-adjacent " : "") +
                    (stamp === today ? "dp-today" : "")
                  }
                  onClick={() => setDate(d)}
                >
                  <b>{d.getDate()}</b>
                  {posts.length > 0 && (
                    <span className="dp-mobile-count">{posts.length} 项</span>
                  )}
                  {posts.slice(0, 2).map(({ post }) => (
                    <span key={post.id} className="dp-day-post">
                      {clock(post.scheduled_at!)} {post.title}
                    </span>
                  ))}
                  {posts.length > 2 && <small>另 {posts.length - 2} 项</small>}
                </button>
              );
            })}
          </div>
        </>
      )}
      <div className="dp-agenda">
        <div className="section-head">
          <h3>
            {date.toLocaleDateString("zh-CN", {
              month: "long",
              day: "numeric",
            })}{" "}
            · 当日排期
          </h3>
          {can && <button onClick={() => add(key)}>安排发布</button>}
        </div>
        {selected.length ? (
          selected.map(({ post, loc, market }) => (
            <button
              key={post.id}
              className="dp-agenda-row"
              onClick={() => open(post.id)}
            >
              <time>{clock(post.scheduled_at!)}</time>
              <span>
                <strong>{post.title}</strong>
                <small>
                  {post.platform} · {post.account} · {market} / {loc.locale}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))
        ) : (
          <p className="dp-muted">当天没有符合筛选条件的发布排期。</p>
        )}
      </div>
    </section>
  );
}
