/**
 * lib/en-talk-judge.ts — 🗽 매일 영어회화 **🎤 말하기 체크 판정**(SPEC §28-7 ④). 순수 · AI 없음.
 *
 * 기대 문장과 받아쓰기를 같은 규칙으로 정규화한다 — 소문자, 굽은 따옴표 → ', 축약형 펼침(I'm → i am · don't → do not · can't → can not …),
 * 구두점 제거, 0~20 숫자 → 낱말. 그 뒤 **내용 낱말**(관사·군말 a/an/the/uh/um… 제외)의 순서 정렬(LCS) 일치율 = LCS ÷ 기대 낱말 수.
 * ≥ 0.8 맞음(pass) · ≥ 0.5 아깝다(close) · 그 밖 다시(retry). 단 목표에 없는 내용 낱말이 목표 낱말 수보다 많으면 맞음 → 아깝다
 * (다른 말을 길게 했는데 목표 낱말이 섞인 경우 — §28-11 11, 엄마 §24-3 선례). 받아쓰기는 기대 문장 없이 한다(무유도 — 라우트·관문에 그 인자가 없다).
 *
 * ⚠️ 런타임 import 0 — 화면이 값으로 import하고 eval이 그대로 부른다.
 */

export const EN_TALK_PASS_ACCURACY = 0.8;
export const EN_TALK_CLOSE_ACCURACY = 0.5;

export const EN_TALK_VERDICTS = ["pass", "close", "retry", "self-pass", "self-fail"] as const;
export type EnTalkVerdict = (typeof EN_TALK_VERDICTS)[number];
export const EN_TALK_VERDICT_KO: Record<EnTalkVerdict, string> = {
  pass: "맞음",
  close: "아깝다",
  retry: "다시",
  "self-pass": "스스로 ○",
  "self-fail": "스스로 ✕",
};

const FILLERS = new Set(["a", "an", "the", "uh", "um", "umm", "er", "erm", "hmm", "ah"]);

const NUMBERS: Record<string, string> = {
  "0": "zero", "1": "one", "2": "two", "3": "three", "4": "four", "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine", "10": "ten",
  "11": "eleven", "12": "twelve", "13": "thirteen", "14": "fourteen", "15": "fifteen", "16": "sixteen", "17": "seventeen", "18": "eighteen", "19": "nineteen", "20": "twenty",
};

/** 통째로 펼치는 축약형(불규칙) */
const WHOLE: Record<string, string> = {
  "can't": "can not", cannot: "can not", "won't": "will not", "shan't": "shall not", "ain't": "is not",
  "let's": "let us", "y'all": "you all", "gonna": "going to", "wanna": "want to", "gotta": "got to",
};
/** 's를 is로 펼치는 대명사·의문사(그 밖의 's는 소유격으로 보고 떼어 낸다) */
const S_IS = new Set(["it", "that", "he", "she", "what", "there", "here", "who", "where", "how", "this", "when", "why"]);

/** 표 조회는 자기 키만(`constructor` 같은 프로토타입 키가 함수로 새지 않게 — Codex 리뷰 P2) */
const own = (table: Record<string, string>, k: string): string | undefined => (Object.hasOwn(table, k) ? table[k] : undefined);

function expandWord(w: string): string {
  const whole = own(WHOLE, w);
  if (whole !== undefined) return whole;
  if (w.endsWith("n't")) return `${w.slice(0, -3)} not`;
  if (w.endsWith("'re")) return `${w.slice(0, -3)} are`;
  if (w.endsWith("'ve")) return `${w.slice(0, -3)} have`;
  if (w.endsWith("'ll")) return `${w.slice(0, -3)} will`;
  if (w.endsWith("'d")) return `${w.slice(0, -2)} would`;
  if (w.endsWith("'m")) return `${w.slice(0, -2)} am`;
  if (w.endsWith("'s")) {
    const base = w.slice(0, -2);
    return S_IS.has(base) ? `${base} is` : base;
  }
  return w.replace(/'/g, "");
}

/** 정규화된 낱말 열(관사·군말 포함) */
export function normalizeEnWords(text: string): string[] {
  const s = String(text ?? "")
    .toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[^a-z0-9' ]+/g, " ");
  const out: string[] = [];
  for (const raw of s.split(/\s+/)) {
    const w = raw.replace(/^'+|'+$/g, "");
    if (!w) continue;
    for (const part of expandWord(w).split(" ")) {
      if (!part) continue;
      out.push(own(NUMBERS, part) ?? part);
    }
  }
  return out;
}

/** 내용 낱말(관사·군말 제외) */
export function contentEnWords(text: string): string[] {
  return normalizeEnWords(text).filter((w) => !FILLERS.has(w));
}

/** LCS 길이 + 기대 낱말별 맞음 표시 */
function lcs(a: readonly string[], b: readonly string[]): { length: number; matched: boolean[] } {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const matched = new Array<boolean>(n).fill(false);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      matched[i] = true;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return { length: dp[0][0], matched };
}

export function enTalkVerdictOf(accuracy: number): "pass" | "close" | "retry" {
  if (accuracy >= EN_TALK_PASS_ACCURACY) return "pass";
  if (accuracy >= EN_TALK_CLOSE_ACCURACY) return "close";
  return "retry";
}

export interface EnTalkJudgement {
  accuracy: number;
  verdict: "pass" | "close" | "retry";
  /** 받아쓰기에서 목표에 없는 내용 낱말 */
  extras: string[];
  /** 기대 내용 낱말과 맞음 여부(화면 강조용) */
  words: { word: string; ok: boolean }[];
}

/** 판정 — 기대 문장 vs 받아쓰기. 기대 내용 낱말이 없으면 받아쓰기가 비지 않았을 때 맞음 */
export function judgeEnTalkLine(expected: string, transcript: string): EnTalkJudgement {
  const exp = contentEnWords(expected);
  const got = contentEnWords(transcript);
  if (exp.length === 0) {
    const accuracy = got.length > 0 ? 1 : 0;
    return { accuracy, verdict: enTalkVerdictOf(accuracy), extras: [], words: [] };
  }
  const r = lcs(exp, got);
  const accuracy = Math.round((r.length / exp.length) * 1000) / 1000;
  const want = new Set(exp);
  const extras = got.filter((w) => !want.has(w));
  let verdict = enTalkVerdictOf(accuracy);
  if (verdict === "pass" && extras.length > exp.length) verdict = "close";
  return { accuracy, verdict, extras, words: exp.map((w, i) => ({ word: w, ok: r.matched[i] })) };
}
