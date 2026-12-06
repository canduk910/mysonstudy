/**
 * lib/media-session.ts — 잠금 화면 조작(Media Session ⏯·⏭·⏮)을 **켜고 싶은 플레이어만** 켜는 얇은 관문
 *
 * 왜 따로 두는가(`docs/harness/toeic.md` §12-5-2): 발음 큐(`lib/speech.ts`)는 Media Session을 **걸지 않는다**. 표현집 전체 듣기·
 * 해설 낭독·응시 질문 음성·운동 안내 같은 기존 화면에서는 잠금 화면 ⏸가 지금처럼 **정지**여야 한다(큐 요소에 우리가 일으키지 않은
 * pause가 오면 "stopped" — SPEC §18-2). 핸들러를 걸면 브라우저가 ⏸를 요소에 직접 보내지 않고 핸들러를 부르므로, 걸지 않은 화면의
 * 동작은 한 줄도 바뀌지 않는다. 템플릿 따라 말하기 플레이어처럼 "멈추고 이어 듣기·다음 예문"이 필요한 화면만 이 함수로 켠다.
 *
 * 규약
 * - 재생을 시작할 때 `bindMediaSession(...)`, 멈추거나 화면을 떠날 때 돌려받은 함수를 부른다(`useEffect` cleanup). 푸는 함수는
 *   **자기가 건 바인딩일 때만** 푼다 — 뒤에 건 바인딩(다른 플레이어·다시 건 같은 플레이어)을 지우지 않는다.
 * - 핸들러 안에서는 탭 핸들러와 같은 규칙을 따른다(큐를 멈출 때는 큐가 돌려준 stop). 핸들러 예외는 삼킨다.
 * - 지원하지 않는 브라우저·동작(`setActionHandler`가 던짐)은 조용히 넘어간다(best-effort). 런타임 import 0 — 클라이언트 번들 안전.
 *
 * ±초(SPEC §15-8-3, 2026-12-07): `seekbackward`/`seekforward`도 ACTIONS에 든다 — 그래야 풀 때 함께 지워져 토익·운동 화면에 남지 않는다.
 * 핸들러는 OS가 준 `details`를 받는다(`mediaSeekSeconds`로 폭을 고른다 — 인자를 안 쓰는 기존 콜백은 그대로).
 *
 * 조작권(§15-8-3): 체인이 잠금 화면을 쥐는 것은 재생 중이거나 사용자가 직접 ⏸한 동안만이다. 다른 재생기(원음 `<audio>`·다른 발음 큐)가
 * 시작되면 놓는다 — `watchForeignPlayback`이 그 신호를 준다. 재생 상태 표시는 지금 바인딩의 주인만 바꾼다
 * (`setMediaSessionPlaybackState(state, owner)` — owner를 넘긴 호출은 그 바인딩이 아직 걸려 있을 때만 쓴다).
 */

/** 이 모듈이 다루는 잠금 화면 동작. */
export type MediaSessionActionName = "play" | "pause" | "nexttrack" | "previoustrack" | "stop" | "seekbackward" | "seekforward";

/** OS가 핸들러에 넘기는 정보 중 이 모듈이 쓰는 칸(±초의 seekOffset — 초) */
export interface MediaSessionActionInfo {
  action?: string;
  seekOffset?: number;
}

/** 잠금 화면에 보일 정보와 동작 핸들러. 비워 둔 동작은 걸지 않는다(브라우저 기본 동작). */
export interface MediaSessionBinding {
  /** 제목(예: "틀 따라 말하기") */
  title: string;
  /** 부제(예: 유형 이름 · 묶음 이름) */
  artist?: string;
  album?: string;
  actions: Partial<Record<MediaSessionActionName, (details?: MediaSessionActionInfo) => void>>;
}

export const MEDIA_SESSION_ACTIONS: readonly MediaSessionActionName[] = ["play", "pause", "nexttrack", "previoustrack", "stop", "seekbackward", "seekforward"];
const ACTIONS = MEDIA_SESSION_ACTIONS;

/** 푸는 함수 → 바인딩 번호(조작권 판정 `ownsMediaSession`) */
const bindingIds = new WeakMap<() => void, number>();

/** 지금 걸려 있는 바인딩의 번호(0 = 없음). 푸는 함수가 자기 번호일 때만 푼다. */
let activeBinding = 0;
let bindingSeq = 0;

function getSession(): MediaSession | null {
  try {
    if (typeof navigator === "undefined") return null;
    return (navigator as Navigator & { mediaSession?: MediaSession }).mediaSession ?? null;
  } catch {
    return null;
  }
}

function clearHandlers(ms: MediaSession): void {
  for (const a of ACTIONS) {
    try {
      ms.setActionHandler(a, null);
    } catch {
      /* 지원하지 않는 동작 */
    }
  }
}

/** 이 브라우저에 Media Session이 있는가(마운트 후에 부른다 — 렌더 중 호출은 hydration mismatch). */
export function isMediaSessionSupported(): boolean {
  return getSession() !== null;
}

/**
 * 잠금 화면 정보·핸들러를 건다(앞 바인딩의 핸들러는 먼저 뗀다). 돌려받은 함수를 부르면 **그 바인딩이 아직 걸려 있을 때만**
 * 핸들러·정보를 모두 null로 푼다. 지원하지 않으면 아무것도 하지 않는 함수를 돌려준다.
 */
export function bindMediaSession(binding: MediaSessionBinding): () => void {
  const ms = getSession();
  if (!ms) return () => {};
  const id = ++bindingSeq;
  clearHandlers(ms);
  activeBinding = id;
  try {
    if (typeof MediaMetadata !== "undefined") {
      ms.metadata = new MediaMetadata({ title: binding.title, artist: binding.artist ?? "", album: binding.album ?? "" });
    }
  } catch {
    /* 정보 없이도 핸들러는 건다 */
  }
  for (const a of ACTIONS) {
    const fn = binding.actions[a];
    if (!fn) continue;
    try {
      ms.setActionHandler(a, (details?: MediaSessionActionDetails) => {
        try {
          fn(details as MediaSessionActionInfo | undefined);
        } catch {
          /* 핸들러 예외는 삼킨다 */
        }
      });
    } catch {
      /* 이 동작은 지원하지 않는다 */
    }
  }
  const unbind = () => {
    if (activeBinding !== id) return; // 뒤에 건 바인딩을 지우지 않는다
    activeBinding = 0;
    clearHandlers(ms);
    try {
      ms.metadata = null;
    } catch {
      /* noop */
    }
    try {
      ms.playbackState = "none";
    } catch {
      /* noop */
    }
  };
  bindingIds.set(unbind, id);
  return unbind;
}

/** 이 푸는 함수의 바인딩이 지금 걸려 있는가(= 잠금 화면 조작권을 쥐고 있는가). null·미지원이면 false */
export function ownsMediaSession(unbind: (() => void) | null | undefined): boolean {
  if (!unbind) return false;
  const id = bindingIds.get(unbind);
  return id !== undefined && id === activeBinding;
}

/**
 * 잠금 화면의 재생 상태 표시(⏯ 모양)를 맞춘다. 지원하지 않으면 조용히 넘어간다.
 * `owner`(그 플레이어의 푸는 함수)를 넘기면 **그 바인딩이 지금 주인일 때만** 쓴다 — 조작권을 놓은 체인이 남의 표시를 바꾸지 않게
 * (§15-8-3). 넘기지 않으면(토익·운동 — 옛 호출) 예전처럼 늘 쓴다.
 */
export function setMediaSessionPlaybackState(state: "none" | "paused" | "playing", owner?: (() => void) | null): void {
  if (owner !== undefined && !ownsMediaSession(owner)) return;
  const ms = getSession();
  if (!ms) return;
  try {
    ms.playbackState = state;
  } catch {
    /* noop */
  }
}

/**
 * 잠금 화면 진행 막대(남은 시간)를 맞춘다 — 운동 휴식의 잠금화면 타이머(SPEC §19-9 실험)가 쓴다. `duration`·`position`은 초.
 * 값이 잘못됐거나(position > duration 등) 지원하지 않으면 조용히 넘어간다. null이면 지운다. 토익 플레이어는 부르지 않는다.
 */
export function setMediaSessionPositionState(state: { duration: number; position: number; playbackRate?: number } | null): void {
  const ms = getSession();
  if (!ms || typeof ms.setPositionState !== "function") return;
  try {
    if (state === null) {
      ms.setPositionState();
      return;
    }
    const duration = Math.max(0, state.duration);
    const position = Math.min(duration, Math.max(0, state.position));
    ms.setPositionState({ duration, position, playbackRate: state.playbackRate ?? 1 });
  } catch {
    /* noop */
  }
}

/**
 * ±초 폭(초) — OS가 양의 유한한 `seekOffset`을 주면 그 값, 아니면 **누른 시점의** 화면 폭(`fallbackSec` — `rec-seek-step`).
 * 방향 부호는 부르는 쪽이 붙인다.
 */
export function mediaSeekSeconds(details: MediaSessionActionInfo | null | undefined, fallbackSec: number): number {
  const o = details?.seekOffset;
  return typeof o === "number" && Number.isFinite(o) && o > 0 ? o : fallbackSec;
}

// ---------------------------------------------------------------------------
// 다른 재생기 감지 — 조작권 놓기(§15-8-3)
// ---------------------------------------------------------------------------

/** 발음 큐·단발(`lib/speech.ts` speak·speakQueue)이 이전 재생을 끊은 **직후** 창에 쏘는 신호 */
export const PLAYBACK_START_EVENT = "eunwoo:playback-start";

/** 지금 자기 재생을 시작하는 감시자 번호(0 = 없음) — 자기 큐 시작은 "다른 재생기"로 세지 않는다 */
let ownStarter = 0;
let watcherSeq = 0;

/** speech.ts가 부른다(런타임 import는 speech → 여기 한 방향). 창이 없으면 아무것도 안 한다 */
export function notePlaybackStart(): void {
  try {
    if (typeof window === "undefined" || typeof window.dispatchEvent !== "function" || typeof CustomEvent === "undefined") return;
    window.dispatchEvent(new CustomEvent(PLAYBACK_START_EVENT));
  } catch {
    /* noop */
  }
}

export interface ForeignPlaybackWatch {
  /** 자기 재생 시작(발음 큐 걸기)을 이 안에서 — 그동안 온 신호는 무시한다 */
  own<T>(fn: () => T): T;
  stop(): void;
}

/**
 * 다른 재생기가 시작되면 `onForeign(kind)`를 부른다 — 문서 안 `<audio>`/`<video>`의 play(캡처 — play는 버블링하지 않는다)는 "media",
 * 발음 큐·단발 시작은 "speech". 자기 재생은 `own(fn)` 안에서 시작하면 세지 않는다(문서에 붙지 않은 자기 `<audio>`는 원래 안 보인다).
 * 창·문서가 없으면 아무것도 안 하는 감시자를 돌려준다.
 */
export function watchForeignPlayback(onForeign: (kind: "media" | "speech") => void, isOwnElement?: (el: EventTarget) => boolean): ForeignPlaybackWatch {
  const id = ++watcherSeq;
  const own = <T,>(fn: () => T): T => {
    const prev = ownStarter;
    ownStarter = id;
    try {
      return fn();
    } finally {
      ownStarter = prev;
    }
  };
  if (typeof window === "undefined" || typeof document === "undefined" || typeof document.addEventListener !== "function") {
    return { own, stop: () => {} };
  }
  const fire = (kind: "media" | "speech") => {
    try {
      onForeign(kind);
    } catch {
      /* 감시자 예외는 삼킨다 */
    }
  };
  const onPlay = (e: Event) => {
    const t = e.target;
    if (!t || (isOwnElement && isOwnElement(t))) return;
    if (typeof HTMLMediaElement !== "undefined" && !(t instanceof HTMLMediaElement)) return;
    fire("media");
  };
  const onSpeech = () => {
    if (ownStarter === id) return;
    fire("speech");
  };
  document.addEventListener("play", onPlay, { capture: true });
  window.addEventListener(PLAYBACK_START_EVENT, onSpeech);
  let stopped = false;
  return {
    own,
    stop: () => {
      if (stopped) return;
      stopped = true;
      document.removeEventListener("play", onPlay, { capture: true }); // 객체 옵션 — 불리언 capture를 짝으로 못 푸는 런타임이 있다(Node EventTarget)
      window.removeEventListener(PLAYBACK_START_EVENT, onSpeech);
    },
  };
}
