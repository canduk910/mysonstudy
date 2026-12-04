"use client";

/**
 * 아빠의 운동 `/workout` 화면 (SPEC §19-6) — 클라이언트. 데이터는 서버 컴포넌트(app/workout/page.tsx)가 엔진 `snapshot()`으로
 * 계산해 props로 준다(오늘·내일은 KST 문자열 — 렌더 중 new Date()·localStorage 금지).
 *
 * ⚠️ **화면은 규칙을 다시 구현하지 않는다**(§19-2). 오늘 카드의 문구는 전부 `TodayStatus` 변형의 필드에서만 파생하고,
 *   Day·목표·일정·진행률·볼륨은 엔진이 준 값을 그대로 보인다. 미리보기(RM 폼)도 엔진 순수 함수로 계산한다.
 *
 * - 변경 흐름(§19-5): fetch → 계약 타입(lib/workout-contract) → ok면 `router.refresh()`. 409·404면 messageKo를 보이고
 *   `router.refresh()`. 요청 본문엔 동시성 토큰(`expectedRev` / `expectedActiveCycleId`)을 싣는다.
 *   기록·취소·사이클 시작이 ok거나 409(서버 상태가 이미 바뀜)면 STREAK_REFRESH_EVENT도 쏜다 — 상단 스트릭 💪 운동 트랙 즉시 갱신(§17-7, 시험 저장과 같은 관용구).
 * - 단일 비행: 요청 중이거나 새로고침(transition)이 도는 동안 변경 버튼은 전부 disabled — 낡은 rev로 두 번 보내지 않게.
 * - 화면이 다시 보이면(`visibilitychange`) `router.refresh()` — 자정을 넘겨 켜 둔 화면이 어제 상태를 보이지 않게
 *   (version-watch 관용구). **세션 중에는 건너뛴다**(세션이 든 목표·rev가 바뀌면 안 된다).
 * - 총 운동 소요시간(§19-8): 오늘 기록 카드·이번 사이클 누적·지난 사이클·📒 운동 기록에 엔진이 실어 준 값(`EventDuration`·
 *   `DurationTotal`·`WorkoutLogRow`)을 workout-shared의 포맷 함수로 옮기기만 한다(실측 `14분 12초` / 근사 `약 13분` / 섞인 합계 `약 …`).
 *   세션 없이 하는 기록(✓ 전부 해냈어요·✗ 실패 기록)은 잴 수 없어 `durationSec: null`로 보낸다 → 근사치로 보인다.
 * - 부상 휴식(§19-10): 하단 링크 🩹 부상 휴식 시작 → 확인 패널(메모 선택) → `/api/workout/injury` start. `injury` 오늘 카드는 안전 안내와
 *   복귀 패널(두 길 — 📏 RM 다시 재기 = `/api/workout/cycle`(기본·7일 이상이면 "권장") / ▶ 이어서 하기 = `/api/workout/injury` end).
 *   세트표·▶ 운동 시작·계획표 ▶·앞으로 3일·오늘 목표 합계는 엔진이 준 값대로 숨는다(upcoming 빈 배열·plan current 없음).
 * - 한 운동만 쉬기(§19-11): 부상 휴식 범위(전부·풀업만·푸시업만)를 시작 패널에서 고르고, 열린 것은 `범위 바꾸기`(`/api/workout/injury` scope).
 *   범위가 한 운동이면 오늘 상태는 원래 상태 그대로이고 스냅샷 `partialRest`가 붙는다 — 세트표·목표 합계·세션·실패 패널은 성한 운동만
 *   (엔진 sessionSteps·activeTarget), 기록 요청엔 화면이 본 `skip`을 싣는다(서버 대조). 복귀 패널은 skipped 기록이 있으면 RM 다시 재기만
 *   (엔진 canResumeInjury), RM 폼은 칸별 안내와 `🩹 풀업은 계속 쉬기`(carryInjury) 체크를 보인다.
 * - 마지막 기록 취소·RM 다시 재기는 화면 하단에 작게, **화면 안 두 단계 확인 패널**(ja-dialog-library-view 관용구).
 *   `danger`는 이 확인 패널에만 쓴다(DESIGN §2). 완료/실패 표시는 accent·ink-3 명도 차 + 글리프(초록·빨강 금지).
 */

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { prefetchSpeech, speakQueue, unlockSpeechPlayback } from "@/lib/speech";
import { STREAK_REFRESH_EVENT } from "@/lib/streak";
import {
  CYCLE_DAYS,
  DEFAULT_RM,
  INJURY_NOTE_MAX,
  INJURY_RETEST_RECOMMEND_DAYS,
  activeTarget,
  otherExercise,
  RETEST_DAY,
  sessionSteps,
  SETS_PER_EXERCISE,
  setTotals,
  TOTAL_WORKOUT_DAYS,
  type DayKind,
  type InjuryScope,
  type Upcoming,
  type WorkoutExercise,
} from "@/lib/workout";
import {
  sessionOpenEvent,
  WORKOUT_VOICE_LANG,
  workoutVoiceLines,
  workoutVoicePrefetch,
  type WorkoutVoiceContext,
} from "@/lib/workout-voice";
import type {
  CycleSnapshot,
  TodayStatus,
  WorkoutCycleRequest,
  WorkoutCycleResponse,
  WorkoutHistoryRow,
  WorkoutInjuryRequest,
  WorkoutInjuryResponse,
  WorkoutJournalRow,
  WorkoutLogRequest,
  WorkoutLogResponse,
  WorkoutUndoRequest,
  WorkoutUndoResponse,
} from "@/lib/workout-contract";
import WorkoutRmForm, { type WorkoutRmFormValue } from "./workout-rm-form";
import WorkoutSession, {
  clearSavedSession,
  ensureWorkoutAudio,
  readSavedSession,
  readVoicePref,
  type SessionMatch,
  type SessionResult,
} from "./workout-session";
import {
  durationBreakdownText,
  durationText,
  durationTotalText,
  eventText,
  exerciseKo,
  formatDotDate,
  formatKstTime,
  formatShortDate,
  INJURY_SAFETY_LINES,
  INJURY_SCOPE_OPTIONS,
  INJURY_START_TEXT,
  injuryLogText,
  noResumeReason,
  partialRestBanner,
  isStaleStatus,
  ladderText,
  NETWORK_ERROR_KO,
  postWorkout,
  RepsSelect,
  SAVE_ERROR_KO,
  SetTable,
  STALE_FALLBACK_KO,
  stepName,
  tomorrowText,
  upcomingText,
  WORKOUT_CAUTIONS,
} from "./workout-shared";
import s from "./workout-view.module.css";
import { AREA_OWNER, type Person } from "@/lib/person-scope";

export interface WorkoutViewProps {
  /** KST 오늘 `YYYY-MM-DD` — 서버 계산 */
  today: string;
  /** KST 내일 — 시작일 "내일" 버튼 표시용 */
  tomorrow: string;
  /** 활성 사이클 스냅샷(없으면 처음 시작 화면) */
  snapshot: CycleSnapshot | null;
  /** 닫힌 사이클 — cycleNo 내림차순, RM 변화는 다음 사이클 rm에서 파생(nextRm) */
  history: WorkoutHistoryRow[];
  /** 📒 운동 기록 — 모든 사이클의 사건 + 부상 휴식, 날짜 순 최신 먼저(엔진 workoutJournal, §19-8·§19-10) */
  log: WorkoutJournalRow[];
  /** 누구의 운동인가(SPEC §29-8 1) — 서버 페이지가 넘긴다. 생략 = 주인(아빠). 요청·진행 저장·세션이 이 사람으로 */
  person?: Person;
}

type Busy = "complete" | "fail" | "undo" | "cycle" | "injury";
/** 하단 확인 패널 — 기록 취소·RM 다시 재기·부상 휴식 시작 / 부상 휴식 카드의 복귀 패널·범위 바꾸기 패널(§19-11) */
type Panel = "undo" | "remeasure" | "injury_start" | "injury_return" | "injury_scope" | null;

/** 계획표의 쉬는 날 이름 — DayKind 표시 매핑 */
const REST_KIND_KO: Record<Exclude<DayKind, "workout">, string> = {
  rest: "휴식",
  cycle_rest: "마무리 휴식",
  retest: "RM 재측정",
};

function rmChange(from: number, to: number | undefined): string {
  return to === undefined || to === from ? String(from) : `${from} → ${to}`;
}

/**
 * 브리핑 셋째 줄 — 오늘 목표 합계(운동일) 또는 오늘의 성격(변형에서만 파생). 부상 휴식 중엔 숨긴다(null, §19-10).
 * 한 운동만 쉬는 날(§19-11)의 목표 합계는 성한 운동만(엔진 activeTarget — 빠진 몫을 얹지 않는다).
 */
function todayGoalText(t: TodayStatus, skip: WorkoutExercise | null): string | null {
  switch (t.kind) {
    case "workout": {
      if (skip === null) return `오늘 목표 풀업 ${t.totals.pullup}회 · 푸시업 ${t.totals.pushup}회`;
      const healthy = otherExercise(skip);
      return `오늘 목표 ${exerciseKo(healthy)} ${setTotals(activeTarget(t.target, skip))[healthy]}회`;
    }
    case "rest":
      return t.cycleEnd ? `오늘은 사이클 마무리 휴식 ${t.index}/${t.of}` : "오늘은 휴식";
    case "recovery":
      return "오늘은 회복 휴식";
    case "recorded_today":
      return "오늘 기록 끝";
    case "retest":
      return "오늘은 RM 재측정";
    case "not_started":
      return `시작까지 ${t.daysUntil}일`;
    case "injury":
      return null;
  }
}

export default function WorkoutView({ today, tomorrow, snapshot: snap, history, log, person = AREA_OWNER.workout }: WorkoutViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [busy, setBusy] = useState<Busy | null>(null);
  const [errorKo, setErrorKo] = useState<string | null>(null);
  /** 세션 자동 완료가 409를 받았다 — 새로고침 뒤 같은 Day의 recorded_today(성공)면 성공으로 보인다(§19-6) */
  const [verify, setVerify] = useState<{ day: number; fallbackKo: string } | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  /** 부상 휴식 시작 메모(선택, 40자) */
  const [injuryNote, setInjuryNote] = useState("");
  /** 복귀 패널의 길 — 기본은 RM 다시 재기(§19-10 "권장 기본") */
  const [returnWay, setReturnWay] = useState<"remeasure" | "resume">("remeasure");
  /** 부상 휴식 범위(§19-11) — 시작 패널(기본 전부 쉬기)·범위 바꾸기 패널(열 때 지금 범위로)이 같은 칸을 쓴다 */
  const [injuryScope, setInjuryScope] = useState<InjuryScope>("all");

  // ✗ 실패 기록(세션 없이) — 운동·세트·횟수
  const [failOpen, setFailOpen] = useState(false);
  const [failEx, setFailEx] = useState<WorkoutExercise>("pullup");
  const [failSet, setFailSet] = useState(0);
  const [failReps, setFailReps] = useState<number | null>(null);

  // 세션
  const [sessionOpen, setSessionOpen] = useState(false);
  /** 저장된 진행이 있으면 "이어서 하기 · 푸시업 2세트부터" — 마운트 후 effect에서만 읽는다 */
  const [resumeStep, setResumeStep] = useState<number | null>(null);
  const sessionOpenRef = useRef(false);
  /**
   * 음성 안내 미리 받기의 중단 손잡이 — ▶ 탭(음성 켬)이 채우고, ▶ 때 음성이 꺼져 있었으면 세션이 음성을 켤 때 채운다(비어 있을 때만 —
   * 이미 받는 중인 것을 다시 부르면 진행 중 합성을 끊어 요금만 버린다). 이 화면을 떠날 때 멈춘다.
   */
  const prefetchStopRef = useRef<(() => void) | null>(null);
  /**
   * 세션 음성 안내의 재생 손잡이(§19-6) — ▶ 탭의 시작·이어서 하기 안내를 여기 두고 세션에 넘긴다(세션의 안내도 같은 칸). 닫기는
   * closeSession이 멈추고, 세션이 시작한 안내는 세션 언마운트가 멈추며, 오늘 완료 안내만 기록 뒤 여기 남는다 → 이 화면을 떠날 때 멈춘다.
   */
  const speechRef = useRef<(() => void) | null>(null);

  const t = snap?.today ?? null;
  /** 한 운동만 쉬는 중(§19-11) — 쉬는 운동(보통이면 null). 세트표·세션·실패·기록 요청의 skip이 이 값 하나를 본다 */
  const partial = snap?.partialRest ?? null;
  const skip: WorkoutExercise | null = partial?.scope ?? null;
  /** 열린 부상 휴식의 지금 범위 — 전부 쉬는 중이면 "all", 한 운동이면 그 운동, 없으면 null */
  const openScope: InjuryScope | null = t?.kind === "injury" ? "all" : skip;
  const locked = busy !== null || isPending;
  /** 실패를 고를 수 있는 운동 — 한 운동만 쉬는 날은 성한 운동만(§19-11) */
  const failChoices: WorkoutExercise[] = skip === null ? ["pullup", "pushup"] : [otherExercise(skip)];
  const failExercise: WorkoutExercise = failChoices.includes(failEx) ? failEx : failChoices[0];
  /**
   * 오늘 성공을 가정한 내일 — 엔진 snapshot().upcoming[0](오늘이 운동일이면 오늘 성공을 가정해 시뮬레이션한 첫 칸). 오늘 완료 안내의
   * "내일은 …"(§19-6)이 쓴다. 날짜가 KST 내일이 아니면(시작 전 건너뛰기 등 — 운동일엔 없다) 모른다고 본다.
   */
  const sessionTomorrow: Upcoming | null =
    t && t.kind === "workout" && snap && snap.upcoming[0]?.date === tomorrow ? snap.upcoming[0].item : null;
  /** 저장된 진행이 이어질 스텝(엔진 순서 그대로) — "이어서 하기" 버튼 글자가 세션 무대 제목과 같은 이름을 쓴다 */
  const resumeAt = resumeStep !== null && t && t.kind === "workout" ? sessionSteps(t.target, skip)[resumeStep] : undefined;

  const refresh = () => startTransition(() => router.refresh());

  // 오늘이 운동일일 때만 세션이 뜬다 — 복원 조건(cycleId·rev·day·targetDay·dateKst)
  const match: SessionMatch | null =
    snap && t && t.kind === "workout"
      ? { cycleId: snap.cycleId, rev: snap.rev, day: t.day, targetDay: t.targetDay, dateKst: today, skip }
      : null;
  const mCycle = match?.cycleId ?? null;
  const mRev = match?.rev ?? null;
  const mDay = match?.day ?? null;
  const mTarget = match?.targetDay ?? null;
  const mSkip = match?.skip ?? null;

  useEffect(() => {
    sessionOpenRef.current = sessionOpen;
  }, [sessionOpen]);

  // 저장된 세션 진행 확인(마운트·상태 변경 후) — 일치하지 않으면 readSavedSession이 조용히 버린다.
  // 오늘이 운동일이 아니면 남은 진행은 전부 낡은 것이다(기록됨·휴식·다른 기기 기록) → 지운다.
  useEffect(() => {
    if (mCycle === null || mRev === null || mDay === null || mTarget === null) {
      clearSavedSession(person);
      setResumeStep(null);
      return;
    }
    const saved = readSavedSession({ cycleId: mCycle, rev: mRev, day: mDay, targetDay: mTarget, dateKst: today, skip: mSkip }, person);
    setResumeStep(saved ? saved.step : null);
  }, [mCycle, mRev, mDay, mTarget, mSkip, today]);

  // 화면 복귀 → 새로고침(세션 중 제외). version-watch.tsx의 visibilitychange 관용구.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible" || sessionOpenRef.current) return;
      startTransition(() => router.refresh());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [router]);

  // 화면을 떠나면 안내 문구 프리페치 중단 + 남아 있는 세션 안내(오늘 완료 안내 등) 멈춤
  useEffect(
    () => () => {
      prefetchStopRef.current?.();
      speechRef.current?.();
      speechRef.current = null;
    },
    [],
  );

  // ---------------------------------------------------------------------------
  // 변경 요청 — 단일 비행, ok → refresh, 409·404 → 메시지 + refresh
  // ---------------------------------------------------------------------------

  async function mutate<Res extends { ok: boolean }>(kind: Busy, url: string, body: unknown, onOk?: () => void) {
    if (busy !== null || isPending) return;
    setBusy(kind);
    setErrorKo(null);
    setVerify(null);
    try {
      const { status, data } = await postWorkout<Res>(url, body, person);
      if (data?.ok) {
        onOk?.();
        window.dispatchEvent(new CustomEvent(STREAK_REFRESH_EVENT)); // 스트릭 헤드라인 💪 운동 트랙 즉시 갱신(§17-7)
        refresh();
        return;
      }
      const messageKo = (data as { messageKo?: string } | null)?.messageKo;
      if (isStaleStatus(status)) {
        // 409 = 서버 상태가 이미 바뀌었다(다른 탭·연타) — 스트릭도 다시 읽는다(읽기 1회, §17-7)
        window.dispatchEvent(new CustomEvent(STREAK_REFRESH_EVENT));
        // 완료 기록이 409면 응답만 잃고 이미 들어갔을 수 있다 — 세션 자동 완료와 같은 확인(새로고침 뒤 recorded_today면 성공)
        if (kind === "complete" && t && t.kind === "workout") setVerify({ day: t.day, fallbackKo: messageKo ?? STALE_FALLBACK_KO });
        else setErrorKo(messageKo ?? STALE_FALLBACK_KO);
        setPanel(null);
        setFailOpen(false);
        refresh();
        return;
      }
      setErrorKo(messageKo ?? SAVE_ERROR_KO);
    } catch {
      setErrorKo(NETWORK_ERROR_KO);
    } finally {
      setBusy(null);
    }
  }

  function logComplete() {
    if (!snap || !t || t.kind !== "workout") return;
    const body: WorkoutLogRequest = {
      cycleId: snap.cycleId,
      expectedRev: snap.rev,
      kind: "complete",
      day: t.day,
      targetDay: t.targetDay,
      failed: null,
      durationSec: null, // 세션 없이 한 기록 — 잴 수 없다(근사치로 보인다, §19-8)
      skip, // 화면이 본 쉬는 운동(§19-11) — 서버가 대조한다
    };
    void mutate<WorkoutLogResponse>("complete", "/api/workout/log", body, () => clearSavedSession(person));
  }

  function logFail() {
    if (!snap || !t || t.kind !== "workout") return;
    const body: WorkoutLogRequest = {
      cycleId: snap.cycleId,
      expectedRev: snap.rev,
      kind: "fail",
      day: t.day,
      targetDay: t.targetDay,
      failed: { exercise: failExercise, setIndex: failSet, reps: failReps },
      durationSec: null, // 세션 없이 한 기록 — 잴 수 없다(근사치로 보인다, §19-8)
      skip,
    };
    void mutate<WorkoutLogResponse>("fail", "/api/workout/log", body, () => {
      clearSavedSession(person);
      setFailOpen(false);
    });
  }

  function undoLast() {
    if (!snap) return;
    const body: WorkoutUndoRequest = { cycleId: snap.cycleId, expectedRev: snap.rev };
    void mutate<WorkoutUndoResponse>("undo", "/api/workout/undo", body, () => setPanel(null));
  }

  function startInjury() {
    if (!snap) return;
    const body: WorkoutInjuryRequest = {
      cycleId: snap.cycleId,
      expectedRev: snap.rev,
      action: "start",
      scope: injuryScope,
      note: injuryNote.trim() || null,
    };
    void mutate<WorkoutInjuryResponse>("injury", "/api/workout/injury", body, () => {
      setPanel(null);
      setInjuryNote("");
      setInjuryScope("all");
      clearSavedSession(person); // 멈춘 세션 진행은 낡은 것이다 — 복귀하면 새로 연다
    });
  }

  /** 범위 바꾸기(§19-11) — 열린 항목의 scope만 바꾼다(새 항목을 만들지 않는다). 세션 진행은 skip이 달라 다음 열기에서 버려진다 */
  function changeInjuryScope() {
    if (!snap) return;
    const body: WorkoutInjuryRequest = { cycleId: snap.cycleId, expectedRev: snap.rev, action: "scope", scope: injuryScope, note: null };
    void mutate<WorkoutInjuryResponse>("injury", "/api/workout/injury", body, () => setPanel(null));
  }

  /** ▶ 이어서 하기 — 부상 휴식을 오늘로 닫는다(시작한 날이면 통째로 지움). RM 다시 재기 길은 startCycle(/api/workout/cycle)이다 */
  function endInjury() {
    if (!snap) return;
    const body: WorkoutInjuryRequest = { cycleId: snap.cycleId, expectedRev: snap.rev, action: "end", scope: "all", note: null };
    void mutate<WorkoutInjuryResponse>("injury", "/api/workout/injury", body, () => setPanel(null));
  }

  function startCycle(v: WorkoutRmFormValue) {
    const body: WorkoutCycleRequest = {
      pullupRm: v.pullupRm,
      pushupRm: v.pushupRm,
      start: v.start,
      expectedActiveCycleId: snap?.cycleId ?? null,
      carryInjury: v.carryInjury,
    };
    void mutate<WorkoutCycleResponse>("cycle", "/api/workout/cycle", body, () => setPanel(null));
  }

  // ---------------------------------------------------------------------------
  // 세션
  // ---------------------------------------------------------------------------

  /**
   * ▶ 탭 — 오디오를 **탭 안에서 동기로** 풀고, 음성 안내가 켜져 있으면 ① 세션 시작(그날 요약 + 첫 세트) 또는 이어서 하기 안내를
   * 이 탭 안에서 곧바로 읽고 ② 그날 낼 수 있는 조각 전부를 미리 받는다(§19-6 — 무엇을 읽고 받을지는 lib/workout-voice 한 곳).
   * 이어서 하기인지는 저장된 진행(readSavedSession — 세션이 마운트 때 복원하는 것과 같은 값)으로 가른다.
   */
  function openSession() {
    if (!t || t.kind !== "workout" || locked || !match) return;
    ensureWorkoutAudio();
    if (readVoicePref()) {
      unlockSpeechPlayback();
      const ctx: WorkoutVoiceContext = {
        day: t.day,
        targetDay: t.targetDay,
        isRepeat: t.isRepeat,
        target: t.target,
        tomorrow: sessionTomorrow,
        skip,
      };
      const saved = readSavedSession(match, person);
      const ev = sessionOpenEvent(
        saved ? { step: saved.step, resting: saved.restEndsAt !== null && saved.restEndsAt > Date.now() } : null,
      );
      speechRef.current = speakQueue(workoutVoiceLines(ctx, ev).map((text) => ({ text, lang: WORKOUT_VOICE_LANG })));
      prefetchStopRef.current?.();
      prefetchStopRef.current = prefetchSpeech(workoutVoicePrefetch(ctx), WORKOUT_VOICE_LANG);
    }
    // 음성이 꺼진 채 시작하면 여기서는 받지 않는다 — 세션 안에서 음성을 켤 때, 이 화면에서 아직 받기를 시작한 적이 없으면
    // 세션이 같은 손잡이(prefetchStopRef)로 받는다(§19-6 미리 받기).
    setErrorKo(null);
    setVerify(null);
    setPanel(null);
    setFailOpen(false);
    setSessionOpen(true);
  }

  function closeSession() {
    setSessionOpen(false);
    // 닫으면 남은 안내를 멈춘다 — ▶ 탭의 시작 안내는 이 화면이 시작했으니 여기서(세션이 시작한 안내는 세션 언마운트가 멈춘다, §19-6)
    speechRef.current?.();
    speechRef.current = null;
    // 닫아도 진행은 남는다 — 버튼 글자("이어서 하기")를 다시 맞춘다
    setResumeStep(match ? (readSavedSession(match, person)?.step ?? null) : null);
  }

  function onSessionResult(r: SessionResult) {
    // 실패 기록으로 닫히면 남은 안내를 멈춘다(§19-6) — ▶ 탭의 세션 시작·이어서 하기 안내는 이 화면이 시작해서 세션 언마운트가
    // 멈추지 않는다(세션은 자기가 시작한 안내만 멈춘다). 오늘 완료 안내(complete — ok·409)만 손잡이에 남겨 끝까지 읽는다.
    if (r.kind === "fail") {
      speechRef.current?.();
      speechRef.current = null;
    }
    setSessionOpen(false);
    setResumeStep(null);
    // 세션이 기록을 저장했다(ok) — 스트릭 헤드라인 즉시 갱신(§17-7). 세션 오버레이(z:20)가 닫히면 바로 보인다.
    // 409(stale)도 서버 상태가 바뀌었다는 뜻이라 스트릭을 다시 읽는다 — 이미 기록돼 있었으면 🔥가 바로 따라온다
    if (r.type === "logged" || r.type === "stale") window.dispatchEvent(new CustomEvent(STREAK_REFRESH_EVENT));
    if (r.type === "stale") {
      if (r.kind === "complete" && t && t.kind === "workout") setVerify({ day: t.day, fallbackKo: r.messageKo });
      else setErrorKo(r.messageKo);
    }
    refresh();
  }

  // 자동 완료 409의 확인 결과 — 새로고침이 끝난 뒤 props에서 판정(변형에서만 파생)
  let verifyNotice: { ok: boolean; text: string } | null = null;
  if (verify) {
    if (isPending) verifyNotice = { ok: true, text: "기록 상태를 확인하는 중이에요…" };
    else if (t && t.kind === "recorded_today" && t.day === verify.day && t.outcome !== "fail")
      verifyNotice = { ok: true, text: "✅ 오늘 기록이 이미 들어가 있어요 — 완료로 처리됐어요." };
    else verifyNotice = { ok: false, text: verify.fallbackKo };
  }

  // ---------------------------------------------------------------------------
  // 렌더
  // ---------------------------------------------------------------------------

  const notices = (
    <>
      {errorKo && (
        <p role="alert" className={`t-question-ko ${s.warn}`}>
          ⚠️ {errorKo}
        </p>
      )}
      {verifyNotice && (
        <p role="status" className={`t-question-ko ${verifyNotice.ok ? "u-box-accent text-accent-ink" : s.warn}`}>
          {verifyNotice.ok ? "" : "⚠️ "}
          {verifyNotice.text}
        </p>
      )}
    </>
  );

  // ── 처음 시작: 활성 사이클 없음 ──
  if (!snap || !t) {
    return (
      <div className="flex flex-col gap-6">
        {notices}
        <section aria-label="처음 시작" className="u-card">
          <div className="u-cardbar" />
          <div className="flex flex-col gap-4 p-4">
            <div>
              <h2 className="t-section-title">처음 시작 — RM을 알려 주세요</h2>
              <p className="t-lead mt-1">
                RM은 반동 없는 정자세로 한 번에 할 수 있는 최대 개수예요. 이걸로 27일 사다리를 계산해요.
              </p>
              <p className="t-caption mt-2">
                풀업 1세트 → 쉬지 않고 푸시업 1세트 → 2~3분 휴식 → 풀업 2세트 → … 5세트. 6일 블록 4개(5일 운동 + 1일 휴식) 뒤
                마무리 휴식 3일, 27일째에 RM을 다시 재요.
              </p>
            </div>
            <WorkoutRmForm
              mode="setup"
              initialRm={history[0]?.rm ?? DEFAULT_RM}
              defaultStart="today"
              today={today}
              tomorrow={tomorrow}
              disabled={locked}
              submitLabel="이 RM으로 시작하기"
              onSubmit={startCycle}
            />
          </div>
        </section>
        <WorkoutLogSection log={log} />
        <HistorySection history={history} />
      </div>
    );
  }

  const failTarget = t.kind === "workout" ? t.target[failExercise][failSet] : 0;
  const upcomingList = t.kind === "retest" ? [] : snap.upcoming;

  /**
   * RM 폼의 부상 관련 props(§19-10·§19-11) — 전부 쉬는 중이면 측정 안내 한 줄(injury), 한 운동만 쉬는 중이면 칸별 안내(injured)와
   * 계속 쉬기 체크(carry — 재측정 화면은 기본 켬, 복귀 패널에서 왔으면 기본 끔). "all" 범위엔 체크가 없다.
   */
  const rmInjuryProps = (fromReturn: boolean) => ({
    injury: t.kind === "injury",
    injured: skip,
    carry: skip !== null ? { exercise: skip, defaultOn: !fromReturn } : null,
  });

  /**
   * RM 다시 재기(새 사이클) 확인 블록 — 하단 링크의 패널과 부상 휴식 복귀 패널(§19-10)이 같이 쓴다.
   * 부상 휴식 중이면 측정 안내가 붙는다(rmInjuryProps). 새 사이클 시작이 열린 부상 휴식을 오늘로 닫는다(엔진 decideStart — 계속 쉬기면 이어 붙인다).
   */
  const remeasureBlock = (fromReturn: boolean) => (
    <div role="group" aria-label="RM 다시 재기 확인" className={snap.eventCount > 0 ? s.dangerPanel : "u-box"}>
      <p className="t-list-title">RM 다시 재기 — 새 사이클</p>
      {snap.eventCount > 0 ? (
        <p className="t-caption mt-1">
          지금 사이클 {snap.cycleNo}(기록 {snap.eventCount}건)은 지우지 않고 보관하고, 새 RM으로 사이클을 새로 시작해요.{" "}
          <span className="font-medium text-danger">지금 사이클로는 돌아갈 수 없어요.</span>
        </p>
      ) : (
        <p className="t-caption mt-1">아직 기록이 없어서 이 사이클의 RM·시작일만 새로 고쳐 써요.</p>
      )}
      <div className="mt-3">
        <WorkoutRmForm
          mode="remeasure"
          initialRm={snap.rm}
          // 기록 0건이면 사실상 설정 고치기 — 지금 시작일 선택을 그대로 둔다. 기록이 있으면 재측정 기본값(내일).
          defaultStart={snap.eventCount === 0 && snap.startDate !== tomorrow ? "today" : "tomorrow"}
          today={today}
          tomorrow={tomorrow}
          disabled={locked}
          // 기록 0건은 제자리 고치기(비파괴 — prod-guard 대상 아님)라 위험색을 쓰지 않는다
          danger={snap.eventCount > 0}
          {...rmInjuryProps(fromReturn)}
          submitLabel={snap.eventCount > 0 ? "새 사이클 시작" : "이대로 고치기"}
          onSubmit={startCycle}
          onCancel={() => setPanel(null)}
        />
      </div>
    </div>
  );

  /** 부상 휴식 카드(전부)·한 운동 상자의 버튼 줄 — 복귀하기 + 범위 바꾸기(§19-11 1). primary = 전부 쉬는 카드(큰 버튼) */
  const injuryButtons = (primary: boolean) => (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        className={primary ? "u-btn u-btn-primary flex-1" : "u-btn u-btn-secondary flex-1"}
        aria-expanded={panel === "injury_return"}
        disabled={locked}
        onClick={() => {
          setPanel((p) => (p === "injury_return" ? null : "injury_return"));
          setReturnWay("remeasure");
          setErrorKo(null);
        }}
      >
        복귀하기
      </button>
      <button
        type="button"
        className="u-btn u-btn-secondary flex-1"
        aria-expanded={panel === "injury_scope"}
        disabled={locked}
        onClick={() => {
          setPanel((p) => (p === "injury_scope" ? null : "injury_scope"));
          setInjuryScope(openScope ?? "all");
          setErrorKo(null);
        }}
      >
        범위 바꾸기
      </button>
    </div>
  );

  /** 범위 고르기(§19-11 1) — 시작 패널·범위 바꾸기 패널 공용. 고른 값은 injuryScope 한 칸 */
  const scopeChoices = (
    <div className="flex flex-col gap-2" role="radiogroup" aria-label="쉬는 범위">
      {INJURY_SCOPE_OPTIONS.map((o) => (
        <button
          key={o.scope}
          type="button"
          role="radio"
          aria-checked={injuryScope === o.scope}
          disabled={locked}
          onClick={() => setInjuryScope(o.scope)}
          className={`u-btn ${injuryScope === o.scope ? "border-accent bg-accent-soft text-accent-ink" : "u-btn-secondary"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );

  /** 범위 바꾸기 패널 — 열린 항목의 scope만 바꾼다(새 항목 없음, §19-11) */
  const scopePanel = (
    <div role="group" aria-label="범위 바꾸기" className="u-box flex flex-col gap-3">
      <p className="t-list-title">무엇을 쉴까요?</p>
      {scopeChoices}
      <p className="t-caption">한 운동만 쉬면 성한 운동은 사다리를 계속 올라요. 그날은 운동일엔 운동해야 💪가 이어져요.</p>
      <div className="flex gap-2">
        <button type="button" className="u-btn u-btn-primary flex-1" onClick={changeInjuryScope} disabled={locked}>
          {busy === "injury" ? "저장하는 중…" : "이 범위로 바꾸기"}
        </button>
        <button type="button" className="u-btn u-btn-secondary flex-1" onClick={() => setPanel(null)} disabled={locked}>
          취소
        </button>
      </div>
    </div>
  );

  /**
   * 복귀 패널(§19-10 두 길 / §19-11 4) — 이 부상 휴식 시작 뒤 한 운동만 쉰 기록이 있으면(엔진 canResumeInjury false) RM 다시 재기만,
   * 이유 한 줄과 함께. 없으면 두 길(이어서 하기 = /api/workout/injury end).
   */
  const returnPanel = (r: { days: number; resumeDay: number; resumeTargetDay: number }) => (
    <div role="group" aria-label="복귀 방법" className="flex flex-col gap-3">
      <p className="t-list-title">어떻게 복귀할까요?</p>
      {snap.canResumeInjury ? (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            aria-pressed={returnWay === "remeasure"}
            disabled={locked}
            onClick={() => setReturnWay("remeasure")}
            className={`u-btn ${returnWay === "remeasure" ? "border-accent bg-accent-soft text-accent-ink" : "u-btn-secondary"}`}
          >
            📏 RM 다시 재기(새 사이클)
            {r.days >= INJURY_RETEST_RECOMMEND_DAYS && <span className="u-chip u-chip-accent ml-2">권장</span>}
          </button>
          <button
            type="button"
            aria-pressed={returnWay === "resume"}
            disabled={locked}
            onClick={() => setReturnWay("resume")}
            className={`u-btn ${returnWay === "resume" ? "border-accent bg-accent-soft text-accent-ink" : "u-btn-secondary"}`}
          >
            ▶ 이어서 하기
          </button>
        </div>
      ) : (
        <p className="t-question-ko text-ink">📏 {noResumeReason(t.displayDay, snap.injurySkippedExercise)}</p>
      )}
      {returnWay === "remeasure" || !snap.canResumeInjury ? (
        remeasureBlock(true)
      ) : (
        <div className="u-box flex flex-col gap-3">
          <p className="t-question-ko text-ink">
            {skip !== null
              ? "부상 휴식을 끝내고 두 운동을 다시 함께 해요"
              : r.resumeDay === RETEST_DAY
                ? `멈췄던 RM 재측정(Day ${RETEST_DAY})으로 돌아가요`
                : `멈췄던 Day ${r.resumeDay} 목표 그대로예요`}{" "}
            — 쉰 기간이 길면 RM을 다시 재는 게 안전해요.
          </p>
          {skip === null && r.resumeTargetDay !== r.resumeDay && (
            <p className="t-caption">실패 후 복귀 중이었어요 — Day {r.resumeTargetDay} 목표로 한 번 하고 Day {r.resumeDay}에 다시 도전해요.</p>
          )}
          <div className="flex gap-2">
            <button type="button" className="u-btn u-btn-primary flex-1" onClick={endInjury} disabled={locked}>
              {busy === "injury" ? "저장하는 중…" : "이어서 하기"}
            </button>
            <button type="button" className="u-btn u-btn-secondary flex-1" onClick={() => setPanel(null)} disabled={locked}>
              취소
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      {notices}

      {/* ── 브리핑 — 서두에 군더더기 없이 ── */}
      <section aria-label="브리핑" className="u-box flex flex-col gap-1">
        <p className="t-section-title">
          Day {t.displayDay} / {CYCLE_DAYS} · 사이클 {snap.cycleNo}
          {t.kind === "injury" && " · 🩹 부상 휴식 중"}
          {skip && ` · 🩹 ${exerciseKo(skip)} 쉼`}
        </p>
        <p className="t-question-ko text-ink">
          완료 {snap.progress.done}/{snap.progress.total}일 ({snap.progress.pct}%)
        </p>
        <div className={s.progress} aria-hidden>
          <div className={s.progressFill} style={{ width: `${snap.progress.pct}%` }} />
        </div>
        {todayGoalText(t, skip) !== null && <p className="t-question-ko text-ink">{todayGoalText(t, skip)}</p>}
        <p className="t-caption mt-1">⚠️ {WORKOUT_CAUTIONS.join(" · ")}</p>
      </section>

      {/* ── 오늘 카드 — TodayStatus 변형별 ── */}
      <section aria-label="오늘" className="u-card">
        <div className="u-cardbar" />
        <div className="flex flex-col gap-4 p-4">
          <p className="t-caption">오늘 · {formatShortDate(today)}</p>

          {/* 한 운동만 쉬는 중(§19-11) — 오늘 상태와 무관하게 늘: 무엇을 쉬는지 + 범위 바꾸기·복귀하기. 운동일 배너는 운동 카드 안에 따로 */}
          {partial && (
            <div className="u-box flex flex-col gap-3" role="group" aria-label="한 운동만 쉬는 중">
              <p className="t-question-ko text-ink">
                🩹 {exerciseKo(partial.scope)}은 쉬는 중 · {formatShortDate(partial.since)}부터 {partial.days}일째
                {partial.note ? ` · ${partial.note}` : ""}
              </p>
              <p className="t-caption">
                {exerciseKo(otherExercise(partial.scope))}은 사다리를 계속 올라요 — 쉬는 운동 몫을 더하지 않아요. 아픈 동작은 하지 마세요.
              </p>
              {injuryButtons(false)}
              {panel === "injury_scope" && scopePanel}
              {panel === "injury_return" && returnPanel({ days: partial.days, resumeDay: t.displayDay, resumeTargetDay: t.displayDay })}
            </div>
          )}

          {t.kind === "workout" && (
            <>
              <h2 className="t-section-title">🏋️ Day {t.day} 운동</h2>
              {skip && <p className="u-box-accent t-question-ko text-accent-ink">{partialRestBanner(skip)}</p>}
              {t.isRepeat && (
                <p className="u-box-accent t-question-ko text-accent-ink">
                  실패 후 복귀 — Day {t.targetDay} 목표로 한 번, 성공하면 Day {t.day} 재도전
                </p>
              )}
              {t.retestHint && (
                <p className="u-box t-question-ko text-ink">💡 같은 Day에서 두 번 이상 막혔어요 — RM 재측정을 고려해 보세요</p>
              )}
              <SetTable target={t.target} caption={t.isRepeat ? `Day ${t.targetDay} 목표` : undefined} skip={skip} />
              <div className="flex flex-col gap-2">
                <button type="button" className="u-btn u-btn-primary" onClick={openSession} disabled={locked}>
                  ▶ {resumeAt ? `이어서 하기 · ${stepName(resumeAt)}부터` : "운동 시작"}
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className="u-btn u-btn-secondary" onClick={logComplete} disabled={locked}>
                    {busy === "complete" ? "기록하는 중…" : "✓ 전부 해냈어요"}
                  </button>
                  <button
                    type="button"
                    className="u-btn u-btn-secondary"
                    aria-expanded={failOpen}
                    onClick={() => {
                      setFailOpen((v) => !v);
                      setFailReps(null);
                    }}
                    disabled={locked}
                  >
                    ✗ 실패 기록
                  </button>
                </div>
                <p className="t-caption">✓는 폰 없이 이미 끝냈을 때 한 번에 기록해요.</p>
              </div>

              {failOpen && (
                <div className="u-box flex flex-col gap-3" role="group" aria-label="실패 기록">
                  <p className="t-list-title">어디서 멈췄나요?</p>
                  <div className={`grid gap-2 ${failChoices.length > 1 ? "grid-cols-2" : "grid-cols-1"}`} role="group" aria-label="운동">
                    {failChoices.map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        aria-pressed={failExercise === ex}
                        disabled={locked}
                        onClick={() => {
                          setFailEx(ex);
                          setFailReps(null);
                        }}
                        className={`u-btn ${failExercise === ex ? "border-accent bg-accent-soft text-accent-ink" : "u-btn-secondary"}`}
                      >
                        {exerciseKo(ex)}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-5 gap-2" role="group" aria-label="세트">
                    {Array.from({ length: SETS_PER_EXERCISE }, (_, i) => (
                      <button
                        key={i}
                        type="button"
                        aria-pressed={failSet === i}
                        disabled={locked}
                        onClick={() => {
                          setFailSet(i);
                          setFailReps(null);
                        }}
                        className={`u-btn px-0 ${failSet === i ? "border-accent bg-accent-soft text-accent-ink" : "u-btn-secondary"}`}
                      >
                        {i + 1}세트
                      </button>
                    ))}
                  </div>
                  <div>
                    <label htmlFor="workout-fail-reps" className="u-label">
                      {exerciseKo(failExercise)} {failSet + 1}세트에서 몇 회 했나요? (목표 {failTarget}회 · 선택)
                    </label>
                    <RepsSelect id="workout-fail-reps" max={failTarget} value={failReps} onChange={setFailReps} disabled={locked} />
                  </div>
                  <p className="t-caption">
                    그 세트 전까지({skip === null ? "풀업1 → 푸시업1 → 풀업2 …" : "1세트 → 2세트 …"} 순서)는 목표대로 한 것으로 기록돼요. 내일은 회복
                    휴식이에요.
                  </p>
                  <div className="flex gap-2">
                    <button type="button" className="u-btn u-btn-primary flex-1" onClick={logFail} disabled={locked}>
                      {busy === "fail" ? "기록하는 중…" : "실패로 기록"}
                    </button>
                    <button type="button" className="u-btn u-btn-secondary flex-1" onClick={() => setFailOpen(false)} disabled={locked}>
                      취소
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {t.kind === "recorded_today" && (
            <>
              {t.outcome === "complete" && (
                <h2 className="t-section-title">
                  🎉 Day {t.day} 완료 — {tomorrowText(t.tomorrow)}
                </h2>
              )}
              {t.outcome === "repeat_complete" && (
                <h2 className="t-section-title">
                  ✅ Day {t.targetDay} 목표 완료 —{" "}
                  {t.tomorrow.kind === "workout" ? `내일 Day ${t.tomorrow.day} 재도전` : tomorrowText(t.tomorrow)}
                </h2>
              )}
              {t.outcome === "fail" && (
                <>
                  <h2 className="t-section-title">🩹 Day {t.day} 실패 기록 — {tomorrowText(t.tomorrow)}</h2>
                  <p className="t-question-ko">잘 멈췄어요. 한두 개 남기고 멈추는 게 이 루틴의 규칙이에요.</p>
                </>
              )}
              {snap.lastEvent && (
                <p className="t-caption">
                  오늘 기록 · {eventText(snap.lastEvent)}
                  {snap.lastEventDuration && (
                    <>
                      {" · "}
                      <span className="t-meta-chip whitespace-nowrap tabular-nums">{durationText(snap.lastEventDuration)}</span>
                    </>
                  )}
                </p>
              )}
              {snap.lastEventDuration?.source === "estimated" && (
                <p className="t-caption">소요시간은 기록한 횟수로 어림한 값이에요. ▶ 운동 시작으로 하면 실제 시간을 재요.</p>
              )}
              <p className="t-caption">오늘은 더 할 게 없어요. 잘못 눌렀다면 맨 아래 &lsquo;마지막 기록 취소&rsquo;로 되돌릴 수 있어요.</p>
            </>
          )}

          {t.kind === "rest" && (
            <>
              <h2 className="t-section-title">
                😴 {t.cycleEnd ? `사이클 마무리 휴식 ${t.index}/${t.of}` : `Day ${t.day} 휴식`} — 상체 완전 휴식
              </h2>
              <p className="t-question-ko text-ink">{tomorrowText(t.next)}</p>
              <p className="t-caption">휴식일엔 운동하지 않아요 — 기록할 것도 없어요.</p>
            </>
          )}

          {t.kind === "recovery" && (
            <>
              <h2 className="t-section-title">🩹 회복 휴식 — 내일 Day {t.resumeTargetDay} 목표로 복귀</h2>
              <p className="t-question-ko text-ink">Day {t.pendingDay} 재도전 전 회복 휴식이에요.</p>
              <p className="t-caption">{tomorrowText(t.next)}</p>
            </>
          )}

          {t.kind === "not_started" && (
            <>
              <h2 className="t-section-title">
                🗓 Day 1은 {formatShortDate(t.startDate)}부터({t.daysUntil}일 뒤)
              </h2>
              {snap.plan[0]?.target && <SetTable target={snap.plan[0].target} caption="Day 1 목표" skip={skip} />}
            </>
          )}

          {t.kind === "injury" && (
            <>
              <h2 className="t-section-title">
                🩹 부상 휴식 {t.days}일째{t.note ? ` · ${t.note}` : ""}
              </h2>
              <p className="t-question-ko text-ink">
                {formatShortDate(t.since)}부터 · 사다리는 Day {t.resumeDay}에서 기다려요
              </p>
              <ul className="u-box flex list-disc flex-col gap-1 pl-8" aria-label="안전 안내">
                {INJURY_SAFETY_LINES.map((line) => (
                  <li key={line} className="t-question-ko text-ink">
                    {line}
                  </li>
                ))}
              </ul>
              {injuryButtons(true)}
              {panel === "injury_scope" && scopePanel}
              {panel === "injury_return" && returnPanel({ days: t.days, resumeDay: t.resumeDay, resumeTargetDay: t.resumeTargetDay })}
            </>
          )}

          {t.kind === "retest" && (
            <>
              <h2 className="t-section-title">🏁 사이클 {snap.cycleNo} 완주 — 오늘은 RM 재측정</h2>
              <p className="t-caption">새 RM으로 다음 사이클 27일을 다시 계산해요. 지금 RM은 풀업 {snap.rm.pullup} · 푸시업 {snap.rm.pushup}.</p>
              <WorkoutRmForm
                mode="retest"
                initialRm={snap.rm}
                defaultStart="tomorrow"
                today={today}
                tomorrow={tomorrow}
                disabled={locked}
                {...rmInjuryProps(false)}
                submitLabel="새 사이클 시작"
                onSubmit={startCycle}
              />
            </>
          )}
        </div>
      </section>

      {/* ── 앞으로 3일 — 엔진 upcoming(오늘이 운동일이면 오늘 성공을 가정) ── */}
      {upcomingList.length > 0 && (
        <section aria-label="앞으로">
          <h2 className="t-section-title">앞으로</h2>
          {t.kind === "workout" && <p className="t-caption mt-1">오늘 목표를 해낸다고 치면</p>}
          <ul className="mt-2 flex flex-col gap-1.5">
            {upcomingList.map((e) => (
              <li key={e.date} className={s.upcomingRow}>
                <span className="t-meta-chip w-16 flex-none tabular-nums">{formatShortDate(e.date)}</span>
                <span className="t-question-ko min-w-0 text-ink">{upcomingText(e.item)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ── 27일 계획표 (접이식) ── */}
      <details className="u-card">
        <summary className={`t-section-title ${s.planSummary}`}>📅 27일 계획표</summary>
        <div className="overflow-x-auto px-2 pb-3">
          <table className={`u-table ${s.planTable}`}>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">풀업</th>
                <th scope="col">푸시업</th>
                <th scope="col" className="text-center">
                  표시
                </th>
              </tr>
            </thead>
            <tbody>
              {snap.plan.map((row) => (
                <tr key={row.day} className={row.current ? s.currentRow : undefined} aria-current={row.current ? "date" : undefined}>
                  <td className="t-meta-chip tabular-nums">{row.day}</td>
                  {row.kind === "workout" && row.target && row.totals ? (
                    <>
                      <td className="tabular-nums">
                        {ladderText(row.target.pullup)} <span className="t-caption">({row.totals.pullup})</span>
                      </td>
                      <td className="tabular-nums">
                        {ladderText(row.target.pushup)} <span className="t-caption">({row.totals.pushup})</span>
                      </td>
                    </>
                  ) : (
                    <td colSpan={2} className="t-caption">
                      {row.kind === "workout" ? "" : REST_KIND_KO[row.kind]}
                    </td>
                  )}
                  <td className={`text-center ${s.marks}`}>
                    {row.current && <span className={s.markNow}>▶</span>}
                    {row.completed && <span className={s.markDone}>✓</span>}
                    {row.fails > 0 && <span className={s.markFail}>✗{row.fails > 1 ? row.fails : ""}</span>}
                    {row.skipped && <span aria-label="한 운동 쉼">🩹</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="t-caption mt-2 px-2">✓ 완료 · ✗ 실패(숫자 = 횟수) · ▶ 오늘 · 🩹 한 운동 쉼. 괄호는 그날 합계.</p>
        </div>
      </details>

      {/* ── 누적 ── */}
      <section aria-label="누적" className="u-box">
        <p className="t-meta-chip">이번 사이클 누적</p>
        <p className="t-question-ko mt-1 text-ink">
          풀업 {snap.volume.pullup}회 · 푸시업 {snap.volume.pushup}회 · 실패 {snap.failCount}회
        </p>
        {durationTotalText(snap.duration) && (
          <p className="t-question-ko mt-1 text-ink">
            총 운동 시간 <b className="font-medium tabular-nums">{durationTotalText(snap.duration)}</b>
            <span className="t-caption ml-2">{durationBreakdownText(snap.duration)}</span>
          </p>
        )}
        <p className="t-caption mt-1">
          사이클 {snap.cycleNo} · {formatDotDate(snap.startDate)} 시작 · RM 풀업 {snap.rm.pullup} · 푸시업 {snap.rm.pushup}
        </p>
      </section>

      <WorkoutLogSection log={log} />

      <HistorySection history={history} />

      {/* ── 하단 관리 — 작게, 화면 안 두 단계 확인 ── */}
      <section aria-label="기록 관리" className="mt-4 flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {snap.eventCount > 0 && snap.lastEvent && (
            <button
              type="button"
              className="u-navbtn"
              aria-expanded={panel === "undo"}
              disabled={locked}
              onClick={() => {
                setPanel((p) => (p === "undo" ? null : "undo"));
                setErrorKo(null);
              }}
            >
              ↩︎ 마지막 기록 취소
            </button>
          )}
          {t.kind !== "retest" && (
            <button
              type="button"
              className="u-navbtn"
              aria-expanded={panel === "remeasure"}
              disabled={locked}
              onClick={() => {
                setPanel((p) => (p === "remeasure" ? null : "remeasure"));
                setErrorKo(null);
              }}
            >
              📏 RM 다시 재기(새 사이클)
            </button>
          )}
          {/* 시작할 수 있을 때만(엔진 canStartInjury — 서버 decideInjury start와 같은 정의, QA F2) */}
          {snap.canStartInjury && !sessionOpen && (
            <button
              type="button"
              className="u-navbtn"
              aria-expanded={panel === "injury_start"}
              disabled={locked}
              onClick={() => {
                setPanel((p) => (p === "injury_start" ? null : "injury_start"));
                setInjuryScope("all"); // 기본 선택 전부 쉬기(§19-11 1)
                setErrorKo(null);
              }}
            >
              🩹 부상 휴식 시작
            </button>
          )}
        </div>

        {!snap.canStartInjury && snap.injuryEndedToday && t.kind !== "injury" && (
          <p className="t-caption">🩹 오늘 복귀했어요 — 부상 휴식은 내일부터 다시 시작할 수 있어요.</p>
        )}

        {panel === "injury_start" && snap.canStartInjury && (
          <div role="group" aria-label="부상 휴식 시작 확인" className="u-box flex flex-col gap-3">
            <p className="t-list-title">🩹 부상 휴식 시작</p>
            <p className="t-caption">{INJURY_START_TEXT}</p>
            {scopeChoices}
            <div>
              <label htmlFor="workout-injury-note" className="u-label">
                메모 (선택)
              </label>
              <input
                id="workout-injury-note"
                className="u-input"
                type="text"
                maxLength={INJURY_NOTE_MAX}
                placeholder="예: 왼쪽 어깨"
                value={injuryNote}
                disabled={locked}
                onChange={(e) => setInjuryNote(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <button type="button" className="u-btn u-btn-primary flex-1" onClick={startInjury} disabled={locked}>
                {busy === "injury" ? "저장하는 중…" : "🩹 부상 휴식 시작"}
              </button>
              <button type="button" className="u-btn u-btn-secondary flex-1" onClick={() => setPanel(null)} disabled={locked}>
                취소
              </button>
            </div>
          </div>
        )}

        {panel === "undo" && snap.lastEvent && (
          <div role="group" aria-label="기록 취소 확인" className={s.dangerPanel}>
            <p className="t-list-title">
              {formatShortDate(snap.lastEvent.date)} · {eventText(snap.lastEvent)}
            </p>
            <p className="t-caption mt-1">
              이 기록을 지울까요? <span className="font-medium text-danger">되돌릴 수 없어요.</span>
            </p>
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={undoLast} disabled={locked} className="u-btn flex-1 bg-danger text-bg">
                {busy === "undo" ? "지우는 중…" : "기록 지우기"}
              </button>
              <button type="button" onClick={() => setPanel(null)} disabled={locked} className="u-btn u-btn-secondary flex-1">
                취소
              </button>
            </div>
          </div>
        )}

        {panel === "remeasure" && remeasureBlock(false)}
      </section>

      {sessionOpen && match && t.kind === "workout" && (
        <WorkoutSession
          person={person}
          match={match}
          target={t.target}
          isRepeat={t.isRepeat}
          tomorrow={sessionTomorrow}
          speechRef={speechRef}
          prefetchRef={prefetchStopRef}
          onClose={closeSession}
          onResult={onSessionResult}
        />
      )}
    </div>
  );
}

/** 지난 사이클 — 번호·시작일·RM 변화(다음 사이클 rm에서 파생)·완료/중단 */
function HistorySection({ history }: { history: WorkoutHistoryRow[] }) {
  if (history.length === 0) return null;
  return (
    <section aria-label="지난 사이클">
      <h2 className="t-section-title">지난 사이클</h2>
      <ul className="mt-2 flex flex-col gap-2">
        {history.map((h) => (
          <li key={h.id} className="u-item">
            <span className="u-item-thumb" aria-hidden>
              {h.status === "completed" ? "🏁" : "⏸"}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="t-list-title">사이클 {h.cycleNo}</span>
                <span className={h.status === "completed" ? "u-chip u-chip-accent" : "u-chip"}>
                  {h.status === "completed" ? "완료" : "중단"}
                </span>
              </span>
              <span className="t-caption mt-0.5 block">
                {formatDotDate(h.startDate)} 시작 · {h.done}/{TOTAL_WORKOUT_DAYS}일 · 실패 {h.failCount}회
                {durationTotalText(h.duration) && ` · 총 ${durationTotalText(h.duration)}`}
              </span>
              <span className="t-caption block">
                RM 풀업 {rmChange(h.rm.pullup, h.nextRm?.pullup)} · 푸시업 {rmChange(h.rm.pushup, h.nextRm?.pushup)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * 📒 운동 기록(§19-8, 접이식) — 모든 사이클의 기록을 최신 먼저. 한 줄 = 날짜 · 결과 · 소요시간(실측 / 약) · 끝낸 시각(KST).
 * 줄 순서·소요시간은 엔진 workoutLog가 정한다(화면은 옮기기만). 사이클이 바뀌는 자리에 작은 머리글("사이클 n")을 끼운다.
 * "끝낸 시각"은 기록 요청을 서버가 받은 순간(`at`) — 세션이면 마지막 ✓, 세션 없이 기록했으면 그 버튼을 누른 때다.
 */
function WorkoutLogSection({ log }: { log: WorkoutJournalRow[] }) {
  if (log.length === 0) return null;
  return (
    <details className="u-card">
      <summary className={`t-section-title ${s.planSummary}`}>
        📒 운동 기록 <span className="t-caption">({log.length}건)</span>
      </summary>
      <ul className={s.logList}>
        {log.flatMap((row, i) => {
          const head =
            i === 0 || log[i - 1].cycleId !== row.cycleId ? (
              <li key={`h-${row.cycleId}-${i}`} className={`t-meta-chip ${s.logCycle}`}>
                사이클 {row.cycleNo}
              </li>
            ) : null;
          if (row.type === "injury") {
            // 부상 휴식 줄(§19-10) — 사건이 아니라 소요시간이 없다. 글자는 workout-shared injuryLogText 한 곳
            const injuryItem = (
              <li key={row.key} className={s.logRow}>
                <span className="t-question-ko text-ink">{injuryLogText(row)}</span>
              </li>
            );
            return head ? [head, injuryItem] : [injuryItem];
          }
          const time = formatKstTime(row.event.at);
          const measured = row.duration.source === "measured";
          // 두 줄 — ① 날짜·끝낸 시각 | 소요시간·출처 ② 결과. 360px에서도 결과 글자가 폭 전체를 쓰게(세 칸 가로 배치는 결과가 세 줄로 접혔다)
          const item = (
            <li key={row.key} className={s.logRow}>
              <span className={s.logHead}>
                <span className="t-meta-chip tabular-nums">
                  {formatShortDate(row.event.date)}
                  {time ? ` · ${time} 끝냄` : ""}
                </span>
                <span className="whitespace-nowrap">
                  <span className={`t-list-title tabular-nums ${measured ? "" : "text-ink-2"}`}>{durationText(row.duration)}</span>
                  <span className="t-caption ml-1.5">{measured ? "실측" : "근사"}</span>
                </span>
              </span>
              <span className="t-question-ko text-ink">{eventText(row.event)}</span>
            </li>
          );
          return head ? [head, item] : [item];
        })}
      </ul>
      <p className="t-caption px-4 pb-4">
        실측은 ▶ 운동 시작부터 마지막 기록까지(휴식 포함). 근사(&lsquo;약&rsquo;)는 세션 없이 기록한 날을 횟수·세트·기본 휴식 2분으로 어림한
        값이에요.
      </p>
    </details>
  );
}
