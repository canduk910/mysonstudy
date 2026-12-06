"use client";

/**
 * components/en-talk-audio.ts — 🗽 매일 영어회화 **원음 구간 재생**(SPEC §28-7 ①②③). 브라우저 전용 조각.
 *
 * 원음은 일차별 트랙 하나(`en-talk-d001` …, 기기 IndexedDB)이고 문장은 그 안의 구간(clip `{startMs, endMs}`)이다.
 * - `playSegment(el, url, clip, alive)` — 한 오디오 요소로 구간만 튼다(시작 위치로 옮겨 재생 → 끝 시각에 멈춤). 끝나면 true,
 *   멈췄거나(alive()가 false) 재생을 못 하면 false. 시간 이벤트가 늦게 와도 안전 타이머(구간 길이 + 3초)로 끝낸다.
 * - `playSilence(el, ms, alive)` — 같은 요소로 무음 WAV(lib/speech `makeSilentWav`)를 튼다(따라 말할 쉼 — 잠금 화면에서도 오디오 세션이
 *   끊기지 않게. JS 타이머는 iOS가 멈춘다). 못 틀면 타이머로 기다린다.
 * 같은 요소를 계속 쓴다 — 첫 재생을 사용자 탭 안에서 한 요소는 뒤이은 play()도 허용된다(iOS).
 */

import type { EnTalkClip } from "@/lib/en-talk-contract";
import { makeSilentWav } from "@/lib/speech";

const silentUrls = new Map<number, string>();
function silentUrl(ms: number): string {
  const bucket = Math.max(100, Math.min(15_000, Math.round(ms / 100) * 100));
  let u = silentUrls.get(bucket);
  if (!u) {
    u = URL.createObjectURL(makeSilentWav(bucket));
    silentUrls.set(bucket, u);
  }
  return u;
}

/**
 * 요소의 지금 주인(구간·쉼 재생 번호) — 옛 재생이 늦게 끝나며 요소를 멈출 때, 그새 같은 요소로 새 재생이 시작됐으면 건드리지 않는다
 * (⏪/⏩ 경계에서 곧바로 다시 걸 때 — §15-7-3).
 */
const owner = new WeakMap<HTMLAudioElement, number>();
let ownerSeq = 0;
function pauseIfOwner(el: HTMLAudioElement, id: number): void {
  if (owner.get(el) !== id) return;
  try {
    el.pause();
  } catch {
    /* 무시 */
  }
}

/** 구간 안 이동 통로(§15-7-3) — playSegment가 재생 중에 채운다. 목표가 구간 밖이면 아무것도 안 바꾸고 before/after */
export interface SegmentSeekCtl {
  seek: ((deltaSec: number) => "moved" | "before" | "after" | "unseekable") | null;
}

function setSrc(el: HTMLAudioElement, url: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (el.src === url && el.readyState >= 1) {
      resolve(true);
      return;
    }
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      el.removeEventListener("loadedmetadata", onMeta);
      el.removeEventListener("error", onErr);
      window.clearTimeout(t);
      resolve(ok);
    };
    const onMeta = () => finish(true);
    const onErr = () => finish(false);
    el.addEventListener("loadedmetadata", onMeta);
    el.addEventListener("error", onErr);
    const t = window.setTimeout(() => finish(el.readyState >= 1), 5000);
    el.src = url;
    el.load();
  });
}

/**
 * 구간 재생 — 끝까지 갔으면 true.
 * `fromMs`(선택, §15-7-4 단어 탭): 구간 안 이 시각부터(구간 밖이면 구간 시작). `ctl`(선택, §15-7-3): 재생 중 구간 안 ⏪/⏩ 통로.
 */
export async function playSegment(
  el: HTMLAudioElement,
  url: string,
  clip: EnTalkClip,
  alive: () => boolean,
  fromMs?: number,
  ctl?: SegmentSeekCtl,
): Promise<boolean> {
  if (!(await setSrc(el, url)) || !alive()) return false;
  const id = ++ownerSeq;
  owner.set(el, id);
  return new Promise((resolve) => {
    let done = false;
    const endSec = clip.endMs / 1000;
    const startSec = clip.startMs / 1000;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      el.removeEventListener("timeupdate", check);
      el.removeEventListener("ended", onEnded);
      el.removeEventListener("pause", onPause);
      window.clearInterval(iv);
      window.clearTimeout(safety);
      if (ctl && ctl.seek === seekFn) ctl.seek = null;
      pauseIfOwner(el, id);
      resolve(ok);
    };
    const check = () => {
      if (!alive()) finish(false);
      else if (el.currentTime >= endSec) finish(true);
    };
    const onEnded = () => finish(true);
    // 밖에서 멈춤(잠금 화면 ⏸·다른 소리) — 끝 시각 전에 멈추면 멈춘 것으로 본다
    const onPause = () => {
      if (!done && el.currentTime < endSec - 0.05) finish(false);
    };
    el.addEventListener("timeupdate", check);
    el.addEventListener("ended", onEnded);
    const iv = window.setInterval(check, 80);
    let safety = window.setTimeout(() => finish(alive()), clip.endMs - clip.startMs + 3000);
    const seekFn = (deltaSec: number): "moved" | "before" | "after" | "unseekable" => {
      if (done) return "unseekable";
      const target = el.currentTime + deltaSec;
      if (target < startSec) return "before";
      if (target > endSec) return "after";
      try {
        el.currentTime = target;
      } catch {
        return "unseekable";
      }
      // 안전 타이머를 남은 길이 + 3초로 다시(뒤로 옮겼는데 옛 타이머가 먼저 끊지 않게)
      window.clearTimeout(safety);
      safety = window.setTimeout(() => finish(alive()), (endSec - target) * 1000 + 3000);
      return "moved";
    };
    if (ctl) ctl.seek = seekFn;
    const from = typeof fromMs === "number" && fromMs > clip.startMs && fromMs < clip.endMs ? fromMs : clip.startMs;
    try {
      el.currentTime = from / 1000;
    } catch {
      /* 일부 브라우저는 메타데이터 직후 seek를 늦게 받는다 — 그대로 재생 */
    }
    el.play().then(
      () => el.addEventListener("pause", onPause),
      () => finish(false),
    );
  });
}

/** 무음 쉼 — 끝까지 기다렸으면 true */
export async function playSilence(el: HTMLAudioElement, ms: number, alive: () => boolean): Promise<boolean> {
  if (ms <= 0) return alive();
  const wait = (t: number) => new Promise<boolean>((r) => window.setTimeout(() => r(alive()), t));
  if (!(await setSrc(el, silentUrl(ms)))) return wait(ms);
  if (!alive()) return false;
  const id = ++ownerSeq;
  owner.set(el, id);
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      el.removeEventListener("ended", onEnded);
      window.clearInterval(iv);
      window.clearTimeout(safety);
      resolve(ok);
    };
    const onEnded = () => finish(alive());
    el.addEventListener("ended", onEnded);
    const iv = window.setInterval(() => {
      if (!alive()) {
        pauseIfOwner(el, id);
        finish(false);
      }
    }, 100);
    const safety = window.setTimeout(() => finish(alive()), ms + 1500);
    try {
      el.currentTime = 0;
    } catch {
      /* 무시 */
    }
    el.play().catch(() => {
      // 무음을 못 틀면 타이머로
      window.clearTimeout(safety);
      window.setTimeout(() => finish(alive()), ms);
    });
  });
}

/** 첫 탭 안에서 요소를 깨운다(iOS — 이 요소의 뒤이은 play()가 허용되게). 소리 없음 */
export function primeAudioElement(el: HTMLAudioElement): void {
  try {
    el.src = silentUrl(100);
    void el.play().catch(() => undefined);
  } catch {
    /* 무시 */
  }
}
