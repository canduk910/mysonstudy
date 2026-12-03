/**
 * 🛒 스트릭 마켓 `/market`(SPEC §28-3) — 서버 컴포넌트 껍데기. 사람 표시줄 없음(personOfPath null — 가족 공용 화면).
 * 자료는 클라이언트(MarketView)가 `GET /api/market`으로 읽는다.
 */

import type { Metadata } from "next";
import Link from "next/link";
import MarketView from "@/components/market-view";

export const metadata: Metadata = {
  title: "스트릭 마켓 · 은우학습",
  description: "일정(30~200일)에 맞춰 스트릭을 구독하고, 가족별 완강을 봐요.",
};

export default function MarketPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-5">
        <Link href="/" className="u-navbtn">
          ← 처음으로
        </Link>
        <h1 className="t-book-title mt-4">🛒 스트릭 마켓</h1>
        <p className="t-lead mt-1">필요한 스트릭을 일정에 맞춰 구독해요. 한 날 수로 세서, 쉬어도 끊기지 않고 늦어질 뿐이에요.</p>
      </header>
      <MarketView />
    </main>
  );
}
