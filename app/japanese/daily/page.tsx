/**
 * 🗓️ 오늘의 일본어 홈 `/japanese/daily` (설계 docs/superpowers/specs/2026-11-15-ja-daily-design.md §5) — 서버 컴포넌트 껍데기.
 * 자료는 클라이언트(JaDailyHome)가 `GET /api/japanese/daily`로 읽는다(원음 상태는 이 기기의 IndexedDB라 어차피 클라이언트에서만 안다).
 * 주인(아빠) 옛 경로 — 몸통은 사람 경로(`/{사람}/japanese/daily`, SPEC §29-8 5)와 같은 JaDailyHomeBody.
 */

import type { Metadata } from "next";
import { JaDailyHomeBody } from "@/components/area-pages/ja-daily-pages";
import { ownerView } from "@/lib/person-scope";

export const metadata: Metadata = {
  title: "오늘의 일본어 — 아빠의 일본어",
};

export default function JaDailyPage() {
  return <JaDailyHomeBody view={ownerView("ja-daily")} />;
}
