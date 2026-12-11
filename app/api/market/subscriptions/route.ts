/**
 * POST /api/market/subscriptions — 🛒 구독(SPEC §28-2 · §28-11 1). AI 없음 · 키 검사 없음.
 *
 * 본문 {person, courseId, planDays, inherit?}. inherit면 시작일 = 기존 기록에서 이어받을 첫 한 날(§28-12 — 영어회화 400, 기록을 못 읽으면 400).
 * 대상·일정이 카탈로그에 없으면 400 invalid_input, 같은 사람·코스에 status active 문서가 있으면
 * 409 already_active(구독 문서만으로 — 원자 단위 안에서, decideSubscribe). startDay = KST 오늘(이어받기면 위 규칙). 200 { ok:true, subscription(+progress) } · 500 save_failed.
 * 완강·중단 뒤 다시 구독하면 새 구독(새 startDay부터). 응답 shape: lib/streak-market `MarketSubscribeResponse`.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { kstTodayString } from "@/lib/kst";
import { loadMarketDays, marketWrapperDays, viewOf } from "@/lib/market-server";
import { getStore } from "@/lib/store";
import { MARKET_COURSE_IDS, type MarketSubscribeInput, type MarketSubscribeResponse } from "@/lib/streak-market";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ person: z.enum(["eunwoo", "mama", "appa"]), courseId: z.enum(MARKET_COURSE_IDS), planDays: z.number().int().min(1).max(1000), inherit: z.boolean().optional() }).strict();
type BodyInput = z.infer<typeof bodySchema>;
const requestMatchesSchema: [MarketSubscribeInput, BodyInput] extends [BodyInput, MarketSubscribeInput] ? true : never = true;
void requestMatchesSchema;

function json(body: MarketSubscribeResponse, status = 200) {
  return NextResponse.json(body, { status });
}

export async function POST(req: Request) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ ok: false, error: "invalid_input", messageKo: "JSON이 아니에요." }, 400);
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: "invalid_input", messageKo: "구독 형식이 맞지 않아요.", issues: parsed.error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message })) }, 400);
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const todayKst = kstTodayString(now);
  try {
    const store = getStore();
    // 이어받기(§28-12)면 그 사람·코스 한 판 날짜를 먼저 읽어 넘긴다(못 읽으면 decideSubscribe가 400 — 오늘로 조용히 바꾸지 않는다)
    const src = parsed.data.inherit ? await loadMarketDays(store, todayKst) : null;
    const keptDays = parsed.data.inherit ? marketWrapperDays(parsed.data.person, parsed.data.courseId, src) : undefined;
    const d = await store.createStreakSubscription(parsed.data, { todayKst, nowIso, keptDays });
    if (d.kind === "invalid") return json({ ok: false, error: "invalid_input", messageKo: d.messageKo }, 400);
    if (d.kind === "already_active") return json({ ok: false, error: "already_active", messageKo: "이미 진행 중인 구독이 있어요.", subscriptionId: d.existing.id }, 409);
    return json({ ok: true, subscription: viewOf(d.record, src ?? (await loadMarketDays(store, todayKst)), todayKst) });
  } catch (err) {
    console.error("[market/subscriptions] 저장 실패", err);
    return json({ ok: false, error: "save_failed", messageKo: "구독하지 못했어요. 잠시 뒤 다시 해 주세요." }, 500);
  }
}
