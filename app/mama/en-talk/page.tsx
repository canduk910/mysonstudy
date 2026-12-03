/**
 * 🗽 매일 영어회화 홈 `/mama/en-talk`(SPEC §28-7) — 서버 컴포넌트 껍데기. 사람 = 경로 첫 조각(엄마 — personOfPath).
 * 자료는 클라이언트(EnTalkHome)가 `GET /api/en-talk?person=mama`로 읽는다(원음 상태는 이 기기 IndexedDB라 클라이언트에서만 안다).
 */

import type { Metadata } from "next";
import Link from "next/link";
import EnTalkHome from "@/components/en-talk-home";

export const metadata: Metadata = {
  title: "매일 영어회화 — 엄마의 습관",
};

export default function EnTalkHomePage() {
  return (
    <main className="mx-auto max-w-xl px-4 pb-16 pt-6">
      <header className="mb-5">
        <Link href="/mama" className="u-navbtn">
          ← 엄마
        </Link>
        <h1 className="t-book-title mt-4">🗽 매일 영어회화</h1>
        <p className="t-lead mt-1">하루 한 회차 — 오늘의 표현 · 듣기 · 따라 말하기 · 🎤 말하기 체크. 쉬어도 끊기지 않고 끝낸 회차에서 이어 가요.</p>
      </header>
      <EnTalkHome person="mama" />
    </main>
  );
}
