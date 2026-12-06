"use client";

/**
 * ⏪/⏩ 건너뛰기 줄(SPEC §15-6·§15-7-2) — `⏪ N초` · `N초 ⏩` + 폭 칩(2·5·10·직접 1~120).
 *
 * - 폭은 화면을 넘어 하나로 기억한다(localStorage `rec-seek-step` — 녹음·원음·합성이 한 값, 실패해도 이번 페이지에선 모듈 메모리 값).
 *   한 화면에 여럿이어도 같은 폭(같은 탭 안 사용자 이벤트로 맞춘다, 다른 탭은 storage 이벤트).
 * - 무엇을 옮길지는 부모가 정한다(`onSeek(deltaSec)` — 원음 `<audio>`는 currentTime, 합성 이어 읽기는 useQueueSeek).
 * - `disabled`: 합성 체인은 멈춰 있으면 옮길 위치가 없다 — 재생 중이 아닐 때 끈다. 폭 칩은 늘 고를 수 있다.
 */

import { useCallback, useEffect, useState } from "react";
import { SEEK_STEP_DEFAULT, SEEK_STEP_MAX, SEEK_STEP_MIN, SEEK_STEP_PRESETS, normalizeSeekStep } from "@/lib/seek";

const SEEK_STEP_KEY = "rec-seek-step";
const SEEK_STEP_EVENT = "rec-seek-step-change";

/** 이번 페이지에서 고른 폭 — localStorage가 막혀도(사생활 보호 모드 등) 재생기끼리 이 값으로 맞춘다 */
let memStep: number | null = null;

/** 지금 폭(초) — 잠금 화면 ±초가 **누른 시점에** 읽는다(§15-8-3, 바인딩 때 잡아 두지 않는다) */
export function readSeekStep(): number {
  return readStep();
}

function readStep(): number {
  if (memStep !== null) return memStep;
  try {
    return normalizeSeekStep(window.localStorage.getItem(SEEK_STEP_KEY)) ?? SEEK_STEP_DEFAULT;
  } catch {
    return SEEK_STEP_DEFAULT;
  }
}

export function useSeekStep(): [number, (n: number) => void] {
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
  /** 누른 방향 × 폭(초). 뒤로면 음수 */
  onSeek: (deltaSec: number) => void;
  disabled?: boolean;
  className?: string;
  testId?: string;
};

export function SeekBar({ onSeek, disabled = false, className, testId }: Props) {
  const [step, setStep] = useSeekStep();
  const isPreset = (SEEK_STEP_PRESETS as readonly number[]).includes(step);
  const [customOpen, setCustomOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const showCustom = customOpen || !isPreset;

  const applyDraft = () => {
    const v = normalizeSeekStep(draft);
    if (v !== null) setStep(v);
    setDraft("");
  };

  const chip = (active: boolean) =>
    `rounded-full border px-2 py-0.5 text-xs ${active ? "border-accent bg-accent-soft text-accent-ink" : "border-line text-ink-2"}`;

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-1.5 ${className ?? ""}`} role="group" aria-label="건너뛰기" data-testid={testId}>
      <button
        type="button"
        className="u-btn u-btn-secondary px-2 py-1 text-sm disabled:opacity-40"
        onClick={() => onSeek(-step)}
        disabled={disabled}
        aria-label={`${step}초 뒤로`}
      >
        ⏪ {step}초
      </button>
      <button
        type="button"
        className="u-btn u-btn-secondary px-2 py-1 text-sm disabled:opacity-40"
        onClick={() => onSeek(step)}
        disabled={disabled}
        aria-label={`${step}초 앞으로`}
      >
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
  );
}
