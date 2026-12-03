/**
 * lib/en-talk-plan.ts — 🗽 매일 영어회화 **과정 엔진**(SPEC §28-6 · §28-11 5·6). 순수·결정적 — 화면·라우트·저장·eval 공용.
 *
 * - `enTalkPlan(L)` — 구독 일정 L일 = L회차. 회차 i가 배우는 일차:
 *   - L ≤ 100: `(floor((i−1)·100/L), floor(i·100/L)]`의 정수(회차마다 1~4일치 — 카탈로그 일정 30·60·90·100 기준).
 *   - L > 100(§28-11 6): 일차 ℓ = `ceil(i·100/L)`, 직전 회차(0회차는 ℓ=0)와 ℓ이 같으면 **복습 회차**(같은 일차 ℓ을 다시), 다르면 새 학습.
 *     그래서 1회차는 늘 Day 1 학습, 일차 1..100이 정확히 한 번씩 처음 배워지고, 복습 회차 수 = L − 100이 고르게 섞인다.
 * - `nextEnTalkSession` — 하루 한 회차: 다음 회차 = 이 구독의 끝낸 새 회차 수 + 1, 오늘(KST — 회차의 startedAt 날짜) 이미 새 회차를 끝냈으면 내일.
 * - 화면 도우미: 문장 키·🎤 체크 문장 고르기·따라 말하기 단계·쉼 길이.
 *
 * ⚠️ 런타임 import는 ./kst(순수)뿐 — 화면이 값으로 import한다. 내용 타입은 계약(lib/en-talk-contract)에서 `import type`.
 */

import { kstDateString } from "./kst";
import type { EnTalkClip, EnTalkDay, EnTalkLine, EnTalkSectionKind } from "./en-talk-contract";

export const EN_TALK_TOTAL_DAYS = 100;

/** 회차 칸(§28-7 ①~④) — 저장 계약(lib/en-talk-contract)이 다시 내보낸다 */
export const EN_TALK_STEP_KEYS = ["key", "listen", "shadow", "check"] as const;
export type EnTalkStepKey = (typeof EN_TALK_STEP_KEYS)[number];
export const EN_TALK_STEP_TITLE: Record<EnTalkStepKey, string> = { key: "① 오늘의 표현", listen: "② 듣기", shadow: "③ 따라 말하기", check: "④ 🎤 말하기 체크" };

export interface EnTalkPlanSession {
  n: number;
  /** 이 회차가 다루는 일차(오름차순, 비지 않음) */
  days: number[];
  /** 복습 회차(새로 배우는 일차 없음 — 직전 회차의 일차를 다시) */
  review: boolean;
}

/** 일정 L → L회차(L은 1..1000 정수 — 카탈로그는 30·60·90·120·200). 잘못된 L은 RangeError(프로그래밍 오류) */
export function enTalkPlan(L: number, total: number = EN_TALK_TOTAL_DAYS): EnTalkPlanSession[] {
  if (!Number.isInteger(L) || L < 1 || L > 1000) throw new RangeError(`일정 L이 올바르지 않아요: ${L}`);
  const out: EnTalkPlanSession[] = [];
  if (L <= total) {
    for (let i = 1; i <= L; i++) {
      const lo = Math.floor(((i - 1) * total) / L);
      const hi = Math.floor((i * total) / L);
      const days: number[] = [];
      for (let d = lo + 1; d <= hi; d++) days.push(d);
      out.push({ n: i, days, review: false });
    }
    return out;
  }
  let prev = 0;
  for (let i = 1; i <= L; i++) {
    const l = Math.ceil((i * total) / L);
    out.push({ n: i, days: [l], review: l === prev });
    prev = l;
  }
  return out;
}

/** 회차 n의 일차(서버가 저장 때 다시 계산한다 — §28-11 5). 범위 밖이면 null */
export function enTalkDaysOf(L: number, n: number): EnTalkPlanSession | null {
  if (!Number.isInteger(n) || n < 1 || n > L) return null;
  return enTalkPlan(L)[n - 1] ?? null;
}

export interface EnTalkProgressSession {
  n: number;
  startedAt: string;
}

export interface EnTalkNext {
  /** 이 구독에서 끝낸 새 회차 수 */
  doneCount: number;
  /** 다음 회차(완강했으면 null) */
  nextN: number | null;
  /** 오늘 새 회차를 열 수 있나(오늘 이미 끝냈으면 false — 내일 열린다) */
  openToday: boolean;
  /** 오늘(KST) 끝낸 새 회차 n(없으면 null) */
  doneTodayN: number | null;
  courseDone: boolean;
}

/** 하루 한 회차 — progress는 이 구독의 끝낸 새 회차(replay 아님) */
export function nextEnTalkSession(input: { planDays: number; progress: readonly EnTalkProgressSession[]; today: string }): EnTalkNext {
  const ns = new Set(input.progress.map((p) => p.n));
  const doneCount = ns.size;
  const courseDone = doneCount >= input.planDays;
  const todays = input.progress.filter((p) => kstDateString(p.startedAt) === input.today);
  const doneTodayN = todays.length > 0 ? Math.max(...todays.map((p) => p.n)) : null;
  return { doneCount, nextN: courseDone ? null : doneCount + 1, openToday: !courseDone && doneTodayN === null, doneTodayN, courseDone };
}

// ---------------------------------------------------------------------------
// 화면 도우미
// ---------------------------------------------------------------------------

/** 원음 트랙 키 — 일차별(jpack 키 형식 `en-talk-d001`) */
export function enTalkTrackKey(day: number): string {
  return `en-talk-d${String(day).padStart(3, "0")}`;
}

/** 문장 키 — 핵심 문장 `d{day}-key`, 섹션 문장 `d{day}-{kind}-{no}-{줄}` */
export function enTalkKeySentenceKey(day: number): string {
  return `d${day}-key`;
}
export function enTalkLineKey(day: number, kind: EnTalkSectionKind, no: number, idx: number): string {
  return `d${day}-${kind}-${no}-${idx}`;
}

export interface EnTalkSentence {
  key: string;
  day: number;
  en: string;
  ko: string;
  speaker: "A" | "B" | null;
  clip: EnTalkClip | null;
  kind: "key" | EnTalkSectionKind;
}

/** 하루치 문장 펼치기(핵심 문장 → 섹션 순) */
export function enTalkSentencesOf(day: EnTalkDay): EnTalkSentence[] {
  const out: EnTalkSentence[] = [{ key: enTalkKeySentenceKey(day.day), day: day.day, en: day.key.en, ko: day.key.ko, speaker: null, clip: day.key.clip, kind: "key" }];
  for (const s of day.sections) {
    for (const it of s.items) {
      it.lines.forEach((l: EnTalkLine, i: number) => out.push({ key: enTalkLineKey(day.day, s.kind, it.no, i), day: day.day, en: l.en, ko: l.ko, speaker: l.speaker, clip: l.clip, kind: s.kind }));
    }
  }
  return out;
}

export const EN_TALK_CHECK_MAX = 3;

/**
 * 🎤 체크 문장(최대 3) — 날마다 핵심 문장을 먼저(여러 날 회차면 각 날 핵심 문장), 남은 자리는 첫날 모델 예문 앞에서부터.
 * 하루 회차 = 핵심 + 모델 예문 앞 2개.
 */
export function enTalkCheckSentences(days: readonly EnTalkDay[]): EnTalkSentence[] {
  const all = days.map(enTalkSentencesOf);
  const out: EnTalkSentence[] = all.map((xs) => xs[0]).filter(Boolean).slice(0, EN_TALK_CHECK_MAX);
  for (const s of all[0] ?? []) {
    if (out.length >= EN_TALK_CHECK_MAX) break;
    if (s.kind === "model") out.push(s);
  }
  return out;
}

/** 따라 말하기 범위 — 기본(오늘의 표현 + 모델 예문) / 전체 */
export type EnTalkShadowRange = "basic" | "all";
export function enTalkShadowSentences(days: readonly EnTalkDay[], range: EnTalkShadowRange): EnTalkSentence[] {
  return days.flatMap(enTalkSentencesOf).filter((s) => range === "all" || s.kind === "key" || s.kind === "model");
}

export const EN_TALK_SHADOW_REPEATS = [1, 2, 3, 5] as const;
export const EN_TALK_SHADOW_DEFAULT_REPEAT = 5;
/** 따라 말할 쉼 = 영어 구간 길이 × 1.2(§28-7 ③) */
export const EN_TALK_PAUSE_FACTOR = 1.2;

/** 합성 음성일 때 쉼 — 길이를 모르므로 낱말 수로 어림(낱말당 0.45초, 최소 1.5초) × 1.2 */
export function enTalkPauseMs(clip: EnTalkClip | null, en: string): number {
  if (clip) return Math.round((clip.endMs - clip.startMs) * EN_TALK_PAUSE_FACTOR);
  const words = en.trim().split(/\s+/).filter(Boolean).length;
  return Math.round(Math.max(1500, words * 450) * EN_TALK_PAUSE_FACTOR);
}

export type EnTalkShadowStep =
  | { kind: "ko"; sentence: number; text: string }
  | { kind: "en"; sentence: number; text: string; clip: EnTalkClip | null; pauseMs: number; rep: number };

/** 문장마다 한국어 1번 → 영어 N번(+ 쉼). from = 시작 문장 */
export function buildEnTalkShadowSteps(sentences: readonly Pick<EnTalkSentence, "en" | "ko" | "clip">[], repeat: number, from = 0): EnTalkShadowStep[] {
  const r = Math.max(1, Math.floor(repeat));
  const out: EnTalkShadowStep[] = [];
  for (let i = Math.max(0, from); i < sentences.length; i++) {
    const s = sentences[i];
    if (s.ko.trim()) out.push({ kind: "ko", sentence: i, text: s.ko });
    for (let k = 0; k < r; k++) out.push({ kind: "en", sentence: i, text: s.en, clip: s.clip, pauseMs: enTalkPauseMs(s.clip, s.en), rep: k + 1 });
  }
  return out;
}

/** 회차 한 줄 요약 — "Day 3 · 일차 5–6" / "Day 4 · 복습 일차 3" */
export function enTalkSessionLabel(s: EnTalkPlanSession): string {
  const range = s.days.length === 1 ? `${s.days[0]}` : `${s.days[0]}–${s.days[s.days.length - 1]}`;
  return `Day ${s.n} · ${s.review ? "복습 " : ""}일차 ${range}`;
}
