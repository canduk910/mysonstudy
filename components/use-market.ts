"use client";

/**
 * components/use-market.ts — 🛒 스트릭 마켓 읽기 훅(SPEC §28-2·§28-3). `GET /api/market` 한 번을 한 화면의 여러 조각(허브 "내 스트릭"·
 * 영어회화 허브 카드)이 나눠 쓴다 — 진행 중인 요청 하나를 모듈에서 공유한다(같은 화면에서 두 번 읽지 않는다).
 * 한 번 읽은 것은 30초 동안 나눠 쓴다. 구독·중단 뒤에는 `refreshMarket()`이 세대를 올려 다시 읽고(늦게 온 옛 응답은 버린다),
 * 스트릭 갱신 신호(STREAK_REFRESH_EVENT)도 모듈에서 한 번만 받아 같은 일을 한다.
 * 못 읽으면 null 그대로(조용한 폴백 — 허브는 링크만 남는다). AI 없음.
 */

import { useEffect, useState } from "react";
import type { MarketOk, MarketResponse } from "@/lib/streak-market";
import { STREAK_REFRESH_EVENT } from "@/lib/streak";

const MARKET_REFRESH_EVENT = "eunwoo:market-refresh";
/** 한 번 읽은 마켓을 이만큼 나눠 쓴다(화면을 옮겨 다닐 때 같은 데이터를 다시 받지 않게) */
const SHARE_MS = 30_000;
/** 마켓 읽기 기한 — 넘기면 못 읽음(null) */
const MARKET_FETCH_TIMEOUT_MS = 10_000;

/**
 * 모듈 공유 상태 — 세대(gen)로 늦게 온 옛 응답을 버린다(Codex 리뷰 P3).
 * 구독·중단·스트릭 갱신이 gen을 올리고, 그 전 세대의 응답은 화면에 쓰지 않는다.
 */
let gen = 0;
let inflight: { gen: number; p: Promise<MarketOk | null> } | null = null;
let last: { gen: number; at: number; data: MarketOk } | null = null;
let streakHooked = false;

function fetchMarket(): Promise<MarketOk | null> {
  const g = gen;
  if (inflight && inflight.gen === g) return inflight.p;
  // 기한 — 응답이 매달려도 "읽는 중"에 머물지 않고 못 읽음(null)으로 끝낸다(허브의 구독 카드가 끝내 숨지 않게 — Codex 리뷰 P2, 2026-12-12)
  const p = fetch("/api/market", { cache: "no-store", signal: AbortSignal.timeout(MARKET_FETCH_TIMEOUT_MS) })
    .then((r) => r.json() as Promise<MarketResponse>)
    .then((b) => (b && b.ok ? b : null))
    .catch(() => null)
    .then((b) => {
      if (b && g === gen) last = { gen: g, at: Date.now(), data: b };
      return b;
    });
  inflight = { gen: g, p };
  void p.finally(() => {
    if (inflight && inflight.p === p) inflight = null;
  });
  return p;
}

/** 구독·중단·🔥 갱신 뒤 — 세대를 올려 이 화면의 마켓 조각을 모두 한 번 다시 읽게 한다 */
export function refreshMarket(): void {
  gen += 1;
  inflight = null;
  last = null;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(MARKET_REFRESH_EVENT));
}

/** undefined = 읽는 중, null = 못 읽음 */
export function useMarket(): MarketOk | null | undefined {
  const [m, setM] = useState<MarketOk | null | undefined>(() => (last && last.gen === gen && Date.now() - last.at < SHARE_MS ? last.data : undefined));
  useEffect(() => {
    let alive = true;
    // 스트릭 갱신 신호는 모듈에서 한 번만 받는다(조각 수만큼 따로 다시 읽지 않게)
    if (!streakHooked) {
      streakHooked = true;
      window.addEventListener(STREAK_REFRESH_EVENT, () => refreshMarket());
    }
    const load = () => {
      if (last && last.gen === gen && Date.now() - last.at < SHARE_MS) {
        setM(last.data);
        return;
      }
      const g = gen;
      void fetchMarket().then((b) => {
        // 그사이 세대가 바뀌었으면(구독·중단) 옛 응답은 버린다 — 새 세대 읽기가 따로 온다
        if (alive && g === gen) setM(b);
      });
    };
    load();
    window.addEventListener(MARKET_REFRESH_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(MARKET_REFRESH_EVENT, load);
    };
  }, []);
  return m;
}

/** 구독하기(POST /api/market/subscriptions) — 결과 본문 그대로. 성공하면 마켓 조각을 다시 읽게 한다 */
export async function subscribeMarket(input: { person: string; courseId: string; planDays: number; inherit?: boolean }): Promise<import("@/lib/streak-market").MarketSubscribeResponse | null> {
  try {
    const res = await fetch("/api/market/subscriptions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
    const body = (await res.json().catch(() => null)) as import("@/lib/streak-market").MarketSubscribeResponse | null;
    // 409 already_active도 다시 읽는다(다른 기기·탭이 먼저 구독했거나 완강 확정이 늦은 경우 — 화면을 최신으로)
    if (body?.ok || (body && !body.ok && body.error === "already_active")) refreshMarket();
    return body;
  } catch {
    return null;
  }
}

/** 중단(PATCH /api/market/subscriptions/[id]) */
export async function stopMarketSubscription(id: string): Promise<import("@/lib/streak-market").MarketStopResponse | null> {
  try {
    const res = await fetch(`/api/market/subscriptions/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "stopped" }) });
    const body = (await res.json().catch(() => null)) as import("@/lib/streak-market").MarketStopResponse | null;
    refreshMarket();
    return body;
  } catch {
    return null;
  }
}
