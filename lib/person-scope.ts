/**
 * lib/person-scope.ts — 사람별 기록(SPEC §29 · §29-8)의 **단일 정의처**. 영역 주인·기록의 사람·사람 경로 링크·API `person` 파라미터 판정.
 *
 * - 기록 컬렉션(`jaDailySessions`·`momLessons`·`momTests`·운동 사이클·`reviewSchedules`)에 `person?: Person`이 붙는다.
 *   **필드가 없으면 영역 주인**(`AREA_OWNER`) — 지금까지의 기록은 그대로 주인 것이고 이관(쓰기)이 없다(§29-1).
 *   필드는 있는데 모르는 값(null·오타)은 주인으로 접지 않는다 — 누구 것도 아니다(`personOfRecord` → null, Codex 설계 1).
 * - 사람 경로(§29-8 5): `app/{eunwoo|mama|appa}/{영역}/…/page.tsx`가 영역 화면에 `person`을 **서버에서 prop으로** 넘긴다.
 *   주인 옛 경로(`/japanese/daily`·`/mom`·`/workout`)는 주인 prop + 접두 없음. 화면 안 링크는 `areaHref(view, path)` 하나로 만든다.
 * - API(§29-8 3): 사람 경로 화면의 영역 API 호출은 전부 `lib/person-fetch`의 helper가 `?person=`를 붙인다. 서버는 없으면 주인,
 *   잘못된 값은 400(`parsePersonParam`).
 *
 * ⚠️ 런타임 import 0 — 화면·저장소·엔진(lib/workout)·eval이 값으로 import한다.
 */

import type { Person } from "./person-area";

export type { Person };

/** 사람 목록(표·검증 순서 — 아빠·엄마·은우) */
export const PERSONS: readonly Person[] = ["appa", "mama", "eunwoo"];

/** 사람별 기록을 가르는 영역 — 오늘의 일본어 · 엄마의 생활영어 · 운동 · 은우 영어(P2) */
export type PersonArea = "ja-daily" | "mom" | "workout" | "eunwoo-english";

/** 영역 주인 — 기록에 person이 없으면 이 사람 것(§29-1) */
export const AREA_OWNER: Readonly<Record<PersonArea, Person>> = {
  "ja-daily": "appa",
  mom: "mama",
  workout: "appa",
  "eunwoo-english": "eunwoo",
};

/** 사람 경로가 열린 영역(P1 셋 + P2 은우 영어 — SPEC §29-9) — 이 밖의 영역에 주인 아닌 사람이 오면 400 */
export const PERSON_AREAS_OPEN: readonly PersonArea[] = ["ja-daily", "mom", "workout", "eunwoo-english"];

export function isPerson(v: unknown): v is Person {
  return v === "appa" || v === "mama" || v === "eunwoo";
}

/**
 * 기록의 사람 — 필드가 **없으면** 주인, 올바른 값이면 그 값, 그 밖(null·모르는 문자열)은 null(누구 기록도 아니다).
 * 저장소·스트릭·진도가 모두 이 함수 하나로 가른다.
 */
export function personOfRecord(rec: unknown, area: PersonArea): Person | null {
  if (rec === null || typeof rec !== "object") return null;
  if (!Object.prototype.hasOwnProperty.call(rec, "person")) return AREA_OWNER[area];
  const p = (rec as { person?: unknown }).person;
  if (p === undefined) return AREA_OWNER[area];
  return isPerson(p) ? p : null;
}

/** 그 사람의 기록만(순서 유지) */
export function recordsOfPerson<T>(records: readonly T[], area: PersonArea, person: Person): T[] {
  return records.filter((r) => personOfRecord(r, area) === person);
}

/** 정규화 helper — 원본에 올바른 person이 있으면 `{ person }`, 없거나 모르는 값이면 `{}`(필드를 만들지 않는다 — Firestore undefined 거부) */
export function personFieldOf(raw: unknown): { person?: Person } {
  if (raw === null || typeof raw !== "object") return {};
  const p = (raw as { person?: unknown }).person;
  return isPerson(p) ? { person: p } : {};
}

/**
 * 정규화 helper(누구 것도 아닌 값 보존) — 원본에 `person` 키가 있으면 **값을 그대로**(올바른 값이든 모르는 문자열·null이든),
 * 없으면 `{}`. 모르는 값을 지우면 그 기록이 조용히 주인 것이 되므로(필드 없음 = 주인) 그대로 남겨 `personOfRecord`가 null로 읽게 한다
 * (복습 정규화가 그런 기록을 버리는 것과 같은 결론 — QA common_person_1 P3). undefined는 만들지 않는다(Firestore 거부).
 */
export function personFieldKeep(raw: unknown): { person?: Person } {
  if (raw === null || typeof raw !== "object" || !Object.prototype.hasOwnProperty.call(raw, "person")) return {};
  const p = (raw as { person?: unknown }).person;
  if (p === undefined) return {};
  // 모르는 값은 타입상 Person이 아니지만 저장·판정에서 "누구 것도 아님"으로 읽힌다(personOfRecord → null)
  return { person: p as Person };
}

// ---------------------------------------------------------------------------
// API 파라미터 — `?person=` (없으면 주인, 잘못된 값 400)
// ---------------------------------------------------------------------------

/**
 * 요청 URL의 `person` 쿼리 원문 — 없으면 null, 하나면 그 값, **여러 개면 ""**(어느 쪽인지 고르지 않는다 → parsePersonParam이 400 —
 * QA common_person_1 P3). URL을 못 읽으면 null(주인 — 라우트가 받은 URL은 늘 절대 주소다).
 */
export function personQueryRaw(url: string): string | null {
  let all: string[];
  try {
    all = new URL(url).searchParams.getAll("person");
  } catch {
    return null;
  }
  if (all.length === 0) return null;
  return all.length === 1 ? all[0] : "";
}

export type PersonParamResult = { ok: true; person: Person } | { ok: false; messageKo: string };

/**
 * `?person=` 값 판정. null(파라미터 없음) → 주인(옛 PWA는 주인 화면밖에 없다 — §29-8 3).
 * 빈 문자열·모르는 값 → 거부. 열리지 않은 영역에 주인이 아닌 사람 → 거부.
 */
export function parsePersonParam(raw: string | null | undefined, area: PersonArea): PersonParamResult {
  if (raw === null || raw === undefined) return { ok: true, person: AREA_OWNER[area] };
  if (!isPerson(raw)) return { ok: false, messageKo: "사람이 올바르지 않아요." };
  if (raw !== AREA_OWNER[area] && !PERSON_AREAS_OPEN.includes(area)) return { ok: false, messageKo: "이 영역은 아직 그 사람이 쓸 수 없어요." };
  return { ok: true, person: raw };
}

// ---------------------------------------------------------------------------
// 화면 — 사람 경로 링크
// ---------------------------------------------------------------------------

/**
 * 영역 화면이 받는 사람 정보. `prefixed` = 사람 경로(`/{person}/…`) 안인가 — 주인 옛 경로면 false(링크에 접두를 붙이지 않는다).
 * 서버 컴포넌트가 만들어 prop으로 넘긴다(직렬화 가능한 순수 객체).
 */
export interface PersonView {
  person: Person;
  prefixed: boolean;
}

/** 주인 옛 경로의 view */
export function ownerView(area: PersonArea): PersonView {
  return { person: AREA_OWNER[area], prefixed: false };
}

/** 사람 경로의 view */
export function personPathView(person: Person): PersonView {
  return { person, prefixed: true };
}

/** 영역 경로(`/japanese/daily/3`) → 지금 화면의 경로(사람 경로 안이면 `/mama/japanese/daily/3`, 옛 경로면 그대로) */
export function areaHref(view: PersonView | null | undefined, path: string): string {
  if (!view || !view.prefixed) return path;
  return `/${view.person}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * 가족 공용 내용(은우 단어장 — 이름·단어·연결·순서·삭제)을 이 화면에서 고칠 수 있는가(SPEC §29-9 3·10). 주인 옛 경로에서만 —
 * 사람 경로(`/{사람}/english/…`)는 공부만 한다(공용 내용을 한 사람이 바꾸면 가족 전체의 시험 기록이 흔들린다). 없으면 옛 화면 = 주인.
 */
export function canEditSharedContent(view: PersonView | null | undefined): boolean {
  return !view || !view.prefixed;
}

/** 사람 경로(접두 항상) — 허브·마켓이 쓴다 */
export function personAreaHref(person: Person, path: string): string {
  return areaHref(personPathView(person), path);
}

/** 기기 저장 키에 사람을 붙인다 — 주인은 옛 키 그대로(기존 기기 자료 유지), 다른 사람만 접미 */
export function personStorageKey(base: string, area: PersonArea, person: Person): string {
  return person === AREA_OWNER[area] ? base : `${base}:${person}`;
}
