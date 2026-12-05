"use client";

/**
 * components/en-talk-session-view.tsx — 🗽 매일 영어회화 **회차 화면** `/{appa|mama|eunwoo}/en-talk/[n]`(SPEC §28-7 · §28-11 5).
 *
 * `GET /api/en-talk/session/[n]?person=`로 그 회차의 일차 내용을 받아 네 칸을 순서대로 연다 —
 * ① 오늘의 표현(패턴 제목·핵심 문장, 🔊 원음 구간) ② 듣기(일차 원음 전체 ▶ · 섹션별 문장 — 스몰토크는 A/B 말풍선, 한국어 접기 · 문장 탭 = 그 구간)
 * ③ 따라 말하기(components/use-en-talk-shadow) ④ 🎤 말하기 체크(components/en-talk-check) → ⑤ 끝 → 저장 → 🔥.
 * 칸마다 건너뛰기(done:false). 하나 이상 끝까지 해야 저장된다. 저장은 `POST /api/en-talk/sessions`(클라이언트 id 멱등 — 재시도는 같은 본문,
 * 409 id_conflict면 새 id). **중간에 나가면 기록 없음**(오늘의 일본어 선례). 일차(days)는 서버가 계획으로 다시 계산한다.
 * 원음은 이 기기 IndexedDB(`eunwoo-en-talk-audio`)에서 꺼낸다 — 없으면 "원음 없음 · 합성 음성" 칩 + en-US 합성으로 같은 흐름.
 */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import EnTalkCheckStep from "@/components/en-talk-check";
import { playSegment, primeAudioElement } from "@/components/en-talk-audio";
import { NoAudioChip, pauseAllMedia, useJaAudioUrls } from "@/components/ja-daily-media";
import { EnTalkRepeatSelect, useEnTalkShadow, useEnTalkShadowRepeat } from "@/components/use-en-talk-shadow";
import { getEnTalkAudioTrack } from "@/lib/en-talk-audio-store";
import type { EnTalkCheck, EnTalkDay, EnTalkSaveResponse, EnTalkSessionOk, EnTalkSessionRecord, EnTalkSessionResponse } from "@/lib/en-talk-contract";
import { EN_TALK_VERDICT_KO } from "@/lib/en-talk-judge";
import { EN_TALK_STEP_KEYS, EN_TALK_STEP_TITLE, type EnTalkStepKey, enTalkCheckSentences, enTalkSessionLabel, enTalkSentencesOf, enTalkLineKey, enTalkShadowSentences, enTalkTrackKey, type EnTalkSentence, type EnTalkShadowRange } from "@/lib/en-talk-plan";
import { PERSON_HUB_HREF, PERSON_LABEL_KO, type Person } from "@/lib/person-area";
import { speak, speakQueue, stopSpeaking, unlockSpeechPlayback } from "@/lib/speech";
import { STREAK_REFRESH_EVENT } from "@/lib/streak";
import { RecordingPlayer } from "@/components/recording-player";

const SECTION_KO = { model: "모델 예문", talk: "스몰토크", more: "더 공부하기" } as const;

function newClientId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    /* 보안 컨텍스트 밖(http LAN) — 아래로 */
  }
  return `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

/** 이 회차가 쓰는 원음 트랙(일차 트랙 + 문장 구간의 트랙) */
function trackKeysOf(days: readonly EnTalkDay[]): string[] {
  const keys = new Set<string>();
  for (const d of days) {
    keys.add(enTalkTrackKey(d.day));
    for (const s of enTalkSentencesOf(d)) if (s.clip) keys.add(s.clip.track);
  }
  return [...keys];
}

/** 문장 탭 재생 — 원음 구간 또는 en-US 합성(한 번에 하나) */
function useTapPlayer(urls: Record<string, string | null>) {
  const elRef = useRef<HTMLAudioElement | null>(null);
  const runRef = useRef(0);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(
    () => () => {
      runRef.current += 1;
      try {
        elRef.current?.pause();
      } catch {
        /* 무시 */
      }
      elRef.current = null;
    },
    [],
  );
  const play = useCallback(
    (s: Pick<EnTalkSentence, "key" | "en" | "clip">) => {
      const run = ++runRef.current;
      stopSpeaking();
      pauseAllMedia();
      unlockSpeechPlayback();
      if (!elRef.current) elRef.current = document.createElement("audio");
      const el = elRef.current;
      try {
        el.pause();
      } catch {
        /* 무시 */
      }
      const url = s.clip ? (urls[s.clip.track] ?? null) : null;
      setPlaying(s.key);
      if (s.clip && url) {
        primeAudioElement(el);
        void playSegment(el, url, s.clip, () => runRef.current === run).then(() => {
          if (runRef.current === run) setPlaying(null);
        });
      } else {
        speak(s.en, "en-US");
        window.setTimeout(() => runRef.current === run && setPlaying(null), 1200);
      }
    },
    [urls],
  );
  const stop = useCallback(() => {
    runRef.current += 1;
    try {
      elRef.current?.pause();
    } catch {
      /* 무시 */
    }
    setPlaying(null);
  }, []);
  return { play, stop, playing };
}

/** 일차 원음 전체 ▶(이어 듣기) — 없으면 칩 + 합성 이어 읽기 */
function DayAudio({ day, url }: { day: EnTalkDay; url: string | null | undefined }) {
  const [synth, setSynth] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      stopRef.current?.();
      stopRef.current = null;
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
        ariaLabel={`일차 ${day.day} 원음`}
        audioTestId="en-talk-day-audio"
        onPlay={(e) => {
          stopSpeaking();
          pauseAllMedia(e.currentTarget);
        }}
      />
    );
  }
  const items = enTalkSentencesOf(day).map((s) => ({ text: s.en, lang: "en-US" }));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <NoAudioChip />
      <button
        type="button"
        className="u-btn u-btn-secondary"
        data-testid="en-talk-day-synth"
        onClick={() => {
          if (synth) {
            stopRef.current?.();
            stopRef.current = null;
            setSynth(false);
            return;
          }
          pauseAllMedia();
          unlockSpeechPlayback();
          setSynth(true);
          stopRef.current = speakQueue(items, {
            onEnd: () => {
              stopRef.current = null;
              setSynth(false);
            },
          });
        }}
      >
        {synth ? "⏹ 멈추기" : "▶ 합성 음성으로 이어 듣기"}
      </button>
    </div>
  );
}

type Load = { kind: "loading" } | { kind: "ok"; data: EnTalkSessionOk } | { kind: "error"; messageKo: string; nextN: number | null };
type Save = "idle" | "saving" | "saved" | "error";

export default function EnTalkSessionView({ person, n }: { person: Person; n: number }) {
  const home = `${PERSON_HUB_HREF[person]}/en-talk`;
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [stepIdx, setStepIdx] = useState(0);
  const [steps, setSteps] = useState<Partial<Record<EnTalkStepKey, boolean>>>({});
  const [showKo, setShowKo] = useState(true);
  const [range, setRange] = useState<EnTalkShadowRange>("basic");
  const checksRef = useRef<EnTalkCheck[]>([]);
  const idRef = useRef("");
  const startedAtRef = useRef("");
  const recordRef = useRef<EnTalkSessionRecord | null>(null);
  const [save, setSave] = useState<Save>("idle");
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    idRef.current = newClientId();
    startedAtRef.current = new Date().toISOString();
    let alive = true;
    fetch(`/api/en-talk/session/${n}?person=${person}`, { cache: "no-store" })
      .then(async (r) => (await r.json().catch(() => null)) as EnTalkSessionResponse | null)
      .then((body) => {
        if (!alive) return;
        if (body?.ok) setLoad({ kind: "ok", data: body });
        else setLoad({ kind: "error", messageKo: body?.messageKo ?? "불러오지 못했어요.", nextN: body && !body.ok && typeof body.nextN === "number" ? body.nextN : null });
      })
      .catch(() => alive && setLoad({ kind: "error", messageKo: "네트워크 문제로 불러오지 못했어요.", nextN: null }));
    return () => {
      alive = false;
    };
  }, [n, person]);

  // 화면을 떠나면 소리를 멈춘다
  useEffect(
    () => () => {
      stopSpeaking();
      pauseAllMedia();
    },
    [],
  );

  const data = load.kind === "ok" ? load.data : null;
  const days = useMemo(() => data?.days ?? [], [data]);
  const urls = useJaAudioUrls(trackKeysOf(days), getEnTalkAudioTrack);
  const tap = useTapPlayer(urls);
  const shadowSentences = useMemo(() => enTalkShadowSentences(days, range), [days, range]);
  const checkSentences = useMemo(() => enTalkCheckSentences(days), [days]);
  const { repeat, setRepeat } = useEnTalkShadowRepeat();
  const sh = useEnTalkShadow(shadowSentences, urls, repeat, `영어회화 Day ${n}`);
  const step: EnTalkStepKey | "done" = stepIdx < EN_TALK_STEP_KEYS.length ? EN_TALK_STEP_KEYS[stepIdx] : "done";
  const anyAudio = Object.values(urls).some(Boolean);
  const audioChecked = trackKeysOf(days).every((k) => k in urls);

  const doSave = useCallback(async (rec: EnTalkSessionRecord): Promise<boolean> => {
    setSave("saving");
    setSaveMsg(null);
    try {
      const res = await fetch("/api/en-talk/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(rec) });
      const body = (await res.json().catch(() => null)) as EnTalkSaveResponse | null;
      if (body?.ok) {
        setSave("saved");
        setCompleted(body.completed);
        window.dispatchEvent(new Event(STREAK_REFRESH_EVENT));
        return true;
      }
      setSave("error");
      if (res.status === 409 && body && !body.ok && body.error === "id_conflict") {
        recordRef.current = { ...rec, id: newClientId() };
        setSaveMsg("같은 기록 번호가 이미 있어요 — 다시 저장을 누르면 새 기록으로 저장해요.");
        return false;
      }
      setSaveMsg(body && !body.ok ? body.messageKo : "저장하지 못했어요.");
      return false;
    } catch {
      setSave("error");
      setSaveMsg("네트워크 문제로 저장하지 못했어요.");
      return false;
    }
  }, []);

  const finishStep = useCallback(
    (key: EnTalkStepKey, done: boolean) => {
      stopSpeaking();
      pauseAllMedia();
      tap.stop();
      sh.stop();
      const next = { ...steps, [key]: done };
      setSteps(next);
      const idx = EN_TALK_STEP_KEYS.indexOf(key) + 1;
      setStepIdx(idx);
      window.scrollTo({ top: 0 });
      if (idx >= EN_TALK_STEP_KEYS.length && data) {
        const list = EN_TALK_STEP_KEYS.map((k) => ({ key: k, done: next[k] === true }));
        if (!list.some((s) => s.done)) return; // 하나도 안 했으면 저장하지 않는다(결과 화면이 안내)
        if (!recordRef.current) {
          recordRef.current = {
            id: idRef.current || newClientId(),
            person,
            subscriptionId: data.subscriptionId,
            n,
            days: data.session.days,
            replay: data.replay,
            startedAt: startedAtRef.current || new Date().toISOString(),
            finishedAt: new Date().toISOString(),
            steps: list,
            checks: checksRef.current.slice(0, 3),
          };
        }
        void doSave(recordRef.current);
      }
    },
    [steps, data, person, n, doSave, tap, sh],
  );

  if (load.kind === "loading") return <p className="t-body text-ink-3">불러오는 중…</p>;
  if (load.kind === "error") {
    return (
      <div className="u-card p-5" data-testid="en-talk-session-error">
        <p className="t-body">{load.messageKo}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={home} className="u-btn u-btn-secondary">
            영어회화 홈
          </Link>
        </div>
      </div>
    );
  }
  const d = load.data;
  const who = PERSON_LABEL_KO[person];
  const nothingDone = step === "done" && !EN_TALK_STEP_KEYS.some((k) => steps[k] === true);

  return (
    <div className="flex flex-col gap-4">
      <header>
        <div className="flex items-center justify-between gap-2">
          <h1 className="t-book-title">
            🗽 Day {d.n} / {d.total}
          </h1>
          <div className="flex gap-1" aria-label="진행">
            {EN_TALK_STEP_KEYS.map((k, i) => (
              <span
                key={k}
                title={EN_TALK_STEP_TITLE[k]}
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs ${steps[k] === true ? "bg-accent text-white" : steps[k] === false ? "bg-line text-ink-3" : i === stepIdx ? "border-2 border-accent" : "border border-line"}`}
              >
                {steps[k] === true ? "✓" : steps[k] === false ? "–" : i + 1}
              </span>
            ))}
          </div>
        </div>
        <p className="t-caption mt-1 text-ink-3">
          {who.emoji} {who.name} · {enTalkSessionLabel(d.session)}
          {audioChecked && !anyAudio ? " · 원음 없음(합성 음성)" : ""}
        </p>
        {d.replay ? <p className="u-box mt-2 t-caption">🔁 다시 하기 — 기록은 남고 진도는 그대로예요(🔥 한 판에는 세요).</p> : null}
        {d.session.review && !d.replay ? <p className="u-box mt-2 t-caption">🔁 복습 회차 — 앞에서 배운 일차를 다시 해요.</p> : null}
      </header>

      {step !== "done" ? (
        <div className="flex items-center justify-between">
          <p className="t-section-title">{EN_TALK_STEP_TITLE[step]}</p>
          <button type="button" className="t-caption text-ink-3 underline" onClick={() => finishStep(step, false)} data-testid="en-talk-skip-step">
            이 칸 건너뛰기
          </button>
        </div>
      ) : null}

      {step === "key" ? (
        <section className="flex flex-col gap-3" data-testid="en-talk-key">
          {days.map((day) => {
            const s = enTalkSentencesOf(day)[0];
            return (
              <div key={day.day} className="u-card p-5">
                <p className="t-caption text-ink-3">일차 {day.day}</p>
                <p className="t-list-title mt-1">{day.title}</p>
                <p lang="en" className="mt-3 text-xl leading-relaxed">
                  {day.key.en}
                </p>
                <p className="t-body mt-1 text-ink-2">{day.key.ko}</p>
                <button type="button" className="u-btn u-btn-secondary mt-3" onClick={() => tap.play(s)} data-testid="en-talk-key-play">
                  {tap.playing === s.key ? "🔊 재생 중…" : s.clip && urls[s.clip.track] ? "🔊 원음 듣기" : "🔊 듣기"}
                </button>
              </div>
            );
          })}
          <button type="button" className="u-btn u-btn-primary" onClick={() => finishStep("key", true)} data-testid="en-talk-next">
            다음 → 듣기
          </button>
        </section>
      ) : null}

      {step === "listen" ? (
        <section className="flex flex-col gap-3" data-testid="en-talk-listen">
          <label className="t-caption flex items-center gap-2 text-ink-2">
            <input type="checkbox" checked={showKo} onChange={(e) => setShowKo(e.target.checked)} /> 한국어 해석 보기
          </label>
          {days.map((day) => (
            <div key={day.day} className="u-card p-4">
              <p className="t-section-title mb-2">
                일차 {day.day} · {day.title}
              </p>
              <DayAudio day={day} url={urls[enTalkTrackKey(day.day)]} />
              {day.sections.map((sec) => (
                <div key={sec.kind} className="mt-4">
                  <p className="t-caption mb-1 text-ink-3">{SECTION_KO[sec.kind]}</p>
                  {sec.items.map((it) => (
                    <div key={it.no} className="mb-2 flex flex-col gap-1">
                      {it.lines.map((l, i) => {
                        const key = enTalkLineKey(day.day, sec.kind, it.no, i);
                        const bubble = l.speaker ? (l.speaker === "A" ? "mr-8 bg-surface-2" : "ml-8 bg-accent-soft") : "";
                        return (
                          <button
                            key={key}
                            type="button"
                            className={`rounded-[var(--radius-box)] px-3 py-2 text-left ${bubble} ${tap.playing === key ? "ring-2 ring-accent" : ""}`}
                            onClick={() => tap.play({ key, en: l.en, clip: l.clip })}
                          >
                            <span lang="en" className="t-body block">
                              {l.speaker ? <b className="mr-1">{l.speaker}</b> : null}
                              {l.en}
                            </span>
                            {showKo ? <span className="t-caption block text-ink-2">{l.ko}</span> : null}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
          <p className="t-caption text-ink-3">문장을 누르면 그 문장만 들려요.</p>
          <button type="button" className="u-btn u-btn-primary" onClick={() => finishStep("listen", true)} data-testid="en-talk-next">
            다음 → 따라 말하기
          </button>
        </section>
      ) : null}

      {step === "shadow" ? (
        <section className="u-card p-4" data-testid="en-talk-shadow">
          <div className="flex flex-wrap items-center gap-3">
            <EnTalkRepeatSelect repeat={repeat} onChange={(v) => (sh.stop(), setRepeat(v))} />
            <label className="t-caption flex items-center gap-1 text-ink-2">
              범위
              <select className="u-input !w-auto !py-1" value={range} onChange={(e) => (sh.stop(), setRange(e.target.value as EnTalkShadowRange))}>
                <option value="basic">오늘의 표현 + 모델 예문</option>
                <option value="all">전체</option>
              </select>
            </label>
          </div>
          <p className="t-caption mt-2 text-ink-3">문장마다 한국어 1번 → 영어 {repeat}번, 영어 뒤에 따라 말할 틈이 있어요. 화면을 꺼도 이어져요.</p>
          <ol className="mt-3 flex flex-col gap-1">
            {shadowSentences.map((s, i) => (
              <li key={s.key} className={`rounded-[var(--radius-box)] px-3 py-2 ${sh.shadow?.sentence === i ? "bg-accent-soft" : ""}`}>
                <span lang="en" className="t-body block">
                  {s.en}
                </span>
                <span className="t-caption block text-ink-2">{s.ko}</span>
                {sh.shadow?.sentence === i && sh.shadow.rep ? <span className="t-caption text-accent-ink">영어 {sh.shadow.rep}/{repeat}</span> : null}
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            {sh.shadow?.state === "playing" ? (
              <button type="button" className="u-btn u-btn-secondary" onClick={sh.pause}>
                ⏸ 멈춤
              </button>
            ) : sh.shadow?.state === "paused" ? (
              <>
                <button type="button" className="u-btn u-btn-secondary" onClick={sh.resume}>
                  ▶ 이어서
                </button>
                <button type="button" className="u-btn u-btn-secondary" onClick={sh.stop}>
                  ⏹ 그만
                </button>
              </>
            ) : (
              <button type="button" className="u-btn u-btn-secondary" onClick={() => sh.start(0)} data-testid="en-talk-shadow-start">
                🗣️ 따라 말하기 ▶
              </button>
            )}
            {sh.shadow?.cue ? (
              <span className="u-chip u-chip-accent" role="status">
                🗣️ 따라 말해 보세요
              </span>
            ) : null}
          </div>
          <button type="button" className="u-btn u-btn-primary mt-4 w-full" onClick={() => finishStep("shadow", true)} data-testid="en-talk-next">
            다음 → 🎤 말하기 체크
          </button>
        </section>
      ) : null}

      {step === "check" ? (
        checkSentences.length > 0 ? (
          <EnTalkCheckStep
            key={`c${d.n}`}
            sentences={checkSentences}
            onPlay={(s) => tap.play(s)}
            onFinish={(checks) => {
              checksRef.current = checks;
              finishStep("check", true);
            }}
          />
        ) : (
          <div className="u-card p-5">
            <p className="t-body">체크할 문장이 없어요.</p>
            <button type="button" className="u-btn u-btn-primary mt-4" onClick={() => finishStep("check", false)}>
              끝내기 →
            </button>
          </div>
        )
      ) : null}

      {step === "done" ? (
        <section className="u-card p-6 text-center" data-testid="en-talk-result">
          {nothingDone ? (
            <>
              <p className="t-body">칸을 모두 건너뛰어서 저장하지 않았어요. 한 칸 이상 끝까지 해야 🔥 한 판이 돼요.</p>
              <button type="button" className="u-btn u-btn-primary mt-4" onClick={() => window.location.reload()}>
                처음부터 다시
              </button>
            </>
          ) : (
            <>
              <p className="text-5xl" aria-hidden>
                {completed ? "🏅" : "🔥"}
              </p>
              <p className="t-book-title mt-2">Day {d.n} 끝!</p>
              {completed ? <p className="t-body mt-1">🏅 {d.total}일 과정 완강이에요. 축하해요!</p> : null}
              <ul className="mt-3 flex flex-col gap-1 t-body">
                {EN_TALK_STEP_KEYS.map((k) => (
                  <li key={k}>
                    {EN_TALK_STEP_TITLE[k]} {steps[k] ? "✓" : "건너뜀"}
                  </li>
                ))}
              </ul>
              {checksRef.current.length > 0 ? (
                <p className="t-caption mt-2 text-ink-2">🎤 {checksRef.current.map((c) => EN_TALK_VERDICT_KO[c.verdict]).join(" · ")}</p>
              ) : null}
              <p className="t-caption mt-3" role="status" data-testid="en-talk-save-state">
                {save === "saving" ? "저장하는 중…" : save === "saved" ? "✓ 저장했어요" : save === "error" ? saveMsg : ""}
              </p>
              {save === "error" && recordRef.current ? (
                <button type="button" className="u-btn u-btn-primary mt-2" onClick={() => recordRef.current && void doSave(recordRef.current)}>
                  다시 저장
                </button>
              ) : null}
            </>
          )}
          <div className="mt-5 flex flex-col gap-2">
            <Link href={home} className="u-btn u-btn-secondary">
              영어회화 홈
            </Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}
