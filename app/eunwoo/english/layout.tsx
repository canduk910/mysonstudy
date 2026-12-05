/**
 * 📗 사람 경로 영어 셸 `app/eunwoo/english/layout.tsx` (SPEC §29-9 5) — 주인 옛 경로의 EnglishNav(`/english` 절대 경로·북카드 메뉴)
 * 대신 사람 경로 안에서만 도는 작은 내비를 얹는다. 사람은 prop으로(경로 추론 없음 — §29-8 5).
 */

import type { ReactNode } from "react";
import { PersonEnglishNav } from "@/components/area-pages/english-pages";
import { personPathView } from "@/lib/person-scope";

export default function PersonEnglishLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PersonEnglishNav view={personPathView("eunwoo")} />
      {children}
    </>
  );
}
