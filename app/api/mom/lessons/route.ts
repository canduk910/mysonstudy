/**
 * POST /api/mom/lessons — 끝낸 하루 레슨 기록 저장(설계 §4·§6-2). AI 없음.
 * 본문 = MomLessonRecord. id 멱등 — 같은 id를 다시 보내면 저장된 기록을 그대로 돌려준다(reused: true).
 * 화면은 레슨을 끝까지 했을 때만 보낸다 — 끝나지 않은 기록(finishedAt null)은 받지 않는다.
 * `?person=`(SPEC §29-8 3): 없으면 주인(엄마), 틀리면 400. 서버가 `person`을 붙여 저장한다. 같은 id가 다른 사람 기록이면 409 id_conflict.
 */
import { NextResponse } from "next/server";
import { momLessonSaveSchema } from "@/lib/mom-contract";
import { personOfRecord } from "@/lib/person-scope";
import { resolveRequestPerson } from "@/lib/person-server";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 64 * 1024;

function bad(messageKo: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, error: "invalid_input", messageKo, ...extra }, { status: 400 });
}

export async function POST(req: Request) {
  const who = resolveRequestPerson(req, "mom");
  if (!who.ok) return who.response;
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_BYTES) return NextResponse.json({ ok: false, error: "too_large", messageKo: "기록이 너무 커요." }, { status: 413 });
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return bad("JSON이 아니에요.");
  }
  const parsed = momLessonSaveSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message }));
    return bad("레슨 기록 형식이 맞지 않아요.", { issues });
  }
  const data = parsed.data;
  if (data.finishedAt === null) return bad("끝낸 레슨만 저장해요");
  try {
    const { record, reused } = await getStore().saveMomLesson({ ...data, person: who.person });
    // 같은 id의 다른 사람 기록이면 쓰지 않았다(reused) — 남의 기록을 내 것으로 돌려주지 않는다
    if (reused && personOfRecord(record, "mom") !== who.person) {
      return NextResponse.json({ ok: false, error: "id_conflict", messageKo: "같은 기록 번호가 이미 있어요. 화면을 새로 고쳐 다시 해 주세요." }, { status: 409 });
    }
    return NextResponse.json({ ok: true, reused });
  } catch (err) {
    console.error("[mom/lessons] 저장 실패", err);
    return NextResponse.json({ ok: false, error: "save_failed", messageKo: "저장하지 못했어요. 잠시 뒤 다시 해 주세요." }, { status: 500 });
  }
}
