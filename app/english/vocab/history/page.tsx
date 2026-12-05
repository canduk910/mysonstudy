/**
 * `/english/vocab/history` 모든 시험 기록 — 주인(은우) 옛 경로 얇은 라우트(SPEC §29-9 5). 몸통은 사람 경로(`/{eunwoo|mama|appa}`/english/vocab/history` 모든 시험 기록`)와 같은 컴포넌트
 * `components/area-pages/english-pages.tsx`의 `VocabHistoryAllBody` — 데이터 읽기·사람 필터·판정 규칙은 그쪽 주석을 본다.
 */

import type { Metadata } from "next";
import { VocabHistoryAllBody } from "@/components/area-pages/english-pages";
import { ownerView } from "@/lib/person-scope";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "시험 기록 — 은우 북카드",
  description: "모든 단어장의 시험 응시 기록을 시간순으로 봐요.",
};

export default async function VocabHistoryAllPage() {
  return <VocabHistoryAllBody view={ownerView("eunwoo-english")} />;
}
