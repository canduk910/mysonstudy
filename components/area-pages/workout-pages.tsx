/**
 * components/area-pages/workout-pages.tsx — 💪 운동 화면 몸통(서버 컴포넌트) — 주인 옛 경로(`/workout`)와
 * 사람 경로(`/{eunwoo|mama|appa}/workout`, SPEC §29-8 1·5)가 같이 쓴다. 사람은 라우트 파일이 `view` prop으로 넘긴다.
 * 사이클·사다리·부상 휴식·기록은 **그 사람 사이클만**(lib/workout `workoutCyclesOf` — person 없음 = 아빠)으로 계산한다.
 * "오늘"은 서버에서 lib/kst로만 계산한다 — 렌더 중 클라이언트 시계 금지.
 */

import Link from "next/link";
import WorkoutView from "@/components/workout-view";
import { kstTodayString, shiftDateString } from "@/lib/kst";
import { PERSON_HUB_HREF, PERSON_LABEL_KO } from "@/lib/person-area";
import type { PersonView } from "@/lib/person-scope";
import { getStore } from "@/lib/store";
import { pickActiveWorkoutCycle, snapshot, workoutCyclesOf, workoutHistory, workoutJournal } from "@/lib/workout";

export async function WorkoutBody({ view }: { view: PersonView }) {
  const today = kstTodayString();
  const cycles = workoutCyclesOf(await getStore().listWorkoutCycles(), view.person);
  const active = pickActiveWorkoutCycle(cycles);
  const back = view.prefixed ? { href: PERSON_HUB_HREF[view.person], label: `← ${PERSON_LABEL_KO[view.person].name}` } : { href: "/appa", label: "← 과목 선택" };

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-6">
        <div className="flex items-center justify-between gap-3">
          <Link href={back.href} className="u-navbtn">
            {back.label}
          </Link>
        </div>
        <h1 className="t-book-title mt-4">💪 {PERSON_LABEL_KO[view.person].name}의 운동</h1>
        <p className="t-lead mt-1">
          러시안 파이터 풀업·푸시업 사다리 — 오늘 할 세트를 계산해 주고, 기록하면 다음 날을 정해요.
        </p>
      </header>

      <WorkoutView
        today={today}
        tomorrow={shiftDateString(today, 1)}
        snapshot={active ? snapshot(active, today) : null}
        history={workoutHistory(cycles)}
        log={workoutJournal(cycles, today)}
        person={view.person}
      />
    </main>
  );
}
