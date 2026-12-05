/**
 * components/area-pages/english-pages.tsx — 📗 은우 영어(단어장 시험·오답노트·자유대화·영어 복습) 화면 몸통(서버 컴포넌트) — 주인 옛 경로
 * (`/english/…`)와 사람 경로(`/{eunwoo|mama|appa}/english/…`, SPEC §29-9 5)가 같이 쓴다. 사람은 라우트 파일이 `view` prop으로 넘긴다
 * (프록시 rewrite·usePathname으로 추론하지 않는다 — §29-8 5).
 *
 * - **공용 / 사람별(§29-9 2)**: 단어장(책·항목·영영 정의·이모지)은 가족 공용 한 벌. 시험 기록·숙련도·오답노트·응시 배지·영어 복습 차례·
 *   자유대화 기록·문장 설명은 그 사람 것만 — 모든 시험 세션 읽기는 `quizzesOf`(사람으로 **먼저** 거른 세션을 기존 집계 함수에 넘긴다 —
 *   숙련도·졸업·오답은 세션 순서로 계산되므로 후보가 아니라 입력을 거른다), 대화는 `talksOf`(개수 제한은 필터 **뒤**).
 * - **편집(§29-9 3·10)**: 사람 경로는 공부만 — 단어장 이름·순서·삭제·단어 추가·보강·연결 버튼을 두지 않는다(`canEditSharedContent`).
 *   새 단어장 만들기(사진 판독)는 누구나 — 만든 단어장은 공용.
 * - 사람 경로에는 상단 영어 셸(EnglishNav — `/english` 절대 경로) 대신 `app/{사람}/english/layout.tsx`의 `PersonEnglishNav`가 붙는다.
 */

import Link from "next/link";
import { notFound } from "next/navigation";
import ReviewQuizRunner from "@/components/review-quiz-runner";
import ReviewTodayCard from "@/components/review-today-card";
import TalkReviewView from "@/components/talk-review-view";
import TalkStartView from "@/components/talk-start-view";
import talkStyles from "@/components/talk.module.css";
import VocabLibraryView, { type VocabLibraryItem } from "@/components/vocab-library-view";
import VocabQuizHistoryView, { type QuizHistorySession } from "@/components/vocab-quiz-history-view";
import VocabQuizView from "@/components/vocab-quiz-view";
import VocabSpeakQuizRunner from "@/components/vocab-speak-quiz-runner";
import VocabTitleEditor from "@/components/vocab-title-editor";
import VocabWrongAllView, { type WrongDayGroup, type WrongDeckWord } from "@/components/vocab-wrong-all-view";
import VocabWrongView, { type WrongWordRow } from "@/components/vocab-wrong-view";
import VocabbookPhotoFlow from "@/components/vocabbook-photo-flow";
import VocabbookView from "@/components/vocabbook-view";
import { TALK_GREETING_INSTRUCTIONS, TALK_NUDGE_NOTE, TALK_WRAPUP_INSTRUCTIONS } from "@/lib/ai/english/talk-prompts";
import { COLLECTED_VOCAB_DAY_LABEL } from "@/lib/collected-vocab-contract";
import { KID_SPEAK_MODE, type KidSpeakPoolItem, type KidSpeakStatLike } from "@/lib/kid-speak";
import { formatKstDate, kstTodayString } from "@/lib/kst";
import { PERSON_HUB_HREF, PERSON_LABEL_KO } from "@/lib/person-area";
import { areaHref, canEditSharedContent, personOfRecord, recordsOfPerson, type Person, type PersonView } from "@/lib/person-scope";
import { isFirestoreDocId } from "@/lib/reorder-contract";
import { loadReviewQueue } from "@/lib/review-server";
import { buildEnglishReviewQuiz } from "@/lib/review-sources";
import { getStore, type StudyStore, type TalkSessionRecord, type VocabQuizRecord } from "@/lib/store";
import type { TalkVocabBookOption } from "@/lib/talk-contract";
import type { TalkAppNotes } from "@/lib/talk-realtime";
import { isRenderableTalkSession, sortTalkHistory, toTalkHistoryItem } from "@/lib/talk-record";
import { testStatusByTarget, testStatusOf, toTestStatusBadge } from "@/lib/test-status";
import { MIN_QUIZ_WORDS, isSeparateMasteryMode, type QuizPoolItem, type RelationSourceEntry } from "@/lib/vocab-quiz";
import { aggregateWordStats, aggregateWordStatsForMode, isStatMastered } from "@/lib/vocab-mastery";
import { buildReviewCandidates, selectReviewSet, type ReviewWordSource } from "@/lib/vocab-review";
import { isRenderableVocabBook } from "@/lib/vocabbook-record";

/** 가족용 소규모 앱 — 전체 목록으로 충분한 상한(단어장·대화 목록·전 DAY 훑기) */
const LIST_LIMIT = 500;

// ---------------------------------------------------------------------------
// 사람 범위 읽기 — 시험 세션·대화는 그 사람 것만(§29-9 1·9)
// ---------------------------------------------------------------------------

/** 그 사람의 단어장 시험 세션(startedAt 오름차순 유지). bookId를 주면 그 단어장만 */
export async function quizzesOf(store: StudyStore, person: Person, bookId?: string): Promise<VocabQuizRecord[]> {
  const all = bookId === undefined ? await store.listAllVocabQuizzes() : await store.listVocabQuizzes(bookId);
  return recordsOfPerson(all, "eunwoo-english", person);
}

/** 그 사람의 자유대화(최근순 — 개수 제한은 거른 **뒤**: 다른 가족의 최근 대화에 밀려 내 대화가 사라지지 않게) */
export async function talksOf(store: StudyStore, person: Person, limit = LIST_LIMIT): Promise<TalkSessionRecord[]> {
  const all = await store.listTalkSessions();
  return recordsOfPerson(all, "eunwoo-english", person).slice(0, limit);
}

/** 단어장 하나(없거나 열 수 없으면 null) */
async function bookOf(store: StudyStore, id: string) {
  const record = await store.getVocabBook(id);
  return record && isRenderableVocabBook(record) ? record : null;
}

// ---------------------------------------------------------------------------
// 사람 경로 내비 — `app/{사람}/english/layout.tsx`가 얹는다(주인 옛 경로는 EnglishNav 그대로)
// ---------------------------------------------------------------------------

export function PersonEnglishNav({ view }: { view: PersonView }) {
  const name = PERSON_LABEL_KO[view.person].name;
  return (
    <nav aria-label="영어 메뉴" className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 px-4 pt-4">
      <Link href={PERSON_HUB_HREF[view.person]} className="u-navbtn">
        ← {name}
      </Link>
      <Link href={areaHref(view, "/english")} className="u-chip">
        📗 영어
      </Link>
      <Link href={areaHref(view, "/english/vocab")} className="u-chip">
        📓 단어장
      </Link>
      <Link href={areaHref(view, "/english/talk")} className="u-chip">
        💬 자유대화
      </Link>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// 허브 `/english` — 주인 옛 경로는 북카드까지 셋, 사람 경로는 코스(단어장·자유대화·복습)만
// ---------------------------------------------------------------------------

export function EnglishHubBody({ view }: { view: PersonView }) {
  const owner = !view.prefixed;
  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-8">
        <p className="t-caption">영어</p>
        <h1 className="t-book-title mt-4">{owner ? "무엇을 해볼까요?" : "📗 영어 단어장·자유대화"}</h1>
        <p className="t-lead mt-1">
          {owner ? "북카드·단어장·자유대화 중에서 골라 주세요." : `단어장은 가족이 함께 쓰고, 시험·오답노트·대화 기록은 ${PERSON_LABEL_KO[view.person].name} 것만 쌓여요.`}
        </p>
      </header>

      {/* 📅 오늘의 복습(SPEC §23) — 간격 반복 큐 진입. 개수는 마운트 뒤 읽는다(그 사람 큐) */}
      <ReviewTodayCard area="english" tone="kid" view={view} />

      <div className="grid gap-3 sm:grid-cols-2">
        {owner && (
          <Link href="/english/books" className="u-entry u-entry-primary">
            <span className="u-entry-icon" aria-hidden>
              📚
            </span>
            <span className="u-entry-title">북카드</span>
            <span className="u-entry-desc">
              영어책 표지를 찍으면 단어·질문·활동이 담긴 학습 카드를 만들어요. 서재에 읽은 책이
              쌓여요.
            </span>
          </Link>
        )}

        <Link href={areaHref(view, "/english/vocab")} className={`u-entry ${owner ? "u-entry-secondary" : "u-entry-primary"}`}>
          <span className="u-entry-icon" aria-hidden>
            📓
          </span>
          <span className="u-entry-title">단어장 정복</span>
          <span className="u-entry-desc">
            단어장을 찍으면 단어·뜻·예문을 카드와 표로 모아 둬요. 단어·문장 발음도 들을 수 있어요.
          </span>
        </Link>

        <Link href={areaHref(view, "/english/talk")} className={`u-entry u-entry-secondary ${owner ? "sm:col-span-2" : ""}`}>
          <span className="u-entry-icon" aria-hidden>
            💬
          </span>
          <span className="u-entry-title">자유대화</span>
          <span className="u-entry-desc">
            Sunny 선생님과 영어로 전화하듯 이야기해요. 막히면 말해 볼 문장과 그림 카드가 떠요. 끝나면 문장마다 설명을 들어요.
          </span>
        </Link>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------
// 단어장 목록 `/english/vocab`
// ---------------------------------------------------------------------------

export async function VocabLibraryBody({ view }: { view: PersonView }) {
  const store = getStore();
  // 시험 응시 배지(SPEC §15-4) — 그 사람 세션을 **한 번** 읽어 bookId로 묶는다. 관계 문항 판(mode relation)도 같은 startedAt의 한 판으로
  const [stored, quizzes] = await Promise.all([store.listVocabBooks(LIST_LIMIT), quizzesOf(store, view.person)]);
  const todayKst = kstTodayString();
  const testByBook = testStatusByTarget(quizzes, (q) => q.bookId, todayKst);

  // 읽는 필드가 빠진 레코드는 건너뛴다 — 상세 화면과 **같은 함수**(lib/vocabbook-record.ts).
  const records = stored.filter(isRenderableVocabBook);
  const skippedCount = stored.length - records.length;

  const items: VocabLibraryItem[] = records.map((record) => ({
    id: record.id,
    titleKo: record.titleKo,
    dayLabel: record.dayLabel,
    wordCount: record.entries.length,
    photoCount: record.photoCount,
    createdAt: record.createdAt,
    sortIndex: record.sortIndex,
    test: toTestStatusBadge(testStatusOf(testByBook, record.id), todayKst),
  }));
  // 정렬 규칙(서재와 동일) — sortIndex null이 먼저(createdAt 역순=최신이 위), 그다음 sortIndex 오름차순.
  items.sort((a, b) => {
    const aNull = a.sortIndex == null;
    const bNull = b.sortIndex == null;
    if (aNull && bNull) return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
    if (aNull) return -1;
    if (bNull) return 1;
    return a.sortIndex! - b.sortIndex!;
  });

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      {/* 상단 내비는 공통 셸(app/english/layout.tsx · 사람 경로는 app/{사람}/english/layout.tsx)이 담당 */}
      <header className="mb-8">
        <h1 className="t-book-title">📓 단어장 정복</h1>
        <p className="t-lead mt-1">단어장을 찍어 표로 모아 두면, 언제든 다시 볼 수 있어요.</p>
      </header>

      <VocabLibraryView items={items} skippedCount={skippedCount} view={view} />
    </main>
  );
}

// ---------------------------------------------------------------------------
// 단어장 상세 `/english/vocab/[id]`
// ---------------------------------------------------------------------------

export async function VocabDetailBody({ view, id }: { view: PersonView; id: string }) {
  const record = await bookOf(getStore(), id);
  // 없는 id도, 열 수 없는 레코드도 같은 404 — 목록이 "예전 형식이라 열지 못한 단어장" 안내를 띄운다
  if (!record) notFound();
  const editable = canEditSharedContent(view);

  // 시험 게이트 — 시험 페이지(`/quiz`)와 **같은 기준**(정의 있는 단어 ≥ MIN_QUIZ_WORDS)
  const canQuiz = record.entries.filter((e) => e.definitionEn !== null).length >= MIN_QUIZ_WORDS;

  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-6">
      <header className="mb-6">
        <div className="flex items-center justify-between gap-3">
          <Link href={areaHref(view, "/english/vocab")} className="u-navbtn">
            ← 단어장 목록
          </Link>
          <p className="t-caption flex-none">{formatKstDate(record.createdAt)}</p>
        </div>
        {/* 이름 인라인 편집은 주인 화면만(§29-9 10 — 공용 단어장 이름은 주인이 바꾼다) */}
        {editable ? <VocabTitleEditor id={record.id} titleKo={record.titleKo} /> : <h1 className="t-book-title mt-4">{record.titleKo}</h1>}
        <p className="t-lead mt-1">
          단어 {record.entries.length}개
          {record.dayLabel && record.dayLabel !== record.titleKo ? ` · ${record.dayLabel}` : ""}
        </p>
      </header>

      <VocabbookView id={record.id} entries={record.entries} titleKo={record.titleKo} dayLabel={record.dayLabel} canQuiz={canQuiz} view={view} />
    </main>
  );
}

// ---------------------------------------------------------------------------
// 단어장 만들기 `/english/vocab/new` — 누구나(만든 단어장은 공용)
// ---------------------------------------------------------------------------

export function VocabNewBody({ view }: { view: PersonView }) {
  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-8">
        <div className="flex items-center justify-between gap-3">
          <Link href={areaHref(view, "/english/vocab")} className="u-navbtn">
            ← 단어장 목록
          </Link>
        </div>
        <h1 className="t-book-title mt-4">📷 단어장 만들기</h1>
        <p className="t-lead mt-1">단어장 페이지를 찍으면 단어·뜻·예문을 그대로 읽어 표로 만들어 드려요.</p>
      </header>

      <VocabbookPhotoFlow view={view} />
    </main>
  );
}

// ---------------------------------------------------------------------------
// 모든 시험 기록 `/english/vocab/history`
// ---------------------------------------------------------------------------

export async function VocabHistoryAllBody({ view }: { view: PersonView }) {
  const store = getStore();
  const [books, allQuizzes] = await Promise.all([store.listVocabBooks(LIST_LIMIT), quizzesOf(store, view.person)]);

  // bookId → 라벨(제목 [· dayLabel]). 렌더 가능 여부와 무관하게 전부 담아 둔다(라벨은 세션에만 쓰인다).
  const labelById = new Map<string, string>();
  for (const b of books) {
    const suffix = b.dayLabel && b.dayLabel !== b.titleKo ? ` · ${b.dayLabel}` : "";
    labelById.set(b.id, `${b.titleKo}${suffix}`);
  }

  // 최근순(startedAt 내림차순) — 세션은 오름차순이라 뒤집는다.
  const sessions: QuizHistorySession[] = [...allQuizzes].reverse().map((q) => ({
    id: q.id,
    mode: q.mode,
    startedAt: q.startedAt,
    finishedAt: q.finishedAt,
    items: q.items.map((it) => ({ word: it.word, correct: it.correct, answered: it.answered })),
    bookLabel: labelById.get(q.bookId) ?? null, // null → 화면이 "(삭제된 단어장)"으로 렌더
  }));

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-6">
        <div className="flex items-center justify-between gap-3">
          <Link href={areaHref(view, "/english/vocab")} className="u-navbtn">
            ← 단어장 목록
          </Link>
          <p className="t-caption flex-none">시험 기록</p>
        </div>
        <h1 className="t-book-title mt-4">📊 모든 시험 기록</h1>
        <p className="t-lead mt-1">모든 단어장에서 본 시험을 시간순으로 모았어요.</p>
      </header>

      {sessions.length === 0 ? (
        <section className="u-card" style={{ padding: "2rem 1.25rem", textAlign: "center" }}>
          <p style={{ fontSize: "2.5rem", margin: 0 }} aria-hidden>
            📊✨
          </p>
          <h2 className="t-section-title mt-2">아직 시험 기록이 없어요</h2>
          <p className="t-lead mt-2">
            단어장에서 <b>시험</b>을 보면, 응시한 기록이 여기에 모두 쌓여요.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Link href={areaHref(view, "/english/vocab")} className="u-btn u-btn-primary">
              <span aria-hidden>📓</span> 단어장으로 가기
            </Link>
          </div>
        </section>
      ) : (
        <VocabQuizHistoryView sessions={sessions} scope="all" />
      )}
    </main>
  );
}

// ---------------------------------------------------------------------------
// 오답노트(통합) `/english/vocab/wrong`
// ---------------------------------------------------------------------------

export async function VocabWrongAllBody({ view }: { view: PersonView }) {
  const store = getStore();
  const [books, allQuizzes] = await Promise.all([store.listVocabBooks(LIST_LIMIT), quizzesOf(store, view.person)]);

  // bookId별로 세션을 가른다 — 전역 startedAt 오름차순 안에서 상대 순서가 보존되므로 streak가 옳다.
  const byBook = new Map<string, VocabQuizRecord[]>();
  for (const q of allQuizzes) {
    const arr = byBook.get(q.bookId);
    if (arr) arr.push(q);
    else byBook.set(q.bookId, [q]);
  }

  const renderable = books.filter(isRenderableVocabBook);
  const groups: WrongDayGroup[] = [];
  let totalOpen = 0;

  for (const book of renderable) {
    const quizzes = byBook.get(book.id) ?? [];
    if (quizzes.length === 0) continue; // 시험을 본 적 없는 DAY는 오답노트에 넣지 않는다

    const stats = aggregateWordStats(quizzes);
    const defined = book.entries.filter((e) => e.definitionEn !== null);

    let attempted = 0;
    let mastered = 0;
    const words: WrongDeckWord[] = [];
    for (const e of defined) {
      const st = stats[e.word];
      if (!st || st.total === 0) continue; // 안 본 단어는 정복률·오답 모두에서 제외
      attempted += 1;
      if (isStatMastered(st)) {
        mastered += 1;
      } else if (st.wrong > 0) {
        words.push({ word: e.word, definitionEn: e.definitionEn as string, wrong: st.wrong, streak: st.streak });
      }
    }

    // 이 DAY에서 시도한 단어가 하나도 없으면(그만하기만 반복 등) 건너뛴다.
    if (attempted === 0) continue;

    totalOpen += words.length;
    groups.push({ id: book.id, titleKo: book.titleKo, dayLabel: book.dayLabel, definedTotal: defined.length, attempted, mastered, words });
  }

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-6">
        <h1 className="t-book-title">📕 오답노트</h1>
        <p className="t-lead mt-1">모든 DAY에서 틀린 단어를 모았어요. 2번 연속 맞히면 졸업이에요!</p>
      </header>

      {groups.length === 0 ? (
        <section className="u-card" style={{ padding: "2rem 1.25rem", textAlign: "center" }}>
          <p style={{ fontSize: "2.5rem", margin: 0 }} aria-hidden>
            📝✨
          </p>
          <h2 className="t-section-title mt-2">아직 오답이 없어요</h2>
          <p className="t-lead mt-2">
            단어장에서 <b>시험</b>을 보면, 틀린 단어가 여기에 모여요. 하나씩 다시 풀어 졸업해 봐요!
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Link href={areaHref(view, "/english/vocab")} className="u-btn u-btn-primary">
              <span aria-hidden>📓</span> 단어장으로 가기
            </Link>
          </div>
        </section>
      ) : (
        <VocabWrongAllView groups={groups} totalOpen={totalOpen} view={view} />
      )}
    </main>
  );
}

// ---------------------------------------------------------------------------
// 단어장 시험 `/english/vocab/[id]/quiz` — 일반 시험(V4) · `?mode=wrong` 오답복습(V5) · 다른 DAY 복습 끼우기(V6) · 관계 문제(V8)
// ---------------------------------------------------------------------------

export async function VocabQuizBody({ view, id, isWrong }: { view: PersonView; id: string; isWrong: boolean }) {
  const store = getStore();
  const record = await bookOf(store, id);
  if (!record) notFound();

  // 오답 후보는 항상 DAY 전체 단어(buildChoices가 정답·중복을 걸러낸다). 두 모드가 공유한다.
  const dayWords = record.entries.map((e) => e.word);
  // 정의 있는 단어 = 시험에 낼 수 있는 단어(정의가 곧 문제).
  const definedWords: QuizPoolItem[] = record.entries
    .filter((e) => e.definitionEn !== null)
    .map((e) => ({ word: e.word, definitionEn: e.definitionEn as string }));

  const backHeader = (
    <header className="mb-4">
      <div className="flex items-center justify-between gap-3">
        <Link href={areaHref(view, `/english/vocab/${id}`)} className="u-navbtn">
          ← 단어장으로
        </Link>
        <p className="t-caption flex-none">{isWrong ? "오답 다시 풀기" : "단어 시험"}</p>
      </div>
      <h1 className="t-book-title mt-4">{record.titleKo}</h1>
    </header>
  );

  // ── 오답복습 모드 (V5 층1) — 그 사람의 그 DAY 세션으로 ──
  if (isWrong) {
    const quizzes = await quizzesOf(store, view.person, id);
    const stats = aggregateWordStats(quizzes);
    // 틀린 적 있고 아직 졸업 못 한 단어만(오답노트의 "틀린" 필터와 같은 규칙).
    const wrongPool = definedWords.filter((w) => {
      const st = stats[w.word];
      return st != null && st.wrong > 0 && !isStatMastered(st);
    });

    if (wrongPool.length === 0) {
      return (
        <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
          {backHeader}
          <section className="u-card" style={{ padding: "2rem 1.25rem", textAlign: "center" }}>
            <p style={{ fontSize: "2.5rem", margin: 0 }} aria-hidden>
              🎓🎉
            </p>
            <h2 className="t-section-title mt-2">다시 풀 오답이 없어요</h2>
            <p className="t-lead mt-2">틀린 단어를 모두 졸업했거나, 아직 틀린 단어가 없어요. 정말 잘했어요!</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Link href={areaHref(view, `/english/vocab/${id}/wrong`)} className="u-btn u-btn-primary">
                <span aria-hidden>📕</span> 오답노트 보기
              </Link>
              <Link href={areaHref(view, `/english/vocab/${id}/quiz`)} className="u-btn u-btn-secondary">
                <span aria-hidden>📝</span> 전체 시험 보기
              </Link>
            </div>
          </section>
        </main>
      );
    }

    return (
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
        {backHeader}
        <VocabQuizView id={record.id} titleKo={record.titleKo} dayLabel={record.dayLabel} pool={wrongPool} dayWords={dayWords} mode="wrong-review" view={view} />
      </main>
    );
  }

  // ── 일반 시험 모드 (V4) — 게이트: 정의가 부족하면 시험을 낼 수 없다 ──
  if (definedWords.length < MIN_QUIZ_WORDS) {
    const editable = canEditSharedContent(view);
    return (
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
        {backHeader}
        <section className="u-card" style={{ padding: "2rem 1.25rem", textAlign: "center" }}>
          <p style={{ fontSize: "2.5rem", margin: 0 }} aria-hidden>
            📖✨
          </p>
          <h2 className="t-section-title mt-2">먼저 영영 뜻을 만들어 주세요</h2>
          <p className="t-lead mt-2">
            시험은 <b>영영 뜻</b>을 보고 단어를 맞히는 놀이예요. 그래서 뜻이 있는 단어가 최소 {MIN_QUIZ_WORDS}개는 있어야 해요.
            <br />
            지금은 {definedWords.length}개예요 — {editable ? "단어장에서 “영영 뜻 만들기”를 눌러 채워 주세요." : "은우 화면의 단어장에서 영영 뜻을 채우면 시험을 볼 수 있어요."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Link href={areaHref(view, `/english/vocab/${id}`)} className="u-btn u-btn-primary">
              <span aria-hidden>📖</span> {editable ? "단어장으로 가서 뜻 만들기" : "단어장으로"}
            </Link>
            <Link href={areaHref(view, "/english/vocab")} className="u-btn u-btn-secondary">
              <span aria-hidden>📓</span> 단어장 목록
            </Link>
          </div>
        </section>
      </main>
    );
  }

  // ── V6 복습 리마인드 — 다른 DAY의 (틀린 4 + 잘한 1)을 이번 시험 앞에 끼운다. 입력 세션은 그 사람 것만(최근성도 그 사람 기준) ──
  const [allBooks, allQuizzes] = await Promise.all([store.listVocabBooks(LIST_LIMIT), quizzesOf(store, view.person)]);
  const candidates = buildReviewCandidates(allQuizzes);
  // 복습 출처 = **다른 DAY**의 단어 중, 정의가 있고, 그 DAY에 정의 있는 단어가 ≥ MIN_QUIZ_WORDS인 것. 같은 단어는 먼저 만난 DAY를 출처로(결정적).
  const sources = new Map<string, ReviewWordSource>();
  for (const book of allBooks) {
    if (book.id === id) continue; // 현재 DAY는 복습 출처에서 제외(이번 시험에서 새로 낸다)
    if (!isRenderableVocabBook(book)) continue;
    const bookDefined = book.entries.filter((e) => e.definitionEn !== null);
    if (bookDefined.length < MIN_QUIZ_WORDS) continue; // 보기 5개를 못 만드는 DAY는 출처 불가
    const bookDayWords = book.entries.map((e) => e.word);
    for (const e of bookDefined) {
      if (sources.has(e.word)) continue;
      sources.set(e.word, { definitionEn: e.definitionEn as string, sourceBookId: book.id, sourceDayWords: bookDayWords });
    }
  }
  const reviewQuestions = selectReviewSet(candidates, {
    totalSessions: allQuizzes.length,
    currentDayWords: dayWords, // 이번 DAY의 단어는 복습에서 제외(중복 방지)
    sources,
  });

  // ── V8 관계 문제 — 이 단어장 안에서 이은 유의어/반의어 연결(source:"user"만). 보기 셔플은 클라이언트가(hydration) ──
  const relationSource: RelationSourceEntry[] = record.entries.map((e) => ({
    word: e.word,
    meanings: e.meanings.map((m) => ({
      ko: m.ko,
      related: m.related.map((r) => ({ kind: r.kind, word: r.word, source: r.source })),
    })),
  }));

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      {backHeader}
      <VocabQuizView
        id={record.id}
        titleKo={record.titleKo}
        dayLabel={record.dayLabel}
        pool={definedWords}
        dayWords={dayWords}
        reviewQuestions={reviewQuestions}
        relationSource={relationSource}
        view={view}
      />
    </main>
  );
}

// ---------------------------------------------------------------------------
// 그림 보고 말하기 `/english/vocab/[id]/speak` (SPEC §15-5)
// ---------------------------------------------------------------------------

export async function VocabSpeakBody({ view, id, isWrong }: { view: PersonView; id: string; isWrong: boolean }) {
  const store = getStore();
  const record = await bookOf(store, id);
  if (!record) notFound();

  // 낼 수 있는 단어 = 영영 정의가 있는 단어(정의가 곧 단서). 한국어는 싣지 않는다.
  const defined: KidSpeakPoolItem[] = record.entries
    .filter((e) => e.definitionEn !== null)
    .map((e) => ({ word: e.word, definitionEn: e.definitionEn as string, emoji: e.imageEmoji ?? null }));

  // 이 모드만의 통계(그 사람의 startedAt 오름차순 세션 → 순서 의존, 재정렬 금지)
  const quizzes = await quizzesOf(store, view.person, id);
  const allStats = aggregateWordStatsForMode(quizzes, KID_SPEAK_MODE);

  const pool = isWrong
    ? defined.filter((w) => {
        const st = allStats[w.word];
        return st != null && st.wrong > 0 && !isStatMastered(st);
      })
    : defined;
  const stats: Record<string, KidSpeakStatLike> = {};
  for (const w of pool) {
    const st = allStats[w.word];
    if (st) stats[w.word] = { total: st.total, wrong: st.wrong, streak: st.streak };
  }

  const backHeader = (
    <header className="mb-4">
      <div className="flex items-center justify-between gap-3">
        <Link href={areaHref(view, `/english/vocab/${id}`)} className="u-navbtn">
          ← 단어장으로
        </Link>
        <p className="t-caption flex-none">{isWrong ? "다시 말해 보기" : "그림 보고 말하기"}</p>
      </div>
      <h1 className="t-book-title mt-4">{record.titleKo}</h1>
    </header>
  );

  if (pool.length === 0) {
    return (
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
        {backHeader}
        <section className="u-card" style={{ padding: "2rem 1.25rem", textAlign: "center" }}>
          <p style={{ fontSize: "2.5rem", margin: 0 }} aria-hidden>
            {isWrong ? "🎓🎉" : "📖✨"}
          </p>
          <h2 className="t-section-title mt-2">{isWrong ? "다시 말할 단어가 없어요" : "먼저 영영 뜻을 만들어 주세요"}</h2>
          <p className="t-lead mt-2">
            {isWrong
              ? "못 떠올린 단어를 모두 졸업했거나, 아직 그림 보고 말하기를 하지 않았어요."
              : "그림 보고 말하기는 영영 뜻을 보고 단어를 떠올리는 놀이예요. 단어장에서 “영영 뜻 만들기”를 눌러 주세요."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Link href={areaHref(view, isWrong ? `/english/vocab/${id}/speak` : `/english/vocab/${id}`)} className="u-btn u-btn-primary">
              {isWrong ? (
                <>
                  <span aria-hidden>🎤</span> 그림 보고 말하기
                </>
              ) : (
                <>
                  <span aria-hidden>📖</span> 단어장으로 가서 뜻 만들기
                </>
              )}
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      {backHeader}
      <VocabSpeakQuizRunner id={record.id} titleKo={record.titleKo} dayLabel={record.dayLabel} pool={pool} stats={stats} variant={isWrong ? "wrong" : "all"} view={view} />
    </main>
  );
}

// ---------------------------------------------------------------------------
// DAY 오답노트 `/english/vocab/[id]/wrong`
// ---------------------------------------------------------------------------

export async function VocabWrongBody({ view, id }: { view: PersonView; id: string }) {
  const store = getStore();
  const record = await bookOf(store, id);
  if (!record) notFound();

  // 그 사람의 startedAt 오름차순 세션 → 단어별 집계(streak는 이 순서에 의존, 재정렬 금지).
  const quizzes = await quizzesOf(store, view.person, id);
  const stats = aggregateWordStats(quizzes);

  // 오답노트의 대상 = 시험에 나오는 단어(정의가 있는 단어).
  const rows: WrongWordRow[] = record.entries
    .filter((e) => e.definitionEn !== null)
    .map((e) => {
      const st = stats[e.word] ?? { total: 0, wrong: 0, streak: 0 };
      return { word: e.word, definitionEn: e.definitionEn as string, total: st.total, wrong: st.wrong, streak: st.streak, mastered: isStatMastered(st) };
    });

  // 그림 보고 말하기(SPEC §15-5) — 이 모드만 따로 접는다(5지선다 숙련도와 섞지 않는다). 틀렸고 미졸업인 단어만 보인다.
  const speakStats = aggregateWordStatsForMode(quizzes, KID_SPEAK_MODE);
  const speakOpen = record.entries
    .filter((e) => e.definitionEn !== null)
    .filter((e) => {
      const st = speakStats[e.word];
      return st != null && st.wrong > 0 && !isStatMastered(st);
    })
    .map((e) => ({ word: e.word, emoji: e.imageEmoji ?? null }));

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-4">
        <div className="flex items-center justify-between gap-3">
          <Link href={areaHref(view, `/english/vocab/${id}`)} className="u-navbtn">
            ← 단어장으로
          </Link>
          <p className="t-caption flex-none">오답노트</p>
        </div>
        <h1 className="t-book-title mt-4">📕 {record.titleKo}</h1>
        <p className="t-lead mt-1">
          틀린 단어를 모아 다시 풀어요.
          {record.dayLabel && record.dayLabel !== record.titleKo ? ` · ${record.dayLabel}` : ""}
        </p>
      </header>

      <VocabWrongView
        id={record.id}
        titleKo={record.titleKo}
        dayLabel={record.dayLabel}
        rows={rows}
        // 5지선다 축(def→word) 세션이 있을 때만 "봤다" — 따로 세는 모드(관계·그림 말하기)만 있으면 "모두 졸업" 안내가 거짓이 된다
        hasQuizzes={quizzes.some((q) => !isSeparateMasteryMode(q.mode))}
        view={view}
      />

      {speakOpen.length > 0 ? (
        <section className="u-card mt-6" style={{ padding: "1.25rem" }} data-testid="speak-wrong">
          <h2 className="t-section-title">🎤 그림 보고 말하기 — 아직 못 떠올린 단어 {speakOpen.length}개</h2>
          <p className="t-caption mt-1">말하기는 고르기와 따로 세요. 2번 연속 떠올리면 졸업해요.</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {speakOpen.map((w) => (
              <li key={w.word} className="u-chip" lang="en">
                {w.emoji ? <span aria-hidden>{w.emoji} </span> : null}
                {w.word}
              </li>
            ))}
          </ul>
          <Link href={areaHref(view, `/english/vocab/${id}/speak?mode=wrong`)} className="u-btn u-btn-primary mt-4">
            <span aria-hidden>🎤</span> {speakOpen.length}개 다시 말해 보기
          </Link>
        </section>
      ) : null}
    </main>
  );
}

// ---------------------------------------------------------------------------
// DAY 시험 기록 `/english/vocab/[id]/history`
// ---------------------------------------------------------------------------

export async function VocabHistoryBody({ view, id }: { view: PersonView; id: string }) {
  const store = getStore();
  const record = await bookOf(store, id);
  if (!record) notFound();

  // 그 사람 세션(오름차순) — 화면은 최근순이라 뒤집는다(집계는 화면이 계산, 순서 의존 없음).
  const quizzes = await quizzesOf(store, view.person, id);
  const sessions: QuizHistorySession[] = [...quizzes].reverse().map((q) => ({
    id: q.id,
    mode: q.mode,
    startedAt: q.startedAt,
    finishedAt: q.finishedAt,
    items: q.items.map((it) => ({ word: it.word, correct: it.correct, answered: it.answered })),
  }));

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-4">
        <div className="flex items-center justify-between gap-3">
          <Link href={areaHref(view, `/english/vocab/${id}`)} className="u-navbtn">
            ← 단어장으로
          </Link>
          <p className="t-caption flex-none">시험 기록</p>
        </div>
        <h1 className="t-book-title mt-4">📊 {record.titleKo}</h1>
        <p className="t-lead mt-1">
          지금까지 본 단어 시험을 모아 봤어요.
          {record.dayLabel && record.dayLabel !== record.titleKo ? ` · ${record.dayLabel}` : ""}
        </p>
        <div className="mt-3">
          <Link href={areaHref(view, "/english/vocab/history")} className="u-btn u-btn-secondary">
            <span aria-hidden>🗂️</span> 모든 단어장 기록 보기
          </Link>
        </div>
      </header>
      {sessions.length === 0 ? (
        <section className="u-card" style={{ padding: "2rem 1.25rem", textAlign: "center" }}>
          <p style={{ fontSize: "2.5rem", margin: 0 }} aria-hidden>
            📊✨
          </p>
          <h2 className="t-section-title mt-2">아직 시험 기록이 없어요</h2>
          <p className="t-lead mt-2">
            단어장에서 <b>시험</b>을 보면, 응시한 기록이 여기에 쌓여요. 한 번 풀어 볼까요?
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Link href={areaHref(view, `/english/vocab/${id}/quiz`)} className="u-btn u-btn-primary">
              <span aria-hidden>📝</span> 시험 보기
            </Link>
            <Link href={areaHref(view, `/english/vocab/${id}`)} className="u-btn u-btn-secondary">
              <span aria-hidden>📖</span> 단어장으로
            </Link>
          </div>
        </section>
      ) : (
        <VocabQuizHistoryView sessions={sessions} scope="book" />
      )}
    </main>
  );
}

// ---------------------------------------------------------------------------
// 자유대화 시작 `/english/talk` (SPEC §21-2 1)
// ---------------------------------------------------------------------------

export async function TalkStartBody({ view }: { view: PersonView }) {
  const store = getStore();
  const [books, sessions] = await Promise.all([
    store.listVocabBooks(LIST_LIMIT),
    // 대화 컬렉션을 못 읽으면 빈 목록으로(새 컬렉션의 읽기 실패가 시작 화면을 죽이지 않게). 그 사람 대화만, 개수 제한은 거른 뒤
    talksOf(store, view.person).catch((err: unknown): TalkSessionRecord[] => {
      console.error("[/english/talk] 지난 대화를 읽지 못했다 — 빈 목록으로", err);
      return [];
    }),
  ]);

  const vocabBooks: TalkVocabBookOption[] = books
    .filter(isRenderableVocabBook)
    .sort((a, b) => {
      const aNull = a.sortIndex == null;
      const bNull = b.sortIndex == null;
      if (aNull && bNull) return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
      if (aNull) return -1;
      if (bNull) return 1;
      return (a.sortIndex as number) - (b.sortIndex as number);
    })
    .map((b) => ({ id: b.id, titleKo: b.titleKo, dayLabel: b.dayLabel, wordCount: b.entries.length, collected: b.dayLabel === COLLECTED_VOCAB_DAY_LABEL }));

  const history = sortTalkHistory(sessions.filter(isRenderableTalkSession).map(toTalkHistoryItem));

  // 선생님에게 넣을 안내 글 — props로(클라이언트 모듈이 프롬프트 파일을 값으로 import하지 않게). 사람이 달라도 같은 선생님(§29-9 4)
  const notes: TalkAppNotes = { greeting: TALK_GREETING_INSTRUCTIONS, wrapup: TALK_WRAPUP_INSTRUCTIONS, nudge: TALK_NUDGE_NOTE };

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-6">
        <h1 className="t-book-title">💬 자유대화</h1>
        <p className="t-lead mt-1">Sunny 선생님과 영어로 전화하듯 이야기해요. 막히면 화면에 말해 볼 문장이 떠요.</p>
      </header>

      <TalkStartView vocabBooks={vocabBooks} history={history} notes={notes} view={view} />
    </main>
  );
}

// ---------------------------------------------------------------------------
// 자유대화 보기 `/english/talk/[id]` — 그 사람 대화만(다른 사람 대화는 404)
// ---------------------------------------------------------------------------

/** 그 사람의 렌더 가능한 대화(아니면 null) — 메타데이터와 본문이 같이 쓴다 */
export async function loadTalkOf(id: string, person: Person): Promise<TalkSessionRecord | null> {
  if (!isFirestoreDocId(id)) return null;
  const record = await getStore().getTalkSession(id);
  if (!isRenderableTalkSession(record)) return null;
  return personOfRecord(record, "eunwoo-english") === person ? record : null;
}

export async function TalkDetailBody({ view, id, debug }: { view: PersonView; id: string; debug: boolean }) {
  const record = await loadTalkOf(id, view.person);
  if (!record) notFound();

  return (
    // 넓은 가로 화면에서는 폭을 넓혀 그림·카드 | 스크립트 두 칸으로(talk.module.css reviewMain·reviewGrid)
    <main className={`mx-auto max-w-2xl px-4 pb-16 pt-6 ${talkStyles.reviewMain}`}>
      <header className="mb-4">
        <div className="flex items-center justify-between gap-3">
          <Link href={areaHref(view, "/english/talk")} className="u-navbtn">
            ← 자유대화
          </Link>
          <p className="t-caption flex-none">{formatKstDate(record.createdAt)}</p>
        </div>
      </header>
      <TalkReviewView
        id={record.id}
        titleKo={record.titleKo}
        topicLabelKo={record.topic.labelKo}
        durationSec={record.durationSec}
        childTurnCount={record.childTurnCount}
        sceneImageId={record.sceneImageId}
        sceneEn={record.sceneEn}
        cards={record.cards}
        turns={record.turns}
        explanations={record.explanations}
        debug={debug}
        view={view}
      />
    </main>
  );
}

// ---------------------------------------------------------------------------
// 영어 오늘의 복습 `/english/review` (SPEC §23-7·§23-11) — 그 사람 일정·그 사람 시험 기록으로 만든 큐
// ---------------------------------------------------------------------------

export async function EnglishReviewBody({ view }: { view: PersonView }) {
  const today = kstTodayString();
  const store = getStore();
  // 보기는 단어장 단어로 만든다 — 큐 읽기와 같은 목록. 못 읽으면 문제를 못 만든다(skipped로 안내)
  const [q, books] = await Promise.all([loadReviewQueue("english", today, store, view.person), store.listVocabBooks().catch(() => [])]);
  const quiz = buildEnglishReviewQuiz(q.cards, books, today);
  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-4">
        <p className="t-caption">영어</p>
        <h1 className="t-book-title mt-4">📅 오늘의 복습</h1>
        <p className="t-lead mt-1">전에 시험 본 단어예요. 뜻을 읽고 알맞은 단어를 골라요.</p>
      </header>
      <ReviewQuizRunner
        questions={quiz.questions}
        skipped={quiz.skipped}
        doneToday={q.doneToday}
        dueCount={q.dueCount}
        cap={q.cap}
        failedSources={q.failedSources}
        backHref={areaHref(view, "/english")}
        backLabel="영어로 돌아가기"
        person={view.person}
      />
    </main>
  );
}
