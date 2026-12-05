/**
 * components/workout-shared.tsx — 아빠의 운동 화면(`workout-view`)·세션(`workout-session`)·RM 폼이 함께 쓰는 표시 보조 (SPEC §19-6).
 *
 * ⚠️ 여기서 **규칙을 다시 구현하지 않는다**(§19-2 "화면은 규칙을 다시 구현하지 않는다"). 하는 일은 엔진이 준 값
 * (`TodayStatus`·`Upcoming`·`SetPair`·`WorkoutEvent`)을 한국어 글자로 옮기는 것뿐이다. Day 계산·목표·스텝 순서는 전부
 * 순수 엔진 lib/workout.ts가 한다(클라이언트 번들 안전 — 런타임 의존성은 ./kst뿐).
 * 날짜는 KST 문자열(`YYYY-MM-DD`)만 받는다 — 표시용 요일도 그 문자열에서 결정적으로 뽑는다(렌더 중 "지금"을 읽지 않는다).
 */

import { formatKst, isZonedIsoTimestamp } from "@/lib/kst";
import type {
  DurationTotal,
  EventDuration,
  InjuryScope,
  SetPair,
  Upcoming,
  WorkoutEvent,
  WorkoutExercise,
  WorkoutInjuryLogRow,
  WorkoutStep,
} from "@/lib/workout";
import { otherExercise, RETEST_DAY, setTotals, SETS_PER_EXERCISE } from "@/lib/workout";
import { exerciseKo, stepName } from "@/lib/workout-voice";
import { personFetch } from "@/lib/person-fetch";
import type { Person } from "@/lib/person-scope";

/**
 * 운동·세트 이름(`풀업`·`풀업 1세트`)의 정의처는 lib/workout-voice.ts다 — 세션 음성 안내(§19-6)가 화면 글자와 같은 이름을 읽게
 * 한 곳에 두고, 화면 쪽 기존 import가 그대로 돌게 여기서 재수출한다.
 */
export { exerciseKo, stepName };

/** 세션 상단·브리핑에 늘 보이는 주의사항(원안 3항, §19-6) */
export const WORKOUT_CAUTIONS = [
  "실패 지점까지 가지 마세요 — 한두 개 남기고 멈추기",
  "반동 없는 엄격한 정자세",
  "세트 사이 최소 2분 휴식",
] as const;

/** 부상 휴식 시작 확인 패널의 설명(§19-10) */
export const INJURY_START_TEXT = "다친 곳이 나을 때까지 운동을 멈춰요. 쉬는 동안 💪는 쉬는 날로 이어져요. 사다리는 멈춘 자리에서 기다려요.";

/** 부상 휴식 오늘 카드의 안전 안내(§19-10 — 항상 보임, 짧게) */
export const INJURY_SAFETY_LINES = [
  "아픈 동작은 하지 마세요 — 풀업·매달리기·푸시업 모두",
  "팔을 들기 어렵거나 힘이 빠지거나, 밤에 아파 깨거나, 1~2주 지나도 그대로면 정형외과 진료를 받으세요",
  "통증 없이 일상 동작이 되면 복귀하세요",
] as const;

/** 부상 휴식에서 RM을 다시 잴 때 측정 안내에 더하는 한 줄(§19-10) */
export const INJURY_RETEST_NOTE = "아프지 않은 범위에서만 — 통증이 있으면 멈추고 그 전 횟수를 RM으로";

/** 한 운동만 쉬다 RM을 다시 잴 때 성한 운동 칸의 안내(§19-11 4) */
export const INJURY_HEALTHY_RM_NOTE = "지금 RM 그대로 둬도 돼요 — 원하면 다시 재세요";

/** 부상 휴식 범위 선택지(§19-11 1) — 시작 패널·범위 바꾸기 패널 공용. 기본은 첫 칸(전부 쉬기) */
export const INJURY_SCOPE_OPTIONS: readonly { scope: InjuryScope; label: string }[] = [
  { scope: "all", label: "전부 쉬기" },
  { scope: "pullup", label: "풀업만 쉬기 — 푸시업은 계속" },
  { scope: "pushup", label: "푸시업만 쉬기 — 풀업은 계속" },
];

/** 한 운동만 쉬는 날의 오늘 카드 배너(§19-11 2) — `🩹 풀업은 쉬는 중 — 오늘은 푸시업만` */
export function partialRestBanner(skip: WorkoutExercise): string {
  return `🩹 ${exerciseKo(skip)}은 쉬는 중 — 오늘은 ${exerciseKo(otherExercise(skip))}만`;
}

/** 복귀 패널에서 "이어서 하기"가 없는 이유(§19-11 4) — `쉬는 동안 Day 9까지 올라왔어요 — 풀업은 새로 재서 낮게 시작해요` */
export function noResumeReason(day: number, skipped: WorkoutExercise | null): string {
  return `쉬는 동안 Day ${day}까지 올라왔어요 — ${skipped ? exerciseKo(skipped) : "쉰 운동"}은 새로 재서 낮게 시작해요`;
}

/** RM 폼의 계속 쉬기 체크(§19-11 5) — `🩹 풀업은 계속 쉬기` */
export function carryInjuryLabel(skip: WorkoutExercise): string {
  return `🩹 ${exerciseKo(skip)}은 계속 쉬기`;
}

const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];

/** `YYYY-MM-DD` → 요일 한 글자. 문자열에서 UTC 자정으로 계산(결정적 — 서버·클라이언트 같은 값) */
function weekdayKo(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return "";
  return WEEKDAY_KO[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? "";
}

/** `2026-09-25` → `9/25(금)` */
export function formatShortDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  if (!m || !d) return date;
  const w = weekdayKo(date);
  return w ? `${m}/${d}(${w})` : `${m}/${d}`;
}

/** `2026-09-25` → `2026.09.25` (지난 사이클 시작일 — 연도까지) */
export function formatDotDate(date: string): string {
  return date.replace(/-/g, ".");
}

/** 사다리 한 줄 — `6·5·4·3·2` */
export function ladderText(arr: readonly number[]): string {
  return arr.join("·");
}

/** 앞으로의 하루(엔진 `Upcoming`)를 한 줄로 — 일정 목록·미리보기 공용 */
export function upcomingText(u: Upcoming): string {
  switch (u.kind) {
    case "workout":
      // 재부여(실패 후 복귀) — 슬롯 Day와 목표 Day가 다르다. 엔진이 준 두 값을 그대로 옮긴다.
      return u.targetDay !== u.day ? `Day ${u.day} 자리 — Day ${u.targetDay} 목표로 한 번` : `Day ${u.day} 운동`;
    case "rest":
      return u.cycleEnd ? `사이클 마무리 휴식 ${u.index}/${u.of} (Day ${u.day})` : `Day ${u.day} 휴식`;
    case "recovery":
      return `회복 휴식 (Day ${u.pendingDay} 재도전 전)`;
    case "retest":
      return `RM 재측정 (Day ${RETEST_DAY})`;
  }
}

/** "내일은 …" 문구 — 오늘 카드의 미리보기 */
export function tomorrowText(u: Upcoming): string {
  switch (u.kind) {
    case "workout":
      return u.targetDay !== u.day ? `내일은 Day ${u.targetDay} 목표로 한 번 (Day ${u.day} 재도전 전)` : `내일은 Day ${u.day} 운동`;
    case "rest":
      return u.cycleEnd ? `내일은 사이클 마무리 휴식 ${u.index}/${u.of}` : `내일은 휴식(Day ${u.day})`;
    case "recovery":
      return "내일은 회복 휴식";
    case "retest":
      return "내일은 RM 재측정";
  }
}

/** 📒 운동 기록의 부상 휴식 한 줄(§19-10) — `🩹 부상 휴식 11/20(금) ~ 11/28(토) · 9일 · 왼쪽 어깨` / 진행 중이면 `~ 진행 중` */
export function injuryLogText(r: Pick<WorkoutInjuryLogRow, "startDate" | "endDate" | "days" | "note"> & { scope?: InjuryScope }): string {
  const end = r.endDate === null ? "진행 중" : formatShortDate(r.endDate);
  // 한 운동만 쉬었으면(§19-11) 마지막 범위를 괄호로 — `🩹 부상 휴식(풀업만) …`. 전부 쉬기는 §19-10 문구 그대로
  const scope = r.scope === "pullup" || r.scope === "pushup" ? `(${exerciseKo(r.scope)}만)` : "";
  return `🩹 부상 휴식${scope} ${formatShortDate(r.startDate)} ~ ${end} · ${r.days}일${r.note ? ` · ${r.note}` : ""}`;
}

/** 슈퍼세트 한 스텝 — `풀업 1세트 · 6회` */
export function stepLabel(st: WorkoutStep): string {
  return `${stepName(st)} · ${st.reps}회`;
}

/** 기록 한 건을 한 줄로(취소 확인 패널) — 사건 값만 옮긴다 */
export function eventText(e: WorkoutEvent): string {
  // 한 운동만 쉰 기록(§19-11)이면 결과 줄 끝에 ` · 풀업 쉼`
  const rested = e.skipped === "pullup" || e.skipped === "pushup" ? ` · ${exerciseKo(e.skipped)} 쉼` : "";
  if (e.kind === "fail") {
    const f = e.failed;
    const where = f ? ` — ${exerciseKo(f.exercise)} ${f.setIndex + 1}세트${f.reps !== null ? ` ${f.reps}회에서` : "에서"} 멈춤` : "";
    return `Day ${e.day} 실패${where}${rested}`;
  }
  return (e.targetDay !== e.day ? `Day ${e.targetDay} 목표 완료(Day ${e.day} 재도전 전 복귀)` : `Day ${e.day} 완료`) + rested;
}

// ---------------------------------------------------------------------------
// 총 운동 소요시간(§19-8) — 엔진이 준 초·출처(`EventDuration`·`DurationTotal`)를 글자로 옮기기만 한다.
// 실측은 초까지(`14분 12초`), 근사는 분 단위 반올림에 "약"(`약 13분`), 합계는 근사가 하나라도 섞이면 "약"(`약 1시간 5분`).
// 순수 함수라 eval:workout이 이 파일에서 import해 문자열 규칙을 잠근다.
// ---------------------------------------------------------------------------

/** 초 → `1시간 2분 3초` / `14분 12초` / `45초` / `0초` — 0인 칸은 뺀다(실측 표시) */
export function formatDurationExact(sec: number): string {
  const total = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts = [h > 0 ? `${h}시간` : "", m > 0 ? `${m}분` : "", s > 0 ? `${s}초` : ""].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : "0초";
}

/** 초 → `약 13분` / `약 1시간 5분` / `약 1시간` — 분 단위 반올림, 최소 1분(근사 표시) */
export function formatDurationApprox(sec: number): string {
  const minutes = Math.max(1, Math.round((Number.isFinite(sec) ? Math.max(0, sec) : 0) / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `약 ${m}분`;
  return m === 0 ? `약 ${h}시간` : `약 ${h}시간 ${m}분`;
}

/** 사건 하나 — 실측 `14분 12초` / 근사 `약 13분` */
export function durationText(d: EventDuration): string {
  return d.source === "measured" ? formatDurationExact(d.sec) : formatDurationApprox(d.sec);
}

/** 합계 — 근사가 하나라도 섞이면 `약 1시간 5분`, 전부 실측이면 초까지. 사건이 없으면 null(표시하지 않는다) */
export function durationTotalText(t: DurationTotal): string | null {
  if (t.measuredCount + t.estimatedCount === 0) return null;
  return t.estimatedCount > 0 ? formatDurationApprox(t.totalSec) : formatDurationExact(t.totalSec);
}

/** 합계의 출처 한 줄 — `실측 3회 · 근사 2회`(한쪽이 0이면 그쪽은 뺀다). 사건이 없으면 "" */
export function durationBreakdownText(t: DurationTotal): string {
  return [t.measuredCount > 0 ? `실측 ${t.measuredCount}회` : "", t.estimatedCount > 0 ? `근사 ${t.estimatedCount}회` : ""]
    .filter(Boolean)
    .join(" · ");
}

/** 세션 머리의 경과 시계 — `0:00` / `12:34` / `1:02:03`(ms, 음수는 0) */
export function formatElapsedClock(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** 기록한 시각(ISO) → KST `HH:MM` — 📒 운동 기록의 "끝낸 시각". 시각을 모르면 null(날짜 표시는 사건의 KST date가 한다) */
export function formatKstTime(iso: string): string | null {
  return isZonedIsoTimestamp(iso) && iso.length > 10 ? formatKst(iso).slice(11) : null;
}

/**
 * 세트표 — 1~5세트 × 풀업/푸시업 + 합계. 행 순서가 곧 슈퍼세트 진행 순서(풀업1 → 푸시업1 → 휴식 → 풀업2 …)라
 * 위에서 아래로, 왼쪽에서 오른쪽으로 읽으면 된다. 한 행 = 한 세트(라운드), 휴식은 행 사이에만 있다(§19-1).
 */
export function SetTable({ target, caption, skip = null }: { target: SetPair; caption?: string; skip?: WorkoutExercise | null }) {
  const totals = setTotals(target);
  // 한 운동만 쉬는 날(§19-11)은 성한 운동 칸만 — 쉬는 운동은 보이지 않는다(빠진 몫을 얹지 않는다)
  const cols = (["pullup", "pushup"] as const).filter((ex) => ex !== skip);
  return (
    <table className="u-table">
      {caption && <caption className="t-caption pb-2 text-left">{caption}</caption>}
      <thead>
        <tr>
          <th scope="col">세트</th>
          {cols.map((ex) => (
            <th key={ex} scope="col" className="text-right">
              {exerciseKo(ex)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: SETS_PER_EXERCISE }, (_, i) => (
          <tr key={i}>
            <td className="t-caption align-middle">{i + 1}세트</td>
            {cols.map((ex) => (
              <td key={ex} className="t-section-title text-right tabular-nums">
                {target[ex][i]}
              </td>
            ))}
          </tr>
        ))}
        <tr>
          <td className="t-meta-chip align-middle">합계</td>
          {cols.map((ex) => (
            <td key={ex} className="t-list-title text-right tabular-nums">
              {totals[ex]}회
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}

/** 실패 세트에서 한 횟수 고르기(선택, 0..목표) — 값 null = "모름·안 적음". 세션·오늘 카드 공용 */
export function RepsSelect({
  id,
  max,
  value,
  onChange,
  disabled,
}: {
  id: string;
  max: number;
  value: number | null;
  onChange: (v: number | null) => void;
  disabled?: boolean;
}) {
  return (
    <select
      id={id}
      className="u-input"
      value={value === null ? "" : String(value)}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    >
      <option value="">안 적을래요</option>
      {Array.from({ length: max + 1 }, (_, n) => (
        <option key={n} value={n}>
          {n}회{n === max ? " (횟수는 채웠지만 자세가 무너짐)" : ""}
        </option>
      ))}
    </select>
  );
}

// ---------------------------------------------------------------------------
// 요청 — fetch → 계약 타입. 409·404면 화면은 messageKo를 보이고 router.refresh()한다(§19-5).
// ---------------------------------------------------------------------------

/**
 * `POST /api/workout/*` — 응답 JSON이 깨졌으면 data=null(네트워크 예외는 호출부 catch로).
 * 사람(SPEC §29-8 3): 영역 API 관문(lib/person-fetch)으로 `?person=`를 붙인다 — **필수**(기본값 없음 · Codex 리뷰 common-person_1 —
 * 호출부가 사람을 빠뜨리면 조용히 아빠 기록으로 저장되던 구멍을 타입으로 막는다).
 */
export async function postWorkout<Res>(url: string, body: unknown, person: Person): Promise<{ status: number; data: Res | null }> {
  const res = await personFetch(person, url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as Res | null;
  return { status: res.status, data };
}

/** 화면이 낡았다는 응답인가(다른 탭·기기·연타로 이미 바뀜) — 메시지 + 새로고침 대상 */
export function isStaleStatus(status: number): boolean {
  return status === 409 || status === 404;
}

export const NETWORK_ERROR_KO = "네트워크 문제로 저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요.";
export const SAVE_ERROR_KO = "저장하지 못했어요. 잠시 후 다시 시도해 주세요.";
export const STALE_FALLBACK_KO = "그 사이 기록이 바뀌었어요. 화면을 새로 불러왔어요.";
