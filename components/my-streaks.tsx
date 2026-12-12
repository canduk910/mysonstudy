"use client";

/**
 * components/my-streaks.tsx — 사람 허브(`/eunwoo`·`/mama`·`/appa`) 맨 위 **내 스트릭** 줄과 영어회화 과목 카드(SPEC §28-3).
 *
 * - `MyStreaks` — 그 사람의 진행 중·완강 구독(코스 이름 · n/N일 · 🏅/🎯)을 카드로, 누르면 그 코스 화면. 끝에 "🛒 마켓에서 고르기".
 *   구독이 처음 완강으로 보이면 한 번 축하 배너(기기 localStorage — 구독 id 기준 한 번).
 * - `EnTalkHubCard` — 과목 목록의 🗽 매일 영어회화 카드(구독 중·완강일 때만 — 구독은 🛒 마켓에서).
 * - `SubscribedOnly` — 다른 가족 코스 카드를 구독 중·완강일 때만 보이게 감싼다(2026-12-12).
 * 둘 다 `useMarket`(한 요청 공유). 못 읽으면 문구 없이 링크만(조용한 폴백). AI 없음.
 */

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { Person } from "@/lib/person-area";
import { inProgressOf, marketCourseHref, marketCourseOf, marketDoneWord, marketHubCardShown, subscriptionStatusKo, subscriptionsOf, type MarketCourseId, type MarketSubscriptionView } from "@/lib/streak-market";
import { useMarket } from "@/components/use-market";

const CELEBRATED_KEY = "market-celebrated";

function readCelebrated(): Set<string> {
  try {
    const raw = window.localStorage.getItem(CELEBRATED_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

function markCelebrated(ids: readonly string[]): void {
  try {
    const s = readCelebrated();
    for (const id of ids) s.add(id);
    window.localStorage.setItem(CELEBRATED_KEY, JSON.stringify([...s].slice(-200)));
  } catch {
    /* 무시 — 다음에 한 번 더 보일 뿐 */
  }
}

export function MyStreaks({ person }: { person: Person }) {
  const data = useMarket();
  const [banner, setBanner] = useState<MarketSubscriptionView[]>([]);

  const mine = data ? data.subscriptions.filter((s) => s.person === person) : [];
  // 코스마다 최신 하나 — 진행 중 또는 완강만(중단은 목록 탭에서)
  const shown = data
    ? data.catalog
        .map((c) => subscriptionsOf(mine, person, c.id)[0])
        .filter((s): s is MarketSubscriptionView => !!s && (s.progress.status === "active" || s.progress.status === "completed"))
    : [];
  const doneIds = mine.filter((s) => s.progress.status === "completed").map((s) => s.id).join(",");

  useEffect(() => {
    if (!data || !doneIds) return;
    const seen = readCelebrated();
    const fresh = mine.filter((s) => s.progress.status === "completed" && !seen.has(s.id));
    if (fresh.length === 0) return;
    setBanner(fresh);
    markCelebrated(fresh.map((s) => s.id));
    // doneIds가 바뀔 때만(같은 완강을 두 번 축하하지 않는다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneIds]);

  return (
    <section className="mb-6" data-testid="my-streaks">
      <p className="t-section-title mb-2">내 스트릭</p>
      {banner.length > 0 ? (
        <div className="u-box mb-3 flex items-start justify-between gap-2" role="status" data-testid="my-streaks-banner">
          <p className="t-body">
            🎉 축하해요!{" "}
            {banner
              .map((s) => {
                const c = marketCourseOf(s.courseId);
                const w = marketDoneWord(s.courseId);
                return `${c?.emoji ?? ""} ${c?.nameKo ?? s.courseId} ${s.planDays}일 ${w.word}`;
              })
              .join(" · ")}
          </p>
          <button type="button" className="t-caption text-ink-3 underline" onClick={() => setBanner([])}>
            닫기
          </button>
        </div>
      ) : null}
      <div className="flex flex-col gap-2">
        {shown.map((s) => {
          const c = marketCourseOf(s.courseId);
          const pct = s.progress.known && s.progress.doneDays !== null ? Math.min(100, Math.round((s.progress.doneDays / s.planDays) * 100)) : null;
          return (
            <Link key={s.id} href={marketCourseHref(s.courseId, person)} className="u-card block px-4 py-3" data-testid={`my-streak-${s.courseId}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="t-body">
                  {c?.emoji} {c?.nameKo}
                </span>
                <span className="t-caption tabular-nums">{subscriptionStatusKo(s)}</span>
              </div>
              {s.progress.status === "active" && pct !== null ? (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                </div>
              ) : null}
            </Link>
          );
        })}
        <Link href="/market" className="u-btn u-btn-secondary" data-testid="my-streaks-market">
          🛒 마켓에서 고르기
        </Link>
      </div>
    </section>
  );
}

/**
 * 사람 허브 과목 목록의 **다른 가족 코스 카드**(SPEC §28-3·§29-2) — 그 사람이 그 코스를 구독 중이거나 완강했을 때만 보인다.
 * 기준은 "내 스트릭"과 같다(코스별 최신 구독이 진행 중·완강). 읽는 중에는 숨기고(전부 떴다 사라지지 않게),
 * 마켓을 못 읽으면 보인다(조용한 폴백 — 길을 막지 않는다). 주인 영역 카드는 이 문을 거치지 않는다.
 */
/** 다른 가족 코스 카드 문 — `marketHubCardShown`(lib/streak-market.ts)이 참일 때만 children을 보인다 */
export function SubscribedOnly({ person, courseId, children }: { person: Person; courseId: MarketCourseId; children: ReactNode }) {
  const data = useMarket();
  return marketHubCardShown(data, person, courseId) ? <>{children}</> : null;
}

export function EnTalkHubCard({ person }: { person: Person }) {
  const data = useMarket();
  if (!marketHubCardShown(data, person, "en-talk")) return null;
  const live = data ? inProgressOf(data.subscriptions, person, "en-talk") : null;
  const latest = data ? subscriptionsOf(data.subscriptions, person, "en-talk")[0] : undefined;
  let desc = "하루 한 회차 — 오늘의 표현 · 듣기 · 따라 말하기 · 🎤 말하기 체크. 100일치를 일정(30~200일)에 맞춰요.";
  if (data) {
    if (live) desc = live.progress.known ? `구독 중 · ${live.progress.doneDays ?? 0}/${live.planDays}일${live.progress.doneToday ? " · 오늘 완료 ✓" : ""}` : `구독 중 · ${live.planDays}일 과정`;
    else if (latest?.progress.status === "completed") desc = `🏅 ${latest.planDays}일 완강! 자유 복습하거나 새로 구독할 수 있어요.`;
    else desc = "구독하고 시작하기 — 일정을 고르면 Day 1이 열려요.";
  }
  return (
    <Link href={marketCourseHref("en-talk", person)} className="u-entry u-entry-secondary" data-testid="hub-en-talk">
      <span className="u-entry-icon" aria-hidden>
        🗽
      </span>
      <span className="u-entry-title">매일 영어회화</span>
      <span className="u-entry-desc">{desc}</span>
    </Link>
  );
}
