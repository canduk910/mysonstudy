/**
 * PATCH /api/market/subscriptions/[id] — 🛒 중단(SPEC §28-2 · §28-11 1·3). AI 없음 · 키 검사 없음. **삭제 라우트는 없다**(기록은 남는다).
 *
 * 본문 {status:"stopped"}. 판정은 구독 문서만으로 원자 단위 안에서(decideStop): 없으면 404 not_found, 완강 확정 문서는 409 completed,
 * 이미 중단이면 같은 결과를 돌려주는 멱등 200. 진행 중 래퍼가 파생으로 이미 완강에 닿았으면 먼저 확정하고 409 completed(완강한 것을 멈추지 않는다).
 * 중단 때 doneDays = stoppedAt KST 날짜의 전날까지 한 날 수(파생 — 모르면 null). 200 { ok:true, subscription } · 400 · 500 save_failed.
 * 응답 shape: lib/streak-market `MarketStopResponse`.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { kstTodayString } from "@/lib/kst";
import { loadMarketDays, marketDaysFor, viewOf } from "@/lib/market-server";
import { getStore } from "@/lib/store";
import { marketDoneDaysBeforeStop, marketProgress, type MarketStopResponse } from "@/lib/streak-market";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ status: z.literal("stopped") }).strict();

function json(body: MarketStopResponse, status = 200) {
  return NextResponse.json(body, { status });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return json({ ok: false, error: "invalid_input", messageKo: "구독 id가 올바르지 않아요." }, 400);
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ ok: false, error: "invalid_input", messageKo: "JSON이 아니에요." }, 400);
  }
  if (!bodySchema.safeParse(raw).success) return json({ ok: false, error: "invalid_input", messageKo: "중단 요청 형식이 맞지 않아요({status:\"stopped\"})." }, 400);
  const now = new Date();
  const nowIso = now.toISOString();
  const todayKst = kstTodayString(now);
  try {
    const store = getStore();
    const [subs, src] = await Promise.all([store.listStreakSubscriptions(), loadMarketDays(store, todayKst)]);
    const sub = subs.find((s) => s.id === id) ?? null;
    if (!sub) return json({ ok: false, error: "not_found", messageKo: "그 구독이 없어요." }, 404);
    const days = marketDaysFor(sub, src);
    if (sub.status === "active") {
      const p = marketProgress(sub, days, todayKst);
      if (p.known && p.completedOn) {
        // 확정 결과를 보고 답한다 — 다른 요청이 먼저 중단했으면(noop · stopped) 아래 중단 경로로 내려가 멱등 200(Codex 리뷰 P3)
        const f = await store.finalizeStreakSubscription(sub.id, p.completedOn);
        if (f.record?.status === "completed") return json({ ok: false, error: "completed", messageKo: "이미 끝까지 해낸 구독이라 멈출 수 없어요." }, 409);
      }
    }
    const d = await store.stopStreakSubscription(id, { nowIso, doneDays: marketDoneDaysBeforeStop(sub, days, todayKst) });
    if (d.kind === "not_found") return json({ ok: false, error: "not_found", messageKo: "그 구독이 없어요." }, 404);
    if (d.kind === "completed") return json({ ok: false, error: "completed", messageKo: "이미 끝까지 해낸 구독이라 멈출 수 없어요." }, 409);
    // ok(이번에 중단) · already_stopped(이미 중단 — 쓰지 않고 같은 문서를 200으로 돌려준다, 멱등 §28-11 1)
    return json({ ok: true, subscription: viewOf(d.record, src, todayKst) });
  } catch (err) {
    console.error("[market/subscriptions] 중단 실패", err);
    return json({ ok: false, error: "save_failed", messageKo: "멈추지 못했어요. 잠시 뒤 다시 해 주세요." }, 500);
  }
}
