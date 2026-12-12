/**
 * 은우 허브 `/eunwoo` — 서버 컴포넌트(정적). 은우의 과목(영어·수학)을 고른다.
 * 카드 문구는 예전 홈(`/`)의 과목 카드를 그대로 옮겼다. 사람 판정은 lib/person-area.ts.
 * 영어(`/english`)는 그 아래 다시 북카드·단어장·자유대화를 고르는 허브다(SPEC §21).
 */

import type { Metadata } from "next";
import Link from "next/link";
import { EnTalkHubCard, MyStreaks, SubscribedOnly } from "@/components/my-streaks";

export const metadata: Metadata = {
  title: "은우의 습관 · 은우학습",
  description: "은우의 영어(북카드·단어장·자유대화)와 수학코치.",
};

export default function EunwooHubPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-8">
        <Link href="/" className="u-navbtn">
          ← 사람 선택
        </Link>
        <h1 className="t-book-title mt-4">🧒 은우의 습관</h1>
        <p className="t-lead mt-1">과목을 골라 주세요.</p>
      </header>

      {/* 내 스트릭(SPEC §28-3) — 진행 중·완강 구독 + 🛒 마켓. 허브는 정적이라 클라이언트 조각이 마운트 뒤 읽는다 */}
      <MyStreaks person="eunwoo" />

      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/english" className="u-entry u-entry-primary">
          <span className="u-entry-icon" aria-hidden>
            📚
          </span>
          <span className="u-entry-title">영어</span>
          <span className="u-entry-desc">
            영어책 표지를 찍어 학습 카드를 만드는 북카드, 단어장을 찍어 표·카드로 모으는 단어장
            정복, 그리고 Sunny 선생님과 영어로 이야기하는 자유대화.
          </span>
        </Link>

        <Link href="/math" className="u-entry u-entry-secondary">
          <span className="u-entry-icon" aria-hidden>
            🔢
          </span>
          <span className="u-entry-title">수학 · 수학코치</span>
          <span className="u-entry-desc">
            문제집 사진을 찍거나 문제를 입력하면 &lsquo;왜 그렇게 푸는지&rsquo;를 탐정 시간 · 되감기 ·
            다시 재생 3막으로 설명해요. 답은 검산을 거쳐 보여 줘요.
          </span>
        </Link>

        {/* 사람별 기록(SPEC §29-2) — 가족의 다른 코스도 은우 경로로(기록은 은우 것만) */}
        <SubscribedOnly person="eunwoo" courseId="ja-daily">
          <Link href="/eunwoo/japanese/daily" className="u-entry u-entry-secondary">
            <span className="u-entry-icon" aria-hidden>
              🗓️
            </span>
            <span className="u-entry-title">오늘의 일본어</span>
            <span className="u-entry-desc">하루 30분 · 90회 과정 — 회화 따라 말하기·단어·복습. 진도·기록은 은우 것만.</span>
          </Link>
        </SubscribedOnly>

        <SubscribedOnly person="eunwoo" courseId="mom-english">
          <Link href="/eunwoo/mom" className="u-entry u-entry-secondary">
            <span className="u-entry-icon" aria-hidden>
              💬
            </span>
            <span className="u-entry-title">생활영어 · 소리 블록</span>
            <span className="u-entry-desc">소리 블록 틀로 듣고 따라 하고 말해요. 진도·기록은 은우 것만.</span>
          </Link>
        </SubscribedOnly>

        <SubscribedOnly person="eunwoo" courseId="workout">
          <Link href="/eunwoo/workout" className="u-entry u-entry-secondary">
            <span className="u-entry-icon" aria-hidden>
              💪
            </span>
            <span className="u-entry-title">운동 · 러시안 파이터</span>
            <span className="u-entry-desc">풀업·푸시업 사다리 — 오늘 할 세트를 계산해 주고, 기록하면 다음 날을 정해요.</span>
          </Link>
        </SubscribedOnly>

        {/* 🗽 매일 영어회화(SPEC §28-3) — 구독 중·완강일 때만. 다른 가족 코스 카드도 같은 규칙(SubscribedOnly — 2026-12-12) */}
        <EnTalkHubCard person="eunwoo" />
      </div>
    </main>
  );
}
