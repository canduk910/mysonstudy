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

/** 구간 재생 — 끝까지 갔으면 true */
export async function playSegment(el: HTMLAudioElement, url: string, clip: EnTalkClip, alive: () => boolean): Promise<boolean> {
  if (!(await setSrc(el, url)) || !alive()) return false;
  return new Promise((resolve) => {
    let done = false;
    const endSec = clip.endMs / 1000;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      el.removeEventListener("timeupdate", check);
      el.removeEventListener("ended", onEnded);
      el.removeEventListener("pause", onPause);
      window.clearInterval(iv);
      window.clearTimeout(safety);
      try {
        el.pause();
      } catch {
        /* 무시 */
      }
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
    const safety = window.setTimeout(() => finish(alive()), clip.endMs - clip.startMs + 3000);
    try {
      el.currentTime = clip.startMs / 1000;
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
        try {
          el.pause();
        } catch {
          /* 무시 */
        }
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
