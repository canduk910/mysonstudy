/**
 * 아빠의 일본어 — 오늘의 복습 `/japanese/review` (SPEC §23-7). 서버 컴포넌트가 오늘 큐를 만들어(lib/review-server) 러너에 넘긴다.
 * AI 없음. 큐는 서버가 한 번 고정한다(hydration 안전) — 다시 열면 그때 다시 계산한다. 표현 도우미는 이 경로에서 막힌다(lib/phrase-helper-scope).
 * 주인(아빠) 옛 경로 — 몸통은 사람 경로(`/{사람}/japanese/review`, SPEC §29-8 4·5)와 같은 JaReviewBody.
 */

import type { Metadata } from "next";
import { JaReviewBody } from "@/components/area-pages/ja-daily-pages";
import { ownerView } from "@/lib/person-scope";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "아빠의 일본어 · 오늘의 복습 — 은우학습",
};

export default async function ReviewPage() {
  return <JaReviewBody view={ownerView("ja-daily")} />;
}
