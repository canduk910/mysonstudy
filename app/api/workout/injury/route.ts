/**
 * POST /api/workout/injury — 부상 휴식 시작·복귀(이어서 하기)·범위 바꾸기 (SPEC §19-10·§19-11) — AI 없음(OPENAI_API_KEY 무관).
 *
 * 부상 휴식은 사건이 아니다 — 사다리(재생·진행률·볼륨)는 멈춘 자리에서 기다리고, 그동안 💪 지킨 날은 계획된 휴식처럼 이어진다.
 * 판정은 순수 함수 `decideInjury`(lib/workout.ts)가, 판정·쓰기의 원자 단위는 스토어(`setWorkoutInjury` — 파일 mutate /
 * Firestore runTransaction)가 한다. 날짜는 서버가 한 번 계산한 KST 오늘이다(트랜잭션 재시도에도 같은 답).
 * prod-guard 대상이 아니다 — 시작은 append, 같은 날 시작-끝(항목 제거)은 같은 날 자기 입력을 되돌리는 것이다.
 * "RM 다시 재기"로 복귀하는 길은 `/api/workout/cycle`(새 사이클 시작이 열린 부상 휴식을 닫는다)이다.
 *
 * - 200 { ok:true, cycleId, rev, injuryRests }
 * - 400 invalid_input / 404 not_found / 409 conflict·stale_state·not_active / 500 save_failed
 */

import { NextResponse } from "next/server";
import { z } from "zod";
import { kstTodayString } from "@/lib/kst";
import { resolveRequestPerson } from "@/lib/person-server";
import { getStore } from "@/lib/store";
import { INJURY_NOTE_MAX } from "@/lib/workout";
import type { WorkoutInjuryRequest, WorkoutInjuryResponse } from "@/lib/workout-contract";

export const runtime = "nodejs";

const bodySchema = z.object({
  // 문서 id로 그대로 쓰인다(Firestore doc 경로) — "/"가 섞이면 다른 경로를 가리키므로 입력에서 막는다.
  cycleId: z
    .string()
    .min(1)
    .max(128)
    .refine((s) => !s.includes("/"), "사이클 id 형식이 아니에요"),
  expectedRev: z.number().int().min(0).max(1_000_000),
  action: z.enum(["start", "end", "scope"]),
  // 쉬는 운동(§19-11) — start·scope에서 쓰고 end는 무시. 필드가 빠진 요청(배포 전 번들을 든 채 열린 폰 화면)은 "all"(§19-10 그대로)로
  // 채운다 — `.default`라 결과 타입은 여전히 필수 enum이고 아래 양방향 검사가 계약과 묶는다. `.nullish()` 금지.
  scope: z.enum(["all", "pullup", "pushup"]).default("all"),
  // 선택 메모 — trim 후 40자까지, 빈 문자열은 null(§19-10). `.nullish()` 금지 — undefined가 Firestore로 샌다(§19-5).
  note: z
    .string()
    .trim()
    .max(INJURY_NOTE_MAX, `메모는 ${INJURY_NOTE_MAX}자까지예요`)
    .transform((v) => (v.length > 0 ? v : null))
    .nullable(),
});

// 요청 계약(WorkoutInjuryRequest, lib/workout-contract.ts)과 이 zod 스키마가 갈리면 tsc가 잡는다 — 양방향 대입 검사.
type BodyInput = z.infer<typeof bodySchema>;
const requestMatchesSchema: [WorkoutInjuryRequest, BodyInput] extends [BodyInput, WorkoutInjuryRequest] ? true : never = true;
void requestMatchesSchema;

function json(body: WorkoutInjuryResponse, status = 200) {
  return NextResponse.json(body, { status });
}

export async function POST(req: Request) {
  // 누구의 운동인가(SPEC §29-8 1·3) — 없으면 주인(아빠), 틀리면 400. 판정은 그 사람 사이클만(스토어 원자 단위 안)
  const who = resolveRequestPerson(req, "workout");
  if (!who.ok) return who.response;
  const store = getStore();

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ ok: false, error: "invalid_input", messageKo: "요청 본문이 올바른 JSON이 아니에요." }, 400);
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      {
        ok: false,
        error: "invalid_input",
        messageKo: "부상 휴식을 저장할 수 없어요.",
        issues: parsed.error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message })),
      },
      400,
    );
  }
  const { cycleId, expectedRev, action, note, scope } = parsed.data;

  // "오늘"은 서버에서 한 번만 계산해 스토어에 넘긴다(§19-4 — 트랜잭션이 재시도돼도 같은 날짜·시각으로 판정).
  const now = new Date();
  const nowIso = now.toISOString();
  const todayKst = kstTodayString(now);

  try {
    const result = await store.setWorkoutInjury(cycleId, {
      action,
      expectedRev,
      note: action === "start" ? note : null,
      scope,
      todayKst,
      nowIso,
    }, who.person);
    switch (result.status) {
      case "ok":
        return json({ ok: true, cycleId: result.record.id, rev: result.record.rev, injuryRests: result.record.injuryRests });
      case "not_found":
        return json({ ok: false, error: "not_found", messageKo: "운동 사이클을 찾을 수 없어요. 최신 상태로 새로 고칠게요." }, 404);
      case "conflict":
        return json(
          { ok: false, error: "conflict", messageKo: "다른 화면에서 이미 기록이 바뀌었어요. 최신 상태로 새로 고칠게요." },
          409,
        );
      case "not_active":
        return json({ ok: false, error: "not_active", messageKo: "이미 끝난 사이클이에요. 최신 상태로 새로 고칠게요." }, 409);
      case "stale_state":
      // "empty"는 취소 전용 상태라 여기선 나오지 않는다 — 오면 화면이 낡은 것으로 보고 같은 409로 새로 고치게 한다.
      case "empty":
        return json(
          {
            ok: false,
            error: "stale_state",
            messageKo:
              action === "start"
                ? "이미 부상 휴식 중이거나 오늘은 다시 시작할 수 없어요. 최신 상태로 새로 고칠게요."
                : action === "scope"
                  ? "진행 중인 부상 휴식이 없어요. 최신 상태로 새로 고칠게요."
                  : "진행 중인 부상 휴식이 없거나, 쉬는 동안 기록이 있어 RM 다시 재기로만 복귀할 수 있어요. 최신 상태로 새로 고칠게요.",
          },
          409,
        );
    }
  } catch (err) {
    console.error("[/api/workout/injury] 저장 실패:", err);
    return json({ ok: false, error: "save_failed", messageKo: "부상 휴식을 저장하지 못했어요. 잠시 후 다시 시도해 주세요." }, 500);
  }
}
