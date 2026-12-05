/**
 * `/english` 허브 — 주인(은우) 옛 경로 얇은 라우트(SPEC §29-9 5). 몸통은 사람 경로(`/{eunwoo|mama|appa}`/english` 허브`)와 같은 컴포넌트
 * `components/area-pages/english-pages.tsx`의 `EnglishHubBody` — 데이터 읽기·사람 필터·판정 규칙은 그쪽 주석을 본다.
 */

import type { Metadata } from "next";
import { EnglishHubBody } from "@/components/area-pages/english-pages";
import { ownerView } from "@/lib/person-scope";

export const metadata: Metadata = {
  title: "영어 · 은우학습",
  description: "북카드로 책을 읽고, 단어장으로 단어를 정복하고, 자유대화로 영어로 말해 봐요.",
};

export default function EnglishHubPage() {
  return <EnglishHubBody view={ownerView("eunwoo-english")} />;
}
