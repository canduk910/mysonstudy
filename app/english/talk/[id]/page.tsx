/**
 * `/english/talk/[id]` 자유대화 보기 — 주인(은우) 옛 경로 얇은 라우트(SPEC §29-9 5). 몸통은 사람 경로(`/{eunwoo|mama|appa}`/english/talk/[id]` 자유대화 보기`)와 같은 컴포넌트
 * `components/area-pages/english-pages.tsx`의 `TalkDetailBody` — 데이터 읽기·사람 필터·판정 규칙은 그쪽 주석을 본다.
 */

import type { Metadata } from "next";
import { TalkDetailBody, loadTalkOf } from "@/components/area-pages/english-pages";
import { ownerView } from "@/lib/person-scope";

export const dynamic = "force-dynamic";

interface DetailProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export async function generateMetadata({ params }: DetailProps): Promise<Metadata> {
  const { id } = await params;
  const record = await loadTalkOf(id, "eunwoo");
  if (!record) return { title: "대화를 찾을 수 없어요 — 은우 영어" };
  return { title: `${record.titleKo} — 자유대화` };
}

export default async function TalkDetailPage({ params, searchParams }: DetailProps) {
  const { id } = await params;
  const debug = (await searchParams).debug === "1";
  return <TalkDetailBody view={ownerView("eunwoo-english")} id={id} debug={debug} />;
}
