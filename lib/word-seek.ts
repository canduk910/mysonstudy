/**
 * 자막 단어 탭 → 그 자리부터(SPEC §15-7-4) — 순수 함수. 화면(TappableLine 위임 탭)·eval:speech가 같이 본다.
 *
 * **추정이다.** 정확한 단어 시각 데이터는 어디에도 없다(합성 음성은 시각을 돌려주지 않고, 영어회화 원음은 문장 구간까지만).
 * 그래서 글자 비율(공백·구두점 무게 0, 글자 무게 1)로 그 단어가 문장의 어디쯤인지 잡고, **0.3초 앞에서** 시작해 단어 머리가
 * 잘리지 않게 한다. 숫자·약어(읽는 길이가 글자 수와 다르다)·문장 앞 무음·일본어 한자(읽기가 글자보다 길다)에서 추정이 흔들린다.
 */

/** 단어 머리가 잘리지 않게 앞당기는 시간(초) */
export const WORD_SEEK_LEAD_SEC = 0.3;
/** 이보다 앞이면 그냥 문장 처음부터(앞당김을 빼면 어차피 0 근처) */
const FRAC_FLOOR = 0.02;

export interface TappableWord {
  word: string;
  /** 원문에서 시작 글자 위치(포함) */
  start: number;
  /** 끝 글자 위치(제외) */
  end: number;
}

/** 무게 1인 글자 — 문자·숫자(공백·구두점·기호는 0) */
const WEIGHTED = /[\p{L}\p{N}]/u;
/** 영어 단어 한 덩어리 — 글자·숫자와 사이의 ' ’ - */
const EN_WORD = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

function isJa(lang: string): boolean {
  return /^ja/i.test(lang);
}

/**
 * 탭할 수 있는 단어. 영어(그 밖 공백 언어) = 공백·구두점 경계 단어. 일본어 = 화면이 그리는 토큰이 따로 없으면 **줄 하나**(줄 단위만).
 */
export function splitTappableWords(text: string, lang: string): TappableWord[] {
  const t = text ?? "";
  if (isJa(lang)) {
    const lead = t.length - t.trimStart().length;
    const body = t.trim();
    return body ? [{ word: body, start: lead, end: lead + body.length }] : [];
  }
  const out: TappableWord[] = [];
  for (const m of t.matchAll(EN_WORD)) {
    out.push({ word: m[0], start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  }
  return out;
}

function weightOf(s: string): number {
  let n = 0;
  for (const ch of s) if (WEIGHTED.test(ch)) n++;
  return n;
}

/** `charIndex` 앞의 무게 ÷ 전체 무게(0~1). 무게가 없으면 0 */
export function wordStartFrac(text: string, charIndex: number): number {
  const t = text ?? "";
  const total = weightOf(t);
  if (total === 0) return 0;
  const i = Math.max(0, Math.min(t.length, Math.floor(charIndex)));
  const f = weightOf(t.slice(0, i)) / total;
  return Math.max(0, Math.min(1, f));
}

/** 너무 앞이면 0(문장 처음) — 그 밖은 그대로. 1 이상은 넘기지 않는다 */
export function tidyFrac(frac: number): number {
  if (!Number.isFinite(frac) || frac < FRAC_FLOOR) return 0;
  return Math.min(frac, 0.98);
}

/**
 * 원음 구간(영어회화 `EnTalkClip`)에서 단어 시각(ms) — `startMs + frac × 길이 − 0.3초`, 구간 시작 아래로 내려가지 않는다.
 */
export function clipSeekMs(startMs: number, endMs: number, frac: number): number {
  const len = Math.max(0, endMs - startMs);
  const f = tidyFrac(frac);
  if (f === 0) return startMs;
  const t = startMs + f * len - WORD_SEEK_LEAD_SEC * 1000;
  return Math.max(startMs, Math.round(t));
}

function norm(w: string): string {
  return w.toLowerCase().replace(/[’]/g, "'");
}

/**
 * 화면에 그린 줄(`display`)의 `charIndex` 자리 단어를 읽기 조각들(`pieces` — 정리·쪼개기를 거쳐 글자가 조금 다를 수 있다)에서 찾는다.
 * → `{ piece: 조각 번호(pieces 안), frac: 그 조각 안 시작 비율 }`. 못 찾으면 null.
 *
 * 영어: 탭한 단어가 줄에서 몇 번째 같은 단어인지(k)를 세고, 조각들을 이어 본 단어열에서 k번째 같은 단어를 찾는다(없으면 마지막 것).
 * 그래도 없거나 일본어면 **무게 비율**로 옮긴다(줄 안 비율 → 조각들 누적 무게).
 */
export function locateWordInPieces(display: string, charIndex: number, pieces: readonly string[], lang: string): { piece: number; frac: number } | null {
  if (pieces.length === 0) return null;
  if (!isJa(lang)) {
    const words = splitTappableWords(display, lang);
    const hitIdx = words.findIndex((w) => charIndex >= w.start && charIndex < w.end);
    // 단어 사이(공백·구두점)를 탭하면 다음 단어, 줄 끝 구두점 뒤라 다음 단어가 없으면 그 줄 마지막 단어(Codex review 2 P3)
    let at = hitIdx >= 0 ? hitIdx : words.findIndex((w) => w.start >= charIndex);
    if (at < 0 && words.length > 0) at = words.length - 1;
    if (at >= 0) {
      const target = norm(words[at].word);
      const k = words.slice(0, at).filter((w) => norm(w.word) === target).length;
      const hits: { piece: number; start: number }[] = [];
      pieces.forEach((p, pi) => {
        for (const w of splitTappableWords(p, lang)) if (norm(w.word) === target) hits.push({ piece: pi, start: w.start });
      });
      if (hits.length > 0) {
        const h = hits[Math.min(k, hits.length - 1)];
        return { piece: h.piece, frac: tidyFrac(wordStartFrac(pieces[h.piece], h.start)) };
      }
    }
  }
  // 비율 — 줄 안 위치를 조각들의 누적 무게에 옮긴다
  const f = wordStartFrac(display, charIndex);
  const weights = pieces.map(weightOf);
  const total = weights.reduce((a, b) => a + b, 0);
  if (total === 0) return { piece: 0, frac: 0 };
  let goal = f * total;
  let lastWeighted = -1;
  for (let i = 0; i < pieces.length; i++) {
    const w = weights[i];
    if (w === 0) continue;
    lastWeighted = i;
    if (goal < w) return { piece: i, frac: tidyFrac(Math.min(1, goal / w)) };
    goal -= w;
  }
  // 끝(f = 1)이거나 뒤 조각들이 무게 0(구두점뿐)이면 — 첫 조각으로 돌아가지 않고 마지막 소리 조각의 끝 근처
  return lastWeighted >= 0 ? { piece: lastWeighted, frac: tidyFrac(1) } : { piece: 0, frac: 0 };
}
