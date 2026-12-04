/**
 * lib/person-fetch.ts — 사람 경로 화면의 **영역 API 호출 단일 관문**(SPEC §29-8 3). 클라이언트·서버 어디서나 import 가능(런타임 import 0).
 *
 * 영역 화면(오늘의 일본어·생활영어·운동·그 화면의 복습)은 영역 API를 직접 `fetch`하지 않고 `personFetch(person, url, init)`로 부른다 —
 * URL에 `?person=`를 붙인다(GET·POST 모두 쿼리 — 본문 스키마를 건드리지 않는다). 서버는 `lib/person-server`의
 * `resolveRequestPerson`이 읽는다(없으면 주인 · 잘못된 값 400). eval(정적)이 사람 경로 화면에서 영역 API를 직접 부르는 `fetch`를 잡는다.
 */

import type { Person } from "./person-area";

/** URL에 `person` 쿼리를 붙인다(이미 있으면 바꾼다). 해시는 유지 */
export function withPersonQuery(url: string, person: Person): string {
  const hashAt = url.indexOf("#");
  const base = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const hash = hashAt >= 0 ? url.slice(hashAt) : "";
  const qAt = base.indexOf("?");
  const path = qAt >= 0 ? base.slice(0, qAt) : base;
  const params = new URLSearchParams(qAt >= 0 ? base.slice(qAt + 1) : "");
  params.set("person", person);
  return `${path}?${params.toString()}${hash}`;
}

/** 영역 API 호출 — `fetch(withPersonQuery(url, person), init)` */
export function personFetch(person: Person, url: string, init?: RequestInit): Promise<Response> {
  return fetch(withPersonQuery(url, person), init);
}
