/**
 * components/area-pages/mom-pages.tsx — 💬 생활영어(엄마의 생활영어) 화면 몸통(서버 컴포넌트) — 주인 옛 경로(`/mom…`)와
 * 사람 경로(`/{eunwoo|mama|appa}/mom…`, SPEC §29-8 5)가 같이 쓴다. 사람은 라우트 파일이 `view` prop으로 넘긴다.
 * 진도·자동 감속·주간 테스트·복습은 **그 사람 레슨·테스트만**으로 계산한다(lib/person-scope recordsOfPerson). 블록(내용)은 가족 공용 한 벌.
 * 교재 문장은 화면 코드에 없다 — 모두 가져온 파일(스토어)에서 온다.
 */

import Link from "next/link";
import { notFound } from "next/navigation";
import MomHome from "@/components/mom-home";
import MomLessonRunner from "@/components/mom-lesson-runner";
import MomTestRunner, { type MomTestRunnerItem } from "@/components/mom-test-runner";
import ReviewRunner from "@/components/review-runner";
import { kstTodayString } from "@/lib/kst";
import type { MomBlock, MomSentence } from "@/lib/mom-content";
import type { MomTestRecord } from "@/lib/mom-contract";
import {
  buildMomWeeks,
  isFullMomTest,
  isMomTestWeek,
  isMomVirtualWeek,
  momPickTestItems,
  momProgress,
  momStageOfWeek,
  momTestSize,
  momToday,
  MOM_REVIEW_WEEKS,
  MOM_VIRTUAL_WEEK_OFFSET,
  type MomLesson,
} from "@/lib/mom-plan";
import { PERSON_HUB_HREF, PERSON_LABEL_KO } from "@/lib/person-area";
import { AREA_OWNER, areaHref, recordsOfPerson, type PersonView } from "@/lib/person-scope";
import { loadReviewQueue } from "@/lib/review-server";
import { getStore } from "@/lib/store";

type Stage = 0 | 1 | 2 | 3 | 4;

/** 블록(공용) + 그 사람 레슨·테스트 */
async function loadMomFor(view: PersonView) {
  const store = getStore();
  const [blocks, lessons, tests] = await Promise.all([store.listMomBlocks(), store.listMomLessons(), store.listMomTests()]);
  return { blocks, lessons: recordsOfPerson(lessons, "mom", view.person), tests: recordsOfPerson(tests, "mom", view.person) };
}

/** 화면 제목 — 주인(엄마)은 "👩 엄마의 생활영어", 다른 사람은 "💬 아빠의 생활영어"처럼 */
function momTitle(view: PersonView): string {
  return view.person === AREA_OWNER.mom ? "👩 엄마의 생활영어" : `💬 ${PERSON_LABEL_KO[view.person].name}의 생활영어`;
}

export async function MomHomeBody({ view }: { view: PersonView }) {
  const { blocks, lessons, tests } = await loadMomFor(view);
  const today = momToday({ blocks, lessons, tests });
  const progress = momProgress({ blocks, lessons, tests });
  // 주인 옛 경로는 엄마 허브, 사람 경로는 그 사람 허브
  const back = view.prefixed ? { href: PERSON_HUB_HREF[view.person], label: `← ${PERSON_LABEL_KO[view.person].name}` } : { href: "/mama", label: "← 과목 선택" };
  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <Link href={back.href} className="u-navbtn">{back.label}</Link>
      <h1 className="t-book-title mt-3">{momTitle(view)}</h1>
      <p className="t-lead">소리 블록으로 하루 한 레슨 — 듣고, 따라 하고, 말해 봐요.</p>
      <MomHome today={today} progress={progress} hasContent={blocks.length > 0} view={view} />
    </main>
  );
}

/**
 * 하루 레슨 — `buildMomWeeks`(실제 주·실제 복습 주) → 없으면 그 사람 `momToday`가 오늘 내준 레슨(자동 감속 가상 복습 주 `rw{N+100}`은
 * 진도 걷기 안에서만 생긴다 — 오늘 레슨일 때만 열린다). 둘 다 아니면 404.
 */
export async function MomLessonBody({ view, id }: { view: PersonView; id: string }) {
  const { blocks, lessons, tests } = await loadMomFor(view);

  let found: { lesson: MomLesson; stage: Stage } | null = null;
  for (const wp of buildMomWeeks(blocks)) {
    const l = wp.lessons.find((x) => x.id === id);
    if (l) {
      found = { lesson: l, stage: wp.stage };
      break;
    }
  }
  if (!found) {
    const today = momToday({ blocks, lessons, tests });
    if (today.kind === "lesson" && today.lesson.id === id) found = { lesson: today.lesson, stage: today.stage };
  }
  if (!found) notFound();
  const { lesson, stage } = found;

  // 문장 id → (문장, 블록)
  const byId = new Map<string, { s: MomSentence; b: MomBlock }>();
  for (const b of blocks) for (const s of b.sentences) byId.set(s.id, { s, b });

  const block = lesson.blockId ? (blocks.find((b) => b.id === lesson.blockId) ?? null) : null;
  // 복습 레슨은 틀 카드를 건너뛴다
  const frame = lesson.kind === "new" && block ? { text: block.frame.text, slots: block.frame.slots } : null;
  const explainKo = lesson.kind === "new" && block ? block.explainKo : null;
  const speak = lesson.speakIds.flatMap((sid) => {
    const hit = byId.get(sid);
    // 판정 틀은 문장이 나온 블록의 틀(레슨이 블록 둘에 걸치거나 복습 레슨이어도 문장마다 맞는 틀로)
    return hit ? [{ id: sid, en: hit.s.en, ko: hit.s.ko, chunks: hit.s.chunks, frameText: hit.b.frame.text }] : [];
  });
  const listen = lesson.listenIds.flatMap((sid) => {
    const hit = byId.get(sid);
    return hit ? [{ id: sid, en: hit.s.en, ko: hit.s.ko }] : [];
  });
  if (speak.length === 0) notFound();

  const weekLabel = isMomVirtualWeek(lesson.week) ? "복습 주" : `${lesson.week}주차`;

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <Link href={areaHref(view, "/mom")} className="u-navbtn">← {momTitle(view).slice(momTitle(view).indexOf(" ") + 1)}</Link>
      <p className="t-caption mt-3 text-ink-3">
        {lesson.kind === "review" ? "🔁 복습 레슨 · " : ""}
        {weekLabel} {lesson.day}일
      </p>
      <MomLessonRunner lesson={lesson} stage={stage} frame={frame} explainKo={explainKo} speak={speak} listen={listen} view={view} />
    </main>
  );
}

/**
 * 주간 테스트 — 주 번호: 실제 주 1~52, 자동 감속 가상 복습 주 101~152(isMomTestWeek). 그 밖은 404.
 * 그 사람이 그 주에 끝낸 테스트가 있으면 결과 화면(가장 늦게 끝낸 것), 없고 그 사람 오늘 할 일이 이 주의 테스트면 테스트, 둘 다 아니면 안내.
 */
export async function MomTestBody({ view, weekRaw }: { view: PersonView; weekRaw: string }) {
  if (!/^\d{1,3}$/.test(weekRaw)) notFound();
  const week = Number(weekRaw);
  if (!isMomTestWeek(week)) notFound();

  const { blocks, lessons, tests } = await loadMomFor(view);

  const isReview = isMomVirtualWeek(week) || MOM_REVIEW_WEEKS.includes(week);
  const title = isReview ? "🔁 복습 주 테스트" : `${week}주차 테스트`;

  // 문장 id → 화면 문항(문장이 나온 블록의 틀로 판정)
  const byId = new Map<string, MomTestRunnerItem>();
  for (const b of blocks) for (const s of b.sentences) byId.set(s.id, { id: s.id, en: s.en, ko: s.ko, frameText: b.frame.text });

  // 끝낸 테스트가 있으면 결과 화면(가장 늦게 끝낸 것)
  let done: MomTestRecord | null = null;
  for (const t of tests) {
    if (t.week !== week || !isFullMomTest(t)) continue;
    if (!done || (t.finishedAt as string) > (done.finishedAt as string) || (t.finishedAt === done.finishedAt && t.id > done.id)) done = t;
  }

  const homeHref = areaHref(view, "/mom");
  const head = (
    <>
      <Link href={homeHref} className="u-navbtn">← {momTitle(view).slice(momTitle(view).indexOf(" ") + 1)}</Link>
      <h1 className="t-section-title mt-3">{title}</h1>
    </>
  );

  if (done) {
    const items = done.items.map((it) => byId.get(it.sentenceId) ?? { id: it.sentenceId, en: "", ko: "(지금은 없는 문장)", frameText: "" });
    const stage = momStageOfWeek(isMomVirtualWeek(week) ? week - MOM_VIRTUAL_WEEK_OFFSET : week);
    return (
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
        {head}
        <MomTestRunner week={week} stage={stage} items={items} saved={done} view={view} />
      </main>
    );
  }

  const today = momToday({ blocks, lessons, tests });
  if (today.kind !== "test" || today.week !== week) {
    return (
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
        {head}
        <section className="u-card mt-4 p-6 text-center">
          <p className="text-2xl">🗓️</p>
          <p className="t-section-title mt-2">아직 이 테스트를 볼 차례가 아니에요</p>
          <p className="t-body mt-2 text-ink-2">그 주 레슨 4개를 다 끝내면 테스트가 열려요. 오늘 할 일은 홈에서 볼 수 있어요.</p>
          <Link href={homeHref} className="u-btn u-btn-primary mt-6 w-full text-lg" style={{ minHeight: 56 }}>
            홈으로
          </Link>
        </section>
      </main>
    );
  }

  const ids = momPickTestItems({ week, blocks, lessons, size: momTestSize(today.stage) });
  const items = ids.flatMap((sid) => {
    const it = byId.get(sid);
    return it ? [it] : [];
  });
  if (items.length === 0) notFound();

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      {head}
      <MomTestRunner week={week} stage={today.stage} items={items} saved={null} view={view} />
    </main>
  );
}

/** 오늘의 복습 — 그 사람이 레슨·테스트에서 말해 본 문장(mom-sentence)만, 그 사람 일정으로(SPEC §29-8 4) */
export async function MomReviewBody({ view }: { view: PersonView }) {
  const q = await loadReviewQueue("mom", kstTodayString(), getStore(), view.person);
  const homeHref = areaHref(view, "/mom");
  const name = momTitle(view).slice(momTitle(view).indexOf(" ") + 1);
  return (
    <main className="mx-auto max-w-xl px-4 pb-16 pt-6">
      <header className="mb-6">
        <div className="flex items-center justify-between gap-3">
          <Link href={homeHref} className="u-navbtn">
            ← {name}
          </Link>
        </div>
        <h1 className="t-book-title mt-4">📅 오늘의 복습</h1>
        <p className="t-lead mt-1">다시 읽지 말고 가린 채 떠올리세요. 힌트를 늦게 열수록 다음 복습이 멀어져요.</p>
      </header>
      <ReviewRunner
        area="mom"
        tone="adult"
        cards={q.cards}
        doneToday={q.doneToday}
        dueCount={q.dueCount}
        cap={q.cap}
        failedSources={q.failedSources}
        backHref={homeHref}
        backLabel={name}
        person={view.person}
      />
    </main>
  );
}
