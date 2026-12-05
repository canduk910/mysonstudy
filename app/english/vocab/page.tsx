/**
 * `/english/vocab` 단어장 목록 — 주인(은우) 옛 경로 얇은 라우트(SPEC §29-9 5). 몸통은 사람 경로(`/{eunwoo|mama|appa}`/english/vocab` 단어장 목록`)와 같은 컴포넌트
 * `components/area-pages/english-pages.tsx`의 `VocabLibraryBody` — 데이터 읽기·사람 필터·판정 규칙은 그쪽 주석을 본다.
 */

import type { Metadata } from "next";
import { VocabLibraryBody } from "@/components/area-pages/english-pages";
import { ownerView } from "@/lib/person-scope";

// 저장 데이터는 요청 시점에 읽는다 (빌드 시점 정적화 방지)
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "단어장 — 은우 북카드",
  description: "찍어 만든 단어장을 모아 봐요.",
};

export default async function VocabLibraryPage() {
  return <VocabLibraryBody view={ownerView("eunwoo-english")} />;
}
