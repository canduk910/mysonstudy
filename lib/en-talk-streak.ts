/**
 * lib/en-talk-streak.ts — 🗽 매일 영어회화 회차 → 그 사람 트랙 한 판 · 마켓 진도(SPEC §28-4 · §28-11 4).
 *
 * **판정 함수는 하나다** — `isFullEnTalkSession`(끝냈고 done 칸 ≥ 1). 🔥(lib/streak-server — replay 포함 한 판, 종류 이름 `영어회화`)와
 * 마켓 진도(`enTalkProgressDays` — 그 구독의 replay 아닌 한 판)와 저장 결정(lib/en-talk-contract `decideEnTalkSave` — 끝낸 새 회차 수)이
 * 모두 이 함수를 부른다(둘째 판정 금지). 날짜 = 회차의 startedAt KST(스트릭과 같은 기준).
 *
 * 순수(store 의존 없음 — 최소 모양만). ⚠️ 런타임 import는 ./kst뿐.
 */
import { kstDateString } from "./kst";
import type { StreakSession } from "./streak";

export type EnTalkPerson = "eunwoo" | "mama" | "appa";

export interface EnTalkStreakRecord {
  person: EnTalkPerson;
  subscriptionId: string;
  n: number;
  replay: boolean;
  startedAt: string;
  finishedAt: string | null;
  steps: readonly { key: string; done: boolean }[];
}

/** 시각 비교는 문자열이 아니라 시각 값으로(스키마가 오프셋을 허용한다 — "+09:00"과 "Z"가 섞여도 맞게, Codex 리뷰 P3). 오름차순 비교기 */
export function compareEnTalkTimeAsc(a: string, b: string): number {
  const x = Date.parse(a);
  const y = Date.parse(b);
  if (Number.isNaN(x) || Number.isNaN(y)) return String(a).localeCompare(String(b));
  return x - y;
}

/** 한 판(= 끝낸 회차) — 끝냈고 done 칸 ≥ 1 */
export function isFullEnTalkSession(r: Pick<EnTalkStreakRecord, "finishedAt" | "steps">): boolean {
  return r.finishedAt !== null && Array.isArray(r.steps) && r.steps.some((s) => s.done === true);
}

/** 옛 규칙 세션 모양(legacy computeStreak) — 칸 하나 = 문항 하나, done = 답함 */
export function enTalkStreakSessions(records: readonly EnTalkStreakRecord[]): StreakSession[] {
  return records.map((r) => ({ startedAt: r.startedAt, items: r.steps.map((s) => ({ answered: r.finishedAt !== null && s.done === true })) }));
}

/** 오늘 라벨 — `영어회화 · Day n`(n = 회차) */
export function enTalkStreakLabel(r: Pick<EnTalkStreakRecord, "n">): string {
  return `영어회화 · Day ${r.n}`;
}

/** 종류 이름(§17-12 종류별 개수) */
export const EN_TALK_KIND_LABEL = "영어회화";

export function enTalkOfPerson<T extends EnTalkStreakRecord>(records: readonly T[], person: EnTalkPerson): T[] {
  return records.filter((r) => r.person === person);
}

/** KST 날짜 day에 시작한 한 판(replay 포함) — 늦게 시작한 것이 앞 */
export function enTalkFullRunsOn<T extends EnTalkStreakRecord>(records: readonly T[], day: string): T[] {
  return records
    .filter((r) => kstDateString(r.startedAt) === day && isFullEnTalkSession(r))
    .sort((a, b) => compareEnTalkTimeAsc(b.startedAt, a.startedAt));
}

/** 그 구독의 진도 회차 — replay 아닌 한 판(§28-11 4) */
export function enTalkProgressSessions<T extends EnTalkStreakRecord>(records: readonly T[], subscriptionId: string): T[] {
  return records.filter((r) => r.subscriptionId === subscriptionId && !r.replay && isFullEnTalkSession(r));
}

/** 구독 → 진도 날짜 집합(마켓 keptDays 입력) */
export function enTalkProgressDays(records: readonly EnTalkStreakRecord[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const r of records) {
    if (r.replay || !isFullEnTalkSession(r)) continue;
    let s = out.get(r.subscriptionId);
    if (!s) out.set(r.subscriptionId, (s = new Set()));
    s.add(kstDateString(r.startedAt));
  }
  return out;
}
