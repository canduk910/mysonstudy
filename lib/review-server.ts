/**
 * lib/review-server.ts — 오늘의 복습 **서버 등록부·진입 함수** (docs/SPEC.md §23-5·§23-6). 서버 전용(store를 읽는다).
 *
 * - `REVIEW_SOURCES` — 영역마다 출처를 **한 곳에 등록**한다. 출처 = 종류 + store에서 읽어 순수 어댑터(lib/review-sources)로 넘기는 함수.
 *   새 출처는 ① lib/review-schedule `REVIEW_KINDS` 등 세 표에 종류 한 줄,
 *   ② 어댑터 함수, ③ 여기 한 줄이면 큐·러너·스트릭이 따라온다. 은우 그림 보고 말하기는 새 종류 없이 en-word에 합쳐지고(같은 단어 한 항목),
 *   토익 나만의 답변 섬은 toeic-island(담은 날 기준 입장)로 들어온다(2026-10-03 연결 회차). 엄마의 생활영어는 mom-sentence(끝낸 레슨 기준 입장).
 * - `loadReviewQueue(area, todayKst)` — 출처 전부 → 카드 + 시험 기록 요약 → 일정과 합쳐 오늘 큐(상한 적용). 출처 하나가 실패해도
 *   나머지는 나온다(`failedSources`).
 * - `loadJaWeakWords()` — 🤔 헷갈린 단어 모음(§23-12). 일정 이력에서 담고, 단어 내용은 위 등록부의 같은 출처에서 읽는다(원본 해석 한 벌).
 * - `recordReview(area, itemKey, outcome)` — 외부(다른 화면·라우트)에서 복습 결과를 기록하는 공개 함수. 항목 키 모양·영역만 보고
 *   원본 존재는 확인하지 않는다(고아 일정은 큐가 무시해서 무해). 같은 날 같은 항목은 `already_today`.
 *
 * 사람별(SPEC §29-8 4): 큐·기록은 `person`(생략 = 영역 주인) 단위다 — 일정은 그 사람 것만, 출처도 그 사람 기록만(오늘의 일본어 회차·
 * 엄마 레슨/테스트). 주인 아닌 사람은 사람별 원천이 있는 출처만 본다(`ownerOnly` 출처 — 아빠 단어장·한자·토익·은우 단어장 — 는 빠진다).
 * 그래서 엄마가 오늘의 일본어를 할 때 아빠 일본어 복습 큐가 보이지 않는다(Codex 설계 14).
 *
 * AI 호출 없음 — 비용 0.
 */

import { kstTodayString } from "./kst";
import { recordsOfPerson, type Person } from "./person-scope";
import { buildJaWeakWords, jaWeakKindOfSource, jaWeakSourcesNeeded, type JaWeakSource, type JaWeakWordList } from "./ja-weak-words";
import { getStore, type StudyStore } from "./store";
import {
  REVIEW_AREA_OWNER,
  REVIEW_DAILY_CAP,
  REVIEW_KIND_AREA,
  reviewPersonOf,
  buildReviewQueue,
  isReviewItemKeyOfArea,
  reviewIntervalDays,
  type DecideReviewResult,
  type ReviewArea,
  type ReviewKind,
  type ReviewOutcome,
} from "./review-schedule";
import {
  englishWordItems,
  japaneseKanjiItems,
  japaneseWordItems,
  toeicExpressionItems,
  toeicTemplateItems,
  toeicIslandItems,
  momSentenceItems,
  jaN5WordItems,
  type JaN5VocabDayLike,
  type ReviewCard,
  type ReviewSourceItem,
} from "./review-sources";
import { isToeicQuizModeSession, isToeicTemplateBankMode } from "./toeic-quiz";
import { isRenderableToeicTemplate, isRenderableToeicTemplateBank, isToeicTemplateBankSet } from "./toeic-record";
import type { ToeicTemplateLike } from "./review-sources";

export interface ReviewSourceRegistration {
  kind: ReviewKind;
  /** store에서 읽어 어댑터에 넘긴다 — 시험 본 항목만 낸다. person = 누구의 큐인가(사람별 원천이 있는 출처만 쓴다) */
  collect(store: StudyStore, person: Person): Promise<ReviewSourceItem[]>;
  /** 영역 주인만 보는 출처(사람별 기록이 아직 없다 — §29-6 P1 밖). 주인 아닌 사람의 큐에서는 빠진다 */
  ownerOnly?: boolean;
}

/** 영역별 출처 등록부 — 새 출처는 여기 한 줄 */
export const REVIEW_SOURCES: Readonly<Record<ReviewArea, readonly ReviewSourceRegistration[]>> = {
  english: [
    {
      // 은우 단어장 단어 — 단어장은 가족 공용, 시험 기록은 그 사람 것만(SPEC §29-9 1·2). 입력 세션 자체를 사람으로 거른다(통계가 세션 순서 기반)
      kind: "en-word",
      collect: async (store, person) => {
        const [books, quizzes] = await Promise.all([store.listVocabBooks(), store.listAllVocabQuizzes()]);
        return englishWordItems(books, recordsOfPerson(quizzes, "eunwoo-english", person));
      },
    },
  ],
  japanese: [
    {
      kind: "ja-word",
      ownerOnly: true,
      collect: async (store) => {
        const [books, quizzes] = await Promise.all([store.listJaVocabBooks(), store.listAllJaQuizzes()]);
        return japaneseWordItems(books, quizzes);
      },
    },
    {
      kind: "ja-kanji",
      ownerOnly: true,
      collect: async (store) => {
        const [kanji, quizzes] = await Promise.all([store.listJaKanji(), store.listJaKanjiQuizzes()]);
        return japaneseKanjiItems(kanji, quizzes);
      },
    },
    {
      // 🗓️ 오늘의 일본어 N5 단어(ja-daily 설계 §6) — 회차에서 답한 단어, 처음 답한 회차의 다음 날부터(lib/review-sources jaN5WordItems)
      kind: "ja-n5-word",
      collect: async (store, person) => {
        const [vocab, sessions] = await Promise.all([store.listJaDailyContent("vocab"), store.listJaDailySessions()]);
        return jaN5WordItems(vocab.map((r) => r.data as JaN5VocabDayLike), recordsOfPerson(sessions, "ja-daily", person));
      },
    },
  ],
  toeic: [
    {
      kind: "toeic-expr",
      ownerOnly: true,
      collect: async (store) => {
        const [sets, quizzes] = await Promise.all([store.listToeicSets(), store.listAllToeicQuizzes()]);
        const exprSets = sets.filter((s) => !isToeicTemplateBankSet(s) && Array.isArray(s.entries));
        return toeicExpressionItems(exprSets, quizzes.filter(isToeicQuizModeSession));
      },
    },
    {
      kind: "toeic-template",
      ownerOnly: true,
      collect: async (store) => {
        const [sets, quizzes, drills, drillBank] = await Promise.all([
          store.listToeicSets(),
          store.listAllToeicQuizzes(),
          // 틀 말하기 기록·은행은 없어도(새 컬렉션) 틀 시험 기록만으로 계속 간다
          store.listToeicFrameDrillSessions().catch(() => []),
          store.getToeicFrameDrillBank().catch(() => null),
        ]);
        const bank = sets.find((s) => isToeicTemplateBankSet(s) && isRenderableToeicTemplateBank(s));
        const g = bank?.guide as { items?: unknown[] } | null | undefined;
        const templates = (Array.isArray(g?.items) ? g.items : []).filter(isRenderableToeicTemplate) as unknown as ToeicTemplateLike[];
        return toeicTemplateItems(
          templates,
          quizzes.filter((q) => isToeicTemplateBankMode(q.mode)),
          drills,
          drillBank?.frames ?? [],
        );
      },
    },
    {
      // 나만의 답변 섬(toeic.md §21) — 시험 기록이 아니라 "담음"이 입장 조건(담은 다음 날이 첫 복습일). 지운 문장은 목록에 없어 큐에서 빠진다
      kind: "toeic-island",
      ownerOnly: true,
      collect: async (store) => {
        const [entries, drillBank, sets] = await Promise.all([
          store.listToeicIslandEntries(),
          store.getToeicFrameDrillBank().catch(() => null),
          store.listToeicSets(),
        ]);
        const bank = sets.find((s) => isToeicTemplateBankSet(s) && isRenderableToeicTemplateBank(s));
        const g = bank?.guide as { items?: unknown[] } | null | undefined;
        const bankFrames = (Array.isArray(g?.items) ? g.items : []).filter(isRenderableToeicTemplate) as unknown as { key: string; frameEn: string; frameKo: string }[];
        const frames = [...(drillBank?.frames ?? []).map((f) => ({ key: f.key, frameEn: f.frameEn, frameKo: f.frameKo })), ...bankFrames.map((t) => ({ key: `tpl:${t.key}`, frameEn: t.frameEn, frameKo: t.frameKo }))];
        return toeicIslandItems(entries, frames);
      },
    },
  ],
  mom: [
    {
      // 엄마의 생활영어 — 레슨에서 결과가 난 말하기 문장, 처음 끝낸 다음 날부터(lib/review-sources momSentenceItems)
      kind: "mom-sentence",
      collect: async (store, person) => {
        const [blocks, lessons, tests] = await Promise.all([store.listMomBlocks(), store.listMomLessons(), store.listMomTests()]);
        return momSentenceItems(blocks, recordsOfPerson(lessons, "mom", person), recordsOfPerson(tests, "mom", person));
      },
    },
  ],
};

export interface LoadedReviewQueue {
  area: ReviewArea;
  person: Person;
  today: string;
  cap: number;
  doneToday: number;
  dueCount: number;
  cards: ReviewCard[];
  failedSources: number;
}

/** 출처들을 읽는다 — 하나가 실패해도 나머지는 나온다(실패는 items null). 오늘 큐와 헷갈린 단어 모음이 같이 쓴다 */
async function collectReviewSources(regs: readonly ReviewSourceRegistration[], store: StudyStore, person: Person): Promise<{ kind: ReviewKind; items: ReviewSourceItem[] | null }[]> {
  const settled = await Promise.allSettled(regs.map((r) => r.collect(store, person)));
  return settled.map((r, i) => {
    if (r.status === "fulfilled") return { kind: regs[i].kind, items: r.value };
    console.error(`[review] 출처 ${regs[i].kind}를 읽지 못했다 — 그 출처만 빼고 만든다`, r.reason);
    return { kind: regs[i].kind, items: null };
  });
}

/** 그 사람이 볼 출처 — 주인은 전부, 다른 사람은 사람별 원천이 있는 출처만 */
export function reviewSourcesFor(area: ReviewArea, person: Person): readonly ReviewSourceRegistration[] {
  const regs = REVIEW_SOURCES[area];
  return person === REVIEW_AREA_OWNER[area] ? regs : regs.filter((r) => !r.ownerOnly);
}

/**
 * 그 사람이 이 항목 키의 종류를 복습할 수 있는가(Codex 리뷰 common-person_1 3 · SPEC §29-9 13) — 그 사람에게 열린 출처의 종류만.
 * 엄마·은우가 큐에 없는 일본어 종류(`ja-word`·`ja-kanji`)를 손으로 만든 요청으로 저장하지 못하게 기록 라우트가 400을 가른다.
 */
export function reviewKindOpenFor(area: ReviewArea, person: Person, kind: ReviewKind): boolean {
  return reviewSourcesFor(area, person).some((r) => r.kind === kind);
}

/** 주인 아닌 사람이 이 영역 복습을 쓸 수 있는가(사람별 출처가 하나라도 있다) — 라우트가 400을 가른다 */
export function reviewOpenFor(area: ReviewArea, person: Person): boolean {
  return reviewSourcesFor(area, person).length > 0;
}

/** 오늘 큐 — 페이지(서버 컴포넌트)와 GET 라우트가 같이 쓴다. person 생략 = 영역 주인 */
export async function loadReviewQueue(
  area: ReviewArea,
  todayKst: string = kstTodayString(),
  store: StudyStore = getStore(),
  person: Person = REVIEW_AREA_OWNER[area],
): Promise<LoadedReviewQueue> {
  const regs = reviewSourcesFor(area, person);
  const [collected, allSchedules] = await Promise.all([collectReviewSources(regs, store, person), store.listReviewSchedules(area)]);
  const schedules = allSchedules.filter((s) => reviewPersonOf(s) === person);
  const items: ReviewSourceItem[] = [];
  let failedSources = 0;
  for (const c of collected) {
    if (c.items !== null) items.push(...c.items);
    else failedSources += 1;
  }
  const byKey = new Map<string, ReviewCard>();
  for (const it of items) if (!byKey.has(it.card.itemKey)) byKey.set(it.card.itemKey, it.card);
  const queue = buildReviewQueue({
    candidates: items.map((it) => ({ itemKey: it.card.itemKey, ...it.stats })),
    schedules,
    todayKst,
    cap: REVIEW_DAILY_CAP,
  });
  return {
    area,
    person,
    today: todayKst,
    cap: queue.cap,
    doneToday: queue.doneToday,
    dueCount: queue.dueCount,
    cards: queue.entries.map((e) => byKey.get(e.itemKey)).filter((c): c is ReviewCard => c !== undefined),
    failedSources,
  };
}

/**
 * 🤔 헷갈린 단어 모음(§23-12) — 일본어 일정 이력 + 등록부의 같은 원본(읽기 전용). 일정 읽기 실패는 던진다(화면이 오류를 보인다 —
 * 빈 목록으로 보이면 안 된다). 담을 단어가 있는 출처만 읽는다.
 */
export async function loadJaWeakWords(store: StudyStore = getStore()): Promise<JaWeakWordList> {
  // 주인(아빠) 전용 화면 — 일정·출처 모두 아빠 것만(§29-5)
  const owner = REVIEW_AREA_OWNER.japanese;
  const schedules = (await store.listReviewSchedules("japanese")).filter((s) => reviewPersonOf(s) === owner);
  const kinds = jaWeakSourcesNeeded(schedules).map(jaWeakKindOfSource);
  const collected = await collectReviewSources(REVIEW_SOURCES.japanese.filter((r) => kinds.includes(r.kind)), store, owner);
  const itemsOf = (source: JaWeakSource): ReviewSourceItem[] | null => {
    const c = collected.find((x) => x.kind === jaWeakKindOfSource(source));
    return c ? c.items : [];
  };
  return buildJaWeakWords({ schedules, items: { daily: itemsOf("daily"), book: itemsOf("book") } });
}

export interface RecordReviewResult {
  decision: DecideReviewResult;
  intervalDays: number;
}

/**
 * 복습 결과 기록(공개). 항목 키가 이 영역의 것이 아니면 RangeError. "오늘"·"지금"은 여기서 한 번만 읽는다(테스트는 주입).
 */
export async function recordReview(
  area: ReviewArea,
  itemKey: string,
  outcome: ReviewOutcome,
  opts: { now?: Date; store?: StudyStore; person?: Person } = {},
): Promise<RecordReviewResult> {
  if (!isReviewItemKeyOfArea(itemKey, area)) throw new RangeError(`review: ${area} 영역의 항목 키가 아니에요`);
  const now = opts.now ?? new Date();
  const store = opts.store ?? getStore();
  // person 생략(옛 호출) = 영역 주인 — decideReview가 주인으로 본다. 넘겼으면 그 사람으로 적는다(주인이어도)
  const decision = await store.applyReviewOutcome({ area, itemKey, outcome, todayKst: kstTodayString(now), nowIso: now.toISOString(), ...(opts.person !== undefined ? { person: opts.person } : {}) });
  return { decision, intervalDays: reviewIntervalDays(decision.record.step) };
}

/**
 * 복습 라우트의 `?person=` 판정(SPEC §29-8 3·4) — 없으면 영역 주인, 모르는 값·사람별 출처가 없는 영역의 다른 사람은 거부(400).
 */
export function parseReviewPerson(raw: string | null, area: ReviewArea): { ok: true; person: Person } | { ok: false; messageKo: string } {
  if (raw === null) return { ok: true, person: REVIEW_AREA_OWNER[area] };
  if (raw !== "appa" && raw !== "mama" && raw !== "eunwoo") return { ok: false, messageKo: "사람이 올바르지 않아요." };
  if (!reviewOpenFor(area, raw)) return { ok: false, messageKo: "이 복습은 아직 그 사람이 쓸 수 없어요." };
  return { ok: true, person: raw };
}

/** 종류 → 영역(라우트·화면 보조) */
export function reviewAreaOfKind(kind: ReviewKind): ReviewArea {
  return REVIEW_KIND_AREA[kind];
}
