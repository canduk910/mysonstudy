/**
 * ⏪/⏩ 건너뛰기의 순수 규칙(SPEC §15-6·§15-7) — 화면(SeekBar·RecordingPlayer·useQueueSeek)과 eval:speech가 같이 본다.
 *
 * - 폭: 2·5·10초 또는 직접 1~120초 정수(`normalizeSeekStep`).
 * - 원음 `<audio>` 위치: `seekTarget` — 0 아래·길이 위는 자른다(길이 Infinity면 아래만).
 * - 합성 이어 읽기(speakQueue): 같은 조각 안은 `seekCurrentQueueItem`이 옮기고, 경계를 넘으면 `planQueueSeek`가
 *   "어느 조각부터 다시 걸지"를 정한다(혼합안 — 큐 안에서 점프하지 않는다, `_workspace/codex_design_common-seek_1.md`).
 */

import type { QueueSeekResult } from "./speech";

export const SEEK_STEP_PRESETS = [2, 5, 10] as const;
export const SEEK_STEP_MIN = 1;
export const SEEK_STEP_MAX = 120;
export const SEEK_STEP_DEFAULT = 5;

/** 저장값·입력값을 1~120 정수 초로. 이상하면 null */
export function normalizeSeekStep(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  if (r < SEEK_STEP_MIN || r > SEEK_STEP_MAX) return null;
  return r;
}

/** 지금 위치에서 delta초 옮긴 위치(0 ~ 길이). 길이를 모르면(Infinity·NaN) 아래만 자른다. 길이 0이면 0 */
export function seekTarget(current: number, delta: number, duration: number): number {
  const cur = Number.isFinite(current) ? current : 0;
  let t = cur + delta;
  if (t < 0) t = 0;
  if (Number.isFinite(duration) && duration >= 0 && t > duration) t = duration;
  return t;
}

/** 경계 처리 결과 — 아무것도 안 함 / 그 인덱스부터 다시 / 끝(마지막 조각에서 ⏩ = 완주와 같게) */
export type QueueSeekPlan = { kind: "none" } | { kind: "restart"; index: number } | { kind: "finish" };

/**
 * 조각 안 이동 결과(`seekCurrentQueueItem`)를 보고 다음 동작을 정한다(§15-7-3).
 * - "moved"·"none" → 아무것도 안 함
 * - "before" → 앞 조각(빈 조각 건너뜀). 첫 조각이면 그 조각 처음
 * - "after" → 다음 조각(빈 조각 건너뜀). 없으면 끝
 * - "unseekable"(기기 음성·쉼·합성 대기) → ⏪ 그 조각 처음, ⏩ 다음 조각(없으면 끝)
 * `current`는 지금 조각의 원래 인덱스, `isEmpty(i)`는 소리 없는 조각(공백 — 큐가 건너뛰는 것).
 */
export function planQueueSeek(
  result: QueueSeekResult,
  deltaSec: number,
  current: number,
  count: number,
  isEmpty: (i: number) => boolean = () => false,
): QueueSeekPlan {
  if (result === "moved" || result === "none") return { kind: "none" };
  if (!Number.isFinite(current) || current < 0 || current >= count) return { kind: "none" };
  const prev = (): number | null => {
    for (let j = current - 1; j >= 0; j--) if (!isEmpty(j)) return j;
    return null;
  };
  const next = (): number | null => {
    for (let j = current + 1; j < count; j++) if (!isEmpty(j)) return j;
    return null;
  };
  const forward = result === "after" || (result === "unseekable" && deltaSec > 0);
  if (forward) {
    const n = next();
    return n === null ? { kind: "finish" } : { kind: "restart", index: n };
  }
  if (result === "before") {
    const p = prev();
    return { kind: "restart", index: p ?? current };
  }
  return { kind: "restart", index: current }; // unseekable + ⏪ → 그 조각 처음
}
