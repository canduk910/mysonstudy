"use client";

/**
 * 합성 이어 읽기·따라 말하기 체인의 ⏪/⏩(SPEC §15-7-3) — "조각 안 이동 → 결과에 따라 화면이 다시 건다"를 한 곳에.
 *
 * 1. `seekCurrentQueueItem(delta)`로 지금 클라우드 조각 안에서 옮겨 본다("moved"면 끝).
 * 2. 경계를 넘었거나(before/after) 옮길 수 없으면(unseekable — 기기 음성·쉼·합성 대기) `planQueueSeek`가 정한 조각부터
 *    화면의 `restart(index)`를 **이 탭 핸들러 안에서 동기로** 부른다(실행 번호 올리기·speakQueue는 화면 몫 — iOS 재생 잠금).
 *    마지막 조각에서 ⏩면 `finish()`(완주와 같게).
 *
 * 단어 탭은 화면이 `restart(index, { frac })`를 바로 부른다 — 위치 찾기는 `lib/word-seek.ts`, 탭 자리 글자 번호는 `tapCharIndex`.
 */

import { useCallback, useRef } from "react";
import { seekCurrentQueueItem, speak, speakQueue } from "@/lib/speech";
import { planQueueSeek } from "@/lib/seek";
import { WORD_SEEK_LEAD_SEC, locateWordInPieces } from "@/lib/word-seek";

export interface QueueSeekTarget {
  /** 지금 조각(원래 인덱스). null이면 재생 중이 아니다 — 아무것도 안 한다 */
  current: number | null;
  /** 조각 수 */
  count: number;
  /** 소리 없는 조각(큐가 건너뛰는 공백) */
  isEmpty?: (i: number) => boolean;
  /** 그 조각부터 다시 건다 — ⚠️ 동기로 speakQueue까지(탭 핸들러 안) */
  restart: (index: number) => void;
  /** 마지막 조각에서 ⏩ — 완주와 같게 정리 */
  finish: () => void;
}

/** 한 번 건너뛴다(탭 핸들러 안에서 부른다) */
export function seekQueue(deltaSec: number, t: QueueSeekTarget): void {
  if (t.current === null) return;
  const r = seekCurrentQueueItem(deltaSec);
  const plan = planQueueSeek(r, deltaSec, t.current, t.count, t.isEmpty);
  if (plan.kind === "restart") t.restart(plan.index);
  else if (plan.kind === "finish") t.finish();
}

/** 렌더마다 새 대상을 주되 콜백은 안정적으로(SeekBar의 onSeek) */
export function useQueueSeek(target: QueueSeekTarget): (deltaSec: number) => void {
  const ref = useRef(target);
  ref.current = target;
  return useCallback((deltaSec: number) => seekQueue(deltaSec, ref.current), []);
}

/**
 * 탭한 자리의 글자 번호 — `container`의 글자들(후리가나 `<rt>`·`<rp>`는 빼고) 중 몇 번째인가. 못 정하면 null.
 * 줄 전체가 `<button>`인 곳(버튼 안 버튼 금지)에서도 쓸 수 있게 단어마다 요소를 만들지 않고 탭 좌표로 찾는다.
 */
export function tapCharIndex(clientX: number, clientY: number, container: HTMLElement): number | null {
  if (typeof document === "undefined") return null;
  let node: Node | null = null;
  let offset = 0;
  const d = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  try {
    if (typeof d.caretPositionFromPoint === "function") {
      const p = d.caretPositionFromPoint(clientX, clientY);
      if (p) {
        node = p.offsetNode;
        offset = p.offset;
      }
    } else if (typeof d.caretRangeFromPoint === "function") {
      const r = d.caretRangeFromPoint(clientX, clientY);
      if (r) {
        node = r.startContainer;
        offset = r.startOffset;
      }
    }
  } catch {
    return null;
  }
  if (!node || !container.contains(node) || node.nodeType !== Node.TEXT_NODE) return null;
  const skip = (n: Node) => {
    const el = n.parentElement;
    return !!el && !!el.closest("rt, rp") && container.contains(el.closest("rt, rp"));
  };
  if (skip(node)) return null;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let count = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (skip(n)) continue;
    if (n === node) return count + offset;
    count += n.textContent?.length ?? 0;
  }
  return null;
}

/** 위 글자 번호에 대응하는 `container`의 글자(`<rt>`·`<rp>` 뺀 것) */
export function visibleText(container: HTMLElement): string {
  if (typeof document === "undefined") return container.textContent ?? "";
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let out = "";
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (el && el.closest("rt, rp") && container.contains(el.closest("rt, rp"))) continue;
    out += n.textContent ?? "";
  }
  return out;
}

/**
 * 탭 이벤트 → 읽기 조각 안 위치. `container`(보통 e.currentTarget)에 그린 줄에서 탭한 단어를 `pieces`에서 찾는다(`locateWordInPieces`).
 * 단어가 아닌 곳(여백·이모지)·찾지 못함이면 null — 화면은 기존 동작을 그대로 둔다.
 */
export function wordTapTarget(
  e: { clientX: number; clientY: number; currentTarget: EventTarget | null },
  pieces: readonly string[],
  lang: string,
): { piece: number; frac: number } | null {
  const el = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
  if (!el) return null;
  const idx = tapCharIndex(e.clientX, e.clientY, el);
  if (idx === null) return null;
  return locateWordInPieces(visibleText(el), idx, pieces, lang);
}

/** 탭한 자리의 단어가 줄 `text`의 어디쯤인가(0~1, 못 정하면 0). 줄 글자는 `[data-tap-text]` 요소 안(`<rt>`는 뺀다) */
export function tapFrac(e: { clientX: number; clientY: number; target: EventTarget | null }, text: string, lang: string): number {
  const el = e.target instanceof Element ? (e.target.closest("[data-tap-text]") as HTMLElement | null) : null;
  if (!el) return 0;
  const idx = tapCharIndex(e.clientX, e.clientY, el);
  if (idx === null) return 0;
  return locateWordInPieces(visibleText(el), idx, [text.trim()], lang)?.frac ?? 0;
}

/**
 * 줄 탭 = 그 줄 합성 음성(기존 동작)을 **탭한 단어 근처부터**로 넓힌다(§15-7-4 ② — 아무것도 안 돌 때의 줄 탭).
 * 줄 글자는 `[data-tap-text]` 요소 안(후리가나 `<rt>`는 뺀다). 단어를 못 정하거나 문장 머리면 예전처럼 `speak(text)`.
 * 위치는 클라우드 조각에만 먹는다 — 기기 음성(일본어 기본)은 그 줄 처음부터. ⚠️ 탭 핸들러 안에서 동기로.
 */
export function speakLineFromTap(e: { clientX: number; clientY: number; target: EventTarget | null }, text: string, lang = "ja-JP"): void {
  const t = text.trim();
  if (!t) return;
  speakLineFrac(t, tapFrac(e, t, lang), lang);
}

/**
 * 그 줄 합성 음성을 비율 `frac` 자리부터(0이면 `speak` 그대로). 탭이 끝난 뒤(원음 `play()` 거절 대체, §15-8-2) 부를 때는
 * 탭 안에서 `unlockSpeechPlayback()`을 미리 불러 두어야 iOS에서 소리가 난다.
 */
export function speakLineFrac(text: string, frac: number, lang = "ja-JP"): void {
  const t = text.trim();
  if (!t) return;
  if (frac > 0) speakQueue([{ text: t, lang }], {}, { startOffsetFrac: frac, startLeadSec: WORD_SEEK_LEAD_SEC });
  else speak(t, lang);
}
