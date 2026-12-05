/**
 * `/english/vocab/[id]` 단어장 상세 — 주인(은우) 옛 경로 얇은 라우트(SPEC §29-9 5). 몸통은 사람 경로(`/{eunwoo|mama|appa}`/english/vocab/[id]` 단어장 상세`)와 같은 컴포넌트
 * `components/area-pages/english-pages.tsx`의 `VocabDetailBody` — 데이터 읽기·사람 필터·판정 규칙은 그쪽 주석을 본다.
 */

import type { Metadata } from "next";
import { VocabDetailBody } from "@/components/area-pages/english-pages";
import { ownerView } from "@/lib/person-scope";
import { getStore } from "@/lib/store";
import { isRenderableVocabBook } from "@/lib/vocabbook-record";

// 저장 데이터는 요청 시점에 읽는다
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const record = await getStore().getVocabBook(id);
  if (!record || !isRenderableVocabBook(record)) {
    return { title: "단어장을 찾을 수 없어요 — 은우 북카드" };
  }
  return { title: `${record.titleKo} — 은우 북카드` };
}

export default async function VocabDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <VocabDetailBody view={ownerView("eunwoo-english")} id={id} />;
}
