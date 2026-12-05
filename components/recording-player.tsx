"use client";

/**
 * 녹음본·원음 재생기 — 기본 `<audio controls>` 밑에 ⏪/⏩ 건너뛰기 줄을 붙인다(SPEC §15-6).
 *
 * - 건너뛰는 폭은 2·5·10초 또는 직접(1~120초). 폭은 화면을 넘어 하나로 기억한다(localStorage — 실패해도 기본 5초로 동작).
 *   한 화면에 재생기가 여럿이어도 폭 하나를 같이 쓴다(같은 탭 안 사용자 이벤트로 맞춘다).
 * - MediaRecorder 녹음(webm)은 길이가 Infinity로 나올 수 있다 — 그때 앞으로 가기는 브라우저가 끝에서 멈추게 맡기고, 뒤로는 0에서 자른다.
 * - ⏪/⏩는 재생 상태를 바꾸지 않는다 — 재생 중이면 이어서, 멈춰 있으면 위치만 옮긴다.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";

export const SEEK_STEP_PRESETS = [2, 5, 10] as const;
export const SEEK_STEP_MIN = 1;
export const SEEK_STEP_MAX = 120;
const SEEK_STEP_DEFAULT = 5;
const SEEK_STEP_KEY = "rec-seek-step";
const SEEK_STEP_EVENT = "rec-seek-step-change";

/** 저장값·입력값을 1~120 정수 초로. 이상하면 null */
export function normalizeSeekStep(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  if (r < SEEK_STEP_MIN || r > SEEK_STEP_MAX) return null;
  return r;
}

/** 지금 위치에서 delta초 옮긴 위치(0 ~ 길이). 길이를 모르면(Infinity·NaN) 아래만 자른다. 길이 0이면 0 */
export function seekTarget(current: number, delta: number, duration: number): number {
  const cur = Number.isFinite(current) ? current : 0;
  let t = cur + delta;
  if (t < 0) t = 0;
  if (Number.isFinite(duration) && duration >= 0 && t > duration) t = duration;
  return t;
}

/** 이번 페이지에서 고른 폭 — localStorage가 막혀도(사생활 보호 모드 등) 재생기끼리 이 값으로 맞춘다 */
let memStep: number | null = null;

function readStep(): number {
  if (memStep !== null) return memStep;
  try {
    return normalizeSeekStep(window.localStorage.getItem(SEEK_STEP_KEY)) ?? SEEK_STEP_DEFAULT;
  } catch {
    return SEEK_STEP_DEFAULT;
  }
}

function useSeekStep(): [number, (n: number) => void] {
  const [step, setStepState] = useState(SEEK_STEP_DEFAULT);
  useEffect(() => {
    setStepState(readStep());
    const onChange = () => setStepState(readStep());
    // 다른 탭에서 바꾼 값은 저장소에서 다시 읽는다
    const onStorage = (e: StorageEvent) => {
      if (e.key !== SEEK_STEP_KEY) return;
      const v = normalizeSeekStep(e.newValue);
      if (v !== null) memStep = v;
      onChange();
    };
    window.addEventListener(SEEK_STEP_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SEEK_STEP_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  const setStep = useCallback((n: number) => {
    const v = normalizeSeekStep(n);
    if (v === null) return;
    memStep = v;
    setStepState(v);
    try {
      window.localStorage.setItem(SEEK_STEP_KEY, String(v));
    } catch {
      /* 저장 못 해도 이번 화면에서는 쓴다 */
    }
    window.dispatchEvent(new Event(SEEK_STEP_EVENT));
  }, []);
  return [step, setStep];
}

type Props = {
  src: string;
  className?: string;
  /** 재생기+건너뛰기 줄을 감싼 상자 — 기본은 한 줄 전체(w-full). 옆에 버튼을 둘 화면은 최대 폭을 준다 */
  wrapperClassName?: string;
  preload?: "none" | "metadata" | "auto";
  onPlay?: (e: SyntheticEvent<HTMLAudioElement>) => void;
  onError?: () => void;
  children?: ReactNode;
  testId?: string;
  /** `<audio>` 자체의 aria-label·data-testid(기존 테스트 선택자 유지용) */
  ariaLabel?: string;
  audioTestId?: string;
};

export function RecordingPlayer({ src, className, wrapperClassName, preload = "metadata", onPlay, onError, children, testId, ariaLabel, audioTestId }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [step, setStep] = useSeekStep();
  const isPreset = (SEEK_STEP_PRESETS as readonly number[]).includes(step);
  const [customOpen, setCustomOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const showCustom = customOpen || !isPreset;
  /** 메타데이터 전에 누른 건너뛰기(초 합) — 메타데이터가 오면 한 번에 옮긴다 */
  const pendingRef = useRef(0);

  useEffect(() => {
    pendingRef.current = 0;
  }, [src]);

  const applySeek = (a: HTMLAudioElement, delta: number) => {
    try {
      a.currentTime = seekTarget(a.currentTime, delta, a.duration);
    } catch {
      /* 브라우저가 거부 — 무시 */
    }
  };

  const seek = (dir: -1 | 1) => {
    const a = audioRef.current;
    if (!a) return;
    if (a.readyState < 1) {
      // HAVE_NOTHING(preload="none" 등): 위치를 기억해 두고 메타데이터만 받는다(재생은 하지 않는다)
      pendingRef.current += dir * step;
      if (a.preload === "none") {
        a.preload = "metadata";
        a.load();
      }
      return;
    }
    applySeek(a, dir * step);
  };

  const onLoadedMetadata = () => {
    const a = audioRef.current;
    const d = pendingRef.current;
    pendingRef.current = 0;
    if (a && d !== 0) applySeek(a, d);
  };

  const applyDraft = () => {
    const v = normalizeSeekStep(draft);
    if (v !== null) setStep(v);
    setDraft("");
  };

  const chip = (active: boolean) =>
    `rounded-full border px-2 py-0.5 text-xs ${active ? "border-accent bg-accent-soft text-accent-ink" : "border-line text-ink-2"}`;

  return (
    <div className={`flex w-full min-w-0 flex-col gap-1 ${wrapperClassName ?? ""}`} data-testid={testId}>
      <audio ref={audioRef} className={className} controls preload={preload} src={src} onPlay={onPlay} onError={onError} onLoadedMetadata={onLoadedMetadata} aria-label={ariaLabel} data-testid={audioTestId}>
        {children}
      </audio>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="건너뛰기">
        <button type="button" className="u-btn u-btn-secondary px-2 py-1 text-sm" onClick={() => seek(-1)} aria-label={`${step}초 뒤로`}>
          ⏪ {step}초
        </button>
        <button type="button" className="u-btn u-btn-secondary px-2 py-1 text-sm" onClick={() => seek(1)} aria-label={`${step}초 앞으로`}>
          {step}초 ⏩
        </button>
        <span className="ml-1 flex flex-wrap items-center gap-1">
          {SEEK_STEP_PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              className={chip(step === p && !customOpen)}
              aria-pressed={step === p && !customOpen}
              onClick={() => {
                setCustomOpen(false);
                setStep(p);
              }}
            >
              {p}초
            </button>
          ))}
          <button type="button" className={chip(showCustom)} aria-pressed={showCustom} onClick={() => setCustomOpen((o) => !o)}>
            직접{!isPreset ? ` ${step}초` : ""}
          </button>
        </span>
        {customOpen && (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              applyDraft();
              setCustomOpen(false);
            }}
          >
            <input
              type="number"
              inputMode="numeric"
              min={SEEK_STEP_MIN}
              max={SEEK_STEP_MAX}
              placeholder={String(step)}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="w-16 rounded border border-line px-1.5 py-0.5 text-sm"
              aria-label="건너뛸 초"
            />
            <span className="text-xs text-ink-3">초</span>
            <button type="submit" className="u-btn u-btn-secondary px-2 py-0.5 text-xs">
              적용
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
