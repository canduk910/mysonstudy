/**
 * POST /api/review/record — 복습 결과 하나 기록(SPEC §23-3·§23-6). AI 없음(키 검사 없음 — 키가 없어도 복습은 저장된다).
 *
 * 본문 `ReviewRecordRequest` { area, itemKey(`{종류}:{원본 키}`), hintLevel 0~3, judge got|unsure|forgot }.
 * 200 `ReviewRecordResponse` — outcome `applied` | `already_today`(오늘 이미 이 항목을 복습 — 아무것도 바꾸지 않았고 화면은 성공으로 본다)
 * 400 `invalid_input`(+issues — 형식·영역과 항목 키 종류 불일치) · 500 `save_failed`.
 * `?person=`(SPEC §29-8 4): 없으면 영역 주인, 그 사람 일정에 적는다(다른 사람은 사람 접미 문서 id). 모르는 값·열리지 않은 영역은 400.
 * 그 사람에게 열린 출처의 종류가 아닌 항목 키도 400(SPEC §29-9 13 — 엄마·은우의 ja-word·ja-kanji).
 * 판정과 쓰기는 저장소의 원자 단위 안(파일 mutate·Firestore 트랜잭션)에서 순수 함수 decideReview가 한다. 시각은 여기서 한 번만 읽는다.
 */

import { personQueryRaw } from "@/lib/person-scope";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { ReviewErrorResponse, ReviewRecordRequest, ReviewRecordResponse } from "@/lib/review-contract";
import { REVIEW_AREAS, REVIEW_ITEM_KEY_MAX, REVIEW_JUDGES, isReviewItemKeyOfArea, parseReviewItemKey } from "@/lib/review-schedule";
import { parseReviewPerson, recordReview, reviewKindOpenFor } from "@/lib/review-server";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    area: z.enum(REVIEW_AREAS),
    itemKey: z.string().min(3).max(REVIEW_ITEM_KEY_MAX),
    hintLevel: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    judge: z.enum(REVIEW_JUDGES),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!isReviewItemKeyOfArea(v.itemKey, v.area)) ctx.addIssue({ code: "custom", path: ["itemKey"], message: "이 영역의 항목 키가 아니에요" });
  });

type BodyInput = z.infer<typeof bodySchema>;
const requestMatchesSchema: [ReviewRecordRequest, BodyInput] extends [BodyInput, ReviewRecordRequest] ? true : never = true;
void requestMatchesSchema;

function json(body: ReviewRecordResponse | ReviewErrorResponse, status = 200) {
  return NextResponse.json(body, { status });
}

export async function POST(req: Request) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ ok: false, error: "invalid_input", messageKo: "요청 형식이 올바르지 않아요." }, 400);
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      {
        ok: false,
        error: "invalid_input",
        messageKo: "복습 결과 형식이 올바르지 않아요.",
        issues: parsed.error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message })),
      },
      400,
    );
  }
  const { area, itemKey, hintLevel, judge } = parsed.data;
  const who = parseReviewPerson(personQueryRaw(req.url), area);
  if (!who.ok) return json({ ok: false, error: "invalid_input", messageKo: who.messageKo }, 400);
  // 그 사람에게 열린 종류만(Codex 리뷰 common-person_1 3 · SPEC §29-9 13) — 엄마·은우의 ja-word·ja-kanji 같은 큐 밖 종류는 400
  const parsedKey = parseReviewItemKey(itemKey);
  if (!parsedKey || !reviewKindOpenFor(area, who.person, parsedKey.kind)) {
    return json({ ok: false, error: "invalid_input", messageKo: "이 사람의 복습 항목이 아니에요." }, 400);
  }
  try {
    const { decision, intervalDays } = await recordReview(area, itemKey, { hintLevel, judge }, { person: who.person });
    const r = decision.record;
    return json({ ok: true, outcome: decision.kind, judge: r.lastJudge ?? judge, step: r.step, dueOn: r.dueOn, intervalDays });
  } catch (err) {
    console.error("[review] 결과를 저장하지 못했다", err);
    return json({ ok: false, error: "save_failed", messageKo: "복습 결과를 저장하지 못했어요. 다시 눌러 주세요." }, 500);
  }
}
