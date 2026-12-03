/**
 * POST /api/en-talk/import — 🗽 매일 영어회화 내용 파일(`en-talk/v1`) 가져오기(SPEC §28-5). AI 없음 · 키 검사 없음.
 *
 * 일차 단위 upsert — 해시가 같으면 그대로, 바뀐 날만 갱신, **파일에 없는 날은 지우지 않는다**. 내용은 가족 공용 한 벌(enTalkContent).
 * 200 { ok:true, result: {added, updated, unchanged} } · 400 invalid_input(+issues) · 413 too_large(4MB — 선언 길이·실제 바이트 두 번) · 500 save_failed.
 * 응답 shape: lib/en-talk-contract `EnTalkImportResponse`. 로그에 내용을 남기지 않는다(문서 수만).
 */
import { NextResponse } from "next/server";
import { EN_TALK_IMPORT_MAX_BYTES, enTalkImportFileSchema, type EnTalkImportResponse } from "@/lib/en-talk-contract";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: EnTalkImportResponse, status = 200) {
  return NextResponse.json(body, { status });
}
const tooLarge = () => json({ ok: false, error: "too_large", messageKo: "파일이 너무 커요(4MB까지)." }, 413);

export async function POST(req: Request) {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > EN_TALK_IMPORT_MAX_BYTES) return tooLarge();
  let text: string;
  try {
    text = await req.text();
  } catch {
    return json({ ok: false, error: "invalid_input", messageKo: "파일을 읽지 못했어요." }, 400);
  }
  if (Buffer.byteLength(text, "utf8") > EN_TALK_IMPORT_MAX_BYTES) return tooLarge();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return json({ ok: false, error: "invalid_input", messageKo: "JSON 파일이 아니에요." }, 400);
  }
  const parsed = enTalkImportFileSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.map(String).join("."), message: i.message }));
    return json({ ok: false, error: "invalid_input", messageKo: "가져오기 파일 형식이 맞지 않아요.", issues }, 400);
  }
  try {
    const result = await getStore().importEnTalkContent(parsed.data, new Date().toISOString());
    console.log(`[en-talk/import] 일차 갱신 ${result.added + result.updated}`);
    return json({ ok: true, result });
  } catch (err) {
    console.error("[en-talk/import] 저장 실패", err);
    return json({ ok: false, error: "save_failed", messageKo: "저장하지 못했어요. 잠시 뒤 다시 해 주세요." }, 500);
  }
}
