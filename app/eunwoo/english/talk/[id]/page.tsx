/**
 * 📗 자유대화 `/eunwoo/english/talk/[id]` — 사람 경로(SPEC §29-8 5·§29-9 5) 얇은 라우트. 사람(은우)을 서버에서 prop으로 넘긴다 — 몸통은 주인 옛 경로(`/english/talk/[id]`)와 같은 컴포넌트.
 * 시험 기록·오답노트·자유대화·복습은 그 사람 것만(단어장은 가족 공용 한 벌 — 편집은 주인 화면만). 파일은 사람마다 같은 모양(app/{appa,mama,eunwoo}/english/…).
 */

import type { Metadata } from "next";
import { TalkDetailBody } from "@/components/area-pages/english-pages";
import { personPathView } from "@/lib/person-scope";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "자유대화 — 은우의 습관",
};

export default async function PersonEnglishTalkItemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { id } = await params;
  const sp = await searchParams;
  return <TalkDetailBody view={personPathView("eunwoo")} id={id} debug={sp.debug === "1"} />;
}
