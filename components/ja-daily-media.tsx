"use client";

/**
 * components/ja-daily-media.tsx — 🗓️ 오늘의 일본어 **원음 재생**(설계 §2-2 재생) 공용 조각.
 *
 * - `useJaAudioUrls(keys)` — 기기 보관소(IndexedDB `eunwoo-ja-audio`, lib/ja-audio-store)에서 트랙을 꺼내 object URL을 만든다.
 *   보관소는 바이트로 저장하고 꺼낼 때마다 새 메모리 Blob을 준다(IDB 레코드를 가리키는 Blob을 재생에 쓰지 않는다 — app-patterns §8
 *   WebKit Blob 결함). 못 읽으면 그 트랙은 "원음 없음"으로 보고 합성 음성으로 간다. 언마운트·키 변경 때 revoke.
 *   서버로는 아무것도 보내지 않는다.
 * - `JaDailyAudio` — 원음이 있으면 `<audio controls>`(+ ⏪/⏩ 건너뛰기 — RecordingPlayer, SPEC §15-6), 없으면 "원음 없음 · 합성 음성" 칩 + 대본 합성 이어 읽기(`speakQueue`, ja-JP).
 *   원음과 합성 음성이 겹치지 않게 재생 시작 때 서로를 멈춘다.
 */

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { getJaAudioTrack } from "@/lib/ja-audio-store";
import { RecordingPlayer } from "@/components/recording-player";
import { speakQueue, stopSpeaking, unlockSpeechPlayback, type SpeakQueueItem } from "@/lib/speech";
import { SeekBar } from "@/components/seek-bar";
import { useQueueSeek } from "@/components/use-queue-seek";
import { WORD_SEEK_LEAD_SEC } from "@/lib/word-seek";

/** 화면의 모든 <audio>를 멈춘다(원음끼리·원음과 합성 음성이 겹치지 않게). except는 남긴다 */
export function pauseAllMedia(except?: HTMLMediaElement | null): void {
  if (typeof document === "undefined") return;
  for (const el of Array.from(document.querySelectorAll("audio"))) {
    if (el !== except && !el.paused) {
      try {
        el.pause();
      } catch {
        /* 무시 */
      }
    }
  }
}

/** key → object URL(없으면 null). 읽는 동안은 키가 없다(undefined).
 *  get = 트랙을 꺼낼 보관소(기본 일본어 `eunwoo-ja-audio` — 🗽 영어회화는 `eunwoo-en-talk-audio`의 getEnTalkAudioTrack, SPEC §28-5).
 *  모듈 수준 함수를 넘긴다(렌더마다 새 함수면 다시 읽는다). */
export function useJaAudioUrls(keys: readonly string[], get: (key: string) => Promise<{ blob: Blob } | null> = getJaAudioTrack): Record<string, string | null> {
  const sig = [...new Set(keys)].sort().join("\n");
  const [urls, setUrls] = useState<Record<string, string | null>>({});
  useEffect(() => {
    let alive = true;
    const made: string[] = [];
    const list = sig ? sig.split("\n") : [];
    setUrls({});
    void (async () => {
      const out: Record<string, string | null> = {};
      for (const k of list) {
        let url: string | null = null;
        try {
          const t = await get(k);
          if (t && t.blob.size > 0) url = URL.createObjectURL(t.blob);
        } catch {
          url = null;
        }
        if (!alive) {
          // 읽는 동안 정리(언마운트·키 변경)가 이미 돌았다 — 방금 만든 URL은 아무도 해제하지 않으니 여기서 놓는다(QA daily-full P3-5)
          if (url) URL.revokeObjectURL(url);
          break;
        }
        if (url) made.push(url);
        out[k] = url;
      }
      if (alive) setUrls(out);
    })();
    return () => {
      alive = false;
      for (const u of made) URL.revokeObjectURL(u);
    };
  }, [sig, get]);
  return urls;
}

/** 원음 칩 */
export function NoAudioChip() {
  return (
    <span className="u-chip" data-testid="ja-daily-no-audio">
      원음 없음 · 합성 음성
    </span>
  );
}

/** 합성 이어 읽기 손잡이(§15-7-4 ①) — 화면의 줄 탭이 "이어 읽기가 도는 중이면 그 줄로 이동"을 하려고 쥔다 */
export interface JaDailyAudioCtl {
  /** 합성 이어 읽기가 재생 중인가 */
  synthOn: () => boolean;
  /** fallback의 `line`번째 줄부터(빈 줄은 건너뛴 번호로 옮긴다), `frac`이면 그 줄 안 그 자리부터. ⚠️ 탭 핸들러 안에서 동기로 */
  jumpSynth: (line: number, frac?: number) => void;
}

/**
 * 원음 ▶ 또는 합성 음성 이어 읽기. url: undefined = 읽는 중, null = 원음 없음.
 * fallback: 원음이 없을 때 읽을 일본어 조각들(비면 버튼을 그리지 않는다).
 * ctlRef: 합성 이어 읽기 손잡이를 받을 ref(언마운트 때 null로 되돌린다).
 * onAudioElement: 원음 재생기 `<audio>`를 부모에게 알린다(대본 줄 탭 → 그 줄 시각으로 이동, SPEC §15-8-2 — 원음 키로 찾지 않고
 *   카드가 자기 재생기를 직접 쥔다). 원음이 없거나 사라지면 null.
 */
export function JaDailyAudio({
  url,
  fallback,
  label = "원음",
  ctlRef,
  onAudioElement,
}: {
  url: string | null | undefined;
  fallback: readonly string[];
  label?: string;
  ctlRef?: MutableRefObject<JaDailyAudioCtl | null>;
  onAudioElement?: (el: HTMLAudioElement | null) => void;
}) {
  const [synth, setSynth] = useState(false);
  /** 합성 이어 읽기의 지금 조각(⏪/⏩ — §15-7) */
  const [at, setAt] = useState<number | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const itemsRef = useRef<SpeakQueueItem[]>([]);
  /** fallback 줄 번호 → items 번호(빈 줄은 -1) */
  const lineToItemRef = useRef<number[]>([]);
  const synthRef = useRef(false);
  const runRef = useRef(0);
  /** 원음 없을 때 합성 이어 읽기 — `from`부터(`frac`이면 그 조각 안 그 자리부터). ⚠️ 탭 핸들러 안에서 동기로. 실행 번호로 옛 큐의 onEnd를 무시한다 */
  const startSynth = (from: number, frac?: number) => {
    const items = itemsRef.current;
    if (from >= items.length) return;
    pauseAllMedia();
    unlockSpeechPlayback();
    const run = ++runRef.current;
    synthRef.current = true;
    setSynth(true);
    setAt(null);
    const stop = speakQueue(
      items,
      {
        onItem: (i) => {
          if (runRef.current === run) setAt(i);
        },
        onEnd: () => {
          if (runRef.current !== run) return;
          stopRef.current = null;
          synthRef.current = false;
          setSynth(false);
          setAt(null);
        },
      },
      frac && frac > 0 ? { startIndex: from, startOffsetFrac: frac, startLeadSec: WORD_SEEK_LEAD_SEC } : { startIndex: from },
    );
    if (runRef.current === run) stopRef.current = stop;
  };
  const stopSynth = () => {
    runRef.current += 1;
    stopRef.current?.();
    stopRef.current = null;
    synthRef.current = false;
    setSynth(false);
    setAt(null);
  };
  const onSeek = useQueueSeek({
    current: synth ? at : null,
    count: itemsRef.current.length,
    restart: (i) => startSynth(i),
    finish: stopSynth,
  });
  // 손잡이는 매 렌더 최신 함수로(startSynth가 지금 items를 읽는다)
  const ctl: JaDailyAudioCtl = {
    synthOn: () => synthRef.current,
    jumpSynth: (line, frac) => {
      const i = lineToItemRef.current[line] ?? -1;
      if (i >= 0) startSynth(i, frac);
    },
  };
  if (ctlRef) ctlRef.current = ctl;
  useEffect(
    () => () => {
      runRef.current += 1;
      stopRef.current?.();
      stopRef.current = null;
      synthRef.current = false;
      if (ctlRef) ctlRef.current = null;
    },
    [],
  );
  if (url === undefined) return <p className="t-caption text-ink-3">원음 확인 중…</p>;
  if (url) {
    return (
      <RecordingPlayer
        preload="metadata"
        src={url}
        className="w-full"
        ariaLabel={label}
        audioTestId="ja-daily-audio"
        onAudioElement={onAudioElement}
        onPlay={(e) => {
          stopSpeaking();
          pauseAllMedia(e.currentTarget);
        }}
      />
    );
  }
  const items: SpeakQueueItem[] = [];
  const lineToItem: number[] = [];
  for (const raw of fallback) {
    const text = raw.trim();
    lineToItem.push(text ? items.length : -1);
    if (text) items.push({ text, lang: "ja-JP" });
  }
  itemsRef.current = items;
  lineToItemRef.current = lineToItem;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <NoAudioChip />
      {items.length > 0 ? (
        <button
          type="button"
          className="u-btn u-btn-secondary"
          data-testid="ja-daily-synth"
          onClick={() => {
            if (synth) {
              stopSynth();
              return;
            }
            startSynth(0);
          }}
        >
          {synth ? "⏹ 멈추기" : "▶ 합성 음성으로 듣기"}
        </button>
      ) : null}
      {synth ? <SeekBar onSeek={onSeek} disabled={at === null} className="w-full" testId="ja-daily-synth-seek" /> : null}
    </div>
  );
}
