/**
 * 🗽 매일 영어회화 회차 `/eunwoo/en-talk/[n]`(SPEC §28-7) — 서버 컴포넌트 껍데기. 회차 내용·진행·저장은 클라이언트(EnTalkSessionView).
 * n 형식이 아니면 404. 아직 차례가 아닌 회차(409 ahead·tomorrow)·내용 없음은 화면이 안내한다.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import EnTalkSessionView from "@/components/en-talk-session-view";

export const metadata: Metadata = {
  title: "매일 영어회화 — 은우의 습관",
};

export default async function EnTalkSessionPage({ params }: { params: Promise<{ n: string }> }) {
  const { n } = await params;
  if (!/^[1-9]\d{0,2}$/.test(n)) notFound();
  return (
    <main className="mx-auto max-w-xl px-4 pb-16 pt-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <Link href="/eunwoo/en-talk" className="u-navbtn">
          ← 매일 영어회화
        </Link>
      </div>
      <EnTalkSessionView key={n} person="eunwoo" n={Number(n)} />
    </main>
  );
}
