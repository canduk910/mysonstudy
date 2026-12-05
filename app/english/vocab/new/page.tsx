/**
 * `/english/vocab/new` 단어장 만들기 — 주인(은우) 옛 경로 얇은 라우트(SPEC §29-9 5). 몸통은 사람 경로(`/{eunwoo|mama|appa}`/english/vocab/new` 단어장 만들기`)와 같은 컴포넌트
 * `components/area-pages/english-pages.tsx`의 `VocabNewBody` — 데이터 읽기·사람 필터·판정 규칙은 그쪽 주석을 본다.
 */

import type { Metadata } from "next";
import { VocabNewBody } from "@/components/area-pages/english-pages";
import { ownerView } from "@/lib/person-scope";

export const metadata: Metadata = {
  title: "단어장 만들기 — 은우 북카드",
  description: "단어장 페이지를 찍으면 단어를 읽어 표로 만들어 드려요.",
};

export default function VocabNewPage() {
  return <VocabNewBody view={ownerView("eunwoo-english")} />;
}
