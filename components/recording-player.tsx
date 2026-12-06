"use client";

/**
 * 녹음본·원음 재생기 — 기본 `<audio controls>` 밑에 ⏪/⏩ 건너뛰기 줄을 붙인다(SPEC §15-6).
 *
 * - 건너뛰는 폭은 2·5·10초 또는 직접(1~120초). 폭은 화면을 넘어 하나로 기억한다(localStorage — 실패해도 기본 5초로 동작).
 *   한 화면에 재생기가 여럿이어도 폭 하나를 같이 쓴다(같은 탭 안 사용자 이벤트로 맞춘다).
 * - MediaRecorder 녹음(webm)은 길이가 Infinity로 나올 수 있다 — 그때 앞으로 가기는 브라우저가 끝에서 멈추게 맡기고, 뒤로는 0에서 자른다.
 * - ⏪/⏩는 재생 상태를 바꾸지 않는다 — 재생 중이면 이어서, 멈춰 있으면 위치만 옮긴다.
 */

import { useCallback, useEffect, useRef, type ReactNode, type SyntheticEvent } from "react";
import { SeekBar } from "@/components/seek-bar";
import { seekTarget } from "@/lib/seek";

// 순수 규칙은 lib/seek.ts로 옮겼다(§15-7 — 합성 이어 읽기와 공유). 옛 import 경로를 위해 다시 내보낸다.
export { SEEK_STEP_MAX, SEEK_STEP_MIN, SEEK_STEP_PRESETS, normalizeSeekStep, seekTarget } from "@/lib/seek";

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
  /** `<audio>` 요소를 부모에게 알린다(영어회화 단어 탭이 그 원음 위치로 옮긴다 — §15-7-4). 사라지면 null */
  onAudioElement?: (el: HTMLAudioElement | null) => void;
};

export function RecordingPlayer({ src, className, wrapperClassName, preload = "metadata", onPlay, onError, children, testId, ariaLabel, audioTestId, onAudioElement }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const onAudioElementRef = useRef(onAudioElement);
  onAudioElementRef.current = onAudioElement;
  const setAudio = useCallback((el: HTMLAudioElement | null) => {
    audioRef.current = el;
    onAudioElementRef.current?.(el);
  }, []);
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

  const seek = (delta: number) => {
    const a = audioRef.current;
    if (!a) return;
    if (a.readyState < 1) {
      // HAVE_NOTHING(preload="none" 등): 위치를 기억해 두고 메타데이터만 받는다(재생은 하지 않는다)
      pendingRef.current += delta;
      if (a.preload === "none") {
        a.preload = "metadata";
        a.load();
      }
      return;
    }
    applySeek(a, delta);
  };

  const onLoadedMetadata = () => {
    const a = audioRef.current;
    const d = pendingRef.current;
    pendingRef.current = 0;
    if (a && d !== 0) applySeek(a, d);
  };

  return (
    <div className={`flex w-full min-w-0 flex-col gap-1 ${wrapperClassName ?? ""}`} data-testid={testId}>
      <audio ref={setAudio} className={className} controls preload={preload} src={src} onPlay={onPlay} onError={onError} onLoadedMetadata={onLoadedMetadata} aria-label={ariaLabel} data-testid={audioTestId}>
        {children}
      </audio>
      <SeekBar onSeek={seek} />
    </div>
  );
}
