/**
 * `/english/vocab/[id]/speak` — 주인(은우) 옛 경로 얇은 라우트(SPEC §29-9 5). 몸통은 사람 경로(`/{eunwoo|mama|appa}`/english/vocab/[id]/speak``)와 같은 컴포넌트
 * `components/area-pages/english-pages.tsx`의 `VocabSpeakBody` — 데이터 읽기·사람 필터·판정 규칙은 그쪽 주석을 본다.
 */

import type { Metadata } from "next";
import { VocabSpeakBody } from "@/components/area-pages/english-pages";
import { ownerView } from "@/lib/person-scope";
import { getStore } from "@/lib/store";
import { isRenderableVocabBook } from "@/lib/vocabbook-record";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const record = await getStore().getVocabBook(id);
  if (!record || !isRenderableVocabBook(record)) {
    return { title: "단어장을 찾을 수 없어요 — 은우 북카드" };
  }
  return { title: `${record.titleKo} 그림 보고 말하기 — 은우 북카드` };
}

export default async function OwnerVocabSpeakPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const mode = Array.isArray(sp.mode) ? sp.mode[0] : sp.mode;
  return <VocabSpeakBody view={ownerView("eunwoo-english")} id={id} isWrong={mode === "wrong"} />;
}
