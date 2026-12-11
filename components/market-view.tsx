"use client";

/**
 * components/market-view.tsx — 🛒 스트릭 마켓 `/market`(SPEC §28-3 · §28-11 9·10). 탭 둘:
 *
 * - **마켓** — 코스 카드(이름·한 줄 설명·하루 분량·대상). 사람마다 "구독하기" → 일정 칩(그 코스 일정만, 기본값 선택) → 확인.
 *   이어받을 기존 기록이 있으면 "기존 기록 이어받기" 칸(기본 켬 — §28-12).
 *   이미 진행 중이면 "구독 중 · n/N일"(누르면 코스 화면).
 * - **스트릭 목록** — 표(행 = 코스, 열 = 아빠·엄마·은우). 칸 = 대상 밖 "·" / 구독 안 함 "—" / 진행 중 "🔥 n/N일" + 막대 /
 *   "🏅 완강"(영어회화) · "🎯 목표 달성"(기존 영역) + 날짜 / "⏸ 중단 · n/N일" / 기록을 다 못 읽음(막대 없음). 지난 완강 수도 같이.
 *   칸을 누르면 그 사람·코스의 이력(진행 중이면 "중단" 버튼). 맨 아래 사람별 합계("🏅 완강 n · 🎯 달성 m", 모르면 "?").
 *
 * 진도·완강 판정은 서버(lib/market-server — 스트릭 조립의 판정)가 한다. 이 화면은 그리기만. AI 없음.
 */

import Link from "next/link";
import { useEffect, useState } from "react";
import { kstDateString } from "@/lib/kst";
import { PERSON_LABEL_KO, type Person } from "@/lib/person-area";
import {
  MARKET_PEOPLE,
  marketCourseHref,
  marketDayKo,
  marketDoneWord,
  completedCountOf,
  inProgressOf,
  subscriptionsOf,
  type MarketCourse,
  type MarketOk,
  subscriptionStatusKo,
  type MarketSubscriptionView,
} from "@/lib/streak-market";
import { stopMarketSubscription, subscribeMarket, useMarket } from "@/components/use-market";

const TAB_KEY = "market-tab";
type Tab = "market" | "list";

function personKo(p: Person): string {
  const l = PERSON_LABEL_KO[p];
  return `${l.emoji} ${l.name}`;
}

/** 진행 막대 */
function Bar({ done, plan }: { done: number; plan: number }) {
  const pct = plan > 0 ? Math.min(100, Math.round((done / plan) * 100)) : 0;
  return (
    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
      <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 마켓 탭
// ---------------------------------------------------------------------------

function SubscribeRow({ course, person, data }: { course: MarketCourse; person: Person; data: MarketOk }) {
  const live = inProgressOf(data.subscriptions, person, course.id);
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState(course.defaultPlan);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // 기존 기록 이어받기(§28-12) — 이어받을 날이 있을 때만 칸을 보이고, 기본은 켬(사용자 요청 "기존 내역을 승계")
  const inheritOpt = (data.inherit ?? []).find((o) => o.person === person && o.courseId === course.id) ?? null;
  const [inherit, setInherit] = useState(true);
  const useInherit = inheritOpt !== null && inherit;
  if (live) {
    return (
      <Link href={marketCourseHref(course.id, person)} className="flex items-center justify-between gap-2 rounded-[var(--radius-box)] border border-line px-3 py-2" data-testid={`market-live-${course.id}-${person}`}>
        <span className="t-body">{personKo(person)}</span>
        <span className="t-caption text-accent-ink">
          구독 중 · {live.progress.known ? `${live.progress.doneDays ?? 0}/${live.planDays}일` : `?/${live.planDays}일`} →
        </span>
      </Link>
    );
  }
  async function confirm() {
    setBusy(true);
    setMsg(null);
    const r = await subscribeMarket({ person, courseId: course.id, planDays: plan, ...(useInherit ? { inherit: true } : {}) });
    setBusy(false);
    if (r?.ok) setOpen(false);
    else if (r && !r.ok && r.error === "already_active") setMsg("이미 진행 중인 구독이 있어요 — 화면을 새로 읽었어요.");
    else setMsg(r && !r.ok ? r.messageKo : "구독하지 못했어요. 잠시 뒤 다시 해 주세요.");
  }
  return (
    <div className="rounded-[var(--radius-box)] border border-line px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="t-body">{personKo(person)}</span>
        {!open ? (
          <button type="button" className="u-btn u-btn-secondary !py-1" onClick={() => setOpen(true)} data-testid={`market-sub-${course.id}-${person}`}>
            구독하기
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="mt-2">
          <p className="t-caption text-ink-3">일정을 골라 주세요 — 한 날 수로 세요(쉬어도 끊기지 않고 늦어질 뿐이에요).</p>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="일정">
            {course.plans.map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={plan === d}
                className={`u-chip ${plan === d ? "u-chip-accent" : ""}`}
                onClick={() => setPlan(d)}
              >
                {d}일
              </button>
            ))}
          </div>
          {inheritOpt ? (
            <label className="t-caption mt-3 flex items-start gap-2" data-testid={`market-inherit-${course.id}-${person}`}>
              <input type="checkbox" className="mt-0.5" checked={inherit} onChange={(e) => setInherit(e.target.checked)} />
              <span>
                기존 기록 이어받기 — {marketDayKo(inheritOpt.startDay)}부터 한 날 <b>{inheritOpt.days}일</b>을 진도에 넣어요
                {inherit && inheritOpt.days >= plan ? <span className="block text-accent-ink">고른 일정({plan}일)을 이미 채워서 바로 목표 달성으로 기록돼요.</span> : null}
              </span>
            </label>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="u-btn u-btn-primary !py-1" disabled={busy} onClick={() => void confirm()} data-testid={`market-confirm-${course.id}-${person}`}>
              {busy ? "구독하는 중…" : `${plan}일 구독`}
            </button>
            <button type="button" className="u-btn u-btn-secondary !py-1" disabled={busy} onClick={() => setOpen(false)}>
              취소
            </button>
          </div>
        </div>
      ) : null}
      {msg ? (
        <p role="alert" className="t-caption mt-2 text-danger">
          {msg}
        </p>
      ) : null}
    </div>
  );
}

function MarketTab({ data }: { data: MarketOk }) {
  return (
    <div className="flex flex-col gap-4">
      {data.catalog.map((c) => (
        <section key={c.id} className="u-card p-4" data-testid={`market-course-${c.id}`}>
          <p className="t-list-title">
            {c.emoji} {c.nameKo}
          </p>
          <p className="t-body mt-1">{c.descKo}</p>
          <p className="t-caption mt-1 text-ink-3">
            하루 = {c.dailyKo} · 일정 {c.plans.join("·")}일
          </p>
          {c.id !== "en-talk" ? <p className="t-caption mt-1 text-ink-3">기존 영역의 기록을 읽어 세는 목표예요 — 다 채우면 🎯 목표 달성. 그 영역의 과정 완료와 다를 수 있어요.</p> : <p className="t-caption mt-1 text-ink-3">회차를 다 끝내면 🏅 완강.</p>}
          <div className="mt-3 flex flex-col gap-2">
            {c.persons.map((p) => (
              <SubscribeRow key={p} course={c} person={p} data={data} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 스트릭 목록 탭
// ---------------------------------------------------------------------------

function Cell({ course, person, data, selected, onSelect }: { course: MarketCourse; person: Person; data: MarketOk; selected: boolean; onSelect: () => void }) {
  if (!course.persons.includes(person)) {
    return (
      <td className="text-center text-ink-3" aria-label="대상 아님">
        ·
      </td>
    );
  }
  const subs = subscriptionsOf(data.subscriptions, person, course.id);
  const latest = subs[0];
  const past = subs.slice(1).filter((s) => s.progress.status === "completed").length;
  const w = marketDoneWord(course.id);
  return (
    <td className="align-top">
      <button
        type="button"
        className={`w-full rounded-[var(--radius-box)] px-1 py-1 text-left ${selected ? "bg-accent-soft" : ""}`}
        onClick={onSelect}
        aria-expanded={selected}
        data-testid={`market-cell-${course.id}-${person}`}
      >
        {!latest ? (
          <span className="t-body text-ink-3">—</span>
        ) : (
          <>
            <span className="t-caption block">{subscriptionStatusKo(latest)}</span>
            {latest.progress.status === "active" && latest.progress.known ? <Bar done={latest.progress.doneDays ?? 0} plan={latest.planDays} /> : null}
          </>
        )}
        {past > 0 ? (
          <span className="t-caption mt-1 block text-ink-3">
            지난 {w.emoji} {past}
          </span>
        ) : null}
      </button>
    </td>
  );
}

function History({ course, person, data }: { course: MarketCourse; person: Person; data: MarketOk }) {
  const subs = subscriptionsOf(data.subscriptions, person, course.id);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  async function stop(s: MarketSubscriptionView) {
    if (!window.confirm(`${course.nameKo} ${s.planDays}일 구독을 중단할까요? 지금까지 기록은 남아요.`)) return;
    setBusy(s.id);
    setMsg(null);
    const r = await stopMarketSubscription(s.id);
    setBusy(null);
    if (!r?.ok) setMsg(r && !r.ok ? r.messageKo : "중단하지 못했어요.");
  }
  return (
    <section className="u-card p-4" data-testid="market-history">
      <div className="flex items-center justify-between gap-2">
        <p className="t-section-title">
          {personKo(person)} · {course.emoji} {course.nameKo}
        </p>
        <Link href={marketCourseHref(course.id, person)} className="t-caption text-accent-ink underline">
          코스 화면 →
        </Link>
      </div>
      {subs.length === 0 ? (
        <p className="t-body mt-2 text-ink-3">아직 구독한 적이 없어요 — 마켓 탭에서 고를 수 있어요.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {subs.map((s) => (
            <li key={s.id} className="rounded-[var(--radius-box)] border border-line px-3 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="t-body">
                  {s.planDays}일 · {marketDayKo(s.startDay)} 시작
                </span>
                <span className="t-caption">{subscriptionStatusKo(s)}</span>
              </div>
              <p className="t-caption mt-1 text-ink-3">
                한 날 {s.progress.doneDays ?? "?"}일
                {s.progress.status === "active" && s.progress.currentRun ? ` · 🔥 연속 ${s.progress.currentRun}일` : ""}
                {s.progress.status === "stopped" && s.stoppedAt ? ` · 중단 ${marketDayKo(kstDateString(s.stoppedAt))}` : ""}
              </p>
              {s.status === "active" && s.progress.status !== "completed" ? (
                <button type="button" className="u-btn u-btn-secondary mt-2 !py-1" disabled={busy === s.id} onClick={() => void stop(s)} data-testid="market-stop">
                  {busy === s.id ? "중단하는 중…" : "⏸ 중단"}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {msg ? (
        <p role="alert" className="t-caption mt-2 text-danger">
          {msg}
        </p>
      ) : null}
    </section>
  );
}

function ListTab({ data }: { data: MarketOk }) {
  const [sel, setSel] = useState<{ course: string; person: Person } | null>(null);
  const selCourse = sel ? data.catalog.find((c) => c.id === sel.course) : undefined;
  return (
    <div className="flex flex-col gap-4">
      <div className="u-card overflow-x-auto p-2">
        <table className="u-table w-full table-fixed" data-testid="market-table">
          <thead>
            <tr>
              <th className="w-[34%] text-left">코스</th>
              {MARKET_PEOPLE.map((p) => (
                <th key={p} className="text-left">
                  {personKo(p)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.catalog.map((c) => (
              <tr key={c.id}>
                <td className="align-top">
                  <span className="t-caption block">
                    {c.emoji} {c.nameKo}
                  </span>
                </td>
                {MARKET_PEOPLE.map((p) => (
                  <Cell
                    key={p}
                    course={c}
                    person={p}
                    data={data}
                    selected={sel?.course === c.id && sel.person === p}
                    onSelect={() => setSel((s) => (s && s.course === c.id && s.person === p ? null : { course: c.id, person: p }))}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sel && selCourse ? <History course={selCourse} person={sel.person} data={data} /> : null}
      <section className="u-box" data-testid="market-totals">
        {MARKET_PEOPLE.map((p) => {
          const t = completedCountOf(data.subscriptions, p);
          return (
            <p key={p} className="t-body">
              {personKo(p)} — {t.unknown ? "?" : `🏅 완강 ${t.done} · 🎯 달성 ${t.goal}`}
            </p>
          );
        })}
        <p className="t-caption mt-1 text-ink-3">🏅 = 영어회화 회차를 다 끝냄 · 🎯 = 기존 영역 목표 일수를 다 채움 · ? = 기록을 다 읽지 못한 진행 중 구독이 있어 합계를 확정하지 못했어요.</p>
      </section>
    </div>
  );
}

export default function MarketView() {
  const data = useMarket();
  const [tab, setTab] = useState<Tab>("market");
  useEffect(() => {
    try {
      if (window.localStorage.getItem(TAB_KEY) === "list") setTab("list");
    } catch {
      /* 무시 */
    }
  }, []);
  function choose(t: Tab) {
    setTab(t);
    try {
      window.localStorage.setItem(TAB_KEY, t);
    } catch {
      /* 무시 */
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2" role="tablist">
        {(
          [
            ["market", "🛒 마켓"],
            ["list", "📋 스트릭 목록"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={`u-btn ${tab === k ? "u-btn-primary" : "u-btn-secondary"} flex-1`} onClick={() => choose(k)} data-testid={`market-tab-${k}`}>
            {label}
          </button>
        ))}
      </div>
      {data === undefined ? (
        <p className="t-body text-ink-3">불러오는 중…</p>
      ) : data === null ? (
        <p className="t-body text-danger">마켓을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>
      ) : tab === "market" ? (
        <MarketTab data={data} />
      ) : (
        <ListTab data={data} />
      )}
    </div>
  );
}
