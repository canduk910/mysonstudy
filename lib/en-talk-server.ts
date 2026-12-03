/**
 * lib/en-talk-server.ts — 🗽 매일 영어회화 서버 조립(SPEC §28-6·§28-7). 홈(GET /api/en-talk)·회차 내용(GET /api/en-talk/session/[n]).
 *
 * 구독 = 그 사람의 최신 영어회화 구독(진행 중이 있으면 그것). 진도는 그 구독의 replay 아닌 끝낸 회차(lib/en-talk-streak — 🔥와 같은 판정 함수),
 * 진행률 표시(n/N · 🔥 연속 · 완강)는 마켓과 같은 파생(lib/market-server viewOf — 스트릭 조립의 판정 입력).
 */
import "server-only";
import { enTalkPlan, nextEnTalkSession } from "@/lib/en-talk-plan";
import { compareEnTalkTimeAsc, enTalkOfPerson, enTalkProgressSessions, type EnTalkPerson } from "@/lib/en-talk-streak";
import { summarizeEnTalkRecord, type EnTalkHomeOk, type EnTalkSessionResponse } from "@/lib/en-talk-contract";
import { loadMarketDays, viewOf } from "@/lib/market-server";
import type { StudyStore } from "@/lib/store";
import { subscriptionsOf, type StreakSubscriptionRecord } from "@/lib/streak-market";

/** 그 사람의 영어회화 구독 — 진행 중(active) 우선, 없으면 최신 */
export function currentEnTalkSubscription(subs: readonly StreakSubscriptionRecord[], person: EnTalkPerson): StreakSubscriptionRecord | null {
  const mine = subscriptionsOf(subs, person, "en-talk");
  return mine.find((s) => s.status === "active") ?? mine[0] ?? null;
}

export async function buildEnTalkHome(store: StudyStore, person: EnTalkPerson, today: string): Promise<EnTalkHomeOk> {
  const [contentDays, subs, sessions] = await Promise.all([store.listEnTalkContentDays(), store.listStreakSubscriptions(), store.listEnTalkSessions()]);
  const sub = currentEnTalkSubscription(subs, person);
  if (!sub) return { ok: true, today, person, contentDays, subscription: null, plan: null, doneNs: [], next: null, records: [] };
  const src = await loadMarketDays(store, today);
  const progress = enTalkProgressSessions(sessions, sub.id);
  const mine = enTalkOfPerson(sessions, person).filter((r) => r.subscriptionId === sub.id);
  return {
    ok: true,
    today,
    person,
    contentDays,
    subscription: viewOf(sub, src, today),
    plan: enTalkPlan(sub.planDays),
    doneNs: [...new Set(progress.map((p) => p.n))].sort((a, b) => a - b),
    next: nextEnTalkSession({ planDays: sub.planDays, progress, today }),
    records: mine
      .slice()
      .sort((a, b) => compareEnTalkTimeAsc(b.startedAt, a.startedAt))
      .slice(0, 30)
      .map(summarizeEnTalkRecord),
  };
}

/** 회차 n 열기 — 끝낸 회차는 다시 하기, 다음 회차는 오늘 열렸을 때만, 완강 뒤엔 어느 회차든 다시 하기 */
export async function resolveEnTalkSession(store: StudyStore, person: EnTalkPerson, n: number, today: string): Promise<{ status: number; body: EnTalkSessionResponse }> {
  const [subs, sessions] = await Promise.all([store.listStreakSubscriptions(), store.listEnTalkSessions()]);
  const sub = currentEnTalkSubscription(subs, person);
  if (!sub) return { status: 404, body: { ok: false, error: "no_subscription", messageKo: "먼저 일정을 골라 구독해 주세요." } };
  const plan = enTalkPlan(sub.planDays);
  const session = plan[n - 1];
  if (!session) return { status: 400, body: { ok: false, error: "invalid_input", messageKo: "그런 회차는 없어요." } };
  const progress = enTalkProgressSessions(sessions, sub.id);
  const next = nextEnTalkSession({ planDays: sub.planDays, progress, today });
  const done = new Set(progress.map((p) => p.n));
  let replay: boolean;
  if (done.has(n) || sub.status === "completed") replay = true;
  else if (sub.status === "active" && n === next.nextN) {
    if (!next.openToday) return { status: 409, body: { ok: false, error: "tomorrow", messageKo: `오늘 회차는 끝났어요 — Day ${n} 회차는 내일 열려요.`, nextN: n } };
    replay = false;
  } else {
    return { status: 409, body: { ok: false, error: "ahead", messageKo: next.nextN ? `아직 그 회차 차례가 아니에요 — 지금은 Day ${next.nextN} 차례예요.` : "그 회차는 열 수 없어요.", nextN: next.nextN ?? undefined } };
  }
  const content = await store.getEnTalkContent(session.days);
  if (content.length !== session.days.length) {
    const have = new Set(content.map((c) => c.day));
    const missing = session.days.filter((d) => !have.has(d));
    return { status: 404, body: { ok: false, error: "no_content", messageKo: `일차 ${missing.join("·")} 내용이 아직 없어요 — 영어회화 홈에서 내용 파일을 가져와 주세요.` } };
  }
  return { status: 200, body: { ok: true, person, subscriptionId: sub.id, n, total: plan.length, replay, session, days: content.map((c) => c.data) } };
}
