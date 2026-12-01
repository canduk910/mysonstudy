/**
 * 아빠의 일본어 — 🤔 헷갈린 단어 모음 `/japanese/weak` (SPEC §23-12). 서버 컴포넌트가 모음을 읽어(lib/review-server) 넘긴다.
 * 새 저장·AI 없음. 일정을 못 읽으면 빈 목록이 아니라 오류를 보인다. 거르기·차례·인쇄는 클라이언트(components/ja-weak-view).
 */

import type { Metadata } from "next";
import Link from "next/link";
import JaWeakView from "@/components/ja-weak-view";
import type { JaWeakWordList } from "@/lib/ja-weak-words";
import { kstTodayString } from "@/lib/kst";
import { loadJaWeakWords } from "@/lib/review-server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "헷갈린 단어 모음 — 아빠의 일본어",
};

export default async function JaWeakPage() {
  let list: JaWeakWordList | null = null;
  try {
    list = await loadJaWeakWords();
  } catch (err) {
    console.error("[ja-weak] 헷갈린 단어를 읽지 못했다", err);
  }
  return (
    <main className="mx-auto max-w-xl px-4 pb-16 pt-6 print:max-w-none print:p-0">
      <header className="print-hide mb-5">
        <div className="flex items-center justify-between gap-3">
          <Link href="/japanese" className="u-navbtn">
            ← 일본어
          </Link>
        </div>
        <h1 className="t-book-title mt-4">🤔 헷갈린 단어 모음</h1>
        <p className="t-lead mt-1">오늘의 복습에서 헷갈렸어요·몰랐어요를 고른 단어예요.</p>
      </header>
      {list === null ? (
        <section className="u-box" role="alert" data-testid="ja-weak-error">
          <p className="t-body text-danger">헷갈린 단어를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>
          {/* 빈 href = 지금 주소(조건 포함) 전체 새로고침 — 서버에서 다시 읽는다 */}
          <a href="" className="u-btn u-btn-secondary mt-3">
            다시 열기
          </a>
        </section>
      ) : (
        <JaWeakView list={list} today={kstTodayString()} />
      )}
    </main>
  );
}
