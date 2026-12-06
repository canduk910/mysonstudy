"use client";

/**
 * components/use-en-talk-shadow.tsx — 🗽 매일 영어회화 **③ 따라 말하기**(SPEC §28-7 ③).
 *
 * 문장마다 한국어(ko-KR 합성, `speakQueue`) 1번 → 영어 N번(기본 5 — 1·2·3·5, 기기 저장). 영어는 이 기기에 원음이 있으면 **원음 구간**
 * (components/en-talk-audio `playSegment`), 없으면 en-US 합성. 영어 뒤에는 따라 말할 쉼(구간 길이 × 1.2 — lib/en-talk-plan `enTalkPauseMs`,
 * 무음 WAV라 잠금 화면에서도 세션이 이어진다). ▶/⏸/이어서/⏹ · 진행 문장 강조 · 잠금 화면 Media Session(lib/media-session 관문).
 * 언마운트에서 모두 멈추고 바인딩을 푼다. 마운트만으로는 아무 합성도 미리 받지 않는다(▶ 탭부터).
 */

import { useEffect, useRef, useState } from "react";
import type { EnTalkSentence } from "@/lib/en-talk-plan";
import { EN_TALK_SHADOW_DEFAULT_REPEAT, EN_TALK_SHADOW_REPEATS, buildEnTalkShadowSteps } from "@/lib/en-talk-plan";
import { bindMediaSession, setMediaSessionPlaybackState } from "@/lib/media-session";
import { seekCurrentQueueItem, speakQueue, stopSpeaking, unlockSpeechPlayback } from "@/lib/speech";
import { planQueueSeek } from "@/lib/seek";
import { pauseAllMedia } from "@/components/ja-daily-media";
import { playSegment, playSilence, primeAudioElement, type SegmentSeekCtl } from "@/components/en-talk-audio";

const REPEAT_KEY = "en-talk-shadow-repeat";

function readRepeat(): number {
  try {
    const v = Number(window.localStorage.getItem(REPEAT_KEY));
    return (EN_TALK_SHADOW_REPEATS as readonly number[]).includes(v) ? v : EN_TALK_SHADOW_DEFAULT_REPEAT;
  } catch {
    return EN_TALK_SHADOW_DEFAULT_REPEAT;
  }
}

export function useEnTalkShadowRepeat(): { repeat: number; setRepeat: (v: number) => void } {
  const [repeat, setRepeatState] = useState<number>(EN_TALK_SHADOW_DEFAULT_REPEAT);
  useEffect(() => setRepeatState(readRepeat()), []);
  function setRepeat(v: number) {
    setRepeatState(v);
    try {
      window.localStorage.setItem(REPEAT_KEY, String(v));
    } catch {
      /* 무시 */
    }
  }
  return { repeat, setRepeat };
}

export type EnTalkShadowState = { sentence: number; step: number; state: "playing" | "paused"; cue: boolean; rep: number | null };

/** 한 조각 합성 — 끝나면 true(멈췄으면 false). onPause = 쉼에 들어섬 */
function speakOne(text: string, lang: string, pauseAfterMs: number | undefined, onPause: () => void, holdStop: (stop: () => void) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const stop = speakQueue([pauseAfterMs ? { text, lang, pauseAfterMs } : { text, lang }], {
      onPause,
      onEnd: (reason) => resolve(reason === "done"),
    });
    holdStop(stop);
  });
}

export function useEnTalkShadow(sentences: readonly EnTalkSentence[], urls: Record<string, string | null>, repeat: number, artist: string) {
  const [shadow, setShadow] = useState<EnTalkShadowState | null>(null);
  const shadowRef = useRef(shadow);
  useEffect(() => {
    shadowRef.current = shadow;
  }, [shadow]);
  const runRef = useRef(0);
  const elRef = useRef<HTMLAudioElement | null>(null);
  const speakStopRef = useRef<(() => void) | null>(null);
  const unbindRef = useRef<(() => void) | null>(null);
  const inputRef = useRef({ sentences, urls, repeat });
  inputRef.current = { sentences, urls, repeat };
  /** ⏪/⏩(§15-7-3) — 지금 단계가 무엇으로 소리 나는가(원음 구간·합성·쉼)와 구간 안 이동 통로 */
  const phaseRef = useRef<"seg" | "speak" | "silence" | null>(null);
  const segCtlRef = useRef<SegmentSeekCtl>({ seek: null });

  function el(): HTMLAudioElement {
    if (!elRef.current) {
      const a = document.createElement("audio");
      a.preload = "auto";
      elRef.current = a;
    }
    return elRef.current;
  }

  function halt() {
    runRef.current += 1;
    const st = speakStopRef.current;
    speakStopRef.current = null;
    st?.();
    try {
      elRef.current?.pause();
    } catch {
      /* 무시 */
    }
  }

  useEffect(
    () => () => {
      halt();
      unbindRef.current?.();
      unbindRef.current = null;
      if (elRef.current) {
        elRef.current.removeAttribute("src");
        elRef.current = null;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  async function playFrom(stepIdx: number) {
    const run = ++runRef.current;
    const alive = () => runRef.current === run;
    const { sentences: ss, urls: us, repeat: rp } = inputRef.current;
    const steps = buildEnTalkShadowSteps(ss, rp);
    setMediaSessionPlaybackState("playing");
    for (let i = Math.max(0, stepIdx); i < steps.length; i++) {
      if (!alive()) return;
      const st = steps[i];
      setShadow({ sentence: st.sentence, step: i, state: "playing", cue: false, rep: st.kind === "en" ? st.rep : null });
      let ok: boolean;
      if (st.kind === "ko") {
        phaseRef.current = "speak";
        ok = await speakOne(st.text, "ko-KR", undefined, () => undefined, (s) => (speakStopRef.current = s));
      } else {
        const url = st.clip ? (us[st.clip.track] ?? null) : null;
        if (st.clip && url) {
          phaseRef.current = "seg";
          ok = await playSegment(el(), url, st.clip, alive, undefined, segCtlRef.current);
          if (ok && alive()) {
            phaseRef.current = "silence";
            setShadow((s) => (s ? { ...s, cue: true } : s));
            ok = await playSilence(el(), st.pauseMs, alive);
          }
        } else {
          phaseRef.current = "speak";
          ok = await speakOne(st.text, "en-US", st.pauseMs, () => alive() && setShadow((s) => (s ? { ...s, cue: true } : s)), (s) => (speakStopRef.current = s));
        }
      }
      if (!alive()) return;
      if (!ok) {
        // 밖에서 멈춤(잠금 화면·다른 소리) — 그 조각에서 이어 들을 수 있게 남긴다
        runRef.current += 1;
        setShadow((s) => (s ? { ...s, state: "paused", cue: false } : s));
        setMediaSessionPlaybackState("paused");
        return;
      }
    }
    if (!alive()) return;
    unbindRef.current?.();
    unbindRef.current = null;
    setShadow(null);
    setMediaSessionPlaybackState("none");
  }

  /** ▶ 탭(동기로 잠금 해제 후 시작) */
  function start(from = 0) {
    pauseAllMedia();
    stopSpeaking();
    unlockSpeechPlayback();
    primeAudioElement(el());
    unbindRef.current?.();
    unbindRef.current = bindMediaSession({
      title: "따라 말하기",
      artist,
      actions: {
        pause: () => {
          if (shadowRef.current?.state !== "playing") return;
          pause();
        },
        play: () => {
          const s = shadowRef.current;
          if (!s || s.state === "playing") return;
          pauseAllMedia();
          void playFrom(s.step);
        },
      },
    });
    void playFrom(from);
  }

  function pause() {
    halt();
    setShadow((s) => (s ? { ...s, state: "paused", cue: false } : s));
    setMediaSessionPlaybackState("paused");
  }

  function resume() {
    const s = shadowRef.current;
    if (!s) return;
    pauseAllMedia();
    unlockSpeechPlayback();
    void playFrom(s.step);
  }

  function stop() {
    halt();
    unbindRef.current?.();
    unbindRef.current = null;
    setShadow(null);
    setMediaSessionPlaybackState("none");
  }

  /**
   * ⏪/⏩(§15-7-3) — 재생 중일 때만. 원음 구간이면 그 요소 currentTime을 구간 안에서, 합성이면 seekCurrentQueueItem, 쉼이면 옮길 수 없음.
   * 경계를 넘으면 앞/뒤 단계부터 다시 건다(halt 후 playFrom — 요소는 ▶ 탭에서 이미 깨웠다). 마지막 단계에서 ⏩ = 끝(stop).
   * 잠금 화면에는 걸지 않는다(⏸/▶ 보존).
   */
  function seek(deltaSec: number) {
    const s = shadowRef.current;
    if (!s || s.state !== "playing") return;
    const steps = buildEnTalkShadowSteps(inputRef.current.sentences, inputRef.current.repeat);
    const ph = phaseRef.current;
    const r = ph === "seg" ? (segCtlRef.current.seek?.(deltaSec) ?? "unseekable") : ph === "speak" ? seekCurrentQueueItem(deltaSec) : "unseekable";
    const plan = planQueueSeek(r, deltaSec, s.step, steps.length);
    if (plan.kind === "restart") {
      halt();
      void playFrom(plan.index);
    } else if (plan.kind === "finish") stop();
  }

  /** 문장 탭(§15-7-4) — 따라 말하기가 재생 중·일시정지면 그 문장부터. 아무것도 안 돌면 false(화면은 기존 동작) */
  function jumpToSentence(sentence: number): boolean {
    const s = shadowRef.current;
    if (!s) return false;
    const steps = buildEnTalkShadowSteps(inputRef.current.sentences, inputRef.current.repeat);
    const idx = steps.findIndex((st) => st.sentence === sentence);
    if (idx < 0) return false;
    halt();
    if (s.state !== "playing") {
      pauseAllMedia();
      unlockSpeechPlayback();
      primeAudioElement(el());
    }
    void playFrom(idx);
    return true;
  }

  return { shadow, start, pause, resume, stop, seek, jumpToSentence, stepCount: buildEnTalkShadowSteps(sentences, repeat).length };
}

export function EnTalkRepeatSelect({ repeat, onChange }: { repeat: number; onChange: (v: number) => void }) {
  return (
    <label className="t-caption flex items-center gap-1 text-ink-2">
      영어 반복
      <select className="u-input !w-auto !py-1" value={repeat} onChange={(e) => onChange(Number(e.target.value))}>
        {EN_TALK_SHADOW_REPEATS.map((r) => (
          <option key={r} value={r}>
            {r}번
          </option>
        ))}
      </select>
    </label>
  );
}
