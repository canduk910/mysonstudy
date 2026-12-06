"use client";

/**
 * components/use-ja-daily-shadow.tsx — 🗓️ 오늘의 일본어 **🗣️ 따라 말하기** 공용 조각(회화 칸 트랙 · 시험 대비 칸 청해 요령 원음 대본).
 *
 * - `useJaDailyShadowRepeat()` — 일본어 반복 수(1·2·3번, 기본 2). 기기에 저장(`REPEAT_KEY`) — 회화와 대본이 같은 값을 쓴다.
 * - `useJaDailyShadow(repeat)` — 한국어 1번 → 일본어 N번 큐(`buildJaDailyShadowItems` + `speakQueue`, 일본어 뒤 따라 말할 틈).
 *   대상(target)은 key·문장 목록·잠금 화면 부제. ⏸은 바인딩을 풀지 않고 그 문장에서 멈추고, ▶(이어서·잠금 화면)로 그 문장부터 잇는다.
 *   시작할 때 원음(`pauseAllMedia`)을 멈추고, 원음 ▶가 `stopSpeaking`으로 큐를 끊으면 외부 멈춤으로 보고 이어서를 남긴다.
 *   잠금 화면 조작은 `lib/media-session` 관문 — ⏯ + ±초(§15-8-3, 폭 = 화면 SeekBar 값 또는 OS seekOffset, 화면 ⏪/⏩와 같은 `seekShadow`).
 *   조작권: 재생 중·직접 ⏸한 동안만 쥔다. 다른 재생기(원음 `<audio>`·다른 발음 큐)가 시작되면 놓고(`watchForeignPlayback`), 다시 ▶하면
 *   다시 쥔다. 재생 상태 표시는 주인일 때만(`setMediaSessionPlaybackState(state, owner)`). 끝·⏹·언마운트에서 푼다.
 *   마운트만으로는 아무 합성도 미리 받지 않는다.
 * - `JaDailyShadowRepeatSelect` · `JaDailyShadowControls` — 반복 수 선택과 ▶/⏸/이어서/⏹ + "따라 말해 보세요" 칩.
 */

import { useEffect, useRef, useState } from "react";
import type { JaDailyLine } from "@/lib/ja-daily-content";
import { JA_DAILY_SHADOW_REPEATS, buildJaDailyShadowItems } from "@/lib/ja-daily-quiz";
import { bindMediaSession, mediaSeekSeconds, ownsMediaSession, setMediaSessionPlaybackState, watchForeignPlayback, type ForeignPlaybackWatch } from "@/lib/media-session";
import { speakQueue, unlockSpeechPlayback } from "@/lib/speech";
import { pauseAllMedia } from "@/components/ja-daily-media";
import { SeekBar, readSeekStep } from "@/components/seek-bar";
import { seekQueue } from "@/components/use-queue-seek";

const REPEAT_KEY = "ja-daily-shadow-repeat";

function readRepeat(): number {
  try {
    const v = Number(window.localStorage.getItem(REPEAT_KEY));
    return (JA_DAILY_SHADOW_REPEATS as readonly number[]).includes(v) ? v : 2;
  } catch {
    return 2;
  }
}

/** 반복 수 — 기기 저장값(없으면 2). 바꾸면 저장한다 */
export function useJaDailyShadowRepeat(): { repeat: number; setRepeat: (v: number) => void } {
  const [repeat, setRepeatState] = useState(2);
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

export type JaDailyShadowState = { key: string; line: number; state: "playing" | "paused"; cue: boolean };

export interface JaDailyShadowTarget {
  /** 어느 묶음인지(회화 = 트랙 audioKey) — 화면이 활성 묶음을 가린다 */
  key: string;
  lines: readonly Pick<JaDailyLine, "ja" | "ko">[];
  /** 잠금 화면 부제 */
  artist: string;
}

export function useJaDailyShadow(repeat: number) {
  /** 따라 말하기: 어느 묶음의 몇 번째 문장 · 재생/멈춤 */
  const [shadow, setShadow] = useState<JaDailyShadowState | null>(null);
  const shadowRef = useRef(shadow);
  useEffect(() => {
    shadowRef.current = shadow;
  }, [shadow]);
  const stopRef = useRef<(() => void) | null>(null);
  const unbindRef = useRef<(() => void) | null>(null);
  const runRef = useRef(0);
  /** 지금 반복 수 — 잠금 화면 ▶(바인딩 때 잡힌 핸들러)도 최신 값을 쓰게(Codex review 4 #6) */
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  /** ⏪/⏩(§15-7-3) — 지금 큐(대상·시작 문장·**그 큐를 만든 반복 수**·조각 수)와 지금 조각 번호(재생 중일 때만).
   *  반복 수는 재생 중에도 바꿀 수 있다 — seek가 지금 반복 수로 조각을 새로 만들면 번호가 다른 문장을 가리키거나 범위를 넘는다
   *  (Codex review 2 P2). 그래서 경계 재시작은 이 스냅샷의 반복 수로 같은 조각 배열을 다시 만든다. */
  const queueRef = useRef<{ target: JaDailyShadowTarget; from: number; repeat: number; count: number } | null>(null);
  const itemAtRef = useRef<number | null>(null);

  /** 다른 재생기 감시(§15-8-3) — 마운트 동안. 자기 큐는 watch.own 안에서 건다 */
  const watchRef = useRef<ForeignPlaybackWatch | null>(null);
  /** 잠금 화면 상태 표시 — 지금 주인일 때만 */
  const showState = (st: "none" | "paused" | "playing") => setMediaSessionPlaybackState(st, unbindRef.current);
  function releaseLock() {
    unbindRef.current?.();
    unbindRef.current = null;
  }

  function stopShadow(unbind: boolean) {
    runRef.current += 1;
    const st = stopRef.current;
    stopRef.current = null;
    st?.();
    if (unbind) {
      unbindRef.current?.();
      unbindRef.current = null;
      setShadow(null);
    }
  }

  useEffect(() => {
    // 다른 재생기가 시작되면 조작권을 놓는다(§15-8-3). 다른 발음 큐는 이미 우리 큐를 끊었다(onEnd → 일시정지로 남김).
    // 원음 <audio>가 재생 중인 따라 말하기와 겹치면 여기서 멈춘다(화면은 "이어서"로 남는다).
    const watch = watchForeignPlayback((kind) => {
      const s = shadowRef.current;
      if (!s) return;
      releaseLock();
      if (kind === "media" && s.state === "playing") {
        stopShadow(false);
        setShadow((cur) => (cur ? { ...cur, state: "paused", cue: false } : cur));
      }
    });
    watchRef.current = watch;
    return () => {
      watch.stop();
      watchRef.current = null;
      runRef.current += 1;
      stopRef.current?.();
      stopRef.current = null;
      unbindRef.current?.();
      unbindRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 잠금 화면 바인딩(⏯ + ±초). 앞 바인딩은 푼다 */
  function bindFor(target: JaDailyShadowTarget) {
    unbindRef.current?.();
    unbindRef.current = bindMediaSession({
      title: "따라 말하기",
      artist: target.artist,
      actions: {
        pause: () => {
          if (shadowRef.current?.state !== "playing") return;
          stopShadow(false);
          setShadow((s) => (s ? { ...s, state: "paused", cue: false } : s));
          showState("paused");
        },
        play: () => {
          const s = shadowRef.current;
          if (!s || s.state === "playing") return;
          // 원음 <audio>가 그사이 재생 중이면 겹치지 않게 먼저 멈춘다(화면 ▶와 같은 규칙)
          pauseAllMedia();
          playFrom(target, s.line);
        },
        // ±초(§15-8-3) — 화면 ⏪/⏩와 같은 함수. 폭은 누른 시점의 화면 값(OS가 seekOffset을 주면 그 값). 일시정지 중이면 무시(화면과 같다)
        seekbackward: (d) => seekShadow(-mediaSeekSeconds(d, readSeekStep())),
        seekforward: (d) => seekShadow(mediaSeekSeconds(d, readSeekStep())),
      },
    });
  }

  /** 큐 시작 — ▶ 탭(동기) 또는 잠금 화면 ▶에서. `item`(§15-7 ⏪/⏩ 경계): 그 문장부터 만든 조각 중 몇 번째부터.
   *  `rep`: 조각을 만들 반복 수(기본 = 지금 선택값, ⏪/⏩ 경계 재시작은 옛 큐의 값). 범위 검사는 옛 큐를 끊기 **전에** 한다
   *  — 밖이면 아무것도 안 건드린다("재생 중"인데 무음이 되지 않게). */
  function playFrom(target: JaDailyShadowTarget, from: number, item = 0, rep: number = repeatRef.current) {
    const items = buildJaDailyShadowItems(target.lines, rep, from);
    if (items.length === 0 || item < 0 || item >= items.length) return;
    const run = ++runRef.current;
    stopRef.current?.();
    itemAtRef.current = null;
    queueRef.current = { target, from, repeat: rep, count: items.length };
    setShadow({ key: target.key, line: items[item].line, state: "playing", cue: false });
    // 조작권을 놓았던 뒤(다른 재생기) 다시 시작하면 다시 쥔다
    if (!ownsMediaSession(unbindRef.current)) bindFor(target);
    showState("playing");
    const watch = watchRef.current;
    const start = () => speakQueue(
      items.map(({ text, lang, pauseAfterMs }) => (pauseAfterMs ? { text, lang, pauseAfterMs } : { text, lang })),
      {
        onItem: (i) => {
          if (runRef.current !== run) return;
          itemAtRef.current = i;
          setShadow({ key: target.key, line: items[i].line, state: "playing", cue: false });
        },
        onPause: () => {
          if (runRef.current !== run) return;
          setShadow((s) => (s ? { ...s, cue: true } : s));
        },
        onEnd: (reason) => {
          if (runRef.current !== run) return;
          stopRef.current = null;
          itemAtRef.current = null;
          if (reason === "done") {
            releaseLock();
            setShadow(null);
          } else {
            // 외부 멈춤(다른 소리·OS 끼어듦) — 그 문장에서 이어 들을 수 있게 남긴다. 다른 재생기면 감시자가 조작권을 놓는다
            setShadow((s) => (s ? { ...s, state: "paused", cue: false } : s));
            showState("paused");
          }
        },
      },
      { startIndex: item },
    );
    // 자기 큐 시작은 "다른 재생기"로 세지 않는다
    stopRef.current = watch ? watch.own(start) : start();
  }

  /**
   * ⏪/⏩(§15-7-3) — 따라 말하기가 **재생 중**일 때만. 조각 안이면 그 자리에서, 경계·쉼·기기 음성이면 앞/뒤 조각부터 다시 건다
   * (탭 핸들러 안에서 동기로). 마지막 조각에서 ⏩면 완주와 같게(바인딩 풀기). 잠금 화면 ±초도 이 함수다(§15-8-3).
   */
  function seekShadow(deltaSec: number) {
    const q = queueRef.current;
    if (!q || shadowRef.current?.state !== "playing") return;
    seekQueue(deltaSec, {
      current: itemAtRef.current,
      count: q.count,
      restart: (i) => playFrom(q.target, q.from, i, q.repeat),
      finish: () => stopShadow(true),
    });
  }

  function startShadow(target: JaDailyShadowTarget, from = 0) {
    // 읽을 조각이 없으면(빈 트랙) 잠금 화면도 잡지 않는다(Codex review 4 #5)
    if (buildJaDailyShadowItems(target.lines, repeatRef.current, from).length === 0) return;
    pauseAllMedia();
    unlockSpeechPlayback();
    bindFor(target);
    playFrom(target, from);
  }

  /** 화면 ⏸ — 바인딩은 남기고(직접 ⏸ = 조작권 유지) 그 문장에서 멈춘다 */
  function pauseShadow() {
    stopShadow(false);
    setShadow((s) => (s ? { ...s, state: "paused", cue: false } : s));
    showState("paused");
  }

  return { shadow, shadowRef, startShadow, pauseShadow, stopShadow, seekShadow };
}

export function JaDailyShadowRepeatSelect({ repeat, onChange }: { repeat: number; onChange: (v: number) => void }) {
  return (
    <label className="t-caption flex items-center gap-1 text-ink-2">
      따라 말하기 일본어
      <select className="u-input !w-auto !py-1" value={repeat} onChange={(e) => onChange(Number(e.target.value))}>
        {JA_DAILY_SHADOW_REPEATS.map((r) => (
          <option key={r} value={r}>
            {r}번
          </option>
        ))}
      </select>
    </label>
  );
}

/** ▶ / ⏸ / 이어서 + ⏹ / "따라 말해 보세요" 칩. active = 이 묶음의 따라 말하기 상태(아니면 null) */
export function JaDailyShadowControls({
  active,
  onStart,
  onPause,
  onResume,
  onStop,
  onSeek,
  testId,
}: {
  active: JaDailyShadowState | null;
  onStart: () => void;
  onPause: () => void;
  onResume: (line: number) => void;
  onStop: () => void;
  /** ⏪/⏩(§15-7) — 이 묶음의 따라 말하기가 켜져 있을 때만 줄을 보인다(재생 중일 때만 누를 수 있다) */
  onSeek?: (deltaSec: number) => void;
  testId: string;
}) {
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {active?.state === "playing" ? (
        <button type="button" className="u-btn u-btn-secondary" onClick={onPause}>
          ⏸ 따라 말하기 멈춤
        </button>
      ) : active?.state === "paused" ? (
        <>
          <button type="button" className="u-btn u-btn-secondary" onClick={() => onResume(active.line)}>
            ▶ 이어서 따라 말하기
          </button>
          <button type="button" className="u-btn u-btn-secondary" onClick={onStop}>
            ⏹ 그만
          </button>
        </>
      ) : (
        <button type="button" className="u-btn u-btn-secondary" onClick={onStart} data-testid={testId}>
          🗣️ 따라 말하기 ▶
        </button>
      )}
      {active?.cue ? (
        <span className="u-chip u-chip-accent" role="status">
          🗣️ 따라 말해 보세요
        </span>
      ) : null}
      {active && onSeek ? <SeekBar onSeek={onSeek} disabled={active.state !== "playing"} className="w-full" testId={`${testId}-seek`} /> : null}
    </div>
  );
}
