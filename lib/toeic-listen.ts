/**
 * lib/toeic-listen.ts — 표현집 **전체 듣기** 대본 순수 함수 (docs/harness/toeic.md §6-3)
 *
 * `buildToeicListenScript(set, mode)` → `{text, lang, entryIndex}[]`. 재생은 화면이 speakQueue로 한다(SPEC §18 관용구 —
 * 탭 안에서 동기 호출, onItem으로 지금 읽는 카드 강조). 화면은 판단하지 않고 이 대본을 소비만 한다.
 *
 * - 모드 ① basic: 표현(en) → 뜻(ko) → 예문(en) ② with-use: ①에 useIn 문장(en) 추가 ③ english-only: 표현·예문·useIn·followUp(en) — 따라 말하기용
 * - 300자(TTS_TEXT_MAX_CHARS)를 넘는 조각은 splitForTts(lib/tts-split.ts)로 문장 단위로 나눈다.
 * - 영어 조각은 trim만 한다 — 카드의 🔊 `speak(text, "en-US")`·프리페치와 글자까지 같아야 캐시가 맞는다.
 *   한국어 뜻은 물결표(~·〜·～, 교재의 "~에 따르다" 자리 표시)를 지우고 공백을 접는다(TTS가 기호를 읽지 않게).
 * - lang은 항상 명시한다(한국어를 영어 음성으로 읽는 실수 방지, §6-1 소리 규칙).
 *
 * ⚠️ 클라이언트 번들 안전: 런타임 import는 순수 모듈(tts-shared·tts-split)뿐, lib/ai는 `import type`만.
 */

import { TTS_TEXT_MAX_CHARS } from "./tts-shared";
import { splitForTts } from "./tts-split";
import type { ToeicPart } from "./ai/toeic/schemas";

export const TOEIC_LISTEN_MODES = ["basic", "with-use", "english-only"] as const;
export type ToeicListenMode = (typeof TOEIC_LISTEN_MODES)[number];

export const TOEIC_LISTEN_MODE_LABELS_KO: Record<ToeicListenMode, string> = {
  basic: "표현·뜻·예문",
  "with-use": "활용 문장까지",
  "english-only": "영어만",
};

export interface ToeicListenPiece {
  text: string;
  lang: "en-US" | "ko-KR";
  /** 강조할 카드(세트 entries 위치) */
  entryIndex: number;
}

/** 대본이 읽는 최소 모양(ToeicSetRecord가 구조적으로 만족) */
export interface ToeicListenSource {
  entries: readonly {
    expression: string;
    meaningKo: string;
    example: string | null;
    points: {
      useIn: readonly { part: ToeicPart; sentence: string }[];
      followUp: { en: string };
    } | null;
  }[];
}

/** 한국어 뜻을 TTS용으로 — 물결표 제거·공백 접기 */
export function cleanKoForListen(text: string): string {
  return text.replace(/[~〜～]/g, " ").replace(/\s+/g, " ").trim();
}

/** 전체 듣기 대본(§6-3). 빈 조각은 넣지 않는다. */
export function buildToeicListenScript(set: ToeicListenSource, mode: ToeicListenMode): ToeicListenPiece[] {
  const out: ToeicListenPiece[] = [];
  const push = (raw: string | null | undefined, lang: ToeicListenPiece["lang"], entryIndex: number) => {
    const t = lang === "ko-KR" ? cleanKoForListen(raw ?? "") : (raw ?? "").trim();
    if (!t) return;
    for (const text of splitForTts(t, TTS_TEXT_MAX_CHARS)) out.push({ text, lang, entryIndex });
  };

  set.entries.forEach((e, i) => {
    push(e.expression, "en-US", i);
    if (mode !== "english-only") push(e.meaningKo, "ko-KR", i);
    push(e.example, "en-US", i);
    if (mode === "with-use" || mode === "english-only") {
      for (const u of e.points?.useIn ?? []) push(u.sentence, "en-US", i);
    }
    if (mode === "english-only") push(e.points?.followUp.en, "en-US", i);
  });
  return out;
}

/**
 * 카드에 그린 영어 한 줄(표현·예문·활용 문장)이 대본의 어느 조각들인가(SPEC §15-7-4 단어 탭) — 그 카드(entryIndex)의 en-US 조각 중
 * 이 줄을 `buildToeicListenScript`와 같은 규칙(trim + splitForTts)으로 나눈 조각들과 **글자까지 같은 연속 구간**의 대본 번호.
 * 대본에 없는 줄(기본 모드의 활용 문장 등)이면 null — 화면은 그 줄에 탭 이동을 걸지 않는다.
 * 같은 카드의 다른 줄(표현 "the"와 예문의 "the")로 새지 않게 후보를 그 줄 조각으로만 좁히는 것이 목적이다.
 */
export function listenPiecesForLine(script: readonly ToeicListenPiece[], entryIndex: number, line: string | null | undefined): number[] | null {
  const t = (line ?? "").trim();
  if (!t) return null;
  const parts = splitForTts(t, TTS_TEXT_MAX_CHARS);
  if (parts.length === 0) return null;
  for (let i = 0; i + parts.length <= script.length; i++) {
    let ok = true;
    for (let k = 0; k < parts.length; k++) {
      const p = script[i + k];
      if (p.entryIndex !== entryIndex || p.lang !== "en-US" || p.text !== parts[k]) {
        ok = false;
        break;
      }
    }
    if (ok) return parts.map((_, k) => i + k);
  }
  return null;
}
