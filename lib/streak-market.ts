/**
 * lib/streak-market.ts — 🛒 스트릭 마켓(SPEC §28-1·§28-2). **순수** — 카탈로그·구독 결정·완강 진도 파생.
 *
 * - 카탈로그 `STREAK_MARKET_CATALOG`(코드 상수 — §28-1 표가 원문 정의처). 일정은 `STREAK_MARKET_PLANS`의 부분집합.
 * - 구독 레코드 `StreakSubscriptionRecord`(컬렉션 `streakSubscriptions`, §28-2) — 정규화 `normalizeStreakSubscription`(두 백엔드 공용).
 * - 결정 `decideSubscribe`·`decideStop`·`decideFinalize` — 저장 계층이 원자 단위(파일 mutate·Firestore 트랜잭션) **안에서** 부른다(app-patterns §5).
 *   §28-11 1: 완강·중단은 끝날 때 구독 문서에 확정 저장하고, 409·중단 판정은 **구독 문서만으로** 한다(기록 읽기에 기대지 않는다).
 * - 진도 `marketProgress(sub, keptDays, today)` — 완강은 저장하지 않고 파생한다. keptDays는 **스트릭 조립(lib/streak-server)이 이미 만든**
 *   그 사람·그 코스의 한 판 날짜 집합(둘째 판정 금지 — §28-1). 모르면 null → `known:false`(0으로 단정하지 않는다).
 *
 * ⚠️ 런타임 import는 순수 모듈(./kst·./person-area)뿐 — 화면이 값으로 import하고 eval이 그대로 부른다.
 */

import { kstDateString, shiftDateString } from "./kst";
import { PERSON_HUB_HREF, type Person } from "./person-area";

// ---------------------------------------------------------------------------
// 카탈로그(§28-1)
// ---------------------------------------------------------------------------

export const STREAK_MARKET_PLANS = [30, 60, 90, 120, 200] as const;
export type MarketPlanDays = (typeof STREAK_MARKET_PLANS)[number];

export const MARKET_COURSE_IDS = ["en-talk", "ja-daily", "mom-english", "workout", "eunwoo-english"] as const;
export type MarketCourseId = (typeof MARKET_COURSE_IDS)[number];

/** 표 열 순서(§28-3 — 아빠·엄마·은우) */
export const MARKET_PEOPLE: readonly Person[] = ["appa", "mama", "eunwoo"];

export interface MarketCourse {
  id: MarketCourseId;
  emoji: string;
  nameKo: string;
  /** 한 줄 설명 */
  descKo: string;
  /** 그날 "한 판"(완강 진도 하루) */
  dailyKo: string;
  persons: readonly Person[];
  plans: readonly number[];
  defaultPlan: number;
}

export const STREAK_MARKET_CATALOG: readonly MarketCourse[] = [
  {
    id: "en-talk",
    emoji: "🗽",
    nameKo: "매일 영어회화",
    descKo: "하루 한 회차 — 오늘의 표현·듣기·따라 말하기·🎤 말하기 체크.",
    dailyKo: "영어회화 한 회차",
    persons: ["appa", "mama", "eunwoo"],
    plans: [30, 60, 90, 120, 200],
    defaultPlan: 90,
  },
  {
    id: "ja-daily",
    emoji: "🗓️",
    nameKo: "오늘의 일본어",
    descKo: "회화·N5 단어·청해/모의고사·복습을 하루 30분.",
    dailyKo: "오늘의 일본어 한 회차",
    // §29-4·§29-8 2: 사람별 진도 원천(jaDailySessions.person)이 생겨 셋 모두에게 연다
    persons: ["appa", "mama", "eunwoo"],
    plans: [30, 60, 90],
    defaultPlan: 90,
  },
  {
    id: "mom-english",
    emoji: "💬",
    // §29-4: 코스 이름에서 사람을 뺀다
    nameKo: "생활영어(소리 블록)",
    descKo: "소리 블록 1년 과정 — 하루 레슨과 주간 테스트.",
    dailyKo: "레슨 또는 주간 테스트 하나",
    persons: ["appa", "mama", "eunwoo"],
    plans: [30, 60, 90, 120, 200],
    defaultPlan: 200,
  },
  {
    id: "workout",
    emoji: "💪",
    nameKo: "러시안 파이터",
    descKo: "풀업·푸시업 사다리 루틴을 지킨 날(계획된 쉬는 날 포함 · 부상 휴식만 한 날은 세지 않아요).",
    dailyKo: "루틴을 지킨 날",
    persons: ["appa", "mama", "eunwoo"],
    plans: [30, 60, 90, 120, 200],
    defaultPlan: 30,
  },
  {
    id: "eunwoo-english",
    emoji: "📗",
    // §29-4: 이름에서 사람을 뺀다. §29-9 7(P2): 사람별 진도 원천(vocabQuizzes·talkSessions·영어 reviewSchedules의 person)이 생겨 셋 모두에게 연다
    nameKo: "영어 단어장·자유대화",
    descKo: "단어장 시험·자유대화·오늘의 복습 중 한 판.",
    dailyKo: "영어 한 판",
    persons: ["appa", "mama", "eunwoo"],
    plans: [30, 60, 90, 120, 200],
    defaultPlan: 30,
  },
];

export function isMarketCourseId(v: unknown): v is MarketCourseId {
  return typeof v === "string" && (MARKET_COURSE_IDS as readonly string[]).includes(v);
}

export function marketCourseOf(id: string): MarketCourse | null {
  return STREAK_MARKET_CATALOG.find((c) => c.id === id) ?? null;
}

/**
 * 코스 화면 — 그 사람의 사람 경로(§29-2·§29-8 5): 영어회화 `/{사람}/en-talk`, 오늘의 일본어 `/{사람}/japanese/daily`,
 * 생활영어 `/{사람}/mom`, 운동 `/{사람}/workout`. 은우 영어는 주인(은우)이면 기존 영역(`/english` — 단어장 편집까지 되는 주인 화면),
 * 다른 사람은 그 사람 경로(`/{사람}/english` — 공부만, SPEC §29-9 5·10).
 */
export function marketCourseHref(courseId: MarketCourseId, person: Person): string {
  switch (courseId) {
    case "en-talk":
      return `${PERSON_HUB_HREF[person]}/en-talk`;
    case "ja-daily":
      return `${PERSON_HUB_HREF[person]}/japanese/daily`;
    case "mom-english":
      return `${PERSON_HUB_HREF[person]}/mom`;
    case "workout":
      return `${PERSON_HUB_HREF[person]}/workout`;
    case "eunwoo-english":
      return person === "eunwoo" ? "/english" : `${PERSON_HUB_HREF[person]}/english`;
  }
}

// ---------------------------------------------------------------------------
// 구독 레코드(§28-2 · §28-11 1 — 완강·중단은 끝날 때 확정 저장)
// ---------------------------------------------------------------------------

export const MARKET_SUB_STATUSES = ["active", "completed", "stopped"] as const;
export type MarketSubStatus = (typeof MARKET_SUB_STATUSES)[number];

export interface StreakSubscriptionRecord {
  id: string;
  person: Person;
  courseId: MarketCourseId;
  planDays: number;
  /** 구독한 날(KST YYYY-MM-DD) */
  startDay: string;
  /** active = 진행 중 · completed = 완강/목표 달성 확정 · stopped = 중단 확정(§28-11 1) */
  status: MarketSubStatus;
  createdAt: string;
  stoppedAt: string | null;
  /** 확정한 완강일(completed만) */
  completedOn: string | null;
  /** 확정한 한 날 수(completed·stopped만 — active는 null, 진행 중엔 파생). 중단 때 기록을 못 읽었으면 null */
  doneDays: number | null;
}

const PEOPLE_SET = new Set<string>(["eunwoo", "mama", "appa"]);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 두 백엔드 공용 정규화 — 던지지 않는다. 깨진 레코드(사람·코스·일정·시작일)는 null(버린다). 모든 필드를 채운다(undefined 없음) */
export function normalizeStreakSubscription(raw: unknown, idHint?: string): StreakSubscriptionRecord | null {
  if (raw === null || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" && r.id !== "" ? r.id : (idHint ?? "");
  if (id === "") return null;
  if (typeof r.person !== "string" || !PEOPLE_SET.has(r.person)) return null;
  if (!isMarketCourseId(r.courseId)) return null;
  const planDays = Number(r.planDays);
  if (!Number.isInteger(planDays) || planDays < 1) return null;
  if (typeof r.startDay !== "string" || !DAY_RE.test(r.startDay)) return null;
  const status: MarketSubStatus = r.status === "stopped" ? "stopped" : r.status === "completed" ? "completed" : "active";
  const doneRaw = Number(r.doneDays);
  const doneDays = status !== "active" && r.doneDays !== null && r.doneDays !== undefined && Number.isInteger(doneRaw) && doneRaw >= 0 ? Math.min(doneRaw, planDays) : status === "completed" ? planDays : null;
  return {
    id,
    person: r.person as Person,
    courseId: r.courseId,
    planDays,
    startDay: r.startDay,
    status,
    createdAt: typeof r.createdAt === "string" ? r.createdAt : "",
    stoppedAt: status === "stopped" && typeof r.stoppedAt === "string" ? r.stoppedAt : null,
    completedOn: status === "completed" && typeof r.completedOn === "string" && DAY_RE.test(r.completedOn) ? r.completedOn : null,
    doneDays,
  };
}

// ---------------------------------------------------------------------------
// 구독 결정(원자 단위 안에서 — 구독 문서만 본다, §28-11 1)
// ---------------------------------------------------------------------------

export interface MarketSubscribeInput {
  person: Person;
  courseId: MarketCourseId;
  planDays: number;
  /** 기존 기록 이어받기(§28-12) — 시작일을 그 사람·코스의 이어받을 수 있는 첫 한 날로 당긴다. 영어회화는 없다 */
  inherit?: boolean;
}

export type SubscribeDecision =
  | { kind: "invalid"; messageKo: string }
  | { kind: "already_active"; existing: StreakSubscriptionRecord }
  | { kind: "ok"; record: StreakSubscriptionRecord };

/** 대상·일정이 카탈로그에 있나(라우트 zod가 형식을, 이것이 카탈로그 관계를 본다) */
export function validateSubscribeInput(input: MarketSubscribeInput): string | null {
  const course = marketCourseOf(input.courseId);
  if (!course) return "없는 코스예요.";
  if (!course.persons.includes(input.person)) return "이 코스는 그 사람이 구독할 수 없어요.";
  if (!course.plans.includes(input.planDays)) return "그 일정은 이 코스에 없어요.";
  return null;
}

// ---------------------------------------------------------------------------
// 기존 기록 이어받기(§28-12 — 2026-12-11 사용자 요청 "기존 내역을 승계")
// ---------------------------------------------------------------------------

/** 이어받기가 되는 코스 — 기존 영역 래퍼만. 영어회화는 진도가 구독 id에 묶인 회차라 이어받을 기록이 없다 */
export function marketCanInherit(courseId: MarketCourseId): boolean {
  return courseId !== "en-talk";
}

/**
 * 이어받기 바닥 — 같은 사람·코스의 끝난 구독이 이미 센 날은 다시 세지 않는다(두 번 승계 금지).
 * 완강 → 완강일 다음 날, 중단 → 중단한 날(래퍼는 중단한 날을 세지 않는다 — marketStopCountsStopDay). 그중 가장 늦은 날. 없으면 null.
 * **확정 저장한 `doneDays`가 0인** 중단 구독(오늘 구독하고 바로 중단 등 — 센 날이 없다)은 바닥이 아니다. 지금 남은 기록으로 다시 판정하지 않는다
 * (중단 뒤 기록을 취소해도 그 구독이 센 날은 그대로 막는다 — Codex 리뷰 P2). doneDays를 모르는(null) 중단 문서는 바닥으로 둔다.
 * 완강인데 완강일이 없거나 중단인데 중단 시각이 없는 깨진 문서는 이어받지 않는다(그 구독이 센 날을 모른다 — 보수적).
 */
export function marketInheritFloor(person: Person, courseId: MarketCourseId, existing: readonly StreakSubscriptionRecord[]): string | null {
  const NEVER = "9999-12-31";
  let floor: string | null = null;
  for (const s of existing) {
    if (s.person !== person || s.courseId !== courseId || s.status === "active") continue;
    let f: string;
    if (s.status === "completed") f = s.completedOn ? shiftDateString(s.completedOn, 1) : NEVER;
    else if (s.doneDays === 0) continue;
    else if (s.stoppedAt) f = marketStopCountsStopDay(courseId) ? shiftDateString(kstDateString(s.stoppedAt), 1) : kstDateString(s.stoppedAt);
    else f = NEVER;
    if (floor === null || f > floor) floor = f;
  }
  return floor;
}

/** 이어받을 수 있는 것 — 바닥 이후(포함) 오늘까지의 한 날 중 첫날과 수. 이어받을 날이 없거나 기록을 모르면 null */
export function marketInheritStart(
  person: Person,
  courseId: MarketCourseId,
  existing: readonly StreakSubscriptionRecord[],
  keptDays: Iterable<string> | null,
  today: string,
): { startDay: string; days: number } | null {
  if (!marketCanInherit(courseId) || keptDays === null) return null;
  const set = new Set(keptDays);
  const floor = marketInheritFloor(person, courseId, existing);
  const days = [...set].filter((d) => DAY_RE.test(d) && d <= today && (floor === null || d >= floor)).sort();
  if (days.length === 0) return null;
  return { startDay: days[0], days: days.length };
}

/**
 * 같은 사람·코스에 status active 문서가 있으면 409 — 기록 읽기에 기대지 않는다.
 * 이어받기(input.inherit)면 시작일 = marketInheritStart의 첫날(이어받을 날이 없으면 오늘). keptDays는 원자 단위 밖에서 스트릭 조립이 만든
 * 그 사람·코스 한 판 날짜(판정이 아니라 입력 — 둘째 판정 금지 §28-1). 모르면(null) 이어받기는 거부한다(오늘로 조용히 바꾸지 않는다).
 */
export function decideSubscribe(
  input: MarketSubscribeInput,
  existing: readonly StreakSubscriptionRecord[],
  ctx: { todayKst: string; nowIso: string; newId: string; keptDays?: Iterable<string> | null },
): SubscribeDecision {
  const bad = validateSubscribeInput(input);
  if (bad) return { kind: "invalid", messageKo: bad };
  const cur = existing.find((s) => s.person === input.person && s.courseId === input.courseId && s.status === "active");
  if (cur) return { kind: "already_active", existing: cur };
  let startDay = ctx.todayKst;
  if (input.inherit) {
    if (!marketCanInherit(input.courseId)) return { kind: "invalid", messageKo: "이 코스는 기존 기록을 이어받을 수 없어요." };
    if (ctx.keptDays === undefined || ctx.keptDays === null) return { kind: "invalid", messageKo: "기존 기록을 읽지 못했어요. 잠시 뒤 다시 해 주세요." };
    startDay = marketInheritStart(input.person, input.courseId, existing, ctx.keptDays, ctx.todayKst)?.startDay ?? ctx.todayKst;
  }
  return {
    kind: "ok",
    record: {
      id: ctx.newId,
      person: input.person,
      courseId: input.courseId,
      planDays: input.planDays,
      startDay,
      status: "active",
      createdAt: ctx.nowIso,
      stoppedAt: null,
      completedOn: null,
      doneDays: null,
    },
  };
}

export type StopDecision =
  | { kind: "not_found" }
  | { kind: "completed"; record: StreakSubscriptionRecord }
  /** 이미 중단 — 같은 결과를 돌려주는 멱등 200(쓰지 않는다) */
  | { kind: "already_stopped"; record: StreakSubscriptionRecord }
  | { kind: "ok"; record: StreakSubscriptionRecord };

/**
 * 중단 — 구독 문서만으로 판정(완강 확정 문서는 409, 이미 중단은 멱등). doneDays는 원자 단위 밖에서 파생해 넘긴 "중단일 전날까지 한 날 수"
 * (판정이 아니라 기록할 값 — §28-11 1·3). 기록을 못 읽었으면 null 그대로 적는다(0으로 단정하지 않는다 — 화면은 "?").
 */
export function decideStop(sub: StreakSubscriptionRecord | null, ctx: { nowIso: string; doneDays: number | null }): StopDecision {
  if (!sub) return { kind: "not_found" };
  if (sub.status === "completed") return { kind: "completed", record: sub };
  if (sub.status === "stopped") return { kind: "already_stopped", record: sub };
  return { kind: "ok", record: { ...sub, status: "stopped", stoppedAt: ctx.nowIso, doneDays: ctx.doneDays === null ? null : Math.max(0, Math.min(sub.planDays, Math.floor(ctx.doneDays))), completedOn: null } };
}

export type FinalizeDecision = { kind: "noop"; record: StreakSubscriptionRecord | null } | { kind: "ok"; record: StreakSubscriptionRecord };

/** 완강 확정(조건부) — 아직 active일 때만 completed로 고정. 이미 확정됐으면 쓰지 않는다(§28-11 1) */
export function decideFinalize(sub: StreakSubscriptionRecord | null, completedOn: string): FinalizeDecision {
  if (!sub || sub.status !== "active" || !DAY_RE.test(completedOn)) return { kind: "noop", record: sub };
  return { kind: "ok", record: { ...sub, status: "completed", completedOn, doneDays: sub.planDays, stoppedAt: null } };
}

// ---------------------------------------------------------------------------
// 진도 파생(§28-2 · §28-11 2·3)
// ---------------------------------------------------------------------------

export type MarketProgressStatus = "active" | "completed" | "stopped";

export interface MarketProgress {
  /** 그 사람·그 종류 기록을 읽었나 — false면 진행 중 숫자는 null(0으로 단정하지 않는다). 확정 문서(완강·중단)는 늘 true */
  known: boolean;
  /** 한 날 수(진행 중 = 파생, 완강·중단 = 확정값) */
  doneDays: number | null;
  planDays: number;
  /** 완강일 — 확정값, 또는 진행 중인데 파생으로 처음 확인된 날(호출측이 확정 저장한다) */
  completedOn: string | null;
  status: MarketProgressStatus;
  /** 오늘 또는 어제에서 끝나는 한 날 연속(완강했으면 완강일 기준). 모르면 null */
  currentRun: number | null;
  /** 마지막으로 한 날 */
  lastDay: string | null;
  /** 오늘 했나 */
  doneToday: boolean | null;
}

/**
 * 진도(순수). 한 날 = startDay 이후(포함) 그 코스 한 판 ≥ 1인 KST 날짜(🧊·🔁로 메운 날 제외 — keptDays 이름이지만 입력은 한 판 날짜다).
 * 완강·중단 문서는 확정값을 그대로 낸다(뒤늦은 기록 변화에 흔들리지 않는다). 진행 중은 오늘까지 파생, planDays째 날이 completedOn
 * (그 뒤 날은 세지 않는다 — 호출측이 이 값을 보고 decideFinalize로 확정한다). 진도는 달력이 아니라 한 날 수다.
 */
export function marketProgress(sub: StreakSubscriptionRecord, keptDays: Iterable<string> | null, today: string, skipDays?: ReadonlySet<string> | null): MarketProgress {
  const days = keptDays === null ? null : [...new Set(keptDays)].filter((d) => d >= sub.startDay && d <= today).sort();
  const skip = skipDays ?? new Set<string>();
  // 연속 — anchor에서 거꾸로. skip 날(운동 부상 휴식 — §28-11 8·11)은 세지도 끊지도 않고 건너뛴다. allowYesterday면 anchor(오늘)가 아직이어도 한 번 봐준다
  const runEndingAt = (set: Set<string>, anchor: string, allowYesterday: boolean): number => {
    let at = anchor;
    let n = 0;
    let grace = allowYesterday;
    while (at >= sub.startDay) {
      if (set.has(at)) n += 1;
      else if (skip.has(at)) {
        /* 건너뜀 */
      } else if (grace && at === anchor) {
        /* 오늘 아직 — 어제부터 */
      } else break;
      grace = false;
      at = shiftDateString(at, -1);
    }
    return n;
  };
  if (sub.status === "completed") {
    const set = new Set((days ?? []).filter((d) => !sub.completedOn || d <= sub.completedOn));
    return {
      known: true,
      doneDays: sub.doneDays ?? sub.planDays,
      planDays: sub.planDays,
      completedOn: sub.completedOn,
      status: "completed",
      currentRun: days !== null && sub.completedOn ? runEndingAt(set, sub.completedOn, false) : null,
      lastDay: sub.completedOn,
      doneToday: sub.completedOn === today,
    };
  }
  if (sub.status === "stopped") {
    const stopDay = sub.stoppedAt ? kstDateString(sub.stoppedAt) : today;
    const inclusive = marketStopCountsStopDay(sub.courseId);
    const before = (days ?? []).filter((d) => (inclusive ? d <= stopDay : d < stopDay));
    return {
      known: true,
      doneDays: sub.doneDays,
      planDays: sub.planDays,
      completedOn: null,
      status: "stopped",
      currentRun: 0,
      lastDay: days !== null ? (before[before.length - 1] ?? null) : null,
      doneToday: false,
    };
  }
  if (days === null) {
    return { known: false, doneDays: null, planDays: sub.planDays, completedOn: null, status: "active", currentRun: null, lastDay: null, doneToday: null };
  }
  const completed = days.length >= sub.planDays;
  const counted = completed ? days.slice(0, sub.planDays) : days;
  const completedOn = completed ? counted[counted.length - 1] : null;
  const set = new Set(counted);
  return {
    known: true,
    doneDays: counted.length,
    planDays: sub.planDays,
    completedOn,
    status: completed ? "completed" : "active",
    currentRun: completedOn ? runEndingAt(set, completedOn, false) : runEndingAt(set, today, true),
    lastDay: counted[counted.length - 1] ?? null,
    doneToday: set.has(today),
  };
}

/**
 * 중단일 당일을 세는 코스인가 — 영어회화는 구독 id로 묶여 같은 날 재구독해도 겹쳐 세지 않으므로 **당일까지**(§28-11 11),
 * 래퍼(기존 영역 기록을 날짜로 읽는다)는 같은 날 새 구독과 겹치지 않게 **전날까지**(§28-11 3).
 */
export function marketStopCountsStopDay(courseId: MarketCourseId): boolean {
  return courseId === "en-talk";
}

/** 중단할 때 적을 한 날 수 — 래퍼는 stoppedAt KST 날짜의 전날까지, 영어회화는 그날까지(marketStopCountsStopDay). 모르면 null */
export function marketDoneDaysBeforeStop(sub: StreakSubscriptionRecord, keptDays: Iterable<string> | null, stopDayKst: string): number | null {
  if (keptDays === null) return null;
  const inclusive = marketStopCountsStopDay(sub.courseId);
  const n = [...new Set(keptDays)].filter((d) => d >= sub.startDay && (inclusive ? d <= stopDayKst : d < stopDayKst)).length;
  return Math.min(n, sub.planDays);
}

// ---------------------------------------------------------------------------
// 화면 도우미(순수)
// ---------------------------------------------------------------------------

export interface MarketSubscriptionView extends StreakSubscriptionRecord {
  progress: MarketProgress;
}

/** 그 사람·코스 구독들(최신 먼저) */
export function subscriptionsOf<T extends StreakSubscriptionRecord>(subs: readonly T[], person: Person, courseId: MarketCourseId): T[] {
  return subs
    .filter((s) => s.person === person && s.courseId === courseId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1));
}

/** 진행 중(active·완강 전) 구독 — 없으면 null */
export function inProgressOf(subs: readonly MarketSubscriptionView[], person: Person, courseId: MarketCourseId): MarketSubscriptionView | null {
  return subscriptionsOf(subs, person, courseId).find((s) => s.status === "active" && s.progress.status !== "completed") ?? null;
}

/**
 * 사람 허브 과목 목록의 **다른 가족 코스 카드**를 보일지(SPEC §28-3, 2026-12-12) — 그 사람의 그 코스 최신 구독이 진행 중·완강일 때만.
 * 기준은 "내 스트릭"과 같다. undefined(읽는 중)는 숨김(전부 떴다 사라지지 않게), null(못 읽음)은 보임(조용한 폴백 — 길을 막지 않는다).
 * 주인 영역 카드(아빠 일본어·토익·운동, 엄마 생활영어, 은우 영어·수학)는 이 판정을 거치지 않는다.
 */
export function marketHubCardShown(data: Pick<MarketOk, "subscriptions"> | null | undefined, person: Person, courseId: MarketCourseId): boolean {
  if (data === undefined) return false;
  if (data === null) return true;
  const latest = subscriptionsOf(data.subscriptions, person, courseId)[0];
  return !!latest && (latest.progress.status === "active" || latest.progress.status === "completed");
}

/** 완강을 부르는 이름(§28-11 9) — 영어회화는 🏅 완강, 기존 영역 래퍼는 🎯 목표 달성 */
export function marketDoneWord(courseId: MarketCourseId): { emoji: string; word: string } {
  return courseId === "en-talk" ? { emoji: "🏅", word: "완강" } : { emoji: "🎯", word: "목표 달성" };
}

/** 사람별 합계(§28-11 9·10) — 영어회화 🏅 완강 수 · 래퍼 🎯 달성 수 · 진행 중인데 기록을 다 못 읽은 구독이 있나 */
export function completedCountOf(subs: readonly MarketSubscriptionView[], person: Person): { done: number; goal: number; unknown: boolean } {
  const mine = subs.filter((s) => s.person === person);
  const fin = mine.filter((s) => s.progress.status === "completed");
  return {
    done: fin.filter((s) => s.courseId === "en-talk").length,
    goal: fin.filter((s) => s.courseId !== "en-talk").length,
    unknown: mine.some((s) => !s.progress.known),
  };
}

/** 응답 정렬 — 사람(아빠·엄마·은우)·코스(카탈로그 순)·최신 먼저 */
export function sortSubscriptions<T extends StreakSubscriptionRecord>(subs: readonly T[]): T[] {
  const pi = (p: Person) => MARKET_PEOPLE.indexOf(p);
  const ci = (c: MarketCourseId) => MARKET_COURSE_IDS.indexOf(c);
  return [...subs].sort((a, b) => pi(a.person) - pi(b.person) || ci(a.courseId) - ci(b.courseId) || (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

/** 구독 한 건의 짧은 상태 글(마켓 칸·이력·허브 "내 스트릭" 공용 — §28-3 · §28-11 9·10) */
export function subscriptionStatusKo(s: Pick<MarketSubscriptionView, "courseId" | "planDays" | "progress">): string {
  const p = s.progress;
  const w = marketDoneWord(s.courseId);
  if (p.status === "completed") return `${w.emoji} ${w.word}${p.completedOn ? ` · ${marketDayKo(p.completedOn)}` : ""}`;
  if (p.status === "stopped") return `⏸ 중단 · ${p.doneDays ?? "?"}/${s.planDays}일`;
  if (!p.known) return p.doneDays !== null ? `확인 중 · ${p.doneDays}/${s.planDays}일` : "기록을 다 읽지 못했어요";
  return `🔥 ${p.doneDays ?? 0}/${s.planDays}일`;
}

/** "12월 3일" */
export function marketDayKo(day: string): string {
  const [, m, d] = day.split("-").map(Number);
  return `${m}월 ${d}일`;
}

/** GET /api/market — 200 */
/** 이어받기 미리보기(§28-12) — 진행 중 구독이 없는 사람·래퍼 코스마다, 이어받을 날이 있을 때만 */
export interface MarketInheritOption {
  person: Person;
  courseId: MarketCourseId;
  startDay: string;
  days: number;
}

export interface MarketOk {
  ok: true;
  today: string;
  catalog: readonly MarketCourse[];
  subscriptions: MarketSubscriptionView[];
  /** 스트릭 조립을 못 읽었으면 빈 배열(이어받기 칸을 띄우지 않는다) */
  inherit: MarketInheritOption[];
}
export type MarketResponse = MarketOk | { ok: false; error: "load_failed"; messageKo: string };

/** POST /api/market/subscriptions · PATCH /api/market/subscriptions/[id] */
export type MarketSubscribeResponse =
  | { ok: true; subscription: MarketSubscriptionView }
  | { ok: false; error: "invalid_input"; messageKo: string; issues?: { path: string; message: string }[] }
  | { ok: false; error: "already_active"; messageKo: string; subscriptionId: string }
  | { ok: false; error: "save_failed"; messageKo: string };
export type MarketStopResponse =
  | { ok: true; subscription: MarketSubscriptionView }
  | { ok: false; error: "invalid_input" | "not_found" | "completed" | "save_failed"; messageKo: string };
