/**
 * 엄마 허브 `/mama` — 서버 컴포넌트(정적). 엄마의 과목을 고른다(생활영어 + 사람별 기록으로 열린 오늘의 일본어·운동 — SPEC §29-2).
 * 카드 문구는 예전 홈(`/`)의 과목 카드를 그대로 옮겼다. 사람 판정은 lib/person-area.ts.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { EnTalkHubCard, MyStreaks, SubscribedOnly } from "@/components/my-streaks";

export const metadata: Metadata = {
  title: "엄마의 습관 · 은우학습",
  description: "엄마의 생활영어 — 소리 블록 틀로 듣고 따라 하고 말하기.",
};

export default function MamaHubPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-8">
        <Link href="/" className="u-navbtn">
          ← 사람 선택
        </Link>
        <h1 className="t-book-title mt-4">👩 엄마의 습관</h1>
        <p className="t-lead mt-1">과목을 골라 주세요.</p>
      </header>

      {/* 내 스트릭(SPEC §28-3) — 진행 중·완강 구독 + 🛒 마켓. 허브는 정적이라 클라이언트 조각이 마운트 뒤 읽는다 */}
      <MyStreaks person="mama" />

      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/mama/mom" className="u-entry u-entry-primary">
          <span className="u-entry-icon" aria-hidden>
            👩
          </span>
          <span className="u-entry-title">엄마의 생활영어</span>
          <span className="u-entry-desc">하루 5분부터 — 소리 블록 틀로 듣고 따라 하고 말해 봐요.</span>
        </Link>

        {/* 사람별 기록(SPEC §29-2) — 다른 가족의 코스도 엄마 경로로(기록은 엄마 것만) */}
        <SubscribedOnly person="mama" courseId="ja-daily">
          <Link href="/mama/japanese/daily" className="u-entry u-entry-secondary">
            <span className="u-entry-icon" aria-hidden>
              🗓️
            </span>
            <span className="u-entry-title">오늘의 일본어</span>
            <span className="u-entry-desc">하루 30분 · 90회 과정 — 회화 따라 말하기·N5 단어·복습. 진도·기록은 엄마 것만.</span>
          </Link>
        </SubscribedOnly>

        <SubscribedOnly person="mama" courseId="workout">
          <Link href="/mama/workout" className="u-entry u-entry-secondary">
            <span className="u-entry-icon" aria-hidden>
              💪
            </span>
            <span className="u-entry-title">운동 · 러시안 파이터</span>
            <span className="u-entry-desc">풀업·푸시업 사다리 — 오늘 할 세트를 계산해 주고, 기록하면 다음 날을 정해요.</span>
          </Link>
        </SubscribedOnly>

        {/* 🗽 매일 영어회화(SPEC §28-3) — 구독 중·완강일 때만. 다른 가족 코스 카드도 같은 규칙(SubscribedOnly — 2026-12-12) */}
        {/* 📗 영어 단어장·자유대화(SPEC §29-9 5) — 은우 영어 코스를 엄마 경로로(단어장은 공용, 시험·대화 기록은 엄마 것만) */}
        <SubscribedOnly person="mama" courseId="eunwoo-english">
          <Link href="/mama/english" className="u-entry u-entry-secondary">
            <span className="u-entry-icon" aria-hidden>
              📗
            </span>
            <span className="u-entry-title">영어 단어장·자유대화</span>
            <span className="u-entry-desc">가족이 함께 만든 단어장으로 시험 보고, Sunny 선생님과 5분 영어 대화. 기록은 엄마 것만.</span>
          </Link>
        </SubscribedOnly>

        <EnTalkHubCard person="mama" />
      </div>
    </main>
  );
}
