/**
 * GET /api/en-talk/session/[n]?person= — 🗽 회차 n의 내용(SPEC §28-7). 읽기 · AI 없음.
 * 200 EnTalkSessionOk(replay 여부·회차 일차·그날(들) 내용) · 400 invalid_input · 404 no_subscription|no_content ·
 * 409 ahead(아직 차례 아님)|tomorrow(오늘 새 회차를 이미 끝냄 — 하루 한 회차) · 500 load_failed. 응답 shape: lib/en-talk-contract `EnTalkSessionResponse`.
 */
import { NextResponse, type NextRequest } from "next/server";
import type { EnTalkSessionResponse } from "@/lib/en-talk-contract";
import { resolveEnTalkSession } from "@/lib/en-talk-server";
import type { EnTalkPerson } from "@/lib/en-talk-streak";
import { kstTodayString } from "@/lib/kst";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: EnTalkSessionResponse, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ n: string }> }) {
  const { n } = await params;
  const person = req.nextUrl.searchParams.get("person");
  if (!/^[1-9]\d{0,2}$/.test(n) || (person !== "appa" && person !== "mama" && person !== "eunwoo")) return json({ ok: false, error: "invalid_input", messageKo: "회차 번호나 사람이 올바르지 않아요." }, 400);
  try {
    const r = await resolveEnTalkSession(getStore(), person as EnTalkPerson, Number(n), kstTodayString());
    return json(r.body, r.status);
  } catch (err) {
    console.error("[en-talk/session] 읽기 실패", err);
    return json({ ok: false, error: "load_failed", messageKo: "불러오지 못했어요. 잠시 뒤 다시 해 주세요." }, 500);
  }
}
