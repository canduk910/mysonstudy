/**
 * lib/person-server.ts — 영역 API의 `?person=` 판정(SPEC §29-8 3). 라우트 전용.
 * 없으면 영역 주인(옛 PWA는 주인 화면밖에 없다), 잘못된 값·열리지 않은 영역의 다른 사람은 400 `{ ok:false, error:"invalid_input", messageKo, issues:[{ path:"person", message }] }`.
 */

import { NextResponse } from "next/server";
import { parsePersonParam, personQueryRaw, type Person, type PersonArea } from "./person-scope";

export type RequestPersonResult = { ok: true; person: Person } | { ok: false; response: NextResponse };

export function resolveRequestPerson(req: Request, area: PersonArea): RequestPersonResult {
  // 여러 개(`?person=appa&person=mama`)는 "" → 400(personQueryRaw)
  const r = parsePersonParam(personQueryRaw(req.url), area);
  if (r.ok) return r;
  // `issues`를 함께 싣는다 — 계약마다 invalid_input의 issues가 필수(vocab-quiz-contract)·선택(talk·reorder)이라 둘 다에 맞는 모양(Codex 리뷰 p2_1 7)
  return {
    ok: false,
    response: NextResponse.json(
      { ok: false, error: "invalid_input", messageKo: r.messageKo, issues: [{ path: "person", message: r.messageKo }] },
      { status: 400, headers: { "cache-control": "no-store" } },
    ),
  };
}
