/**
 * `/english/review` 오늘의 복습 — 주인(은우) 옛 경로 얇은 라우트(SPEC §29-9 5). 몸통은 사람 경로(`/{eunwoo|mama|appa}`/english/review` 오늘의 복습`)와 같은 컴포넌트
 * `components/area-pages/english-pages.tsx`의 `EnglishReviewBody` — 데이터 읽기·사람 필터·판정 규칙은 그쪽 주석을 본다.
 */

import type { Metadata } from "next";
import { EnglishReviewBody } from "@/components/area-pages/english-pages";
import { ownerView } from "@/lib/person-scope";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "은우 영어 · 오늘의 복습 — 은우학습",
};

export default async function ReviewPage() {
  return <EnglishReviewBody view={ownerView("eunwoo-english")} />;
}
