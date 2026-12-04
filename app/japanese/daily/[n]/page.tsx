/**
 * 🗓️ 오늘의 일본어 회차 `/japanese/daily/[n]` (설계 §4) — 서버 컴포넌트 껍데기. 회차 내용·진행·저장은 클라이언트(JaDailySessionView).
 * n 형식이 아니면 404. 아직 오지 않은 회차(409 ahead)·내용 없음은 화면이 안내한다.
 * 주인(아빠) 옛 경로 — 몸통은 사람 경로(SPEC §29-8 5)와 같은 JaDailySessionBody.
 */

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JaDailySessionBody } from "@/components/area-pages/ja-daily-pages";
import { ownerView } from "@/lib/person-scope";

export const metadata: Metadata = {
  title: "오늘의 일본어 — 아빠의 일본어",
};

export default async function JaDailySessionPage({ params }: { params: Promise<{ n: string }> }) {
  const { n } = await params;
  if (!/^[1-9]\d{0,2}$/.test(n)) notFound();
  return <JaDailySessionBody view={ownerView("ja-daily")} n={Number(n)} />;
}
