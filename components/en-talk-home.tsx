"use client";

/**
 * components/en-talk-home.tsx — 🗽 매일 영어회화 홈 `/{appa|mama|eunwoo}/en-talk`(SPEC §28-6·§28-7 · §28-11).
 *
 * `GET /api/en-talk?person=` 하나로 그린다: 구독 상태(n/N일 · 🔥 연속 · 🏅 완강) · 오늘 회차 시작 · 회차 과정표(L칸 — 끝낸 칸 ✓·복습 회차 표시·
 * 다시 하기) · 원음 상태(이 기기 트랙 수/100) · 가져오기 둘(내용 파일 → `POST /api/en-talk/import` / 원음 jpack → 기기 IndexedDB
 * `eunwoo-en-talk-audio` — 서버로 보내지 않는다).
 * 구독이 없거나(또는 완강·중단 뒤) 진행 중 구독이 없으면 일정 고르기(마켓과 같은 `POST /api/market/subscriptions`)를 먼저 보인다.
 * 완강 뒤에는 자유 복습(아무 회차나 다시 하기 — replay)만. AI 없음.
 */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { EnTalkHomeOk, EnTalkHomeResponse, EnTalkImportResponse } from "@/lib/en-talk-contract";
import { importEnTalkAudioPack, listEnTalkAudioKeys, requestEnTalkAudioPersist } from "@/lib/en-talk-audio-store";
import { EN_TALK_TOTAL_DAYS, enTalkSessionLabel, enTalkTrackKey } from "@/lib/en-talk-plan";
import { PERSON_HUB_HREF, type Person } from "@/lib/person-area";
import { marketCourseOf, marketDayKo, subscriptionStatusKo } from "@/lib/streak-market";
import { subscribeMarket } from "@/components/use-market";

/** 내용 파일 상한(라우트와 같은 4MB — 클라이언트 사전 차단) */
const IMPORT_MAX_BYTES = 4 * 1024 * 1024;

function ContentImport({ onDone }: { onDone: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(file: File) {
    setMsg(null);
    if (file.size > IMPORT_MAX_BYTES) {
      setMsg({ ok: false, text: "파일이 너무 커요(4MB까지)." });
      return;
    }
    let text: string;
    try {
      text = await file.text();
      JSON.parse(text);
    } catch {
      setMsg({ ok: false, text: "JSON 파일이 아니에요." });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/en-talk/import", { method: "POST", headers: { "content-type": "application/json" }, body: text });
      const body = (await res.json().catch(() => null)) as EnTalkImportResponse | null;
      if (body?.ok) {
        const r = body.result;
        setMsg({ ok: true, text: `일차 추가 ${r.added}·고침 ${r.updated}·그대로 ${r.unchanged}` });
        onDone();
      } else if (body && !body.ok) {
        const first = "issues" in body ? body.issues?.[0] : undefined;
        setMsg({ ok: false, text: first ? `${body.messageKo} (${first.path || "파일"}: ${first.message})` : body.messageKo });
      } else setMsg({ ok: false, text: "가져오지 못했어요. 잠시 뒤 다시 해 주세요." });
    } catch {
      setMsg({ ok: false, text: "네트워크 문제로 가져오지 못했어요." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        tabIndex={-1}
        aria-hidden
        data-testid="en-talk-import-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void run(f);
        }}
      />
      <button type="button" className="u-btn u-btn-secondary" disabled={busy} onClick={() => fileRef.current?.click()}>
        {busy ? "가져오는 중…" : "📥 내용 파일 가져오기"}
      </button>
      {msg ? (
        <p role={msg.ok ? "status" : "alert"} className={`t-caption break-all ${msg.ok ? "text-ink-2" : "text-danger"}`} data-testid="en-talk-import-msg">
          {msg.ok ? "✅ " : ""}
          {msg.text}
        </p>
      ) : null}
    </div>
  );
}

function AudioImport({ onDone }: { onDone: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const acRef = useRef<AbortController | null>(null);
  const [prog, setProg] = useState<{ saved: number; total: number } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [persist, setPersist] = useState<boolean | null | undefined>(undefined);
  useEffect(() => () => acRef.current?.abort(), []);
  async function run(file: File) {
    setMsg(null);
    const ac = new AbortController();
    acRef.current = ac;
    setProg({ saved: 0, total: 0 });
    try {
      const r = await importEnTalkAudioPack(file, { signal: ac.signal, onProgress: (saved, total) => setProg({ saved, total }) });
      if (r.ok) setMsg({ ok: true, text: r.aborted ? `멈췄어요 — ${r.saved}/${r.total}트랙은 들어갔어요. 다시 가져오면 이어서 덮어써요.` : `원음 ${r.saved}트랙을 이 기기에 넣었어요.` });
      else setMsg({ ok: false, text: `${r.messageKo}${r.saved > 0 ? ` (${r.saved}/${r.total}트랙은 들어갔어요)` : ""} 아래 버튼으로 다시 가져오세요.` });
    } catch {
      setMsg({ ok: false, text: "가져오는 중 문제가 생겼어요 — 들어간 트랙은 남아 있어요. 아래 버튼으로 다시 가져오세요." });
    } finally {
      if (acRef.current === ac) acRef.current = null;
      setProg(null);
      onDone();
    }
  }
  const pct = prog && prog.total > 0 ? Math.round((prog.saved / prog.total) * 100) : 0;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <input
        ref={fileRef}
        type="file"
        accept=".jpack,application/octet-stream"
        className="hidden"
        tabIndex={-1}
        aria-hidden
        data-testid="en-talk-audio-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void run(f);
        }}
      />
      {prog ? (
        <div data-testid="en-talk-audio-progress">
          <div className="h-2 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full bg-accent transition-all" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1 flex items-center justify-between">
            <p className="t-caption text-ink-2" role="status">
              {prog.total > 0 ? `원음 넣는 중 ${prog.saved}/${prog.total} (${pct}%)` : "묶음 읽는 중…"}
            </p>
            <button type="button" className="t-caption text-ink-3 underline" onClick={() => acRef.current?.abort()}>
              멈추기
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="u-btn u-btn-secondary"
          onClick={() => {
            void requestEnTalkAudioPersist().then(setPersist);
            fileRef.current?.click();
          }}
        >
          🎧 원음 묶음 가져오기(.jpack)
        </button>
      )}
      {msg ? (
        <p role={msg.ok ? "status" : "alert"} className={`t-caption ${msg.ok ? "text-ink-2" : "text-danger"}`} data-testid="en-talk-audio-msg">
          {msg.text}
        </p>
      ) : null}
      {persist === false ? <p className="t-caption text-ink-3">이 기기가 보관 유지를 약속하지 않았어요 — 저장 공간이 부족하면 원음이 지워질 수 있어요(그때는 다시 가져오면 돼요).</p> : null}
      <p className="t-caption text-ink-3">원음은 이 기기에만 보관돼요(서버로 보내지 않아요). 묶음이 여러 개면 하나씩 차례로 가져오세요. 원음이 없으면 합성 음성으로 들려요.</p>
    </div>
  );
}

function PlanChooser({ person, onDone, again }: { person: Person; onDone: () => void; again: boolean }) {
  const course = marketCourseOf("en-talk");
  const plans = course?.plans ?? [30, 60, 90, 120, 200];
  const [plan, setPlan] = useState(course?.defaultPlan ?? 90);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setMsg(null);
    const r = await subscribeMarket({ person, courseId: "en-talk", planDays: plan });
    setBusy(false);
    if (r?.ok || (r && !r.ok && r.error === "already_active")) onDone();
    else setMsg(r && !r.ok ? r.messageKo : "구독하지 못했어요. 잠시 뒤 다시 해 주세요.");
  }
  return (
    <section className="u-card p-5" data-testid="en-talk-plan">
      <p className="t-list-title">{again ? "새로 구독하기" : "일정을 골라 시작해요"}</p>
      <p className="t-body mt-1">100일치 내용을 고른 일정에 맞춰 하루 한 회차로 나눠요. 짧은 일정은 회차마다 여러 날치, 긴 일정은 복습 회차가 섞여요.</p>
      <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="일정">
        {plans.map((d) => (
          <button key={d} type="button" role="radio" aria-checked={plan === d} className={`u-chip ${plan === d ? "u-chip-accent" : ""}`} onClick={() => setPlan(d)}>
            {d}일
          </button>
        ))}
      </div>
      <button type="button" className="u-btn u-btn-primary mt-4 w-full" disabled={busy} onClick={() => void go()} data-testid="en-talk-subscribe">
        {busy ? "구독하는 중…" : `${plan}일 과정 구독하고 시작`}
      </button>
      {again ? <p className="t-caption mt-2 text-ink-3">새로 구독하면 Day 1부터 다시 세요(지난 기록은 남아요).</p> : null}
      {msg ? (
        <p role="alert" className="t-caption mt-2 text-danger">
          {msg}
        </p>
      ) : null}
    </section>
  );
}

export default function EnTalkHome({ person }: { person: Person }) {
  const [ix, setIx] = useState<EnTalkHomeOk | null | "error">(null);
  const [audioKeys, setAudioKeys] = useState<string[] | null>(null);
  const base = `${PERSON_HUB_HREF[person]}/en-talk`;

  const reload = useCallback(() => {
    fetch(`/api/en-talk?person=${person}`, { cache: "no-store" })
      .then((r) => r.json() as Promise<EnTalkHomeResponse>)
      .then((b) => setIx(b.ok ? b : "error"))
      .catch(() => setIx("error"));
  }, [person]);
  const reloadAudio = useCallback(() => {
    void listEnTalkAudioKeys().then(setAudioKeys);
  }, []);
  useEffect(() => {
    reload();
    reloadAudio();
  }, [reload, reloadAudio]);
  // 자정을 넘겨 열어 둔 화면 — 돌아올 때(보이게 됨·포커스) 다시 읽어 "내일 열려요" 잠금을 다시 판정한다(Codex 리뷰 P3)
  useEffect(() => {
    let lastAt = Date.now();
    const again = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastAt < 2000) return;
      lastAt = Date.now();
      reload();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
    };
  }, [reload]);

  if (ix === null) return <p className="t-body text-ink-3">불러오는 중…</p>;
  if (ix === "error") return <p className="t-body text-danger">불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>;

  const imports = (
    <section key="imports" className="u-card flex flex-col gap-4 p-4" data-testid="en-talk-imports">
      <p className="t-section-title">📦 가져오기</p>
      <ContentImport onDone={reload} />
      <AudioImport onDone={reloadAudio} />
    </section>
  );
  const trackSet = audioKeys ? new Set(audioKeys) : null;
  const haveTracks = trackSet ? Array.from({ length: EN_TALK_TOTAL_DAYS }, (_, i) => enTalkTrackKey(i + 1)).filter((k) => trackSet.has(k)).length : null;
  const audio = (
    <section key="audio" className="u-card p-4" data-testid="en-talk-audio-status">
      <p className="t-section-title">🎧 원음 · 내용</p>
      <p className="t-body mt-1">
        {haveTracks === null ? "원음 확인 중…" : haveTracks === 0 ? "이 기기에 원음이 없어요 — 합성 음성으로 들려요." : `원음 ${haveTracks}/${EN_TALK_TOTAL_DAYS}트랙 · 이 기기`}
      </p>
      <p className="t-caption mt-1 text-ink-3">내용 {ix.contentDays.length}/{EN_TALK_TOTAL_DAYS}일차(가족 공용)</p>
    </section>
  );

  const sub = ix.subscription;
  const active = sub && sub.status === "active" && sub.progress.status !== "completed" ? sub : null;
  const completed = sub && sub.progress.status === "completed" ? sub : null;

  if (!active && !completed) {
    return (
      <div className="flex flex-col gap-4">
        <PlanChooser person={person} onDone={reload} again={!!sub} />
        {sub && sub.progress.status === "stopped" ? <p className="t-caption text-ink-3">지난 구독: {sub.planDays}일 · {subscriptionStatusKo(sub)}</p> : null}
        {ix.contentDays.length === 0 ? (
          <div className="u-box">
            <p className="t-body">아직 내용이 없어요. 내용 파일(en-talk/v1 JSON)을 먼저 가져오세요. 원음 묶음은 있으면 좋고, 없어도 합성 음성으로 할 수 있어요.</p>
          </div>
        ) : null}
        {audio}
        {imports}
      </div>
    );
  }

  const s = (active ?? completed)!;
  const plan = ix.plan ?? [];
  const done = new Set(ix.doneNs);
  const next = ix.next;
  const nextSession = next?.nextN ? plan[next.nextN - 1] : null;

  return (
    <div className="flex flex-col gap-4">
      <section className="u-card p-5" data-testid="en-talk-today">
        <div className="flex items-baseline justify-between gap-2">
          <p className="t-caption text-ink-3">{s.planDays}일 과정 · {marketDayKo(s.startDay)} 시작</p>
          <p className="t-caption tabular-nums">{subscriptionStatusKo(s)}</p>
        </div>
        {s.progress.status === "active" && s.progress.currentRun ? <p className="t-caption mt-1 text-ink-2">🔥 연속 {s.progress.currentRun}일</p> : null}
        {completed ? (
          <>
            <p className="t-list-title mt-3">🏅 완강했어요!</p>
            <p className="t-body mt-1">아래 과정표에서 아무 회차나 골라 자유 복습할 수 있어요.</p>
          </>
        ) : next && next.doneTodayN !== null ? (
          <>
            <p className="t-list-title mt-3">오늘 회차 끝 ✓</p>
            <p className="t-caption mt-1 text-ink-2">
              Day {next.doneTodayN} 끝{next.nextN ? ` — 내일 Day ${next.nextN}` : ""}
            </p>
          </>
        ) : nextSession && next?.nextN ? (
          <>
            <p className="t-body mt-3">{enTalkSessionLabel(nextSession)}</p>
            <Link href={`${base}/${next.nextN}`} className="u-btn u-btn-primary mt-4 w-full" data-testid="en-talk-start">
              ▶ Day {next.nextN} 시작
            </Link>
          </>
        ) : null}
        {s.progress.status === "active" && s.progress.known ? (
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            <div className="h-full bg-accent" style={{ width: `${Math.min(100, Math.round(((s.progress.doneDays ?? 0) / s.planDays) * 100))}%` }} />
          </div>
        ) : null}
      </section>

      <section className="u-card p-4" data-testid="en-talk-progress">
        <div className="flex items-baseline justify-between">
          <p className="t-section-title">회차 과정표</p>
          <p className="t-caption tabular-nums text-ink-2">
            {done.size} / {plan.length}회
          </p>
        </div>
        <div className="mt-3 grid grid-cols-10 gap-1" data-testid="en-talk-grid">
          {plan.map((p) => {
            const isDone = done.has(p.n);
            const isNext = !completed && next?.nextN === p.n && next.openToday;
            const open = isDone || isNext || !!completed;
            const cls = isDone ? "bg-accent text-white" : isNext ? "border-2 border-accent text-accent-ink" : "border border-line text-ink-3";
            const cell = (
              <span className={`relative flex aspect-square items-center justify-center rounded text-[11px] tabular-nums ${cls}`}>
                {p.n}
                {p.review ? (
                  <span className="absolute -right-0.5 -top-1 text-[9px]" aria-hidden>
                    🔁
                  </span>
                ) : null}
              </span>
            );
            const label = `${enTalkSessionLabel(p)}${isDone ? " · 다시 하기" : ""}`;
            return open ? (
              <Link key={p.n} href={`${base}/${p.n}`} title={label} aria-label={label}>
                {cell}
              </Link>
            ) : (
              <span key={p.n} title={label} aria-hidden>
                {cell}
              </span>
            );
          })}
        </div>
        <p className="t-caption mt-2 text-ink-3">채운 칸을 누르면 그 회차를 다시 해요(진도·완강에는 안 세고 🔥에는 세요). 🔁 = 복습 회차.</p>
      </section>

      {completed ? <PlanChooser person={person} onDone={reload} again /> : null}

      {ix.records.length > 0 ? (
        <section className="u-card p-4" data-testid="en-talk-records">
          <p className="t-section-title mb-2">최근 기록</p>
          <ul className="flex flex-col gap-1">
            {ix.records.slice(0, 7).map((r) => (
              <li key={r.id} className="t-caption flex justify-between gap-2">
                <span>
                  Day {r.n}
                  {r.replay ? " · 다시" : ""} · 일차 {r.days.join("·")}
                </span>
                <span className="text-ink-3">
                  칸 {r.stepsDone}/4{r.checks.total > 0 ? ` · 🎤 ${r.checks.pass}/${r.checks.total}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {audio}
      {imports}
    </div>
  );
}
