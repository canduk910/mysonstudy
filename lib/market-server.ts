/**
 * lib/market-server.ts — 🛒 스트릭 마켓 서버 조립(SPEC §28-2 · §28-11). GET /api/market · 구독·중단 라우트 · 영어회화 홈이 같이 쓴다.
 *
 * 진도 입력은 **스트릭 조립(lib/streak-server `computeStreakAssembly`)이 이미 만든 판정**에서만 읽는다(둘째 판정 금지 — §28-1).
 * 조립이 던지면 모든 진행 중 구독은 known:false(0으로 단정하지 않는다). 완강·중단 확정 문서는 확정값 그대로.
 * 진행 중 래퍼가 파생으로 완강에 닿으면 처음 본 이때 조건부로 확정한다(§28-11 1 — finalizeStreakSubscription, 이미 확정이면 쓰지 않음).
 */
import "server-only";
import { computeStreakAssembly, type MarketDaySource } from "@/lib/streak-server";
import type { StudyStore } from "@/lib/store";
import type { Person } from "@/lib/person-area";
import {
  STREAK_MARKET_CATALOG,
  marketCanInherit,
  marketInheritStart,
  marketProgress,
  type MarketCourseId,
  type MarketInheritOption,
  sortSubscriptions,
  type MarketOk,
  type MarketSubscriptionView,
  type StreakSubscriptionRecord,
} from "@/lib/streak-market";

/** 그 구독의 한 판 날짜 — 모르면 null */
export function marketDaysFor(sub: StreakSubscriptionRecord, src: MarketDaySource | null): Set<string> | null {
  if (!src) return null;
  if (sub.courseId === "en-talk") return src.enTalkBySubscription ? (src.enTalkBySubscription.get(sub.id) ?? new Set()) : null;
  return marketWrapperDays(sub.person, sub.courseId, src);
}

/** 래퍼 코스의 그 사람 한 판 날짜(구독과 무관 — 이어받기 §28-12도 읽는다). 영어회화·모름은 null */
export function marketWrapperDays(person: Person, courseId: MarketCourseId, src: MarketDaySource | null): Set<string> | null {
  if (!src || courseId === "en-talk") return null;
  const w = src.days[courseId];
  if (w.person === person) return w.days;
  // 주인 아닌 사람(§29-4) — 그 사람 원천. 없으면 카탈로그 대상 밖(정상 데이터엔 없다)
  const mine = w.byPerson?.[person];
  return mine === undefined ? new Set() : mine;
}

/** 이어받기 미리보기 — 진행 중 구독이 없는 사람·래퍼 코스마다(구독 POST가 같은 marketInheritStart로 시작일을 정한다) */
export function marketInheritOptions(subs: readonly StreakSubscriptionRecord[], src: MarketDaySource | null, today: string): MarketInheritOption[] {
  if (!src) return [];
  const out: MarketInheritOption[] = [];
  for (const c of STREAK_MARKET_CATALOG) {
    if (!marketCanInherit(c.id)) continue;
    for (const person of c.persons) {
      if (subs.some((s) => s.person === person && s.courseId === c.id && s.status === "active")) continue;
      const r = marketInheritStart(person, c.id, subs, marketWrapperDays(person, c.id, src), today);
      if (r) out.push({ person, courseId: c.id, ...r });
    }
  }
  return out;
}

/** 스트릭 조립 → 마켓 입력(던지면 null — 진행 중 구독은 모름) */
export async function loadMarketDays(store: StudyStore, today: string): Promise<MarketDaySource | null> {
  try {
    return (await computeStreakAssembly(store, today)).market;
  } catch (err) {
    console.error("[market] 스트릭 조립 실패 — 진행 중 구독은 모름으로 보낸다", err);
    return null;
  }
}

/** 연속에서 건너뛸 날(운동 부상 휴식) */
export function marketSkipFor(sub: StreakSubscriptionRecord, src: MarketDaySource | null): Set<string> | null {
  if (sub.courseId !== "workout" || !src) return null;
  if (sub.person === src.days.workout.person) return src.workoutSkipDays;
  return src.workoutSkipByPerson?.[sub.person] ?? null;
}

export function viewOf(sub: StreakSubscriptionRecord, src: MarketDaySource | null, today: string): MarketSubscriptionView {
  return { ...sub, progress: marketProgress(sub, marketDaysFor(sub, src), today, marketSkipFor(sub, src)) };
}

/** GET /api/market 본문 — 진행 중인데 파생으로 완강에 닿은 구독은 이때 확정한다(실패해도 화면은 파생값으로 그린다) */
export async function computeMarketResponse(store: StudyStore, today: string): Promise<MarketOk> {
  const [subs, src] = await Promise.all([store.listStreakSubscriptions(), loadMarketDays(store, today)]);
  const out: MarketSubscriptionView[] = [];
  for (const sub of subs) {
    const v = viewOf(sub, src, today);
    if (sub.status === "active" && v.progress.known && v.progress.completedOn) {
      try {
        const d = await store.finalizeStreakSubscription(sub.id, v.progress.completedOn);
        out.push(d.record ? viewOf(d.record, src, today) : v);
      } catch (err) {
        // 확정 쓰기 실패 — 문서는 아직 active라 POST가 409를 낸다. 화면이 "구독하기"를 띄우지 않게 보수적으로 진행 중·확인 중으로 보낸다
        // (다음 GET이 다시 확정한다 — Codex 리뷰 P3)
        console.error("[market] 완강 확정 실패 — 이번엔 진행 중(확인 중)으로 보낸다", err);
        out.push({ ...v, progress: { ...v.progress, status: "active", known: false, completedOn: null } });
      }
      continue;
    }
    out.push(v);
  }
  return { ok: true, today, catalog: STREAK_MARKET_CATALOG, subscriptions: sortSubscriptions(out), inherit: marketInheritOptions(out, src, today) };
}
