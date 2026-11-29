/**
 * lib/workout-contract.ts — 아빠의 운동 `/api/workout/*` 요청·응답 계약(타입 전용, SPEC §19-5). 라우트(서버)와 화면(클라)이 공유한다.
 *
 * 엔진 타입은 순수 모듈 lib/workout.ts에서 `export type`으로 재수출만 한다(단일 정의처 — §19-4).
 * 클라이언트 번들에 store가 새지 않는다. 409 계열이면 화면은 messageKo를 보이고 `router.refresh()`한다.
 */

import type {
  ClosedCycleStatus,
  CyclePlanRow,
  CycleSnapshot,
  DayKind,
  DurationSource,
  DurationTotal,
  EventDuration,
  FailedAt,
  InjuryScope,
  InjuryScopeSpan,
  PartialRest,
  PlanRow,
  RecordedOutcome,
  RepTotals,
  SetPair,
  TodayStatus,
  Upcoming,
  UpcomingEntry,
  WorkoutCycleRecord,
  WorkoutCycleStatus,
  WorkoutEvent,
  WorkoutEventKind,
  WorkoutExercise,
  WorkoutHistoryRow,
  WorkoutInjuryLogRow,
  WorkoutInjuryRest,
  WorkoutJournalRow,
  WorkoutLogRow,
  WorkoutRm,
  WorkoutStep,
} from "./workout";

export type {
  ClosedCycleStatus,
  CyclePlanRow,
  CycleSnapshot,
  DayKind,
  DurationSource,
  DurationTotal,
  EventDuration,
  FailedAt,
  InjuryScope,
  InjuryScopeSpan,
  PartialRest,
  PlanRow,
  RecordedOutcome,
  RepTotals,
  SetPair,
  TodayStatus,
  Upcoming,
  UpcomingEntry,
  WorkoutCycleRecord,
  WorkoutCycleStatus,
  WorkoutEvent,
  WorkoutEventKind,
  WorkoutExercise,
  WorkoutHistoryRow,
  WorkoutInjuryLogRow,
  WorkoutInjuryRest,
  WorkoutJournalRow,
  WorkoutLogRow,
  WorkoutRm,
  WorkoutStep,
};

/**
 * 에러 enum과 상태 코드(§19-5):
 * `invalid_input`(400) · `not_found`(404, 사이클 없음) · `conflict`(409, rev·활성 id 불일치 — 다른 탭·연타로 이미 바뀜) ·
 * `stale_state`(409, 오늘 상태가 운동이 아니거나 day·targetDay가 다름) · `not_active`(409, 닫힌 사이클) ·
 * `empty`(409, 취소할 사건 없음) · `prod_guard`(403) · `save_failed`(500).
 */
export type WorkoutApiError =
  | "invalid_input"
  | "not_found"
  | "conflict"
  | "stale_state"
  | "not_active"
  | "empty"
  | "prod_guard"
  | "save_failed";

/** zod safeParse issues 매핑 */
export interface WorkoutIssue {
  path: string;
  message: string;
}

/** 실패 응답 공통 형태 — 라우트마다 가능한 error만 좁힌다 */
export interface WorkoutErrorBody<E extends WorkoutApiError> {
  ok: false;
  error: E;
  messageKo: string;
  issues?: WorkoutIssue[];
}

// ===========================================================================
// 사이클 시작·재측정 — `POST /api/workout/cycle`
// ===========================================================================

/**
 * 처음 시작·재측정(Day 27)·도중 재측정 공용. RM은 정수 1~150.
 * `expectedActiveCycleId` — 화면이 본 활성 사이클 id(없으면 null). 서버 활성과 다르면 409 conflict(연타·두 탭 방지).
 */
export interface WorkoutCycleRequest {
  pullupRm: number;
  pushupRm: number;
  start: "today" | "tomorrow";
  expectedActiveCycleId: string | null;
  /**
   * 🩹 다친 운동은 계속 쉬기(§19-11 5). 서버는 활성 사이클에 열린 **한 운동** 부상 휴식이 있을 때만 받아들이고, 그 운동의 RM은 요청 값이
   * 아니라 옛 사이클 rm으로 쓴다(화면이 잠가도 서버가 다시 정한다). 새 사이클에 같은 범위·메모의 부상 휴식을 오늘 날짜로 연다.
   * 열린 것이 없거나 "all"이면 무시. 라우트는 필드가 빠진 요청(배포 전 번들)을 false로 채운다.
   */
  carryInjury: boolean;
}

export type WorkoutCycleResponse =
  | {
      ok: true;
      cycleId: string;
      cycleNo: number;
      /** created = 새 사이클, replaced = 사건 0개 활성의 제자리 교체 */
      mode: "created" | "replaced";
      /** 닫은 활성 사이클 — 없으면 null */
      closed: { id: string; status: ClosedCycleStatus } | null;
    }
  | WorkoutErrorBody<"invalid_input" | "conflict" | "prod_guard" | "save_failed">;

// ===========================================================================
// 기록 — `POST /api/workout/log`
// ===========================================================================

/**
 * `kind`로 판별 — complete는 `failed: null`, fail은 실패 지점 필수(reps는 선택: 정수 0..500 | null).
 * day·targetDay는 화면이 본 오늘 상태 값(1~23 운동일) — 서버는 "화면이 낡지 않았다" 확인에만 쓰고 사건은 자기 계산값으로 만든다.
 * `durationSec`(§19-8, 두 갈래 모두 필수 nullable) — 세션이 잰 실측 소요시간(초, 정수 0 이상). 세션 없이 기록하면 null.
 * 형식(정수·0 이상) 밖은 400, 상한(WORKOUT_DURATION_MAX_SEC = 3시간) 초과는 **기록은 받고 소요시간만 null**로 저장한다.
 */
/**
 * `skip`(§19-11, 두 갈래 모두 필수 nullable) — 화면이 본 쉬는 운동(스냅샷 partialRest.scope, 보통이면 null). 서버는 "화면이 낡지 않았다"
 * 대조에만 쓰고(다르면 409 stale_state) 사건의 skipped는 자기가 정한다. fail이면 `failed.exercise`가 skip과 같을 수 없다(400).
 * 라우트는 필드가 빠진 요청(배포 전 번들)을 null로 채운다.
 */
export type WorkoutLogRequest =
  | {
      cycleId: string;
      expectedRev: number;
      kind: "complete";
      day: number;
      targetDay: number;
      failed: null;
      durationSec: number | null;
      skip: WorkoutExercise | null;
    }
  | {
      cycleId: string;
      expectedRev: number;
      kind: "fail";
      day: number;
      targetDay: number;
      failed: FailedAt;
      durationSec: number | null;
      skip: WorkoutExercise | null;
    };

export type WorkoutLogResponse =
  | {
      ok: true;
      cycleId: string;
      /** 기록 뒤 rev(다음 요청의 expectedRev) */
      rev: number;
      /** 서버가 만든 사건(date·at·reps 서버 계산) */
      event: WorkoutEvent;
    }
  | WorkoutErrorBody<"invalid_input" | "not_found" | "conflict" | "stale_state" | "not_active" | "save_failed">;

// ===========================================================================
// 마지막 기록 취소 — `POST /api/workout/undo` (Firestore에서 prod-guard 대상)
// ===========================================================================

export interface WorkoutUndoRequest {
  cycleId: string;
  expectedRev: number;
}

export type WorkoutUndoResponse =
  | {
      ok: true;
      cycleId: string;
      /** 취소 뒤 rev */
      rev: number;
    }
  | WorkoutErrorBody<"invalid_input" | "not_found" | "conflict" | "not_active" | "empty" | "prod_guard" | "save_failed">;

// ===========================================================================
// 부상 휴식 시작·복귀(이어서 하기) — `POST /api/workout/injury` (SPEC §19-10, prod-guard 대상 아님)
// ===========================================================================

/**
 * `action` start = 오늘(KST)부터 부상 휴식, end = 오늘로 닫기(시작한 날이면 통째로 지움 — 잘못 누름 정정), scope = 열린 항목의 범위만
 * 바꾸기(§19-11 — 없으면 409 stale_state, 같은 값이어도 ok·rev+1).
 * `scope`(§19-11) = 쉬는 운동 — start·scope에서 쓰고 end는 무시한다. 라우트는 필드가 빠진 요청(배포 전 번들)을 "all"로 채운다.
 * `note`는 start에만 의미(선택, trim 후 1~40자 — 빈 문자열·공백은 서버가 null로). end·scope에선 무시한다(null로 보낸다).
 * end는 이 부상 휴식 시작 뒤 한 운동만 쉰 기록(skipped)이 있으면 409 stale_state(§19-11 4 — RM 다시 재기만).
 * "RM 다시 재기"로 복귀하는 길은 이 라우트가 아니라 `/api/workout/cycle`이다(새 사이클 시작이 열린 부상 휴식을 닫는다).
 */
export interface WorkoutInjuryRequest {
  cycleId: string;
  expectedRev: number;
  action: "start" | "end" | "scope";
  scope: InjuryScope;
  note: string | null;
}

/** 응답·에러 enum·상태 코드는 기록(`/api/workout/log`)과 같다 — stale_state = 이미 부상 휴식 중 / 열린 것 없음 / 같은 날 재시작 */
export type WorkoutInjuryResponse =
  | {
      ok: true;
      cycleId: string;
      /** 변경 뒤 rev(다음 요청의 expectedRev) */
      rev: number;
      /** 변경 뒤 이 사이클의 부상 휴식 전부(시작일 순) */
      injuryRests: WorkoutInjuryRest[];
    }
  | WorkoutErrorBody<"invalid_input" | "not_found" | "conflict" | "stale_state" | "not_active" | "save_failed">;
