/**
 * lib/ja-daily-line-seek.ts — 🗓️ 오늘의 일본어 원음 **줄 시각** 판정(SPEC §15-8-2) — 순수. 화면(`components/use-ja-daily-line-audio`)과
 * eval:ja-daily가 같이 본다. 런타임 import는 `lib/word-seek`(순수)뿐 — zod를 끌어오지 않는다(폰 번들).
 *
 * - 시각은 그 줄이 속한 원음 트랙 기준 정수 ms(`startMs`·`endMs`, 반입 계약 `lib/ja-daily-content.ts` — 서버가 쌍·순서·정수를 이미 검사했다).
 *   화면은 그래도 다시 본다(옛 저장본·손으로 고친 파일이 섞여도 엉뚱한 자리로 옮기지 않게).
 * - **트랙 길이는 기기만 안다** — 원음 길이(`duration`, 초)를 읽기 전이거나 길이가 이상하면 어느 줄도 원음으로 옮기지 않는다.
 *   `endMs`가 길이를 넘는 줄은 시각 없는 줄처럼 다룬다(끝으로 잘라 보내지 않는다). 압축 오디오 길이 추정 오차만큼(`JA_DAILY_DURATION_SLACK_MS`) 봐준다.
 * - 겹친 구간: 지금 위치가 든 줄이 여럿이면 **시작이 가장 늦은 줄**(같으면 뒤 줄). `endMs`는 강조 경계일 뿐 재생은 다음 줄로 이어 간다.
 * - 단어 탭: 줄 시작 + 글자 비율 × 줄 길이 − 0.3초(줄 시작 아래로 안 내려감 — `clipSeekMs`, §15-7-4). 일본어는 화면이 그리는
 *   **토큰 단위**로 맞춘다(`jaTokenStartChar` — 토큰 안 어디를 눌러도 그 토큰 머리).
 */
import { clipSeekMs, tidyFrac, wordStartFrac } from "./word-seek";

/** 원음 길이 추정 오차 허용(ms) — VBR mp3 등은 duration이 실제와 조금 다르다 */
export const JA_DAILY_DURATION_SLACK_MS = 250;

export interface JaDailyTimedLike {
  startMs?: number;
  endMs?: number;
}

export interface JaDailyLineSpan {
  startMs: number;
  endMs: number;
}

/** 길이와 무관하게 쓸 만한 시각 쌍이 있는가(정수·0 ≤ start < end) — 원음 길이를 읽기 전 판정(대기 이동)에 쓴다 */
export function jaDailyLineHasTiming(line: JaDailyTimedLike | null | undefined): boolean {
  if (!line) return false;
  const { startMs, endMs } = line;
  return typeof startMs === "number" && typeof endMs === "number" && Number.isInteger(startMs) && Number.isInteger(endMs) && startMs >= 0 && startMs < endMs;
}

/**
 * 이 기기 원음(`durationSec`)에서 쓸 수 있는 줄 구간 — 시각 없음·이상한 값·길이 미확정·범위 초과면 null.
 * 범위: `startMs < 길이`(시작이 원음 끝 뒤면 옮길 곳이 없다 — Codex review 4 #1) 그리고 `endMs ≤ 길이 + 여유`.
 */
export function jaDailyLineSpan(line: JaDailyTimedLike | null | undefined, durationSec: number | null | undefined): JaDailyLineSpan | null {
  if (!line || !jaDailyLineHasTiming(line)) return null;
  const startMs = line.startMs as number;
  const endMs = line.endMs as number;
  if (typeof durationSec !== "number" || !Number.isFinite(durationSec) || durationSec <= 0) return null;
  if (startMs >= durationSec * 1000) return null;
  if (endMs > durationSec * 1000 + JA_DAILY_DURATION_SLACK_MS) return null;
  return { startMs, endMs };
}

/** 지금 위치(ms)가 든 줄 번호(없으면 null) — 겹치면 시작이 가장 늦은 줄, 같으면 뒤 줄 */
export function jaDailyLineAt(lines: readonly JaDailyTimedLike[], posMs: number, durationSec: number | null | undefined): number | null {
  if (!Number.isFinite(posMs)) return null;
  let best: number | null = null;
  let bestStart = -1;
  lines.forEach((l, i) => {
    const sp = jaDailyLineSpan(l, durationSec);
    if (!sp || posMs < sp.startMs || posMs >= sp.endMs) return;
    if (sp.startMs >= bestStart) {
      best = i;
      bestStart = sp.startMs;
    }
  });
  return best;
}

/** 이 목록에 원음으로 옮길 수 있는 줄이 하나라도 있는가(길이를 안 뒤) */
export function jaDailyHasTimedLine(lines: readonly JaDailyTimedLike[], durationSec: number | null | undefined): boolean {
  return lines.some((l) => jaDailyLineSpan(l, durationSec) !== null);
}

/** 글자 번호를 그 글자가 든 토큰의 첫 글자 번호로. 줄 끝 뒤(캐럿이 마지막 글자 뒤)는 마지막 토큰 머리. 토큰이 없거나 음수면 그대로 */
export function jaTokenStartChar(tokens: readonly { surface: string }[] | null | undefined, charIndex: number): number {
  if (!tokens || tokens.length === 0 || !Number.isFinite(charIndex) || charIndex < 0) return charIndex;
  let at = 0;
  let last = 0;
  for (const t of tokens) {
    const len = t.surface.length;
    if (len === 0) continue;
    if (charIndex < at + len) return at;
    last = at;
    at += len;
  }
  return last;
}

/** 줄 안 탭 위치 비율(0~1) — 토큰이 있으면 토큰 머리로 맞춘 뒤 글자 무게 비율 */
export function jaDailyTapFrac(text: string, charIndex: number | null, tokens?: readonly { surface: string }[] | null): number {
  if (charIndex === null) return 0;
  return tidyFrac(wordStartFrac(text, jaTokenStartChar(tokens, charIndex)));
}

/** 줄 탭(frac 0) = 줄 시작, 단어 탭 = `clipSeekMs` */
export function jaDailyLineSeekMs(span: JaDailyLineSpan, frac = 0): number {
  return frac > 0 ? clipSeekMs(span.startMs, span.endMs, frac) : span.startMs;
}
