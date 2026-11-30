"use client";

/**
 * components/person-bar.tsx — 스트릭 헤드라인 바로 아래 "누구 습관" 표시줄.
 *
 * 사람 영역(lib/person-area.ts `personOfPath`) 안의 화면에서만 보인다 — 홈·가족 보드·잠금 화면은 그리지 않는다.
 * 시험 화면(useExamScreen — lib/exam-screen.ts)에서도 그리지 않는다(헤드라인과 같은 판정).
 * 바로 아래 **어제 한 줄**(SPEC §17-12 — `recent`의 note): 만회 대기(pending)는 그 사람의 모든 화면, 나머지는 사람 허브에서만
 * (`visibleRecentNote`). 누르면 `/family`. 헤드라인과 한 번 읽은 응답을 나눠 쓴다(useStreak) — 읽기 실패면 줄이 없다.
 * sticky가 아니라 **문서 흐름 안의 얇은 줄**이다: 헤드라인(sticky top-0)·영어 모바일 상단바(sticky top: --streak-h)와 겹치지 않고,
 * 스크롤하면 함께 올라간다. 영어 셸은 lg↑에서 고정 사이드바(15rem)가 왼쪽을 덮으므로 그만큼 민다. `print-hide`.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useExamScreen } from "@/components/use-exam-screen";
import { useStreak } from "@/components/use-streak";
import { PERSON_HUB_HREF, PERSON_LABEL_KO, personOfPath } from "@/lib/person-area";
import { visibleRecentNote } from "@/lib/streak-recent";

export default function PersonBar() {
  const pathname = usePathname();
  const exam = useExamScreen(); // 시험 화면에선 헤드라인과 함께 숨는다(lib/exam-screen.ts — 같은 판정)
  const data = useStreak();
  const person = personOfPath(pathname);
  if (person == null || exam) return null;
  const { emoji, name } = PERSON_LABEL_KO[person];
  // 시험 화면은 위에서 이미 걸렀다(블록 포함) — 여기선 경로 판정만 다시 지난다
  const note = visibleRecentNote({ pathname, blockCount: 0, recent: data?.recent });
  const english = pathname === "/english" || (pathname ?? "").startsWith("/english/");
  return (
    <div className={`print-hide border-b border-line bg-surface ${english ? "lg:pl-60" : ""}`} data-person-bar={person}>
      <div className="mx-auto flex max-w-2xl items-center gap-2 px-4 py-1.5">
        <Link href={PERSON_HUB_HREF[person]} className="t-caption font-medium text-ink">
          <span aria-hidden>{emoji}</span> {name}의 습관
        </Link>
        <span className="t-caption text-ink-3" aria-hidden>
          ·
        </span>
        <Link href="/" className="t-caption text-ink-3 underline underline-offset-2">
          사람 바꾸기
        </Link>
      </div>
      {note && (
        <Link href="/family" className="block border-t border-line bg-accent-soft" data-recent-note={note.kind}>
          <span className="t-caption mx-auto block max-w-2xl px-4 py-2 font-medium text-accent-ink">{note.text}</span>
        </Link>
      )}
    </div>
  );
}
