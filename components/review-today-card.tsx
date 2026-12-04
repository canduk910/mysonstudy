"use client";

/**
 * "📅 오늘의 복습 n개" 진입 카드 (SPEC §23-7) — 세 영역 첫 화면(은우 영어 허브·일본어 허브·토익 허브)에 둔다.
 * 마운트 뒤 `GET /api/review/{area}`로 오늘 큐 길이를 읽는다(허브 페이지는 정적이라 서버에서 세지 않는다 — 허브가 store를 읽지 않게).
 * 못 읽으면 개수 없이 링크만 보인다(조용한 폴백). AI 없음.
 * 사람별(SPEC §29-8 4·5): `view`가 오면 그 사람 큐를 읽고(lib/person-fetch) 그 사람 경로 러너로 연결한다. 없으면 영역 주인·옛 경로.
 */

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ReviewArea, ReviewQueueResponse } from "@/lib/review-contract";
import { REVIEW_AREA_OWNER, REVIEW_AREA_PATH } from "@/lib/review-schedule";
import { personFetch } from "@/lib/person-fetch";
import { areaHref, type PersonView } from "@/lib/person-scope";

export default function ReviewTodayCard({ area, tone, view }: { area: ReviewArea; tone: "kid" | "adult"; view?: PersonView }) {
  const person = view?.person ?? REVIEW_AREA_OWNER[area];
  const [state, setState] = useState<{ count: number; doneToday: number } | null>(null);
  useEffect(() => {
    let alive = true;
    personFetch(person, `/api/review/${area}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<ReviewQueueResponse>) : null))
      .then((b) => {
        if (alive && b && b.ok) setState({ count: b.cards.length, doneToday: b.doneToday });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [area, person]);

  const count = state?.count ?? null;
  const title = count === null ? "📅 오늘의 복습" : count > 0 ? `📅 오늘의 복습 ${count}개` : "📅 오늘의 복습";
  const desc =
    count === null
      ? tone === "kid"
        ? "어제 배운 단어, 기억나는지 꺼내 볼까요?"
        : "가린 채 떠올리기 — 힌트를 조금씩 열어 가며 기억을 꺼내요."
      : count > 0
        ? tone === "kid"
          ? "전에 시험 본 단어예요. 알맞은 단어를 골라 맞혀 봐요!"
          : "보지 말고 떠올리세요. 막히면 첫 글자 → 뼈대 순으로 힌트를 열어요."
        : state && state.doneToday > 0
          ? tone === "kid"
            ? `오늘 ${state.doneToday}개 복습 끝! 내일 또 만나요.`
            : `오늘 ${state.doneToday}개 끝 — 다음 복습은 간격에 맞춰 다시 나와요.`
          : tone === "kid"
            ? "단어장 시험을 보면 복습할 단어가 생겨요."
            : "시험을 본 항목이 1→3→7→14→30일 간격으로 여기 돌아와요.";
  return (
    <Link href={areaHref(view, REVIEW_AREA_PATH[area])} className="u-entry u-entry-secondary mb-3 block" data-testid={`review-today-${area}`}>
      <span className="u-entry-title">{title}</span>
      <span className="u-entry-desc">{desc}</span>
    </Link>
  );
}
