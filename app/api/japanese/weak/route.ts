/**
 * GET /api/japanese/weak — 🤔 헷갈린 단어 수(SPEC §23-12, 일본어 허브 카드). 읽기 전용·AI 없음(키 검사 없음).
 *
 * 200 `JaWeakCountResponse`(lib/review-contract.ts) · 500 `load_failed`(일정을 못 읽음). 단어 내용은 싣지 않는다. PIN 게이트는 proxy가 자동.
 */

import { NextResponse } from "next/server";
import type { JaWeakCountResponse, ReviewErrorResponse } from "@/lib/review-contract";
import { loadJaWeakWords } from "@/lib/review-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: JaWeakCountResponse | ReviewErrorResponse, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function GET() {
  try {
    const r = await loadJaWeakWords();
    return json({ ok: true, count: r.words.length, partial: r.failed.length > 0 });
  } catch (err) {
    console.error("[ja-weak] 헷갈린 단어를 세지 못했다", err);
    return json({ ok: false, error: "load_failed", messageKo: "헷갈린 단어를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요." }, 500);
  }
}
