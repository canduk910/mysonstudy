/**
 * 아빠 허브 `/appa` — 서버 컴포넌트(정적). 아빠의 과목(일본어·영어(토익스피킹)·운동)을 고른다.
 * 카드 문구는 예전 홈(`/`)의 과목 카드를 그대로 옮겼다. 사람 판정은 lib/person-area.ts.
 * 아빠의 영어(토익스피킹, `/toeic`)는 은우의 영어(`/english`)와 다른 과목이다(toeic.md §0-1).
 */

import type { Metadata } from "next";
import Link from "next/link";
import { EnTalkHubCard, MyStreaks, SubscribedOnly } from "@/components/my-streaks";

export const metadata: Metadata = {
  title: "아빠의 습관 · 은우학습",
  description: "아빠의 일본어, 영어(토익스피킹), 운동.",
};

export default function AppaHubPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="mb-8">
        <Link href="/" className="u-navbtn">
          ← 사람 선택
        </Link>
        <h1 className="t-book-title mt-4">🧑 아빠의 습관</h1>
        <p className="t-lead mt-1">과목을 골라 주세요.</p>
      </header>

      {/* 내 스트릭(SPEC §28-3) — 진행 중·완강 구독 + 🛒 마켓. 허브는 정적이라 클라이언트 조각이 마운트 뒤 읽는다 */}
      <MyStreaks person="appa" />

      {/* 일본어·영어가 윗줄, 운동·🗽 영어회화가 아랫줄(2026-12-03 — 영어회화 카드가 생겨 운동이 한 칸 전체를 쓰지 않는다) */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/japanese" className="u-entry u-entry-secondary">
          <span className="u-entry-icon" aria-hidden>
            🗾
          </span>
          <span className="u-entry-title">아빠의 일본어</span>
          <span className="u-entry-desc">
            아빠가 일본어를 공부하는 곳. JLPT 단어장을 레벨·주제로 만들고, 듀오링고 대화를 찍어 복습하고, 말하기 모의고사로 실전처럼 말해 봐요.
          </span>
        </Link>

        <Link href="/toeic" className="u-entry u-entry-secondary">
          <span className="u-entry-icon" aria-hidden>
            🎙️
          </span>
          <span className="u-entry-title">아빠의 영어 · 토익스피킹</span>
          <span className="u-entry-desc">
            아빠가 토익스피킹을 준비하는 곳. 표현집을 찍거나 파일로 넣어 발화 포인트와 함께 외우고, 소리 내어 말하는 시험을 봐요.
          </span>
        </Link>

        <Link href="/appa/workout" className="u-entry u-entry-secondary">
          <span className="u-entry-icon" aria-hidden>
            💪
          </span>
          <span className="u-entry-title">아빠의 운동</span>
          <span className="u-entry-desc">
            러시안 파이터 풀업·푸시업 사다리 — 오늘 할 세트를 계산해 주고, 기록하면 다음 날을 정해요.
          </span>
        </Link>

        {/* 사람별 기록(SPEC §29-2) — 다른 가족의 코스도 아빠 경로로(기록은 아빠 것만) */}
        <SubscribedOnly person="appa" courseId="mom-english">
          <Link href="/appa/mom" className="u-entry u-entry-secondary">
            <span className="u-entry-icon" aria-hidden>
              💬
            </span>
            <span className="u-entry-title">생활영어 · 소리 블록</span>
            <span className="u-entry-desc">엄마와 같은 소리 블록 1년 과정 — 틀로 듣고 따라 하고 말해요. 진도·기록은 아빠 것만.</span>
          </Link>
        </SubscribedOnly>

        {/* 🗽 매일 영어회화(SPEC §28-3) — 구독 중·완강일 때만. 다른 가족 코스 카드도 같은 규칙(SubscribedOnly — 2026-12-12) */}
        {/* 📗 영어 단어장·자유대화(SPEC §29-9 5) — 은우 영어 코스를 아빠 경로로(단어장은 공용, 시험·대화 기록은 아빠 것만) */}
        <SubscribedOnly person="appa" courseId="eunwoo-english">
          <Link href="/appa/english" className="u-entry u-entry-secondary">
            <span className="u-entry-icon" aria-hidden>
              📗
            </span>
            <span className="u-entry-title">영어 단어장·자유대화</span>
            <span className="u-entry-desc">가족이 함께 만든 단어장으로 시험 보고, Sunny 선생님과 5분 영어 대화. 기록은 아빠 것만.</span>
          </Link>
        </SubscribedOnly>

        <EnTalkHubCard person="appa" />
      </div>
    </main>
  );
}
