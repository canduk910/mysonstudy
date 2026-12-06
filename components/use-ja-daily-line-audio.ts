"use client";

/**
 * components/use-ja-daily-line-audio.ts — 🗓️ 오늘의 일본어 대본 카드가 **자기 원음 재생기**를 붙잡아 줄 시각으로 옮기는 훅(SPEC §15-8-2).
 *
 * - 재생기는 `JaDailyAudio onAudioElement`로 받는다(영어회화 `RecordingPlayer.onAudioElement`와 같은 연결). 원음 키로 찾지 않는다 —
 *   청해 요령 카드와 예제 문항이 같은 원음으로 재생기를 둘 만든다(Codex 설계 3 #7).
 * - `seekLine(i, frac, fallback)` — ⚠️ 탭 핸들러 안에서 동기로. 돌려주는 값 = 이 훅이 그 탭을 맡았는가.
 *   · false: 재생기가 없거나, 그 줄에 쓸 시각 쌍이 없거나, 원음 길이를 아는데 범위 밖(`jaDailyLineSpan` — 시작이 길이 뒤·끝이 길이+여유 뒤).
 *     아무것도 바꾸지 않는다 → 화면이 지금 바로 그 줄 합성 단발.
 *   · true: 다른 소리를 멈추고 **합성 잠금을 미리 푼 뒤**(iOS — 대체가 탭 밖에서 나도 소리 나게) 원음을 그 자리로 옮겨 `play()`.
 *     원음 길이를 아직 모르면(메타데이터 전 — iOS는 제스처 전 preload를 무시하기도 한다, QA R1) 탭 안에서 `play()`부터 부르고 위치는
 *     `loadedmetadata`에서 대입한다(대기 이동 — RecordingPlayer와 같은 방식). 메타데이터 뒤 범위 밖이면 원음을 멈추고 `fallback()`.
 *     `play()`가 거절되거나(NotAllowedError 등 — AbortError는 누가 멈춘 것이라 제외) 원음이 오류면 `fallback()`(그 줄 합성 단발). 대체는 **요청 번호**로 막는다 — 그 사이 다른 줄을 눌렀거나
 *     재생기가 바뀌었으면 낡은 대체를 하지 않는다(새 탭을 끊지 않게, Codex 설계 3 #9). 번호는 **모든 탭**(맡지 못한 탭 포함)과
 *     다른 합성 시작 신호(`PLAYBACK_START_EVENT`)에 오른다.
 * - `activeLine`: **재생 중일 때만** 지금 위치가 든 줄(`timeupdate`·`seeked`·`play` — 줄 번호가 바뀔 때만 상태 갱신). 멈춤·끝·오류·src 교체 때 null.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { stopSpeaking, unlockSpeechPlayback } from "@/lib/speech";
import { jaDailyLineAt, jaDailyLineHasTiming, jaDailyLineSeekMs, jaDailyLineSpan, type JaDailyTimedLike } from "@/lib/ja-daily-line-seek";
import { pauseAllMedia } from "@/components/ja-daily-media";
import { PLAYBACK_START_EVENT } from "@/lib/media-session";

export interface JaDailyLineAudio {
  /** `JaDailyAudio onAudioElement`에 넘긴다(안정된 함수) */
  onAudioElement: (el: HTMLAudioElement | null) => void;
  /** 재생 중 지금 위치가 든 줄(없으면 null) */
  activeLine: number | null;
  /** 그 줄(단어 비율 frac)로 옮겨 재생 — 맡지 못하면 false(화면이 지금 합성). 맡은 뒤 실패하면 fallback() */
  seekLine: (i: number, frac: number, fallback: () => void) => boolean;
}

/** 원음 길이를 아는가(메타데이터 뒤) */
function knowsDuration(a: HTMLAudioElement): boolean {
  return a.readyState >= 1 && Number.isFinite(a.duration) && a.duration > 0;
}

export function useJaDailyLineAudio(lines: readonly JaDailyTimedLike[]): JaDailyLineAudio {
  const [el, setEl] = useState<HTMLAudioElement | null>(null);
  const elRef = useRef<HTMLAudioElement | null>(null);
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const [activeLine, setActiveLine] = useState<number | null>(null);
  const activeRef = useRef<number | null>(null);
  /** 탭 요청 번호 — 낡은 대체(play 거절·메타데이터 뒤 범위 밖)를 막는다 */
  const reqRef = useRef(0);
  /** 메타데이터를 기다리는 이동(요청 번호·줄·비율·대체) */
  const pendingRef = useRef<{ req: number; i: number; frac: number; fallback: () => void } | null>(null);

  const onAudioElement = useCallback((a: HTMLAudioElement | null) => {
    if (elRef.current !== a) {
      reqRef.current += 1; // 재생기가 바뀌면 옛 요청의 대체는 버린다
      pendingRef.current = null;
    }
    elRef.current = a;
    setEl(a);
  }, []);

  useEffect(() => {
    const set = (v: number | null) => {
      if (activeRef.current === v) return; // 줄이 바뀔 때만 다시 그린다
      activeRef.current = v;
      setActiveLine(v);
    };
    if (!el) {
      set(null);
      return;
    }
    const judge = () => {
      if (el.paused || el.ended) {
        set(null);
        return;
      }
      set(jaDailyLineAt(linesRef.current, el.currentTime * 1000, el.duration));
    };
    const clear = () => set(null);
    /** 대기 이동 — 길이를 안 지금 범위 안이면 위치를 대입, 밖이면 멈추고 대체 */
    const onMeta = () => {
      const p = pendingRef.current;
      if (!p) return;
      pendingRef.current = null;
      if (p.req !== reqRef.current) return;
      const span = jaDailyLineSpan(linesRef.current[p.i], el.duration);
      if (span) {
        try {
          el.currentTime = jaDailyLineSeekMs(span, p.frac) / 1000;
          return;
        } catch {
          /* 아래 대체 */
        }
      }
      try {
        el.pause();
      } catch {
        /* 무시 */
      }
      p.fallback();
    };
    const onError = () => {
      clear();
      const p = pendingRef.current;
      pendingRef.current = null;
      if (p && p.req === reqRef.current) p.fallback();
    };
    const evs: [string, () => void][] = [
      ["timeupdate", judge],
      ["seeked", judge],
      ["play", judge],
      ["playing", judge],
      ["pause", clear],
      ["ended", clear],
      ["error", onError],
      ["emptied", clear],
      ["loadedmetadata", onMeta],
    ];
    for (const [n, f] of evs) el.addEventListener(n, f);
    judge();
    if (pendingRef.current && knowsDuration(el)) onMeta(); // 붙이기 전에 이미 메타데이터가 왔으면
    return () => {
      for (const [n, f] of evs) el.removeEventListener(n, f);
      set(null);
    };
  }, [el]);

  // 대본 줄이 바뀌면(다른 문항) 강조를 다시 잰다
  useEffect(() => {
    const a = elRef.current;
    if (!a || a.paused) return;
    const v = jaDailyLineAt(lines, a.currentTime * 1000, a.duration);
    if (activeRef.current !== v) {
      activeRef.current = v;
      setActiveLine(v);
    }
  }, [lines]);

  // 다른 합성이 시작되면(다른 줄 합성 단발·따라 말하기 등 — speak/speakQueue 신호) 기다리던 대체는 낡았다
  useEffect(() => {
    const drop = () => {
      reqRef.current += 1;
      pendingRef.current = null;
    };
    window.addEventListener(PLAYBACK_START_EVENT, drop);
    return () => window.removeEventListener(PLAYBACK_START_EVENT, drop);
  }, []);

  const seekLine = useCallback((i: number, frac: number, fallback: () => void): boolean => {
    // 맡든 못 맡든 새 탭이다 — 앞 탭의 늦은 대체는 여기서 낡는다(시각 없는 줄 탭이 합성으로 가도 옛 거절이 끼어들지 않게)
    reqRef.current += 1;
    pendingRef.current = null;
    const a = elRef.current;
    const line = linesRef.current[i];
    if (!a || !jaDailyLineHasTiming(line)) return false;
    const known = knowsDuration(a);
    let target: number | null = null;
    if (known) {
      const span = jaDailyLineSpan(line, a.duration);
      if (!span) return false; // 범위 밖 — 화면이 지금 합성으로
      target = jaDailyLineSeekMs(span, frac);
    }
    if (target !== null) {
      try {
        a.currentTime = target / 1000;
      } catch {
        return false;
      }
    }
    const req = ++reqRef.current;
    pendingRef.current = null;
    stopSpeaking();
    unlockSpeechPlayback(); // 대체 합성이 탭 밖에서 나도 iOS가 막지 않게 — 탭 안에서 미리(취소 뒤에 불러야 잠금 해제 발화가 남는다)
    pauseAllMedia(a);
    if (target === null) {
      // 메타데이터 전 — 위치는 loadedmetadata에서(대기 이동). 재생은 지금(탭 안) 건다
      pendingRef.current = { req, i, frac, fallback };
      if (a.preload === "none") {
        try {
          a.preload = "metadata";
        } catch {
          /* 무시 */
        }
      }
    }
    const fail = () => {
      if (reqRef.current !== req) return; // 그 사이 다른 탭·재생기 교체 — 낡은 대체 금지
      if (pendingRef.current?.req === req) pendingRef.current = null;
      fallback();
    };
    try {
      const p = a.play();
      // AbortError = 재생이 시작되기 전에 누가 멈췄다(다른 재생기 시작·범위 밖 정지 등) — 거절이 아니라 대체하지 않는다
      if (p && typeof p.catch === "function") p.catch((e: unknown) => ((e as { name?: unknown } | null)?.name === "AbortError" ? undefined : fail()));
    } catch {
      fail();
    }
    return true;
  }, []);

  return { onAudioElement, activeLine, seekLine };
}
