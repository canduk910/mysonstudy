/**
 * scripts/eval-market.ts — 🛒 스트릭 마켓 · 🗽 매일 영어회화 오프라인 점검(SPEC §28-10 · §28-11). 실호출 0 · 네트워크 0 · 저장소 쓰기 0.
 *
 * 카탈로그 계약 · 구독 결정(대상·일정 400 · 진행 중 409 · 완강 뒤 재구독 · 중단 규칙 · 재중단 멱등 · 완강 확정) · `marketProgress`
 * (시작일 경계 · 완강일 · 완강 뒤 미집계 · 중단일 경계 · 연속 · 자정 KST · known) · 과정 엔진(L 다섯 값 전부) · 판정 경계값 ·
 * 반입 zod 반례 · jpack 키 · 저장 계약(멱등 · 409 · 400 · days 서버 재계산 · 완강 확정) · 스트릭 통합(정적 — 실제 조립은 eval:streak) ·
 * 라우트 배선 · 화면 경계.
 *
 * ⚠️ 픽스처 문장은 모두 지어낸 영어다(교재 문장 아님 — 공개 저장소).
 */
import { readFileSync, existsSync } from "node:fs";
import Module, { createRequire } from "node:module";
import {
  MARKET_COURSE_IDS,
  MARKET_PEOPLE,
  STREAK_MARKET_CATALOG,
  STREAK_MARKET_PLANS,
  completedCountOf,
  decideFinalize,
  decideStop,
  decideSubscribe,
  inProgressOf,
  marketCanInherit,
  marketInheritFloor,
  marketInheritStart,
  marketCourseHref,
  marketDoneDaysBeforeStop,
  marketDoneWord,
  marketHubCardShown,
  marketProgress,
  marketStopCountsStopDay,
  normalizeStreakSubscription,
  subscriptionStatusKo,
  type MarketSubscriptionView,
  type StreakSubscriptionRecord,
} from "../lib/streak-market";
import { EN_TALK_TOTAL_DAYS, buildEnTalkShadowSteps, enTalkCheckSentences, enTalkDaysOf, enTalkPauseMs, enTalkPlan, enTalkSentencesOf, enTalkShadowSentences, enTalkTrackKey, nextEnTalkSession } from "../lib/en-talk-plan";
import { EN_TALK_CLOSE_ACCURACY, EN_TALK_PASS_ACCURACY, contentEnWords, enTalkVerdictOf, judgeEnTalkLine, normalizeEnWords } from "../lib/en-talk-judge";
import {
  EN_TALK_FORMAT,
  decideEnTalkImport,
  decideEnTalkSave,
  enTalkHash,
  enTalkImportFileSchema,
  enTalkSessionSaveSchema,
  normalizeEnTalkContentRecord,
  normalizeEnTalkSessionRecord,
  type EnTalkDay,
  type EnTalkImportFile,
  type EnTalkSessionRecord,
} from "../lib/en-talk-contract";
import { EN_TALK_KIND_LABEL, compareEnTalkTimeAsc, enTalkProgressDays, enTalkStreakLabel, isFullEnTalkSession } from "../lib/en-talk-streak";
import { JA_PACK_KEY_RE, buildJaPack, readJaPackIndex } from "../lib/ja-audio-pack";
import { personOfPath } from "../lib/person-area";
import { phraseHelperModeForPath } from "../lib/phrase-helper-scope";
import { isExamScreenPath } from "../lib/exam-screen";

// 네트워크 차단 — 이 eval은 오프라인 전용이다
globalThis.fetch = (() => {
  throw new Error("eval:market는 네트워크를 쓰지 않는다");
}) as typeof fetch;

interface CheckResult { area: string; check: string; pass: boolean; detail: string }
const results: CheckResult[] = [];
const add = (area: string, check: string, pass: boolean, detail = "") => results.push({ area, check, pass, detail });
const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf-8");
const safe = <T>(f: () => T): T | "THREW" => {
  try {
    return f();
  } catch {
    return "THREW";
  }
};

// ---------------------------------------------------------------------------
// 지어낸 픽스처
// ---------------------------------------------------------------------------

const TODAY = "2026-12-10";
const iso = (d: string, h = 3) => `${d}T${String(h).padStart(2, "0")}:00:00.000Z`; // h<15 → KST 같은 날
function sub(o: Partial<StreakSubscriptionRecord> = {}): StreakSubscriptionRecord {
  return { id: "s1", person: "appa", courseId: "workout", planDays: 30, startDay: "2026-12-01", status: "active", createdAt: iso("2026-12-01"), stoppedAt: null, completedOn: null, doneDays: null, ...o };
}
function daysFrom(start: string, n: number, skip: string[] = []): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  while (out.length < n) {
    const s = d.toISOString().slice(0, 10);
    if (!skip.includes(s)) out.push(s);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
const clip = (day: number, a: number, b: number) => ({ track: enTalkTrackKey(day), startMs: a, endMs: b });
function fakeDay(day: number): EnTalkDay {
  return {
    day,
    title: `Pattern ${day}: I'm about to ~`,
    key: { en: "I'm about to leave the office.", ko: "막 사무실을 나서려던 참이에요.", clip: clip(day, 1000, 3000) },
    sections: [
      {
        kind: "model",
        items: [
          { no: 1, lines: [{ en: "I'm about to call my sister.", ko: "막 언니에게 전화하려던 참이에요.", speaker: null, clip: clip(day, 4000, 6000) }] },
          { no: 2, lines: [{ en: "We're about to start the movie.", ko: "막 영화를 시작하려던 참이에요.", speaker: null, clip: clip(day, 7000, 9000) }] },
          { no: 3, lines: [{ en: "She was about to answer.", ko: "그녀가 막 대답하려던 참이었어요.", speaker: null, clip: null }] },
        ],
      },
      {
        kind: "talk",
        items: [
          {
            no: 1,
            lines: [
              { en: "Are you heading out?", ko: "나가는 거예요?", speaker: "A", clip: clip(day, 10000, 11500) },
              { en: "Yes, I'm about to leave.", ko: "네, 막 나가려던 참이에요.", speaker: "B", clip: clip(day, 12000, 14000) },
            ],
          },
        ],
      },
    ],
  };
}
function file(days: EnTalkDay[]): EnTalkImportFile {
  return { format: EN_TALK_FORMAT, days };
}
function rec(o: Partial<EnTalkSessionRecord> = {}): EnTalkSessionRecord {
  return {
    id: "r1",
    person: "appa",
    subscriptionId: "t1",
    n: 1,
    days: [1],
    replay: false,
    startedAt: iso(TODAY),
    finishedAt: iso(TODAY, 4),
    steps: [
      { key: "key", done: true },
      { key: "listen", done: true },
      { key: "shadow", done: false },
      { key: "check", done: false },
    ],
    checks: [],
    ...o,
  };
}
const talkSub = (o: Partial<StreakSubscriptionRecord> = {}) => sub({ id: "t1", courseId: "en-talk", planDays: 30, startDay: "2026-12-01", ...o });

// ---------------------------------------------------------------------------
// 1. 카탈로그 계약
// ---------------------------------------------------------------------------
{
  const A = "카탈로그";
  const ids = STREAK_MARKET_CATALOG.map((c) => c.id);
  add(A, "코스 id = MARKET_COURSE_IDS(순서·중복 없음)", JSON.stringify(ids) === JSON.stringify(MARKET_COURSE_IDS) && new Set(ids).size === ids.length, ids.join());
  add(A, "일정 ⊂ STREAK_MARKET_PLANS · 기본값 ∈ 일정", STREAK_MARKET_CATALOG.every((c) => c.plans.length > 0 && c.plans.every((p) => (STREAK_MARKET_PLANS as readonly number[]).includes(p)) && c.plans.includes(c.defaultPlan)));
  add(A, "대상 ⊂ 가족 셋 · 비지 않음", STREAK_MARKET_CATALOG.every((c) => c.persons.length > 0 && c.persons.every((p) => MARKET_PEOPLE.includes(p))));
  const en = STREAK_MARKET_CATALOG.find((c) => c.id === "en-talk")!;
  add(A, "영어회화 = 셋 모두 · 기본 90일 · 일정 30·60·90·120·200", en.persons.length === 3 && en.defaultPlan === 90 && JSON.stringify(en.plans) === "[30,60,90,120,200]");
  // 사람별 기록 P1·P2(SPEC §29-4·§29-8 2·9·§29-9 7) — 오늘의 일본어·생활영어·운동(P1)·은우 영어(P2)는 셋 모두
  add(A, "래퍼 대상 — 일본어·생활영어·운동(P1) · 은우 영어(P2)도 셋 모두 · 이름 📗 영어 단어장·자유대화", ["ja-daily", "workout", "mom-english", "eunwoo-english"].every((c) => STREAK_MARKET_CATALOG.find((y) => y.id === c)!.persons.length === 3) && (() => {
    const k = STREAK_MARKET_CATALOG.find((y) => y.id === "eunwoo-english")!;
    return `${k.emoji} ${k.nameKo}` === "📗 영어 단어장·자유대화";
  })());
  add(A, "코스 이름에서 사람을 뺀다(§29-4)", STREAK_MARKET_CATALOG.every((c) => !/아빠|엄마|은우/.test(c.nameKo)), STREAK_MARKET_CATALOG.map((c) => c.nameKo).join(" / "));
  add(A, "코스 화면 — 영어회화·사람별 래퍼는 그 사람 허브 아래(§29-2) · 은우 영어는 은우면 기존 영역, 엄마·아빠는 /{사람}/english(P2)", marketCourseHref("en-talk", "mama") === "/mama/en-talk" && marketCourseHref("en-talk", "eunwoo") === "/eunwoo/en-talk" && marketCourseHref("ja-daily", "appa") === "/appa/japanese/daily" && marketCourseHref("ja-daily", "mama") === "/mama/japanese/daily" && marketCourseHref("workout", "appa") === "/appa/workout" && marketCourseHref("workout", "eunwoo") === "/eunwoo/workout" && marketCourseHref("mom-english", "mama") === "/mama/mom" && marketCourseHref("mom-english", "appa") === "/appa/mom" && marketCourseHref("eunwoo-english", "eunwoo") === "/english" && marketCourseHref("eunwoo-english", "mama") === "/mama/english" && marketCourseHref("eunwoo-english", "appa") === "/appa/english");
  add(A, "이름(§28-11 9) — 영어회화 🏅 완강 · 래퍼 🎯 목표 달성", marketDoneWord("en-talk").word === "완강" && marketDoneWord("en-talk").emoji === "🏅" && MARKET_COURSE_IDS.filter((c) => c !== "en-talk").every((c) => marketDoneWord(c).word === "목표 달성" && marketDoneWord(c).emoji === "🎯"));
}

// ---------------------------------------------------------------------------
// 2. 구독 결정
// ---------------------------------------------------------------------------
{
  const A = "구독 결정";
  const ctx = { todayKst: TODAY, nowIso: iso(TODAY), newId: "new1" };
  const ok = decideSubscribe({ person: "appa", courseId: "en-talk", planDays: 90 }, [], ctx);
  add(A, "정상 → active · startDay = KST 오늘 · 확정 칸 비움", ok.kind === "ok" && ok.record.startDay === TODAY && ok.record.status === "active" && ok.record.doneDays === null && ok.record.completedOn === null && ok.record.id === "new1");
  add(A, "엄마의 은우 영어(P2)·엄마의 운동(P1)은 이제 대상(§29-4·§29-9 7)", decideSubscribe({ person: "mama", courseId: "eunwoo-english", planDays: 30 }, [], ctx).kind === "ok" && decideSubscribe({ person: "appa", courseId: "eunwoo-english", planDays: 30 }, [], ctx).kind === "ok" && decideSubscribe({ person: "mama", courseId: "workout", planDays: 30 }, [], ctx).kind === "ok");
  add(A, "일정 아님(일본어 120일) 400", decideSubscribe({ person: "appa", courseId: "ja-daily", planDays: 120 }, [], ctx).kind === "invalid");
  add(A, "카탈로그 밖 일정(45일) 400", decideSubscribe({ person: "appa", courseId: "en-talk", planDays: 45 }, [], ctx).kind === "invalid");
  const live = sub({ courseId: "en-talk", id: "old" });
  const dup = decideSubscribe({ person: "appa", courseId: "en-talk", planDays: 30 }, [live], ctx);
  add(A, "같은 사람·코스 active 문서 → 409 already_active(기존 id)", dup.kind === "already_active" && dup.existing.id === "old");
  add(A, "다른 사람의 같은 코스는 막지 않는다", decideSubscribe({ person: "mama", courseId: "en-talk", planDays: 30 }, [live], ctx).kind === "ok");
  add(A, "완강 확정·중단 문서 뒤 재구독 → 새 구독", decideSubscribe({ person: "appa", courseId: "en-talk", planDays: 30 }, [sub({ courseId: "en-talk", status: "completed", completedOn: "2026-12-05", doneDays: 30 }), sub({ id: "x", courseId: "en-talk", status: "stopped", stoppedAt: iso("2026-12-02") })], ctx).kind === "ok");
  // §28-12 기존 기록 이어받기
  {
    const kept = ["2026-11-20", "2026-11-21", "2026-11-25", "2026-12-03", "2026-12-10", "2026-12-11"];
    const inh = decideSubscribe({ person: "appa", courseId: "workout", planDays: 30, inherit: true }, [], { ...ctx, keptDays: kept });
    add(A, "이어받기 → startDay = 첫 한 날(오늘 뒤 날짜는 무시)", inh.kind === "ok" && inh.record.startDay === "2026-11-20" && inh.record.status === "active");
    const st = marketInheritStart("appa", "workout", [], kept, TODAY);
    add(A, "미리보기 = 오늘까지 한 날 수", st?.startDay === "2026-11-20" && st.days === 5, JSON.stringify(st));
    add(A, "이어받을 날이 없으면 오늘부터(미리보기 null)", (() => {
      const d = decideSubscribe({ person: "appa", courseId: "ja-daily", planDays: 90, inherit: true }, [], { ...ctx, keptDays: [] });
      return d.kind === "ok" && d.record.startDay === TODAY && marketInheritStart("appa", "ja-daily", [], [], TODAY) === null;
    })());
    add(A, "기록을 모르면(null·없음) 이어받기 400 — 오늘로 조용히 바꾸지 않는다", decideSubscribe({ person: "appa", courseId: "workout", planDays: 30, inherit: true }, [], { ...ctx, keptDays: null }).kind === "invalid" && decideSubscribe({ person: "appa", courseId: "workout", planDays: 30, inherit: true }, [], ctx).kind === "invalid");
    add(A, "영어회화는 이어받기 없음(400 · 미리보기 null)", !marketCanInherit("en-talk") && decideSubscribe({ person: "appa", courseId: "en-talk", planDays: 90, inherit: true }, [], { ...ctx, keptDays: kept }).kind === "invalid" && marketInheritStart("appa", "en-talk", [], kept, TODAY) === null && MARKET_COURSE_IDS.filter((c) => c !== "en-talk").every(marketCanInherit));
    add(A, "이어받기 아니면 keptDays가 있어도 오늘부터", (() => {
      const d = decideSubscribe({ person: "appa", courseId: "workout", planDays: 30 }, [], { ...ctx, keptDays: kept });
      return d.kind === "ok" && d.record.startDay === TODAY;
    })());
    const done = sub({ id: "c1", startDay: "2026-11-01", status: "completed", completedOn: "2026-11-21", doneDays: 30 });
    const stop = sub({ id: "p1", startDay: "2026-11-22", status: "stopped", stoppedAt: iso("2026-12-03") });
    add(A, "두 번 승계 금지 — 완강 구독 뒤는 완강일 다음 날부터", marketInheritFloor("appa", "workout", [done]) === "2026-11-22" && marketInheritStart("appa", "workout", [done], kept, TODAY)?.startDay === "2026-11-25");
    add(A, "중단 구독 뒤는 중단한 날부터(래퍼는 중단한 날을 세지 않았다)", marketInheritStart("appa", "workout", [done, stop], kept, TODAY)?.startDay === "2026-12-03" && marketInheritStart("appa", "workout", [done, stop], kept, TODAY)?.days === 2);
    add(A, "확정 doneDays 0인 중단 구독(오늘 구독·오늘 중단)은 바닥이 아니다", marketInheritStart("appa", "workout", [sub({ id: "z", startDay: TODAY, status: "stopped", stoppedAt: iso(TODAY), doneDays: 0 })], kept, TODAY)?.startDay === "2026-11-20");
    add(A, "중단 뒤 기록이 사라져도 확정 doneDays>0이면 바닥 유지(남은 기록으로 다시 판정 안 함)", marketInheritStart("appa", "workout", [sub({ id: "y", startDay: "2026-11-01", status: "stopped", stoppedAt: iso("2026-12-03"), doneDays: 3 })], ["2026-11-02", "2026-12-04"], TODAY)?.startDay === "2026-12-04");
    add(A, "doneDays 모르는(null) 중단 구독은 바닥으로 둔다", marketInheritFloor("appa", "workout", [sub({ id: "q", status: "stopped", stoppedAt: iso("2026-12-03"), doneDays: null })]) === "2026-12-03");
    add(A, "다른 사람·다른 코스·진행 중 구독은 바닥이 아니다", marketInheritFloor("appa", "workout", [sub({ person: "mama", status: "completed", completedOn: "2026-12-09" }), sub({ courseId: "ja-daily", status: "completed", completedOn: "2026-12-09" }), sub()]) === null);
    add(A, "완강일 없는 깨진 완강 문서 → 이어받지 않는다(보수적)", marketInheritStart("appa", "workout", [sub({ status: "completed", completedOn: null })], kept, TODAY) === null);
    const dupInh = decideSubscribe({ person: "appa", courseId: "workout", planDays: 30, inherit: true }, [sub({ id: "live" })], { ...ctx, keptDays: null });
    add(A, "진행 중이면 이어받기여도 409가 먼저(기록 모름과 무관)", dupInh.kind === "already_active" && dupInh.existing.id === "live");
  }
  // 409 판정은 구독 문서만 본다 — 기록(keptDays)은 이어받기 시작일에만 쓴다(§28-11 1 · §28-12)
  add(A, "409 판정 입력 = 구독 문서만(기록은 ctx의 선택 칸 — 시작일에만)", decideSubscribe.length === 3 && decideStop.length === 2 && decideFinalize.length === 2);

  const stopped = decideStop(sub(), { nowIso: iso(TODAY), doneDays: 7 });
  add(A, "중단 → stopped · stoppedAt · doneDays 고정", stopped.kind === "ok" && stopped.record.status === "stopped" && stopped.record.stoppedAt === iso(TODAY) && stopped.record.doneDays === 7);
  add(A, "중단 doneDays는 [0, planDays]로 자른다 · 모르면 null(0 단정 금지)", (() => {
    const a = decideStop(sub(), { nowIso: iso(TODAY), doneDays: 99 });
    const b = decideStop(sub(), { nowIso: iso(TODAY), doneDays: null });
    return a.kind === "ok" && a.record.doneDays === 30 && b.kind === "ok" && b.record.doneDays === null;
  })());
  const again = decideStop(sub({ status: "stopped", stoppedAt: iso("2026-12-05"), doneDays: 3 }), { nowIso: iso(TODAY), doneDays: 9 });
  add(A, "재중단 = 멱등(같은 문서 — 시각·값 그대로)", again.kind === "already_stopped" && again.record.stoppedAt === iso("2026-12-05") && again.record.doneDays === 3);
  add(A, "완강 확정 문서 중단 → 409 completed", decideStop(sub({ status: "completed", completedOn: "2026-12-08", doneDays: 30 }), { nowIso: iso(TODAY), doneDays: 1 }).kind === "completed");
  add(A, "없는 구독 중단 → 404", decideStop(null, { nowIso: iso(TODAY), doneDays: 1 }).kind === "not_found");
  const fin = decideFinalize(sub(), "2026-12-09");
  add(A, "완강 확정 → completed · completedOn · doneDays = planDays", fin.kind === "ok" && fin.record.status === "completed" && fin.record.completedOn === "2026-12-09" && fin.record.doneDays === 30);
  add(A, "이미 확정·중단된 문서는 다시 쓰지 않는다(noop)", decideFinalize(sub({ status: "completed", completedOn: "2026-12-05", doneDays: 30 }), "2026-12-09").kind === "noop" && decideFinalize(sub({ status: "stopped" }), "2026-12-09").kind === "noop" && decideFinalize(sub(), "bad").kind === "noop");
  add(A, "정규화 — 깨진 레코드 버림 · 모든 필드 채움(undefined 없음) · active의 doneDays는 null", (() => {
    const n1 = normalizeStreakSubscription({ id: "a", person: "appa", courseId: "workout", planDays: 30, startDay: "2026-12-01" });
    const bad = [normalizeStreakSubscription({ id: "a", person: "x", courseId: "workout", planDays: 30, startDay: "2026-12-01" }), normalizeStreakSubscription({ id: "a", person: "appa", courseId: "nope", planDays: 30, startDay: "2026-12-01" }), normalizeStreakSubscription({ id: "a", person: "appa", courseId: "workout", planDays: 30, startDay: "12/01" })];
    return !!n1 && Object.values(n1).every((v) => v !== undefined) && n1.status === "active" && n1.doneDays === null && n1.stoppedAt === null && bad.every((b) => b === null);
  })());
}

// ---------------------------------------------------------------------------
// 3. marketProgress
// ---------------------------------------------------------------------------
{
  const A = "진도";
  const s = sub({ planDays: 5, startDay: "2026-12-03" });
  const p0 = marketProgress(s, ["2026-12-02", "2026-12-03"], TODAY);
  add(A, "시작일 경계 — 시작 전날은 안 센다 · 시작일은 센다", p0.doneDays === 1 && p0.known, JSON.stringify(p0));
  const p1 = marketProgress(s, ["2026-12-03", "2026-12-04", "2026-12-06", "2026-12-07", "2026-12-09", "2026-12-10"], TODAY);
  add(A, "planDays째 한 날 = 완강일 · 그 뒤 날은 세지 않는다(doneDays = planDays)", p1.status === "completed" && p1.completedOn === "2026-12-09" && p1.doneDays === 5 && p1.lastDay === "2026-12-09", JSON.stringify(p1));
  add(A, "진도는 달력이 아니라 한 날 수(쉰 날은 늦어질 뿐)", marketProgress(s, ["2026-12-03", "2026-12-08"], TODAY).doneDays === 2);
  add(A, "오늘 이후(미래) 날짜는 안 센다", marketProgress(s, ["2026-12-03", "2026-12-11"], TODAY).doneDays === 1);
  const run = marketProgress(sub({ planDays: 30, startDay: "2026-12-01" }), ["2026-12-05", "2026-12-07", "2026-12-08", "2026-12-09"], TODAY);
  add(A, "연속 — 어제에서 끝나는 날도 이어진다(오늘 아직)", run.currentRun === 3 && run.doneToday === false, JSON.stringify(run));
  const run2 = marketProgress(sub({ planDays: 30, startDay: "2026-12-01" }), ["2026-12-07"], TODAY);
  add(A, "연속 — 그저께에서 끊겼으면 0", run2.currentRun === 0);
  add(A, "모름(null) → known:false · 숫자 null(0 단정 금지)", (() => {
    const u = marketProgress(sub(), null, TODAY);
    return !u.known && u.doneDays === null && u.currentRun === null && u.doneToday === null;
  })());
  const done = sub({ status: "completed", completedOn: "2026-12-06", doneDays: 30 });
  const pd = marketProgress(done, null, TODAY);
  add(A, "완강 확정 문서 = 확정값(기록을 못 읽어도 known:true · 뒤늦은 변화 무시)", pd.known && pd.status === "completed" && pd.doneDays === 30 && pd.completedOn === "2026-12-06" && marketProgress(done, [], TODAY).doneDays === 30);
  const st = sub({ status: "stopped", stoppedAt: "2026-12-07T16:30:00.000Z", doneDays: 4 }); // KST 12-08 01:30
  const ps = marketProgress(st, ["2026-12-01", "2026-12-02", "2026-12-07", "2026-12-08", "2026-12-09"], TODAY);
  add(A, "중단 문서 = 확정 doneDays · 마지막 날은 중단일(KST) 전날까지", ps.status === "stopped" && ps.doneDays === 4 && ps.lastDay === "2026-12-07" && ps.currentRun === 0, JSON.stringify(ps));
  add(A, "중단 doneDays 파생 = stoppedAt KST 날짜의 전날까지(§28-11 3 — 그날은 안 센다)", marketDoneDaysBeforeStop(sub(), ["2026-12-01", "2026-12-07", "2026-12-08"], "2026-12-08") === 2 && marketDoneDaysBeforeStop(sub(), null, "2026-12-08") === null);
  // 자정 KST — 12-09T15:30Z는 KST 12-10 00:30(오늘). 진도 입력은 KST 날짜 문자열(스트릭 조립이 만든다)이라 여기선 경계 문자열만 본다
  add(A, "자정 KST — 입력은 KST 날짜(오늘 00:30 KST 기록은 오늘)", marketProgress(sub({ startDay: TODAY }), [TODAY], TODAY).doneToday === true);
  // 목록 칸 글 — 모름이면 막대 없이 "기록을 다 읽지 못했어요", 중단 doneDays null이면 ?
  const view = (o: Partial<StreakSubscriptionRecord>, days: string[] | null): MarketSubscriptionView => {
    const r = sub(o);
    return { ...r, progress: marketProgress(r, days, TODAY) };
  };
  add(A, "칸 글 — 진행 🔥 n/N · 모름 · 🏅/🎯 날짜 · ⏸ 중단(모르면 ?)", subscriptionStatusKo(view({}, ["2026-12-02"])) === "🔥 1/30일" && subscriptionStatusKo(view({}, null)) === "기록을 다 읽지 못했어요" && subscriptionStatusKo(view({ courseId: "en-talk", status: "completed", completedOn: "2026-12-06", doneDays: 30 }, null)) === "🏅 완강 · 12월 6일" && subscriptionStatusKo(view({ status: "completed", completedOn: "2026-12-06", doneDays: 30 }, null)) === "🎯 목표 달성 · 12월 6일" && subscriptionStatusKo(view({ status: "stopped", stoppedAt: iso("2026-12-05"), doneDays: null }, null)) === "⏸ 중단 · ?/30일");
  const subs = [view({ id: "a", courseId: "en-talk", status: "completed", completedOn: "2026-12-06", doneDays: 30 }, null), view({ id: "b", courseId: "workout", status: "completed", completedOn: "2026-12-06", doneDays: 30 }, null), view({ id: "c", courseId: "ja-daily", planDays: 30 }, null)];
  const t = completedCountOf(subs, "appa");
  add(A, "사람별 합계 — 🏅 완강(영어회화)·🎯 달성(래퍼) 따로 · 모르는 진행 중이 있으면 unknown(?)", t.done === 1 && t.goal === 1 && t.unknown && !completedCountOf(subs.slice(0, 2), "appa").unknown);
  // 허브 과목 카드(SPEC §28-3, 2026-12-12) — 다른 가족 코스 카드는 그 사람 최신 구독이 진행 중·완강일 때만
  const hub = (list: MarketSubscriptionView[]) => ({ subscriptions: list });
  const oldDone = view({ id: "h1", person: "mama", courseId: "workout", status: "completed", completedOn: "2026-12-06", doneDays: 30, createdAt: iso("2026-11-01") }, null);
  const newStop = view({ id: "h2", person: "mama", courseId: "workout", status: "stopped", stoppedAt: iso("2026-12-08"), doneDays: 2, createdAt: iso("2026-12-07") }, null);
  add(A, "허브 카드 — 구독 없음 숨김 · 진행 중·완강 보임", !marketHubCardShown(hub([]), "mama", "workout") && marketHubCardShown(hub([view({ person: "mama" }, [])]), "mama", "workout") && marketHubCardShown(hub([oldDone]), "mama", "workout"));
  add(A, "허브 카드 — 최신이 중단이면 숨김(예전 완강이 있어도) · 다른 사람·코스 구독은 무관", !marketHubCardShown(hub([oldDone, newStop]), "mama", "workout") && !marketHubCardShown(hub([view({ person: "appa" }, [])]), "mama", "workout") && !marketHubCardShown(hub([view({ person: "mama", courseId: "ja-daily" }, [])]), "mama", "workout"));
  add(A, "허브 카드 — 읽는 중(undefined) 숨김 · 못 읽음(null) 보임(길을 막지 않는다)", !marketHubCardShown(undefined, "mama", "workout") && marketHubCardShown(null, "mama", "workout"));
  add(A, "진행 중 = active이고 완강 전(파생 완강이면 진행 중 아님)", inProgressOf([view({ planDays: 2 }, ["2026-12-02", "2026-12-03"])], "appa", "workout") === null && inProgressOf([view({}, ["2026-12-02"])], "appa", "workout") !== null);
}

// ---------------------------------------------------------------------------
// 4. 과정 엔진
// ---------------------------------------------------------------------------
{
  const A = "과정 엔진";
  for (const L of [30, 60, 90, 120, 200]) {
    const plan = enTalkPlan(L);
    const firsts: number[] = [];
    const learned = new Set<number>();
    let reviewOk = true;
    plan.forEach((s) => {
      if (s.review) {
        if (!s.days.every((d) => learned.has(d))) reviewOk = false;
      } else
        for (const d of s.days) {
          if (!learned.has(d)) firsts.push(d);
          learned.add(d);
        }
    });
    const reviews = plan.filter((s) => s.review).length;
    const sorted = [...firsts].sort((a, b) => a - b);
    add(
      A,
      `L=${L}: 회차 수 = L · 일차 1..100이 정확히 한 번씩 처음 배워짐 · 복습 회차 = max(0, L−100) · 1회차는 학습 · 복습 대상은 이미 배운 일차 · 빈 회차 없음`,
      plan.length === L &&
        firsts.length === EN_TALK_TOTAL_DAYS &&
        sorted.every((d, i) => d === i + 1) &&
        reviews === Math.max(0, L - 100) &&
        !plan[0].review &&
        plan[0].days[0] === 1 &&
        reviewOk &&
        plan.every((s) => s.days.length >= 1) &&
        plan.every((s, i) => s.n === i + 1),
      `복습 ${reviews} · 처음 ${firsts.length}`,
    );
  }
  add(A, "L ≤ 100은 floor 범위(90일: 2일치 회차 10개)", enTalkPlan(90).filter((s) => s.days.length === 2).length === 10 && enTalkPlan(30).every((s) => s.days.length === 3 || s.days.length === 4));
  add(A, "잘못된 L은 RangeError · enTalkDaysOf 범위 밖 null", safe(() => enTalkPlan(0)) === "THREW" && safe(() => enTalkPlan(1.5)) === "THREW" && enTalkDaysOf(30, 31) === null && enTalkDaysOf(30, 0) === null);
  add(A, "결정적 — 두 번 불러도 같다", JSON.stringify(enTalkPlan(200)) === JSON.stringify(enTalkPlan(200)));
  const n0 = nextEnTalkSession({ planDays: 30, progress: [], today: TODAY });
  const n1 = nextEnTalkSession({ planDays: 30, progress: [{ n: 1, startedAt: iso(TODAY) }], today: TODAY });
  const n2 = nextEnTalkSession({ planDays: 30, progress: [{ n: 1, startedAt: iso("2026-12-09") }], today: TODAY });
  const nd = nextEnTalkSession({ planDays: 2, progress: [{ n: 1, startedAt: iso("2026-12-08") }, { n: 2, startedAt: iso("2026-12-09") }], today: TODAY });
  add(A, "하루 한 회차 — 다음 = 끝낸 수 + 1 · 오늘 끝냈으면 내일 · 어제 끝냈으면 오늘 열림 · L회차 끝 = 완강", n0.nextN === 1 && n0.openToday && n1.nextN === 2 && !n1.openToday && n1.doneTodayN === 1 && n2.nextN === 2 && n2.openToday && nd.courseDone && nd.nextN === null);
  add(A, "KST 자정 — 12-09T15:30Z(KST 12-10)는 오늘 끝낸 회차", nextEnTalkSession({ planDays: 30, progress: [{ n: 1, startedAt: "2026-12-09T15:30:00.000Z" }], today: TODAY }).doneTodayN === 1);
  const days = [fakeDay(5), fakeDay(6)];
  const checks = enTalkCheckSentences(days);
  add(A, "🎤 체크 문장 ≤ 3 — 날마다 핵심 문장 먼저, 남은 자리는 첫날 모델 예문", checks.length === 3 && checks[0].key === "d5-key" && checks[1].key === "d6-key" && checks[2].key === "d5-model-1-0" && enTalkCheckSentences([fakeDay(1)]).map((s) => s.key).join() === "d1-key,d1-model-1-0,d1-model-2-0");
  add(A, "따라 말하기 범위 — 기본 = 핵심 + 모델 예문 · 전체 = 스몰토크까지", enTalkShadowSentences([fakeDay(1)], "basic").length === 4 && enTalkShadowSentences([fakeDay(1)], "all").length === 6);
  const steps = buildEnTalkShadowSteps(enTalkSentencesOf(fakeDay(1)).slice(0, 2), 5);
  add(A, "따라 말하기 단계 — 문장마다 한국어 1 → 영어 N(기본 5) · 쉼 = 구간 × 1.2", steps.length === 12 && steps[0].kind === "ko" && steps.slice(1, 6).every((s) => s.kind === "en" && s.pauseMs === 2400) && enTalkPauseMs(null, "one two three four five") === Math.round(2250 * 1.2) && enTalkPauseMs(null, "hi") === 1800);
}

// ---------------------------------------------------------------------------
// 5. 판정
// ---------------------------------------------------------------------------
{
  const A = "판정";
  add(A, "기준 — ≥0.8 맞음 · ≥0.5 아깝다 · 그 밖 다시(경계값 포함)", EN_TALK_PASS_ACCURACY === 0.8 && EN_TALK_CLOSE_ACCURACY === 0.5 && enTalkVerdictOf(0.8) === "pass" && enTalkVerdictOf(0.799) === "close" && enTalkVerdictOf(0.5) === "close" && enTalkVerdictOf(0.499) === "retry");
  add(A, "대소문자·구두점·축약형 무시", judgeEnTalkLine("I'm about to leave the office.", "i am about to leave the office").accuracy === 1 && judgeEnTalkLine("We can't stop now!", "We cannot stop now").accuracy === 1 && judgeEnTalkLine("Don't worry.", "do not worry").accuracy === 1);
  add(A, "굽은 따옴표 → ' · 's는 대명사만 is(소유격은 뗀다)", normalizeEnWords("It’s Tom’s bag").join(" ") === "it is tom bag");
  add(A, "숫자 0~20 → 낱말 · 관사·군말 제외", normalizeEnWords("I have 3 cats").join(" ") === "i have three cats" && contentEnWords("Um, the cat sat").join(" ") === "cat sat");
  const half = judgeEnTalkLine("one two three four", "one two");
  add(A, "LCS 일치율 = LCS ÷ 기대 낱말 수(4개 중 2 → 0.5 아깝다)", half.accuracy === 0.5 && half.verdict === "close" && half.words.map((w) => w.ok).join() === "true,true,false,false");
  add(A, "순서가 바뀌면 일치율이 떨어진다(LCS)", judgeEnTalkLine("one two three four five", "five four three two one").accuracy === 0.2);
  add(A, "받아쓰기 비면 0 다시 · 기대 낱말이 군말뿐이면 말했으면 맞음", judgeEnTalkLine("I like it.", "").verdict === "retry" && judgeEnTalkLine("Um.", "yes").verdict === "pass");
  add(A, "판정은 순수 — 런타임 import 0", !/^import\s(?!type)/m.test(src("../lib/en-talk-judge.ts")));
}

// ---------------------------------------------------------------------------
// 6. 반입 zod 반례 · 해시 · jpack 키
// ---------------------------------------------------------------------------
{
  const A = "반입";
  const good = file([fakeDay(1), fakeDay(2)]);
  add(A, "지어낸 정상 파일 통과", enTalkImportFileSchema.safeParse(good).success);
  const bad = (label: string, mut: (f: EnTalkImportFile) => unknown) => {
    const f = JSON.parse(JSON.stringify(good)) as EnTalkImportFile;
    const r = enTalkImportFileSchema.safeParse(mut(f) ?? f);
    add(A, `반례 거부 — ${label}`, !r.success);
  };
  bad("형식 이름 틀림", (f) => ({ ...f, format: "en-talk/v0" }));
  bad("일차 중복", (f) => ({ ...f, days: [f.days[0], f.days[0]] }));
  bad("빈 영어 문장", (f) => void (f.days[0].sections[0].items[0].lines[0].en = "   "));
  bad("빈 한국어 해석", (f) => void (f.days[0].key.ko = ""));
  bad("구간 역전(startMs ≥ endMs)", (f) => void (f.days[0].key.clip = clip(1, 3000, 3000)));
  bad("남의 날 트랙", (f) => void (f.days[0].key.clip = clip(2, 0, 100)));
  bad("트랙 키 형식 틀림", (f) => void (f.days[0].key.clip = { track: "d001", startMs: 0, endMs: 10 }));
  bad("일차 101", (f) => void (f.days[0].day = 101));
  bad("섹션 종류 틀림", (f) => void ((f.days[0].sections[0] as { kind: string }).kind = "quiz"));
  bad("화자 C", (f) => void ((f.days[0].sections[1].items[0].lines[0] as { speaker: string }).speaker = "C"));
  bad("빈 일차 목록", (f) => ({ ...f, days: [] }));
  const ex = decideEnTalkImport(good, [], iso(TODAY));
  const again = decideEnTalkImport(good, ex.writes, iso(TODAY));
  const changed = file([{ ...fakeDay(1), title: "Pattern 1: changed" }]);
  const ch = decideEnTalkImport(changed, ex.writes, iso(TODAY));
  add(A, "일차별 upsert — 새로 추가 · 같은 해시 그대로(쓰기 0) · 바뀐 날만 고침 · 파일에 없는 날은 건드리지 않음", ex.result.added === 2 && again.result.unchanged === 2 && again.writes.length === 0 && ch.result.updated === 1 && ch.writes.length === 1 && ch.writes[0].id === "d1");
  add(A, "해시는 키 순서와 무관", enTalkHash({ a: 1, b: [1, 2] }) === enTalkHash({ b: [1, 2], a: 1 }) && enTalkHash({ a: 1 }) !== enTalkHash({ a: 2 }));
  add(A, "내용 정규화 — 깨진 문서 null · 정상은 모든 필드", normalizeEnTalkContentRecord({ day: 0 }) === null && Object.values(normalizeEnTalkContentRecord(ex.writes[0]) ?? { x: undefined }).every((v) => v !== undefined));
  const keys = Array.from({ length: 100 }, (_, i) => enTalkTrackKey(i + 1));
  add(A, "원음 트랙 키 en-talk-d001…d100 — jpack 키 규칙 통과 · 중복 없음", keys[0] === "en-talk-d001" && keys[99] === "en-talk-d100" && keys.every((k) => JA_PACK_KEY_RE.test(k)) && new Set(keys).size === 100);
}

// ---------------------------------------------------------------------------
// 10. 수정 루프 1(QA P3 · Codex P2/P3 · §28-11 11) — 행동 점검 위주
// ---------------------------------------------------------------------------
{
  const A = "수정 루프 1";
  const base = { sub: talkSub(), sameId: null, subSessions: [] as EnTalkSessionRecord[], nowIso: "2026-12-10T14:55:00.000Z" }; // KST 23:55
  const code = (r: EnTalkSessionRecord, o: Partial<typeof base> = {}) => {
    const d = decideEnTalkSave(r, { ...base, ...o });
    return d.kind === "invalid" ? d.code : d.kind;
  };
  // ① 기기 시계가 8분 빨라 KST 자정을 넘김 — 10분 여유 안이라도 회차 날짜가 서버 오늘을 넘으면 future_day
  add(A, "① 회차 날짜(KST) > 서버 KST 오늘 → 400 future_day(10분 여유 안이어도) · 같은 날 23:58은 ok", code(rec({ startedAt: "2026-12-10T15:03:00.000Z", finishedAt: "2026-12-10T15:20:00.000Z" })) === "future_day" && code(rec({ startedAt: "2026-12-10T14:58:00.000Z", finishedAt: "2026-12-10T15:20:00.000Z" })) === "ok");
  add(A, "① 마지막 회차가 내일 날짜로 완강 확정되지 않는다", (() => {
    const d1 = rec({ id: "a", n: 1, startedAt: iso("2026-12-09"), finishedAt: iso("2026-12-09", 4) });
    const d = decideEnTalkSave(rec({ n: 2, startedAt: "2026-12-10T15:03:00.000Z", finishedAt: "2026-12-10T15:20:00.000Z" }), { ...base, sub: talkSub({ planDays: 2 }), subSessions: [d1] });
    return d.kind === "invalid" && d.code === "future_day";
  })());
  // ② 프로토타입 키
  const ctor = safe(() => judgeEnTalkLine("The constructor is public.", "the constructor is public"));
  add(A, "② \"constructor\"·\"toString\" 낱말에 던지지 않는다(축약형·숫자 표 Object.hasOwn)", ctor !== "THREW" && ctor.accuracy === 1 && safe(() => normalizeEnWords("constructor toString valueOf __proto__ hasOwnProperty").join(" ")) === "constructor tostring valueof proto hasownproperty");
  // ③ 영어회화 중단은 중단일 당일까지
  add(A, "③ 중단 doneDays — 영어회화는 중단일 당일까지 셈 · 래퍼는 전날까지", marketStopCountsStopDay("en-talk") && !marketStopCountsStopDay("workout") && marketDoneDaysBeforeStop(talkSub(), ["2026-12-07", "2026-12-08"], "2026-12-08") === 2 && marketDoneDaysBeforeStop(sub(), ["2026-12-07", "2026-12-08"], "2026-12-08") === 1);
  add(A, "③ 중단된 영어회화 구독의 마지막 날 = 중단일 포함 · 래퍼는 전날까지", (() => {
    const stoppedAt = "2026-12-08T05:00:00.000Z"; // KST 12-08 14:00
    const t = marketProgress(talkSub({ status: "stopped", stoppedAt, doneDays: 2 }), ["2026-12-07", "2026-12-08"], TODAY);
    const w = marketProgress(sub({ status: "stopped", stoppedAt, doneDays: 1 }), ["2026-12-07", "2026-12-08"], TODAY);
    return t.lastDay === "2026-12-08" && w.lastDay === "2026-12-07";
  })());
  // ④ 같은 id 재전송 → 저장된 완강 결과
  const last = rec({ id: "z", n: 2, startedAt: iso(TODAY), finishedAt: iso(TODAY, 4) });
  const reused = (s: StreakSubscriptionRecord, r: EnTalkSessionRecord = last) => {
    const d = decideEnTalkSave(r, { ...base, nowIso: iso(TODAY, 5), sameId: r, sub: s });
    return d.kind === "reused" ? d.completed : "not-reused";
  };
  add(A, "④ 마지막 회차 재전송 → reused·completed:true(구독 완강·n=L·completedOn=그 날)", reused(talkSub({ planDays: 2, status: "completed", completedOn: TODAY, doneDays: 2 })) === true);
  add(A, "④ 중간 회차·완강 아님·다른 날 완강·replay 재전송 → completed:false", reused(talkSub({ planDays: 2 })) === false && reused(talkSub({ planDays: 3, status: "completed", completedOn: TODAY, doneDays: 3 })) === false && reused(talkSub({ planDays: 2, status: "completed", completedOn: "2026-12-11", doneDays: 2 })) === false && reused(talkSub({ planDays: 2, status: "completed", completedOn: TODAY, doneDays: 2 }), { ...last, replay: true }) === false);
  const route = src("../app/api/en-talk/sessions/route.ts");
  add(A, "④ 라우트 reused 응답이 결정의 completed를 그대로 싣는다", /completed: d\.completed/.test(route) && !/kind === "reused"[\s\S]{0,200}completed: false/.test(route));
  // ⑤ 중단 PATCH
  const patch = src("../app/api/market/subscriptions/[id]/route.ts");
  add(A, "⑤ 중단 PATCH — 완강 확정 결과(record.status === completed)를 보고서만 409", /const f = await store\.finalizeStreakSubscription\(/.test(patch) && /f\.record\?\.status === "completed"/.test(patch));
  // ⑥ 확정 쓰기 실패 → 보수 표시
  const unsure: MarketSubscriptionView = { ...talkSub({ planDays: 30 }), progress: { known: false, doneDays: 30, planDays: 30, completedOn: null, status: "active", currentRun: 3, lastDay: TODAY, doneToday: true } };
  add(A, "⑥ 확정 실패 뷰 — 상태 글 \"확인 중\" · 진행 중으로 남음(구독하기 아님) · 합계 unknown", subscriptionStatusKo(unsure) === "확인 중 · 30/30일" && inProgressOf([unsure], "appa", "en-talk")?.id === "t1" && completedCountOf([unsure], "appa").unknown === true && subscriptionStatusKo({ ...unsure, progress: { ...unsure.progress, doneDays: null } }) === "기록을 다 읽지 못했어요");
  // ⑦ 연속 — 건너뛰는 날
  const skip = new Set(["2026-12-08"]);
  const r1 = marketProgress(sub(), ["2026-12-07", "2026-12-09", TODAY], TODAY, skip);
  const r0 = marketProgress(sub(), ["2026-12-07", "2026-12-09", TODAY], TODAY);
  add(A, "⑦ 부상 휴식일(건너뛰는 날)은 연속을 끊지 않고 세지도 않는다", r1.currentRun === 3 && r1.doneDays === 3 && r0.currentRun === 2, `skip ${r1.currentRun}/${r1.doneDays} · none ${r0.currentRun}`);
  const r2 = marketProgress(sub(), ["2026-12-08", "2026-12-09"], TODAY, new Set([TODAY]));
  add(A, "⑦ 오늘이 부상 휴식이어도 어제까지의 연속이 살아 있다 · 건너뛰는 날만 있으면 0", r2.currentRun === 2 && marketProgress(sub(), [], TODAY, new Set([TODAY, "2026-12-09"])).currentRun === 0);
  // ⑧ 목표에 없는 내용 낱말이 많으면 맞음 → 아깝다
  const ex = judgeEnTalkLine("I like it.", "I like it because my brother bought me a red bicycle yesterday afternoon");
  add(A, "⑧ 목표 낱말을 다 말했어도 목표에 없는 내용 낱말이 목표 수보다 많으면 아깝다", ex.accuracy === 1 && ex.verdict === "close" && ex.extras.length > 3, `${ex.verdict} extras=${ex.extras.length}`);
  add(A, "⑧ 군말 한두 개 덧붙인 정답은 그대로 맞음", judgeEnTalkLine("I'm about to leave the office.", "um yes I'm about to leave the office now").verdict === "pass");
  // ⑨ 훅 — 세대 가드·공유
  const hook = src("../components/use-market.ts");
  add(A, "⑨ use-market — 세대 카운터로 늦은 옛 응답 버림 · inflight/last 공유 · 새로고침 리스너 하나", /let gen = 0/.test(hook) && /g === gen\)/.test(hook) && /inflight/.test(hook) && /SHARE_MS/.test(hook) && (hook.match(/addEventListener\(STREAK_REFRESH_EVENT/g) ?? []).length === 1);
  // ⑩ 자정 넘김
  const home = src("../components/en-talk-home.tsx");
  add(A, "⑩ 영어회화 홈 — 화면 복귀(visibilitychange·focus) 때 다시 읽어 다음 회차 잠금 재평가", /visibilitychange/.test(home) && /addEventListener\("focus"/.test(home) && /removeEventListener\("visibilitychange"/.test(home));
  // ⑪ Date 값 비교
  add(A, "⑪ 시각 비교 = Date 값(오프셋 섞여도) — +09:00 09시 < Z 01시", compareEnTalkTimeAsc("2026-12-10T09:00:00+09:00", "2026-12-10T01:00:00.000Z") < 0 && compareEnTalkTimeAsc("2026-12-10T01:00:00.000Z", "2026-12-10T09:00:00+09:00") > 0);
  add(A, "⑪ zod — finishedAt ≥ startedAt를 Date 값으로(오프셋 표기도 바르게)", enTalkSessionSaveSchema.safeParse(rec({ startedAt: "2026-12-10T12:00:00+09:00", finishedAt: "2026-12-10T03:30:00.000Z" })).success && !enTalkSessionSaveSchema.safeParse(rec({ startedAt: "2026-12-10T03:30:00.000Z", finishedAt: "2026-12-10T12:00:00+09:00" })).success);
  add(A, "⑪ 정렬 — 저장소 두 곳·스트릭·서버가 문자열 비교 대신 compareEnTalkTimeAsc", ["../lib/store.ts", "../lib/store-firestore.ts", "../lib/en-talk-server.ts"].every((f) => /compareEnTalkTimeAsc/.test(src(f))) && /compareEnTalkTimeAsc\(b\.startedAt, a\.startedAt\)/.test(src("../lib/en-talk-streak.ts")));
  // ⑫ 문구
  const mv = src("../components/market-view.tsx");
  add(A, "⑫ 문구 — \"한 날\"(지킨 날 아님) · 래퍼 카드 \"그 영역의 과정 완료와 다를 수 있어요\" · unknown 합계 \"?\"만 · \"Day n 회차는\"", /한 날/.test(mv) && !/지킨 날 수/.test(mv) && /그 영역의 과정 완료와 다를 수 있어요/.test(mv) && /t\.unknown \? "\?"/.test(mv) && /Day \$\{n\} 회차는 내일 열려요/.test(src("../lib/en-talk-server.ts")) && !/한 날 수|지킨 날 수/.test(src("../app/market/page.tsx").replace(/한 날 수/g, "")));
}

async function packCheck() {
  const A = "반입";
  const pack = buildJaPack([1, 2, 3].map((d) => ({ key: enTalkTrackKey(d), type: "audio/mp4" as const, bytes: new Uint8Array([d, d, d]) })));
  const r = await readJaPackIndex(new Blob([pack]));
  add(A, "jpack/1 파서 재사용 — 영어회화 트랙 키 묶음이 읽힌다", r.ok && r.value.map((e) => e.key).join() === "en-talk-d001,en-talk-d002,en-talk-d003", r.ok ? "" : r.messageKo);
  const store = src("../lib/en-talk-audio-store.ts");
  add(A, "원음 보관소 — 일본어와 다른 DB(eunwoo-en-talk-audio) · 같은 코드(createAudioTrackStore) · fetch 0", /EN_TALK_AUDIO_DB_NAME = "eunwoo-en-talk-audio"/.test(store) && /createAudioTrackStore\(EN_TALK_AUDIO_DB_NAME\)/.test(store) && !/fetch\(/.test(store) && /export function createAudioTrackStore/.test(src("../lib/ja-audio-store.ts")) && /"eunwoo-ja-audio"/.test(src("../lib/ja-audio-store.ts")));
}

// ---------------------------------------------------------------------------
// 7. 저장 계약
// ---------------------------------------------------------------------------
{
  const A = "저장 계약";
  const now = iso(TODAY, 5);
  const base = { sub: talkSub(), sameId: null, subSessions: [] as EnTalkSessionRecord[], nowIso: now };
  const ok = decideEnTalkSave(rec({ days: [99] }), base);
  add(A, "새 회차 1 → ok · days는 서버가 계획으로 다시 계산(클라이언트 [99] 무시)", ok.kind === "ok" && JSON.stringify(ok.record.days) === JSON.stringify(enTalkPlan(30)[0].days) && ok.finalize === null, ok.kind);
  const done1 = rec({ id: "a", n: 1, startedAt: iso("2026-12-09"), finishedAt: iso("2026-12-09", 4), days: enTalkPlan(30)[0].days });
  add(A, "같은 id·같은 본문 → reused(days 무시하고 비교)", decideEnTalkSave({ ...done1, days: [1] }, { ...base, sameId: done1 }).kind === "reused");
  add(A, "같은 id·다른 본문 → 409 id_conflict", decideEnTalkSave({ ...done1, checks: [{ sentenceKey: "d1-key", verdict: "pass", transcript: "x" }] }, { ...base, sameId: done1 }).kind === "conflict");
  add(A, "구독 없음 → 404", decideEnTalkSave(rec(), { ...base, sub: null }).kind === "not_found");
  const code = (r: EnTalkSessionRecord, o: Partial<typeof base> = {}) => {
    const d = decideEnTalkSave(r, { ...base, ...o });
    return d.kind === "invalid" ? d.code : d.kind;
  };
  add(A, "앞질러 저장(다음 회차 아님) → 400 out_of_order", code(rec({ n: 3 })) === "out_of_order" && code(rec({ n: 1 }), { subSessions: [done1] }) === "out_of_order");
  add(A, "오늘(startedAt KST) 이미 새 회차를 끝냈는데 또 새 회차 → 400 one_per_day", code(rec({ n: 2 }), { subSessions: [{ ...done1, startedAt: iso(TODAY, 1), finishedAt: iso(TODAY, 2) }] }) === "one_per_day");
  add(A, "어제 끝냈으면 오늘 새 회차 OK", code(rec({ n: 2 }), { subSessions: [done1] }) === "ok");
  add(A, "KST 자정 — 12-09T15:30Z 기록은 KST 12-10이라 오늘 두 번째 새 회차는 거부", code(rec({ n: 2 }), { subSessions: [{ ...done1, startedAt: "2026-12-09T15:30:00.000Z", finishedAt: "2026-12-09T15:40:00.000Z" }] }) === "one_per_day");
  add(A, "replay·안 끝낸 회차는 진도에 안 셈(다음은 여전히 1)", code(rec({ n: 1 }), { subSessions: [{ ...done1, replay: true }, { ...done1, id: "b", steps: done1.steps.map((s) => ({ ...s, done: false })) }] }) === "ok");
  add(A, "중단·완강 구독의 새 회차 → 400 not_active", code(rec(), { sub: talkSub({ status: "stopped", stoppedAt: iso("2026-12-05") }) }) === "not_active" && code(rec(), { sub: talkSub({ status: "completed", completedOn: "2026-12-05", doneDays: 30 }) }) === "not_active");
  add(A, "다시 하기는 끝낸 n만(중단 뒤에도) · 안 끝낸 n은 400 replay_not_done", code(rec({ n: 1, replay: true }), { subSessions: [done1], sub: talkSub({ status: "stopped", stoppedAt: iso("2026-12-09") }) }) === "ok" && code(rec({ n: 2, replay: true }), { subSessions: [done1] }) === "replay_not_done");
  add(A, "다른 사람·다른 코스 구독 → 400 wrong_subscription", code(rec({ person: "mama" })) === "wrong_subscription" && code(rec(), { sub: talkSub({ courseId: "workout" }) }) === "wrong_subscription");
  add(A, "구독 전에 시작 → before_start · 기기 시계 미래(같은 날 10분 넘게) → future · 날짜가 오늘을 넘으면 future_day", code(rec({ startedAt: iso("2026-11-30"), finishedAt: iso("2026-11-30", 4) })) === "before_start" && code(rec({ startedAt: iso(TODAY, 7), finishedAt: iso(TODAY, 8) })) === "future" && code(rec({ startedAt: iso("2026-12-11"), finishedAt: iso("2026-12-11", 4) })) === "future_day");
  const fin = decideEnTalkSave(rec({ n: 2 }), { ...base, sub: talkSub({ planDays: 2 }), subSessions: [done1] });
  add(A, "L회차를 채우면 같은 결정에서 구독 완강 확정(completedOn = 그 회차 KST 날짜)", fin.kind === "ok" && fin.finalize !== null && fin.finalize.status === "completed" && fin.finalize.completedOn === TODAY && fin.finalize.doneDays === 2);
  const zod = (o: unknown) => enTalkSessionSaveSchema.safeParse(o).success;
  add(A, "zod — 칸 넷 한 번씩 · 하나 이상 done · 체크 ≤ 3·키 중복 없음 · 문장 키 형식", zod(rec()) && !zod(rec({ steps: rec().steps.slice(0, 3) })) && !zod(rec({ steps: rec().steps.map((s) => ({ ...s, done: false })) })) && !zod(rec({ checks: Array.from({ length: 4 }, (_, i) => ({ sentenceKey: `d1-model-${i + 1}-0`, verdict: "pass" as const, transcript: null })) })) && !zod(rec({ checks: [{ sentenceKey: "d1-key", verdict: "pass", transcript: null }, { sentenceKey: "d1-key", verdict: "retry", transcript: null }] })) && !zod(rec({ checks: [{ sentenceKey: "key", verdict: "pass", transcript: null }] })) && !zod({ ...rec(), extra: 1 }));
  add(A, "기록 정규화 — 모든 필드 채움(undefined 없음)", (() => {
    const n = normalizeEnTalkSessionRecord(rec());
    return !!n && Object.values(n).every((v) => v !== undefined) && normalizeEnTalkSessionRecord({ id: "x" }) === null;
  })());
}

// ---------------------------------------------------------------------------
// 8. 스트릭 통합(판정 함수 하나 · 정적 배선 — 실제 조립은 eval:streak "영어회화 통합")
// ---------------------------------------------------------------------------
{
  const A = "스트릭 통합";
  add(A, "한 판 = 끝냈고 done 칸 ≥ 1(하나의 판정 함수)", isFullEnTalkSession(rec()) && !isFullEnTalkSession({ ...rec(), finishedAt: null }) && !isFullEnTalkSession(rec({ steps: rec().steps.map((s) => ({ ...s, done: false })) })));
  add(A, "종류 이름 영어회화 · 오늘 라벨 \"영어회화 · Day n\"", EN_TALK_KIND_LABEL === "영어회화" && enTalkStreakLabel({ n: 7 }) === "영어회화 · Day 7");
  const pd = enTalkProgressDays([rec({ subscriptionId: "t1" }), rec({ id: "b", subscriptionId: "t1", replay: true, startedAt: iso("2026-12-09") }), rec({ id: "c", subscriptionId: "t2", startedAt: iso("2026-12-08") })]);
  add(A, "마켓 진도 날짜 = 그 구독의 replay 아닌 한 판(§28-11 4)", JSON.stringify([...(pd.get("t1") ?? [])]) === JSON.stringify([TODAY]) && pd.get("t2")?.has("2026-12-08") === true);
  const ss = src("../lib/streak-server.ts");
  const ct = src("../lib/en-talk-contract.ts");
  add(A, "판정 함수 하나 — 🔥(streak-server)·진도(en-talk-streak)·저장 결정(contract)이 isFullEnTalkSession을 부른다", /recs\.filter\(isFullEnTalkSession\)/.test(ss) && /isFullEnTalkSession\(record\)/.test(ct) && /enTalkProgressSessions\(ctx\.subSessions/.test(ct));
  add(A, "사람 트랙에 더한다 — 은우·아빠 어학·엄마 tally에 addEnTalk", /addEnTalk\(eunwooTally, eTalk\)/.test(ss) && /addEnTalk\(langTally, aTalk\)/.test(ss) && /addEnTalk\(momTally, mTalk\)/.test(ss));
  add(A, "엄마 — 블록 없거나 엄마 자료 읽기 실패해도 영어회화 회차로 트랙(§29-8 6 — 그 사람 기록은 OR로만 덧붙인다)", /if \(momArea \|\| mTalk\.length > 0 \|\| hasExtras\(extras\.mama\)\)/.test(ss));
  add(A, "마켓 입력 — 종류 부분집합 · 은우 영어에서 영어회화 제외 · 운동은 부상 휴식만 한 날 제외", /kindDays\(p\.eunwooTally\.kinds, \["단어장 시험", "자유대화", "복습"\]\)/.test(ss) && /kindDays\(p\.langTally\.kinds, \["오늘의 일본어"\]\)/.test(ss) && /kindDays\(momTally\.kinds, \["레슨", "주간 테스트"\]\)/.test(ss) && /l !== "부상 휴식"/.test(ss) && /enTalkProgressDays\(enTalkAll\)/.test(ss));
  const mk = src("../lib/market-server.ts");
  add(A, "둘째 판정 금지 — 마켓 서버는 스트릭 조립 결과만 읽는다(기록 컬렉션 직접 읽기 0)", /computeStreakAssembly\(store, today\)/.test(mk) && !/store\.list(?!StreakSubscriptions)\w+\(/.test(mk));
  add(A, "마켓 구간에 store 호출 0", !/store\./.test(ss.split("🛒 마켓 진도 입력")[1] ?? "store."));
  add(A, "/api/streak 응답 = 조립의 body(같은 함수)", /return \(await computeStreakAssembly\(store, today\)\)\.body;/.test(ss));
}

// ---------------------------------------------------------------------------
// 9. 저장소 · 라우트 배선 · 화면 경계
// ---------------------------------------------------------------------------
{
  const A = "배선";
  const st = src("../lib/store.ts");
  const fs = src("../lib/store-firestore.ts");
  add(A, "file 백엔드 — DbShape·emptyDb·readDb(정규화)·mergeDbForSeed·seed.ts 세 컬렉션", ["streakSubscriptions", "enTalkContent", "enTalkSessions"].every((c) => new RegExp(`${c}: \\w+Record\\[\\];`).test(st) && new RegExp(`${c}: mergeById\\(cur\\.${c}`).test(st) && new RegExp(`parsed\\.${c}`).test(st) && new RegExp(`${c}: \\[\\],`).test(src("../scripts/seed.ts"))));
  add(A, "file 백엔드 — 결정 함수를 mutate 안에서", /mutate\([\s\S]{0,200}decideSubscribe\(/.test(st) && /mutate\([\s\S]{0,200}decideStop\(/.test(st) && /mutate\([\s\S]{0,200}decideFinalize\(/.test(st) && /mutate\([\s\S]{0,600}decideEnTalkSave\(/.test(st) && /mutate\([\s\S]{0,200}decideEnTalkImport\(/.test(st));
  add(A, "Firestore — 결정 함수를 runTransaction 안에서(구독·중단·확정·반입·저장)", ["decideSubscribe", "decideStop", "decideFinalize", "decideEnTalkImport", "decideEnTalkSave"].every((f) => new RegExp(`runTransaction[\\s\\S]{0,900}${f}\\(`).test(fs)));
  add(A, "삭제 함수·라우트 없음", !/deleteStreakSubscription|deleteEnTalk/.test(st + fs) && !existsSync(new URL("../app/api/market/subscriptions/[id]/delete", import.meta.url)) && !/export async function DELETE/.test(src("../app/api/market/subscriptions/[id]/route.ts")));
  const routes: [string, string[]][] = [
    ["../app/api/market/route.ts", ["GET"]],
    ["../app/api/market/subscriptions/route.ts", ["POST"]],
    ["../app/api/market/subscriptions/[id]/route.ts", ["PATCH"]],
    ["../app/api/en-talk/route.ts", ["GET"]],
    ["../app/api/en-talk/session/[n]/route.ts", ["GET"]],
    ["../app/api/en-talk/import/route.ts", ["POST"]],
    ["../app/api/en-talk/sessions/route.ts", ["POST"]],
    ["../app/api/en-talk/transcribe/route.ts", ["POST"]],
  ];
  add(A, "라우트 8개 — 메서드 · runtime nodejs", routes.every(([p, ms]) => {
    const s = src(p);
    return ms.every((m) => new RegExp(`export async function ${m}\\(`).test(s)) && /export const runtime = "nodejs"/.test(s);
  }));
  const sub = src("../app/api/market/subscriptions/route.ts");
  const stop = src("../app/api/market/subscriptions/[id]/route.ts");
  add(A, "구독 POST — zod strict · 400 · 409 already_active(기존 id)", /\.strict\(\)/.test(sub) && /already_active[\s\S]{0,200}409/.test(sub) && /subscriptionId/.test(sub));
  add(A, "중단 PATCH — {status:\"stopped\"}만 · 409 completed · 404 · 재중단 200(멱등) · doneDays = 중단일 전날까지", /z\.literal\("stopped"\)/.test(stop) && /409/.test(stop) && /404/.test(stop) && /already_stopped/.test(stop) && /marketDoneDaysBeforeStop\(/.test(stop));
  const ss = src("../app/api/en-talk/sessions/route.ts");
  add(A, "저장 POST — reused 200 · id_conflict 409 · subscription_not_found 404 · invalid 400 · completed 응답", /reused: true/.test(ss) && /id_conflict[\s\S]{0,120}409/.test(ss) && /subscription_not_found[\s\S]{0,80}404/.test(ss) && /d\.code[\s\S]{0,140}400/.test(ss) && /completed: d\.finalize !== null/.test(ss));
  const im = src("../app/api/en-talk/import/route.ts");
  add(A, "반입 POST — 4MB 상한(선언·실제 두 번) · zod · AI 0", /EN_TALK_IMPORT_MAX_BYTES/.test(im) && /413/.test(im) && /enTalkImportFileSchema/.test(im) && !/lib\/ai/.test(im));
  const tr = src("../app/api/en-talk/transcribe/route.ts");
  add(A, "받아쓰기 POST — 관문 T 재사용 · 기대 문장 없음(무유도) · 1MiB · 키 없으면 501 · 녹음 저장 안 함", /transcribeAnswer\(/.test(tr) && /hasToeicTranscribeApiKey\(\)/.test(tr) && /1024 \* 1024/.test(tr) && /501/.test(tr) && !/expected|sentence|prompt/i.test(tr.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")) && !/getStore\(|writeFile|put\w*Audio/.test(tr));
  add(A, "읽기 라우트 — force-dynamic(저장소를 읽는다)", ["../app/api/market/route.ts", "../app/api/en-talk/route.ts", "../app/api/en-talk/session/[n]/route.ts"].every((p) => /dynamic = "force-dynamic"/.test(src(p))));

  const B = "화면";
  const pages = ["../app/market/page.tsx", ...["appa", "mama", "eunwoo"].flatMap((h) => [`../app/${h}/en-talk/page.tsx`, `../app/${h}/en-talk/[n]/page.tsx`])];
  add(B, "화면 7개 — /market · /{appa,mama,eunwoo}/en-talk · [n]", pages.every((p) => existsSync(new URL(p, import.meta.url))));
  add(B, "사람 판정 — /market null · 영어회화 경로는 그 사람", personOfPath("/market") === null && personOfPath("/appa/en-talk") === "appa" && personOfPath("/mama/en-talk/3") === "mama" && personOfPath("/eunwoo/en-talk") === "eunwoo");
  add(B, "도우미·시험 화면 아님 — 🎤는 연습(엄마 레슨 선례)", ["/market", "/appa/en-talk", "/mama/en-talk/1", "/eunwoo/en-talk/2"].every((p) => phraseHelperModeForPath(p) === null && !isExamScreenPath(p)));
  add(B, "첫 화면 🛒 카드 · 세 허브 내 스트릭 + 영어회화 카드", /href="\/market"/.test(src("../app/page.tsx")) && ["appa", "mama", "eunwoo"].every((h) => {
    const s = src(`../app/${h}/page.tsx`);
    return new RegExp(`<MyStreaks person="${h}" />`).test(s) && new RegExp(`<EnTalkHubCard person="${h}" />`).test(s);
  }));
  // 다른 가족 코스 카드는 SubscribedOnly로 감싼다 — 주인 영역 카드는 감싸지 않는다(2026-12-12)
  const guestCards: Record<string, [string, string][]> = {
    appa: [["/appa/mom", "mom-english"], ["/appa/english", "eunwoo-english"]],
    mama: [["/mama/japanese/daily", "ja-daily"], ["/mama/workout", "workout"], ["/mama/english", "eunwoo-english"]],
    eunwoo: [["/eunwoo/japanese/daily", "ja-daily"], ["/eunwoo/mom", "mom-english"], ["/eunwoo/workout", "workout"]],
  };
  const ownerCards: Record<string, string[]> = { appa: ["/japanese", "/toeic", "/appa/workout"], mama: ["/mama/mom"], eunwoo: ["/english", "/math"] };
  add(B, "허브 — 다른 가족 코스 카드는 구독 중·완강일 때만(SubscribedOnly) · 주인 카드는 늘 · 영어회화 카드도 같은 판정 · 마켓 읽기 10초 기한", ["appa", "mama", "eunwoo"].every((h) => {
    const s = src(`../app/${h}/page.tsx`);
    return guestCards[h].every(([href, c]) => new RegExp(`<SubscribedOnly person="${h}" courseId="${c}">\\s*<Link href="${href.replace(/\//g, "\\/")}"`).test(s)) && ownerCards[h].every((href) => new RegExp(`\\n\\s*<Link href="${href.replace(/\//g, "\\/")}"`).test(s) && !new RegExp(`<SubscribedOnly[^>]*>\\s*<Link href="${href.replace(/\//g, "\\/")}"`).test(s));
  }) && /export function EnTalkHubCard[\s\S]{0,120}if \(!marketHubCardShown\(data, person, "en-talk"\)\) return null;/.test(src("../components/my-streaks.tsx")) && /export function SubscribedOnly[\s\S]{0,200}return marketHubCardShown\(data, person, courseId\) \? <>\{children\}<\/> : null;/.test(src("../components/my-streaks.tsx")) && /AbortSignal\.timeout\(MARKET_FETCH_TIMEOUT_MS\)/.test(src("../components/use-market.ts")));
  add(B, "축하 배너 — 기기 localStorage · 구독 id 기준 한 번", /localStorage\.getItem\(CELEBRATED_KEY\)/.test(src("../components/my-streaks.tsx")) && /markCelebrated\(fresh\.map\(\(s\) => s\.id\)\)/.test(src("../components/my-streaks.tsx")));
  const clientFiles = ["market-view.tsx", "my-streaks.tsx", "use-market.ts", "en-talk-home.tsx", "en-talk-session-view.tsx", "en-talk-check.tsx", "use-en-talk-shadow.tsx", "en-talk-audio.ts"].map((f) => src(`../components/${f}`));
  add(B, "번들 경계 — 화면은 계약(zod)을 타입으로만 · 서버 모듈 import 0", clientFiles.every((s) => !/from "@\/lib\/en-talk-contract"/.test(s.replace(/import type [^;]+;/g, "")) && !/@\/lib\/(store|market-server|en-talk-server|streak-server|toeic-transcribe|ai\/)/.test(s)));
  const view = src("../components/en-talk-session-view.tsx");
  const chk = src("../components/en-talk-check.tsx");
  add(B, "🎤 — 받아쓰기에 녹음만 보낸다(기대 문장 없음) · 501이면 스스로 ○/✕ · 녹음 저장 안 함", /fd\.append\("audio"/.test(chk) && !/fd\.append\("(expected|text|sentence)/.test(chk) && /status === 501/.test(chk) && /self-pass/.test(chk) && /self-fail/.test(chk) && !/putEnTalk|indexedDB/.test(chk));
  add(B, "저장 — 클라이언트 id 멱등 · id_conflict면 새 id · 🔥 갱신 신호 · 칸 하나 이상", /id_conflict[\s\S]{0,120}newClientId\(\)/.test(view) && /STREAK_REFRESH_EVENT/.test(view) && /if \(!list\.some\(\(s\) => s\.done\)\) return;/.test(view));
  const sh = src("../components/use-en-talk-shadow.tsx");
  add(B, "따라 말하기 — 한국어 ko-KR 합성 · 원음 구간/없으면 en-US · 무음 쉼 · Media Session · 언마운트 정리", /"ko-KR"/.test(sh) && /"en-US"/.test(sh) && /playSegment\(/.test(sh) && /playSilence\(/.test(sh) && /bindMediaSession\(/.test(sh) && /return \(\) => \{|\(\) => \(\) => \{/.test(sh) && /makeSilentWav\(/.test(src("../components/en-talk-audio.ts")));
  add(B, "반복 수 1·2·3·5(기본 5, 기기 저장)", /EN_TALK_SHADOW_REPEATS/.test(sh) && /localStorage\.setItem\(REPEAT_KEY/.test(sh) && /EN_TALK_SHADOW_DEFAULT_REPEAT = 5/.test(src("../lib/en-talk-plan.ts")));
  add(B, "원음 — 영어회화 보관소에서(getEnTalkAudioTrack) · 서버로 보내지 않음", /useJaAudioUrls\(trackKeysOf\(days\), getEnTalkAudioTrack\)/.test(view));
  add(B, "package.json eval:market", /"eval:market": "tsx scripts\/eval-market\.ts"/.test(src("../package.json")));
  add(B, "픽스처는 지어낸 것 — 교재 경로를 읽지 않는다", !/design\/100_english|data\/private/.test(src("./eval-market.ts").replace(/add\(B, "픽스처[^\n]+\n/, "")));
}

// ---------------------------------------------------------------------------
// 11. 사람별 기록(SPEC §29-7 · §29-8) — 사람 경로 ↔ 화면 사람 · API person 400·기본값 · helper 정적 잠금 · 기기 저장 키
// ---------------------------------------------------------------------------
{
  const A = "사람별 기록";
  const req = createRequire(import.meta.url);
  const PS = req("../lib/person-scope.ts") as typeof import("../lib/person-scope");
  const PF = req("../lib/person-fetch.ts") as typeof import("../lib/person-fetch");
  add(A, "영역 주인 — 오늘의 일본어·운동 아빠 · 생활영어 엄마 · 은우 영어 은우 · 열린 영역 넷(P1 셋 + P2 은우 영어)", PS.AREA_OWNER["ja-daily"] === "appa" && PS.AREA_OWNER.workout === "appa" && PS.AREA_OWNER.mom === "mama" && PS.AREA_OWNER["eunwoo-english"] === "eunwoo" && JSON.stringify(PS.PERSON_AREAS_OPEN) === JSON.stringify(["ja-daily", "mom", "workout", "eunwoo-english"]));
  add(
    A,
    "기록의 사람 — 필드 없음 = 주인 · 올바른 값 그대로 · 모르는 값·null은 누구 것도 아님(주인으로 접지 않음)",
    PS.personOfRecord({}, "mom") === "mama" && PS.personOfRecord({ person: "appa" }, "mom") === "appa" && PS.personOfRecord({ person: "grandma" }, "workout") === null && PS.personOfRecord({ person: null }, "workout") === null &&
      JSON.stringify(PS.recordsOfPerson([{ id: 1 }, { id: 2, person: "mama" }, { id: 3, person: "x" }], "ja-daily", "appa")) === JSON.stringify([{ id: 1 }]),
  );
  add(A, "정규화 helper — 올바른 person만 남기고 모르는 값은 필드를 만들지 않는다(Firestore undefined 거부)", JSON.stringify(PS.personFieldOf({ person: "eunwoo" })) === '{"person":"eunwoo"}' && JSON.stringify(PS.personFieldOf({ person: "x" })) === "{}" && JSON.stringify(PS.personFieldOf({})) === "{}");
  const pp = (raw: string | null, area: Parameters<typeof PS.parsePersonParam>[1]) => PS.parsePersonParam(raw, area);
  add(
    A,
    "API person — 없으면 주인 · 열린 영역은 셋 다(은우 영어 P2 포함) · 빈 값·모르는 값 400",
    JSON.stringify(pp(null, "workout")) === '{"ok":true,"person":"appa"}' && JSON.stringify(pp(null, "mom")) === '{"ok":true,"person":"mama"}' && pp("eunwoo", "mom").ok && pp("mama", "workout").ok && pp("eunwoo", "ja-daily").ok &&
      !pp("", "workout").ok && !pp("grandma", "workout").ok && pp("mama", "eunwoo-english").ok && pp("appa", "eunwoo-english").ok && pp("eunwoo", "eunwoo-english").ok && JSON.stringify(pp(null, "eunwoo-english")) === '{"ok":true,"person":"eunwoo"}' && !pp("grandma", "eunwoo-english").ok,
  );
  const q = (u: string) => PS.personQueryRaw(`http://x${u}`);
  add(A, "API person 원문 — 없음 null · 하나는 그 값 · 여러 개(?person=appa&person=mama)는 \"\"이라 400(QA P3) · 라우트·복습 둘 다 personQueryRaw", q("/api/mom/lessons") === null && q("/api/mom/lessons?person=mama") === "mama" && q("/api/mom/lessons?person=appa&person=mama") === "" && !PS.parsePersonParam(q("/a?person=appa&person=appa"), "mom").ok && /personQueryRaw\(req\.url\)/.test(src("../lib/person-server.ts")) && ["../app/api/review/[area]/route.ts", "../app/api/review/record/route.ts"].every((f) => /parseReviewPerson\(personQueryRaw\(req\.url\), area\)/.test(src(f))));
  add(A, "person helper — 쿼리에 붙이고(기존 쿼리·해시 유지) 이미 있으면 바꾼다", PF.withPersonQuery("/api/mom/lessons", "appa") === "/api/mom/lessons?person=appa" && PF.withPersonQuery("/api/review/japanese?x=1#h", "mama") === "/api/review/japanese?x=1&person=mama#h" && PF.withPersonQuery("/api/workout/cycle?person=appa", "eunwoo") === "/api/workout/cycle?person=eunwoo");
  add(
    A,
    "링크 helper — 사람 경로 안이면 접두 · 옛 경로면 그대로 · 사람 경로는 다시 그 사람으로 판정(personOfPath 왕복)",
    PS.areaHref(PS.ownerView("workout"), "/workout") === "/workout" && PS.areaHref(PS.personPathView("mama"), "/japanese/daily/3") === "/mama/japanese/daily/3" && PS.areaHref(null, "/mom") === "/mom" &&
      PS.PERSONS.every((p) => personOfPath(PS.personAreaHref(p, "/workout")) === p && personOfPath(PS.personAreaHref(p, "/mom/lesson/w1-d1")) === p && personOfPath(PS.personAreaHref(p, "/japanese/daily")) === p),
  );
  add(A, "기기 저장 키 — 주인은 옛 키 그대로 · 다른 사람만 접미", PS.personStorageKey("k", "workout", "appa") === "k" && PS.personStorageKey("k", "workout", "mama") === "k:mama" && PS.personStorageKey("k", "mom", "mama") === "k");
  // 얇은 실제 라우트(§29-8 5) — 사람마다 같은 화면 본문에 그 사람 view를 서버 prop으로
  const EN_ROUTES = ["english/page.tsx", "english/vocab/page.tsx", "english/vocab/new/page.tsx", "english/vocab/history/page.tsx", "english/vocab/wrong/page.tsx", "english/vocab/[id]/page.tsx", "english/vocab/[id]/quiz/page.tsx", "english/vocab/[id]/speak/page.tsx", "english/vocab/[id]/wrong/page.tsx", "english/vocab/[id]/history/page.tsx", "english/talk/page.tsx", "english/talk/[id]/page.tsx", "english/review/page.tsx", "english/layout.tsx"];
  const ROUTES = ["japanese/daily/page.tsx", "japanese/daily/[n]/page.tsx", "japanese/review/page.tsx", "mom/page.tsx", "mom/lesson/[id]/page.tsx", "mom/test/[week]/page.tsx", "mom/review/page.tsx", "workout/page.tsx", ...EN_ROUTES];
  const badRoute: string[] = [];
  for (const p of PS.PERSONS) {
    for (const r of ROUTES) {
      const f = `../app/${p}/${r}`;
      if (!existsSync(new URL(f, import.meta.url))) { badRoute.push(`${p}/${r}:없음`); continue; }
      const t = src(f);
      if (!t.includes(`personPathView("${p}")`) || /usePathname|headers\(\)/.test(t)) badRoute.push(`${p}/${r}`);
    }
  }
  add(A, "사람 경로 = 얇은 실제 라우트 — 셋 × (8 + 은우 영어 13화면·셸) 그 사람 personPathView를 서버 prop으로(usePathname·헤더 추론 없음)", badRoute.length === 0, badRoute.join(" "));
  const OWNER = [["app/japanese/daily/page.tsx", "ja-daily"], ["app/japanese/daily/[n]/page.tsx", "ja-daily"], ["app/mom/page.tsx", "mom"], ["app/mom/lesson/[id]/page.tsx", "mom"], ["app/mom/test/[week]/page.tsx", "mom"], ["app/mom/review/page.tsx", "mom"], ["app/workout/page.tsx", "workout"], ...["page.tsx", "vocab/page.tsx", "vocab/new/page.tsx", "vocab/history/page.tsx", "vocab/wrong/page.tsx", "vocab/[id]/page.tsx", "vocab/[id]/quiz/page.tsx", "vocab/[id]/speak/page.tsx", "vocab/[id]/wrong/page.tsx", "vocab/[id]/history/page.tsx", "talk/page.tsx", "talk/[id]/page.tsx", "review/page.tsx"].map((r) => [`app/english/${r}`, "eunwoo-english"])];
  add(A, "주인 옛 경로는 그대로 주인 화면 — ownerView(영역)", OWNER.every(([f, a]) => src(`../${f}`).includes(`ownerView("${a}")`)), "");
  // helper 정적 잠금(§29-8 3 · QA common_person_1 P2-2) — 사람 경로 화면 본문이 import하는 `@/components`·`@/lib`·상대 경로 전체(폐쇄)에서
  // 영역 API를 helper 없이 부르는 곳이 없다: fetch(·new Request(·sendBeacon(의 첫 인자가 ① 영역 경로로 시작하는 문자열·템플릿이거나
  // ② 그런 값을 가진 상수 이름(같은 파일 또는 폐쇄 안 다른 파일의 const)이면 실패. personFetch(…)·postWorkout(…)는 helper라 대상이 아니다.
  // P2(§29-9 5·Codex 리뷰 common-person_1 12): 은우 영어의 사람 범위 API — 자유대화 전부 · 단어장 시험 저장(`/{id}/quiz`)·삭제·순서(`/{id}`)
  // (판독 `/extract`·말하기 전사 `/speak-transcribe`·공용 단어장 편집 `/{id}/add-word` 등은 사람이 없는 공용 API라 대상 밖)
  const AREA_PATH_RE = /^\/api\/(japanese\/daily(?!\/transcribe)|review(\/|$)|mom\/|workout\/|push\/workout-rest|english\/talk(\/|$)|english\/vocab\/(?!speak-transcribe$|extract$)[^/]+(\/quiz)?$)/;
  const codeOf = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
  const resolveImport = (from: string, spec: string): string | null => {
    let base: string;
    if (spec.startsWith("@/")) base = spec.slice(2);
    else if (spec.startsWith("./") || spec.startsWith("../")) base = new URL(spec, new URL(`../${from}`, import.meta.url)).pathname.replace(new URL("../", import.meta.url).pathname, "");
    else return null;
    if (!/^(components|lib)\//.test(base)) return null;
    return [`${base}.tsx`, `${base}.ts`, `${base}/index.ts`].find((c) => existsSync(new URL(`../${c}`, import.meta.url))) ?? null;
  };
  /** 폐쇄 수집 + 영역 API 직접 호출 찾기 — eval이 반례 주입에도 같은 함수를 쓴다 */
  const scanHelperLock = (override: Record<string, string> = {}) => {
    const read = (f: string) => codeOf(override[f] ?? src(`../${f}`));
    const seen = new Set<string>();
    const queue = ["components/area-pages/ja-daily-pages.tsx", "components/area-pages/mom-pages.tsx", "components/area-pages/workout-pages.tsx", "components/area-pages/english-pages.tsx"];
    while (queue.length > 0) {
      const f = queue.shift()!;
      if (seen.has(f)) continue;
      seen.add(f);
      for (const m of read(f).matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
        const hit = resolveImport(f, m[1]);
        if (hit) queue.push(hit);
      }
    }
    // 폐쇄 안의 문자열 상수(이름 → 값)
    const consts = new Map<string, string>();
    for (const f of seen) for (const m of read(f).matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(["'`])([^"'`]*)\2/g)) consts.set(`${f}#${m[1]}`, m[3]), consts.set(`*#${m[1]}`, m[3]);
    const bad: string[] = [];
    for (const f of seen) {
      const t = read(f);
      // window.fetch·globalThis.fetch·self.fetch·window.navigator.sendBeacon도 같은 직접 호출(Codex 리뷰 common-person_1 12 — 앞 점 때문에 놓치던 구멍)
      for (const m of t.matchAll(/(?<![\w$.])(?:(?:window|globalThis|self)\s*\.\s*)?(?:fetch|new\s+Request|(?:navigator\s*\.\s*)?sendBeacon)\s*\(\s*([^,)]+)/g)) {
        const arg = m[1].trim();
        const lit = /^(["'`])(.*)$/.exec(arg);
        // 끝 따옴표를 떼고 본다 — 끝 고정(`$`) 패턴(단어장 `/{id}/quiz`)이 닫는 따옴표 때문에 놓치지 않게
        const val = lit ? lit[2].replace(/["'`]\s*$/, "") : /^[A-Za-z_$][\w$]*$/.test(arg) ? (consts.get(`${f}#${arg}`) ?? consts.get(`*#${arg}`) ?? null) : null;
        if (val !== null && AREA_PATH_RE.test(val)) bad.push(`${f}:${arg.slice(0, 40)}`);
      }
    }
    return { seen, bad };
  };
  const lock = scanHelperLock();
  add(A, "helper 정적 잠금 — 사람 경로 화면 폐쇄(@/components·@/lib·상대)의 영역 API 호출은 personFetch·postWorkout만(직접 fetch·new Request·sendBeacon 0 — 상수·템플릿 포함)", lock.seen.size >= 20 && [...lock.seen].some((f) => f.startsWith("lib/")) && lock.bad.length === 0, `${lock.seen.size}파일 · 직접 호출: ${lock.bad.join(", ") || "없음"}`);
  // 반례 — 실제 파일 텍스트에 직접 호출을 넣으면(메모리 안에서만 — 파일은 건드리지 않는다) 잡아야 한다
  const ws = "components/workout-session.tsx";
  const wsSrc = src(`../${ws}`);
  const probes: [string, string][] = [
    ["상수 경유 fetch", wsSrc.replace("personFetch(person, REST_ALERT_PATH, { cache", "fetch(REST_ALERT_PATH, { cache")],
    ["템플릿", wsSrc.replace("personFetch(person, REST_ALERT_PATH, { cache", "fetch(`/api/workout/${\"cycle\"}`, { cache")],
    ["new Request", wsSrc.replace("personFetch(person, REST_ALERT_PATH, { cache", "fetch(new Request(REST_ALERT_PATH), { cache").replace("fetch(new Request", "void 0; new Request")],
    ["lib 쪽 직접 fetch", `${src("../lib/person-fetch.ts")}\nexport const leak = () => fetch("/api/mom/lessons");`],
    ["window.fetch", wsSrc.replace("personFetch(person, REST_ALERT_PATH, { cache", "window.fetch(REST_ALERT_PATH, { cache")],
    ["globalThis.fetch", wsSrc.replace("personFetch(person, REST_ALERT_PATH, { cache", "globalThis.fetch(REST_ALERT_PATH, { cache")],
    ["영어 시험 저장 직접 fetch", wsSrc.replace("personFetch(person, REST_ALERT_PATH, { cache", "fetch(`/api/english/vocab/${\"b1\"}/quiz`, { cache")],
    ["영어 자유대화 직접 sendBeacon", wsSrc.replace("personFetch(person, REST_ALERT_PATH, { cache", "window.navigator.sendBeacon(\"/api/english/talk/hangup\", { cache")],
  ];
  const caught = probes.map(([name, text]) => [name, scanHelperLock(name === "lib 쪽 직접 fetch" ? { "lib/person-fetch.ts": text } : { [ws]: text }).bad.length > 0] as const);
  add(A, "helper 정적 잠금 반례 — 상수 경유·템플릿·new Request·lib 쪽 직접 fetch·window/globalThis.fetch·영어 시험 저장·자유대화 sendBeacon을 넣으면 실패한다(메모리 주입)", probes.every(([, t]) => t !== wsSrc) && caught.every(([, c]) => c), caught.map(([n, c]) => `${n}:${c ? "잡음" : "놓침"}`).join(" · "));
  // 영역 라우트 — 전부 resolveRequestPerson / parseReviewPerson로 사람을 읽는다
  const API = ["app/api/japanese/daily/route.ts", "app/api/japanese/daily/sessions/route.ts", "app/api/japanese/daily/session/[n]/route.ts", "app/api/mom/lessons/route.ts", "app/api/mom/tests/route.ts", "app/api/mom/tests/[id]/summary/route.ts", "app/api/workout/cycle/route.ts", "app/api/workout/log/route.ts", "app/api/workout/undo/route.ts", "app/api/workout/injury/route.ts", "app/api/push/workout-rest/route.ts"];
  const badApi = API.filter((f) => !/resolveRequestPerson\(req, "(ja-daily|mom|workout)"\)/.test(src(`../${f}`)));
  const badReview = ["app/api/review/[area]/route.ts", "app/api/review/record/route.ts"].filter((f) => !/parseReviewPerson\(/.test(src(`../${f}`)));
  add(A, "영역 API 11개 + 복습 2개가 사람을 읽는다(없으면 주인 · 잘못된 값 400)", badApi.length === 0 && badReview.length === 0, [...badApi, ...badReview].join(", "));
  // 허브 — 사람 경로로 연결(§29-2)
  const hub = (p: string) => src(`../app/${p}/page.tsx`);
  add(
    A,
    "허브 과목 목록 — 열린 코스를 그 사람 경로로(엄마 /mama/mom·/mama/japanese/daily·/mama/workout · 은우 셋 · 아빠 /appa/workout·/appa/mom)",
    ["/mama/mom", "/mama/japanese/daily", "/mama/workout"].every((h) => hub("mama").includes(`href="${h}"`)) && ["/eunwoo/japanese/daily", "/eunwoo/mom", "/eunwoo/workout"].every((h) => hub("eunwoo").includes(`href="${h}"`)) && ["/appa/workout", "/appa/mom", "/appa/english"].every((h) => hub("appa").includes(`href="${h}"`)) && hub("mama").includes('href="/mama/english"'),
  );
}

/** ⑬ 운동 부상 휴식 — 실제 조립(computeStreakAssembly → viewOf · computeMarketResponse)을 지어낸 순환으로 돌린다(정규식 아님) */
async function workoutInjuryBehaviour() {
  const A = "수정 루프 1 · 운동 행동";
  const loader = Module as unknown as { _load: (r: string, ...x: unknown[]) => unknown };
  const orig = loader._load;
  loader._load = (r: string, ...x: unknown[]) => (r === "server-only" ? {} : orig(r, ...x));
  try {
    const req = createRequire(import.meta.url);
    const W = req("../lib/workout.ts");
    const SS = req("../lib/streak-server.ts");
    const MS = req("../lib/market-server.ts");
    const D0 = "2026-09-01";
    const dt = (n: number) => daysFrom(D0, n + 1)[n];
    const RM = { pullup: 10, pushup: 18 };
    const base = W.makeBase(RM);
    const ev = (n: number, day: number) => ({ date: dt(n), at: `${dt(n)}T03:00:00.000Z`, kind: "complete", day, targetDay: day, failed: null, reps: W.repsForEvent(W.targetFor(base, day), "complete", null), durationSec: null, skipped: null });
    // 9/1·9/2 운동 → 9/3~9/5 부상 휴식(전체) → 9/6·9/7 운동
    const cycle = W.normalizeWorkoutCycle({ id: "c1", createdAt: "2026-08-31T03:00:00.000Z", cycleNo: 1, startDate: D0, rm: RM, base, status: "active", endedAt: null, rev: 0, events: [ev(0, 1), ev(1, 2), ev(5, 3), ev(6, 4)], injuryRests: [{ startDate: dt(2), endDate: dt(4), note: null, startedAt: `${dt(2)}T03:00:00.000Z`, scope: "all", earlierScopes: [] }] });
    const today = dt(6);
    const injury = [dt(2), dt(3), dt(4)];
    const empty = async () => [];
    const subW = sub({ id: "w1", courseId: "workout", planDays: 30, startDay: D0, createdAt: `${D0}T01:00:00.000Z` });
    const mkStore = (finalizeThrows: boolean, subs: StreakSubscriptionRecord[]) => ({
      listAllVocabQuizzes: empty, listAllJaQuizzes: empty, listJaKanjiQuizzes: empty, listWorkoutCycles: async () => [cycle], listAllToeicQuizzes: empty, listAllToeicAttempts: empty, listAllTalkSessions: empty, listToeicFrameDrillSessions: empty, listReviewSchedules: empty, hasMomContent: async () => false, listMomLessons: empty, listMomTests: empty, listAllJaSpeakingAttempts: empty, listJaDailySessions: empty, listEnTalkSessions: empty, getVocabBook: async () => null, getJaVocabBook: async () => null, getToeicSet: async () => null, getToeicMock: async () => null, getJaSpeakingMock: async () => null,
      listStreakSubscriptions: async () => subs,
      finalizeStreakSubscription: async () => {
        if (finalizeThrows) throw new Error("지어낸 쓰기 실패");
        return { record: null };
      },
    });
    const a = await SS.computeStreakAssembly(mkStore(false, []), today);
    const wd: string[] = [...(a.market?.days?.workout?.days ?? [])].sort();
    const sk: string[] = [...(a.market?.workoutSkipDays ?? [])].sort();
    add(A, "부상 휴식일은 마켓 운동 날짜에서 빠지고 건너뛰는 날로 간다", JSON.stringify(wd) === JSON.stringify([dt(0), dt(1), dt(5), dt(6)]) && JSON.stringify(sk) === JSON.stringify(injury), `days=${wd.join()} skip=${sk.join()}`);
    const aw = a.body?.appaWorkout?.info;
    add(A, "🔥 💪 트랙은 그대로 — 부상 휴식일도 지킨 날이라 7일 연속(§19-10)", aw?.current === 7 && aw?.doneToday === true, JSON.stringify({ current: aw?.current, best: aw?.best }));
    const p = MS.viewOf(subW, a.market, today).progress;
    add(A, "운동 구독 진도 — 부상 휴식 3일은 안 세고(4일) 연속은 끊지 않음(4)", p.known && p.doneDays === 4 && p.currentRun === 4 && p.lastDay === today, JSON.stringify(p));
    // 계획 휴식 슬롯이 부상 휴식 구간 안에 있어도 "부상 휴식" 라벨이라 세지 않는다
    const labels: Map<string, string> = W.workoutKeptDayLabels([cycle], today);
    add(A, "부상 휴식 구간 안의 날(계획 휴식 포함)은 모두 \"부상 휴식\" 라벨 — 마켓 집계 0", injury.every((d) => labels.get(d) === "부상 휴식" && !wd.includes(d)));
    // ⑥ 확정 쓰기 실패 — 30일 계획을 4일로 줄여 파생 완강을 만든 뒤 finalize가 던지게 한다
    const short = sub({ ...subW, id: "w2", planDays: 30 });
    const shortPlan = { ...short, planDays: 4 } as StreakSubscriptionRecord;
    const errLog = console.error;
    console.error = () => {};
    let resp: { subscriptions: MarketSubscriptionView[] } | null = null;
    try {
      resp = await MS.computeMarketResponse(mkStore(true, [shortPlan]), today);
    } finally {
      console.error = errLog;
    }
    const v = resp?.subscriptions?.[0];
    add(A, "⑥ GET 확정 쓰기가 던지면 진행 중·확인 중으로 보낸다(구독하기 아님)", !!v && v.progress.status === "active" && v.progress.known === false && v.progress.completedOn === null && inProgressOf(resp!.subscriptions, "appa", "workout")?.id === "w2" && subscriptionStatusKo(v).startsWith("확인 중"), v ? JSON.stringify(v.progress) : "none");
  } catch (err) {
    add(A, "운동 행동 점검 실행", false, String(err));
  } finally {
    loader._load = orig;
  }
}

void packCheck().then(workoutInjuryBehaviour).then(() => {
  console.log("");
  console.log("| 결과 | 영역 | 점검 항목 | 상세 |");
  console.log("|------|------|-----------|------|");
  for (const r of results) console.log(`| ${r.pass ? "PASS" : "FAIL"} | ${r.area} | ${r.check} | ${r.detail.replace(/\|/g, "\\|").slice(0, 160)} |`);
  console.log("");
  const failed = results.filter((r) => !r.pass);
  if (failed.length > 0) {
    console.error(`FAIL — 스트릭 마켓 ${failed.length}개 항목 실패.`);
    process.exit(1);
  }
  console.log(`PASS — 스트릭 마켓 ${results.length}개 항목 통과 (실호출 0회 · 네트워크 0 · 저장소 쓰기 0).`);
});
