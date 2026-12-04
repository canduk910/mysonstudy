/**
 * GET /api/review/{area}?person= — 오늘의 복습 큐(SPEC §23-6). 읽기 전용·AI 없음(키 검사 없음). area = english | japanese | toeic | mom.
 * `person`(SPEC §29-8 4): 없으면 영역 주인, 그 사람 일정·출처만. 모르는 값·사람별 출처가 없는 영역(은우 영어·토익)의 다른 사람은 400.
 *
 * 200 `ReviewQueueResponse`(lib/review-contract.ts) · 400 `invalid_input`(모르는 영역) · 500 `load_failed`(일정 컬렉션을 못 읽음).
 * 출처 하나를 못 읽으면 그 출처만 빠지고 200(`failedSources`). 캐시 없음(no-store). PIN 게이트는 proxy가 자동.
 * 홈의 "📅 오늘의 복습 n개" 카드가 이 개수를 읽는다(cards.length).
 */

import { personQueryRaw } from "@/lib/person-scope";
import { NextResponse } from "next/server";
import { kstTodayString } from "@/lib/kst";
import type { ReviewErrorResponse, ReviewQueueResponse } from "@/lib/review-contract";
import { isReviewArea } from "@/lib/review-schedule";
import { loadReviewQueue, parseReviewPerson } from "@/lib/review-server";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: ReviewQueueResponse | ReviewErrorResponse, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function GET(req: Request, { params }: { params: Promise<{ area: string }> }) {
  const { area } = await params;
  if (!isReviewArea(area)) return json({ ok: false, error: "invalid_input", messageKo: "모르는 복습 영역이에요." }, 400);
  const who = parseReviewPerson(personQueryRaw(req.url), area);
  if (!who.ok) return json({ ok: false, error: "invalid_input", messageKo: who.messageKo }, 400);
  try {
    // 응답 모양은 그대로(person은 싣지 않는다 — 요청한 사람이 안다)
    const { person: _person, ...q } = await loadReviewQueue(area, kstTodayString(), getStore(), who.person);
    void _person;
    return json({ ok: true, ...q });
  } catch (err) {
    console.error("[review] 큐를 만들지 못했다", err);
    return json({ ok: false, error: "load_failed", messageKo: "오늘의 복습을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요." }, 500);
  }
}
