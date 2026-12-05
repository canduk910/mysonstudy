/**
 * 📗 그림 보고 말하기 `/eunwoo/english/vocab/[id]/speak` — 사람 경로(SPEC §29-8 5·§29-9 5) 얇은 라우트. 사람(은우)을 서버에서 prop으로 넘긴다 — 몸통은 주인 옛 경로(`/english/vocab/[id]/speak`)와 같은 컴포넌트.
 * 시험 기록·오답노트·자유대화·복습은 그 사람 것만(단어장은 가족 공용 한 벌 — 편집은 주인 화면만). 파일은 사람마다 같은 모양(app/{appa,mama,eunwoo}/english/…).
 */

import type { Metadata } from "next";
import { VocabSpeakBody } from "@/components/area-pages/english-pages";
import { personPathView } from "@/lib/person-scope";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "그림 보고 말하기 — 은우의 습관",
};

export default async function PersonEnglishVocabItemSpeakPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const mode = Array.isArray(sp.mode) ? sp.mode[0] : sp.mode;
  return <VocabSpeakBody view={personPathView("eunwoo")} id={id} isWrong={mode === "wrong"} />;
}
