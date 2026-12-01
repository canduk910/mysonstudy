/**
 * lib/ja-weak-words.ts — 🤔 헷갈린 단어 모음의 **순수 규칙** (docs/SPEC.md §23-12). AI·저장·시계 없음.
 *
 * 오늘의 복습 일정 이력(`reviewSchedules.history`)에서 헷갈렸어요·몰랐어요를 한 번이라도 고른 일본어 단어를 담고(오늘의 일본어 `ja-n5-word`
 * · 단어장 `ja-word`), 같은 단어를 합치고, 거르고, 차례를 정한다. 단어 내용은 복습 카드(`ReviewSourceItem` — lib/review-sources 어댑터 산출)에서만
 * 온다 — 여기서 원본(반입 내용·단어장 문서)을 다시 해석하지 않는다. 화면 목록과 인쇄 표는 같은 `selectJaWeakWords` 결과 하나를 쓴다.
 *
 * ⚠️ 클라이언트·eval 안전: 런타임 import 0(타입만).
 */

import type { ReviewJudge, ReviewKind, ReviewScheduleRecord } from "./review-schedule";
import type { ReviewCard, ReviewRubyToken, ReviewSourceItem } from "./review-sources";

/** 출처 — 오늘의 일본어(N5 단어) / JLPT 단어장. 칩·뜻 차례도 이 순서 */
export const JA_WEAK_SOURCES = ["daily", "book"] as const;
export type JaWeakSource = (typeof JA_WEAK_SOURCES)[number];

export const JA_WEAK_SOURCE_LABEL_KO: Readonly<Record<JaWeakSource, string>> = { daily: "오늘의 일본어", book: "단어장" };
const SOURCE_KIND: Readonly<Record<JaWeakSource, ReviewKind>> = { daily: "ja-n5-word", book: "ja-word" };

/** 담는 판정 두 가지 */
export type JaWeakJudge = Extract<ReviewJudge, "unsure" | "forgot">;
export const JA_WEAK_JUDGE_LABEL_KO: Readonly<Record<ReviewJudge, string>> = { got: "맞췄어요", unsure: "헷갈렸어요", forgot: "몰랐어요" };

/** 출처 하나의 값 — 출처를 고르면 이것만으로 거르고·차례를 정하고·보인다(합치지 않는다) */
export interface JaWeakSourceView extends JaWeakTally {
  meaningKo: string;
  example: NonNullable<ReviewSourceItem["example"]> | null;
}

/** 한 줄. 위쪽 값은 "전체"의 합친 값이고, 출처를 고르면 `jaWeakRowsOf`가 `bySource` 값으로 바꾼다 */
export interface JaWeakWord extends JaWeakSourceView {
  /** 화면 key — 표기+읽기 */
  key: string;
  word: string;
  reading: string;
  ruby: ReviewRubyToken[] | null;
  speak: ReviewCard["speak"];
  /** 헷갈림·모름이 있는 출처만 */
  sources: JaWeakSource[];
  /** `sources`에 있는 출처의 값 */
  bySource: Partial<Record<JaWeakSource, JaWeakSourceView>>;
}

export interface JaWeakWordList {
  words: JaWeakWord[];
  /** 일정은 있는데 원본을 찾지 못한 단어 수(읽기 실패한 출처는 세지 않는다) */
  missing: number;
  /** 원본 읽기가 실패한 출처(읽어야 했던 출처만 — jaWeakSourcesNeeded) */
  failed: JaWeakSource[];
}

// ---------------------------------------------------------------------------
// 담기
// ---------------------------------------------------------------------------

export interface JaWeakTally {
  unsure: number;
  forgot: number;
  lastJudge: ReviewJudge;
  /** 마지막 판정 KST 일자(이력이 비고 날짜도 없으면 null) */
  lastOn: string | null;
  /** 마지막 판정 시각 ISO — 합칠 때 비교 */
  lastAt: string;
  /** 마지막으로 헷갈림·모름을 고른 시각 ISO — "최근에 헷갈린 순"(맞췄어요뿐이면 빈 글자) */
  lastWeakAt: string;
}

/** 이 종류가 모음의 출처인가(한자·다른 영역은 null) */
export function jaWeakSourceOfKind(kind: ReviewKind): JaWeakSource | null {
  return JA_WEAK_SOURCES.find((s) => SOURCE_KIND[s] === kind) ?? null;
}
export function jaWeakKindOfSource(source: JaWeakSource): ReviewKind {
  return SOURCE_KIND[source];
}

/** 헷갈림·모름이 있는가 */
const isWeak = (t: JaWeakTally) => t.unsure + t.forgot > 0;

/** 일정 하나 → 횟수·마지막 판정(맞췄어요뿐이어도 0회로). 판정이 없거나 담는 종류가 아니면 null */
function judgedTally(s: ReviewScheduleRecord): JaWeakTally | null {
  if (s.area !== "japanese" || jaWeakSourceOfKind(s.kind) === null) return null;
  if (s.history.length === 0) {
    if (s.lastJudge === null) return null;
    return {
      unsure: s.lastJudge === "unsure" ? 1 : 0,
      forgot: s.lastJudge === "forgot" ? 1 : 0,
      lastJudge: s.lastJudge,
      lastOn: s.lastReviewedOn,
      lastAt: s.updatedAt,
      lastWeakAt: s.lastJudge === "got" ? "" : s.updatedAt,
    };
  }
  let unsure = 0;
  let forgot = 0;
  let last = s.history[0];
  let lastWeakAt = "";
  for (const h of s.history) {
    if (h.at >= last.at) last = h;
    if (h.judge === "got") continue;
    if (h.judge === "unsure") unsure += 1;
    else forgot += 1;
    if (h.at > lastWeakAt) lastWeakAt = h.at;
  }
  return { unsure, forgot, lastJudge: last.judge, lastOn: last.on, lastAt: last.at, lastWeakAt };
}

/** 담는 단어의 집계 — 헷갈림·모름이 한 번도 없으면 null */
export function jaWeakTally(s: ReviewScheduleRecord): JaWeakTally | null {
  const t = judgedTally(s);
  return t !== null && isWeak(t) ? t : null;
}

/**
 * 읽을 출처. 담을 단어가 하나도 없으면 아무것도 읽지 않는다. 있으면 맞췄어요뿐인 출처도 읽는다 —
 * 같은 단어의 마지막 판정이 그쪽일 수 있고, 읽기(발음)는 원본에만 있어 일정만으로는 같은 단어인지 모른다.
 */
export function jaWeakSourcesNeeded(schedules: readonly ReviewScheduleRecord[]): JaWeakSource[] {
  if (!schedules.some((s) => jaWeakTally(s) !== null)) return [];
  return JA_WEAK_SOURCES.filter((src) => schedules.some((s) => s.kind === SOURCE_KIND[src] && judgedTally(s) !== null));
}

// ---------------------------------------------------------------------------
// 합치기
// ---------------------------------------------------------------------------

const norm = (s: string) => s.normalize("NFC").trim();
const meaningKey = (s: string) => norm(s).replace(/\s+/g, " ");
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * 일정 + 복습 카드(원본) → 모음. `items` = 출처별 어댑터 산출(읽기 실패한 출처는 null).
 * 표기와 읽기가 모두 같으면 한 줄(횟수 합 · 마지막 판정은 시각이 늦은 것 · 뜻이 다르면 둘 다), 읽기가 다르면 두 줄.
 * 맞췄어요뿐인 항목은 줄을 만들지 않고 마지막 판정에만 든다. 출처별 값은 `bySource`에 따로 남긴다.
 */
export function buildJaWeakWords(input: {
  schedules: readonly ReviewScheduleRecord[];
  items: Readonly<Record<JaWeakSource, readonly ReviewSourceItem[] | null>>;
}): JaWeakWordList {
  const needed = jaWeakSourcesNeeded(input.schedules);
  let missing = 0;
  const failed = new Set<JaWeakSource>();
  const byKey = new Map<string, ReviewSourceItem>();
  for (const src of JA_WEAK_SOURCES) for (const it of input.items[src] ?? []) if (!byKey.has(it.card.itemKey)) byKey.set(it.card.itemKey, it);

  type Part = { source: JaWeakSource; tally: JaWeakTally; item: ReviewSourceItem; word: string; reading: string };
  const groups = new Map<string, Part[]>();
  for (const s of input.schedules) {
    const tally = judgedTally(s);
    const source = jaWeakSourceOfKind(s.kind);
    if (tally === null || source === null || !needed.includes(source)) continue;
    if (input.items[source] === null) {
      failed.add(source);
      continue;
    }
    const item = byKey.get(s.itemKey);
    if (!item) {
      if (isWeak(tally)) missing += 1;
      continue;
    }
    const word = norm(item.card.answer.main);
    const reading = norm(item.card.answer.sub ?? item.card.answer.main);
    const key = `${word}|${reading}`;
    const list = groups.get(key);
    const part = { source, tally, item, word, reading };
    if (list) list.push(part);
    else groups.set(key, [part]);
  }

  // 횟수는 합, 마지막 판정은 맞췄어요뿐인 항목까지 보고, 뜻·예문은 헷갈림·모름이 있는 항목에서만
  const viewOf = (parts: readonly Part[]): JaWeakSourceView => {
    const weak = parts.filter((p) => isWeak(p.tally));
    const last = parts.reduce((x, p) => (p.tally.lastAt > x.tally.lastAt ? p : x)).tally;
    const meanings = new Map<string, string>();
    for (const p of weak) {
      const m = p.item.card.cue.main;
      if (!meanings.has(meaningKey(m))) meanings.set(meaningKey(m), m);
    }
    return {
      unsure: weak.reduce((n, p) => n + p.tally.unsure, 0),
      forgot: weak.reduce((n, p) => n + p.tally.forgot, 0),
      lastJudge: last.lastJudge,
      lastOn: last.lastOn,
      lastAt: last.lastAt,
      lastWeakAt: weak.reduce((m, p) => (p.tally.lastWeakAt > m ? p.tally.lastWeakAt : m), ""),
      meaningKo: [...meanings.values()].join(" / "),
      example: weak.find((p) => p.item.example)?.item.example ?? null,
    };
  };

  const words: JaWeakWord[] = [];
  for (const [key, parts] of groups) {
    parts.sort((a, b) => JA_WEAK_SOURCES.indexOf(a.source) - JA_WEAK_SOURCES.indexOf(b.source) || cmp(a.item.card.itemKey, b.item.card.itemKey));
    const weak = parts.filter((p) => isWeak(p.tally));
    if (weak.length === 0) continue;
    const sources = JA_WEAK_SOURCES.filter((s) => weak.some((p) => p.source === s));
    const rubies = weak.map((p) => p.item.card.answer.ruby).filter((r): r is ReviewRubyToken[] => r !== null && r.some((t) => t.reading !== null));
    words.push({
      ...viewOf(parts),
      key,
      word: weak[0].word,
      reading: weak[0].reading,
      ruby: rubies[0] ?? null,
      speak: weak[0].item.card.speak,
      sources,
      bySource: Object.fromEntries(sources.map((s) => [s, viewOf(parts.filter((p) => p.source === s))])),
    });
  }
  return { words: sortJaWeakWords(words, "recent"), missing, failed: JA_WEAK_SOURCES.filter((s) => failed.has(s)) };
}

// ---------------------------------------------------------------------------
// 거르기 · 차례 · 주소 쿼리
// ---------------------------------------------------------------------------

export interface JaWeakFilter {
  src: "all" | JaWeakSource;
  judge: "all" | JaWeakJudge;
  /** 아직 헷갈리는 것만 — 마지막 판정이 맞췄어요가 아닌 것 */
  now: boolean;
}
export const JA_WEAK_FILTER_DEFAULT: Readonly<JaWeakFilter> = { src: "all", judge: "all", now: false };

export const JA_WEAK_SORTS = ["recent", "most"] as const;
export type JaWeakSort = (typeof JA_WEAK_SORTS)[number];
export const JA_WEAK_SORT_LABEL_KO: Readonly<Record<JaWeakSort, string>> = { recent: "최근에 헷갈린 순", most: "많이 헷갈린 순" };

/** 고른 출처의 줄 — 전체면 합친 값 그대로, 출처를 고르면 그 출처의 값·뜻·예문·칩만 */
export function jaWeakRowsOf(words: readonly JaWeakWord[], src: JaWeakFilter["src"]): JaWeakWord[] {
  if (src === "all") return [...words];
  return words.flatMap((w) => {
    const v = w.bySource[src];
    return v ? [{ ...w, ...v, sources: [src] }] : [];
  });
}

/** 거르기 — 판정·아직은 고른 출처의 값으로 본다. 돌려주는 줄도 그 출처의 값이다 */
export function filterJaWeakWords(words: readonly JaWeakWord[], f: JaWeakFilter): JaWeakWord[] {
  return jaWeakRowsOf(words, f.src).filter((w) => (f.judge === "all" || w[f.judge] > 0) && (!f.now || w.lastJudge !== "got"));
}

/** 고른 출처를 다 읽었는가 — 아니면 0개여도 비었다고 말하지 않는다(실패 안내만) */
export function jaWeakSelectionRead(failed: readonly JaWeakSource[], src: JaWeakFilter["src"]): boolean {
  return src === "all" ? failed.length === 0 : !failed.includes(src);
}

/** 차례 — 같으면 표기 → 읽기 순(결정적) */
export function sortJaWeakWords(words: readonly JaWeakWord[], sort: JaWeakSort): JaWeakWord[] {
  return [...words].sort(
    (a, b) =>
      (sort === "most" ? b.unsure + b.forgot - (a.unsure + a.forgot) : cmp(b.lastWeakAt, a.lastWeakAt)) || cmp(a.word, b.word) || cmp(a.reading, b.reading),
  );
}

/** 화면 목록 = 인쇄 표 — 둘 다 이 결과 하나를 그린다 */
export function selectJaWeakWords(words: readonly JaWeakWord[], f: JaWeakFilter, sort: JaWeakSort): JaWeakWord[] {
  return sortJaWeakWords(filterJaWeakWords(words, f), sort);
}

/** 주소 쿼리 → 조건. 없거나 모르는 값은 기본값 */
export function parseJaWeakFilter(get: (key: string) => string | null | undefined): JaWeakFilter {
  const src = get("src");
  const judge = get("judge");
  return {
    src: src === "daily" || src === "book" ? src : "all",
    judge: judge === "unsure" || judge === "forgot" ? judge : "all",
    now: get("now") === "1",
  };
}

/** 조건 → 주소 쿼리(`?…`, 기본값은 적지 않는다 — 전부 기본이면 빈 글자) */
export function jaWeakFilterQuery(f: JaWeakFilter): string {
  const parts: string[] = [];
  if (f.src !== "all") parts.push(`src=${f.src}`);
  if (f.judge !== "all") parts.push(`judge=${f.judge}`);
  if (f.now) parts.push("now=1");
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}

/** 인쇄 머리의 조건 줄 */
export function jaWeakConditionKo(f: JaWeakFilter, sort: JaWeakSort): string {
  return [
    `출처 ${f.src === "all" ? "전체" : JA_WEAK_SOURCE_LABEL_KO[f.src]}`,
    `판정 ${f.judge === "all" ? "전체" : JA_WEAK_JUDGE_LABEL_KO[f.judge]}`,
    ...(f.now ? ["아직 헷갈리는 것만"] : []),
    JA_WEAK_SORT_LABEL_KO[sort],
  ].join(" · ");
}

/** 횟수 줄 — 0인 판정은 적지 않는다 */
export function jaWeakCountsKo(w: Pick<JaWeakWord, "unsure" | "forgot">): string {
  return [w.unsure > 0 ? `🤔 ${w.unsure}` : null, w.forgot > 0 ? `😢 ${w.forgot}` : null].filter(Boolean).join(" · ");
}
