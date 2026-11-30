"use client";

/**
 * useStreak — `/api/streak` 한 번 읽은 것을 헤드라인·"누구 습관" 표시줄·가족 보드가 나눠 쓴다(SPEC §17-12 — 화면마다 다시 부르지 않는다).
 *
 * - 첫 구독자가 생길 때 읽고, 마지막 구독자가 사라지면 리스너를 뗀다(값은 남겨 다음 구독자가 바로 그린다 — 그때 다시 읽는다).
 * - seq 가드: 겹친 재조회 중 **마지막 요청의 응답만** 반영(늦게 온 옛 응답이 새 데이터를 덮지 않게). STREAK_REFRESH_EVENT마다 새로 읽는다.
 * - 화면이 다시 보이거나 앱 안에서 다른 화면으로 갈 때(헤드라인이 경로 변화에 부른다) KST 날짜가 바뀌어 있으면 다시 읽는다 — 켜 둔 채 자정을 넘긴 앱이 어제 응답의 "어제 …"를 그대로 말하지 않게.
 * - 실패는 조용히(보조 UI). 서버 렌더·첫 렌더는 null(hydration 안전).
 */

import { useSyncExternalStore } from "react";
import { kstTodayString } from "@/lib/kst";
import { STREAK_REFRESH_EVENT } from "@/lib/streak";
import type { StreakResponse } from "@/lib/streak-contract";

let data: StreakResponse | null = null;
let seq = 0;
let inFlight = 0;
const listeners = new Set<() => void>();

async function load(): Promise<void> {
  const mine = ++seq;
  inFlight += 1;
  try {
    const res = await fetch("/api/streak", { cache: "no-store" });
    if (!res.ok) return;
    const json = (await res.json()) as StreakResponse;
    if (mine === seq) {
      data = json;
      for (const l of [...listeners]) l();
    }
  } catch {
    /* 조용히 — 보조 UI, 실패해도 앱은 정상 */
  } finally {
    inFlight -= 1;
  }
}

/** 지금 읽는 중이면 그 응답을 기다린다(같은 화면에서 두 번 부르지 않게) — 가족 보드가 열릴 때 쓴다 */
export function ensureFreshStreak(): void {
  if (inFlight === 0) void load();
}

const onRefresh = () => void load(); // 기록 직후 — 읽는 중이어도 새로 읽는다(그 응답은 기록 전 값일 수 있다)
/** 읽어 둔 응답이 어제 것이면 다시 읽는다 */
export function refreshStreakIfNewDay(): void {
  if (data !== null && data.today !== kstTodayString()) ensureFreshStreak();
}
const onVisible = () => {
  if (document.visibilityState === "visible") refreshStreakIfNewDay();
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener(STREAK_REFRESH_EVENT, onRefresh);
    document.addEventListener("visibilitychange", onVisible);
    ensureFreshStreak();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener(STREAK_REFRESH_EVENT, onRefresh);
      document.removeEventListener("visibilitychange", onVisible);
    }
  };
}

export function useStreak(): StreakResponse | null {
  return useSyncExternalStore(subscribe, () => data, () => null);
}
