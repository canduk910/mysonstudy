/**
 * POST /api/english/talk/reorder — 지난 대화 목록 수동 정렬 (SPEC §15-1·§21-2) — 범용 계약(lib/reorder-contract.ts) 재사용,
 * 스토어만 reorderTalkSessions. AI 없음. 없는 id는 스토어가 조용히 건너뛴다.
 * - 200 { ok:true, count }(count = 그 사람 대화로 다시 매긴 수) / 400 invalid_input / 500 save_failed
 */

import { NextResponse } from "next/server";
import { recordsOfPerson } from "@/lib/person-scope";
import { resolveRequestPerson } from "@/lib/person-server";
import { getStore } from "@/lib/store";
import { reorderRequestSchema, type ReorderResponse } from "@/lib/reorder-contract";

export const runtime = "nodejs";

function json(body: ReorderResponse, status = 200) {
  return NextResponse.json(body, { status });
}

export async function POST(req: Request) {
  // 사람(SPEC §29-9 4) — 그 사람 대화의 id만 순서에 반영한다(다른 사람 id는 조용히 건너뜀 — 없는 id와 같은 규약). 잘못된 값 400
  const who = resolveRequestPerson(req, "eunwoo-english");
  if (!who.ok) return who.response;
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ ok: false, error: "invalid_input", messageKo: "요청 본문이 올바른 JSON이 아니에요." }, 400);
  }
  const parsed = reorderRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      {
        ok: false,
        error: "invalid_input",
        messageKo: parsed.error.issues[0]?.message ?? "정렬 순서를 확인해 주세요.",
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
      400,
    );
  }
  try {
    const store = getStore();
    const mine = new Set(recordsOfPerson(await store.listAllTalkSessions(), "eunwoo-english", who.person).map((t) => t.id));
    const ids = parsed.data.orderedIds.filter((id) => mine.has(id));
    await store.reorderTalkSessions(ids);
    // count = 실제로 다시 매긴 그 사람 대화 수(다른 사람 id는 세지 않는다 — QA P3-5)
    return json({ ok: true, count: ids.length });
  } catch {
    return json({ ok: false, error: "save_failed", messageKo: "순서를 저장하지 못했어요. 잠시 후 다시 시도해 주세요." }, 500);
  }
}
