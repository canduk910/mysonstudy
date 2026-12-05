/**
 * `/english/talk` 자유대화 시작 — 주인(은우) 옛 경로 얇은 라우트(SPEC §29-9 5). 몸통은 사람 경로(`/{eunwoo|mama|appa}`/english/talk` 자유대화 시작`)와 같은 컴포넌트
 * `components/area-pages/english-pages.tsx`의 `TalkStartBody` — 데이터 읽기·사람 필터·판정 규칙은 그쪽 주석을 본다.
 */

import type { Metadata } from "next";
import { TalkStartBody } from "@/components/area-pages/english-pages";
import { ownerView } from "@/lib/person-scope";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "자유대화 — 은우 영어",
  description: "Sunny 선생님과 영어로 전화하듯 이야기하고, 대화가 끝나면 문장마다 설명을 들어요.",
};

export default async function TalkStartPage() {
  return <TalkStartBody view={ownerView("eunwoo-english")} />;
}
