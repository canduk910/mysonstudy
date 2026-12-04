/**
 * 💬 생활영어 하루 레슨 `/eunwoo/mom/lesson/[id]` — 사람 경로(SPEC §29-8 5) 얇은 라우트. 사람(은우)을 서버에서 prop으로 넘긴다 — 몸통은 주인 옛 경로와 같은 컴포넌트.
 * 기록·진도는 그 사람 것만(내용은 가족 공용 한 벌). 파일은 사람마다 같은 모양(app/{appa,mama,eunwoo}/…).
 */

import type { Metadata } from "next";
import { MomLessonBody } from "@/components/area-pages/mom-pages";
import { personPathView } from "@/lib/person-scope";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "생활영어 레슨 — 은우의 습관",
};

export default async function PersonMomLessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MomLessonBody view={personPathView("eunwoo")} id={id} />;
}
