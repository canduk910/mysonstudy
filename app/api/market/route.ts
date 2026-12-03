/**
 * GET /api/market — 🛒 스트릭 마켓(SPEC §28-2 · §28-11). 읽기 · AI 없음 · 키 검사 없음.
 *
 * 200 { ok:true, today, catalog, subscriptions: [{...구독, progress}] }(사람·코스별 최신순) · 500 load_failed.
 * 진도는 스트릭 조립의 판정에서 파생(lib/market-server — 둘째 판정 금지). 그 사람 기록 읽기가 실패한 진행 중 구독은 progress.known=false.
 * 진행 중 래퍼가 파생으로 완강에 닿으면 처음 본 이때 구독 문서에 조건부로 확정한다(§28-11 1). 응답 shape: lib/streak-market `MarketResponse`.
 */
import { NextResponse } from "next/server";
import { kstTodayString } from "@/lib/kst";
import { computeMarketResponse } from "@/lib/market-server";
import { getStore } from "@/lib/store";
import type { MarketResponse } from "@/lib/streak-market";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: MarketResponse, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function GET() {
  try {
    return json(await computeMarketResponse(getStore(), kstTodayString()));
  } catch (err) {
    console.error("[market] 읽기 실패", err);
    return json({ ok: false, error: "load_failed", messageKo: "마켓을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요." }, 500);
  }
}
