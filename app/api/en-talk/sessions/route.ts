/**
 * POST /api/en-talk/sessions — 🗽 끝낸 회차 저장(SPEC §28-7 · §28-11 1·5). AI 없음 · 키 검사 없음.
 *
 * 본문 = EnTalkSessionRecord(lib/en-talk-contract `enTalkSessionSaveSchema` — 칸 넷, 하나 이상 done, 🎤 체크 ≤ 3). 판정은 저장 계층이 원자 단위
 * **안에서**(decideEnTalkSave): 같은 id·같은 본문 → 200 reused / 다른 본문 409 id_conflict · 구독 없음 404 subscription_not_found ·
 * 새 회차는 n = 끝낸 새 회차 수 + 1(아니면 400 out_of_order) · 그 startedAt KST 날짜에 이미 새 회차가 있으면 400 one_per_day ·
 * 중단·완강한 구독의 새 회차 400 not_active · 다시 하기는 끝낸 n만(400 replay_not_done). days는 서버가 계획으로 다시 계산해 저장한다.
 * L회차를 채우면 같은 원자 단위에서 구독을 completed로 확정(응답 completed:true). 200 { ok:true, reused, completed } · 413 · 500 save_failed.
 */
import { NextResponse } from "next/server";
import { enTalkSessionSaveSchema, type EnTalkSaveResponse } from "@/lib/en-talk-contract";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 64 * 1024;

function json(body: EnTalkSaveResponse, status = 200) {
  return NextResponse.json(body, { status });
}

export async function POST(req: Request) {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(len) && len > MAX_BYTES) return json({ ok: false, error: "too_large", messageKo: "기록이 너무 커요." }, 413);
  let text: string;
  try {
    text = await req.text();
  } catch {
    return json({ ok: false, error: "invalid_input", messageKo: "본문을 읽지 못했어요." }, 400);
  }
  if (Buffer.byteLength(text, "utf8") > MAX_BYTES) return json({ ok: false, error: "too_large", messageKo: "기록이 너무 커요." }, 413);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return json({ ok: false, error: "invalid_input", messageKo: "JSON이 아니에요." }, 400);
  }
  const parsed = enTalkSessionSaveSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.map(String).join("."), message: i.message }));
    return json({ ok: false, error: "invalid_input", messageKo: "회차 기록 형식이 맞지 않아요.", issues }, 400);
  }
  try {
    const d = await getStore().saveEnTalkSession(parsed.data, { nowIso: new Date().toISOString() });
    if (d.kind === "reused") return json({ ok: true, reused: true, completed: d.completed });
    if (d.kind === "conflict") return json({ ok: false, error: "id_conflict", messageKo: "같은 기록 id로 다른 내용이 왔어요. 화면을 새로 고쳐 다시 해 주세요." }, 409);
    if (d.kind === "not_found") return json({ ok: false, error: "subscription_not_found", messageKo: "구독을 찾지 못했어요." }, 404);
    if (d.kind === "invalid") return json({ ok: false, error: d.code, messageKo: d.messageKo, ...(d.nextN !== undefined ? { nextN: d.nextN } : {}) }, 400);
    return json({ ok: true, reused: false, completed: d.finalize !== null });
  } catch (err) {
    console.error("[en-talk/sessions] 저장 실패", err);
    return json({ ok: false, error: "save_failed", messageKo: "저장하지 못했어요. 잠시 뒤 다시 해 주세요." }, 500);
  }
}
