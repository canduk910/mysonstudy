/**
 * lib/streak-server.ts — /api/streak 응답 계산(라우트 GET 본문을 옮겼다 — 알림 틱도 같은 사람 상태를 쓴다, 가족 스트릭 강화 스펙 §6).
 * GET /api/streak — 학습 스트릭 (SPEC §17). 읽기 전용·AI 없음. 서버가 KST "오늘"을 계산해 사람별 StreakInfo를 낸다.
 *
 * 세는 것(§17-1): 은우=영어 단어 시험(VocabQuizRecord) + 자유대화(TalkSessionRecord, 은우 발화≥1 — §17-9 은우 트랙 한정 예외) /
 * 아빠·일본어=일본어 단어 시험(JaQuizRecord)+한자 시험(JaKanjiQuizRecord)+🎙️ 말하기 모의고사 응시(JaSpeakingAttemptRecord — 녹음된 문항≥1, 한 판은 isFullAttempt — japanese.md §15-11-2)
 *   +🗓️ 오늘의 일본어 회차(jaDailySessions — 끝낸 회차, replay 포함, done 칸≥1이 한 판 — ja-daily 설계 §7, 못 읽으면 그것만 빼고) /
 * 아빠·운동=러시안 파이터 루틴을 지킨 날(WorkoutCycleRecord — 운동·실패 기록일 + 계획된 휴식일 + 재측정 끝낸 날, §17-7) /
 * 아빠·영어=토익스피킹 표현 시험(ToeicQuizRecord, 답한 문항≥1) + 모의고사 응시(ToeicAttemptRecord, 녹음된 문항≥1) — toeic.md §0-2
 *   + 소재별 틀 말하기 한 판(toeicFrameDrills, 말한 문항≥1 — toeic.md §20-9, 못 읽으면 이 기록만 빼고 계산).
 * 세 트랙(은우·일본어·영어)은 **오늘의 복습**(reviewSchedules — 복습 1개 이상 끝낸 날, SPEC §23-9)도 각자 센다(영역 = 트랙, 못 읽으면 복습만 빼고).
 * 일본어·운동·영어는 각자 계산하고(`appa`·`appaEnglish` — 호환·라벨용으로 그대로 낸다), 헤드라인은 2026-10-08부터 일본어+영어를
 *   **하나의 📚 어학 트랙**(`appaLanguage` — 두 트랙의 날짜를 합집합으로, 둘 중 하나만 해도 그날이 켜진다, SPEC §17-10)으로 보인다.
 *   운동은 여전히 따로다. 수학·읽음·대화·생성·발화 포인트는 제외.
 * 2026-10-09 사용자 결정(아빠 스트릭 하나로): 헤드라인·보드·가족·알림의 아빠는 **사람 하나**(`appaPerson` — appaPersonV2).
 *   APPA_BOTH_FROM(2026-10-10)부터는 어학·운동 **둘 다** 해야 켜지고, 그 전 날짜는 옛 규칙(둘 중 하나) 그대로다.
 *   `appaLanguage`·`appaWorkout`은 호환용으로 계속 낸다(화면은 칸으로 그리지 않는다). 배지는 아빠 하나(`appa`).
 * 새 레코드 없이 기존 기록에서 파생(§17-5) — 전체를 읽어 메모리에서 접는다(복합 인덱스 회피).
 * 2026-11-30(§17-12): `recent` — 최근 7일 칸·날짜별 이유·어제 한 줄. 판정은 그대로, 한 판을 모으는 자리(createRunTally)에서 종류별 개수를
 *   같이 모아 설명만 더한다(추가 읽기 없음). 상세 조립이 던지면 `recent`만 빠진다.
 * 2026-12-03(§28-4): 🗽 매일 영어회화 끝낸 회차(enTalkSessions — replay 포함, isFullEnTalkSession)가 그 사람 트랙의 한 판이다 —
 *   아빠 📚 어학 · 엄마 생활영어 · 은우 트랙, 종류 이름 `영어회화`(같은 tally 자리 — 종류별 합 = runs), 오늘 라벨 `영어회화 · Day n`.
 *   엄마는 블록이 없어도 영어회화 회차가 있으면 트랙이 생기고, 엄마 콘텐츠 읽기가 실패해도 영어회화 한 판은 남는다(§28-11 7).
 *   못 읽으면 영어회화만 빼고 계산하고 세 사람 known을 false로.
 * 2026-12-03(§28-1·§28-11 7): 🛒 마켓 진도의 입력(`computeStreakAssembly().market`)도 여기서 낸다 — 스트릭 조립이 만든 tally kinds의
 *   부분집합과 그 종류의 known만(재판정 없음). v2가 던지면 전부 null(known:false).
 * 캐시 헤더·PIN 게이트는 라우트(app/api/streak/route.ts) 몫.
 */

import "server-only";
import { kstDateString } from "@/lib/kst";
import { computeStreak, computeStreakFromDays, streakDays, type StreakSession } from "@/lib/streak";
import type { PersonStreak, StreakResponse } from "@/lib/streak-contract";
import type {
  JaSpeakingAttemptRecord,
  StudyStore,
  TalkSessionRecord,
  ToeicAttemptRecord,
  ToeicFrameDrillSessionRecord,
  ToeicQuizRecord,
  WorkoutCycleRecord,
} from "@/lib/store";
import type { MomLessonRecord, MomTestRecord } from "@/lib/mom-contract";
import { isFullMomTest, momStreakWeekKo } from "@/lib/mom-plan";
import { isCountedTalkSession, talkStreakLabel, talkStreakSessions } from "@/lib/talk-streak";
import { TOEIC_GUIDE_PART_TO_MOCK_PART, isToeicGuidePart } from "@/lib/toeic-guide";
import { toeicMockPartLabelKo } from "@/lib/toeic-mock-contract";
import { TOEIC_MOCK_PARTS, type ToeicMockPart } from "@/lib/toeic-mock";
import { TOEIC_TEMPLATE_BANK_MODE_LABELS_KO, isToeicTemplateBankMode } from "@/lib/toeic-quiz";
import {
  isCountedToeicAttempt,
  toeicAttemptStreakLabel,
  toeicFrameDrillStreakLabel,
  toeicQuizStreakLabel,
  toeicStreakSessions,
  type ToeicQuizLabelNames,
} from "@/lib/toeic-streak";
import { isWorkoutRestLabel, workoutCyclesOf, workoutDoneDayLabels, workoutKeptDayLabels, workoutKeptDays, workoutStreakTodayLabel } from "@/lib/workout";
import { REVIEW_AREA_OWNER, reviewDays, reviewFullDays, reviewItemKey, reviewPersonOf, reviewStreakSessions, reviewTodayLabel, type ReviewArea, type ReviewScheduleRecord } from "@/lib/review-schedule";
import { enWordKey } from "@/lib/review-sources";
import { APPA_BOTH_FROM, STREAK_V2_FROM, appaRepairHintOf, badgesOf, kstWeekDays, repairHintText, weekCells, type WeekCell } from "@/lib/streak-v2";
import { buildRecentPerson, createRunTally, recentDays, type RunTally } from "@/lib/streak-recent";
import { addDays, addRuns, isFullAttempt, isFullFrameDrill, isFullMomLessonRecord, isFullQuiz, isFullTalk } from "@/lib/streak-v2-sources";
import { appaPersonV2, appaTodayLabel, familyV2, personV2, trackV2, type PersonV2, type TrackInput } from "@/lib/streak-v2-assemble";
import { isCountedJaSpeakingAttempt, jaSpeakingStreakLabel, jaSpeakingStreakSessions } from "@/lib/ja-speaking-streak";
import { isFullJaDailySession, jaDailyFullRunsOn, jaDailyStreakLabel, jaDailyStreakSessions } from "@/lib/ja-daily-streak";
import type { JaDailySessionRecord } from "@/lib/ja-daily-contract";
import type { EnTalkSessionRecord } from "@/lib/en-talk-contract";
import { EN_TALK_KIND_LABEL, enTalkFullRunsOn, enTalkOfPerson, enTalkProgressDays, enTalkStreakLabel, isFullEnTalkSession } from "@/lib/en-talk-streak";
import type { MarketCourseId } from "@/lib/streak-market";
import type { Person } from "@/lib/person-area";
import { PERSONS, recordsOfPerson } from "@/lib/person-scope";

/** 오늘(KST) 실제로 답한 세션만, 최신 먼저. */
function todaysAnswered<T extends StreakSession>(sessions: T[], today: string): T[] {
  return sessions
    .filter((s) => kstDateString(s.startedAt) === today && s.items.some((i) => i.answered === true))
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
}

/** 연습 응시 라벨의 유형 이름(긴 이름 — toeicMockPartLabelKo 단일 정의처). 다섯 파트 밖이면 null(→ 모의고사 라벨) */
const TOEIC_DRILL_PART_KO = (part: string): string | null =>
  (TOEIC_MOCK_PARTS as readonly string[]).includes(part) ? toeicMockPartLabelKo(part as ToeicMockPart) : null;

/**
 * 영어 트랙 라벨 이름표(docs/harness/toeic.md §12-9) — 틀 모드 이름·공략 유형 이름(긴 이름)은 단일 정의처(lib/toeic-quiz·
 * lib/toeic-mock-contract)에서 가져온다. 틀 테스트·틀 시험(2026-10-02 — 틀 모드 다섯, §12-13-2)은 `템플릿 훈련 · {모드}`, 공략 표현 시험은
 * `공략 표현 · {유형}`(그 시험 화면은 닫았지만 지난 기록이 가장 늦은 세션일 수 있어 라벨은 그대로 둔다).
 */
const TOEIC_LABEL_NAMES: ToeicQuizLabelNames = {
  templateModeKo: (mode) => (isToeicTemplateBankMode(mode) ? TOEIC_TEMPLATE_BANK_MODE_LABELS_KO[mode] : null),
  guidePartKo: (part) => (isToeicGuidePart(part) ? toeicMockPartLabelKo(TOEIC_GUIDE_PART_TO_MOCK_PART[part]) : null),
};

/** 운동·영어 트랙 중립값 — 그 트랙 계산이 실패해도 헤드라인 전체(은우·일본어)는 살린다 */
const NEUTRAL_STREAK: PersonStreak = { info: { current: 0, doneToday: false, lastDate: null, best: 0 }, todayLabel: null };

/**
 * 🛒 마켓 진도 입력(§28-1·§28-11 4·7) — 스트릭 조립이 이미 만든 판정에서만 읽는다.
 * - `days[course]` = 그 래퍼 코스 대상 사람의 한 판 ≥ 1인 날(tally kinds 부분집합 · 운동은 부상 휴식만 한 날 제외). null = 모름.
 * - `enTalkBySubscription` = 구독 id → replay 아닌 끝낸 회차의 KST 날짜(isFullEnTalkSession — 🔥와 같은 판정 함수). null = 모름.
 */
export interface MarketDaySource {
  /**
   * `person`·`days` = 영역 주인의 한 판 날짜(§28 그대로). `byPerson` = 주인 아닌 사람의 한 판 날짜(§29-4 — 사람 경로가 열린 래퍼 코스만,
   * 그 사람의 같은 종류 부분집합). byPerson에 없는 사람은 대상 밖(빈 집합).
   */
  days: Record<Exclude<MarketCourseId, "en-talk">, { person: Person; days: Set<string> | null; byPerson?: Partial<Record<Person, Set<string> | null>> }>;
  enTalkBySubscription: Map<string, Set<string>> | null;
  /** 운동 코스 연속에서 건너뛸 날(부상 휴식 — 세지도 끊지도 않는다, §28-11 8·11). 모르면 null — 영역 주인(아빠) */
  workoutSkipDays: Set<string> | null;
  /** 주인 아닌 사람의 운동 코스 건너뛸 날(그 사람 부상 휴식) */
  workoutSkipByPerson?: Partial<Record<Person, Set<string> | null>>;
}

/** 종류 맵 부분집합의 한 판 날짜(그날 개수 ≥ 1) */
function kindDays(kinds: ReadonlyMap<string, ReadonlyMap<string, number>>, labels: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const l of labels) for (const [d, n] of kinds.get(l) ?? []) if (n >= 1) out.add(d);
  return out;
}

export async function computeStreakResponse(store: StudyStore, today: string): Promise<StreakResponse> {
  return (await computeStreakAssembly(store, today)).body;
}

/** /api/streak 응답 + 🛒 마켓 진도 입력(같은 읽기·같은 판정 한 번) */
export async function computeStreakAssembly(store: StudyStore, today: string): Promise<{ body: StreakResponse; market: MarketDaySource }> {

  const [vocabAll, jaVocab, jaKanji, workoutCyclesAll, toeicQuizzes, toeicAttempts, talkSessionsAll, toeicFrameDrills, reviewSchedules, momHasContent, momLessonsAll, momTestsAll, jaSpeakingAttempts, jaDailySessions, enTalkSessions, enBooks] = await Promise.all([
    store.listAllVocabQuizzes(),
    store.listAllJaQuizzes(),
    store.listJaKanjiQuizzes(),
    // 운동 기록을 못 읽어도 시험 스트릭은 보여야 한다 — 실패는 null로 받아 아래에서 운동 트랙만 중립값으로
    store.listWorkoutCycles().catch((err: unknown): WorkoutCycleRecord[] | null => {
      console.error("[streak] 운동 사이클을 읽지 못했다 — 운동 트랙만 중립값으로 보낸다", err);
      return null;
    }),
    // 영어(토익) 트랙도 같은 규약 — 못 읽으면 이 트랙만 중립값(새 컬렉션이라 권한·색인 문제가 다른 트랙을 죽이지 않게)
    store.listAllToeicQuizzes().catch((err: unknown): ToeicQuizRecord[] | null => {
      console.error("[streak] 토익 표현 시험을 읽지 못했다 — 영어 트랙만 중립값으로 보낸다", err);
      return null;
    }),
    store.listAllToeicAttempts().catch((err: unknown): ToeicAttemptRecord[] | null => {
      console.error("[streak] 토익 모의고사 응시를 읽지 못했다 — 영어 트랙만 중립값으로 보낸다", err);
      return null;
    }),
    // 은우 자유대화(§17-9) — 못 읽으면 은우 트랙은 **단어장 시험만으로** 계산한다(새 컬렉션의 읽기 실패가 은우 트랙 전체를 죽이지 않게)
    store.listAllTalkSessions().catch((err: unknown): TalkSessionRecord[] | null => {
      console.error("[streak] 자유대화 기록을 읽지 못했다 — 은우 트랙은 단어장 시험만으로 계산한다", err);
      return null;
    }),
    // 소재별 틀 말하기(toeic.md §20-9) — 못 읽으면 영어 트랙은 표현 시험·응시만으로(새 컬렉션의 읽기 실패가 트랙 전체를 죽이지 않게)
    store.listToeicFrameDrillSessions().catch((err: unknown): ToeicFrameDrillSessionRecord[] | null => {
      console.error("[streak] 틀 말하기 기록을 읽지 못했다 — 영어 트랙은 표현 시험·응시만으로 계산한다", err);
      return null;
    }),
    // 📅 오늘의 복습(SPEC §23-9) — 복습 1개 이상 끝낸 날을 각 영역 트랙에 센다. 못 읽으면 복습만 빼고 계산한다
    store.listReviewSchedules().catch((err: unknown): ReviewScheduleRecord[] | null => {
      console.error("[streak] 복습 일정을 읽지 못했다 — 복습만 빼고 계산한다", err);
      return null;
    }),
    // 👩 엄마의 생활영어(엄마 설계 §7) — 셋 중 하나라도 못 읽으면 엄마만 null(다른 사람·라우트는 그대로 200)
    // 영역을 열었는지만 본다(블록 전체를 읽지 않는다 — /api/streak은 모든 화면 머리·가족 보드·30분 알림 틱마다 돈다)
    store.hasMomContent().catch((err: unknown): boolean | null => {
      console.error("[streak] 엄마 자료 존재를 확인하지 못했다 — 엄마 트랙만 뺀다", err);
      return null;
    }),
    store.listMomLessons().catch((err: unknown): MomLessonRecord[] | null => {
      console.error("[streak] 엄마 레슨 기록을 읽지 못했다 — 엄마 트랙만 뺀다", err);
      return null;
    }),
    store.listMomTests().catch((err: unknown): MomTestRecord[] | null => {
      console.error("[streak] 엄마 주간 테스트를 읽지 못했다 — 엄마 트랙만 뺀다", err);
      return null;
    }),
    // 🎙️ 일본어 말하기 모의고사(japanese.md §15-11-2) — 못 읽으면 일본어 트랙은 그것만 빼고 계산한다(새 컬렉션의 읽기 실패가 트랙 전체를 죽이지 않게)
    store.listAllJaSpeakingAttempts().catch((err: unknown): JaSpeakingAttemptRecord[] | null => {
      console.error("[streak] 일본어 말하기 모의고사 응시를 읽지 못했다 — 일본어 트랙은 그것만 빼고 계산한다", err);
      return null;
    }),
    // 🗓️ 오늘의 일본어(ja-daily 설계 §7) — 못 읽으면 일본어 트랙은 그것만 빼고 계산한다(새 컬렉션의 읽기 실패가 트랙 전체를 죽이지 않게)
    store.listJaDailySessions().catch((err: unknown): JaDailySessionRecord[] | null => {
      console.error("[streak] 오늘의 일본어 회차를 읽지 못했다 — 일본어 트랙은 그것만 빼고 계산한다", err);
      return null;
    }),
    // 🗽 매일 영어회화(§28-4) — 못 읽으면 세 트랙 모두 영어회화만 빼고 계산한다(새 컬렉션의 읽기 실패가 트랙 전체를 죽이지 않게)
    store.listEnTalkSessions().catch((err: unknown): EnTalkSessionRecord[] | null => {
      console.error("[streak] 영어회화 회차를 읽지 못했다 — 영어회화만 빼고 계산한다", err);
      return null;
    }),
    // 영어 복습의 "차례 온 것 전부"를 셀 때 출처가 남은 단어만(SPEC §29-9 11 — 지워진 단어장의 단어는 큐에 다시 안 나온다).
    // 못 읽으면 null → 지금처럼 전부 센다(트랙을 죽이지 않는다). 대신 영어 복습이 판정에 들어가는 세 사람 known·마켓 은우 영어는 모름(QA P3·Codex 5)
    Promise.resolve()
      .then(() => store.listVocabBooks())
      .catch((err: unknown): null => {
        console.error("[streak] 단어장을 읽지 못했다 — 영어 복습 차례는 출처 확인 없이 센다", err);
        return null;
      }),
  ]);
  // ── 은우 영어 사람별(SPEC §29-9) — 주인(은우) 판정은 은우 기록만(person 없는 기록 = 은우 → 지금 데이터에서 HEAD와 바이트 동일) ──
  const vocab = recordsOfPerson(vocabAll, "eunwoo-english", "eunwoo");
  const talkSessions = talkSessionsAll ? recordsOfPerson(talkSessionsAll, "eunwoo-english", "eunwoo") : null;
  /** 단어장에 남아 있는 영어 복습 항목 키 — null = 모름(전부 센다) */
  const enLiveKeys: ReadonlySet<string> | null = enBooks
    ? new Set(enBooks.flatMap((b) => (Array.isArray(b.entries) ? b.entries : []).map((e) => reviewItemKey("en-word", enWordKey(String(e?.word ?? ""))))))
    : null;
  /** 영역별 복습 출처 확인 집합 — 지금은 영어만(다른 영역은 null = 지금처럼) */
  const liveKeysOf = (area: ReviewArea): ReadonlySet<string> | null => (area === "english" ? enLiveKeys : null);
  /** 단어장(영어 복습 출처)을 읽었나 — 못 읽으면 지워진 단어장의 차례까지 세어 날짜가 적게 보일 수 있다 → known false */
  const enBooksKnown = enBooks !== null;
  // ── 사람별 기록(SPEC §29-8) — 아래 기존 판정은 **영역 주인의 기록만** 본다(person 없는 기록 = 주인 → 지금 데이터에서 HEAD와 바이트 동일).
  // 주인 아닌 사람의 기록은 그 사람 트랙에 종류를 **덧붙인다**(그 사람 기록이 있을 때만 — 없으면 종류 자체를 만들지 않는다).
  const workoutCycles = workoutCyclesAll ? workoutCyclesOf(workoutCyclesAll, "appa") : null;
  const momLessons = momLessonsAll ? recordsOfPerson(momLessonsAll, "mom", "mama") : null;
  const momTests = momTestsAll ? recordsOfPerson(momTestsAll, "mom", "mama") : null;
  const jaDailyAll = jaDailySessions ?? [];
  /** 영역 주인이 아닌 사람의 영역 기록(오늘의 일본어·생활영어·운동·그 영역 복습) — 주인 칸은 비운다(주인 기록은 기존 판정이 센다) */
  const extrasOf = (p: Person) => {
    const cycles = p === "appa" ? [] : workoutCyclesOf(workoutCyclesAll ?? [], p);
    let gymDone = new Map<string, string>();
    try {
      gymDone = workoutDoneDayLabels(cycles, today);
    } catch (err) {
      console.error(`[streak] ${p} 운동 한 판 판정 실패 — 그것만 빼고 계산한다`, err);
    }
    return {
      daily: p === "appa" ? [] : recordsOfPerson(jaDailyAll, "ja-daily", p),
      jaReviews: p === "appa" ? [] : (reviewSchedules ?? []).filter((r) => r.area === "japanese" && reviewPersonOf(r) === p),
      lessons: p === "mama" ? [] : recordsOfPerson(momLessonsAll ?? [], "mom", p),
      tests: p === "mama" ? [] : recordsOfPerson(momTestsAll ?? [], "mom", p),
      momReviews: p === "mama" ? [] : (reviewSchedules ?? []).filter((r) => r.area === "mom" && reviewPersonOf(r) === p),
      // 은우 영어(§29-9) — 그 사람의 단어장 시험·자유대화·영어 복습(주인 은우 칸은 비운다 — 기존 판정이 센다)
      vocab: p === "eunwoo" ? [] : recordsOfPerson(vocabAll, "eunwoo-english", p),
      talks: p === "eunwoo" ? [] : recordsOfPerson(talkSessionsAll ?? [], "eunwoo-english", p),
      enReviews: p === "eunwoo" ? [] : (reviewSchedules ?? []).filter((r) => r.area === "english" && reviewPersonOf(r) === p),
      cycles,
      gymDone,
    };
  };
  type PersonExtras = ReturnType<typeof extrasOf>;
  const extras = Object.fromEntries(PERSONS.map((p) => [p, extrasOf(p)])) as Record<Person, PersonExtras>;
  const hasExtras = (x: PersonExtras) =>
    x.daily.length > 0 || x.jaReviews.length > 0 || x.lessons.length > 0 || x.tests.length > 0 || x.momReviews.length > 0 || x.vocab.length > 0 || x.talks.length > 0 || x.enReviews.length > 0 || x.gymDone.size > 0;
  // 🗽 사람별 영어회화 회차(replay 포함 — 한 판 판정은 isFullEnTalkSession 하나)
  const enTalkAll = enTalkSessions ?? [];
  const enTalkKnown = enTalkSessions !== null;
  const eTalk = enTalkOfPerson(enTalkAll, "eunwoo");
  const aTalk = enTalkOfPerson(enTalkAll, "appa");
  const mTalk = enTalkOfPerson(enTalkAll, "mama");
  /** 영어회화 한 판 — tally 한 자리(종류 `영어회화`). 기록이 없으면 그 종류는 빈 맵이라 설명·판정이 그대로다 */
  const addEnTalk = (tally: RunTally, recs: readonly EnTalkSessionRecord[]) =>
    tally.add(EN_TALK_KIND_LABEL, (m) => addRuns(m, recs.filter(isFullEnTalkSession).map((r) => r.startedAt)), (m) => addRuns(m, recs.filter((r) => !isFullEnTalkSession(r)).map((r) => r.startedAt)));
  /**
   * 주인 아닌 사람의 영역 기록을 그 사람 tally 끝에 덧붙인다(§29-3·§29-8 6·7) — 기록이 있는 종류만(빈 종류를 만들지 않아 지금 데이터의 설명이 그대로다).
   * 운동은 실제로 운동한 날만(세트 기록·재측정 — workoutDoneDayLabels). 종류별 합 = runs 불변식은 tally가 지킨다.
   */
  const addExtras = (tally: RunTally, x: PersonExtras) => {
    if (x.daily.length > 0) tally.add("오늘의 일본어", (m) => addRuns(m, x.daily.filter(isFullJaDailySession).map((r) => r.startedAt)), (m) => addRuns(m, x.daily.filter((r) => !isFullJaDailySession(r)).map((r) => r.startedAt)));
    if (x.jaReviews.length > 0) addReview(tally, "일본어 복습", x.jaReviews);
    if (x.lessons.length > 0) tally.add("레슨", (m) => addRuns(m, x.lessons.filter(isFullMomLessonRecord).map((l) => l.startedAt)), (m) => addRuns(m, x.lessons.filter((l) => !isFullMomLessonRecord(l)).map((l) => l.startedAt)));
    if (x.tests.length > 0) tally.add("주간 테스트", (m) => addRuns(m, x.tests.filter(isFullMomTest).map((t) => t.startedAt)), (m) => addRuns(m, x.tests.filter((t) => !isFullMomTest(t)).map((t) => t.startedAt)));
    if (x.momReviews.length > 0) addReview(tally, "생활영어 복습", x.momReviews);
    // 은우 영어(§29-9 6) — 단어장 시험·자유대화 한 판은 v2 판정 그대로(isFullQuiz · isFullTalk = 그 사람 발화 ≥ 3), 영어 복습은 출처가 남은 단어만 차례로
    if (x.vocab.length > 0) tally.add("단어장 시험", (m) => addRuns(m, x.vocab.filter(isFullQuiz).map((q) => q.startedAt)), (m) => addRuns(m, x.vocab.filter((q) => !isFullQuiz(q)).map((q) => q.startedAt)));
    if (x.talks.length > 0) tally.add("자유대화", (m) => addRuns(m, x.talks.filter(isFullTalk).map((t) => t.startedAt)), (m) => addRuns(m, x.talks.filter((t) => !isFullTalk(t)).map((t) => t.startedAt)));
    if (x.enReviews.length > 0) addReview(tally, "영어 복습", x.enReviews, enLiveKeys);
    if (x.gymDone.size > 0) tally.add("운동", (m) => addDays(m, [...x.gymDone.keys()]));
  };
  /** 덧붙인 기록 중 오늘 가장 늦게 끝낸 것의 라벨(그 트랙에 오늘 다른 라벨이 없을 때만 쓴다) */
  const extrasTodayLabel = (x: PersonExtras): string | null => {
    const daily = jaDailyFullRunsOn(x.daily, today)[0];
    const sameDay = <T extends { startedAt: string }>(xs: readonly T[]) =>
      xs.filter((r) => kstDateString(r.startedAt) === today).sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))[0];
    const lesson = sameDay(x.lessons.filter(isFullMomLessonRecord));
    const test = sameDay(x.tests.filter(isFullMomTest));
    const quiz = sameDay(x.vocab.filter(isFullQuiz));
    const talk = sameDay(x.talks.filter(isFullTalk));
    const cands: { at: string; label: string }[] = [];
    if (quiz) cands.push({ at: quiz.startedAt, label: "영어 단어장" });
    if (talk) cands.push({ at: talk.startedAt, label: talkStreakLabel(talk) }); // 이미 "자유대화 · {주제}"
    if (daily) cands.push({ at: daily.startedAt, label: jaDailyStreakLabel(daily) }); // 이미 "오늘의 일본어 · Day n"(접두 중복 금지)
    if (lesson) cands.push({ at: lesson.startedAt, label: "생활영어 · 레슨" });
    if (test) cands.push({ at: test.startedAt, label: `생활영어 · 주간 테스트 · ${momStreakWeekKo(test.week)}` });
    cands.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    if (cands[0]) return cands[0].label;
    const gym = x.gymDone.get(today);
    if (gym) return `운동 · ${gym}`;
    return null;
  };
  /** 오늘 가장 늦게 시작한 영어회화 한 판 */
  const talkToday = (recs: readonly EnTalkSessionRecord[]) => enTalkFullRunsOn(recs, today)[0];
  // 영역별로 가른다(트랙 분리 — 은우 영어 복습은 은우 트랙, 일본어 복습은 일본어 트랙, 토익 복습은 영어 트랙)
  // 영역 주인의 복습만(§29-8 4 — 다른 사람 복습은 extras가 그 사람 트랙에)
  const reviewsOf = (area: ReviewArea) => (reviewSchedules ?? []).filter((r) => r.area === area && reviewPersonOf(r) === REVIEW_AREA_OWNER[area]);
  /** 복습 한 판 — 그날 +1. 복습은 했지만 한 판이 아닌 날은 "시작만 한 것"(§17-12) */
  const addReview = (tally: RunTally, label: string, schedules: readonly ReviewScheduleRecord[], liveKeys: ReadonlySet<string> | null = null) => {
    const full = reviewFullDays(schedules, liveKeys);
    tally.add(label, (m) => addDays(m, full), (m) => addDays(m, [...reviewDays(schedules)].filter((d) => !full.has(d))));
  };

  // ── 은우: 영어 단어 시험 + 자유대화(은우 발화 ≥ 1 = 답한 문항, 같은 연속 판정 코어 — §17-9) ──
  // 아빠 트랙(일본어·영어·운동) 기록은 여기 섞지 않는다. 대화를 못 읽었으면 talks = [](단어장 시험만).
  const talks = talkSessions ?? [];
  const eunwoo: PersonStreak = { info: computeStreak([...vocab, ...talkStreakSessions(talks), ...reviewStreakSessions(reviewsOf("english"))], today), todayLabel: null };
  // todayLabel = 오늘 한 것 중 **가장 늦게 시작한 것**(같은 시각이면 단어장 시험)
  const eToday = todaysAnswered(vocab, today)[0];
  const tToday = talks
    .filter((t) => kstDateString(t.startedAt) === today && isCountedTalkSession(t))
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))[0];
  // 🗽 영어회화가 오늘 가장 늦게 시작한 것이면 그 라벨(같은 시각이면 단어장·자유대화 먼저 — 기존 라벨 우선)
  const etToday = talkToday(eTalk);
  if (etToday && (!eToday || etToday.startedAt > eToday.startedAt) && (!tToday || etToday.startedAt > tToday.startedAt)) {
    eunwoo.todayLabel = enTalkStreakLabel(etToday);
  } else if (tToday && (!eToday || tToday.startedAt > eToday.startedAt)) {
    eunwoo.todayLabel = talkStreakLabel(tToday);
  } else if (eToday) {
    const book = await store.getVocabBook(eToday.bookId);
    const label = book?.dayLabel ?? book?.titleKo ?? null;
    eunwoo.todayLabel = label ? `영어 단어장 · ${label}` : "영어 단어장";
  }

  // ── 아빠 · 일본어: 일본어 단어 시험 + 한자 시험(두 컬렉션을 한 스트릭으로 접는다) ──
  // 라벨은 짧게 — 헤드라인이 "🗾 일본어"를 앞에 붙인다(§17-7).
  // 🎙️ 말하기 모의고사(§15-11-2) — 녹음된 문항 = 답한 문항(못 읽었으면 jaSpeak = [] — 그것만 빼고)
  const jaSpeak = jaSpeakingAttempts ?? [];
  // 🗓️ 오늘의 일본어 회차(ja-daily 설계 §7) — 끝낸 회차(replay 포함). 못 읽었으면 jaDaily = []
  const jaDaily = recordsOfPerson(jaDailyAll, "ja-daily", "appa"); // 영역 주인(아빠) 회차만 — 다른 사람 회차는 extras(§29-8)
  const jaSessions: StreakSession[] = [...jaVocab, ...jaKanji, ...reviewStreakSessions(reviewsOf("japanese")), ...jaSpeakingStreakSessions(jaSpeak), ...jaDailyStreakSessions(jaDaily)];
  const appa: PersonStreak = { info: computeStreak(jaSessions, today), todayLabel: null };
  const aVocab = todaysAnswered(jaVocab, today)[0];
  const aKanji = todaysAnswered(jaKanji, today)[0];
  const aSpeak = jaSpeak
    .filter((a) => kstDateString(a.startedAt) === today && isCountedJaSpeakingAttempt(a))
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))[0];
  const aDaily = jaDailyFullRunsOn(jaDaily, today)[0];
  // 넷 중 가장 늦게 시작한 것이 라벨(같은 시각이면 단어장 → 한자 → 말하기 → 오늘의 일본어)
  const speakLater = !!aSpeak && (!aVocab || aSpeak.startedAt > aVocab.startedAt) && (!aKanji || aSpeak.startedAt > aKanji.startedAt);
  const dailyLater =
    !!aDaily && (!aVocab || aDaily.startedAt > aVocab.startedAt) && (!aKanji || aDaily.startedAt > aKanji.startedAt) && (!aSpeak || aDaily.startedAt > aSpeak.startedAt);
  if (dailyLater) {
    appa.todayLabel = jaDailyStreakLabel(aDaily);
  } else if (speakLater) {
    appa.todayLabel = jaSpeakingStreakLabel(await store.getJaSpeakingMock(aSpeak.mockId).catch(() => null));
  } else if (aVocab && (!aKanji || aVocab.startedAt >= aKanji.startedAt)) {
    const book = await store.getJaVocabBook(aVocab.bookId);
    appa.todayLabel = book ? `단어장 · ${book.titleKo}` : "단어장";
  } else if (aKanji) {
    appa.todayLabel = "한자 시험";
  }
  /** 오늘 일본어 기록 중 가장 늦게 시작한 시각(어학 트랙 라벨 고르기용 — 복습만 했으면 null) */
  const jaLatestToday = [aVocab?.startedAt, aKanji?.startedAt, aSpeak?.startedAt, aDaily?.startedAt].filter((t): t is string => !!t).sort().pop() ?? null;

  // ── 아빠 · 운동: 루틴을 지킨 날(엔진이 휴식 슬롯까지 접는다) → 시험과 같은 연속 판정 코어 ──
  let appaWorkout: PersonStreak = NEUTRAL_STREAK;
  if (workoutCycles) {
    try {
      appaWorkout = {
        info: computeStreakFromDays(workoutKeptDays(workoutCycles, today), today),
        todayLabel: workoutStreakTodayLabel(workoutCycles, today),
      };
    } catch (err) {
      console.error("[streak] 운동 스트릭 계산 실패 — 운동 트랙만 중립값으로 보낸다", err);
    }
  }

  // ── 아빠 · 영어(토익스피킹): 표현 시험(답한 문항≥1) + 모의고사 응시(녹음된 문항≥1) → 같은 연속 판정 코어 ──
  // 은우 영어(vocabQuizzes)와 컬렉션부터 다르다(§0-1) — 은우 트랙에 섞이지 않는다. 라벨은 짧게(헤드라인이 "🎙️ 영어"를 붙인다).
  let appaEnglish: PersonStreak = NEUTRAL_STREAK;
  /** 영어 트랙의 세션(어학 트랙 합집합용). 토익 기록을 못 읽으면 토익 복습만 남긴다(복습 일정은 따로 읽었다) */
  let enSessions: StreakSession[] = reviewStreakSessions(reviewsOf("toeic"));
  let enLatestToday: string | null = null;
  /** 토익 계산이 던져 아래에서 토익 날짜를 뺐다 — 아빠 기록을 다 안다고 말하지 않는다(§17-12 known) */
  let enFailed = false;
  if (toeicQuizzes && toeicAttempts) {
    try {
      const frameDrills = toeicFrameDrills ?? [];
      const toeicSessions: StreakSession[] = [...toeicStreakSessions(toeicQuizzes, toeicAttempts, frameDrills), ...reviewStreakSessions(reviewsOf("toeic"))];
      appaEnglish = { info: computeStreak(toeicSessions, today), todayLabel: null };
      enSessions = toeicSessions;
      const tQuiz = todaysAnswered(toeicQuizzes, today)[0];
      const tAttempt = toeicAttempts
        .filter((a) => kstDateString(a.startedAt) === today && isCountedToeicAttempt(a))
        .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))[0];
      // 틀 말하기 한 판(말한 문항 ≥ 1) — 셋 중 가장 늦게 시작한 것이 라벨(같은 시각이면 표현 시험·응시 먼저)
      const tFrame = frameDrills
        .filter((d) => kstDateString(d.startedAt) === today && d.items.some((it) => it.outcome === "spoken"))
        .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))[0];
      enLatestToday = [tQuiz?.startedAt, tAttempt?.startedAt, tFrame?.startedAt].filter((t): t is string => !!t).sort().pop() ?? null;
      if (tFrame && (!tQuiz || tFrame.startedAt > tQuiz.startedAt) && (!tAttempt || tFrame.startedAt > tAttempt.startedAt)) {
        appaEnglish.todayLabel = toeicFrameDrillStreakLabel(tFrame, TOEIC_LABEL_NAMES.guidePartKo);
      } else if (tQuiz && (!tAttempt || tQuiz.startedAt >= tAttempt.startedAt)) {
        // 라벨만 가른다(§12-9) — 틀 테스트 `템플릿 훈련 · {모드}` / 공략 표현 시험 `공략 표현 · {유형}` / 그 밖 `표현집 · {세트}`
        const set = await store.getToeicSet(tQuiz.setId);
        appaEnglish.todayLabel = toeicQuizStreakLabel(tQuiz, set, TOEIC_LABEL_NAMES);
      } else if (tAttempt) {
        // 한 문제 연습이면 `공략 연습 · {유형}`, 모의고사면 `모의고사 · {제목}`(§12-9)
        const mock = await store.getToeicMock(tAttempt.mockId);
        appaEnglish.todayLabel = toeicAttemptStreakLabel(mock, TOEIC_DRILL_PART_KO);
      }
    } catch (err) {
      console.error("[streak] 영어 스트릭 계산 실패 — 영어 트랙만 중립값으로 보낸다", err);
      enFailed = true;
      appaEnglish = NEUTRAL_STREAK;
      enSessions = reviewStreakSessions(reviewsOf("toeic"));
      enLatestToday = null;
    }
  }

  // 오늘의 복습 라벨(§23-9) — 그 트랙에 오늘 다른 기록이 없을 때만 `오늘의 복습 · n개`(다른 기록이 있으면 그 라벨이 먼저)
  if (eunwoo.todayLabel === null) eunwoo.todayLabel = reviewTodayLabel(reviewsOf("english"), today);
  if (eunwoo.todayLabel === null) eunwoo.todayLabel = extrasTodayLabel(extras.eunwoo);
  if (appa.todayLabel === null) appa.todayLabel = reviewTodayLabel(reviewsOf("japanese"), today);
  if (appaEnglish !== NEUTRAL_STREAK && appaEnglish.todayLabel === null) appaEnglish.todayLabel = reviewTodayLabel(reviewsOf("toeic"), today);

  // ── 아빠 · 📚 어학(SPEC §17-10, 2026-10-08): 일본어 + 영어 날짜의 합집합 → 둘 중 하나만 해도 그날이 켜진다 ──
  // 라벨 = 오늘 한 것 중 가장 늦게 시작한 쪽에 "일본어 · "/"영어 · "를 붙인다(시각을 모르는 복습뿐이면 기록 있는 쪽 → 일본어 먼저).
  /** 어학 날짜(일본어 ∪ 영어) — 옛 규칙 어학 트랙·v2 어학 legacy·v2 실패 시 아빠 사람이 같이 쓴다 */
  const langDays = new Set([...streakDays(jaSessions), ...streakDays(enSessions)]);
  const appaLanguage: PersonStreak = {
    info: computeStreakFromDays(langDays, today),
    todayLabel: null,
  };
  const jaLabel = appa.todayLabel ? `일본어 · ${appa.todayLabel}` : null;
  const enLabel = appaEnglish.todayLabel ? `영어 · ${appaEnglish.todayLabel}` : null;
  if (jaLabel && enLabel) {
    const enLater = enLatestToday !== null && (jaLatestToday === null || enLatestToday > jaLatestToday);
    appaLanguage.todayLabel = enLater ? enLabel : jaLabel;
  } else {
    appaLanguage.todayLabel = jaLabel ?? enLabel;
  }
  // 🗽 아빠 영어회화가 오늘 가장 늦게 시작한 것이면 `영어회화 · Day n`(시각을 아는 일본어·토익 기록보다 늦을 때, 또는 다른 라벨이 없을 때)
  const atToday = talkToday(aTalk);
  if (atToday && (appaLanguage.todayLabel === null || [jaLatestToday, enLatestToday].every((t) => t === null || atToday.startedAt > t))) {
    appaLanguage.todayLabel = enTalkStreakLabel(atToday);
  }
  if (appaLanguage.todayLabel === null) appaLanguage.todayLabel = extrasTodayLabel(extras.appa);

  // ── 👩 엄마(엄마 설계 §7): legacy 없음(새 영역), runs = 완료 레슨 + 완료 테스트 + mom 복습 한 판 ──
  // 블록이 하나도 없으면(영역을 아직 안 열었음) 엄마는 null — 헤드라인·보드에서 칸이 나타나지 않는다.
  // 레슨 한 판 = 끝냈고 체크 ≥ 1(isFullMomLessonRecord) — 지금 계획과 대조하지 않는다(내용을 다시 가져와도 지난 🔥가 소급해 바뀌지 않게).
  let momT: TrackInput | null = null;
  const momTally = createRunTally(); // 엄마 한 판 — 판정 맵(runs)과 종류별 개수를 같이 모은다(§17-12)
  let momLabel: string | null = null;
  /** 엄마 생활영어 영역 기록(블록·레슨·테스트)을 모두 읽었나 — 마켓 mom-english known(§28-11 7) */
  const momAreaKnown = momHasContent !== null && momLessons !== null && momTests !== null;
  const momArea = momHasContent === true && momLessons !== null && momTests !== null;
  // §28-4: 블록이 없어도(또는 엄마 자료 읽기가 실패해도) 영어회화 회차가 있으면 엄마 트랙이 생긴다
  // §29-8 6: 그 사람 기록(오늘의 일본어·운동·일본어 복습)이 있어도 생긴다 — OR로 덧붙이기만
  if (momArea || mTalk.length > 0 || hasExtras(extras.mama)) {
    try {
      const lessons = momArea ? momLessons : [];
      const tests = momArea ? momTests : [];
      const doneLessons = momArea ? momLessons.filter(isFullMomLessonRecord) : [];
      const doneTests = tests.filter(isFullMomTest);
      if (momArea) {
        momTally.add("레슨", (m) => addRuns(m, doneLessons.map((l) => l.startedAt)), (m) => addRuns(m, lessons.filter((l) => !isFullMomLessonRecord(l)).map((l) => l.startedAt)));
        momTally.add("주간 테스트", (m) => addRuns(m, doneTests.map((t) => t.startedAt)), (m) => addRuns(m, tests.filter((t) => !isFullMomTest(t)).map((t) => t.startedAt)));
        addReview(momTally, "복습", reviewsOf("mom"));
      }
      addEnTalk(momTally, mTalk);
      addExtras(momTally, extras.mama);
      momT = { legacyDays: new Set<string>(), runs: momTally.runs };
      // 라벨 = 오늘 끝낸 레슨·테스트 중 가장 늦게 시작한 것(같은 시각이면 레슨), 둘 다 없으면 오늘의 복습
      const weekKo = momStreakWeekKo; // 실제 복습 주(8·16·…)·가상 복습 주 → "복습 주"
      const lessonWeek = (rec: MomLessonRecord): number | null => {
        const m = /^r?w(\d{1,3})-d[1-4]$/.exec(rec.lessonId);
        return m ? Number(m[1]) : null;
      };
      const latest = <T extends { startedAt: string }>(xs: T[]): T | undefined =>
        xs.filter((x) => kstDateString(x.startedAt) === today).sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))[0];
      const lToday = latest(doneLessons);
      const tToday = latest(doneTests);
      const mtToday = talkToday(mTalk);
      if (mtToday && (!lToday || mtToday.startedAt > lToday.startedAt) && (!tToday || mtToday.startedAt > tToday.startedAt)) {
        momLabel = enTalkStreakLabel(mtToday);
      } else if (lToday && (!tToday || lToday.startedAt >= tToday.startedAt)) {
        const w = lessonWeek(lToday);
        momLabel = w === null ? "레슨" : `레슨 · ${weekKo(w)}`;
      } else if (tToday) {
        momLabel = `주간 테스트 · ${weekKo(tToday.week)}`;
      } else {
        momLabel = momArea ? reviewTodayLabel(reviewsOf("mom"), today) : null;
      }
      if (momLabel === null) momLabel = extrasTodayLabel(extras.mama);
    } catch (err) {
      console.error("[streak] 엄마 트랙 계산 실패 — 엄마만 뺀다", err);
      momT = null;
      momLabel = null;
    }
  }

  // ── 스트릭 v2(가족 스트릭 강화 스펙) — legacy = 기존 세션 배열의 날짜, runs = 적용일부터의 "한 판" 수 ──
  // 카드·만회는 사람 단위로 한 번 정하고(아빠 = appaPersonV2 — APPA_BOTH_FROM부터 어학·운동 둘 다) 트랙 연속에 그대로 적용한다. 헤드라인 info를 v2로 덮는다.
  // `appa`·`appaEnglish`(호환 필드)는 legacy 계산 그대로 둔다 — 헤드라인은 더 이상 읽지 않는다.
  const buildV2 = () => {
    // 한 판을 모으는 자리 — runs(판정)와 종류별 개수(§17-12 설명)를 한 번에. runs는 종류별 합이라 어긋나지 않는다
    const eunwooTally = createRunTally();
    eunwooTally.add("단어장 시험", (m) => addRuns(m, vocab.filter(isFullQuiz).map((q) => q.startedAt)), (m) => addRuns(m, vocab.filter((q) => !isFullQuiz(q)).map((q) => q.startedAt)));
    eunwooTally.add("자유대화", (m) => addRuns(m, talks.filter(isFullTalk).map((t) => t.startedAt)), (m) => addRuns(m, talks.filter((t) => !isFullTalk(t)).map((t) => t.startedAt)));
    addReview(eunwooTally, "복습", reviewsOf("english"), liveKeysOf("english"));
    addEnTalk(eunwooTally, eTalk);
    addExtras(eunwooTally, extras.eunwoo);
    const eunwooT: TrackInput = {
      legacyDays: streakDays([...vocab, ...talkStreakSessions(talks), ...reviewStreakSessions(reviewsOf("english"))]),
      runs: eunwooTally.runs,
    };
    const langTally = createRunTally();
    /** 어학 한 판 판정이 하나라도 던졌다 — 그 트랙을 다 안다고 말하지 않는다(§17-12 unknown) */
    let langFailed = false;
    langTally.add("일본어 단어 시험", (m) => addRuns(m, jaVocab.filter(isFullQuiz).map((q) => q.startedAt)), (m) => addRuns(m, jaVocab.filter((q) => !isFullQuiz(q)).map((q) => q.startedAt)));
    langTally.add("한자 시험", (m) => addRuns(m, jaKanji.filter(isFullQuiz).map((q) => q.startedAt)), (m) => addRuns(m, jaKanji.filter((q) => !isFullQuiz(q)).map((q) => q.startedAt)));
    // 🎙️ 일본어 말하기 한 판 = 토익 응시와 같은 isFullAttempt(끝까지 + 범위 전부 녹음, §15-11-2). 이상한 기록 하나가 라우트를 죽이지 않게 따로 감싼다
    try {
      langTally.add("일본어 말하기", (m) => addRuns(m, jaSpeak.filter(isFullAttempt).map((a) => a.startedAt)), (m) => addRuns(m, jaSpeak.filter((a) => !isFullAttempt(a)).map((a) => a.startedAt)));
    } catch (err) {
      langFailed = true;
      console.error("[streak] v2 일본어 말하기 판정 실패 — 그것만 빼고 계산한다", err);
    }
    // 🗓️ 오늘의 일본어 한 판 = 끝낸 회차(replay 포함) 중 done 칸 ≥ 1(ja-daily 설계 §7). 이상한 기록 하나가 라우트를 죽이지 않게 따로 감싼다
    /** 마켓 ja-daily known — 그 종류의 읽기·판정만(§28-11 7) */
    let dailyFailed = false;
    try {
      langTally.add("오늘의 일본어", (m) => addRuns(m, jaDaily.filter(isFullJaDailySession).map((r) => r.startedAt)), (m) => addRuns(m, jaDaily.filter((r) => !isFullJaDailySession(r)).map((r) => r.startedAt)));
    } catch (err) {
      langFailed = true;
      dailyFailed = true;
      console.error("[streak] v2 오늘의 일본어 판정 실패 — 그것만 빼고 계산한다", err);
    }
    addReview(langTally, "일본어 복습", reviewsOf("japanese"));
    addReview(langTally, "토익 복습", reviewsOf("toeic"));
    // 토익 기록 하나가 이상해도 라우트 전체가 500이 되지 않게 — 토익 한 판만 빼고 계산한다(읽기 실패와 같은 원칙)
    try {
      if (toeicQuizzes) langTally.add("토익 시험", (m) => addRuns(m, toeicQuizzes.filter(isFullQuiz).map((q) => q.startedAt)), (m) => addRuns(m, toeicQuizzes.filter((q) => !isFullQuiz(q)).map((q) => q.startedAt)));
      if (toeicAttempts) langTally.add("토익 모의고사", (m) => addRuns(m, toeicAttempts.filter(isFullAttempt).map((a) => a.startedAt)), (m) => addRuns(m, toeicAttempts.filter((a) => !isFullAttempt(a)).map((a) => a.startedAt)));
      if (toeicFrameDrills) langTally.add("틀 말하기", (m) => addRuns(m, toeicFrameDrills.filter(isFullFrameDrill).map((d) => d.startedAt)), (m) => addRuns(m, toeicFrameDrills.filter((d) => !isFullFrameDrill(d)).map((d) => d.startedAt)));
    } catch (err) {
      langFailed = true;
      console.error("[streak] v2 토익 판정 실패 — 토익 한 판만 빼고 계산한다", err);
    }
    // 🗽 아빠 영어회화 한 판(§28-4) — 📚 어학 트랙에. 이상한 기록 하나가 라우트를 죽이지 않게 따로 감싼다
    let aTalkFailed = false;
    try {
      addEnTalk(langTally, aTalk);
    } catch (err) {
      aTalkFailed = true;
      langFailed = true;
      console.error("[streak] v2 영어회화 판정 실패 — 그것만 빼고 계산한다", err);
    }
    // 아빠의 생활영어 레슨·주간 테스트·복습(§29-3) — 📚 어학 트랙에(아빠 규칙 그대로 — 어학 + 운동 둘 다)
    try {
      addExtras(langTally, extras.appa);
    } catch (err) {
      langFailed = true;
      console.error("[streak] v2 아빠 생활영어 판정 실패 — 그것만 빼고 계산한다", err);
    }
    const langT: TrackInput = { legacyDays: langDays, runs: langTally.runs };
    let gymDays: string[] = [];
    let gymKnown = workoutCycles !== null;
    try {
      if (workoutCycles) gymDays = workoutKeptDays(workoutCycles, today);
    } catch {
      gymDays = [];
      gymKnown = false;
    }
    const gymRuns = new Map<string, number>();
    addDays(gymRuns, gymDays);
    const gymT: TrackInput = { legacyDays: new Set(gymDays), runs: gymRuns };

    const eunwooP = personV2([eunwooT], today);
    const appaP = appaPersonV2(langT, gymT, today);
    const momP = momT ? personV2([momT], today) : null;
    const fam = familyV2([eunwooP, appaP, momP], today);
    const week = kstWeekDays(today);
    const langInfo = trackV2(langT, appaP, today);
    const gymInfo = trackV2(gymT, appaP, today);
    // 아빠 오늘 라벨 — 트랙별로 한 것/남은 것(운동 계획 휴식일·부상 휴식(§19-10)이면 "운동 쉬는 날")
    const appaLabel = appaTodayLabel({ lang: langInfo.doneToday, gym: gymInfo.doneToday, gymRest: gymInfo.doneToday && isWorkoutRestLabel(appaWorkout.todayLabel), either: today < APPA_BOTH_FROM });
    return {
      eunwoo: eunwooP.info,
      appaLanguage: langInfo,
      appaWorkout: gymInfo,
      family: fam.info,
      week: {
        days: week,
        rows: {
          eunwoo: weekCells({ info: eunwooP.info, litDays: eunwooP.litDays, weekDays: week, today, startDay: eunwooP.startDay }),
          appa: weekCells({ info: appaP.info, litDays: appaP.litDays, weekDays: week, today, startDay: appaP.startDay }),
          mom: momP ? weekCells({ info: momP.info, litDays: momP.litDays, weekDays: week, today, startDay: momP.startDay }) : null,
        },
      },
      badges: [
        { key: "eunwoo" as const, ...badgesOf(eunwooP.info) },
        { key: "appa" as const, ...badgesOf(appaP.info) },
        ...(momP ? [{ key: "mom" as const, ...badgesOf(momP.info) }] : []),
        { key: "family" as const, ...badgesOf(fam.info) },
      ],
      appaPerson: appaP.info,
      appaLabel,
      mom: momP ? momP.info : null,
      /** §17-12 상세 조립 재료 — 판정에 쓴 그대로 */
      parts: { eunwooP, appaP, momP, eunwooT, langT, gymT, eunwooTally, langTally, langFailed, gymKnown, dailyFailed, aTalkFailed },
    };
  };
  // v2 계산이 던져도 /api/streak(모든 화면의 헤드라인)가 500이 되지 않게 — 옛 규칙 info 그대로, 가족 중립·주간 빈칸·배지 없음
  let v2: ReturnType<typeof buildV2> | null = null;
  try {
    v2 = buildV2();
  } catch (err) {
    console.error("[streak] v2 계산 실패 — 옛 규칙으로 보낸다", err);
  }
  type V2Body = Pick<StreakResponse, "mom" | "family" | "week" | "badges" | "v2From" | "appaPerson">;
  let v2Body: V2Body;
  if (v2) {
    eunwoo.info = v2.eunwoo;
    appaLanguage.info = v2.appaLanguage;
    if (appaWorkout !== NEUTRAL_STREAK) appaWorkout = { ...appaWorkout, info: v2.appaWorkout };
    v2Body = { mom: v2.mom ? { info: v2.mom, todayLabel: momLabel } : null, family: { info: v2.family, todayLabel: null }, week: v2.week, badges: v2.badges, v2From: STREAK_V2_FROM, appaPerson: { info: v2.appaPerson, todayLabel: v2.appaLabel } };
  } else {
    let days: string[] = [];
    try {
      days = kstWeekDays(today);
    } catch {
      days = [];
    }
    const none = days.map((): WeekCell => "none");
    // 아빠 사람 하나 — 옛 규칙(어학 ∪ 운동 지킨 날)으로라도 낸다. 이것마저 던지면 없이(헤드라인은 appaLanguage로 폴백)
    let appaPerson: PersonStreak | undefined;
    try {
      // APPA_BOTH_FROM부터는 폴백도 "둘 다"(어학 날 ∩ 운동 지킨 날), 그 전은 합집합 — v2와 같은 규칙(한 판 대신 답한 문항 ≥ 1 기준, QA P3-A)
      const gymKept = new Set(workoutCycles && appaWorkout !== NEUTRAL_STREAK ? workoutKeptDays(workoutCycles, today) : []);
      const appaDays = new Set([...langDays, ...gymKept].filter((d) => d < APPA_BOTH_FROM || (langDays.has(d) && gymKept.has(d))));
      appaPerson = {
        info: computeStreakFromDays(appaDays, today),
        todayLabel: appaTodayLabel({ lang: appaLanguage.info.doneToday, gym: appaWorkout.info.doneToday, gymRest: appaWorkout.info.doneToday && isWorkoutRestLabel(appaWorkout.todayLabel), either: today < APPA_BOTH_FROM }),
      };
    } catch {
      appaPerson = undefined;
    }
    v2Body = {
      appaPerson,
      mom: null,
      family: { info: { current: 0, doneToday: false, lastDate: null, best: 0 }, todayLabel: null },
      week: { days, rows: { eunwoo: none, appa: [...none], mom: null } },
      badges: [],
      v2From: STREAK_V2_FROM,
    };
  }
  const body: StreakResponse = { ok: true, today, ...v2Body, eunwoo, appa, appaWorkout, appaEnglish, appaLanguage };

  // ── 최근 7일 · 날짜별 이유 · 어제 한 줄(§17-12) — 설명만 더한다. 조립이 던져도 응답은 그대로 나가고 recent만 빠진다 ──
  /** 운동 지킨 날 라벨 표 — 상세와 마켓이 같은 표를 쓴다(마켓이 다시 계산하지 않는다). 상세가 던지면 null → 마켓 운동은 모름 */
  let gymLabelsShared: Map<string, string> | null = null;
  if (v2) {
    try {
      const p = v2.parts;
      const reviewsKnown = reviewSchedules !== null;
      const gymLabels = workoutCycles && p.gymKnown ? workoutKeptDayLabels(workoutCycles, today) : new Map<string, string>();
      gymLabelsShared = workoutCycles && p.gymKnown ? gymLabels : null;
      const momRow = (momP: PersonV2 | null) =>
        momP && momT
          ? buildRecentPerson({ who: "mom", person: momP, today, repairHint: repairHintText(momP.info), tracks: [{ key: "study", ...momT, tally: momTally, known: reviewsKnown && enTalkKnown && momAreaKnown && jaDailySessions !== null && workoutCyclesAll !== null && talkSessionsAll !== null && enBooksKnown }] })
          : null;
      body.recent = {
        days: recentDays(today),
        rows: {
          eunwoo: buildRecentPerson({
            who: "eunwoo",
            person: p.eunwooP,
            today,
            repairHint: repairHintText(p.eunwooP.info),
            tracks: [{ key: "study", ...p.eunwooT, tally: p.eunwooTally, known: talkSessions !== null && enBooksKnown && reviewsKnown && enTalkKnown && jaDailySessions !== null && workoutCyclesAll !== null && momLessonsAll !== null && momTestsAll !== null }],
          }),
          appa: buildRecentPerson({
            who: "appa",
            person: p.appaP,
            today,
            repairHint: appaRepairHintOf(body),
            tracks: [
              {
                key: "lang",
                ...p.langT,
                tally: p.langTally,
                known: !p.langFailed && !enFailed && reviewsKnown && jaSpeakingAttempts !== null && jaDailySessions !== null && toeicQuizzes !== null && toeicAttempts !== null && toeicFrameDrills !== null && enTalkKnown && momLessonsAll !== null && momTestsAll !== null && talkSessionsAll !== null && enBooksKnown,
              },
              { key: "gym", ...p.gymT, gymLabels, known: p.gymKnown },
            ],
          }),
          mom: momRow(p.momP),
        },
      };
    } catch (err) {
      console.error("[streak] 최근 7일 상세 실패 — recent만 빼고 보낸다", err);
    }
  }

  // ── 🛒 마켓 진도 입력(§28-1·§28-11 7) — 위 판정의 tally kinds 부분집합 + 그 종류 known만(추가 읽기·재판정 없음) ──
  const emptyMarketDays = (): MarketDaySource["days"] => ({
    "ja-daily": { person: "appa", days: null, byPerson: { mama: null, eunwoo: null } },
    "mom-english": { person: "mama", days: null, byPerson: { appa: null, eunwoo: null } },
    workout: { person: "appa", days: null, byPerson: { mama: null, eunwoo: null } },
    "eunwoo-english": { person: "eunwoo", days: null, byPerson: { mama: null, appa: null } },
  });
  const market: MarketDaySource = {
    days: emptyMarketDays(),
    enTalkBySubscription: null,
    workoutSkipDays: null,
    workoutSkipByPerson: { mama: null, eunwoo: null },
  };
  if (v2) {
    try {
      const p = v2.parts;
      const reviewsKnown = reviewSchedules !== null;
      if (jaDailySessions !== null && !p.dailyFailed) market.days["ja-daily"].days = kindDays(p.langTally.kinds, ["오늘의 일본어"]);
      if (momAreaKnown) market.days["mom-english"].days = kindDays(momTally.kinds, ["레슨", "주간 테스트"]);
      // 운동 = 지킨 날 라벨 중 부상 휴식만 한 날 제외(§28-11 8 — 같은 라벨 표, 🔥 판정은 그대로)
      // 부상 휴식 구간 안의 계획 휴식일도 라벨이 "부상 휴식"이라(workoutKeptDayLabels 우선순위 — 부상 휴식 > 휴식 슬롯) 세지 않는다(§28-11 11)
      if (gymLabelsShared) {
        market.days.workout.days = new Set([...gymLabelsShared].filter(([, l]) => l !== "부상 휴식").map(([d]) => d));
        market.workoutSkipDays = new Set([...gymLabelsShared].filter(([, l]) => l === "부상 휴식").map(([d]) => d));
      }
      if (enTalkKnown) market.enTalkBySubscription = enTalkProgressDays(enTalkAll);
      // 은우 영어 = {단어장 시험, 자유대화, 복습} — 영어회화는 자기 코스라 뺀다
      if (talkSessions !== null && reviewsKnown && enBooksKnown) market.days["eunwoo-english"].days = kindDays(p.eunwooTally.kinds, ["단어장 시험", "자유대화", "복습"]);
      // ── 주인 아닌 사람(§29-4) — 그 사람 기록에서 같은 종류 부분집합(덧붙인 종류와 같은 판정 함수) ──
      const runDays = <T extends { startedAt: string }>(recs: readonly T[], full: (r: T) => boolean) => {
        const m = new Map<string, number>();
        addRuns(m, recs.filter(full).map((r) => r.startedAt));
        return new Set([...m].filter(([, n]) => n >= 1).map(([d]) => d));
      };
      for (const who of ["mama", "eunwoo"] as const) {
        const x = extras[who];
        if (jaDailySessions !== null) market.days["ja-daily"].byPerson![who] = runDays(x.daily, isFullJaDailySession);
        if (workoutCyclesAll !== null) {
          const labels = workoutKeptDayLabels(x.cycles, today);
          market.days.workout.byPerson![who] = new Set([...labels].filter(([, l]) => l !== "부상 휴식").map(([d]) => d));
          market.workoutSkipByPerson![who] = new Set([...labels].filter(([, l]) => l === "부상 휴식").map(([d]) => d));
        }
      }
      for (const who of ["appa", "eunwoo"] as const) {
        const x = extras[who];
        if (momLessonsAll !== null && momTestsAll !== null) market.days["mom-english"].byPerson![who] = new Set([...runDays(x.lessons, isFullMomLessonRecord), ...runDays(x.tests, isFullMomTest)]);
      }
      // 은우 영어(§29-9 7) — 그 사람의 단어장 시험·자유대화·영어 복습 한 판(덧붙인 종류와 같은 판정 함수 — 영어회화는 자기 코스라 뺀다)
      for (const who of ["mama", "appa"] as const) {
        const x = extras[who];
        if (talkSessionsAll !== null && reviewsKnown && enBooksKnown) {
          market.days["eunwoo-english"].byPerson![who] = new Set([...runDays(x.vocab, isFullQuiz), ...runDays(x.talks, isFullTalk), ...reviewFullDays(x.enReviews, enLiveKeys)]);
        }
      }
    } catch (err) {
      console.error("[streak] 마켓 진도 입력 실패 — 마켓은 모름(known:false)으로 보낸다", err);
      market.days = emptyMarketDays();
      market.enTalkBySubscription = null;
      market.workoutSkipDays = null;
      market.workoutSkipByPerson = { mama: null, eunwoo: null };
    }
  }
  return { body, market };
}
