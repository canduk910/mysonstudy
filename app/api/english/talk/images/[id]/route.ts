/**
 * GET /api/english/talk/images/[id] — 자유대화 주제 일러스트 한 장 (docs/harness/english.md §12-6)
 *
 * `talkImages` 문서의 data URL을 **이미지 바이트**로 풀어 내려준다(`<img src>`가 곧바로 쓴다). PIN 게이트(proxy.ts) 안이다 —
 * 경로에 확장자를 붙이지 않는다(정적 파일 확장자 예외에 걸리면 잠금을 우회한다). id가 문서 id 형식이 아니면(예: `x.png`)
 * 스토어를 읽지 않고 404 — 확장자 예외로 게이트를 지난 요청도 아무것도 얻지 못한다.
 *
 * 캐시: `private`(공유 캐시 저장 금지 — 가족 전용) + 긴 max-age·immutable(그림 id 하나의 내용은 바뀌지 않는다). 대화를 지우면
 * 문서도 지워진다(연쇄). 토익 `/api/toeic/images/[id]`와 같은 모양.
 *
 * 응답:
 * - 200 image/jpeg 바이트(cache-control: private, max-age=31536000, immutable)
 * - 404 { ok:false, error:"image_not_found", messageKo }
 * - 500 { ok:false, error:"image_unreadable", messageKo }   ← 저장된 값이 data URL 모양이 아님
 * - 500 { ok:false, error:"image_lookup_failed", messageKo } ← 그림 주인(대화) 조회 실패(no-store — 열린 채 통과하지 않는다)
 * - 400 { ok:false, error:"invalid_input", messageKo, issues } ← 잘못된 `?person=`(lib/person-server)
 */

import { NextResponse } from "next/server";
import { personOfRecord } from "@/lib/person-scope";
import { resolveRequestPerson } from "@/lib/person-server";
import { isFirestoreDocId } from "@/lib/reorder-contract";
import { getStore } from "@/lib/store";
import type { TalkImageGetErrorResponse } from "@/lib/talk-contract";

export const runtime = "nodejs";

const DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;
/** 저장소 id 모양(파일 randomUUID·Firestore 자동 id) — 확장자·경로 글자가 섞인 id는 문서가 될 수 없다 */
const IMAGE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function error(body: TalkImageGetErrorResponse, status: number) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // 사람(SPEC §29-9 9) — 그림 id = 대화 id(저장소가 같은 id로 함께 만든다). 그 대화가 있고 사람이 다르면 404(남의 그림을 보이지 않는다).
  // 대화가 없는 그림(옛 고아)은 지금처럼 보인다. 잘못된 `?person=`은 400
  const who = resolveRequestPerson(req, "eunwoo-english");
  if (!who.ok) return who.response;
  if (!IMAGE_ID_RE.test(id) || !isFirestoreDocId(id)) {
    return error({ ok: false, error: "image_not_found", messageKo: "없거나 지워진 그림이에요." }, 404);
  }
  const store = getStore();
  // 주인 조회 실패를 삼키지 않는다 — null로 접으면 "대화 없음(옛 고아 그림)"으로 읽혀 남의 그림이 1년 캐시로 열린 채 나간다(Codex 리뷰 p2_1 1)
  let owner;
  try {
    owner = await store.getTalkSession(id);
  } catch (err) {
    console.error(`[/api/english/talk/images/${id}] 그림 주인(대화) 조회 실패`, err);
    return error({ ok: false, error: "image_lookup_failed", messageKo: "그림을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요." }, 500);
  }
  if (owner && personOfRecord(owner, "eunwoo-english") !== who.person) {
    return error({ ok: false, error: "image_not_found", messageKo: "없거나 지워진 그림이에요." }, 404);
  }
  const record = await store.getTalkImage(id);
  if (!record) return error({ ok: false, error: "image_not_found", messageKo: "없거나 지워진 그림이에요." }, 404);

  const m = DATA_URL_RE.exec(record.dataUrl);
  if (!m) {
    console.error(`[/api/english/talk/images/${id}] 저장된 그림이 data URL 모양이 아님(길이 ${record.dataUrl.length})`);
    return error({ ok: false, error: "image_unreadable", messageKo: "그림을 읽지 못했어요." }, 500);
  }
  const bytes = Buffer.from(m[2], "base64");
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "content-type": m[1],
      "content-length": String(bytes.length),
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
