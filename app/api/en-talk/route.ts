/**
 * GET /api/en-talk?person=appa|mama|eunwoo — 🗽 매일 영어회화 홈 상태(SPEC §28-7 끝). 읽기 · AI 없음.
 * 200 EnTalkHomeOk(반입 일차 · 최신 구독+진도 · 과정표 · 끝낸 회차 · 다음 회차/하루 한 회차 · 기록) · 400 invalid_input · 500 load_failed.
 * 응답 shape: lib/en-talk-contract `EnTalkHomeResponse`.
 */
import { NextResponse, type NextRequest } from "next/server";
import type { EnTalkHomeResponse } from "@/lib/en-talk-contract";
import { buildEnTalkHome } from "@/lib/en-talk-server";
import type { EnTalkPerson } from "@/lib/en-talk-streak";
import { kstTodayString } from "@/lib/kst";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: EnTalkHomeResponse, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function GET(req: NextRequest) {
  const person = req.nextUrl.searchParams.get("person");
  if (person !== "appa" && person !== "mama" && person !== "eunwoo") return json({ ok: false, error: "invalid_input", messageKo: "사람이 올바르지 않아요." }, 400);
  try {
    return json(await buildEnTalkHome(getStore(), person as EnTalkPerson, kstTodayString()));
  } catch (err) {
    console.error("[en-talk] 읽기 실패", err);
    return json({ ok: false, error: "load_failed", messageKo: "불러오지 못했어요. 잠시 뒤 다시 열어 주세요." }, 500);
  }
}
