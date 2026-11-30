/**
 * lib/streak-recent.ts — 최근 7일 · 날짜별 이유 · 어제 한 줄(SPEC §17-12). 순수 — store·AI·window 의존 없음, "오늘"은 인자.
 *
 * **판정은 하나도 새로 하지 않는다.** 켜짐·🧊·🔁·⏳는 사람(PersonV2)이 이미 정한 것을 읽고, 칸은 `weekCells`에 날짜만 바꿔 넣는다.
 * 트랙의 ✓는 스트릭 판정이 쓰는 그 runs 맵이다 — `createRunTally`가 그 맵을 만드는 **바로 그 자리에서** 종류별 개수를 같이 모은다
 * (runs는 종류별 맵의 합이라 어긋날 수 없다). 조립은 lib/streak-server.ts.
 *
 * - 모르는 것을 ✗라고 하지 않는다: 쓰는 컬렉션 읽기·계산이 실패한 트랙(`known: false`)은 `unknown`(단 확인된 한 판이 있으면 done).
 * - **사람 단위 `known`**: 그 사람 판정에 쓰는 읽기·계산이 하나라도 실패했으면(확인된 한 판이 있어 트랙이 done이어도) 어제 한 줄은 없고,
 *   켜진 칸을 뺀 칸의 이유 줄은 "기록을 다 읽지 못했어요" — 실제로는 켜졌거나 만회한 날을 놓쳤다고 단정하지 않는다(QA streak-recent_1).
 * - 아래쪽은 화면 문구(보드 상세·표시줄)의 단일 정의처다. 클라이언트가 값으로 import한다(런타임 import는 순수 모듈뿐).
 */

import { isExamScreen } from "./exam-screen";
import { diffDateStrings, shiftDateString } from "./kst";
import { PERSON_HUB_HREF, personOfPath } from "./person-area";
import { STREAK_V2_FROM, weekCells, type WeekCell } from "./streak-v2";
import type { PersonV2 } from "./streak-v2-assemble";

// ---------------------------------------------------------------------------
// 응답 모양(§17-12 "응답")
// ---------------------------------------------------------------------------

export const RECENT_DAYS = 7;

export type RecentTrackKey = "study" | "lang" | "gym";
export type RecentTrackStatus = "done" | "missed" | "pending" | "unknown";
export interface RecentCount {
  label: string;
  count: number;
}
export interface RecentTrackDay {
  key: RecentTrackKey;
  status: RecentTrackStatus;
  /** 끝낸 한 판 — 종류와 개수(합 = 그날 runs). 운동은 늘 [] */
  done: RecentCount[];
  /** 시작만 한 것(한 판이 아닌 기록) */
  started: RecentCount[];
  /** 운동만 — 지킨 날 이유 라벨(엔진 §17-7). 지키지 않은 날·공부 트랙은 null */
  gymLabel: string | null;
}
export interface RecentDay {
  cell: WeekCell;
  tracks: RecentTrackDay[];
  /** 🔁 만회된 날이면 두 판을 한 날(그 다음 날), 아니면 null */
  repairedOn: string | null;
}
export type RecentNoteKind = "pending" | "repaired" | "freeze" | "broken";
export interface RecentNote {
  kind: RecentNoteKind;
  text: string;
}
export interface RecentPerson {
  /** 이 사람 판정에 쓰는 읽기·계산이 모두 성공했나(트랙 status가 done이어도 false일 수 있다) */
  known: boolean;
  /** 길이 7 — days와 같은 순서 */
  cells: RecentDay[];
  note: RecentNote | null;
}
export interface StreakRecent {
  /** 오늘-6 … 오늘(KST) */
  days: string[];
  rows: { eunwoo: RecentPerson; appa: RecentPerson; mom: RecentPerson | null };
}

/** 최근 7일(오늘이 마지막) */
export function recentDays(today: string): string[] {
  return Array.from({ length: RECENT_DAYS }, (_, i) => shiftDateString(today, i - (RECENT_DAYS - 1)));
}

// ---------------------------------------------------------------------------
// 한 판 모으개 — runs 맵과 종류별 개수를 한 자리에서
// ---------------------------------------------------------------------------

export interface RunTally {
  /** 스트릭 판정이 쓰는 그날의 한 판 수 = 종류별 맵의 합 */
  runs: Map<string, number>;
  /** 종류 → 일자별 한 판 수(넣은 순서) */
  kinds: Map<string, Map<string, number>>;
  /** 종류 → 일자별 "시작만 한 것" 수 */
  started: Map<string, Map<string, number>>;
  /**
   * 한 종류를 넣는다. `fillDone`이 던지면 그대로 던진다(호출측이 예전처럼 감싼다 — 그 종류는 하나도 안 들어간다).
   * `fillStarted`는 설명용이라 던져도 판정에 영향이 없다(그 종류의 "시작만"만 빠진다).
   */
  add(label: string, fillDone: (m: Map<string, number>) => void, fillStarted?: (m: Map<string, number>) => void): void;
}

export function createRunTally(): RunTally {
  const runs = new Map<string, number>();
  const kinds = new Map<string, Map<string, number>>();
  const started = new Map<string, Map<string, number>>();
  const merge = (into: Map<string, number>, from: ReadonlyMap<string, number>) => {
    for (const [d, n] of from) into.set(d, (into.get(d) ?? 0) + n);
  };
  const of = (box: Map<string, Map<string, number>>, label: string) => {
    let m = box.get(label);
    if (!m) box.set(label, (m = new Map()));
    return m;
  };
  return {
    runs,
    kinds,
    started,
    add(label, fillDone, fillStarted) {
      const done = new Map<string, number>();
      fillDone(done);
      merge(runs, done);
      merge(of(kinds, label), done);
      if (!fillStarted) return;
      try {
        const s = new Map<string, number>();
        fillStarted(s);
        merge(of(started, label), s);
      } catch (err) {
        console.error(`[streak] "시작만 한 것" 집계 실패(${label}) — 설명에서만 뺀다`, err);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 사람 한 줄 조립
// ---------------------------------------------------------------------------

export interface RecentTrackInput {
  key: RecentTrackKey;
  /** 판정에 넣은 그 맵 그대로 */
  runs: ReadonlyMap<string, number>;
  legacyDays: ReadonlySet<string>;
  /** 공부 트랙 — 종류별 */
  tally?: Pick<RunTally, "kinds" | "started">;
  /** 운동 트랙 — 지킨 날 → 이유 라벨(lib/workout `workoutKeptDayLabels`) */
  gymLabels?: ReadonlyMap<string, string>;
  /** 이 트랙이 쓰는 컬렉션 읽기·계산이 모두 성공했나 */
  known: boolean;
}

const countsOn = (box: ReadonlyMap<string, ReadonlyMap<string, number>> | undefined, d: string): RecentCount[] =>
  [...(box ?? [])].map(([label, m]) => ({ label, count: m.get(d) ?? 0 })).filter((x) => x.count > 0);

function trackDay(t: RecentTrackInput, d: string, today: string, from: string): RecentTrackDay {
  const hit = (t.runs.get(d) ?? 0) >= 1 || (d < from && t.legacyDays.has(d));
  const status: RecentTrackStatus = hit ? "done" : !t.known ? "unknown" : d === today ? "pending" : "missed";
  return {
    key: t.key,
    status,
    done: countsOn(t.tally?.kinds, d),
    started: countsOn(t.tally?.started, d),
    gymLabel: t.gymLabels?.get(d) ?? null,
  };
}

export interface RecentPersonInput {
  person: PersonV2;
  tracks: readonly RecentTrackInput[];
  /** 트랙 이름(문구용) — 은우 "영어" · 엄마 "생활영어" · 아빠 "어학"·"운동" */
  who: RecentWho;
  /** 만회 안내 문구 — 화면·알림과 같은 공용 함수(repairHintText·appaRepairHintOf)의 값 */
  repairHint: string | null;
  today: string;
  from?: string;
}

export function buildRecentPerson(input: RecentPersonInput): RecentPerson {
  const { person, tracks, today } = input;
  const from = input.from ?? STREAK_V2_FROM;
  const days = recentDays(today);
  const known = tracks.every((t) => t.known);
  // 기록이 하나도 없으면(startDay null) 지난 날은 ✗가 아니라 "기록 전"이다
  const kinds = weekCells({ info: person.info, litDays: person.litDays, weekDays: days, today, startDay: person.startDay ?? today });
  const cells = days.map((d, i): RecentDay => ({
    cell: kinds[i],
    tracks: tracks.map((t) => trackDay(t, d, today, from)),
    repairedOn: kinds[i] === "repaired" ? shiftDateString(d, 1) : null,
  }));
  return { known, cells, note: recentNote({ person, known, cells, who: input.who, repairHint: input.repairHint, today, from }) };
}

// ---------------------------------------------------------------------------
// 어제 한 줄(§17-12 3)
// ---------------------------------------------------------------------------

export type RecentWho = "eunwoo" | "appa" | "mom";

export function recentTrackName(who: RecentWho, key: RecentTrackKey): string {
  if (key === "gym") return "운동";
  if (who === "appa") return "어학";
  return who === "mom" ? "생활영어" : "영어";
}

/** 받침 유무 — 한글이 아니면 받침 없음으로 본다 */
function hasBatchim(word: string): boolean {
  const c = word.charCodeAt(word.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
}
export const withEulReul = (word: string): string => `${word}${hasBatchim(word) ? "을" : "를"}`;
const withGwaWa = (word: string): string => `${word}${hasBatchim(word) ? "과" : "와"}`;

/** 놓친 트랙들 → "어학"·"운동"·"어학과 운동"(놓친 트랙이 없으면 "하루" — 정상 응답에는 없다) */
export function missedWord(day: Pick<RecentDay, "tracks">, who: RecentWho): string {
  const names = day.tracks.filter((t) => t.status === "missed").map((t) => recentTrackName(who, t.key));
  if (names.length === 0) return "하루";
  return names.reduce((a, b) => `${withGwaWa(a)} ${b}`);
}

/** 어제 한 줄 — 없으면 null. 다 읽지 못했으면(`known` false) 놓쳤는지 자체를 모르므로 아무 말도 하지 않는다 */
export function recentNote(input: { person: PersonV2; known: boolean; cells: readonly RecentDay[]; who: RecentWho; repairHint: string | null; today: string; from?: string }): RecentNote | null {
  const { person, cells, who, today } = input;
  if (!input.known) return null;
  const from = input.from ?? STREAK_V2_FROM;
  const { bridges, litDays } = person;
  const y = shiftDateString(today, -1);
  const yCell = cells[cells.length - 2];
  const missed = withEulReul(missedWord(yCell, who)); // "어학을"·"하루를"
  if (bridges.pendingRepairDay === y) {
    // 만회 대기는 오늘 판이 모자랄 때만 서지만(decideBridges), 문구가 없으면 말하지 않는다
    return input.repairHint === null ? null : { kind: "pending", text: `어제 ${missed} 놓쳤어요. ${input.repairHint}` };
  }
  if (bridges.repairedDays.has(y)) return { kind: "repaired", text: `어제 놓친 ${missed} 오늘 만회했어요 🔁` };
  if (bridges.freezeDays.has(y)) {
    const left = `이번 달 남은 카드 ${bridges.freezeLeftThisMonth}장`;
    const card = y.slice(0, 7) === today.slice(0, 7) ? "쉬는 날 카드 🧊를 썼어요" : "🧊 지난달 카드를 썼어요";
    return { kind: "freeze", text: `어제 ${missed} 놓쳐 ${card}. ${left}` };
  }
  // 끊김 — 그저께 D를 놓쳤고(메우지 못함) 그 전날까지 이어졌다. 카드·만회는 적용일부터라 그 전 날짜는 말하지 않는다
  const d2 = shiftDateString(today, -2);
  const alive = (d: string) => litDays.has(d) || bridges.freezeDays.has(d) || bridges.repairedDays.has(d);
  if (d2 >= from && !alive(d2) && alive(shiftDateString(d2, -1))) {
    const head = `${monthDayKo(d2)}을 만회하지 못해 연속이 끊겼어요`;
    // 어제 한 판을 했으면(두 판은 아니어서 못 살렸다) 이미 다시 쌓는 중이다 — "오늘부터"라고 하지 않는다
    return { kind: "broken", text: litDays.has(y) ? head : `${head}. 오늘부터 다시 쌓아요` };
  }
  return null;
}

// ---------------------------------------------------------------------------
// 화면 문구 — 가족 보드
// ---------------------------------------------------------------------------

const DOW_KO = ["월", "화", "수", "목", "금", "토", "일"] as const;
/** 2026-10-12가 월요일(lib/streak-v2 kstWeekDays와 같은 기준점) */
export function dowKo(d: string): string {
  return DOW_KO[((diffDateStrings("2026-10-12", d) % 7) + 7) % 7];
}
export function monthDayKo(d: string): string {
  const [, m, day] = d.split("-").map(Number);
  return `${m}월 ${day}일`;
}
/** "11월 29일(일)" */
export const dayFullKo = (d: string): string => `${monthDayKo(d)}(${dowKo(d)})`;

/** 열 머리 — 오늘 · 어제 · "29 일" */
export function recentDayHead(d: string, today: string): string {
  if (d === today) return "오늘";
  if (d === shiftDateString(today, -1)) return "어제";
  return `${Number(d.slice(8))} ${dowKo(d)}`;
}

const UNREAD_TEXT = "기록을 다 읽지 못했어요";

/** 놓친 칸·기록 전 칸인데 그 사람 기록을 다 읽지 못했다 — 칸·상세가 ✗·"기록 전"이라고 단정하지 않게(`?`) */
export function recentUncertain(day: RecentDay, known: boolean): boolean {
  return !known && (day.cell === "missed" || day.cell === "none");
}

/** 상세 트랙 줄 — "📚 어학 ✗ — 끝낸 기록이 없어요" */
export function recentTrackLines(who: RecentWho, t: RecentTrackDay): string[] {
  const emoji = t.key === "gym" ? "💪 " : t.key === "lang" ? "📚 " : "";
  const name = `${emoji}${recentTrackName(who, t.key)}`;
  const counts = (xs: readonly RecentCount[]) => xs.map((x) => `${x.label} ${x.count}`).join(" · ");
  const lines: string[] = [];
  if (t.status === "done") {
    const what = t.key === "gym" ? t.gymLabel : counts(t.done);
    lines.push(what ? `${name} ✓ — ${what}` : `${name} ✓`);
  } else if (t.status === "unknown") {
    lines.push(`${name} — ${UNREAD_TEXT}`);
  } else {
    const why = t.key === "gym" ? "운동 기록이 없어요" : "끝낸 기록이 없어요";
    lines.push(`${name} ${t.status === "pending" ? "아직" : "✗"} — ${why}`);
  }
  if (t.started.length > 0) lines.push(`시작만 한 것: ${counts(t.started)} — 끝까지 해야 세요`);
  return lines;
}

/** 메운 이유 한 줄 — 켜진 날·오늘 아직이면 null. 다 읽지 못한 사람(`known` false)이면 켜진 날을 빼고 "기록을 다 읽지 못했어요" */
export function recentReasonText(day: RecentDay, repairHint: string | null, known: boolean): string | null {
  if (!known && day.cell !== "lit") return UNREAD_TEXT;
  switch (day.cell) {
    case "freeze":
      return "쉬는 날 카드로 이어졌어요(연속 숫자는 안 늘어요)";
    case "repaired":
      return day.repairedOn ? `${monthDayKo(day.repairedOn)}에 두 판을 해서 살아났어요` : null;
    case "pending":
      return repairHint;
    case "missed":
      return "이날은 연속이 이어지지 않았어요";
    case "none":
      return "아직 시작 전이에요";
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// 어제 한 줄을 어디에 보이나 — "누구 습관" 표시줄(§25-2) 아래
// ---------------------------------------------------------------------------

/** pending은 그 사람의 모든 화면, 나머지는 사람 허브만. 시험 화면·사람 영역 밖이면 null */
export function visibleRecentNote(input: { pathname: string | null | undefined; blockCount: number; recent: StreakRecent | null | undefined }): RecentNote | null {
  const who = personOfPath(input.pathname);
  if (who === null || isExamScreen(input)) return null;
  const note = input.recent?.rows[who === "mama" ? "mom" : who]?.note ?? null;
  if (note === null || note.kind === "pending") return note;
  const path = (input.pathname ?? "").split(/[?#]/)[0].replace(/\/+$/, "");
  return path === PERSON_HUB_HREF[who] ? note : null;
}
