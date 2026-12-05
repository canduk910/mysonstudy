/**
 * scripts/eval-review.ts — 오늘의 복습(간격 반복 + 힌트 사다리) 회귀 가드 (docs/SPEC.md §23). **실호출 0회 · 네트워크 0 · 저장소 쓰기 0.**
 *
 * 대상: 순수 엔진 lib/review-schedule.ts(간격 전이·판정·큐·스트릭 입력·요약·정규화·문서 id), 어댑터 lib/review-sources.ts
 * (단서·힌트·정답·발음 재료, 시험 본 항목만), 공개 기록 함수 lib/review-server.ts recordReview(가짜 저장소 주입),
 * 배선 정적 점검(저장소 두 백엔드·시드·스트릭 라우트·표현 도우미 차단·러너 비용 0·번들 경계).
 * 데이터는 전부 지어낸 것이다(교재 문장 없음). "오늘"은 인자로 주입한다(시계 의존 없음 — 결정성).
 */

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  REVIEW_AREAS,
  REVIEW_DAILY_CAP,
  REVIEW_HISTORY_MAX,
  REVIEW_INTERVAL_DAYS,
  REVIEW_KINDS,
  REVIEW_KIND_AREA,
  REVIEW_MAX_STEP,
  buildReviewQueue,
  decideReview,
  effectiveJudge,
  isReviewItemKeyOfArea,
  nextReviewStep,
  normalizeReviewSchedule,
  parseReviewItemKey,
  reviewDocId,
  reviewFullDays,
  reviewIntervalLabelKo,
  reviewItemKey,
  reviewScheduleData,
  reviewStreakSessions,
  reviewTodayLabel,
  summarizeReviewResults,
  type ReviewHintLevel,
  type ReviewJudge,
  type ReviewQueueCandidate,
  type ReviewScheduleRecord,
} from "../lib/review-schedule";
import {
  englishWordItems,
  firstLetterHint,
  frameForDisplay,
  japaneseKanjiItems,
  japaneseWordItems,
  kanaSkeleton,
  latinSkeleton,
  maskAnswerInCue,
  toeicExpressionItems,
  toeicTemplateItems,
  toeicIslandItems,
  momSentenceItems,
  jaN5WordItems,
  islandFrameSkeleton,
  wordUnderscores,
  type QuizSessionLike,
  buildEnglishReviewQuiz,
  maskAnswerForKidQuiz,
  KID_QUIZ_MASK,
} from "../lib/review-sources";
import * as reviewSourcesModule from "../lib/review-sources";
import { REVIEW_QUIZ_CHOICE_COUNT, REVIEW_QUIZ_MIN_CHOICES, isReviewQuizCorrect, reviewQuizOutcome } from "../lib/review-quiz";
import { DEFAULT_CHOICE_COUNT } from "../lib/vocab-quiz";
import {
  JA_WEAK_SORTS,
  buildJaWeakWords,
  filterJaWeakWords,
  jaWeakFilterQuery,
  jaWeakSelectionRead,
  jaWeakTally,
  parseJaWeakFilter,
  selectJaWeakWords,
  sortJaWeakWords,
  type JaWeakFilter,
  type JaWeakSort,
} from "../lib/ja-weak-words";
import { nonEnglishReviewSnapshot } from "./eval-review-fixture";
import { computeStreak } from "../lib/streak";
import { kstDateString, kstTodayString, shiftDateString } from "../lib/kst";
import { PHRASE_HELPER_EXAM_PATHS, isPhraseHelperExamPath } from "../lib/phrase-helper-scope";

// 네트워크 차단 — 이 eval은 어떤 요청도 보내지 않는다(두 겹 방어)
globalThis.fetch = (() => {
  throw new Error("eval:review는 네트워크를 쓰지 않는다");
}) as typeof fetch;

interface CheckResult {
  area: string;
  check: string;
  pass: boolean;
  detail: string;
}
const results: CheckResult[] = [];
const add = (area: string, check: string, pass: boolean, detail = "") => results.push({ area, check, pass, detail });
const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf-8");

const TODAY = "2026-10-03";
const NOW = "2026-10-03T03:00:00.000Z";
const HL: ReviewHintLevel[] = [0, 1, 2, 3];
const JG: ReviewJudge[] = ["got", "unsure", "forgot"];

// ---------------------------------------------------------------------------
// 1) 상수·키
// ---------------------------------------------------------------------------
{
  const A = "상수·키";
  add(A, "간격 사다리 1 → 3 → 7 → 14 → 30 · 하루 상한 20", JSON.stringify(REVIEW_INTERVAL_DAYS) === "[1,3,7,14,30]" && REVIEW_DAILY_CAP === 20 && REVIEW_MAX_STEP === 4, `${REVIEW_INTERVAL_DAYS} cap=${REVIEW_DAILY_CAP}`);
  add(A, "종류마다 영역이 있다(세 영역 모두 출처 ≥ 1)", REVIEW_KINDS.every((k) => REVIEW_AREAS.includes(REVIEW_KIND_AREA[k])) && REVIEW_AREAS.every((a) => REVIEW_KINDS.some((k) => REVIEW_KIND_AREA[k] === a)));
  const k = reviewItemKey("toeic-expr", " hand out / flyers ");
  add(A, "항목 키 = `{종류}:{원본}`(trim) · 왕복", k === "toeic-expr:hand out / flyers" && parseReviewItemKey(k)?.raw === "hand out / flyers" && parseReviewItemKey(k)?.kind === "toeic-expr", k);
  const bad = ["", "en-word:", "nope:x", ":x", "en-word: x", "en-word:x\n", "en-word:" + "a".repeat(400), 42, null];
  add(A, "깨진 항목 키는 거부(빈 원본·모르는 종류·앞뒤 공백·제어 문자·길이 초과·비문자열)", bad.every((b) => parseReviewItemKey(b) === null));
  add(A, "영역 소속 판정 — 일본어 키는 토익 영역이 아니다", isReviewItemKeyOfArea("ja-word:猫", "japanese") && !isReviewItemKeyOfArea("ja-word:猫", "toeic") && isReviewItemKeyOfArea("toeic-template:t1", "toeic"));
  const ids = ["toeic-expr:a/b", "toeic-expr:a b", "toeic-expr:A b", "ja-word:猫", "ja-kanji:猫"].map((x) => reviewDocId(REVIEW_KIND_AREA[parseReviewItemKey(x)!.kind], x));
  add(A, "문서 id — 결정적·서로 다름·`/` 없음·Firestore 예약형 아님", new Set(ids).size === ids.length && ids.every((i) => !i.includes("/") && !/^__.*__$/.test(i) && i.length < 80) && reviewDocId("toeic", "toeic-expr:a/b") === ids[0], ids.join(" "));
}

// ---------------------------------------------------------------------------
// 2) 간격 전이 — 전수(단계 5 × 연속 3 × 힌트 4 × 판정 3 = 180), 독립 참조 표와 대조
// ---------------------------------------------------------------------------
{
  const A = "간격 전이";
  // 독립 참조 모델(스펙 §23-3 표를 그대로 옮김 — 엔진 코드를 보지 않고 쓴 것)
  const ref = (step: number, streak: number, h: ReviewHintLevel, j: ReviewJudge) => {
    if (h === 3 || j === "forgot") return { step: 0, streak: 0, judge: "forgot" as ReviewJudge };
    let d = 0;
    let st = 0;
    if (j === "got") {
      if (h === 0) {
        d = streak >= 1 ? 2 : 1;
        st = streak + 1;
      } else if (h === 1) d = 1;
    } else if (h === 0) d = 1;
    return { step: Math.min(4, step + d), streak: st, judge: j };
  };
  let n = 0;
  const bad: string[] = [];
  for (let step = 0; step <= 4; step++)
    for (const streak of [0, 1, 2])
      for (const h of HL)
        for (const j of JG) {
          n += 1;
          const got = nextReviewStep({ step, streak }, { hintLevel: h, judge: j });
          const want = ref(step, streak, h, j);
          if (got.step !== want.step || got.streak !== want.streak || got.judge !== want.judge) bad.push(`s${step}/k${streak}/h${h}/${j}: ${JSON.stringify(got)}≠${JSON.stringify(want)}`);
        }
  add(A, `전수 ${n}조합이 참조 표와 같다`, n === 180 && bad.length === 0, bad.slice(0, 4).join(" · "));
  add(A, "정답 봄(힌트 단계 3)은 판정과 무관하게 몰랐어요", JG.every((j) => effectiveJudge({ hintLevel: 3, judge: j }) === "forgot"));
  add(A, "힌트 없이 맞힘 → 처음 +1(3일), 연속이면 +2", nextReviewStep({ step: 0, streak: 0 }, { hintLevel: 0, judge: "got" }).step === 1 && nextReviewStep({ step: 1, streak: 1 }, { hintLevel: 0, judge: "got" }).step === 3);
  add(A, "힌트1 → 한 칸 · 힌트2 → 그대로 · 몰랐어요 → 0(1일)", nextReviewStep({ step: 2, streak: 3 }, { hintLevel: 1, judge: "got" }).step === 3 && nextReviewStep({ step: 2, streak: 3 }, { hintLevel: 2, judge: "got" }).step === 2 && nextReviewStep({ step: 4, streak: 3 }, { hintLevel: 0, judge: "forgot" }).step === 0);
  add(A, "30일에서 더 가도 30일 유지(단계 4 고정)", nextReviewStep({ step: 4, streak: 5 }, { hintLevel: 0, judge: "got" }).step === 4 && nextReviewStep({ step: 3, streak: 1 }, { hintLevel: 0, judge: "got" }).step === 4);
  add(A, "깨진 이전 단계(음수·NaN·99)는 0..4로 자른다", nextReviewStep({ step: -3, streak: -1 }, { hintLevel: 1, judge: "got" }).step === 1 && nextReviewStep({ step: Number.NaN, streak: 0 }, { hintLevel: 2, judge: "got" }).step === 0 && nextReviewStep({ step: 99, streak: 0 }, { hintLevel: 2, judge: "got" }).step === 4);
  // 사다리를 끝까지: 힌트 없이 계속 맞히면 1 → 3 → 14 → 30 → 30
  let rec: ReviewScheduleRecord | null = null;
  let day = TODAY;
  const path: number[] = [];
  for (let i = 0; i < 5; i++) {
    const d = decideReview(rec, { area: "english", itemKey: "en-word:apple", outcome: { hintLevel: 0, judge: "got" }, todayKst: day, nowIso: `${day}T03:00:00.000Z` });
    rec = d.record;
    path.push(REVIEW_INTERVAL_DAYS[rec.step]);
    day = rec.dueOn;
  }
  add(A, "힌트 없이 연속 맞힘 사다리 = 3 → 14 → 30 → 30 → 30(첫 +1, 이후 +2)", path.join(",") === "3,14,30,30,30", path.join(","));
}

// ---------------------------------------------------------------------------
// 3) 판정 적용 — decideReview
// ---------------------------------------------------------------------------
{
  const A = "판정 적용";
  const first = decideReview(null, { area: "japanese", itemKey: "ja-word:猫", outcome: { hintLevel: 1, judge: "got" }, todayKst: TODAY, nowIso: NOW });
  const r = first.record;
  add(A, "처음 들어오는 항목: 단계 0에서 출발 → 힌트1 맞힘 = 단계 1 · 다음 복습 3일 뒤", first.kind === "applied" && r.step === 1 && r.dueOn === "2026-10-06" && r.lastReviewedOn === TODAY && r.reviewCount === 1 && r.history.length === 1 && r.createdAt === NOW && r.id === reviewDocId("japanese", "ja-word:猫"), JSON.stringify({ s: r.step, d: r.dueOn }));
  const again = decideReview(r, { area: "japanese", itemKey: "ja-word:猫", outcome: { hintLevel: 0, judge: "got" }, todayKst: TODAY, nowIso: "2026-10-03T05:00:00.000Z" });
  add(A, "같은 날 같은 항목 두 번째 → already_today, 레코드 그대로(이중 적용 0)", again.kind === "already_today" && JSON.stringify(again.record) === JSON.stringify(normalizeReviewSchedule(r)));
  const next = decideReview(r, { area: "japanese", itemKey: "ja-word:猫", outcome: { hintLevel: 3, judge: "got" }, todayKst: "2026-10-06", nowIso: "2026-10-06T03:00:00.000Z" });
  add(A, "다음 복습일에 정답 봄 → 1일(내일)·연속 0·이력 2줄·createdAt 유지", next.kind === "applied" && next.record.step === 0 && next.record.dueOn === "2026-10-07" && next.record.lastJudge === "forgot" && next.record.history.length === 2 && next.record.createdAt === NOW && next.record.reviewCount === 2);
  let thrown = 0;
  for (const bad of [
    { area: "toeic" as const, itemKey: "ja-word:猫" },
    { area: "japanese" as const, itemKey: "nope" },
  ]) {
    try {
      decideReview(null, { ...bad, outcome: { hintLevel: 0, judge: "got" }, todayKst: TODAY, nowIso: NOW });
    } catch (e) {
      if (e instanceof RangeError) thrown += 1;
    }
  }
  try {
    decideReview(null, { area: "japanese", itemKey: "ja-word:猫", outcome: { hintLevel: 0, judge: "got" }, todayKst: "2026-02-30", nowIso: NOW });
  } catch (e) {
    if (e instanceof RangeError) thrown += 1;
  }
  add(A, "영역·키 불일치·깨진 키·달력 밖 오늘은 RangeError(프로그래밍 오류)", thrown === 3, `${thrown}/3`);
  // 이력 상한
  let rec: ReviewScheduleRecord | null = null;
  let day = TODAY;
  for (let i = 0; i < REVIEW_HISTORY_MAX + 7; i++) {
    rec = decideReview(rec, { area: "english", itemKey: "en-word:cat", outcome: { hintLevel: 3, judge: "forgot" }, todayKst: day, nowIso: `${day}T03:00:00.000Z` }).record;
    day = shiftDateString(day, 1);
  }
  add(A, `이력은 최근 ${REVIEW_HISTORY_MAX}줄만(reviewCount는 전체)`, rec!.history.length === REVIEW_HISTORY_MAX && rec!.reviewCount === REVIEW_HISTORY_MAX + 7 && rec!.history[0].on === shiftDateString(TODAY, 7));
}

// ---------------------------------------------------------------------------
// 4) KST 경계 — 자정 전후는 다른 날
// ---------------------------------------------------------------------------
{
  const A = "KST 경계";
  const t1 = kstTodayString(new Date("2026-10-03T14:59:59.000Z")); // 23:59:59 KST
  const t2 = kstTodayString(new Date("2026-10-03T15:00:00.000Z")); // 다음날 00:00 KST
  const a = decideReview(null, { area: "english", itemKey: "en-word:moon", outcome: { hintLevel: 2, judge: "got" }, todayKst: t1, nowIso: "2026-10-03T14:59:59.000Z" });
  const b = decideReview(a.record, { area: "english", itemKey: "en-word:moon", outcome: { hintLevel: 2, judge: "got" }, todayKst: t2, nowIso: "2026-10-03T15:00:00.000Z" });
  add(A, "23:59 KST와 00:00 KST는 다른 날 — 두 번째도 적용(UTC 날짜는 같아도)", t1 === "2026-10-03" && t2 === "2026-10-04" && a.kind === "applied" && b.kind === "applied" && b.record.dueOn === "2026-10-05", `${t1}→${t2} due ${b.record.dueOn}`);
  const c = decideReview(a.record, { area: "english", itemKey: "en-word:moon", outcome: { hintLevel: 0, judge: "got" }, todayKst: kstTodayString(new Date("2026-10-02T15:00:00.000Z")), nowIso: "2026-10-02T15:00:00.000Z" });
  add(A, "00:00 KST(전날 15:00Z)도 같은 KST 날이면 already_today", c.kind === "already_today");
  const sess = reviewStreakSessions([b.record]);
  add(A, "스트릭 입력 startedAt은 그날 KST 00:00 — kstDateString이 그날로 접는다", sess.length === 2 && sess.every((x, i) => kstDateString(x.startedAt) === [t1, t2][i]), sess.map((x) => x.startedAt).join(" "));
  add(A, "월말·연말 경계 다음 복습일", decideReview(null, { area: "english", itemKey: "en-word:x", outcome: { hintLevel: 1, judge: "got" }, todayKst: "2026-12-30", nowIso: NOW }).record.dueOn === "2027-01-02");
}

// ---------------------------------------------------------------------------
// 5) 오늘 큐 — 정렬·상한·중복·고아·처음 들어오는 항목
// ---------------------------------------------------------------------------
function sched(itemKey: string, dueOn: string, extra: Partial<ReviewScheduleRecord> = {}): ReviewScheduleRecord {
  const p = parseReviewItemKey(itemKey)!;
  return {
    id: reviewDocId(REVIEW_KIND_AREA[p.kind], itemKey),
    area: REVIEW_KIND_AREA[p.kind],
    kind: p.kind,
    itemKey,
    step: 1,
    dueOn,
    streak: 0,
    lastJudge: "got",
    lastHintLevel: 1,
    lastReviewedOn: shiftDateString(dueOn, -3),
    reviewCount: 1,
    history: [{ on: shiftDateString(dueOn, -3), at: NOW, hintLevel: 1, judge: "got", step: 1 }],
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
  };
}
const cand = (itemKey: string, attempts = 1, wrongCount = 0, lastTestedAt: string | null = "2026-09-01T00:00:00.000Z"): ReviewQueueCandidate => ({ itemKey, attempts, wrongCount, lastTestedAt });
{
  const A = "오늘 큐";
  const schedules = [
    sched("en-word:b", "2026-09-30"),
    sched("en-word:a", "2026-09-28"),
    sched("en-word:c", TODAY, { lastJudge: "forgot" }),
    sched("en-word:d", TODAY),
    sched("en-word:future", "2026-10-04"),
    sched("en-word:done", "2026-10-10", { lastReviewedOn: TODAY }),
    sched("en-word:orphan", "2026-09-01"),
  ];
  const candidates = [
    cand("en-word:d"),
    cand("en-word:new-ok", 2, 0, "2026-08-01T00:00:00.000Z"),
    cand("en-word:new-wrong", 2, 1),
    cand("en-word:new-untested", 0, 0, null),
    cand("en-word:a"),
    cand("en-word:b"),
    cand("en-word:c"),
    cand("en-word:future"),
    cand("en-word:done"),
    cand("en-word:a"), // 중복
    cand("bad key"),
  ];
  const q = buildReviewQueue({ candidates, schedules, todayKst: TODAY });
  const order = q.entries.map((e) => e.itemKey.slice(8)).join(",");
  add(A, "순서: 밀린 것 오래된 순 → 오늘(틀린 기록 먼저 → 일정 있는 것 → 처음 들어오는 것 중 틀린 것 → 오래 전에 시험 본 것)", order === "a,b,c,new-wrong,d,new-ok", order);
  add(A, "제외: 미래 복습일·오늘 이미 한 것·고아 일정·시험 안 본 새 항목·깨진 키·중복", !/future|done|orphan|untested/.test(order) && q.entries.length === new Set(q.entries.map((e) => e.itemKey)).size);
  add(A, "doneToday = 오늘 복습한 일정 수(1) · dueCount 6 · 처음 들어오는 항목은 dueOn=오늘·overdue 0", q.doneToday === 1 && q.dueCount === 6 && q.entries.find((e) => e.itemKey === "en-word:new-ok")?.dueOn === TODAY && q.entries[0].overdueDays === 5);
  // 상한 20 — 35개 후보, 오늘 이미 3개 함 → 17개
  const many = Array.from({ length: 35 }, (_, i) => cand(`en-word:w${String(i).padStart(2, "0")}`, 1, i % 3, `2026-09-${String((i % 28) + 1).padStart(2, "0")}T00:00:00.000Z`));
  const doneS = [0, 1, 2].map((i) => sched(`en-word:x${i}`, "2026-10-20", { lastReviewedOn: TODAY }));
  const q2 = buildReviewQueue({ candidates: many, schedules: doneS, todayKst: TODAY });
  const q3 = buildReviewQueue({ candidates: many, schedules: [], todayKst: TODAY });
  const q4 = buildReviewQueue({ candidates: many, schedules: Array.from({ length: 21 }, (_, i) => sched(`en-word:y${i}`, "2026-10-20", { lastReviewedOn: TODAY })), todayKst: TODAY });
  add(A, "하루 상한 20: 새로 35개 → 20 · 오늘 3개 했으면 17 · 21개 했으면 0(음수 아님)", q3.entries.length === 20 && q3.dueCount === 35 && q2.entries.length === 17 && q4.entries.length === 0, `${q3.entries.length}/${q2.entries.length}/${q4.entries.length}`);
  add(A, "상한 안 = 틀린 기록이 있는 것부터(처음 들어오는 35개 중 틀린 23개 먼저)", q3.entries.slice(0, 20).every((e) => e.priority));
  // 결정성 — 입력 순서를 뒤섞어도 같은 큐
  const shuffled = [...candidates].reverse();
  const qs = buildReviewQueue({ candidates: shuffled, schedules: [...schedules].reverse(), todayKst: TODAY });
  add(A, "결정성: 후보·일정 순서를 뒤집어도 같은 큐", JSON.stringify(qs.entries) === JSON.stringify(q.entries));
  add(A, "다음 날(시계 주입) — 오늘 한 것은 내일 큐에 다시 오지 않는다(dueOn ≥ 내일인 것은 그날부터)", buildReviewQueue({ candidates: [cand("en-word:done")], schedules: [sched("en-word:done", "2026-10-04", { lastReviewedOn: TODAY })], todayKst: "2026-10-04" }).entries.length === 1 && buildReviewQueue({ candidates: [cand("en-word:done")], schedules: [sched("en-word:done", "2026-10-04", { lastReviewedOn: TODAY })], todayKst: TODAY }).entries.length === 0);
}

// ---------------------------------------------------------------------------
// 6) 정규화 — 두 백엔드 공유, 던지지 않는다
// ---------------------------------------------------------------------------
{
  const A = "정규화";
  const good = sched("ja-kanji:猫", TODAY);
  const n = normalizeReviewSchedule({ ...good, id: "tampered", step: 9, streak: -2, history: [...good.history, { on: "x" }, null, { on: TODAY, at: NOW, hintLevel: 7, judge: "got", step: 0 }] });
  add(A, "id는 키에서 다시 계산 · 단계 0..4로 자름 · 음수 연속 0 · 깨진 이력 줄 버림", n !== null && n.id === good.id && n.step === 4 && n.streak === 0 && n.history.length === 1);
  const broken = [null, 3, {}, { ...good, itemKey: "nope" }, { ...good, area: "toeic" }, { ...good, dueOn: "2026-02-30" }, { ...good, dueOn: undefined }];
  add(A, "핵심이 깨진 문서는 null(영역·키·다음 복습일) — 그 항목은 처음 들어오는 항목으로 다시 계산", broken.every((b) => normalizeReviewSchedule(b) === null));
  const data = reviewScheduleData({ ...good, lastJudge: undefined as unknown as null });
  add(A, "쓰기 본문: id 없음 · undefined 0(Firestore 거부 방지)", !("id" in data) && !JSON.stringify(data, (_k, v) => (v === undefined ? "__U__" : v)).includes("__U__") && data.lastJudge === null);
}

// ---------------------------------------------------------------------------
// 7) 힌트 재료
// ---------------------------------------------------------------------------
{
  const A = "힌트 재료";
  const rows: [string, string][] = [
    ["apple", "a____"],
    ["hand out flyers", "h___ o__ f_____"],
    ["I'd like to ~", "I'_ l___ t_ ~"],
    ["well-known  place.", "w___-_____ p____."],
    ["  Take a look at ~ ", "T___ a l___ a_ ~"],
  ];
  const bad = rows.filter(([i, o]) => latinSkeleton(i) !== o).map(([i]) => `${i}→${latinSkeleton(i)}`);
  add(A, "영어 뼈대: 낱말마다 첫 글자 + 밑줄, 공백·~·구두점 유지, 낱말 안 '·- 이어짐", bad.length === 0, bad.join(" / "));
  add(A, "첫 글자: 라틴 첫 글자(앞 기호 건너뜀)", firstLetterHint("~ take") === "t" && firstLetterHint("apple") === "a");
  add(A, "가나 뼈대: 첫 글자 + ○(작은 가나·장음도 한 칸)", kanaSkeleton("きょう") === "き○○" && kanaSkeleton("コーヒー") === "コ○○○" && kanaSkeleton("") === "");
  add(A, "단서 속 정답 가리기 — 낱말 경계(복수형 Apples는 가리고 pineapple 속은 그대로)", maskAnswerInCue("An apple is red. Apples grow. pineapple", "apple") === "An _____ is red. ______ grow. pineapple" && maskAnswerInCue("APPLE pie", "apple") === "_____ pie", maskAnswerInCue("An apple is red. Apples grow. pineapple", "apple"));
  add(A, "틀 자리 표시 {이름} → [이름]", frameForDisplay("I like {place} because {reason}.") === "I like [place] because [reason].");
}

// ---------------------------------------------------------------------------
// 8) 어댑터 — 지어낸 데이터
// ---------------------------------------------------------------------------
const ses = (startedAt: string, items: [string, boolean, boolean | null][]): QuizSessionLike => ({ startedAt, items: items.map(([word, correct, answered]) => ({ word, correct, answered })) });
{
  const A = "어댑터·은우";
  const books = [
    { id: "b1", titleKo: "DAY 01", createdAt: "2026-09-01T00:00:00.000Z", entries: [
      { word: "Apple", meanings: [{ ko: "사과" }], definitionEn: "A red or green fruit. An apple grows on a tree.", imageEmoji: "🍎" },
      { word: "river", meanings: [{ ko: "강" }], definitionEn: null, imageEmoji: "🏞️" },
      { word: "sea", meanings: [{ ko: "바다" }], definitionEn: null, imageEmoji: null },
      { word: "cloud", meanings: [{ ko: "구름" }], definitionEn: "White thing in the sky.", imageEmoji: "☁️" },
    ] },
    { id: "b2", titleKo: "DAY 02", createdAt: "2026-09-05T00:00:00.000Z", entries: [{ word: "apple", meanings: [{ ko: "사과(새 뜻)" }], definitionEn: "A round fruit.", imageEmoji: "🍏" }] },
  ];
  const quizzes = [ses("2026-09-02T00:00:00.000Z", [["apple", false, true], ["river", true, true], ["sea", true, true], ["cloud", false, null]]), ses("2026-09-06T00:00:00.000Z", [["Apple", true, true]])];
  const items = englishWordItems(books, quizzes);
  const keys = items.map((i) => i.card.itemKey);
  const apple = items.find((i) => i.card.itemKey === "en-word:apple");
  const river = items.find((i) => i.card.itemKey === "en-word:river");
  add(A, "시험에서 답한 단어만(미응답 cloud 제외) · 같은 단어(대소문자)는 한 항목 · 정의도 이모지도 없는 sea는 들이지 않음(번역 없이 떠올릴 단서 없음)", keys.length === 2 && keys.includes("en-word:apple") && keys.includes("en-word:river"), keys.join(","));
  add(A, "가장 최근 단어장 뜻 · 통계 합산(답 2·틀림 1·마지막 시험)", apple?.card.sourceKo === "DAY 02" && apple.card.cue.emoji === "🍏" && apple.stats.attempts === 2 && apple.stats.wrongCount === 1 && apple.stats.lastTestedAt === "2026-09-06T00:00:00.000Z");
  add(A, "단서 = 이모지 + 영영 정의(한국어 없음 — 정답 공개 쪽 answer.sub에만), 힌트1 첫 글자, 힌트2 `a____` + 5글자, 발음 en-US", apple?.card.cue.main === "A round fruit." && apple.card.cue.sub === null && apple.card.answer.sub === "사과(새 뜻)" && apple.card.hint1 === "a" && apple.card.hint2 === "a____" && apple.card.hint2Note === "5글자" && apple.card.speak?.lang === "en-US");
  add(A, "영영 정의가 없으면 이모지만 단서(한국어 뜻 아님) · 한국어는 정답 쪽", river?.card.cue.emoji === "🏞️" && river.card.cue.main === "그림을 보고 영어로 떠올려 봐요" && river.card.cue.sub === null && river.card.answer.sub === "강");
  const hangul = /[\uAC00-\uD7A3]/;
  add(A, "P2-A: 은우 카드 단서(이모지·main·sub)에 한국어 뜻 0 — 뜻 글자가 단서 어디에도 없다", items.every((i) => !["사과", "강"].some((ko) => `${i.card.cue.main} ${i.card.cue.sub ?? ""}`.includes(ko)) && (i.card.cue.sub === null || !hangul.test(i.card.cue.sub))));
  const masked = englishWordItems([books[0]], [ses("2026-09-02T00:00:00.000Z", [["Apple", true, true]])])[0];
  add(A, "영영 정의 속 표제어는 밑줄로 가린다(단서가 곧 정답 아님)", masked.card.cue.main === "A red or green fruit. An _____ grows on a tree.", masked.card.cue.main);
}
{
  const A = "어댑터·일본어";
  const books = [{ id: "j1", titleKo: "N5 · 동물", createdAt: "2026-09-01T00:00:00.000Z", entries: [
    { word: "猫", kana: "ねこ", meaningsKo: ["고양이"], imageEmoji: "🐱", wordTokens: [{ surface: "猫", reading: "ねこ" }] },
    { word: "犬", kana: "いぬ", meaningsKo: ["개"], imageEmoji: "🐶", wordTokens: [{ surface: "犬", reading: "いぬ" }] },
  ] }];
  const items = japaneseWordItems(books, [ses("2026-09-02T00:00:00.000Z", [["猫", true, true], ["犬", false, null]])]);
  const c = items[0]?.card;
  add(A, "단어: 시험 본 것만 · 단서 = 한국어 뜻 · 힌트1 읽기 첫 글자 · 힌트2 `ね○` · 정답 루비 · 발음 ja-JP", items.length === 1 && c.itemKey === "ja-word:猫" && c.cue.main === "고양이" && c.hint1 === "ね" && c.hint2 === "ね○" && c.answer.sub === "ねこ" && c.answer.ruby?.[0].reading === "ねこ" && c.speak?.lang === "ja-JP");
  const kanji = japaneseKanjiItems(
    [{ kanji: "学", koReading: "학", onyomi: ["がく"], kunyomi: ["まなぶ"], meaningKo: "배우다" }, { kanji: "水", koReading: "수", onyomi: ["すい"], kunyomi: ["みず"], meaningKo: "물" }],
    [ses("2026-09-03T00:00:00.000Z", [["学", false, true]])],
  );
  const k = kanji[0]?.card;
  add(A, "한자: 시험 본 한자만 · 단서 = 뜻 + 한국 한자음 · 힌트1 음독 첫 글자 · 힌트2 음·훈", kanji.length === 1 && k.itemKey === "ja-kanji:学" && k.cue.main === "배우다" && (k.cue.sub ?? "").includes("학") && k.hint1 === "が" && k.hint2 === "음 がく · 훈 まなぶ" && kanji[0].stats.wrongCount === 1);
}
{
  const A = "어댑터·토익";
  const sets = [
    { id: "s1", titleKo: "DAY 1 출근", createdAt: "2026-09-01T00:00:00.000Z", entries: [
      { expression: "Hand out  flyers", meaningKo: "전단지를 나눠 주다", example: "They hand out flyers at the gate.", exampleKo: "그들은 문 앞에서 전단지를 나눠 준다." },
      { expression: "be in charge of ~", meaningKo: "~을 맡다", example: null, exampleKo: null },
      { expression: "untested", meaningKo: "안 본 것", example: null, exampleKo: null },
    ] },
  ];
  const quizzes = [ses("2026-09-02T00:00:00.000Z", [["hand out flyers", true, true], ["be in charge of ~", false, true], ["tpl:intro", true, true], ["quiz:3", true, true]])];
  const ex = toeicExpressionItems(sets, quizzes);
  const h = ex.find((i) => i.card.itemKey === "toeic-expr:hand out flyers")?.card;
  add(A, "표현: 시험 본 것만 · 대소문자·공백 무시 같은 표현 · tpl:·quiz: 키 무시", ex.length === 2 && !!h && !ex.some((i) => i.card.itemKey.includes("tpl")), ex.map((i) => i.card.itemKey).join(","));
  add(A, "표현 카드: 단서 = 한국어 뜻(+예문 해석) · 힌트2 낱말 첫 글자 뼈대 · 정답 아래 예문 · 발음은 ~ 없이", h?.cue.main === "전단지를 나눠 주다" && h.hint2 === "H___ o__ f_____" && h.answer.sub === "They hand out flyers at the gate." && ex.find((i) => i.card.itemKey.includes("charge"))?.card.speak?.text === "be in charge of");
  const templates = [
    { key: "intro", frameEn: "I'd like to talk about {topic}.", frameKo: "{topic}에 대해 말하고 싶어요.", useKo: "말 꺼내기", examples: [{ en: "I'd like to talk about my weekend.", ko: "주말에 대해 말하고 싶어요." }] },
    { key: "reason", frameEn: "{Reason} is the main reason.", frameKo: "{Reason}이 주된 이유예요.", useKo: "이유", examples: [] },
    { key: "never", frameEn: "Never {x}.", frameKo: "{x} 절대.", useKo: "-", examples: [] },
  ];
  const tq = [ses("2026-09-04T00:00:00.000Z", [["tpl:intro", false, true]])];
  const drills = [{ startedAt: "2026-09-10T00:00:00.000Z", items: [{ frameKey: "fd-reason", outcome: "spoken", verdict: "close" }, { frameKey: "fd-free", outcome: "spoken", verdict: "wrong" }, { frameKey: "fd-intro", outcome: "no_speech", verdict: null }] }];
  const links = [{ key: "fd-reason", bankKey: "reason" }, { key: "fd-free", bankKey: null }, { key: "fd-intro", bankKey: "intro" }];
  const tp = toeicTemplateItems(templates, tq, drills, links);
  const intro = tp.find((i) => i.card.itemKey === "toeic-template:intro");
  const reason = tp.find((i) => i.card.itemKey === "toeic-template:reason");
  add(A, "틀: 틀 시험 기록 또는 틀 말하기(은행 틀과 이어진 말한 문항)만 · 무응답·이어지지 않은 틀은 세지 않음", tp.length === 2 && !!intro && !!reason && intro.stats.attempts === 1 && reason.stats.wrongCount === 1 && reason.stats.lastTestedAt === "2026-09-10T00:00:00.000Z", tp.map((i) => i.card.itemKey).join(","));
  add(A, "틀 카드: 단서 = 한국어 틀([자리]) · 힌트1 첫 낱말 · 힌트2 `~` 자리만 보이는 뼈대 · 발음 = 예문", intro?.card.cue.main === "[topic]에 대해 말하고 싶어요." && intro.card.hint1 === "I'd" && intro.card.hint2 === "I'_ l___ t_ t___ a____ ~" && intro.card.answer.main === "I'd like to talk about [topic]." && intro.card.speak?.text === "I'd like to talk about my weekend." && reason?.card.speak === null, intro?.card.hint2 ?? "");
}

// ---------------------------------------------------------------------------
// 8a) QA common_review_1 수정 — 굴절형 가리기(C) · 섬 뼈대 = 정답이면 밑줄로(B) · 다른 항목의 일정을 받지 않음(F)
// ---------------------------------------------------------------------------
{
  const A = "QA 수정";
  const rows: [string, string, string][] = [
    ["He runs and running is fun.", "run", "He ____ and _______ is fun."],
    ["Yesterday she ran home.", "run", "Yesterday she ___ home."],
    ["The babies cried.", "baby", "The ______ cried."],
    ["She is hopping and hopped.", "hop", "She is _______ and ______."],
    ["We baked a cake while baking.", "bake", "We _____ a cake while ______."],
    ["Two mice ran.", "mouse", "Two ____ ran."],
    ["Children play.", "child", "________ play."],
    ["The wolves howl; leaves fall.", "leaf", "The wolves howl; ______ fall."],
    ["A rerun is not run-down.", "run", "A rerun is not ___-down."],
    ["He went and has gone.", "go", "He ____ and has ____."],
  ];
  const bad = rows.filter(([cue, ans, want]) => maskAnswerInCue(cue, ans) !== want).map(([cue, ans]) => `${ans}: ${maskAnswerInCue(cue, ans)}`);
  add(A, "C: 단서 가리기가 규칙 굴절(-s/-ing/-ed/y→ies/자음 겹침/e 탈락/f→ves)과 흔한 불규칙(ran·went·gone·mice·children)을 가린다 — 다른 낱말 속은 그대로", bad.length === 0, bad.join(" / "));
  add(A, "C: 여러 낱말 정답은 그대로 일치만", maskAnswerInCue("Please pick up the pace now.", "pick up") === "Please _______ the pace now.");
  const frames = [{ key: "fx", frameEn: "On top of that, it is really convenient." }];
  const full = toeicIslandItems([{ id: "isl-m-full0001", en: "On top of that, it is really convenient.", ko: "게다가 정말 편해요.", topicNameKo: null, question: null, frameKey: null, createdAt: NOW }], frames)[0].card;
  add(A, "B: 틀 고정 부분이 문장을 다 덮으면(뼈대 = 정답) 낱말 수 밑줄로 떨어진다", islandFrameSkeleton("On top of that, it is really convenient.", frames) === null && full.hint2 !== full.answer.main && full.hint2Note === "8낱말" && !/[A-Za-z]/.test(full.hint2), full.hint2);
  const other = decideReview(null, { area: "english", itemKey: "en-word:cat", outcome: { hintLevel: 0, judge: "got" }, todayKst: "2026-10-01", nowIso: NOW }).record;
  const d = decideReview(other, { area: "english", itemKey: "en-word:dog", outcome: { hintLevel: 2, judge: "got" }, todayKst: "2026-10-01", nowIso: NOW });
  add(A, "F: 다른 항목 키의 일정을 받으면 쓰지 않고 새 항목으로(이중 적용 판정·단계가 섞이지 않음)", d.kind === "applied" && d.record.itemKey === "en-word:dog" && d.record.reviewCount === 1 && d.record.step === 0 && d.record.id === reviewDocId("english", "en-word:dog"));
  const otherArea = { ...other, area: "japanese" } as unknown as ReviewScheduleRecord;
  add(A, "F: 영역이 다른 일정도 새 항목으로", decideReview(otherArea, { area: "english", itemKey: "en-word:cat", outcome: { hintLevel: 0, judge: "got" }, todayKst: "2026-10-01", nowIso: NOW }).kind === "applied");
  const islandRoute = src("../app/api/toeic/island/route.ts");
  const st = src("../lib/store.ts");
  add(A, "E: 섬 상한 검사는 저장소 원자 단위 안(라우트는 목록 길이를 세지 않고 createToeicIslandEntry(entry, 상한)의 full을 본다)", !/listToeicIslandEntries\(\)/.test(islandRoute) && /createToeicIslandEntry\(entry, TOEIC_ISLAND_ENTRIES_MAX\)/.test(islandRoute) && /if \(max !== undefined && db\.toeicIsland\.length >= max\) return \{ record, reused: false, full: true \}/.test(st) && /tx\.get\(this\.toeicIsland\(\)\.count\(\)\)/.test(src("../lib/store-firestore.ts")));
}

// ---------------------------------------------------------------------------
// 8b) 연결 출처 — 은우 그림 보고 말하기(같은 단어 항목에 합침) · 토익 나만의 답변 섬(담음 = 입장)
// ---------------------------------------------------------------------------
{
  const A = "연결·그림 말하기";
  const book = { id: "pb", titleKo: "DAY 05", createdAt: "2026-09-01T00:00:00.000Z", entries: [
    { word: "kite", meanings: [{ ko: "연" }], definitionEn: "a toy that flies in the wind on a string", imageEmoji: "🪁" },
    { word: "drum", meanings: [{ ko: "북" }], definitionEn: "you hit it to make music", imageEmoji: "🥁" },
  ] };
  // kite: 5지선다(맞힘)+그림 말하기(못 떠올림) · drum: 그림 말하기만(맞힘)
  const quizzes = [
    { startedAt: "2026-09-02T00:00:00.000Z", mode: "def-to-word", items: [{ word: "kite", correct: true, answered: true }] },
    { startedAt: "2026-09-03T00:00:00.000Z", mode: "picture-speak", items: [{ word: "kite", correct: false, answered: true }, { word: "drum", correct: true, answered: true }] },
  ];
  const items = englishWordItems([book], quizzes);
  const kite = items.find((i) => i.card.itemKey === "en-word:kite");
  add(A, "그림 말하기만 본 단어도 들어오고, 두 모드 기록은 같은 단어 한 항목(새 종류 없음 · 중복 0)", items.length === 2 && new Set(items.map((i) => i.card.itemKey)).size === 2 && items.every((i) => i.card.kind === "en-word"), items.map((i) => i.card.itemKey).join(","));
  add(A, "그림 말하기 틀림이 틀린 기록 우선에 반영(kite 틀림 1 · 마지막 시험 = 그림 말하기 날)", kite?.stats.attempts === 2 && kite.stats.wrongCount === 1 && kite.stats.lastTestedAt === "2026-09-03T00:00:00.000Z");
  const q = buildReviewQueue({ candidates: items.map((i) => ({ itemKey: i.card.itemKey, ...i.stats })), schedules: [], todayKst: TODAY });
  add(A, "큐: 그림 말하기에서 못 떠올린 kite가 먼저", q.entries.map((e) => e.itemKey).join(",") === "en-word:kite,en-word:drum");
}
{
  const A = "연결·답변 섬";
  const frames = [{ key: "fd-like", frameEn: "What I like most about {thing} is {reason}.", frameKo: "{thing}에서 가장 좋은 점은 {reason}이에요." }];
  const entries = [
    { id: "isl-m-a1", en: "What I like most about my town is the quiet park.", ko: "우리 동네에서 가장 좋은 점은 조용한 공원이에요.", topicNameKo: "동네", question: null, frameKey: "fd-like", createdAt: "2026-10-02T03:00:00.000Z" },
    { id: "isl-m-b2", en: "I usually walk there after dinner.", ko: null, topicNameKo: "운동", question: null, frameKey: "fd-like", createdAt: "2026-10-03T01:00:00.000Z" },
    { id: "isl-m-c3", en: "Honestly, it depends on the weather.", ko: null, topicNameKo: null, question: "How often do you go outside?", frameKey: null, createdAt: "2026-09-20T03:00:00.000Z" },
    { id: "isl-m-a1", en: "dup", ko: null, topicNameKo: null, question: null, frameKey: null, createdAt: "2026-09-01T00:00:00.000Z" },
  ];
  const items = toeicIslandItems(entries, frames);
  const a = items.find((i) => i.card.itemKey === "toeic-island:isl-m-a1")?.card;
  const b = items.find((i) => i.card.itemKey === "toeic-island:isl-m-b2")?.card;
  const c = items.find((i) => i.card.itemKey === "toeic-island:isl-m-c3")?.card;
  add(A, "담긴 문장 전부(시험 기록 없이) · 같은 id 한 항목 · 첫 복습일 = 담은 KST 날 + 1", items.length === 3 && items[0].stats.attempts === 0 && items[0].stats.firstDueOn === "2026-10-03" && items[1].stats.firstDueOn === "2026-10-04", items.map((i) => i.stats.firstDueOn).join(","));
  add(A, "단서: 한국어 단서 → (없으면) 소재 + 한국어 틀 → (없으면) 질문", a?.cue.main === "우리 동네에서 가장 좋은 점은 조용한 공원이에요." && a.cue.sub === "소재 · 동네" && b?.cue.main === "소재 · 운동" && b.cue.sub === "[thing]에서 가장 좋은 점은 [reason]이에요." && c?.cue.main === "How often do you go outside?" && c.cue.lang === "en");
  // AI 해석(trKo — toeic.md §21-7, 2026-10-13): 메모만으로는 어떤 문장인지 떠올릴 수 없다 → 해석이 주 문장, 메모·소재는 곁줄
  const tr = (over: Record<string, unknown>) => toeicIslandItems([{ id: "isl-m-t1", en: "My go-to place on weekends is a small bakery.", ko: "주말 단골 장소", trKo: "제가 주말에 자주 가는 곳은 작은 빵집이에요.", topicNameKo: "여가", question: "Where do you go on weekends?", frameKey: "fd-like", createdAt: NOW, ...over }], frames)[0].card.cue;
  const t1 = tr({});
  add(A, "해석 단서: trKo가 주 문장 · 곁줄 = 메모 · 소재(` · `로)", t1.main === "제가 주말에 자주 가는 곳은 작은 빵집이에요." && t1.sub === "주말 단골 장소 · 소재 · 여가" && t1.lang === "ko", `${t1.main} / ${t1.sub}`);
  add(A, "해석 단서: 메모가 없거나 해석과 같으면 곁줄에서 뺀다 · 소재도 없으면 곁줄 null", tr({ ko: null }).sub === "소재 · 여가" && tr({ ko: " 제가 주말에 자주 가는 곳은 작은 빵집이에요. " }).sub === "소재 · 여가" && tr({ topicNameKo: null }).sub === "주말 단골 장소" && tr({ ko: null, topicNameKo: null }).sub === null);
  // 메모가 정답을 흘리면 곁줄에서 뺀다(QA island-tr 1 P3-B) — 한글 없는 메모 · 정답 영어 문장을 담은 메모(구두점·대소문자 차이 무시)
  add(A, "해석 단서: 정답을 흘리는 메모는 곁줄에서 뺀다(영어뿐인 메모 · 정답 문장을 담은 메모) — 한글 메모·영어 낱말이 섞인 한글 메모는 그대로", tr({ ko: "weekend bakery" }).sub === "소재 · 여가" && tr({ ko: "my go-to place on weekends is a small bakery" }).sub === "소재 · 여가" && tr({ ko: "답: My go-to place on weekends is a small bakery." }).sub === "소재 · 여가" && tr({ ko: "bakery", topicNameKo: null }).sub === null && tr({ ko: "주말 bakery 이야기" }).sub === "주말 bakery 이야기 · 소재 · 여가" && tr({}).sub === "주말 단골 장소 · 소재 · 여가");
  const t2 = tr({ trKo: null });
  const t3 = tr({ trKo: "   " });
  const t4 = toeicIslandItems([{ id: "isl-m-t2", en: "I usually walk there.", ko: "주말 단골 장소", topicNameKo: "여가", question: null, frameKey: null, createdAt: NOW }], frames)[0].card.cue;
  add(A, "해석 폴백: trKo가 null·공백·칸 없음(옛 호출부)이면 옛 순서 그대로(메모가 주 문장 · 곁줄 소재)", [t2, t3, t4].every((c) => c.main === "주말 단골 장소" && c.sub === "소재 · 여가"), JSON.stringify([t2, t3, t4]));
  add(A, "해석 폴백: 해석·메모 다 없으면 소재/틀 → 질문 순서 불변 · 해석이 있으면 질문보다 먼저(lang ko)", tr({ trKo: null, ko: null }).main === "소재 · 여가" && tr({ trKo: null, ko: null, topicNameKo: null, frameKey: null }).lang === "en" && tr({ ko: null, topicNameKo: null, frameKey: null }).lang === "ko");
  add(A, "해석은 단서만 바꾼다 — 정답·힌트·항목 키·첫 복습일 불변", (() => {
    const base = { id: "isl-m-t3", en: "What I like most about my town is the quiet park.", ko: "동네 좋은 점", topicNameKo: "동네", question: null, frameKey: "fd-like", createdAt: "2026-10-02T03:00:00.000Z" };
    const [x] = toeicIslandItems([base], frames);
    const [y] = toeicIslandItems([{ ...base, trKo: "우리 동네에서 가장 좋은 점은 조용한 공원이에요." }], frames);
    const strip = (c: typeof x.card) => JSON.stringify({ ...c, cue: null });
    return strip(x.card) === strip(y.card) && JSON.stringify(x.stats) === JSON.stringify(y.stats) && x.card.cue.main !== y.card.cue.main;
  })());
  add(A, "힌트1 첫 낱말 · 힌트2 쓰인 틀 고정 부분(두 낱말 이상 조각 — templateRunSpans 규칙)만 보이는 뼈대(틀이 없으면 낱말 수 밑줄)", a?.hint1 === "What" && a.hint2 === "What I like most about __ ____ __ ___ _____ ____." && a.hint2Note === "쓰인 틀" && c?.hint2 === "________, __ _______ __ ___ _______." && c.hint2Note === "6낱말", `${a?.hint2} / ${c?.hint2}`);
  add(A, "뼈대 함수: 틀 못 찾으면 null · 밑줄은 첫 글자까지 가림", islandFrameSkeleton("Nothing here.", frames) === null && wordUnderscores("Go on!") === "__ __!");
  const cands = items.map((i) => ({ itemKey: i.card.itemKey, ...i.stats }));
  const q1 = buildReviewQueue({ candidates: cands, schedules: [], todayKst: "2026-10-03" });
  add(A, "담은 날 당일은 아직 · 다음 날부터 들어옴 · 오래 전에 담은 것이 먼저(밀린 순)", q1.entries.map((e) => e.itemKey.slice(13)).join(",") === "isl-m-c3,isl-m-a1" && buildReviewQueue({ candidates: cands, schedules: [], todayKst: "2026-10-04" }).entries.length === 3, q1.entries.map((e) => e.itemKey).join(","));
  const del = buildReviewQueue({ candidates: cands.filter((x) => !x.itemKey.endsWith("a1")), schedules: [sched("toeic-island:isl-m-a1", "2026-10-01")], todayKst: "2026-10-04" });
  add(A, "섬에서 지운 문장은 큐에서 빠진다(일정은 고아로 무해)", !del.entries.some((e) => e.itemKey.endsWith("a1")) && del.entries.length === 2);
  const applied = decideReview(null, { area: "toeic", itemKey: "toeic-island:isl-m-a1", outcome: { hintLevel: 1, judge: "got" }, todayKst: "2026-10-04", nowIso: NOW });
  const q3 = buildReviewQueue({ candidates: cands, schedules: [applied.record], todayKst: "2026-10-05" });
  add(A, "판정 뒤에는 일정이 이긴다(담은 날 규칙 대신 다음 복습일)", applied.record.dueOn === "2026-10-07" && !q3.entries.some((e) => e.itemKey.endsWith("a1")) && q3.entries.length === 2);
  const deCands = [...cands, ...cands];
  add(A, "같은 섬 항목 후보가 둘이어도 큐 중복 0", buildReviewQueue({ candidates: deCands, schedules: [], todayKst: "2026-10-04" }).entries.length === 3);
  const srv = src("../lib/review-server.ts");
  add(A, "등록부: toeic-island 출처 한 줄(listToeicIslandEntries) · 종류 표 세 곳", /kind: "toeic-island"[\s\S]{0,400}listToeicIslandEntries\(\)/.test(srv) && REVIEW_KIND_AREA["toeic-island"] === "toeic");
}

// ---------------------------------------------------------------------------
// 9) 스트릭·요약
// ---------------------------------------------------------------------------
{
  const A = "스트릭·요약";
  const s1 = sched("en-word:a", "2026-10-06", { lastReviewedOn: TODAY, history: [{ on: "2026-10-01", at: NOW, hintLevel: 0, judge: "got", step: 1 }, { on: "2026-10-02", at: NOW, hintLevel: 0, judge: "got", step: 1 }, { on: TODAY, at: NOW, hintLevel: 0, judge: "got", step: 1 }] });
  const s2 = sched("en-word:b", "2026-10-06", { lastReviewedOn: TODAY, history: [{ on: TODAY, at: NOW, hintLevel: 1, judge: "got", step: 1 }] });
  const info = computeStreak(reviewStreakSessions([s1, s2]), TODAY);
  add(A, "복습한 날(같은 날 여러 항목은 하루) → 연속 3일·오늘 함", info.current === 3 && info.doneToday && info.best === 3, JSON.stringify(info));
  add(A, "라벨 `오늘의 복습 · 2개` · 오늘 안 했으면 null", reviewTodayLabel([s1, s2], TODAY) === "오늘의 복습 · 2개" && reviewTodayLabel([s1], "2026-10-04") === null);
  const sum = summarizeReviewResults([{ judge: "got", intervalDays: 3 }, { judge: "forgot", intervalDays: 1 }, { judge: "unsure", intervalDays: 3 }, { judge: "got", intervalDays: 14 }]);
  add(A, "끝 요약: 맞힘 2·헷갈림 1·몰랐음 1 · 다음 복습 분포(간격 오름차순)", sum.got === 2 && sum.unsure === 1 && sum.forgot === 1 && JSON.stringify(sum.byInterval) === '[{"days":1,"count":1},{"days":3,"count":2},{"days":14,"count":1}]' && reviewIntervalLabelKo(1) === "내일" && reviewIntervalLabelKo(7) === "7일 뒤");
}

// ---------------------------------------------------------------------------
// 10) 공개 기록 함수 recordReview — 가짜 저장소(직렬화 맵)로 같은 날 이중 적용·영역 가드
// ---------------------------------------------------------------------------
async function recordChecks(): Promise<void> {
  const A = "recordReview";
  const { recordReview } = await import("../lib/review-server");
  const map = new Map<string, ReviewScheduleRecord>();
  let chain: Promise<unknown> = Promise.resolve();
  const fakeStore = {
    applyReviewOutcome: (input: Parameters<typeof decideReview>[1]) => {
      const run = chain.then(() => {
        const d = decideReview(map.get(input.itemKey) ?? null, input);
        if (d.kind === "applied") map.set(input.itemKey, d.record);
        return d;
      });
      chain = run.catch(() => undefined);
      return run;
    },
  } as unknown as Parameters<typeof recordReview>[3] extends { store?: infer S } ? S : never;
  const now = new Date("2026-10-03T05:00:00.000Z");
  const [r1, r2] = await Promise.all([
    recordReview("toeic", "toeic-expr:hand out flyers", { hintLevel: 0, judge: "got" }, { now, store: fakeStore }),
    recordReview("toeic", "toeic-expr:hand out flyers", { hintLevel: 0, judge: "got" }, { now, store: fakeStore }),
  ]);
  add(A, "동시 두 번(연타·두 탭) → 하나만 applied, 다른 하나 already_today · 간격 3일", [r1.decision.kind, r2.decision.kind].sort().join(",") === "already_today,applied" && r1.intervalDays === 3 && map.get("toeic-expr:hand out flyers")?.reviewCount === 1);
  let guarded = false;
  try {
    await recordReview("english", "toeic-expr:x", { hintLevel: 0, judge: "got" }, { now, store: fakeStore });
  } catch (e) {
    guarded = e instanceof RangeError;
  }
  add(A, "다른 영역의 항목 키는 RangeError(저장소에 닿지 않음)", guarded && map.size === 1);
}

// ---------------------------------------------------------------------------
// 11) 배선 정적 점검 — 저장소·시드·스트릭·표현 도우미·비용 0·번들 경계
// ---------------------------------------------------------------------------
{
  const A = "배선";
  const store = src("../lib/store.ts");
  const fs = src("../lib/store-firestore.ts");
  const seed = src("../scripts/seed.ts");
  add(A, "파일 백엔드: DbShape·emptyDb·readDb(정규화)·mergeDbForSeed(mergeById)·mutate 안에서 decideReview", /reviewSchedules: ReviewScheduleRecord\[\];/.test(store) && /reviewSchedules: \[\],/.test(store) && /reviewSchedules: \(parsed\.reviewSchedules \?\? \[\]\)\.map\(\(d\) => normalizeReviewSchedule\(d\)\)/.test(store) && /reviewSchedules: mergeById\(cur\.reviewSchedules, seed\.reviewSchedules\)/.test(store) && /this\.mutate\(\(db\) => \{\s*const i = db\.reviewSchedules[\s\S]{0,200}decideReview\(/.test(store) && /reviewSchedules: \[\],/.test(seed));
  add(A, "Firestore: runTransaction 안에서 tx.get 뒤 decideReview → applied일 때만 tx.set · 문서 id = reviewDocId · 읽기는 area where 하나", /async applyReviewOutcome[\s\S]{0,200}reviewDocId\(input\.area, input\.itemKey(?:, input\.person)?\)[\s\S]{0,120}runTransaction[\s\S]{0,200}tx\.get\(ref\)[\s\S]{0,200}decideReview\(prev, input\)[\s\S]{0,80}if \(decision\.kind === "applied"\) tx\.set/.test(fs) && /where\("area", "==", area\)\.get\(\)/.test(fs) && !/reviewSchedules\(\)[^;]*orderBy/.test(fs));
  const streak = src("../lib/streak-server.ts");
  add(A, "스트릭 라우트: 세 트랙에 각자 영역 복습만(english→은우·japanese→일본어·toeic→영어) · 못 읽으면 복습만 빼고 · 라벨은 다른 기록이 없을 때만", /listReviewSchedules\(\)\.catch/.test(streak) && /\.\.\.talkStreakSessions\(talks\), \.\.\.reviewStreakSessions\(reviewsOf\("english"\)\)/.test(streak) && /\.\.\.jaKanji, \.\.\.reviewStreakSessions\(reviewsOf\("japanese"\)\)/.test(streak) && /reviewStreakSessions\(reviewsOf\("toeic"\)\)/.test(streak) && /if \(eunwoo\.todayLabel === null\) eunwoo\.todayLabel = reviewTodayLabel\(reviewsOf\("english"\)/.test(streak) && !/reviewsOf\("japanese"\)[^\n]*eunwoo/.test(streak));
  const examRows: [string, boolean][] = [["/english/review", true], ["/japanese/review", true], ["/toeic/review", true], ["/toeic/review?x=1", true], ["/mom/review", true], ["/english/reviews", false], ["/english/review/x", false]];
  add(A, "표현 도우미: 러너 경로 세 곳은 시험 경로(막힘) — 비슷한 경로는 아님", examRows.every(([p, b]) => isPhraseHelperExamPath(p) === b) && PHRASE_HELPER_EXAM_PATHS.some((x) => x.re.source.includes("review")));
  const runner = src("../components/review-runner.tsx");
  const card = src("../components/review-today-card.tsx");
  add(A, "러너: usePhraseHelperBlock · 🔊는 onClick 안 speak만 · 프리페치·speakQueue·/api/tts 직접 호출 0 · 첫 적용 때 스트릭 이벤트", /usePhraseHelperBlock\(\)/.test(runner) && /onClick=\{\(\) => card\.speak && speak\(card\.speak\.text, card\.speak\.lang\)\}/.test(runner) && !/prefetchSpeech|speakQueue|prepareSpeech|\/api\/tts/.test(runner + card) && /STREAK_REFRESH_EVENT/.test(runner) && (runner.match(/speak\(/g) ?? []).length === 1);
  const reviewFiles = ["../lib/review-schedule.ts", "../lib/review-sources.ts", "../lib/review-server.ts", "../lib/review-contract.ts", "../app/api/review/[area]/route.ts", "../app/api/review/record/route.ts", "../components/review-runner.tsx", "../components/review-today-card.tsx", "../lib/review-quiz.ts", "../components/review-quiz-runner.tsx", "../app/english/review/page.tsx"].map(src);
  add(A, "AI 0: 복습 파일 어디에도 lib/ai·openai·callWithSchema·OPENAI_API_KEY 없음", reviewFiles.every((f) => !/from "[^"]*\/ai\/|from "openai"|callWithSchema|OPENAI_API_KEY/.test(f)));
  const eng = src("../lib/review-schedule.ts");
  const imports = [...eng.matchAll(/^import[^;]*from "([^"]+)"/gm)].map((m) => m[1]);
  // 사람별 기록(SPEC §29-8 4)으로 ./person-scope가 더해졌다 — 그 모듈 자체가 런타임 import 0이라 러너 번들 경계는 그대로
  const psImports = [...src("../lib/person-scope.ts").matchAll(/^import (?!type )[^;]*from "([^"]+)"/gm)].map((m) => m[1]);
  add(A, "번들 경계: 엔진의 런타임 import는 ./kst·./person-scope뿐(person-scope는 런타임 import 0 — 러너가 값으로 import)", imports.length === 2 && imports[0] === "./kst" && imports[1] === "./person-scope" && psImports.length === 0, imports.join(","));
  const contract = src("../lib/review-contract.ts");
  add(A, "계약: 타입 전용(import type만)", [...contract.matchAll(/^import (?!type )/gm)].length === 0);
  // 일본어 러너 본문은 사람별 기록(§29-8 5)으로 components/area-pages/ja-daily-pages.tsx(JaReviewBody)로 옮겼다 — 페이지(옛 경로·사람 경로)는 force-dynamic 얇은 껍데기
  const jaReviewPage = src("../app/japanese/review/page.tsx");
  const jaReviewBody = src("../components/area-pages/ja-daily-pages.tsx");
  // 은우 영어 러너 본문도 사람별 기록 P2(§29-9 5)로 components/area-pages/english-pages.tsx(EnglishReviewBody)로 옮겼다
  const enPagesSrc = src("../components/area-pages/english-pages.tsx");
  const pages = [`${src("../app/english/review/page.tsx")}\n${enPagesSrc}`, `${jaReviewPage}\n${jaReviewBody}`, src("../app/toeic/review/page.tsx")];
  add(A, "러너 페이지 셋: force-dynamic · loadReviewQueue · 영역 맞음 · 은우는 문제 맞히기 러너(§23-11)", ["appa", "mama", "eunwoo"].every((p) => /export const dynamic = "force-dynamic"/.test(src(`../app/${p}/japanese/review/page.tsx`))) && pages.every((p) => /export const dynamic = "force-dynamic"/.test(p) && /loadReviewQueue\(/.test(p)) && /loadReviewQueue\("english"/.test(pages[0]) && /loadReviewQueue\("japanese"/.test(pages[1]) && /loadReviewQueue\("toeic"/.test(pages[2]) && /<ReviewQuizRunner/.test(pages[0]) && /buildEnglishReviewQuiz\(q\.cards, books, today\)/.test(pages[0]) && !/ReviewRunner\b/.test(pages[0].replace(/ReviewQuizRunner/g, "")));
  const hubs = [enPagesSrc, "../app/japanese/page.tsx", "../app/toeic/page.tsx"].map((f, i) => (i === 0 ? f : src(f)));
  add(A, "허브 셋에 오늘의 복습 카드(영역·말투 맞음 — 은우 영어 허브 몸통은 그 사람 view로)", /<ReviewTodayCard area="english" tone="kid" view=\{view\} \/>/.test(hubs[0]) && /<EnglishHubBody view=\{ownerView\("eunwoo-english"\)\} \/>/.test(src("../app/english/page.tsx")) && /<ReviewTodayCard area="japanese" tone="adult" \/>/.test(hubs[1]) && /<ReviewTodayCard area="toeic" tone="adult" \/>/.test(hubs[2]));
  const rec = src("../app/api/review/record/route.ts");
  add(A, "기록 라우트: 키 검사 없음 · zod 양방향 계약 · 영역-키 불일치 400", !/OPENAI_API_KEY/.test(rec) && /requestMatchesSchema/.test(rec) && /isReviewItemKeyOfArea\(v\.itemKey, v\.area\)/.test(rec));
}

// ---------------------------------------------------------------------------
// 12) 결정성 — 같은 입력이면 같은 출력(두 번 돌려 비교)
// ---------------------------------------------------------------------------
{
  const A = "결정성";
  const run = () => {
    const cands = Array.from({ length: 40 }, (_, i) => cand(`ja-word:w${(i * 7) % 40}`, (i % 4) + 1, i % 5 === 0 ? 1 : 0));
    let schedules: ReviewScheduleRecord[] = [];
    let day = TODAY;
    const log: string[] = [];
    for (let d = 0; d < 10; d++) {
      const q = buildReviewQueue({ candidates: cands, schedules, todayKst: day });
      for (const [i, e] of q.entries.entries()) {
        const prev = schedules.find((s) => s.itemKey === e.itemKey) ?? null;
        const out = decideReview(prev, { area: "japanese", itemKey: e.itemKey, outcome: { hintLevel: (i % 4) as ReviewHintLevel, judge: JG[i % 3] }, todayKst: day, nowIso: `${day}T03:00:00.000Z` });
        schedules = [...schedules.filter((s) => s.itemKey !== e.itemKey), out.record];
      }
      log.push(`${day}:${q.entries.length}:${q.dueCount}`);
      day = shiftDateString(day, 1);
    }
    return { log: log.join("|"), state: JSON.stringify(schedules.map((s) => [s.itemKey, s.step, s.dueOn]).sort()) };
  };
  const a = run();
  const b = run();
  add(A, "10일 시뮬레이션 두 번 → 같은 큐·같은 일정", a.log === b.log && a.state === b.state, a.log.slice(0, 80));
  add(A, "시뮬레이션: 매일 상한 20 이하 · 첫날 40개 중 20개", a.log.split("|").every((x) => Number(x.split(":")[1]) <= 20) && a.log.startsWith(`${TODAY}:20:40`), a.log.slice(0, 40));
}

// ---------------------------------------------------------------------------
// 13) 엄마의 생활영어(mom-sentence) — 레슨에서 결과가 난 말하기 문장만, 끝낸 다음 날부터
// ---------------------------------------------------------------------------
{
  {
    const blocks = [{ id: "b1", week: 5, frame: { text: "I would like ~", slots: [] }, sentences: [{ id: "b1-s0", role: "core", en: "I would like tea.", ko: "차 주세요.", chunks: ["I would like", "tea."] }, { id: "b1-d0", role: "dialog", en: "Here.", ko: "여기요.", chunks: ["Here."] }] }];
    const lessons = [{ id: "c1", lessonId: "w5-d1", startedAt: "2026-10-10T03:00:00.000Z", finishedAt: "2026-10-10T03:05:00.000Z", checks: [{ sentenceId: "b1-s0", verdict: "retry", transcript: "x", hintLevel: 0 }] }];
    const items = momSentenceItems(blocks as never, lessons as never, []);
    add("엄마", "끝낸 말하기 문장만·dialog 제외·다음 날부터·틀림 1", items.length === 1 && items[0].card.itemKey === "mom-sentence:b1-s0" && items[0].stats.firstDueOn === "2026-10-11" && items[0].stats.wrongCount === 1, JSON.stringify(items[0]?.stats));
  }
}

// ---------------------------------------------------------------------------
// 14) 은우 문제 맞히기(§23-11, 2026-10-25) — 보기 생성 · 순서 · 자동 채점 매핑 · 다른 영역 카드 불변 · 배선
// ---------------------------------------------------------------------------
{
  const A = "은우 문제 맞히기";
  const ent = (word: string) => ({ word, meanings: [{ ko: `${word}-뜻` }], definitionEn: `Something known as ${word.trim().toLowerCase()} here.`, imageEmoji: null });
  const card = (word: string) => englishWordItems([{ id: "tmp", titleKo: "t", createdAt: NOW, entries: [ent(word)] }], [ses(NOW, [[word, true, true]])])[0].card;
  const keyOf = (w: string) => w.trim().replace(/\s+/g, " ").toLowerCase();
  const distinct = (xs: string[]) => new Set(xs.map(keyOf)).size === xs.length;
  add(A, "보기 수 = 단어장 시험과 같은 5 · 최소 2", REVIEW_QUIZ_CHOICE_COUNT === DEFAULT_CHOICE_COUNT && DEFAULT_CHOICE_COUNT === 5 && REVIEW_QUIZ_MIN_CHOICES === 2);

  // ① 같은 DAY에 다른 단어가 충분 — 5지 전부 그 DAY에서, 정답 포함·서로 다름
  const day1 = { id: "d1", titleKo: "DAY 01", createdAt: "2026-09-01T00:00:00.000Z", entries: ["cat", "dog", "bird", "fish", "frog", "duck", "lion"].map(ent) };
  const other = { id: "d0", titleKo: "DAY 00", createdAt: "2026-08-01T00:00:00.000Z", entries: ["moon", "star", "sun", "sky"].map(ent) };
  const c1 = card("cat");
  const b1 = buildEnglishReviewQuiz([c1], [other, day1], TODAY);
  const ch1 = b1.questions[0]?.choices ?? [];
  add(A, "같은 DAY가 넉넉하면 5지 · 정답 포함 · 서로 다름 · 오답은 전부 같은 DAY", ch1.length === 5 && ch1.includes("cat") && distinct(ch1) && ch1.every((w) => day1.entries.some((e) => e.word === w)), ch1.join(","));

  // ② 같은 DAY가 모자라면 다른 단어장으로 채움(같은 DAY 단어는 전부 들어간다)
  const day2 = { id: "d2", titleKo: "DAY 02", createdAt: "2026-09-10T00:00:00.000Z", entries: ["kite", "drum", "ball"].map(ent) };
  const b2 = buildEnglishReviewQuiz([card("kite")], [other, day2], TODAY);
  const ch2 = b2.questions[0]?.choices ?? [];
  add(A, "같은 DAY가 모자라면 다른 단어장 단어로 채워 5지 · 같은 DAY 단어(drum·ball) 전부 포함", ch2.length === 5 && ch2.includes("kite") && ch2.includes("drum") && ch2.includes("ball") && distinct(ch2) && ch2.filter((w) => other.entries.some((e) => e.word === w)).length === 2, ch2.join(","));

  // ③ 대소문자·공백만 다른 같은 단어는 한 번 · 정답과 같은 단어(Cat)는 오답이 아님
  const dupDay = { id: "d3", titleKo: "DAY 03", createdAt: "2026-09-20T00:00:00.000Z", entries: ["cat", "Cat", "Apple", "apple ", "APPLE", "pig"].map(ent) };
  const ch3 = buildEnglishReviewQuiz([card("cat")], [dupDay], TODAY).questions[0]?.choices ?? [];
  add(A, "중복 접기 — 대소문자·공백만 다른 단어 한 번, 정답의 다른 표기는 보기에서 빠짐 → 있는 만큼(3지)", ch3.length === 3 && distinct(ch3) && ch3.filter((w) => keyOf(w) === "cat").length === 1 && ch3.includes("cat"), ch3.join(","));

  // ④ 전체에 단어가 둘뿐 → 2지 · 하나뿐 → 문항에서 빠지고 skipped
  const two = buildEnglishReviewQuiz([card("cat")], [{ id: "x", titleKo: "x", createdAt: NOW, entries: ["cat", "dog"].map(ent) }], TODAY);
  const one = buildEnglishReviewQuiz([card("cat")], [{ id: "y", titleKo: "y", createdAt: NOW, entries: ["cat"].map(ent) }], TODAY);
  add(A, "단어 둘뿐이면 2지 · 하나뿐이면 빼고 skipped 1(문제가 서지 않음)", two.questions[0]?.choices.length === 2 && two.skipped === 0 && one.questions.length === 0 && one.skipped === 1);

  // ⑤ 결정성·순서 — 같은 날 다시 열면 같은 보기·같은 순서, 남은 카드만 와도 앞뒤 같음, 날이 바뀌면 순서가 섞임
  const words = ["cat", "dog", "bird", "fish", "frog", "duck", "lion"];
  const cards = words.map(card);
  const r1 = buildEnglishReviewQuiz(cards, [day1], TODAY);
  const r2 = buildEnglishReviewQuiz(cards, [day1], TODAY);
  add(A, "같은 날 두 번 → 같은 보기·같은 순서(서버 고정 — hydration 안전)", JSON.stringify(r1) === JSON.stringify(r2));
  const order = r1.questions.map((x) => x.card.itemKey);
  const subset = buildEnglishReviewQuiz(cards.filter((_, i) => i % 2 === 0), [day1], TODAY).questions.map((x) => x.card.itemKey);
  add(A, "남은 카드만 와도 서로의 앞뒤가 같다(같은 날 다시 열기)", JSON.stringify(subset) === JSON.stringify(order.filter((k) => subset.includes(k))), subset.join(","));
  const days = Array.from({ length: 6 }, (_, i) => buildEnglishReviewQuiz(cards, [day1], shiftDateString(TODAY, i)).questions.map((x) => x.card.itemKey).join(","));
  const queueOrder = cards.map((c) => c.itemKey).join(",");
  add(A, "출제 순서는 무작위(날마다 다른 순서가 나오고, 큐 순서 그대로가 매일은 아님) · 문항 수 = 카드 수", new Set(days).size >= 3 && days.some((d) => d !== queueOrder) && r1.questions.length === cards.length, days[0]);
  add(A, "en-word가 아닌 카드는 무시(다른 영역 카드를 넘겨도 문항 0)", buildEnglishReviewQuiz([{ ...c1, kind: "ja-word", itemKey: "ja-word:猫" }], [day1], TODAY).questions.length === 0);
  add(A, "문항 카드 = 큐 카드 그대로 · 문제 글(q.cue)에 한국어 없음 — 한국어 뜻은 answer.sub에만", r1.questions.every((x) => cards.includes(x.card) && x.cue !== null && !/[가-힣]/.test(x.cue)));

  // ⑤-1 QA english_review-quiz_1 P3-A — 같은 뜻 오답(같은 정의·유의어 연결)은 보기에서 빠진다
  const rel = (kind: string, word: string) => ({ kind, word, glossKo: null, source: "user", linkedNo: null, linkedMeaningIndex: null });
  const wE = (word: string, def: string | null, meaningRel: ReturnType<typeof rel>[] = [], entryRel: ReturnType<typeof rel>[] = []) => ({ word, meanings: [{ ko: `${word}-뜻`, related: meaningRel }], definitionEn: def, imageEmoji: null, related: entryRel });
  const synDay = { id: "s1", titleKo: "DAY 10", createdAt: "2026-09-25T00:00:00.000Z", entries: [
    wE("big", "Of great size.", [rel("synonym", "huge"), rel("antonym", "small")]),
    wE("large", "of great  SIZE"),
    wE("huge", "Very, very big."),
    wE("grand", null, [], [rel("synonym", "Big")]),
    wE("small", "Not big."),
    wE("cat", "A pet."),
  ] };
  const synOther = { id: "s0", titleKo: "DAY 09", createdAt: "2026-09-01T00:00:00.000Z", entries: ["moon", "star", "sun", "sky", "cup"].map((w) => wE(w, `A ${w} thing.`)) };
  const bigCard = englishWordItems([synDay], [ses(NOW, [["big", true, true]])])[0].card;
  const sameSize = buildEnglishReviewQuiz([bigCard], [synOther, synDay], TODAY).questions[0]?.choices ?? [];
  add(A, "P3-A: 정답(big)과 정의가 같은 large(대소문자·공백·끝 마침표 무시)·유의어 huge(뜻 아래)·grand(상대 단어 쪽 단어 아래 연결)는 보기에 없다 · 반의어 small은 남을 수 있다 · 빠진 만큼 다른 단어장으로 5지", sameSize.length === 5 && sameSize.includes("big") && !["large", "huge", "grand"].some((w) => sameSize.includes(w)) && distinct(sameSize) && sameSize.includes("small") && sameSize.includes("cat"), sameSize.join(","));
  const hugeCard = englishWordItems([synDay], [ses(NOW, [["huge", true, true]])])[0].card;
  const fromHuge = buildEnglishReviewQuiz([hugeCard], [synOther, synDay], TODAY).questions[0]?.choices ?? [];
  add(A, "P3-A: 유의어 연결은 양방향 — 정답 huge면 big이 빠진다(정의가 다른 large는 남을 수 있다)", fromHuge.length === 5 && fromHuge.includes("huge") && !fromHuge.includes("big"), fromHuge.join(","));

  // ⑤-2 QA P3-B — 은우 문제 전용 가리기: 고정 길이 밑줄·파생형·구 굴절형·하이픈/공백 변형. 공용 maskAnswerInCue는 그대로
  const kidRows: [string, string, string][] = [
    ["A dog is a pet. Dogs bark.", "dog", "A ____ is a pet. ____ bark."],
    ["An elephant is big.", "elephant", "An ____ is big."],
    ["Feeling happy: happiness, happily, happier.", "happy", "Feeling ____: ____, ____, ____."],
    ["She looks after the baby. He looked  after it.", "look after", "She ____ the baby. He ____ it."],
    ["Ice-cream is cold. Ice  cream melts. I like icecream.", "ice cream", "____ is cold. ____ melts. I like ____."],
    ["Ice cream is cold.", "ice-cream", "____ is cold."],
    ["Careful people take care.", "care", "____ people take ____."],
    ["A category of cats.", "cat", "A category of ____."],
  ];
  const kidBad = kidRows.filter(([cue, ans, want]) => maskAnswerForKidQuiz(cue, ans) !== want);
  add(A, `P3-B: 은우 가리기 반례 ${kidRows.length}행(고정 밑줄 ${JSON.stringify(KID_QUIZ_MASK)}·파생형·구 굴절·하이픈/공백·낱말 경계)`, kidBad.length === 0 && KID_QUIZ_MASK === "____", kidBad.map(([c, a]) => `${a}: ${maskAnswerForKidQuiz(c, a)}`).join(" / "));
  add(A, "P3-B: 공용 maskAnswerInCue는 그대로(글자 수 밑줄 — 힌트 사다리 카드)", maskAnswerInCue("A dog is a pet.", "dog") === "A ___ is a pet." && maskAnswerInCue("An elephant is big.", "elephant") === "An ________ is big.");
  const happyBook = { id: "h1", titleKo: "DAY 11", createdAt: NOW, entries: [wE("happy", "Full of happiness; smiling happily."), wE("sad", "Not glad."), wE("cat", "A pet.")] };
  const happyQ = buildEnglishReviewQuiz(englishWordItems([happyBook], [ses(NOW, [["happy", true, true]])]).map((i) => i.card), [happyBook], TODAY).questions[0];
  add(A, "P3-B: 문항 문제 글(q.cue)은 은우 가리기 결과 · 카드 단서(공용 가리기)는 그대로", happyQ?.cue === "Full of ____; smiling ____." && happyQ.card.cue.main === maskAnswerInCue("Full of happiness; smiling happily.", "happy"), happyQ?.cue ?? "");
  const noDefQ = buildEnglishReviewQuiz([card("cat")], [{ id: "nd", titleKo: "nd", createdAt: NOW, entries: [{ word: "cat", meanings: [{ ko: "고양이" }], definitionEn: null, imageEmoji: "🐱" }, ent("dog")] }], TODAY).questions[0];
  add(A, "정의가 없는 단어는 문제 글 null(그림만)", noDefQ?.cue === null);

  // ⑥ 자동 채점 매핑 — 첫 선택 정답 = 힌트 없이 got · 오답 = 정답 봄 forgot(→ 내일)
  const okO = reviewQuizOutcome("cat", "cat");
  const ngO = reviewQuizOutcome("dog", "cat");
  add(A, "채점: 정답 → {0, got} · 오답 → {3, forgot} · 대소문자 다른 글자는 정답 아님(보기는 정답 글자 그대로 실린다)", okO.hintLevel === 0 && okO.judge === "got" && ngO.hintLevel === 3 && ngO.judge === "forgot" && isReviewQuizCorrect("cat", "cat") && !isReviewQuizCorrect("Cat", "cat"));
  const apply = (prev: ReviewScheduleRecord | null, o: { hintLevel: ReviewHintLevel; judge: ReviewJudge }, day: string) => decideReview(prev, { area: "english", itemKey: "en-word:cat", outcome: o, todayKst: day, nowIso: `${day}T03:00:00.000Z` });
  const d1 = apply(null, okO, TODAY);
  const d2 = d1.kind === "applied" ? apply(d1.record, okO, shiftDateString(TODAY, 3)) : null;
  const d3 = d2 && d2.kind === "applied" ? apply(d2.record, ngO, shiftDateString(TODAY, 10)) : null;
  add(A, "간격 규칙 그대로: 처음 맞힘 3일 뒤 → 연속 맞힘 +2(14일) → 틀림 내일(단계 0)", d1.record.dueOn === shiftDateString(TODAY, 3) && d2?.record.dueOn === shiftDateString(TODAY, 3 + 14) && d3?.record.step === 0 && d3.record.dueOn === shiftDateString(TODAY, 11), `${d1.record.dueOn} ${d2?.record.dueOn} ${d3?.record.dueOn}`);
  const same = apply(d1.record, ngO, TODAY);
  add(A, "같은 날 같은 단어 두 번째 답은 already_today(바꾸지 않음)", same.kind === "already_today");

  // ⑦ 스트릭 한 판(reviewFullDays)은 기록만 본다 — 문제 맞히기로 남긴 기록도 같은 판정
  const sched = Array.from({ length: 5 }, (_, i) => {
    const r = decideReview(null, { area: "english", itemKey: `en-word:w${i}`, outcome: i % 2 ? ngO : okO, todayKst: TODAY, nowIso: NOW });
    return r.record;
  });
  add(A, "스트릭: 처음 들어온 5개를 문제 맞히기로 끝낸 날 = 한 판(기록 모양 같음) · 4개면 아님", reviewFullDays(sched).has(TODAY) && !reviewFullDays(sched.slice(0, 4)).has(TODAY));

  // ⑧ 다른 영역 카드 바이트 불변 — 이 회차 직전 커밋의 어댑터와 같은 산출(scripts/eval-review-fixture.ts 머리 주석)
  const snap = createHash("sha256").update(nonEnglishReviewSnapshot(reviewSourcesModule)).digest("hex").slice(0, 16);
  add(A, "일본어·토익·엄마 카드 불변 — 고정 입력 산출 sha256 = 직전 커밋 값", snap === "347f36549e6725a1", snap);
  add(A, "은우 카드 모양 불변 — 키 집합 그대로(보기는 카드가 아니라 문항에 붙는다)", JSON.stringify(Object.keys(c1).sort()) === JSON.stringify(["answer", "cue", "hint1", "hint2", "hint2Note", "itemKey", "kind", "sourceKo", "speak"]));

  // ⑨ 배선 — 은우 러너만 바뀌고 일본어·토익·엄마는 힌트 사다리 러너 그대로
  const qr = src("../components/review-quiz-runner.tsx");
  // 일본어·엄마 러너 본문은 components/area-pages(사람별 기록 §29-8 5)
  const otherPages = ["../components/area-pages/ja-daily-pages.tsx", "../app/toeic/review/page.tsx", "../components/area-pages/mom-pages.tsx"].map(src);
  add(A, "일본어·토익·엄마 페이지는 ReviewRunner 그대로 · 문제 맞히기 모듈 import 0", otherPages.every((p) => /import ReviewRunner from "@\/components\/review-runner"/.test(p) && !/review-quiz/.test(p)) && !/review-quiz/.test(src("../components/review-runner.tsx")));
  add(A, "문제 맞히기 러너: 채점은 reviewQuizOutcome 하나 · 표현 도우미 막음 · 스트릭 이벤트 · 자기 판정/힌트 버튼 없음", /reviewQuizOutcome\(choice, question\.card\.answer\.main\)/.test(qr) && /usePhraseHelperBlock\(\)/.test(qr) && /STREAK_REFRESH_EVENT/.test(qr) && !/review-judge-|review-hint|hintLevel:|judge: "/.test(qr));
  add(A, "러너 비용·hydration: 프리페치·speakQueue·/api/tts 0 · speak는 고르는 탭과 🔊 onClick에서만(2곳) · Math.random·Date 0", !/prefetchSpeech|speakQueue|prepareSpeech|\/api\/tts|Math\.random|new Date|Date\.now/.test(qr) && (qr.match(/speak\(/g) ?? []).length === 2 && /onClick=\{\(\) => speak\(answer, "en-US"\)\}/.test(qr));
  const rq = src("../lib/review-quiz.ts");
  add(A, "번들 경계: lib/review-quiz는 타입 import만(러너가 값으로 import)", [...rq.matchAll(/^import (?!type )/gm)].length === 0);
}

// ---------------------------------------------------------------------------
// 15) 일본어 🤔 헷갈린 단어 모음(§23-12, 2026-12-01) — 담기·합치기·원본 없음/읽기 실패·거르기·차례·인쇄 (데이터는 전부 지어낸 것)
// ---------------------------------------------------------------------------
async function weakWordChecks(): Promise<void> {
  const A = "헷갈린 단어";
  const { loadJaWeakWords } = await import("../lib/review-server");
  const h = (on: string, judge: ReviewJudge, hintLevel: ReviewHintLevel = 0) => ({ on, at: `${on}T03:00:00.000Z`, hintLevel, judge, step: 0 });
  const sc = (itemKey: string, history: ReturnType<typeof h>[], over: Partial<ReviewScheduleRecord> = {}): ReviewScheduleRecord => {
    const p = parseReviewItemKey(itemKey)!;
    const last = history[history.length - 1] ?? null;
    return { id: itemKey, area: REVIEW_KIND_AREA[p.kind], kind: p.kind, itemKey, step: 0, dueOn: TODAY, streak: 0, lastJudge: last?.judge ?? null, lastHintLevel: null, lastReviewedOn: last?.on ?? null, reviewCount: history.length, history, createdAt: NOW, updatedAt: NOW, ...over };
  };

  // ── 담기 조건 ──
  // 판정 조합 전수(길이 1~3, 3+9+27 = 39) — 독립 참조: got만 있으면 아니고, 횟수는 글자 수
  const combos: ReviewJudge[][] = JG.flatMap((a) => [[a], ...JG.flatMap((b) => [[a, b], ...JG.map((c) => [a, b, c])])]);
  const badCombo = combos.filter((js) => {
    const t = jaWeakTally(sc("ja-word:架空", js.map((j, i) => h(`2026-09-0${i + 1}`, j))));
    const u = js.filter((j) => j === "unsure").length;
    const f = js.filter((j) => j === "forgot").length;
    if (u + f === 0) return t !== null;
    const lastWeakIdx = js.reduce((m, j, i) => (j === "got" ? m : i), -1);
    return t === null || t.unsure !== u || t.forgot !== f || t.lastJudge !== js[js.length - 1] || t.lastWeakAt !== `2026-09-0${lastWeakIdx + 1}T03:00:00.000Z`;
  });
  add(A, `담기: 판정 조합 ${combos.length}개 전수 — 헷갈림·모름이 한 번이라도 있으면 담고 횟수·마지막 판정·마지막 헷갈린 시각이 맞다`, combos.length === 39 && badCombo.length === 0, badCombo.map((c) => c.join(">")).join(" "));
  const hint3 = decideReview(null, { area: "japanese", itemKey: "ja-n5-word:x1", outcome: { hintLevel: 3, judge: "got" }, todayKst: TODAY, nowIso: NOW });
  add(A, "담기: 힌트 3(정답 봄)은 판정이 got이어도 몰랐어요 1회", jaWeakTally(hint3.record)?.forgot === 1 && jaWeakTally(hint3.record)?.unsure === 0);
  const emptyHist = (lastJudge: ReviewJudge | null) => jaWeakTally(sc("ja-word:架空", [], { lastJudge, lastReviewedOn: "2026-09-05" }));
  add(A, "담기: 이력이 비면 lastJudge로 1회(unsure·forgot만) · got·null은 안 담음", emptyHist("unsure")?.unsure === 1 && emptyHist("forgot")?.forgot === 1 && emptyHist("forgot")?.lastOn === "2026-09-05" && emptyHist("got") === null && emptyHist(null) === null);
  add(A, "담기: 이력이 있으면 lastJudge로 더 세지 않는다", jaWeakTally(sc("ja-word:架空", [h("2026-09-01", "unsure")]))?.unsure === 1);
  const forgot = [h("2026-09-01", "forgot")];
  add(A, "제외: 한자·은우·토익·엄마 항목은 모르겠다고 했어도 안 담음", ["ja-kanji:架", "en-word:zig", "toeic-expr:zig zag", "toeic-template:zz", "toeic-island:isl-z", "mom-sentence:z1"].every((k) => jaWeakTally(sc(k, forgot)) === null) && jaWeakTally(sc("ja-n5-word:x1", forgot)) !== null);
  add(A, "이력은 최근 60줄 — 그보다 오래된 헷갈림은 세지 않음", jaWeakTally(normalizeReviewSchedule(sc("ja-word:架空", [h("2026-01-01", "forgot"), ...Array.from({ length: REVIEW_HISTORY_MAX }, (_, i) => h(shiftDateString("2026-02-01", i), "got"))]))!) === null);

  // ── 합치기 — 어댑터 산출(복습 카드와 같은 원본)로 ──
  const entry = (word: string, kana: string, ko: string[], ex: string | null = null) => ({ word, kana, meaningsKo: ko, imageEmoji: null, wordTokens: [{ surface: word, reading: kana }], ...(ex ? { example: { ja: ex, ko: `${ko[0]} 예문`, tokens: [{ surface: ex, reading: null }] } } : {}) });
  const books = [
    { id: "b-old", titleKo: "옛", createdAt: "2026-08-01T00:00:00.000Z", entries: [entry("青空橋", "あおぞらばし", ["옛 뜻"])] },
    { id: "b-new", titleKo: "새", createdAt: "2026-09-01T00:00:00.000Z", entries: [entry("青空橋", "あおぞらばし", ["푸른 다리"], "青空橋を渡る。"), entry("星海", "ほしうみ", ["별바다"]), entry("架空", "かくう", ["가공"]), entry("試験", "しけん", ["시험"])] },
  ];
  const quizzes = [ses("2026-09-02T00:00:00.000Z", [["青空橋", true, true], ["星海", true, true], ["架空", true, true], ["試験", false, true]])];
  const days = [{ day: 1, words: [{ id: "x1", written: "青空橋", reading: "あおぞらばし", meaningKo: "하늘다리" }, { id: "x2", written: "星海", reading: "せいかい", meaningKo: "별바다" }, { id: "x3", written: "架空", reading: "かくう", meaningKo: "가공" }] }];
  const sessions = [{ startedAt: "2026-09-01T00:00:00.000Z", finishedAt: "2026-09-01T00:10:00.000Z", vocabAnswers: ["x1", "x2", "x3"].map((wordId) => ({ wordId, correct: true })) }];
  const items = { daily: jaN5WordItems(days, sessions), book: japaneseWordItems(books, quizzes) };
  const schedules = [
    sc("ja-n5-word:x1", [h("2026-09-03", "unsure"), h("2026-09-10", "got")]),
    sc("ja-word:青空橋", [h("2026-09-04", "forgot"), h("2026-09-08", "unsure")]),
    sc("ja-n5-word:x2", [h("2026-09-05", "forgot")]),
    sc("ja-word:星海", [h("2026-09-06", "unsure"), h("2026-09-07", "unsure"), h("2026-09-09", "unsure"), h("2026-09-11", "got")]),
    sc("ja-n5-word:x3", [h("2026-09-12", "forgot")]),
    sc("ja-word:架空", [h("2026-09-12", "got")]),
    sc("ja-kanji:星", forgot),
    sc("ja-word:消失", forgot),
  ];
  const built = buildJaWeakWords({ schedules, items });
  const row = (word: string, reading: string) => built.words.find((w) => w.word === word && w.reading === reading);
  const bridge = row("青空橋", "あおぞらばし");
  add(A, "합치기: 표기+읽기 같음 → 한 줄 · 칩 둘 · 횟수 합 · 마지막 판정은 시각이 늦은 것(오늘의 일본어 9/10 got)", bridge?.sources.join(",") === "daily,book" && bridge.unsure === 2 && bridge.forgot === 1 && bridge.lastJudge === "got" && bridge.lastOn === "2026-09-10" && bridge.lastWeakAt === "2026-09-08T03:00:00.000Z", JSON.stringify(bridge).slice(0, 150));
  add(A, "합치기: 뜻이 다르면 둘 다 ' / ' · 같은 표기 여러 단어장은 최근 것(§23-5) · 예문은 단어장 쪽", bridge?.meaningKo === "하늘다리 / 푸른 다리" && bridge.example?.ja === "青空橋を渡る。");
  add(A, "합치기: 표기만 같고 읽기가 다르면 두 줄(뜻이 같아도)", row("星海", "ほしうみ")?.sources.join() === "book" && row("星海", "せいかい")?.sources.join() === "daily" && row("星海", "ほしうみ")?.unsure === 3);
  add(A, "합치기: 한쪽이 전부 맞혔으면 그쪽은 담기지 않는다(뜻 같으면 한 번) · 예문 없으면 null", row("架空", "かくう")?.sources.join() === "daily" && row("架空", "かくう")?.meaningKo === "가공" && row("架空", "かくう")?.example === null);
  const later = buildJaWeakWords({ schedules: [sc("ja-n5-word:x1", [h("2026-09-03", "got"), h("2026-09-04", "unsure")]), sc("ja-word:青空橋", [h("2026-09-08", "forgot")])], items }).words;
  const swapped = buildJaWeakWords({ schedules: [...schedules].reverse(), items });
  add(A, "합치기: 마지막 판정이 단어장 쪽이면 단어장 것 · 입력 순서가 바뀌어도 같은 산출", later.length === 1 && later[0].lastJudge === "forgot" && later[0].lastOn === "2026-09-08" && JSON.stringify(swapped) === JSON.stringify(built));
  add(A, "제외: 시험만 틀린 단어(복습 판정 없음)는 없음", !built.words.some((w) => w.word === "試験") && items.book.some((i) => i.card.answer.main === "試験" && i.stats.wrongCount === 1));
  add(A, "원본 없음: 일정만 있는 단어는 줄을 지어내지 않고 missing 1", built.missing === 1 && built.failed.length === 0 && built.words.length === 4 && !built.words.some((w) => w.word === "消失"));
  const broken = buildJaWeakWords({ schedules, items: { daily: items.daily, book: null } });
  add(A, "읽기 실패: 그 출처는 failed · missing에 세지 않음 · 다른 출처 줄은 그대로", broken.failed.join() === "book" && broken.missing === 0 && broken.words.length === 3 && broken.words.every((w) => w.sources.join() === "daily"));
  add(A, "카드 불변: 예문은 카드 밖(item.example) · 예문이 없으면 키도 없다", !("example" in items.book[0].card) && "example" in items.book[0] && !("example" in items.book[1]) && Object.keys(items.book[0].card).length === 9);

  // ── 서버 조립 — 등록부 재사용(가짜 저장소) ──
  const calls: string[] = [];
  const fake = (over: Record<string, unknown> = {}) => {
    const base: Record<string, () => Promise<unknown>> = {
      listReviewSchedules: async () => schedules,
      listJaVocabBooks: async () => books,
      listAllJaQuizzes: async () => quizzes,
      listJaDailyContent: async () => days.map((data) => ({ data })),
      listJaDailySessions: async () => sessions,
    };
    const all = { ...base, ...over } as Record<string, (...a: unknown[]) => Promise<unknown>>;
    return Object.fromEntries(Object.entries(all).map(([k, fn]) => [k, (...a: unknown[]) => (calls.push(`${k}(${a.join()})`), fn(...a))])) as unknown as NonNullable<Parameters<typeof loadJaWeakWords>[0]>;
  };
  const loaded = await loadJaWeakWords(fake());
  add(A, "서버: 등록부 출처로 같은 산출 · 일정은 japanese 영역만 · 한자 원본·쓰기 호출 0", JSON.stringify(loaded) === JSON.stringify(built) && calls.includes("listReviewSchedules(japanese)") && calls.every((c) => c.startsWith("list") && !/Kanji/.test(c)), calls.join(" "));
  const err = console.error;
  console.error = () => undefined;
  const boom = async () => {
    throw new Error("가짜 읽기 실패");
  };
  const part = await loadJaWeakWords(fake({ listJaDailyContent: boom }));
  const threw = await loadJaWeakWords(fake({ listReviewSchedules: boom })).then(() => false, () => true);
  console.error = err;
  add(A, "서버: 원본 읽기 실패 → failed=daily(missing에 안 셈) · 일정 읽기 실패 → 던짐(빈 목록 아님)", part.failed.join() === "daily" && part.missing === 1 && part.words.every((w) => w.sources.join() === "book") && threw);
  calls.length = 0;
  const none = await loadJaWeakWords(fake({ listReviewSchedules: async () => [sc("ja-word:架空", [h("2026-09-12", "got")]), sc("ja-kanji:星", forgot)] }));
  add(A, "서버: 담을 단어가 없으면 원본을 읽지 않는다(허브가 무거워지지 않게)", none.words.length === 0 && none.missing === 0 && calls.join() === "listReviewSchedules(japanese)");

  // ── 거르기·쿼리·차례 ──
  const base: JaWeakFilter = { src: "all", judge: "all", now: false };
  const got = (f: Partial<JaWeakFilter>, sort: JaWeakSort = "recent") => selectJaWeakWords(built.words, { ...base, ...f }, sort).map((w) => `${w.word}:${w.reading}`);
  add(A, "나중에 맞혀도 전체에는 남고 `아직`에서는 빠진다", got({}).includes("青空橋:あおぞらばし") && got({}).includes("星海:ほしうみ") && got({ now: true }).join(" ") === "架空:かくう 星海:せいかい", got({ now: true }).join(" "));
  add(A, "거르기: 출처(합친 줄은 양쪽에) · 판정(한 번이라도)", got({ src: "daily" }).length === 3 && got({ src: "book" }).length === 2 && got({ judge: "unsure" }).length === 2 && got({ judge: "forgot" }).length === 3);
  const all: JaWeakFilter[] = (["all", "daily", "book"] as const).flatMap((s) => (["all", "unsure", "forgot"] as const).flatMap((j) => [false, true].map((now) => ({ src: s, judge: j, now }))));
  // 독립 참조 — 줄마다 출처별 일정 키를 손으로 적고 판정 글자를 직접 센다(합친 값·bySource를 보지 않는다)
  const keysOf: Record<string, { daily?: string; book?: string }> = {
    "青空橋|あおぞらばし": { daily: "ja-n5-word:x1", book: "ja-word:青空橋" },
    "星海|せいかい": { daily: "ja-n5-word:x2" },
    "星海|ほしうみ": { book: "ja-word:星海" },
    "架空|かくう": { daily: "ja-n5-word:x3", book: "ja-word:架空" },
  };
  const badFilter = all.filter((f) => {
    const want = Object.entries(keysOf).flatMap(([key, k]) => {
      const hs = (f.src === "all" ? [k.daily, k.book] : [k[f.src]]).flatMap((ik) => schedules.find((x) => x.itemKey === ik)?.history ?? []);
      const n = (j: ReviewJudge) => hs.filter((x) => x.judge === j).length;
      const maxAt = hs.reduce((m, x) => (x.at > m ? x.at : m), "");
      const last = hs.find((x) => x.at === maxAt);
      const ok = n("unsure") + n("forgot") > 0 && (f.judge === "all" || n(f.judge) > 0) && (!f.now || last?.judge !== "got");
      return ok ? [`${key}/${n("unsure")}/${n("forgot")}/${last?.judge}/${last?.on}`] : [];
    });
    return JSON.stringify(filterJaWeakWords(built.words, f).map((w) => `${w.key}/${w.unsure}/${w.forgot}/${w.lastJudge}/${w.lastOn}`).sort()) !== JSON.stringify(want.sort());
  });
  const roundTrip = all.every((f) => {
    const q = new URLSearchParams(jaWeakFilterQuery(f));
    return JSON.stringify(parseJaWeakFilter((k) => q.get(k))) === JSON.stringify(f);
  });
  const weird = new URLSearchParams("src=kanji&judge=got&now=true");
  add(A, `거르기 조합 ${all.length}개 · 쿼리 왕복 · 기본은 빈 쿼리 · 모르는 값은 기본값`, all.length === 18 && badFilter.length === 0 && roundTrip && jaWeakFilterQuery(base) === "" && JSON.stringify(parseJaWeakFilter((k) => weird.get(k))) === JSON.stringify(base));
  add(A, "차례: 최근에 헷갈린 순(나중에 맞힌 날이 아니라 마지막으로 헷갈린 날) / 많이 헷갈린 순(같으면 표기 → 읽기)", got({}).join(" ") === "架空:かくう 星海:ほしうみ 青空橋:あおぞらばし 星海:せいかい" && got({}, "most").join(" ") === "星海:ほしうみ 青空橋:あおぞらばし 星海:せいかい 架空:かくう", `${got({}).join(" ")} // ${got({}, "most").join(" ")}`);
  const tie = [..."ウアイ"].map((w) => ({ ...built.words[0], key: w, word: w, reading: w }));
  add(A, "차례 결정성: 같은 시각·같은 횟수면 표기 순(입력 순서 무관)", JA_WEAK_SORTS.every((s) => sortJaWeakWords(tie, s).map((w) => w.word).join("") === "アイウ" && sortJaWeakWords([...tie].reverse(), s).map((w) => w.word).join("") === "アイウ"));

  // ── 출처별 집계(QA weak-words_1 P2-1) — 합친 줄을 출처로 거르면 그 출처의 값만 ──
  const mk = (daily: ReturnType<typeof h>[], book: ReturnType<typeof h>[]) => buildJaWeakWords({ schedules: [sc("ja-n5-word:x1", daily), sc("ja-word:青空橋", book)], items }).words;
  const pick = (ws: ReturnType<typeof mk>, f: Partial<JaWeakFilter>) => filterJaWeakWords(ws, { ...base, ...f });
  const p1 = mk([h("2026-09-05", "forgot")], [h("2026-09-10", "unsure")]);
  add(A, "출처별: 단어장 + 몰랐어요 = 단어장에서 몰랐던 것 — 오늘의 일본어에서만 몰랐으면 빠진다(거짓 포함 반례)", p1.length === 1 && pick(p1, { src: "book", judge: "forgot" }).length === 0 && pick(p1, { src: "daily", judge: "unsure" }).length === 0 && pick(p1, { src: "book", judge: "unsure" }).length === 1 && pick(p1, { src: "daily", judge: "forgot" }).length === 1 && pick(p1, { judge: "forgot" }).length === 1);
  const p2 = mk([h("2026-09-05", "unsure"), h("2026-09-30", "got")], [h("2026-09-20", "forgot")]);
  add(A, "출처별: 단어장 마지막이 몰랐어요면 단어장 + 아직에 남는다 — 오늘의 일본어에서 나중에 맞혀도(누락 반례), 전체 + 아직에서는 빠진다", pick(p2, { src: "book", now: true }).length === 1 && pick(p2, { src: "daily", now: true }).length === 0 && pick(p2, { now: true }).length === 0);
  const v1 = pick(p2, { src: "book" })[0];
  const v2 = pick(p2, { src: "daily" })[0];
  add(A, "출처별: 보이는 횟수·마지막 판정·날짜·칩·뜻·예문도 그 출처 것 · 전체에서만 합친다", v1.unsure === 0 && v1.forgot === 1 && v1.lastJudge === "forgot" && v1.lastOn === "2026-09-20" && v1.sources.join() === "book" && v1.meaningKo === "푸른 다리" && v1.example !== null && v2.unsure === 1 && v2.forgot === 0 && v2.lastJudge === "got" && v2.lastOn === "2026-09-30" && v2.sources.join() === "daily" && v2.meaningKo === "하늘다리" && v2.example === null && p2[0].sources.length === 2 && p2[0].meaningKo === "하늘다리 / 푸른 다리");
  // 차례 — 합친 값이면 青空橋가 앞, 단어장 값만 보면 星海가 앞이 되는 두 줄(최근·횟수 둘 다)
  const p3 = buildJaWeakWords({ schedules: [sc("ja-n5-word:x1", ["2026-09-20", "2026-09-21", "2026-09-22"].map((d) => h(d, "unsure"))), sc("ja-word:青空橋", [h("2026-09-03", "unsure")]), sc("ja-word:星海", [h("2026-09-04", "unsure"), h("2026-09-05", "unsure")])], items }).words;
  add(A, "출처별: 차례도 그 출처의 날짜·횟수로", JA_WEAK_SORTS.every((s) => selectJaWeakWords(p3, base, s)[0].word === "青空橋" && selectJaWeakWords(p3, { ...base, src: "book" }, s).map((w) => w.word).join() === "星海,青空橋"));
  const p4 = mk([h("2026-09-05", "unsure")], [h("2026-09-20", "got")]);
  add(A, "맞췄어요뿐인 출처: 전체의 마지막 판정에만 든다(횟수·칩·뜻·예문 0) · 그 출처로 거르면 없음 · 다른 출처로 거르면 그쪽 판정", p4[0].lastJudge === "got" && p4[0].lastOn === "2026-09-20" && p4[0].unsure === 1 && p4[0].sources.join() === "daily" && p4[0].meaningKo === "하늘다리" && p4[0].example === null && pick(p4, { now: true }).length === 0 && pick(p4, { src: "book" }).length === 0 && pick(p4, { src: "daily", now: true }).length === 1);
  const p5 = (book: Partial<ReviewScheduleRecord>) => buildJaWeakWords({ schedules: [sc("ja-n5-word:x1", [h("2026-09-05", "unsure")]), sc("ja-word:없는말", [], book)], items });
  add(A, "맞췄어요뿐인 항목은 원본이 없어도 원본 없음으로 세지 않는다 · 빈 이력 lastJudge=got도 줄을 만들지 않는다", p5({ lastJudge: "got" }).missing === 0 && p5({ lastJudge: "got" }).words.length === 1 && p5({ lastJudge: "forgot" }).missing === 1 && buildJaWeakWords({ schedules: [sc("ja-word:青空橋", [h("2026-09-05", "got")])], items }).words.length === 0);
  calls.length = 0;
  const p6 = await loadJaWeakWords(fake({ listReviewSchedules: async () => [sc("ja-n5-word:x1", [h("2026-09-05", "unsure")]), sc("ja-word:青空橋", [h("2026-09-20", "got")])] }));
  add(A, "서버: 맞췄어요뿐인 출처의 원본도 읽어 마지막 판정에 넣는다", calls.some((c) => c.startsWith("listJaVocabBooks")) && p6.words.length === 1 && p6.words[0].lastJudge === "got");

  // ── 깨진 예문(QA weak-words_1 P2-2) — 예문만 빼고, 복습 카드·큐는 예문이 아예 없을 때와 글자까지 같다 ──
  const tk = [{ surface: "青空橋だ。", reading: null }];
  const brokenEx: unknown[] = [undefined, null, "글자", 7, true, [], {}, { ja: "", ko: "", tokens: [] }, { ja: "  ", ko: "x", tokens: tk }, { ja: "あ。", ko: "x" }, { ko: "x", tokens: [] }, { ja: "あ。", ko: "x", tokens: null }, { ja: "あ。", ko: "x", tokens: "あ" }, { ja: "あ。", ko: "x", tokens: [] }, { ja: "あ。", ko: "x", tokens: [null] }, { ja: "あ。", ko: "x", tokens: [{ reading: null }] }, { ja: "あ。", ko: "x", tokens: [{ surface: "あ。", reading: 3 }] }, { ja: "あ。", ko: "x", tokens: [{ surface: "あ。" }] }, { ja: 3, ko: "x", tokens: tk }, { ja: ["あ"], ko: "x", tokens: tk }, { ja: "あ。", ko: null, tokens: tk }];
  const exBooks = (example: unknown) => [{ ...books[1], entries: [{ ...books[1].entries[0], example }, books[1].entries[1]] }];
  const bare = JSON.stringify(japaneseWordItems(exBooks(undefined), quizzes));
  const badEx = brokenEx.filter((x) => {
    try {
      return JSON.stringify(japaneseWordItems(exBooks(x), quizzes)) !== bare;
    } catch {
      return true;
    }
  });
  add(A, `깨진 예문 ${brokenEx.length}가지: 던지지 않고 예문만 뺀다 — 단어·통계는 예문이 없을 때와 같다`, badEx.length === 0 && JSON.parse(bare).length === 2, badEx.map((x) => JSON.stringify(x)).join(" "));
  const okEx = japaneseWordItems(exBooks({ ja: "青空橋だ。", ko: "", tokens: tk }), quizzes);
  add(A, "멀쩡한 예문은 그대로 싣는다(뜻이 빈 글자여도)", JSON.stringify(okEx[0].example) === JSON.stringify({ ja: "青空橋だ。", ko: "", tokens: tk }) && okEx[0].example?.tokens !== tk);
  const { loadReviewQueue } = await import("../lib/review-server");
  const queueWith = (x: unknown) => loadReviewQueue("japanese", TODAY, fake({ listJaVocabBooks: async () => exBooks(x), listJaKanji: async () => [], listJaKanjiQuizzes: async () => [] }));
  const queue0 = await queueWith(undefined);
  const queues = await Promise.all(brokenEx.map(queueWith));
  add(A, "깨진 예문: 오늘의 복습 큐 불변(실패 출처 0)", queue0.failedSources === 0 && queue0.cards.some((c) => c.kind === "ja-word") && queues.every((q) => JSON.stringify(q) === JSON.stringify(queue0)), `${queue0.failedSources} ${queue0.cards.length}`);

  // ── 고른 출처를 못 읽었으면 비었다고 하지 않는다 ──
  add(A, "실패 출처로 거름: 그 출처(또는 전체)는 '다 읽음'이 아니다 — 다른 출처는 다 읽은 것", !jaWeakSelectionRead(["book"], "book") && !jaWeakSelectionRead(["book"], "all") && jaWeakSelectionRead(["book"], "daily") && jaWeakSelectionRead([], "all") && jaWeakSelectionRead([], "book"));

  // ── 화면·인쇄 배선 ──
  const view = src("../components/ja-weak-view.tsx");
  const css = src("../components/ja-weak-view.module.css");
  const page = src("../app/japanese/weak/page.tsx");
  add(A, "인쇄 목록 = 화면 목록 — 같은 shown 배열을 두 번 그린다(다른 배열·slice 없음)", (view.match(/shown\.map\(/g) ?? []).length === 2 && (view.match(/selectJaWeakWords\(/g) ?? []).length === 1 && !/words\.map\(|\.slice\(|\.sort\(/.test(view));
  add(A, "화면: 못 읽은 출처로 0개면 '이 조건에 맞는 단어가 없어요'·'0개'를 화면·인쇄 모두 감춘다 · 긴 루비는 칸 안에서만 옆으로", /const unknownEmpty = shown\.length === 0 && !jaWeakSelectionRead\(list\.failed, filter\.src\)/.test(view) && (view.match(/!unknownEmpty && /g) ?? []).length === 3 && /\.text \{[^}]*overflow-x: auto/.test(css) && /\.exampleJa \{[^}]*overflow-x: auto/.test(css));
  add(A, "인쇄: window.print · 비면 버튼 꺼짐 · 머리글 되풀이 · 줄 안 잘림 · 화면 묶음과 페이지 머리 숨김 · 예문은 체크일 때만", /disabled=\{shown\.length === 0\} onClick=\{\(\) => window\.print\(\)\}/.test(view) && /display: table-header-group/.test(css) && /break-inside: avoid/.test(css) && /\$\{s\.wrap\} print-hide/.test(view) && /<header className="print-hide/.test(page) && /useState\(false\)/.test(view) && /withExample && w\.example/.test(view));
  add(A, "다른 화면 인쇄 불변: 모듈 CSS에 :global·@page·요소 선택자 없음 · 색은 토큰만", !/:global|@page|#[0-9a-f]{3,6}\b/i.test(css));
  add(A, "비용·hydration 0: 프리페치·speakQueue·fetch·Date·localStorage 없음 · speak는 🔊 onClick 한 곳", !/prefetchSpeech|speakQueue|fetch\(|new Date|Date\.now|localStorage/.test(view) && (view.match(/speak\(/g) ?? []).length === 1 && /onClick=\{\(\) => w\.speak && speak\(/.test(view));
  const pure = src("../lib/ja-weak-words.ts");
  add(A, "번들 경계: 순수 모듈은 타입 import만 · 새 저장 쓰기·AI 0", [...pure.matchAll(/^import (?!type )/gm)].length === 0 && [pure, view, page, src("../components/ja-weak-card.tsx"), src("../app/api/japanese/weak/route.ts")].every((f) => !/from "[^"]*\/ai\/|openai|OPENAI_API_KEY|applyReviewOutcome|recordReview/.test(f)));
  add(A, "들어가는 길 셋 · 오류 상태 · force-dynamic · 복습 끝 링크는 일본어만", /<JaWeakCard \/>/.test(src("../app/japanese/page.tsx")) && /href="\/japanese\/weak"/.test(src("../components/ja-daily-home.tsx")) && /summaryLink: \{ href: "\/japanese\/weak"/.test(src("../components/area-pages/ja-daily-pages.tsx")) && /isOwner \? \{ summaryLink/.test(src("../components/area-pages/ja-daily-pages.tsx")) && ["toeic", "mom", "english"].every((a) => !/summaryLink|japanese\/weak/.test(src(`../app/${a}/review/page.tsx`))) && !/summaryLink|japanese\/weak/.test(src("../components/area-pages/mom-pages.tsx")) && /data-testid="ja-weak-error"/.test(page) && /dynamic = "force-dynamic"/.test(page));
}

// ---------------------------------------------------------------------------
void (async () => {
await recordChecks();
await weakWordChecks();

// ── 사람별 기록(SPEC §29-8 4) — 문서 id·판정·출처·사람 파라미터 ──
{
  const A = "사람별";
  const { reviewSourcesFor, parseReviewPerson } = await import("../lib/review-server");
  const ownerId = reviewDocId("japanese", "ja-word:猫");
  add(A, "문서 id — 주인은 옛 id 그대로(person 생략·주인 명시 같음) · 다른 사람만 사람 접미", reviewDocId("japanese", "ja-word:猫", "appa") === ownerId && reviewDocId("japanese", "ja-word:猫", "mama") !== ownerId && reviewDocId("japanese", "ja-word:猫", "mama").startsWith(ownerId) && reviewDocId("mom", "mom-sentence:b1-s0", "mama") === reviewDocId("mom", "mom-sentence:b1-s0"), reviewDocId("japanese", "ja-word:猫", "mama"));
  const D = "2026-10-03";
  const appaRec = decideReview(null, { area: "japanese", itemKey: "ja-word:猫", outcome: { hintLevel: 0, judge: "got" }, todayKst: "2026-10-01", nowIso: "2026-10-01T03:00:00.000Z" });
  const mamaOnAppa = appaRec.kind === "applied" ? decideReview(appaRec.record, { area: "japanese", itemKey: "ja-word:猫", outcome: { hintLevel: 0, judge: "got" }, todayKst: D, nowIso: `${D}T03:00:00.000Z`, person: "mama" }) : null;
  add(
    A,
    "판정 — 다른 사람 일정은 바탕으로 쓰지 않는다(엄마는 새 일정 · 사람 접미 id · person 적음) · person 생략 새 일정엔 person 없음",
    appaRec.kind === "applied" && !("person" in appaRec.record) && appaRec.record.id === ownerId && !!mamaOnAppa && mamaOnAppa.kind === "applied" && mamaOnAppa.record.person === "mama" && mamaOnAppa.record.id !== ownerId && mamaOnAppa.record.history.length === 1,
    mamaOnAppa ? JSON.stringify({ id: mamaOnAppa.record.id, n: mamaOnAppa.record.history.length }) : "",
  );
  const nm = normalizeReviewSchedule(JSON.parse(JSON.stringify(mamaOnAppa && mamaOnAppa.kind === "applied" ? mamaOnAppa.record : {})));
  add(A, "정규화 왕복 — person 유지 · id는 사람 규칙으로 다시 계산", !!nm && nm.person === "mama" && nm.id === reviewDocId("japanese", "ja-word:猫", "mama"), nm ? nm.id : "null");
  add(
    A,
    "출처 — 주인 아닌 사람은 사람별 기록 출처만(일본어는 오늘의 일본어 N5 단어 · 엄마는 생활영어 문장 · 은우 영어는 P2로 단어장 시험 단어) · 토익은 주인만",
    reviewSourcesFor("japanese", "mama").length >= 1 && reviewSourcesFor("japanese", "mama").length < reviewSourcesFor("japanese", "appa").length && reviewSourcesFor("mom", "appa").length >= 1 && reviewSourcesFor("toeic", "mama").length === 0 && reviewSourcesFor("english", "appa").map((r) => r.kind).join() === "en-word" && reviewSourcesFor("english", "mama").length === reviewSourcesFor("english", "eunwoo").length,
    `ja mama ${reviewSourcesFor("japanese", "mama").length}/${reviewSourcesFor("japanese", "appa").length}`,
  );
  add(
    A,
    "사람 파라미터 — 없으면 주인 · 열린 영역(일본어·엄마·은우 영어 P2)은 다른 사람 가능 · 토익의 다른 사람·모르는 값 400",
    JSON.stringify(parseReviewPerson(null, "japanese")) === '{"ok":true,"person":"appa"}' && parseReviewPerson("eunwoo", "japanese").ok && parseReviewPerson("appa", "mom").ok && !parseReviewPerson("mama", "toeic").ok && parseReviewPerson("appa", "english").ok && JSON.stringify(parseReviewPerson(null, "english")) === '{"ok":true,"person":"eunwoo"}' && !parseReviewPerson("x", "mom").ok && !parseReviewPerson("x", "english").ok,
  );
  // P1 배포분 Codex 리뷰 3(§29-9 13) — 기록 API는 그 사람에게 열린 종류만: 엄마·은우의 일본어 단어장·한자(ja-word·ja-kanji)는 400, 오늘의 일본어 N5 단어는 저장
  const { reviewKindOpenFor } = await import("../lib/review-server");
  const recSrc = src("../app/api/review/record/route.ts");
  add(
    A,
    "기록 종류 — 엄마·은우의 ja-word·ja-kanji 거부 · 아빠는 전부 · 영어 en-word는 셋 다(P2) · 라우트가 parseReviewItemKey → reviewKindOpenFor로 400",
    !reviewKindOpenFor("japanese", "mama", "ja-word") && !reviewKindOpenFor("japanese", "eunwoo", "ja-kanji") && reviewKindOpenFor("japanese", "appa", "ja-word") && reviewKindOpenFor("japanese", "appa", "ja-kanji") &&
      reviewSourcesFor("japanese", "mama").every((r) => reviewKindOpenFor("japanese", "mama", r.kind)) && (["eunwoo", "mama", "appa"] as const).every((p) => reviewKindOpenFor("english", p, "en-word")) &&
      /reviewKindOpenFor\(/.test(recSrc) && /parseReviewItemKey\(/.test(recSrc) && /이 사람의 복습 항목이 아니에요/.test(recSrc),
    "",
  );
  // §29-9 11 — 지워진 단어장의 영어 복습 항목은 "차례 온 것 전부"(reviewFullDays) 계산에서 뺀다(기록은 남김). 출처 집합이 없으면(null) 예전 그대로
  {
    const prev = "2026-10-04";
    const day = "2026-10-05"; // 단계 0의 간격(REVIEW_INTERVAL_DAYS[0]) 뒤 = 어제 본 항목이 오늘 차례
    const h = (on: string) => ({ on, step: 0, judge: "got", hintLevel: 0 });
    const mk = (k: string, history: ReturnType<typeof h>[]) => ({ id: `english-${k}`, area: "english", itemKey: `en-word:${k}`, step: 0, dueOn: day, lastReviewedOn: history[history.length - 1].on, lastJudge: "got", history, createdAt: `${prev}T00:00:00.000Z`, updatedAt: `${day}T00:00:00.000Z` }) as never;
    const live = ["cat", "dog"].map((w) => mk(w, [h(prev), h(day)])); // 어제 보고 오늘 차례 온 것을 오늘 다 풀었다
    const ghost = mk("ghost", [h(prev)]); // 지워진 단어장 단어 — 오늘 차례인데 큐에 다시 나오지 않아 풀 수 없다
    const liveKeys = new Set(["en-word:cat", "en-word:dog"]);
    const withGhost = reviewFullDays([...live, ghost]);
    const ignored = reviewFullDays([...live, ghost], liveKeys);
    // QA F1·Codex 4 반례 — A는 11-29 처음 복습(단계 0) → 12-01 차례, 12-01에 A + 새 B 복습(n=2). 그 뒤 A의 단어장을 지움 → 그날은 여전히 한 판
    {
      const A1 = { id: "english-a", area: "english", itemKey: "en-word:apple", step: 0, dueOn: "2026-12-01", lastReviewedOn: "2026-12-01", lastJudge: "got", history: [{ on: "2026-11-29", step: 0, judge: "got", hintLevel: 0 }, { on: "2026-12-01", step: 1, judge: "got", hintLevel: 0 }], createdAt: "2026-11-29T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" } as never;
      const B1 = { id: "english-b", area: "english", itemKey: "en-word:bear", step: 0, dueOn: "2026-12-02", lastReviewedOn: "2026-12-01", lastJudge: "got", history: [{ on: "2026-12-01", step: 0, judge: "got", hintLevel: 0 }], createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" } as never;
      const before = reviewFullDays([A1, B1]).has("2026-12-01");
      const afterDelete = reviewFullDays([A1, B1], new Set(["en-word:bear"])).has("2026-12-01");
      add(A, "지워진 단어장 반례(F1) — 그날 복습한 고아 항목은 계속 센다: 차례 1 + 새 1 복습 뒤 단어장 삭제 → 그날 여전히 한 판", before && afterDelete, `삭제 전=${before} 삭제 뒤=${afterDelete}`);
      // 단조성 — 출처 집합을 주면 판정 날짜 ⊇ 주지 않은 판정 날짜(무작위 400회, 시드 고정)
      let seed = 20261204;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
      const days = ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"];
      let badMono = "";
      for (let t = 0; t < 400 && badMono === ""; t++) {
        const n = 1 + Math.floor(rnd() * 8);
        const sched = Array.from({ length: n }, (_, i) => {
          const hist = days.filter(() => rnd() < 0.35).map((on) => ({ on, step: Math.floor(rnd() * 3), judge: "got", hintLevel: 0 }));
          if (hist.length === 0) hist.push({ on: days[Math.floor(rnd() * days.length)], step: 0, judge: "got", hintLevel: 0 });
          return { id: `english-r${i}`, area: "english", itemKey: `en-word:r${i}`, step: 0, dueOn: days[0], lastReviewedOn: hist[hist.length - 1].on, lastJudge: "got", history: hist, createdAt: `${days[0]}T00:00:00.000Z`, updatedAt: `${days[0]}T00:00:00.000Z` } as never;
        });
        const live = new Set(Array.from({ length: n }, (_, i) => `en-word:r${i}`).filter(() => rnd() < 0.5));
        const all = reviewFullDays(sched);
        const withLive = reviewFullDays(sched, live);
        for (const d of all) if (!withLive.has(d)) badMono = `시도 ${t}: ${d}`;
      }
      add(A, "지워진 단어장 단조성 — 출처 집합을 주면 판정 날짜가 넓어지기만 한다(무작위 400회)", badMono === "", badMono);
    }
    add(A, "지워진 단어장 항목 — 출처 집합을 주면 차례 셈에서 빠져 그날이 한 판 · 주지 않으면(null) 예전 판정 그대로", REVIEW_INTERVAL_DAYS[0] === 1 && !withGhost.has(day) && !reviewFullDays([...live, ghost], null).has(day) && ignored.has(day) && reviewFullDays(live).has(day), `기존=${withGhost.has(day)} 제외=${ignored.has(day)} 출처만=${reviewFullDays(live).has(day)}`);
  }
  const srv2 = src("../lib/review-server.ts");
  const rr = src("../app/api/review/[area]/route.ts") + src("../app/api/review/record/route.ts");
  add(A, "큐·기록 — loadReviewQueue가 그 사람 일정만 · 라우트 둘이 ?person=을 읽고 응답 모양은 그대로(person 빼고)", /reviewPersonOf\(/.test(srv2) && (rr.match(/parseReviewPerson\(/g) ?? []).length >= 2, "");
}

console.log("");
console.log("| 결과 | 영역 | 점검 항목 | 상세 |");
console.log("|------|------|-----------|------|");
for (const r of results) console.log(`| ${r.pass ? "PASS" : "FAIL"} | ${r.area} | ${r.check} | ${r.detail.replace(/\|/g, "\\|").slice(0, 160)} |`);
console.log("");
const failed = results.filter((r) => !r.pass);
if (failed.length > 0) {
  console.error(`FAIL — 오늘의 복습 ${failed.length}개 항목 실패.`);
  process.exit(1);
}
console.log(`PASS — 오늘의 복습 ${results.length}개 항목 통과 (실호출 0회 · 네트워크 0 · 저장소 쓰기 0).`);
})();
