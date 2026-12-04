"use client";

/**
 * 운동 세션 모드(`▶ 운동 시작`) — 전면 오버레이 (SPEC §19-6).
 *
 * - 슈퍼세트 10스텝(풀업1 → 푸시업1 → 풀업2 …)은 엔진 `sessionSteps(target, skip)`이 만든다(화면이 순서를 복제하지 않는다).
 * - **한 운동만 쉬는 날(§19-11, `skip` = 쉬는 운동)**: 스텝은 성한 운동 5개, **세트마다 ✓ 뒤 휴식**(마지막 스텝은 타이머 없이 완료 기록) —
 *   슈퍼세트가 아니므로. 휴식 규칙·순서·목록 순서는 엔진의 session 계열(restFollowsSessionStep·stepFollowsSessionRest·roundDisplayOrder의
 *   skip)이 정한다. 세트 목록 행은 한 운동만, 실패는 성한 운동만, 진행 보존값에 skip을 더해 props와 다르면 버린다.
 * - **휴식은 세트(라운드) 사이에만** — 풀업+푸시업이 한 세트다(§19-1, 2026-09-25 사용자 정정). 풀업 ✓는 타이머 없이 곧바로
 *   같은 세트의 푸시업으로, 푸시업 ✓가 휴식을 시작한다. 이 규칙의 정의처는 엔진 `restFollowsSessionStep`/`stepFollowsSessionRest`(lib/workout.ts,
 *   eval:workout이 잠근다) 하나다 — ✓ 처리·휴식 끝 안내 대상(`stepsAfterRest`)·복원 정규화·목록의 휴식 줄이 같이 본다.
 *   풀업 ✓ 직후 같은 자리에 푸시업 ✓가 뜨므로, 연타가 푸시업(마지막 세트면 하루 완료 기록)까지 넘기지 않게 짧게 막는다(`CHAIN_TAP_GUARD_MS`).
 *   푸시업 ✓ 직후에는 같은 자리에 휴식 무대의 2분/3분 줄이 뜨므로, 같은 가드 시간 안의 휴식 조작(2분/3분·+30초·건너뛰기)도 무시한다.
 * - **세트 목록 순서는 실시간**(2026-09-25 사용자 요청): 지금 할 세트가 맨 위 → 남은 세트(번호순) → 완료 세트 맨 아래(번호순, 흐리게 ✓).
 *   순서는 현재 스텝에서 **파생**한다 — 규칙의 정의처는 엔진 `roundDisplayOrder`(lib/workout.ts, eval:workout "세트 목록 순서"가 잠근다).
 *   따로 저장하지 않으므로 복원·재진입은 애니메이션 없이 최종 순서로 그려진다.
 *   푸시업 ✓로 세트를 끝내면 약 1초 축하(체크 팝·이모지 버스트·"🎉 n세트 완료!"·짧은 진동) 뒤 그 행이 완료 구역으로 미끄러져
 *   내려간다(FLIP — 재배치 전후 위치를 재고 Web Animations로 transform을 0까지). 풀업 ✓는 그 칸의 체크 팝만(재배치 없음).
 *   목록은 작은 폰(보이는 높이 약 620px 미만)에서 첫 화면 아래라, **같은 문구를 늘 첫 화면에 있는 휴식 무대의 캡션 자리에도** 같은 시간 동안
 *   보인다(자동 스크롤 없음 — 철봉 아래에서 화면이 저절로 움직이면 방해다). 스크린리더 알림은 숨은 `role="status"` 한 곳만 한다.
 *   **애니메이션은 표시일 뿐** — 휴식·비프 예약·음성·저장·연타 가드는 탭 즉시 진행되고, 축하 중에도 조작은 상태 기준이다.
 *   `prefers-reduced-motion`이면 붙잡기·이동 없이 즉시 재배치하고, 휴식 무대의 문구만 움직임 없이 보인다. 마지막 세트 ✓는 축하 없이
 *   곧바로 완료 기록(기존 흐름).
 * - 오버레이: z-index 20 + 공용 `lockBodyScroll`(ja-vocab-detail-view 카드 모드 관용구). 스트릭 헤드라인(z:15)이
 *   가려지는 게 의도다(§17-4).
 * - **휴식 타이머는 종료 시각(epoch ms) 기반** — 백그라운드 스로틀·새로고침에도 남은 시간이 맞다. 기본 2:00, 2분/3분·+30초·건너뛰기.
 *   **마지막 스텝의 ✓는 타이머 없이 곧바로 완료 기록.**
 * - 알림(전부 best-effort, 시각 타이머가 기준):
 *   · 비프 — ✓ 탭 핸들러 안에서 AudioContext를 만들거나 resume()하고, **종료 시각에 미리 예약**한다(탭 밖 재생 제약 회피).
 *     컨텍스트는 모듈 싱글턴(iOS는 컨텍스트 개수 제한이 있어 세션마다 새로 만들지 않는다).
 *   · 진동 — navigator.vibrate(되는 기기만).
 *   · 음성 안내(토글, localStorage 영속, 기본 켬, 2026-10-01 "촘촘하게" — §19-6) — **무엇을 언제 읽을지는 순수 함수
 *     lib/workout-voice.ts가 정한다**(화면에 문구를 두지 않는다 — eval:workout이 잠근다). 세트 시작마다(✓ 직후·휴식 끝·건너뛰기),
 *     휴식 카운트다운(30초·10초·셋·둘·하나 — restCuePlan), 격려·절반·마지막 라운드·마지막 세트, 오늘 완료 요약(총합·소요시간·내일).
 *     탭에서 나는 안내(✓·건너뛰기·오늘 완료)는 그 탭 안에서 unlockSpeechPlayback() 뒤 곧바로 speakQueue(조각 = 큐 항목, ko-KR).
 *     탭 밖 안내는 카운트다운·휴식 끝뿐이고 앞선 탭의 잠금 해제에 기댄다(lib/speech 계약 (2)). 세션 시작·이어서 하기 안내는
 *     부모의 ▶ 탭이 한다(workout-view openSession).
 *     재생 손잡이는 부모가 넘긴 `speechRef` 하나 — 새 안내가 앞 안내를 끊고(speakQueue), 음성 끄기가 지금 것을 멈춘다. 닫기와
 *     실패 기록으로 닫힘은 부모가 손잡이를 멈추고(▶ 탭의 시작·이어서 하기 안내 포함), 언마운트는 이 세션이 시작한 안내만 멈춘다
 *     (StrictMode의 흉내 cleanup이 시작 안내를 끊지 않게). 미리 받기는 부모의 ▶ 탭이 하고, ▶ 때 음성이 꺼져 있었으면 이 세션이
 *     음성을 켤 때 부모가 넘긴 `prefetchRef` 칸으로 한 번 한다.
 *     카운트다운 타이머는 휴식 종료 시각이 바뀌거나(2분/3분·+30초) 휴식이 끝나거나(건너뛰기·끝) 음성을 끄거나 닫으면 effect
 *     cleanup이 전부 취소한다. **오늘 완료 안내만** 기록이 끝나 닫혀도 끝까지 읽는다(손잡이를 부모에 남긴다 — 부모 언마운트가 멈춘다).
 *   · 화면 꺼짐 방지 — Wake Lock을 요청하고 visible 복귀 때 재요청(지원 안 하면 조용히 넘어간다).
 *   · ⏱ 휴식 알림(§19-9 A) — 쉬는 중 화면이 숨겨지는 순간 서버에 예약(keepalive), 다시 보이면 취소. 판정은 순수 함수
 *     restAlertVisibilityAction(lib/workout-rest-alert). 서버가 꺼져 있으면(501) 아무것도 보내지 않고 안내 줄도 숨긴다.
 *   · 🔒 잠금화면 타이머(§19-9 B, 실험, 기본 끔) — 휴식 길이만큼의 무음 + Media Session 진행 막대(lib/workout-lockscreen).
 *     휴식을 시작하는 ✓에서 음성 안내보다 먼저 틀고, 안내가 끝나면(onEnd "done") 다시 튼다.
 * - **진행 보존**: localStorage `workout-session:v1` 하나. **마운트 후 effect에서만** 읽고(hydration),
 *   cycleId·rev·day·targetDay·dateKst가 전부 props와 같을 때만 복원 — 다르면 조용히 버린다(undo·다른 기기 기록·어제 세션이
 *   새 목표에 이어 붙지 않게). 기록 성공·409·실패 기록 시 삭제. 모든 접근은 try/catch(프라이빗 모드 등).
 *   키 v1 유지 — `startedAt`(§19-8)만 더했다(없거나 잘못된 옛 값은 null). 스텝마다 쉬던 옛 버전이 남긴 "푸시업 앞 휴식"(홀수 스텝 +
 *   restEndsAt)은 복원할 때 휴식만 버린다.
 * - **총 운동 소요시간(§19-8)**: 세션을 처음 연 순간(`startedAt`, epoch ms)을 진행 보존값에 함께 두고 — 첫 ✓ 전 새로고침·닫았다가
 *   "이어서 하기"에도 첫 시작이 유지된다(그래서 0스텝·휴식 없음이어도 저장한다) — 기록 요청을 **처음 보낸 순간**을 ref에 고정해
 *   `durationSec = round((끝 − 시작)/1000)`을 기록 요청(완료·실패 모두)에 싣는다. 네트워크 오류 뒤 다시 눌러도 값이 늘지 않는다.
 *   실패 입력에서 "돌아가기"로 운동을 이어 가면 그 끝 시각은 버린다(아직 끝나지 않았다). 시작 시각이 없는 옛 저장값(이 기능 전
 *   진행)은 null로 보낸다 — 서버가 근사치로 보인다. 머리에 1초 틱 경과 시계("⏱ 경과 12:34")를 보인다. 3시간 상한은 서버(엔진)가 본다.
 * - 기록 요청의 결과는 부모가 처리한다(onResult) — ok면 새로고침, 409·404면 메시지 + 새로고침(자동 완료 409는 부모가
 *   새로고침 뒤 같은 Day의 recorded_today인지 보고 성공으로 보여 준다). 그 밖 오류는 세션 안에 남아 다시 누를 수 있다.
 */

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { PUSH_PERSON_STORAGE_KEY } from "@/lib/push-contract";
import { personFetch } from "@/lib/person-fetch";
import { AREA_OWNER, personStorageKey, type Person } from "@/lib/person-scope";
import { PERSON_LABEL_KO } from "@/lib/person-area";
import { lockBodyScroll } from "@/lib/scroll-lock";
import { createLockscreenTimer, readLockscreenPref, writeLockscreenPref, type LockscreenTimer } from "@/lib/workout-lockscreen";
import { nextRestAlertSeq, restAlertLabel, restAlertPushPerson, restAlertVisibilityAction, restNowPlayingText, type RestAlertRequest } from "@/lib/workout-rest-alert";
import { prefetchSpeech, speakQueue, unlockSpeechPlayback } from "@/lib/speech";
import {
  restFollowsSessionStep,
  roundDisplayOrder,
  sessionStepCount,
  sessionSteps,
  SETS_PER_EXERCISE,
  stepFollowsSessionRest,
  type FailedAt,
  type SetPair,
  type Upcoming,
  type WorkoutEventKind,
  type WorkoutExercise,
  type WorkoutStep,
} from "@/lib/workout";
import {
  isRestCueStale,
  restCuePlan,
  spokenSeconds,
  WORKOUT_REST_PRESET_SEC,
  WORKOUT_VOICE_LANG,
  workoutVoiceLines,
  workoutVoicePrefetch,
  type WorkoutVoiceContext,
} from "@/lib/workout-voice";
import type { WorkoutLogRequest, WorkoutLogResponse } from "@/lib/workout-contract";
import s from "./workout-session.module.css";
import {
  exerciseKo,
  formatElapsedClock,
  isStaleStatus,
  NETWORK_ERROR_KO,
  postWorkout,
  RepsSelect,
  SAVE_ERROR_KO,
  STALE_FALLBACK_KO,
  stepLabel,
  stepName,
  WORKOUT_CAUTIONS,
} from "./workout-shared";

// ===========================================================================
// 진행 보존 — localStorage `workout-session:v1` (§19-6)
// ===========================================================================

export const WORKOUT_SESSION_KEY = "workout-session:v1";
/** 음성 안내 토글 — 기본 켬. 값 "off"일 때만 끈다 */
const VOICE_KEY = "workout-voice:v1";

/**
 * 휴식 길이 선택지(2분/3분)는 lib/workout-voice의 WORKOUT_REST_PRESET_SEC — 미리 받기가 두 길이의 휴식 시작 안내를 함께 받는다(정의처 하나).
 * 첫 값(기본 2분)은 엔진 상수 DEFAULT_REST_SEC — 근사 소요시간(§19-8)의 "쉰 휴식 한 번"과 같은 정의처다.
 */
const REST_PRESETS: { ms: number; label: string }[] = WORKOUT_REST_PRESET_SEC.map((sec) => ({ ms: sec * 1000, label: spokenSeconds(sec) }));
const DEFAULT_REST_MS = REST_PRESETS[0].ms;
const REST_BUMP_MS = 30_000;
const TICK_MS = 250;
/** 머리 경과 시계 틱(§19-8 "1초 틱") */
const CLOCK_TICK_MS = 1_000;
/**
 * 연타 가드 — 탭 한 번에 무대가 바뀌어 **같은 자리에 다른 버튼이 뜨는** 두 경우에, 이 시간 안의 두 번째 탭을 무시한다.
 * ① 풀업 ✓ → 곧바로 같은 자리에 푸시업 ✓: 연타가 푸시업 세트(마지막 세트면 하루 완료 기록)까지 넘기지 않게(onDone).
 * ② 푸시업 ✓ → 휴식 무대: ✓(64px)의 아래쪽이 2분/3분 줄과 겹쳐, 연타가 휴식을 조용히 3분으로 바꾸고 비프를 다시 예약했다
 *    (2026-09-25 QA D1). 휴식 시작 직후의 pickRest·bumpRest·skipRest를 무시한다.
 * 실제 푸시업 한 세트·휴식 길이를 읽고 고르는 데는 이보다 훨씬 길어 정상 흐름엔 보이지 않는다.
 * ⚠️ 축하(CELEBRATE_MS)가 이보다 짧아야 축하 중 다음 세트를 끝내는 일이 없다(그래도 엔진 roundDisplayOrder는 그 경우를 견딘다).
 */
const CHAIN_TAP_GUARD_MS = 1_200;
/** 세트 완료 축하를 보이는 시간 — 이 동안 끝낸 세트를 맨 위에 붙잡아 두었다가 완료 구역으로 내린다(표시만, §19-6 "약 1초") */
const CELEBRATE_MS = 1_000;
/** FLIP 재배치 — 내려가는 완료 행은 조금 길게(눈으로 따라가게), 올라오는 행은 짧게 */
const FLIP_DOWN_MS = 650;
const FLIP_UP_MS = 450;
const FLIP_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
/** 축하 이모지 버스트 — 행 가운데에서 퍼진다. 가로 ±100px 안(320px 폭에서도 오버레이 밖으로 안 나간다) */
const BURST: { e: string; dx: number; dy: number; delay: number }[] = [
  { e: "🎉", dx: -96, dy: -46, delay: 0 },
  { e: "✨", dx: -52, dy: -70, delay: 40 },
  { e: "💪", dx: 0, dy: -80, delay: 0 },
  { e: "✨", dx: 54, dy: -68, delay: 60 },
  { e: "🎉", dx: 98, dy: -44, delay: 20 },
  { e: "⭐", dx: -76, dy: 22, delay: 80 },
  { e: "🔥", dx: 78, dy: 24, delay: 90 },
];

/** 복원 조건 — 이 여섯 값이 전부 같아야 이어 붙인다 */
export interface SessionMatch {
  cycleId: string;
  rev: number;
  day: number;
  targetDay: number;
  dateKst: string;
  /**
   * 쉬는 운동(§19-11 — 스냅샷 partialRest.scope, 보통이면 null). 범위를 바꾼 뒤 옛 진행이 이어 붙지 않게 대조한다.
   * 이 필드가 생기기 전에 저장된 값(필드 없음)은 null(보통)로 본다.
   */
  skip: WorkoutExercise | null;
}

export interface SavedSession extends SessionMatch {
  /** 다음에 할 스텝(보통 0..9, 한 운동만 하는 날 0..4) */
  step: number;
  /** 휴식 종료 시각(epoch ms) — 쉬는 중이 아니면 null */
  restEndsAt: number | null;
  /**
   * 그날 세션을 처음 연 시각(epoch ms, §19-8) — 소요시간의 시작점. 이 기능 전에 저장된 옛 값(필드 없음)·잘못된 값은 null
   * (그 세션은 잴 수 없다 → durationSec null → 서버가 근사치로 보인다).
   */
  startedAt: number | null;
}

/**
 * 저장된 진행을 읽는다 — 여섯 값이 전부 같을 때만 돌려주고, 다르면 **조용히 버린다**(삭제).
 * 이벤트 핸들러·effect에서만 부른다(렌더 중 금지 — hydration).
 */
/** 사람별 진행 키(SPEC §29-8 — 같은 기기 다른 가족이 운동 화면을 열어도 내 진행을 버리지 않는다). 주인(아빠)은 옛 키 그대로 */
export function workoutSessionKey(person: Person = AREA_OWNER.workout): string {
  return personStorageKey(WORKOUT_SESSION_KEY, "workout", person);
}

export function readSavedSession(m: SessionMatch, person: Person = AREA_OWNER.workout): SavedSession | null {
  const key = workoutSessionKey(person);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<SavedSession> | null;
    const same =
      !!v &&
      v.cycleId === m.cycleId &&
      v.rev === m.rev &&
      v.day === m.day &&
      v.targetDay === m.targetDay &&
      v.dateKst === m.dateKst &&
      (v.skip ?? null) === m.skip;
    if (!same) {
      window.localStorage.removeItem(key);
      return null;
    }
    const lastStep = sessionStepCount(m.skip) - 1;
    const step = typeof v.step === "number" && Number.isInteger(v.step) && v.step >= 0 && v.step <= lastStep ? v.step : 0;
    // 휴식은 세트 사이에만 있다 — 휴식 뒤 스텝이 아닌데 쉬는 중이던 값(스텝마다 쉬던 옛 버전의 "푸시업 앞 휴식")은
    // 휴식만 버리고 그 스텝부터 잇는다. 쉬는 중이면 다음 스텝은 언제나 세트의 풀업이라는 불변식을 지킨다(미리보기·음성 안내).
    const restEndsAt =
      typeof v.restEndsAt === "number" && Number.isFinite(v.restEndsAt) && stepFollowsSessionRest(step, m.skip) ? v.restEndsAt : null;
    const startedAt = typeof v.startedAt === "number" && Number.isFinite(v.startedAt) && v.startedAt > 0 ? v.startedAt : null;
    return { ...m, step, restEndsAt, startedAt };
  } catch {
    return null;
  }
}

/** 저장된 진행 삭제 — 기록 성공·409·실패 기록 시, 오늘이 운동일이 아닐 때 */
export function clearSavedSession(person: Person = AREA_OWNER.workout): void {
  try {
    window.localStorage.removeItem(workoutSessionKey(person));
  } catch {
    /* 프라이빗 모드 등 — 무시 */
  }
}

function writeSavedSession(v: SavedSession, person: Person = AREA_OWNER.workout): void {
  try {
    window.localStorage.setItem(workoutSessionKey(person), JSON.stringify(v));
  } catch {
    /* 저장 못 해도 세션은 계속된다(새로고침하면 처음부터일 뿐) */
  }
}

/** 음성 안내 켬/끔 — 기본 켬. 핸들러·effect에서만 */
export function readVoicePref(): boolean {
  try {
    return window.localStorage.getItem(VOICE_KEY) !== "off";
  } catch {
    return true;
  }
}

function writeVoicePref(on: boolean): void {
  try {
    window.localStorage.setItem(VOICE_KEY, on ? "on" : "off");
  } catch {
    /* noop */
  }
}

/** 클래스 이름 잇기 — CSS 모듈에 없는 상태(남은 칸 등)가 "undefined" 문자열로 붙지 않게 거짓 값은 뺀다 */
function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

/** 움직임 줄이기 설정 — 핸들러에서만 읽는다(렌더 중 matchMedia 금지). 못 읽으면 줄이지 않는다 */
function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** FLIP 측정 — 목록 안 재배치 대상(data-flip)의 위쪽 위치를 **목록 기준**으로(스크롤·무대 높이 변화와 무관하게) */
function measureFlip(list: HTMLElement | null): Map<string, number> {
  const out = new Map<string, number>();
  if (!list) return out;
  const base = list.getBoundingClientRect().top;
  list.querySelectorAll<HTMLElement>(":scope > [data-flip]").forEach((el) => {
    out.set(el.dataset.flip ?? "", el.getBoundingClientRect().top - base);
  });
  return out;
}

/**
 * FLIP 재생 — 재배치가 DOM에 반영된 직후(useLayoutEffect, 그리기 전) 부른다. 새 위치에서 옛 위치까지 transform으로
 * 되돌려 놓고 0까지 애니메이션한다. 새로 생긴 항목(완료 구분선)은 살짝 늦게 나타난다. Web Animations가 없으면 조용히 즉시 배치.
 */
function playFlip(list: HTMLElement | null, first: Map<string, number>): void {
  if (!list) return;
  const base = list.getBoundingClientRect().top;
  list.querySelectorAll<HTMLElement>(":scope > [data-flip]").forEach((el) => {
    try {
      if (typeof el.animate !== "function") return;
      el.getAnimations?.().forEach((a) => a.cancel()); // 이전 재배치가 아직 돌고 있으면 그 자리에서 이어받는다(first는 보이던 위치)
      const from = first.get(el.dataset.flip ?? "");
      if (from === undefined) {
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 250, easing: "ease-out", fill: "backwards" });
        return;
      }
      const dy = from - (el.getBoundingClientRect().top - base);
      if (Math.abs(dy) < 1) return;
      el.animate([{ transform: `translateY(${dy}px)` }, { transform: "translateY(0)" }], {
        duration: dy < 0 ? FLIP_DOWN_MS : FLIP_UP_MS,
        easing: FLIP_EASING,
      });
    } catch {
      /* 애니메이션은 표시일 뿐 — 실패하면 최종 위치 그대로 */
    }
  });
}

// ===========================================================================
// 비프 — 모듈 싱글턴 AudioContext (탭 핸들러 안에서 만들거나 resume)
// ===========================================================================

let audioCtx: AudioContext | null = null;

/**
 * **탭 핸들러 안에서 동기로** 부른다 — AudioContext를 만들거나 resume()한다(iOS는 제스처 밖 오디오를 막는다).
 * 세션 시작(▶) 탭과 ✓ 탭이 부른다. 실패해도 조용히 null(비프는 best-effort).
 */
export function ensureWorkoutAudio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    if (!audioCtx) {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === "suspended") void audioCtx.resume().catch(() => {});
    return audioCtx;
  } catch {
    return null;
  }
}

/** 삐-삐-삐잉 세 번(짧게). at = 컨텍스트 시각(초). 예약한 노드를 돌려준다(취소용) */
function scheduleBeep(ctx: AudioContext, at: number): OscillatorNode[] {
  const tones: [number, number][] = [
    [0, 880],
    [0.28, 880],
    [0.56, 1175],
  ];
  const nodes: OscillatorNode[] = [];
  for (const [offset, freq] of tones) {
    try {
      const t0 = Math.max(at + offset, ctx.currentTime);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.22);
      nodes.push(osc);
    } catch {
      /* 비프는 best-effort */
    }
  }
  return nodes;
}

function cancelNodes(nodes: OscillatorNode[]): void {
  for (const n of nodes) {
    try {
      n.disconnect(); // 연결을 끊으면 예약돼 있어도 소리가 나지 않는다(stop 재호출은 브라우저마다 던질 수 있다)
    } catch {
      /* noop */
    }
  }
}

function vibrate(pattern: number | number[] = [200, 100, 200]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* noop — iOS Safari 미지원 */
  }
}

// ===========================================================================
// ⏱ 휴식 알림(§19-9 A) — 서버 예약·취소. 실패는 조용히(알림은 best-effort, 화면 타이머가 기준)
// ===========================================================================

const REST_ALERT_PATH = "/api/push/workout-rest";
/** 이 페이지가 마지막으로 보낸 요청 순번(QA 1 P2-A) — 시각 기반이라 새로고침 뒤에도 거꾸로 가지 않는다 */
let lastRestAlertSeq = 0;

type RestAlertBody = RestAlertRequest extends infer R ? (R extends unknown ? Omit<R, "seq"> : never) : never;

/**
 * keepalive: 화면이 숨겨지는 순간(앱 전환·잠금)에도 요청이 나가게 — 본문은 수백 바이트라 64KB 한도와 무관.
 * 보내는 순간 순번을 붙인다 — 서버는 저장된 순번 이하인 요청을 버린다(거꾸로 도착한 숨김 예약이 보임 취소를 이기지 않게).
 */
function postRestAlert(body: RestAlertBody, keepalive: boolean, person: Person): void {
  try {
    lastRestAlertSeq = nextRestAlertSeq(lastRestAlertSeq, Date.now());
    // 알림 받는 사람 = 이 세션 화면의 사람(SPEC §29-8 8) — 서버가 알림 사람(엄마 = mom)으로 바꾼다
    void personFetch(person, REST_ALERT_PATH, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, seq: lastRestAlertSeq }),
      keepalive,
    }).catch(() => {});
  } catch {
    /* noop */
  }
}

/** 이 기기가 이 화면의 사람으로 알림을 켰는가(SPEC §29-8 8) — "나는 누구"(localStorage) + 서비스 워커 구독이 있는지. 모르면 false */
async function thisDeviceGetsRestAlerts(person: Person): Promise<boolean> {
  try {
    if (window.localStorage.getItem(PUSH_PERSON_STORAGE_KEY) !== restAlertPushPerson(person)) return false;
    if (!("serviceWorker" in navigator)) return false;
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const sub = await reg?.pushManager.getSubscription();
    return !!sub;
  } catch {
    return false;
  }
}

// ===========================================================================
// 컴포넌트
// ===========================================================================

export type SessionResult =
  | { type: "logged"; kind: WorkoutEventKind }
  /** 409·404 — 다른 탭·기기·연타로 이미 바뀜. 부모가 메시지 + 새로고침(자동 완료면 recorded_today 확인) */
  | { type: "stale"; kind: WorkoutEventKind; messageKo: string };

function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

export default function WorkoutSession({
  match,
  target,
  isRepeat,
  tomorrow,
  speechRef,
  prefetchRef,
  onClose,
  onResult,
  person = AREA_OWNER.workout,
}: {
  /** 누구의 세션인가(SPEC §29-8 1·8) — 기록·진행 저장·휴식 알림이 이 사람으로. 생략 = 주인(아빠) */
  person?: Person;
  match: SessionMatch;
  target: SetPair;
  isRepeat: boolean;
  /** 오늘 성공을 가정한 내일(엔진 snapshot().upcoming[0]) — 오늘 완료 안내의 "내일은 …"(§19-6). 모르면 null */
  tomorrow: Upcoming | null;
  /**
   * 음성 안내 재생 손잡이(speakQueue의 멈추기 함수) — 부모가 쥐고 넘긴다. 부모의 ▶ 탭(세션 시작·이어서 하기 안내)과 이 세션의 안내가
   * 같은 칸을 쓴다: 새 안내가 앞 안내를 끊고, 음성 끄기가 지금 것을 멈춘다. 닫기는 부모가 멈추고, 언마운트는 이 세션이 시작한 것만
   * 멈춘다. 오늘 완료 안내는 기록이 끝나면 부모에 남긴다(부모가 화면을 떠날 때 멈춘다).
   */
  speechRef: { current: (() => void) | null };
  /**
   * 음성 안내 미리 받기의 중단 손잡이 — 부모가 쥐고 넘긴다(부모가 화면을 떠날 때 멈춘다). ▶ 때 음성이 켜져 있었으면 부모가 이미
   * 채웠다. 비어 있으면(▶ 때 꺼져 있었다) 이 세션이 음성을 켤 때 한 번 채운다(§19-6 미리 받기).
   */
  prefetchRef: { current: (() => void) | null };
  /** 닫기(진행은 저장된 채로) */
  onClose: () => void;
  /** 기록 요청이 끝났다(ok 또는 409·404) — 부모가 세션을 닫고 새로고침한다 */
  onResult: (r: SessionResult) => void;
}) {
  const { cycleId, rev, day, targetDay, dateKst, skip } = match;
  /** 음성 안내 계획의 입력(§19-6) — 서버 스냅샷 값뿐이라 새로고침 전까지 같다 */
  const voiceCtx: WorkoutVoiceContext = useMemo(
    () => ({ day, targetDay, isRepeat, target, tomorrow, skip }),
    [day, targetDay, isRepeat, target, tomorrow, skip],
  );
  // target은 서버 스냅샷의 값이라 새로고침 전까지 참조가 같다 — 틱마다 다시 만들지 않는다
  const steps: WorkoutStep[] = useMemo(() => sessionSteps(target, skip), [target, skip]);
  /** 마지막 스텝 — 보통 9, 한 운동만 하는 날 4(§19-11) */
  const lastStep = steps.length - 1;
  /** 세트(라운드) 묶음 — 한 세트 = 같은 setIndex의 풀업 + 푸시업(엔진 순서 그대로). 목록이 이 단위로 보인다 */
  const rounds: WorkoutStep[][] = useMemo(
    () => Array.from({ length: SETS_PER_EXERCISE }, (_, r) => steps.filter((st) => st.setIndex === r)),
    [steps],
  );

  const [hydrated, setHydrated] = useState(false);
  const [step, setStep] = useState(0);
  const [restEndsAt, setRestEndsAt] = useState<number | null>(null);
  /** 카운트다운 표시용 "지금" — 렌더 중 Date.now()를 읽지 않으려고 핸들러·타이머가 갱신한다 */
  const [now, setNow] = useState(0);
  const [restMs, setRestMs] = useState(DEFAULT_REST_MS);
  const [voiceOn, setVoiceOn] = useState(true);
  const [failOpen, setFailOpen] = useState(false);
  const [failReps, setFailReps] = useState<number | null>(null);
  const [sending, setSending] = useState<WorkoutEventKind | null>(null);
  const [errorKo, setErrorKo] = useState<string | null>(null);
  /** 세션을 처음 연 시각(§19-8) — 마운트 effect가 정한다(렌더 중 Date.now() 금지). null = 모름(옛 저장값) → 경과 시계를 숨긴다 */
  const [startedAt, setStartedAt] = useState<number | null>(null);
  /** 경과 시계의 "지금" — 1초 틱. 기록 요청을 보낸 뒤엔 endAt에서 멈춘다 */
  const [clockNow, setClockNow] = useState(0);
  /** 기록 요청을 처음 보낸 시각(표시용 — 값의 진실은 endAtRef) */
  const [endAt, setEndAt] = useState<number | null>(null);
  /**
   * 세트 완료 축하(표시 전용 — 저장·진행과 무관, 복원 시 늘 null). round = 끝낸 세트(0..4) — 휴식 무대에 "🎉 n세트 완료!"를 보인다.
   * hold = 목록에서 그 세트를 축하가 끝날 때까지 맨 위에 붙잡는가(움직임 줄이기면 false — 즉시 재배치, 무대 문구만 움직임 없이).
   */
  const [celebration, setCelebration] = useState<{ round: number; hold: boolean } | null>(null);
  /** 방금 ✓한 스텝 — 그 칸의 체크가 한 번 튀어 오른다(표시 전용) */
  const [popStep, setPopStep] = useState<number | null>(null);
  /** 스크린리더 알림(aria-live polite) — "n세트 완료!" */
  const [liveMsg, setLiveMsg] = useState("");
  /** 🔒 잠금화면 타이머(실험, §19-9 B) — 기본 끔, localStorage `workout-lockscreen:v1` */
  const [lockOn, setLockOn] = useState(false);
  /** ⏱ 휴식 알림 안내 줄(§19-9 A) — hidden: 서버가 꺼짐(501)·확인 전 / on: 이 기기가 아빠로 알림 켬 / off: 안 켬 */
  const [alertStatus, setAlertStatus] = useState<"hidden" | "on" | "off">("hidden");

  const voiceOnRef = useRef(true);
  const lockOnRef = useRef(false);
  /** 잠금화면 타이머 — 처음 켤 때 만든다(탭 안). 언마운트가 멈춘다 */
  const lockTimerRef = useRef<LockscreenTimer | null>(null);
  /** 지금 휴식을 시작한 시각(epoch ms) — 잠금화면 진행 막대의 0. 쉬는 중이 아니면 null */
  const restStartRef = useRef<number | null>(null);
  /** 휴식 알림 — 서버가 켜져 있는가(GET 200) / 이 휴식 끝을 이미 예약했는가(예약한 restEndsAt) */
  const restAlertEnabledRef = useRef(false);
  const restAlertScheduledRef = useRef<number | null>(null);
  /** visibilitychange 핸들러(탭 밖)가 읽는 지금 휴식 끝·다음 세트 — 낡지 않게 ref */
  const restEndsAtRef = useRef<number | null>(null);
  const beepRef = useRef<{ nodes: OscillatorNode[]; at: number } | null>(null);
  /**
   * 이 세션이 시작한 마지막 안내의 멈추기 함수 — 언마운트는 **이것만** 멈춘다. 부모 ▶ 탭의 시작 안내는 부모가 닫기에서 멈춘다
   * (StrictMode 개발 빌드는 마운트 직후 effect cleanup을 한 번 흉내 낸다 — 손잡이 칸을 통째로 멈추면 막 시작한 세션 시작 안내가 끊긴다).
   */
  const ownSpeechRef = useRef<(() => void) | null>(null);
  /** 오늘 완료 안내를 부모에 남겼다(완료 기록이 ok·409로 끝남) — 언마운트가 그 재생을 멈추지 않는다 */
  const speechHandedOffRef = useRef(false);
  /** 이미 처리한 휴식 종료 시각 — 타이머가 두 번 울리지 않게 */
  const endedForRef = useRef<number | null>(null);
  /** 기록이 끝났다(ok·409) — 이후 진행을 다시 저장하지 않는다 */
  const finishedRef = useRef(false);
  /** 소요시간 시작점(§19-8) — sendLog가 읽는다(state와 같은 값, 핸들러에서 낡지 않게 ref) */
  const startedAtRef = useRef<number | null>(null);
  /** 기록 요청을 **처음** 보낸 시각 — 고정해서 네트워크 오류 뒤 다시 눌러도 소요시간이 늘지 않는다(§19-8) */
  const endAtRef = useRef<number | null>(null);
  /** 마지막 풀업 ✓ 시각 — 곧바로 뜬 푸시업 ✓의 연타를 막는다(CHAIN_TAP_GUARD_MS) */
  const chainedAtRef = useRef(0);
  /** 휴식을 시작한 푸시업 ✓ 시각 — 같은 자리에 뜬 2분/3분 줄의 연타를 막는다(CHAIN_TAP_GUARD_MS, QA D1). 복원한 휴식은 0(가드 없음) */
  const restStartedAtRef = useRef(0);
  /** 세트 목록(<ol>) — FLIP 측정 기준 */
  const listRef = useRef<HTMLOListElement | null>(null);
  /** 축하가 끝나 재배치하기 직전에 잰 위치 — 다음 커밋의 레이아웃 effect가 소비해 FLIP을 재생한다 */
  const flipFromRef = useRef<Map<string, number> | null>(null);
  const celebrateTimerRef = useRef<number | null>(null);
  /** 타이머 콜백(탭 밖)이 "다음 스텝"을 읽는다 — 클로저가 낡지 않게 ref로 */
  const stepRef = useRef(0);
  const voiceCtxRef = useRef(voiceCtx);
  useEffect(() => {
    stepRef.current = step;
    voiceCtxRef.current = voiceCtx;
    restEndsAtRef.current = restEndsAt;
  }, [step, voiceCtx, restEndsAt]);

  // body 스크롤 잠금(공용 ref-count 락)
  useEffect(() => lockBodyScroll(), []);

  // 마운트 후: 음성 설정·저장된 진행 복원(렌더 중 localStorage 금지 — hydration)
  useEffect(() => {
    const on = readVoicePref();
    voiceOnRef.current = on;
    setVoiceOn(on);
    const lock = readLockscreenPref();
    lockOnRef.current = lock;
    setLockOn(lock);
    const saved = readSavedSession({ cycleId, rev, day, targetDay, dateKst, skip }, person);
    // 소요시간 시작점(§19-8): 이어서 하기면 처음 연 시각을 그대로(옛 저장값이라 없으면 null — 잴 수 없다), 새 세션이면 지금.
    const opened = Date.now();
    const start = saved ? saved.startedAt : opened;
    startedAtRef.current = start;
    setStartedAt(start);
    setClockNow(opened);
    if (saved) {
      const t = Date.now();
      setStep(saved.step);
      if (saved.restEndsAt !== null && saved.restEndsAt > t) {
        setRestEndsAt(saved.restEndsAt);
        // 휴식을 시작한 시각은 저장하지 않는다 — 잠금화면 진행 막대는 기본 휴식 길이로 어림한다(남은 시간이 더 길면 지금부터)
        restStartRef.current = Math.min(t, saved.restEndsAt - DEFAULT_REST_MS);
        // 시작 탭(▶)에서 컨텍스트를 풀어 뒀다면 남은 시간에 비프를 다시 예약한다
        if (audioCtx && audioCtx.state === "running") {
          const at = audioCtx.currentTime + (saved.restEndsAt - t) / 1000;
          beepRef.current = { nodes: scheduleBeep(audioCtx, at), at };
        }
      }
      setNow(t);
    }
    setHydrated(true);
  }, [cycleId, rev, day, targetDay, dateKst, skip]);

  // 진행 저장 — 복원을 마친 뒤부터. **0스텝·휴식 없음이어도 저장한다**(§19-8): 첫 ✓ 전에 새로고침하거나 닫았다가 다시 열어도
  // 처음 연 시각(startedAt)이 유지돼야 소요시간이 첫 시작부터 잰 값이 된다. 그래서 세션을 한 번 열면 오늘 카드 버튼이
  // "이어서 하기 · 풀업 1세트부터"가 된다(시계가 이미 돌고 있다는 뜻과 같다). 기록 성공·409·오늘이 운동일이 아니면 지운다.
  useEffect(() => {
    if (!hydrated || finishedRef.current) return;
    writeSavedSession({ cycleId, rev, day, targetDay, dateKst, skip, step, restEndsAt, startedAt }, person);
  }, [hydrated, step, restEndsAt, startedAt, cycleId, rev, day, targetDay, dateKst, skip]);

  // 머리 경과 시계 — 1초 틱(§19-8). 시작 시각을 모르면(옛 저장값) 돌리지 않는다. 기록 요청을 보낸 뒤엔 endAt에서 멈춰 보인다.
  useEffect(() => {
    if (startedAt === null || endAt !== null) return;
    const id = window.setInterval(() => setClockNow(Date.now()), CLOCK_TICK_MS);
    return () => window.clearInterval(id);
  }, [startedAt, endAt]);

  // 언마운트: 예약 비프 취소, 음성 멈춤(이 세션이 시작한 재생만 — speakQueue 멈추기 함수 규약. 끝났거나 밀려난 재생이면 no-op),
  // 축하 타이머 정리. 카운트다운 타이머는 그 effect의 cleanup이 취소한다. 오늘 완료 안내를 부모에 남겼으면 멈추지 않는다(§19-6).
  useEffect(
    () => () => {
      if (beepRef.current) cancelNodes(beepRef.current.nodes);
      beepRef.current = null;
      const own = ownSpeechRef.current;
      if (own && !speechHandedOffRef.current) {
        own();
        if (speechRef.current === own) speechRef.current = null;
        ownSpeechRef.current = null;
      }
      if (celebrateTimerRef.current !== null) window.clearTimeout(celebrateTimerRef.current);
      celebrateTimerRef.current = null;
      lockTimerRef.current?.stop();
      // 숨겨진 채 세션이 사라지면(다른 화면으로 이동 등) 예약해 둔 휴식 알림을 거둔다
      if (restAlertScheduledRef.current !== null) {
        restAlertScheduledRef.current = null;
        postRestAlert({ op: "cancel" }, true, person);
      }
    },
    [speechRef],
  );

  /**
   * 음성 안내 한 번(§19-6) — 조각 배열을 그대로 큐 항목으로(ko-KR). 새 안내가 앞 안내를 끊는다(speakQueue). 음성이 꺼져 있거나
   * 조각이 없으면 아무것도 안 한다. 탭 핸들러에서 부를 때는 그 탭 안에서 동기로(iOS — 첫 await 전에 재생 잠금을 푼다).
   */
  const announce = useCallback(
    (lines: readonly string[]) => {
      if (!voiceOnRef.current || lines.length === 0) return;
      // 잠금화면 타이머(§19-9 B)가 켜져 있으면 안내가 끝난 뒤 무음을 다시 틀고 진행 막대를 맞춘다(안내에 밀려났을 수 있다)
      const stop = speakQueue(
        lines.map((text) => ({ text, lang: WORKOUT_VOICE_LANG })),
        // "done"일 때만 — "stopped"는 대개 새 안내가 끊은 것이라 그 안내가 끝날 때 다시 튼다(음성 끄기는 toggleVoice가 직접 튼다)
        { onEnd: (reason) => { if (reason === "done") lockTimerRef.current?.resume(); } },
      );
      speechRef.current = stop;
      ownSpeechRef.current = stop;
    },
    [speechRef],
  );

  // FLIP — 축하가 끝나 재배치된 커밋에서만 재생한다(flipFromRef가 있을 때). 복원·재진입·움직임 줄이기는 flipFromRef가
  // 비어 있어 최종 순서로 바로 그려진다. 그리기 전에 되돌려 놓아야 깜빡임이 없어 레이아웃 effect다.
  useLayoutEffect(() => {
    const first = flipFromRef.current;
    if (!first) return;
    flipFromRef.current = null;
    playFlip(listRef.current, first);
  });

  const cancelBeep = useCallback(() => {
    if (beepRef.current) cancelNodes(beepRef.current.nodes);
    beepRef.current = null;
  }, []);

  /** 탭 핸들러 안에서 — 휴식 종료 시각에 비프를 (다시) 예약 */
  const rescheduleBeep = useCallback(
    (endsAt: number) => {
      cancelBeep();
      const ctx = ensureWorkoutAudio();
      if (!ctx) return;
      const at = ctx.currentTime + Math.max(0, endsAt - Date.now()) / 1000;
      beepRef.current = { nodes: scheduleBeep(ctx, at), at };
    },
    [cancelBeep],
  );

  /**
   * 잠금화면 타이머 켜기(탭 안 — §19-9 B). 다음 세트(쉬고 나서 할 풀업 + 같은 세트 푸시업)로 글자를 만든다. 토글이 꺼져 있으면 아무것도.
   * 휴식을 시작하는 ✓에서는 **음성 안내보다 먼저** 부른다(밀려나는 쪽이 무음이게).
   */
  const startLockTimer = useCallback(
    (nextStep: number, startMs: number, endsAt: number) => {
      if (!lockOnRef.current) return;
      const next = steps[nextStep];
      if (!next) return;
      const partner = steps.find((x) => x.setIndex === next.setIndex && x.step !== next.step) ?? null;
      if (!lockTimerRef.current) lockTimerRef.current = createLockscreenTimer();
      restStartRef.current = startMs;
      lockTimerRef.current.start({ startMs, endsAt, ...restNowPlayingText(next, partner) });
    },
    [steps],
  );

  /** 휴식 끝 — 타이머 콜백(탭 밖)에서 불린다. 비프(예약분이 아직이면 지금)·진동·음성 */
  const finishRest = useCallback(
    (endsAt: number) => {
      if (endedForRef.current === endsAt) return;
      endedForRef.current = endsAt;
      setRestEndsAt(null);
      lockTimerRef.current?.stop();
      restStartRef.current = null;
      // 예약한 비프가 아직 안 울렸으면(컨텍스트가 멈춰 있었다 등) 지금 울린다 — 늦게 튀어나오지 않게 예약분은 취소.
      const ctx = audioCtx;
      const b = beepRef.current;
      if (ctx && ctx.state === "running") {
        if (!b || ctx.currentTime < b.at - 0.05) {
          if (b) cancelNodes(b.nodes);
          beepRef.current = { nodes: scheduleBeep(ctx, ctx.currentTime + 0.01), at: ctx.currentTime + 0.01 };
        }
      }
      vibrate();
      // 휴식 끝 안내 — "다음, 풀업 2세트 5회"(옛 문구) + 5세트면 "마지막 라운드예요."(lib/workout-voice). 탭 밖이라 앞선 ✓ 탭의 잠금 해제에 기댄다.
      announce(workoutVoiceLines(voiceCtxRef.current, { kind: "rest_end", step: stepRef.current }));
    },
    [announce],
  );

  // 휴식 카운트다운 — 종료 시각 기반(스로틀돼도 다음 틱에서 맞춰진다)
  useEffect(() => {
    if (restEndsAt === null) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= restEndsAt) finishRest(restEndsAt);
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [restEndsAt, finishRest]);

  // 휴식 카운트다운 음성(§19-6) — 30초·10초·셋·둘·하나. 큐와 시각은 restCuePlan(종료 시각, 지금)이 정한다(계획 시점보다 4초 이상
  // 뒤인 큐만, 셋·둘·하나는 한 묶음). 종료 시각이 바뀌면(2분/3분·+30초·복원) 다시 짜고, 휴식이 끝나거나(건너뛰기·끝) 음성을 끄거나
  // 닫으면 cleanup이 남은 타이머를 전부 취소한다. 늦게 깬 큐(백그라운드·화면 잠금 — 1.5초 넘게)는 버린다.
  useEffect(() => {
    if (restEndsAt === null || !voiceOn) return;
    const planned = Date.now();
    const ids = restCuePlan(restEndsAt, planned).map((cue) =>
      window.setTimeout(() => {
        if (!voiceOnRef.current || isRestCueStale(cue.at, Date.now())) return;
        announce([cue.text]);
      }, Math.max(0, cue.at - planned)),
    );
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [restEndsAt, voiceOn, announce]);

  // ⏱ 휴식 알림(§19-9 A) — 서버가 켜져 있는지(GET) 확인하고, 켜져 있으면 남아 있을지 모를 예약을 먼저 거둔다(세션을 연 지금은
  // 화면을 보고 있다 — 앱이 숨겨진 채 종료됐다 다시 연 경우). 이 기기가 아빠로 알림을 켰는지에 따라 안내 줄을 고른다. 꺼져 있으면(501) 줄을 숨긴다.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await personFetch(person, REST_ALERT_PATH, { cache: "no-store" });
        if (!alive || !res.ok) return;
        restAlertEnabledRef.current = true;
        postRestAlert({ op: "cancel" }, false, person);
        const mine = await thisDeviceGetsRestAlerts(person);
        if (alive) setAlertStatus(mine ? "on" : "off");
      } catch {
        /* 꺼진 것으로 — 줄을 숨긴 채 */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // ⏱ 휴식 알림 — 쉬는 중 화면이 숨겨지는 순간(앱 전환·잠금) 예약, 다시 보이면 취소. 무엇을 보낼지는 순수 판정
  // restAlertVisibilityAction(lib/workout-rest-alert)이 정한다. 숨김은 visibilitychange와 pagehide가 둘 다 올 수 있어 같은 휴식 끝은 한 번만.
  // 휴식 중 조작(2분/3분·+30초·건너뛰기)은 화면이 보일 때만 되므로 그때는 예약이 없다 — 숨겨진 사이 휴식이 끝나도 끝 알림은 그대로 둔다.
  useEffect(() => {
    const handle = (visible: boolean) => {
      const act = restAlertVisibilityAction({
        visible,
        enabled: restAlertEnabledRef.current,
        restEndsAt: restEndsAtRef.current,
        scheduledFor: restAlertScheduledRef.current,
        now: Date.now(),
      });
      if (act.kind === "cancel") {
        restAlertScheduledRef.current = null;
        postRestAlert({ op: "cancel" }, false, person);
      } else if (act.kind === "schedule") {
        const next = steps[stepRef.current];
        if (!next) return;
        const partner = steps.find((x) => x.setIndex === next.setIndex && x.step !== next.step) ?? null;
        restAlertScheduledRef.current = act.endsAt;
        postRestAlert({ op: "schedule", remainingMs: act.remainingMs, label: restAlertLabel(next, partner), setNo: next.setIndex + 1 }, true, person);
      }
    };
    const onVisibility = () => handle(document.visibilityState === "visible");
    const onPageHide = () => handle(false);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [steps]);

  // 화면 꺼짐 방지(best-effort) + visible 복귀 때 재요청·타이머 즉시 갱신
  useEffect(() => {
    let sentinel: WakeLockSentinel | null = null;
    let disposed = false;
    const request = async () => {
      try {
        if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
        if (sentinel && !sentinel.released) return;
        const got = await navigator.wakeLock.request("screen");
        if (disposed) {
          void got.release().catch(() => {});
          return;
        }
        sentinel = got;
      } catch {
        /* 미지원·거부 — 조용히 넘어간다 */
      }
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      setNow(Date.now());
      setClockNow(Date.now());
      // 백그라운드에서 멈춘 컨텍스트를 깨워 둔다(이미 탭으로 풀린 컨텍스트라 대개 허용된다 — 안 되면 다음 ✓ 탭이 푼다)
      if (audioCtx && audioCtx.state !== "running") void audioCtx.resume().catch(() => {});
      void request();
    };
    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (sentinel) void sentinel.release().catch(() => {});
    };
  }, []);

  // ---------------------------------------------------------------------------
  // 기록 요청
  // ---------------------------------------------------------------------------

  /**
   * 소요시간(초, §19-8) — 처음 연 순간부터 기록 요청을 **처음** 보낸 순간까지. 끝 시각은 처음 부를 때 ref에 고정한다
   * (네트워크 오류 뒤 다시 눌러도 늘지 않는다). 시작을 모르거나(옛 저장값) 기기 시계가 거꾸로 가 음수면 null. 3시간 상한은 서버가 본다.
   */
  function measuredDurationSec(): number | null {
    if (endAtRef.current === null) {
      endAtRef.current = Date.now();
      setEndAt(endAtRef.current);
      setClockNow(endAtRef.current);
    }
    const start = startedAtRef.current;
    if (start === null) return null;
    const ms = endAtRef.current - start;
    return ms >= 0 ? Math.round(ms / 1000) : null;
  }

  async function sendLog(kind: WorkoutEventKind, failed: FailedAt | null) {
    if (sending) return;
    setSending(kind);
    setErrorKo(null);
    const durationSec = measuredDurationSec();
    const body: WorkoutLogRequest =
      kind === "fail" && failed
        ? { cycleId, expectedRev: rev, kind: "fail", day, targetDay, failed, durationSec, skip }
        : { cycleId, expectedRev: rev, kind: "complete", day, targetDay, failed: null, durationSec, skip };
    try {
      const { status, data } = await postWorkout<WorkoutLogResponse>("/api/workout/log", body, person);
      if (data?.ok) {
        finishedRef.current = true;
        clearSavedSession(person);
        if (kind === "complete") speechHandedOffRef.current = true; // 오늘 완료 안내는 오버레이가 닫혀도 끝까지(§19-6)
        onResult({ type: "logged", kind });
        return;
      }
      if (isStaleStatus(status)) {
        finishedRef.current = true;
        clearSavedSession(person);
        // 완료 409는 대개 이미 들어간 기록이다(부모가 새로고침 뒤 recorded_today로 확인) — 완료 안내를 끊지 않는다
        if (kind === "complete") speechHandedOffRef.current = true;
        onResult({ type: "stale", kind, messageKo: data?.messageKo ?? STALE_FALLBACK_KO });
        return;
      }
      setErrorKo(data?.messageKo ?? SAVE_ERROR_KO);
    } catch {
      setErrorKo(NETWORK_ERROR_KO);
    } finally {
      setSending(null);
    }
  }

  // ---------------------------------------------------------------------------
  // 탭 핸들러 — 오디오 잠금 해제는 전부 여기서 **동기로**
  // ---------------------------------------------------------------------------

  /**
   * 축하 끝 — 무대 문구를 거둔다. 목록에 붙잡았던 세트가 있으면 지금 위치를 재 두고 놓는다(다음 커밋에서 FLIP) — 그 세트의 체크 팝도
   * 거둔다(행이 DOM에서 옮겨질 때 다시 튀지 않게). 움직임 줄이기(hold=false)는 이미 최종 순서라 재지 않는다(FLIP 없음).
   */
  function endCelebration(round: number, hold: boolean) {
    celebrateTimerRef.current = null;
    if (hold) flipFromRef.current = measureFlip(listRef.current);
    setCelebration(null);
    if (hold) setPopStep((p) => (p !== null && steps[p]?.setIndex === round ? null : p));
  }

  /**
   * 세트(라운드) 완료 축하 — **표시만**. 휴식·비프·저장은 호출 전에 이미 진행됐다. 휴식 무대의 "🎉 n세트 완료!"는 움직임 줄이기에서도
   * 같은 시간 보인다(움직임 없이). 움직임 줄이기면 목록은 붙잡지 않아 즉시 재배치되고 짧은 진동도 생략한다.
   * 스크린리더 알림은 숨은 role="status" 한 곳에서만, 움직임과 무관하게 늘 한다(무대·목록의 문구는 aria-hidden — 두 번 읽히지 않게).
   */
  function celebrateRound(round: number) {
    setLiveMsg(`${round + 1}세트 완료!`);
    if (celebrateTimerRef.current !== null) {
      window.clearTimeout(celebrateTimerRef.current); // 앞 축하가 아직이면 그냥 넘긴다(연타 가드 때문에 실제로는 생기지 않는다)
      celebrateTimerRef.current = null;
    }
    const hold = !prefersReducedMotion();
    if (hold) vibrate(40);
    setCelebration({ round, hold });
    celebrateTimerRef.current = window.setTimeout(() => endCelebration(round, hold), CELEBRATE_MS);
  }

  /** 휴식을 막 시작한 ✓의 연타인가 — 같은 자리에 뜬 휴식 버튼(2분/3분·+30초·건너뛰기)을 누른 것으로 치지 않는다(QA D1) */
  function restTapTooSoon(): boolean {
    return Date.now() - restStartedAtRef.current < CHAIN_TAP_GUARD_MS;
  }

  function onDone() {
    if (sending || failOpen || restEndsAt !== null) return;
    if (Date.now() - chainedAtRef.current < CHAIN_TAP_GUARD_MS) return; // 풀업 ✓의 연타가 푸시업까지 넘기지 않게
    // 오디오 잠금 해제는 휴식을 시작하지 않는 풀업 ✓에서도 한다 — 탭 안에서만 풀리므로 매 ✓마다(무해·멱등)
    ensureWorkoutAudio();
    if (voiceOnRef.current) unlockSpeechPlayback();
    if (step >= lastStep) {
      // 마지막 스텝 — 타이머 없이 곧바로 완료 기록. 오늘 완료 안내(총합·소요시간·내일)는 이 탭 안에서, **첫 전송 때 한 번**만
      // (네트워크 오류 뒤 다시 눌러도 되풀이하지 않는다 — 끝 시각이 이미 고정돼 있으면 재전송이다). 소요시간은 기록과 같은 값.
      const firstSend = endAtRef.current === null;
      const durationSec = measuredDurationSec();
      if (firstSend) announce(workoutVoiceLines(voiceCtx, { kind: "session_done", durationSec }));
      void sendLog("complete", null);
      return;
    }
    // 휴식을 시작하는 ✓면 잠금화면 타이머(§19-9 B, 켜 둔 경우)를 **음성 안내보다 먼저** 튼다 — 한 번에 하나만 재생되는 기기라도
    // 밀려나는 쪽이 무음이게(안내가 끝나면 announce의 onEnd가 다시 튼다).
    const t = Date.now();
    if (restFollowsSessionStep(step, skip)) startLockTimer(step + 1, t, t + restMs);
    // ✓ 안내(§19-6) — 격려(+ 절반) + 다음 세트 시작(풀업 ✓) 또는 휴식 시작(푸시업 ✓). 탭 안에서 동기로.
    announce(workoutVoiceLines(voiceCtx, { kind: "step_done", step, restSec: restMs / 1000 }));
    if (!restFollowsSessionStep(step, skip)) {
      // 풀업 — 쉬지 않고 곧바로 같은 세트의 푸시업(§19-1 슈퍼세트). 휴식·비프 예약 없음. 그 칸 체크만 튄다(재배치 없음).
      // (한 운동만 하는 날은 마지막 스텝 말고는 전부 휴식이 따라와 여기 오지 않는다 — §19-11)
      chainedAtRef.current = Date.now();
      setPopStep(step);
      setStep(step + 1);
      return;
    }
    // 푸시업(한 운동만 하는 날은 그 세트) — 세트(라운드) 끝. 휴식 타이머 시작 + 종료 시각에 비프 예약(여기까지가 진행 — 축하는 그 뒤의 표시일 뿐)
    const endsAt = t + restMs;
    restStartedAtRef.current = t;
    restStartRef.current = t; // 잠금화면 진행 막대의 0 — 토글이 꺼져 있어도 둔다(휴식 도중 켜면 실제 경과로, QA 1 P3-E)
    rescheduleBeep(endsAt);
    setNow(t);
    setRestEndsAt(endsAt);
    setPopStep(step);
    setStep(step + 1);
    celebrateRound(steps[step]?.setIndex ?? (skip === null ? Math.floor(step / 2) : step));
  }

  function pickRest(ms: number) {
    if (restTapTooSoon()) return;
    if (restEndsAt !== null) {
      // 쉬는 중에 바꾸면 이번 휴식 길이도 그만큼 늘리거나 줄인다(시작 시각 기준 2분 ↔ 3분)
      const endsAt = restEndsAt + (ms - restMs);
      rescheduleBeep(endsAt);
      syncLockTimer(endsAt);
      setNow(Date.now());
      setRestEndsAt(endsAt);
    }
    setRestMs(ms);
  }

  function bumpRest() {
    if (restEndsAt === null || restTapTooSoon()) return;
    const endsAt = Math.max(restEndsAt, Date.now()) + REST_BUMP_MS;
    rescheduleBeep(endsAt);
    syncLockTimer(endsAt);
    setNow(Date.now());
    setRestEndsAt(endsAt);
  }

  function skipRest() {
    if (restTapTooSoon()) return;
    cancelBeep();
    lockTimerRef.current?.stop();
    restStartRef.current = null;
    if (restEndsAt !== null) endedForRef.current = restEndsAt; // 같은 순간 틱이 휴식 끝을 한 번 더 처리하지 않게
    setRestEndsAt(null);
    // 건너뛰기도 세트 시작이다 — 휴식 끝과 같은 안내를 이 탭 안에서(§19-6). 남은 카운트다운 타이머는 effect cleanup이 취소한다.
    if (voiceOnRef.current) {
      unlockSpeechPlayback();
      announce(workoutVoiceLines(voiceCtx, { kind: "rest_end", step }));
    }
  }

  /**
   * 탭 안 — 휴식 끝이 바뀌었을 때 잠금화면 타이머를 맞춘다. 아직 돌지 않으면(새로고침으로 복원한 휴식 — 탭 없이는 재생이 막힌다)
   * 이 탭에서 시작한다. 토글이 꺼져 있으면 아무것도.
   */
  function syncLockTimer(endsAt: number) {
    if (!lockOnRef.current) return;
    const timer = lockTimerRef.current;
    if (timer?.isActive()) timer.update(endsAt);
    else startLockTimer(step, restStartRef.current ?? Date.now(), endsAt);
  }

  /** 🔒 잠금화면 타이머 토글(실험, §19-9 B) — 켜는 탭이 쉬는 중이면 그 자리에서 시작한다(탭 안이라 재생이 허락된다) */
  function toggleLock() {
    const on = !lockOnRef.current;
    lockOnRef.current = on;
    setLockOn(on);
    writeLockscreenPref(on);
    if (on) {
      if (restEndsAt !== null && restEndsAt > Date.now()) startLockTimer(step, restStartRef.current ?? Date.now(), restEndsAt);
    } else {
      lockTimerRef.current?.stop();
    }
  }

  function toggleVoice() {
    const on = !voiceOnRef.current;
    voiceOnRef.current = on;
    setVoiceOn(on);
    writeVoicePref(on);
    if (on) {
      unlockSpeechPlayback();
      // ▶ 때 음성이 꺼져 있었으면 미리 받기가 없었다 — 켤 때 받는다(캐시에 있는 조각은 건너뛴다). 이미 받기를 시작했으면(▶ 때 켜져
      // 있었거나 앞서 켰다) 다시 부르지 않는다 — 새 받기는 진행 중 합성을 끊어 요금만 버린다(lib/speech rerunLastPrefetch와 같은 이유).
      if (prefetchRef.current === null) {
        prefetchRef.current = prefetchSpeech(workoutVoicePrefetch(voiceCtx), WORKOUT_VOICE_LANG);
      }
    } else {
      // 남은 안내를 즉시 멈춘다(부모의 시작 안내까지 — 손잡이가 하나다). 카운트다운 예약은 voiceOn effect cleanup이 취소한다.
      speechRef.current?.();
      speechRef.current = null;
      lockTimerRef.current?.resume();
    }
  }

  function openFail() {
    setFailReps(null);
    setErrorKo(null);
    setFailOpen(true);
  }

  /** 실패 입력에서 돌아가 운동을 이어 간다 — 앞서 실패 기록을 보내다 실패했다면 그 끝 시각은 버린다(아직 끝나지 않았다, §19-8) */
  function backFromFail() {
    setFailOpen(false);
    endAtRef.current = null;
    setEndAt(null);
    setClockNow(Date.now());
  }

  function submitFail() {
    const cur = steps[step];
    if (!cur) return;
    void sendLog("fail", { exercise: cur.exercise, setIndex: cur.setIndex, reps: failReps });
  }

  // ---------------------------------------------------------------------------
  // 렌더
  // ---------------------------------------------------------------------------

  const cur = steps[step];
  const resting = restEndsAt !== null;
  const remaining = resting ? restEndsAt - now : 0;
  const held = celebration?.hold ? celebration.round : null;
  const { order, doneFrom } = roundDisplayOrder(step, held, skip);
  const busy = sending !== null;
  /** 지금(쉬는 중이면 쉬고 나서) 할 스텝이 풀업이면 같은 세트의 푸시업 — 휴식 미리보기가 세트 전체를 보인다 */
  const partner =
    cur && cur.exercise === "pullup" ? steps.find((x) => x.setIndex === cur.setIndex && x.step !== cur.step) : undefined;
  /** ✓ 다음에 올 것 — 버튼 글자로 미리 알린다(풀업 → 바로 푸시업 / 푸시업 → 휴식 / 마지막 → 기록) */
  const doneLabel =
    sending === "complete"
      ? "기록하는 중…"
      : step >= lastStep
        ? "✓ 완료 — 오늘 끝!"
        : restFollowsSessionStep(step, skip)
          ? "✓ 완료 → 휴식"
          : `✓ 완료 → 바로 ${steps[step + 1] ? exerciseKo(steps[step + 1].exercise) : "다음"}`;

  return (
    <div className={s.overlay} role="dialog" aria-modal="true" aria-label={`Day ${day} 운동 세션`}>
      <div className={s.inner}>
        <header className={s.head}>
          <div className="min-w-0">
            <p className="t-caption">
              💪 {PERSON_LABEL_KO[person].name}의 운동 · 세션
              {/* 경과 시계(§19-8) — 1초 틱이라 낭독하지 않는다(aria-live off). 시작을 모르면(옛 저장값) 숨긴다 */}
              {startedAt !== null && (
                <span className={`t-meta-chip ml-2 ${s.elapsed}`} role="timer" aria-live="off" aria-label="처음 시작부터 지난 시간">
                  ⏱ 경과 {formatElapsedClock((endAt ?? clockNow) - startedAt)}
                </span>
              )}
            </p>
            <h2 className="t-section-title mt-0.5">
              Day {day} 운동{isRepeat && <span className="t-meta-chip ml-2 align-middle">Day {targetDay} 목표로 복귀</span>}
              {skip && <span className="t-meta-chip ml-2 align-middle">🩹 {exerciseKo(skip)} 쉼</span>}
            </h2>
          </div>
          <button type="button" className="u-navbtn flex-none" onClick={onClose} disabled={busy}>
            닫기
          </button>
        </header>

        {/* 주의사항(원안 3항) — 세션 상단에 늘. "세트 사이"의 세트 = 풀업+푸시업 한 묶음 */}
        <ul className={`u-box ${s.cautions}`} aria-label="주의사항">
          {WORKOUT_CAUTIONS.map((c) => (
            <li key={c} className="t-caption text-ink-2">
              ⚠️ {c}
            </li>
          ))}
        </ul>

        {errorKo && (
          <p role="alert" className={`t-question-ko ${s.notice}`}>
            ⚠️ {errorKo}
          </p>
        )}

        {/* 현재 스텝 / 휴식 / 실패 입력 */}
        {failOpen && cur ? (
          <section className={s.stage} aria-label="실패 기록">
            <p className="t-caption">
              {cur.setIndex + 1} / {SETS_PER_EXERCISE} 세트
            </p>
            <p className="t-section-title mt-1">{stepName(cur)}에서 멈췄어요</p>
            <p className="t-caption mt-1">잘 멈췄어요. 이 세트 전까지는 다 한 것으로 기록돼요. 내일은 회복 휴식이에요.</p>
            <label htmlFor="workout-session-fail-reps" className="u-label mt-4">
              이 세트에서 몇 회 했나요? (목표 {cur.reps}회 · 선택)
            </label>
            <RepsSelect id="workout-session-fail-reps" max={cur.reps} value={failReps} onChange={setFailReps} disabled={busy} />
            <div className={s.actions}>
              <button type="button" className="u-btn u-btn-primary" onClick={submitFail} disabled={busy}>
                {sending === "fail" ? "기록하는 중…" : "실패로 기록하고 끝내기"}
              </button>
              <button type="button" className="u-btn u-btn-secondary" onClick={backFromFail} disabled={busy}>
                돌아가기
              </button>
            </div>
          </section>
        ) : resting ? (
          <section className={s.stage} aria-label="휴식">
            {/* 캡션 자리 — 축하 중엔 같은 자리에 "🎉 n세트 완료!"(목록이 첫 화면 밖인 작은 폰에서도 보이게, 자리 높이를 미리 잡아 튀지 않는다).
                캡션 글자는 스크린리더용으로 남기고, 축하 문구는 aria-hidden(알림은 숨은 role="status" 한 곳) */}
            <p className={s.restCaption}>
              <span className={cx("t-caption", celebration && "sr-only")}>휴식{(partner || skip) && cur ? ` · ${cur.setIndex}세트 끝` : ""}</span>
              {celebration && (
                <span key={celebration.round} className={s.stageCheer} aria-hidden>
                  🎉 {celebration.round + 1}세트 완료!
                </span>
              )}
            </p>
            <p className={s.clock} aria-live="off">
              {formatClock(remaining)}
            </p>
            {cur &&
              (partner ? (
                <>
                  <p className="t-question-ko text-ink">
                    다음 · <b className="font-medium">{cur.setIndex + 1}세트</b>
                  </p>
                  <p className="t-question-ko mt-1 text-ink">
                    {exerciseKo(cur.exercise)} {cur.reps}회 → 바로 {exerciseKo(partner.exercise)} {partner.reps}회
                  </p>
                </>
              ) : (
                <p className="t-question-ko text-ink">
                  다음 · <b className="font-medium">{stepLabel(cur)}</b>
                </p>
              ))}
            <div className={s.restRow} role="group" aria-label="휴식 시간">
              {REST_PRESETS.map((p) => (
                <button
                  key={p.ms}
                  type="button"
                  aria-pressed={restMs === p.ms}
                  onClick={() => pickRest(p.ms)}
                  className={`u-btn ${restMs === p.ms ? "border-accent bg-accent-soft text-accent-ink" : "u-btn-secondary"}`}
                >
                  {p.label}
                </button>
              ))}
              <button type="button" className="u-btn u-btn-secondary" onClick={bumpRest}>
                +30초
              </button>
              <button type="button" className="u-btn u-btn-secondary" onClick={skipRest}>
                건너뛰기
              </button>
            </div>
          </section>
        ) : cur ? (
          <section className={s.stage} aria-label="지금 할 세트">
            <p className="t-caption">
              {cur.setIndex + 1} / {SETS_PER_EXERCISE} 세트{skip === null && cur.exercise === "pushup" ? " · 쉬지 않고 이어서" : ""}
            </p>
            <p className="t-section-title mt-1">{stepName(cur)}</p>
            <p className={s.reps}>
              {cur.reps}
              <span className={s.repsUnit}>회</span>
            </p>
            <div className={s.actions}>
              <button type="button" className="u-btn u-btn-primary" onClick={onDone} disabled={busy}>
                {doneLabel}
              </button>
              <button type="button" className="u-btn u-btn-secondary" onClick={openFail} disabled={busy}>
                ✗ 실패
              </button>
            </div>
          </section>
        ) : null}

        <div className={s.voiceRow}>
          <button type="button" aria-pressed={voiceOn} onClick={toggleVoice} className="u-navbtn">
            {voiceOn ? "🔊 음성 안내 켬" : "🔇 음성 안내 끔"}
          </button>
          <p className="t-caption">세트 시작·휴식 카운트다운·완료를 소리로 알려 줘요. 화면이 켜져 있을 때 가장 잘 돼요.</p>
          {/* ⏱ 휴식 알림(§19-9 A) — 서버가 꺼져 있으면(501) 숨긴다 */}
          {alertStatus === "on" && <p className="t-caption">🔔 다른 앱을 써도 휴식 30초 전·끝에 알림이 와요.</p>}
          {alertStatus === "off" && (
            <p className="t-caption">
              🔔 다른 앱을 쓸 때 휴식 알림을 받으려면{" "}
              <Link href="/family/settings" className="underline">
                가족 설정
              </Link>
              에서 이 폰을 &lsquo;{PERSON_LABEL_KO[person].name}&rsquo;로 알림 켜기
            </p>
          )}
        </div>
        <div className={s.voiceRow}>
          <button type="button" aria-pressed={lockOn} onClick={toggleLock} className="u-navbtn">
            {lockOn ? "🔒 잠금화면 타이머(실험) 켬" : "🔓 잠금화면 타이머(실험) 끔"}
          </button>
          <p className="t-caption">켜면 휴식 중 잠금화면·다이나믹 아일랜드에 남은 시간을 띄워요. 듣던 음악은 멈춰요.</p>
        </div>

        {/* 세트(라운드) 목록 — 한 세트 = 풀업 + 푸시업, 휴식은 세트 사이에만(엔진 stepFollowsSessionRest로 휴식 줄을 그린다 — 한 운동만 하는 날은 행이 한 운동).
            순서는 현재 스텝에서 파생: 지금 할 세트 맨 위 → 남은 세트 → 완료 세트 맨 아래(roundDisplayOrder).
            완료 ✓(accent)·현재 ▶(accent-soft)·남은 것(ink) / 지금 세트는 테두리 accent, 쉬는 중이면 그 휴식 줄이 accent */}
        <p className="sr-only" role="status" aria-live="polite">
          {liveMsg}
        </p>
        <ol
          ref={listRef}
          className={s.rounds}
          aria-label={`오늘의 ${SETS_PER_EXERCISE}세트 — 지금 할 세트가 맨 위, 끝낸 세트는 맨 아래. ${skip === null ? "한 세트는 풀업과 푸시업" : `${exerciseKo(skip)}은 쉬는 중`}`}
        >
          {/* 한 줄로 편 배열(flatMap) — 행이 key로 옮겨 다녀야 DOM이 재사용되고 FLIP이 같은 요소를 움직인다 */}
          {order.flatMap((r, i) => {
            const pair = rounds[r];
            const first = pair?.[0];
            const last = pair?.[pair.length - 1];
            if (!pair || !first || !last) return [];
            const roundState = last.step < step ? "done" : first.step <= step && !resting ? "current" : "todo";
            const isHeld = held === r;
            // 이 세트 앞의 휴식 — 규칙은 엔진 stepFollowsSessionRest 하나. 지나간 휴식은 그리지 않는다(지금 쉬는 중 · 앞으로 쉴 것만)
            const restState = !stepFollowsSessionRest(first.step, skip)
              ? null
              : resting && step === first.step
                ? "current"
                : first.step > step
                  ? "todo"
                  : null;
            const stateKo =
              roundState === "done" ? "완료" : first.step <= step ? (resting ? "휴식 뒤 할 세트" : "지금 할 세트") : "남은 세트";
            const divider =
              i === doneFrom && i > 0 ? (
                <li key="done-divider" data-flip="done-divider" className={s.doneDivider} aria-hidden>
                  끝낸 세트
                </li>
              ) : null;
            const row = (
              <li key={`r${r}`} data-flip={`r${r}`} className={cx(s.roundItem, isHeld && s.holding)}>
                {restState && (
                  <p className={cx(s.restGap, restState === "current" && s.current)} aria-hidden>
                    {restState === "current" ? "지금 휴식 중" : "휴식"}
                  </p>
                )}
                <div className={cx(s.round, roundState === "done" && s.done, roundState === "current" && s.current, isHeld && s.celebrate)}>
                  <span className={s.roundName}>
                    {r + 1}세트<span className="sr-only"> · {stateKo}</span>
                  </span>
                  <span className={s.pair}>
                    {pair.map((st) => {
                      const cs = st.step < step ? "done" : st.step === step && !resting ? "current" : "todo";
                      return (
                        <span
                          key={st.step}
                          className={cx(s.cell, cs === "done" && s.done, cs === "current" && s.current)}
                          aria-current={cs === "current" ? "step" : undefined}
                        >
                          <span className={cx(s.mark, cs === "done" && popStep === st.step && s.pop)} aria-hidden>
                            {cs === "done" ? "✓" : cs === "current" ? "▶" : ""}
                          </span>
                          {exerciseKo(st.exercise)} {st.reps}회
                        </span>
                      );
                    })}
                  </span>
                  {isHeld && (
                    <>
                      <span className={s.burst} aria-hidden>
                        {BURST.map((b, k) => (
                          <i
                            key={k}
                            style={{ "--dx": `${b.dx}px`, "--dy": `${b.dy}px`, animationDelay: `${b.delay}ms` } as CSSProperties}
                          >
                            {b.e}
                          </i>
                        ))}
                      </span>
                      <span className={s.cheer} aria-hidden>
                        🎉 {r + 1}세트 완료!
                      </span>
                    </>
                  )}
                </div>
              </li>
            );
            return divider ? [divider, row] : [row];
          })}
        </ol>
      </div>
    </div>
  );
}
