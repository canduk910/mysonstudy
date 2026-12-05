/**
 * `/english/vocab/wrong` 오답노트(통합) — 주인(은우) 옛 경로 얇은 라우트(SPEC §29-9 5). 몸통은 사람 경로(`/{eunwoo|mama|appa}`/english/vocab/wrong` 오답노트(통합)`)와 같은 컴포넌트
 * `components/area-pages/english-pages.tsx`의 `VocabWrongAllBody` — 데이터 읽기·사람 필터·판정 규칙은 그쪽 주석을 본다.
 */

import type { Metadata } from "next";
import { VocabWrongAllBody } from "@/components/area-pages/english-pages";
import { ownerView } from "@/lib/person-scope";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "오답노트 — 은우 북카드",
  description: "모든 DAY의 틀린 단어를 모아 다시 풀어요.",
};

export default async function VocabWrongAllPage() {
  return <VocabWrongAllBody view={ownerView("eunwoo-english")} />;
}
