"use client";

/**
 * "🤔 헷갈린 단어 n개" 진입 카드 (SPEC §23-12) — 일본어 허브. 마운트 뒤 `GET /api/japanese/weak`로 개수를 읽는다(허브는 정적 —
 * components/review-today-card와 같은 모양). 못 읽었거나 일부만 읽었으면 개수 없이 링크만. AI 없음.
 */

import Link from "next/link";
import { useEffect, useState } from "react";
import type { JaWeakCountResponse } from "@/lib/review-contract";

export default function JaWeakCard() {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/japanese/weak", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<JaWeakCountResponse>) : null))
      .then((b) => {
        if (alive && b && b.ok && !b.partial) setCount(b.count);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return (
    <Link href="/japanese/weak" className="u-entry u-entry-secondary mb-3 block" data-testid="ja-hub-weak">
      <span className="u-entry-title">{count !== null && count > 0 ? `🤔 헷갈린 단어 ${count}개` : "🤔 헷갈린 단어"}</span>
      <span className="u-entry-desc">
        {count === 0 ? "복습에서 헷갈렸어요·몰랐어요를 고르면 여기 모여요." : "복습에서 헷갈렸거나 몰랐던 단어만 모아 보고 PDF로 뽑아요."}
      </span>
    </Link>
  );
}
