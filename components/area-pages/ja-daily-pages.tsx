/**
 * components/area-pages/ja-daily-pages.tsx — 🗓️ 오늘의 일본어 화면 몸통(서버 컴포넌트) — 주인 옛 경로(`/japanese/daily…`)와
 * 사람 경로(`/{eunwoo|mama|appa}/japanese/daily…`, SPEC §29-8 5)가 같이 쓴다. 사람은 라우트 파일이 `view` prop으로 넘긴다
 * (프록시 rewrite·usePathname으로 추론하지 않는다). 기록·진도는 그 사람 것, 내용은 가족 공용 한 벌.
 */

import Link from "next/link";
import JaDailyHome from "@/components/ja-daily-home";
import JaDailySessionView from "@/components/ja-daily-session-view";
import ReviewRunner from "@/components/review-runner";
import { PERSON_HUB_HREF, PERSON_LABEL_KO } from "@/lib/person-area";
import { AREA_OWNER, areaHref, type Person, type PersonView } from "@/lib/person-scope";
import { kstTodayString } from "@/lib/kst";
import { loadReviewQueue } from "@/lib/review-server";
import { getStore } from "@/lib/store";

/** 사람 경로 화면 제목 꼬리 — "엄마의 습관" */
export function personHabitTitle(person: Person): string {
  return `${PERSON_LABEL_KO[person].name}의 습관`;
}

/** 오늘의 일본어 홈의 "←" — 주인 옛 경로는 일본어 허브, 사람 경로는 그 사람 허브 */
function jaDailyBack(view: PersonView): { href: string; label: string } {
  if (!view.prefixed) return { href: "/japanese", label: "← 일본어" };
  return { href: PERSON_HUB_HREF[view.person], label: `← ${PERSON_LABEL_KO[view.person].name}` };
}

export function JaDailyHomeBody({ view }: { view: PersonView }) {
  const back = jaDailyBack(view);
  return (
    <main className="mx-auto max-w-xl px-4 pb-16 pt-6">
      <header className="mb-5">
        <div className="flex items-center justify-between gap-3">
          <Link href={back.href} className="u-navbtn">
            {back.label}
          </Link>
        </div>
        <h1 className="t-book-title mt-4">🗓️ 오늘의 일본어</h1>
        <p className="t-lead mt-1">하루 30분 — 회화 · N5 단어 · 시험 대비 · 복습. 쉬어도 내용을 건너뛰지 않고 끝낸 회차에서 이어 가요.</p>
      </header>
      <JaDailyHome view={view} />
    </main>
  );
}

export function JaDailySessionBody({ view, n }: { view: PersonView; n: number }) {
  return (
    <main className="mx-auto max-w-xl px-4 pb-16 pt-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <Link href={areaHref(view, "/japanese/daily")} className="u-navbtn">
          ← 오늘의 일본어
        </Link>
      </div>
      <JaDailySessionView key={n} n={n} view={view} />
    </main>
  );
}

/**
 * 일본어 오늘의 복습 — 주인은 아빠 일본어 전체 큐(단어장·한자·N5), 다른 사람은 그 사람의 오늘의 일본어 N5 단어만(lib/review-server
 * `reviewSourcesFor` — Codex 설계 14). 헷갈린 단어 모음은 주인 전용이라 주인에게만 링크.
 */
export async function JaReviewBody({ view }: { view: PersonView }) {
  const q = await loadReviewQueue("japanese", kstTodayString(), getStore(), view.person);
  const isOwner = view.person === AREA_OWNER["ja-daily"];
  const back = view.prefixed ? { href: areaHref(view, "/japanese/daily"), label: "오늘의 일본어로 돌아가기", nav: "← 오늘의 일본어" } : { href: "/japanese", label: "일본어로 돌아가기", nav: "← 일본어" };
  return (
    <main className="mx-auto max-w-xl px-4 pb-16 pt-6">
      <header className="mb-6">
        <div className="flex items-center justify-between gap-3">
          <Link href={back.href} className="u-navbtn">
            {back.nav}
          </Link>
        </div>
        <h1 className="t-book-title mt-4">📅 오늘의 복습</h1>
        <p className="t-lead mt-1">다시 읽지 말고 가린 채 떠올리세요. 힌트를 늦게 열수록 다음 복습이 멀어져요.</p>
      </header>
      <ReviewRunner
        area="japanese"
        tone="adult"
        cards={q.cards}
        doneToday={q.doneToday}
        dueCount={q.dueCount}
        cap={q.cap}
        failedSources={q.failedSources}
        backHref={back.href}
        backLabel={back.label}
        person={view.person}
        {...(isOwner ? { summaryLink: { href: "/japanese/weak", label: "🤔 헷갈린 단어 모음 · PDF" } } : {})}
      />
    </main>
  );
}
