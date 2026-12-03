/**
 * lib/en-talk-contract.ts — 🗽 매일 영어회화 **반입·저장·라우트 계약**(SPEC §28-5·§28-7·§28-8 · §28-11 4·5). 라우트·스토어·eval 공용.
 *
 * - 반입 zod `enTalkImportFileSchema`(형식 `en-talk/v1` — 일차 중복·빈 문장·구간 역전·남의 트랙 거부) + 결정 `decideEnTalkImport`
 *   (일차 단위 upsert — 해시 같으면 그대로, 파일에 없는 날은 지우지 않는다).
 * - 저장 레코드 `EnTalkContentRecord`(컬렉션 `enTalkContent`, 문서 id `d{day}`) · `EnTalkSessionRecord`(`enTalkSessions`, 문서 id = 클라이언트 id)
 *   + 두 백엔드 공용 정규화(모든 필드 — §19 소요시간 교훈).
 * - 세션 저장 zod `enTalkSessionSaveSchema` + 결정 `decideEnTalkSave` — 저장 계층이 원자 단위 **안에서** 부른다(하루 한 회차·순서·days 재계산·
 *   완강 확정 — §28-11 1·5).
 * - 라우트 응답 타입.
 *
 * ⚠️ 번들 경계: zod를 값으로 쓴다 — 화면은 `import type`만(판정·문장 키 같은 값은 lib/en-talk-plan·lib/en-talk-judge에서).
 */
import { z } from "zod";
import { kstDateString } from "./kst";
import { EN_TALK_VERDICTS, type EnTalkVerdict } from "./en-talk-judge";
import { EN_TALK_STEP_KEYS, enTalkDaysOf, enTalkTrackKey, type EnTalkNext, type EnTalkPlanSession, type EnTalkStepKey } from "./en-talk-plan";
import { enTalkProgressSessions, isFullEnTalkSession, type EnTalkPerson } from "./en-talk-streak";
import { decideFinalize, type MarketSubscriptionView, type StreakSubscriptionRecord } from "./streak-market";

// ---------------------------------------------------------------------------
// 내용(반입 파일 en-talk/v1)
// ---------------------------------------------------------------------------

export const EN_TALK_FORMAT = "en-talk/v1";
export const EN_TALK_SECTION_KINDS = ["model", "talk", "more"] as const;
export type EnTalkSectionKind = (typeof EN_TALK_SECTION_KINDS)[number];

export interface EnTalkClip {
  track: string;
  startMs: number;
  endMs: number;
}
export interface EnTalkLine {
  en: string;
  ko: string;
  speaker: "A" | "B" | null;
  clip: EnTalkClip | null;
}
export interface EnTalkItem {
  no: number;
  lines: EnTalkLine[];
}
export interface EnTalkSection {
  kind: EnTalkSectionKind;
  items: EnTalkItem[];
}
export interface EnTalkDay {
  day: number;
  title: string;
  key: { en: string; ko: string; clip: EnTalkClip | null };
  sections: EnTalkSection[];
}
export interface EnTalkImportFile {
  format: typeof EN_TALK_FORMAT;
  days: EnTalkDay[];
}

/** 반입 상한 4MB(§28-5) */
export const EN_TALK_IMPORT_MAX_BYTES = 4 * 1024 * 1024;
const TEXT_MAX = 400;

const text = (label: string) =>
  z
    .string()
    .max(TEXT_MAX)
    .refine((s) => s.trim() !== "", { message: `${label}이 비어 있어요` });
const clipSchema = z
  .object({ track: z.string().regex(/^en-talk-d\d{3}$/), startMs: z.number().int().min(0), endMs: z.number().int().min(1) })
  .refine((c) => c.startMs < c.endMs, { message: "구간이 거꾸로예요(startMs < endMs)" });
const lineSchema = z.object({ en: text("영어 문장"), ko: text("한국어 해석"), speaker: z.enum(["A", "B"]).nullable(), clip: clipSchema.nullable() });
const itemSchema = z.object({ no: z.number().int().min(1).max(99), lines: z.array(lineSchema).min(1).max(20) });
const sectionSchema = z.object({ kind: z.enum(EN_TALK_SECTION_KINDS), items: z.array(itemSchema).min(1).max(20) });
const daySchema = z
  .object({
    day: z.number().int().min(1).max(100),
    title: text("제목").pipe(z.string().max(200)),
    key: z.object({ en: text("핵심 문장"), ko: text("핵심 문장 해석"), clip: clipSchema.nullable() }),
    sections: z.array(sectionSchema).max(6),
  })
  .superRefine((d, ctx) => {
    // 구간은 그날 원음 트랙 안(§28-5) — 남의 날 트랙을 가리키면 거부
    const want = enTalkTrackKey(d.day);
    const clips: { path: (string | number)[]; clip: EnTalkClip | null }[] = [{ path: ["key", "clip"], clip: d.key.clip }];
    d.sections.forEach((s, si) => s.items.forEach((it, ii) => it.lines.forEach((l, li) => clips.push({ path: ["sections", si, "items", ii, "lines", li, "clip"], clip: l.clip }))));
    for (const c of clips) if (c.clip && c.clip.track !== want) ctx.addIssue({ code: "custom", path: c.path, message: `그날 트랙(${want})이 아니에요` });
  });

export const enTalkImportFileSchema: z.ZodType<EnTalkImportFile> = z
  .object({ format: z.literal(EN_TALK_FORMAT), days: z.array(daySchema).min(1).max(100) })
  .superRefine((f, ctx) => {
    const seen = new Set<number>();
    f.days.forEach((d, i) => {
      if (seen.has(d.day)) ctx.addIssue({ code: "custom", path: ["days", i, "day"], message: `일차 ${d.day}가 두 번 있어요` });
      seen.add(d.day);
    });
  }) as z.ZodType<EnTalkImportFile>;

export interface EnTalkContentRecord {
  /** `d{day}` */
  id: string;
  day: number;
  data: EnTalkDay;
  hash: string;
  importedAt: string;
}
export interface EnTalkImportResult {
  added: number;
  updated: number;
  unchanged: number;
}

export const enTalkDocId = (day: number): string => `d${day}`;

/** 키 순서와 무관한 JSON */
function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

export function enTalkHash(data: unknown): string {
  const s = canonicalJson(data);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x811c9dc5) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

/** 일차 단위 upsert(저장된 hash 필드로만 비교 — 문서를 다시 해시하지 않는다). 파일에 없는 날은 건드리지 않는다 */
export function decideEnTalkImport(
  file: EnTalkImportFile,
  existing: readonly Pick<EnTalkContentRecord, "id" | "hash">[],
  nowIso: string,
): { result: EnTalkImportResult; writes: EnTalkContentRecord[] } {
  const byId = new Map(existing.map((r) => [r.id, r.hash] as const));
  const result: EnTalkImportResult = { added: 0, updated: 0, unchanged: 0 };
  const writes: EnTalkContentRecord[] = [];
  for (const d of file.days) {
    const id = enTalkDocId(d.day);
    const hash = enTalkHash(d);
    const cur = byId.get(id);
    if (cur === hash) {
      result.unchanged += 1;
      continue;
    }
    result[cur === undefined ? "added" : "updated"] += 1;
    writes.push({ id, day: d.day, data: d, hash, importedAt: nowIso });
  }
  return { result, writes };
}

/** 내용 문서 정규화 — 깨진 문서는 null */
export function normalizeEnTalkContentRecord(raw: unknown, idHint?: string): EnTalkContentRecord | null {
  if (raw === null || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const day = Number(r.day);
  const data = r.data as EnTalkDay | undefined;
  if (!Number.isInteger(day) || day < 1 || day > 100 || !data || typeof data !== "object" || !Array.isArray(data.sections) || !data.key) return null;
  return { id: typeof r.id === "string" && r.id ? r.id : (idHint ?? enTalkDocId(day)), day, data, hash: typeof r.hash === "string" ? r.hash : "", importedAt: typeof r.importedAt === "string" ? r.importedAt : "" };
}

// ---------------------------------------------------------------------------
// 회차 기록
// ---------------------------------------------------------------------------

// 칸 이름은 화면이 값으로 쓰므로 순수 모듈(lib/en-talk-plan)에 두고 여기서 다시 내보낸다(화면 번들에 zod가 끼지 않게)
export { EN_TALK_STEP_KEYS, EN_TALK_STEP_TITLE, type EnTalkStepKey } from "./en-talk-plan";

export interface EnTalkCheck {
  sentenceKey: string;
  verdict: EnTalkVerdict;
  transcript: string | null;
}
export interface EnTalkSessionRecord {
  id: string;
  person: EnTalkPerson;
  subscriptionId: string;
  n: number;
  /** 배운 일차 — 서버가 계획으로 다시 계산해 저장한다(§28-11 5) */
  days: number[];
  replay: boolean;
  startedAt: string;
  finishedAt: string;
  steps: { key: EnTalkStepKey; done: boolean }[];
  checks: EnTalkCheck[];
}

const RID = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const ISO = z.string().datetime({ offset: true });
export const EN_TALK_SAVE_LIMITS = { checks: 3, transcriptMax: 400, nMax: 1000 } as const;
const SENTENCE_KEY_RE = /^d\d{1,3}-(key|(model|talk|more)-\d{1,2}-\d{1,2})$/;

export const enTalkSessionSaveSchema: z.ZodType<EnTalkSessionRecord> = z
  .object({
    id: RID,
    person: z.enum(["eunwoo", "mama", "appa"]),
    subscriptionId: RID,
    n: z.number().int().min(1).max(EN_TALK_SAVE_LIMITS.nMax),
    days: z.array(z.number().int().min(1).max(100)).max(4),
    replay: z.boolean(),
    startedAt: ISO,
    finishedAt: ISO,
    steps: z.array(z.object({ key: z.enum(EN_TALK_STEP_KEYS), done: z.boolean() }).strict()).length(EN_TALK_STEP_KEYS.length),
    checks: z
      .array(
        z
          .object({ sentenceKey: z.string().regex(SENTENCE_KEY_RE), verdict: z.enum(EN_TALK_VERDICTS), transcript: z.string().max(EN_TALK_SAVE_LIMITS.transcriptMax).nullable() })
          .strict(),
      )
      .max(EN_TALK_SAVE_LIMITS.checks),
  })
  .strict()
  .refine((r) => Date.parse(r.finishedAt) >= Date.parse(r.startedAt), { message: "finishedAt은 startedAt 이후여야 해요", path: ["finishedAt"] })
  .refine((r) => new Set(r.steps.map((s) => s.key)).size === EN_TALK_STEP_KEYS.length, { message: "칸 넷이 한 번씩 있어야 해요", path: ["steps"] })
  .refine((r) => r.steps.some((s) => s.done), { message: "칸 하나 이상은 끝까지 해야 저장돼요", path: ["steps"] })
  .refine((r) => new Set(r.checks.map((c) => c.sentenceKey)).size === r.checks.length, { message: "같은 문장 체크가 두 번 있어요", path: ["checks"] }) as z.ZodType<EnTalkSessionRecord>;

/** 회차 기록 정규화(두 백엔드 공용) — 깨진 기록은 null. 모든 필드를 채운다 */
export function normalizeEnTalkSessionRecord(raw: unknown, idHint?: string): EnTalkSessionRecord | null {
  if (raw === null || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" && r.id ? r.id : (idHint ?? "");
  if (!id || (r.person !== "eunwoo" && r.person !== "mama" && r.person !== "appa")) return null;
  if (typeof r.subscriptionId !== "string" || typeof r.startedAt !== "string" || typeof r.finishedAt !== "string") return null;
  const n = Number(r.n);
  if (!Number.isInteger(n) || n < 1) return null;
  const steps = Array.isArray(r.steps)
    ? (r.steps as unknown[])
        .filter((s): s is { key: EnTalkStepKey; done: unknown } => !!s && typeof s === "object" && (EN_TALK_STEP_KEYS as readonly string[]).includes(String((s as { key?: unknown }).key)))
        .map((s) => ({ key: s.key, done: s.done === true }))
    : [];
  const checks = Array.isArray(r.checks)
    ? (r.checks as unknown[])
        .filter((c): c is Record<string, unknown> => !!c && typeof c === "object" && typeof (c as { sentenceKey?: unknown }).sentenceKey === "string")
        .map((c) => ({
          sentenceKey: String(c.sentenceKey),
          verdict: (EN_TALK_VERDICTS as readonly string[]).includes(String(c.verdict)) ? (c.verdict as EnTalkVerdict) : "self-fail",
          transcript: typeof c.transcript === "string" ? c.transcript : null,
        }))
    : [];
  return {
    id,
    person: r.person,
    subscriptionId: r.subscriptionId,
    n,
    days: Array.isArray(r.days) ? (r.days as unknown[]).map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 100) : [],
    replay: r.replay === true,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    steps,
    checks,
  };
}

export type EnTalkSaveInvalid = "out_of_order" | "one_per_day" | "not_active" | "replay_not_done" | "wrong_subscription" | "future" | "future_day" | "before_start";

export type EnTalkSaveDecision =
  /** completed = 그 원래 저장이 구독 완강을 확정했나(멱등 재전송에도 🏅 응답을 잃지 않게 — QA P3-2) */
  | { kind: "reused"; record: EnTalkSessionRecord; completed: boolean }
  | { kind: "conflict" }
  | { kind: "not_found" }
  | { kind: "invalid"; code: EnTalkSaveInvalid; messageKo: string; nextN?: number }
  /** 저장할 레코드(days는 서버 값) + 이 저장으로 완강이 확정되면 갱신할 구독 문서 */
  | { kind: "ok"; record: EnTalkSessionRecord; finalize: StreakSubscriptionRecord | null };

/** startedAt이 지금보다 이만큼 앞서면 거부(기기 시계 어긋남 여유) */
const FUTURE_SLACK_MS = 10 * 60 * 1000;

/**
 * 저장 결정(순수 — 원자 단위 안에서). sameId = 같은 id 문서(있으면 멱등/409), subSessions = 그 구독의 기록 전부.
 * - 새 회차(replay=false): 구독 active · n = 끝낸 새 회차 수 + 1(아니면 out_of_order) · 그 startedAt KST 날짜에 이미 새 회차가 없어야(one_per_day)
 *   · startedAt ≥ 구독 시작일 · 미래 아님. 이 회차로 L회차가 차면 구독을 completed로 확정(completedOn = 그 회차 날짜).
 * - 다시 하기(replay=true): 이 구독에서 끝낸 n만(완강 뒤엔 어느 회차든 — 모두 끝냈다). 구독이 중단돼도 끝낸 회차는 다시 할 수 있다.
 * - days는 클라이언트 값을 쓰지 않고 계획으로 다시 계산한다.
 */
export function decideEnTalkSave(
  rec: EnTalkSessionRecord,
  ctx: { sub: StreakSubscriptionRecord | null; sameId: EnTalkSessionRecord | null; subSessions: readonly EnTalkSessionRecord[]; nowIso: string },
): EnTalkSaveDecision {
  if (ctx.sameId) {
    const strip = (x: EnTalkSessionRecord) => canonicalJson({ ...x, days: null });
    if (strip(ctx.sameId) !== strip(rec)) return { kind: "conflict" };
    const s = ctx.sub;
    const completed = !!s && !ctx.sameId.replay && s.status === "completed" && ctx.sameId.n === s.planDays && s.completedOn === kstDateString(ctx.sameId.startedAt);
    return { kind: "reused", record: ctx.sameId, completed };
  }
  const sub = ctx.sub;
  if (!sub) return { kind: "not_found" };
  if (sub.courseId !== "en-talk" || sub.person !== rec.person) return { kind: "invalid", code: "wrong_subscription", messageKo: "이 사람의 영어회화 구독이 아니에요." };
  const plan = enTalkDaysOf(sub.planDays, rec.n);
  if (!plan) return { kind: "invalid", code: "out_of_order", messageKo: "그런 회차는 없어요." };
  const record: EnTalkSessionRecord = { ...rec, days: [...plan.days] };
  // 회차 날짜(startedAt KST)는 서버 KST 오늘을 넘을 수 없다(§28-11 11 — 기기 시계가 빨라 자정을 넘기면 🔥·완강일이 내일로 박힌다)
  if (kstDateString(rec.startedAt) > kstDateString(ctx.nowIso)) return { kind: "invalid", code: "future_day", messageKo: "기기 시계가 앞서 있어요 — 회차 날짜가 오늘을 넘었어요. 시계를 맞춘 뒤 다시 저장해 주세요." };
  const progress = enTalkProgressSessions(ctx.subSessions, sub.id);
  const doneNs = new Set(progress.map((p) => p.n));
  if (rec.replay) {
    return doneNs.has(rec.n) ? { kind: "ok", record, finalize: null } : { kind: "invalid", code: "replay_not_done", messageKo: "끝낸 회차만 다시 할 수 있어요." };
  }
  if (sub.status !== "active") return { kind: "invalid", code: "not_active", messageKo: sub.status === "completed" ? "이미 완강한 구독이에요 — 다시 하기만 돼요." : "중단한 구독이에요 — 새로 구독해 주세요." };
  if (Date.parse(rec.startedAt) > Date.parse(ctx.nowIso) + FUTURE_SLACK_MS) return { kind: "invalid", code: "future", messageKo: "기기 시계가 맞지 않아요." };
  const day = kstDateString(rec.startedAt);
  if (day < sub.startDay) return { kind: "invalid", code: "before_start", messageKo: "구독하기 전에 시작한 회차예요." };
  const next = doneNs.size + 1;
  if (rec.n !== next) return { kind: "invalid", code: "out_of_order", messageKo: `지금은 Day ${next} 차례예요.`, nextN: next };
  if (progress.some((p) => kstDateString(p.startedAt) === day)) return { kind: "invalid", code: "one_per_day", messageKo: "새 회차는 하루 한 번이에요 — 내일 이어서 해요(다시 하기는 돼요).", nextN: next };
  if (!isFullEnTalkSession(record)) return { kind: "invalid", code: "out_of_order", messageKo: "칸 하나 이상은 끝까지 해야 저장돼요." };
  const fin = next >= sub.planDays ? decideFinalize(sub, day) : null;
  return { kind: "ok", record, finalize: fin && fin.kind === "ok" ? fin.record : null };
}

// ---------------------------------------------------------------------------
// 라우트 응답
// ---------------------------------------------------------------------------

export interface EnTalkRecordSummary {
  id: string;
  n: number;
  days: number[];
  replay: boolean;
  startedAt: string;
  finishedAt: string;
  stepsDone: number;
  checks: { pass: number; total: number };
}
export function summarizeEnTalkRecord(r: EnTalkSessionRecord): EnTalkRecordSummary {
  return {
    id: r.id,
    n: r.n,
    days: r.days,
    replay: r.replay,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    stepsDone: r.steps.filter((s) => s.done).length,
    checks: { pass: r.checks.filter((c) => c.verdict === "pass" || c.verdict === "self-pass").length, total: r.checks.length },
  };
}

/** GET /api/en-talk?person= — 200 */
export interface EnTalkHomeOk {
  ok: true;
  today: string;
  person: EnTalkPerson;
  /** 반입된 일차(오름차순) */
  contentDays: number[];
  /** 그 사람의 최신 영어회화 구독(없으면 null) */
  subscription: MarketSubscriptionView | null;
  plan: EnTalkPlanSession[] | null;
  /** 이 구독의 끝낸 새 회차 n */
  doneNs: number[];
  next: EnTalkNext | null;
  /** 이 구독의 기록(최근 30, 최신 먼저) */
  records: EnTalkRecordSummary[];
}
export type EnTalkHomeResponse = EnTalkHomeOk | { ok: false; error: "invalid_input" | "load_failed"; messageKo: string };

/** GET /api/en-talk/session/[n]?person= — 200 */
export interface EnTalkSessionOk {
  ok: true;
  person: EnTalkPerson;
  subscriptionId: string;
  n: number;
  total: number;
  /** 끝낸 회차를 다시 여는가(저장은 replay:true) */
  replay: boolean;
  session: EnTalkPlanSession;
  days: EnTalkDay[];
}
export type EnTalkSessionResponse =
  | EnTalkSessionOk
  | { ok: false; error: "invalid_input" | "no_subscription" | "no_content" | "ahead" | "tomorrow" | "load_failed"; messageKo: string; nextN?: number };

/** POST /api/en-talk/import */
export type EnTalkImportResponse =
  | { ok: true; result: EnTalkImportResult }
  | { ok: false; error: "invalid_input"; messageKo: string; issues?: { path: string; message: string }[] }
  | { ok: false; error: "too_large" | "save_failed"; messageKo: string };

/** POST /api/en-talk/sessions */
export type EnTalkSaveResponse =
  | { ok: true; reused: boolean; completed: boolean }
  | { ok: false; error: "invalid_input"; messageKo: string; issues?: { path: string; message: string }[] }
  | { ok: false; error: EnTalkSaveInvalid; messageKo: string; nextN?: number }
  | { ok: false; error: "subscription_not_found"; messageKo: string }
  | { ok: false; error: "too_large" | "save_failed" | "id_conflict"; messageKo: string };

/** POST /api/en-talk/transcribe */
export type EnTalkTranscribeResponse =
  | { ok: true; text: string }
  | { ok: false; error: "invalid_input" | "audio_too_large" | "no_api_key" | "client_closed"; messageKo: string }
  | { ok: false; error: "transcribe_failed"; messageKo: string; retriable: true };
