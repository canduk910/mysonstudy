"use client";

/**
 * components/ja-daily-kaiwa.tsx — 🗓️ 오늘의 일본어 **🗣️ 회화 칸**(설계 §4).
 *
 * 트랙마다: 원음 ▶(기기 보관소 — 없으면 "원음 없음 · 합성 음성" 칩 + 문장 합성 이어 읽기) · 문장 목록(후리가나 `components/ja-ruby.tsx`,
 * 한국어 해석 접기/펴기, 문장 탭 = 줄 시각이 있고 원음이 있으면 원음을 그 줄로(§15-8), 아니면 그 문장 합성 음성) · **따라 말하기 ▶**(한국어 1번 → 일본어 N번, 일본어 뒤 따라 말할 틈 —
 * `speakQueue` `pauseAfterMs`, 전역 속도는 speech가 따른다, 잠금 화면 조작은 `lib/media-session` 관문 — ⏸에서 바인딩을 풀지 않고
 * ▶로 그 문장부터 잇는다 — 큐·잠금 화면·반복 수는 청해 요령 원음 대본과 같이 쓰는 `components/use-ja-daily-shadow`).
 * 단위에 🎤 문장(keyLineIds)이 있으면 마지막에 핵심 문장 체크. withPoints면 과 포인트(pointsKo)를 보인다.
 * 대본 조각은 lib/ja-daily-quiz `buildJaDailyShadowItems`(순수)가 만든다.
 */

import { useMemo, useRef, useState, type MouseEvent } from "react";
import JaRuby from "@/components/ja-ruby";
import JaDailyLineCheck from "@/components/ja-daily-line-check";
import { JaDailyAudio, pauseAllMedia, type JaDailyAudioCtl } from "@/components/ja-daily-media";
import { useJaDailyLineAudio } from "@/components/use-ja-daily-line-audio";
import { JaDailyShadowControls, JaDailyShadowRepeatSelect, useJaDailyShadow, useJaDailyShadowRepeat, type JaDailyShadowTarget } from "@/components/use-ja-daily-shadow";
import type { JaDailyKaiwaCheck, JaDailyKaiwaView } from "@/lib/ja-daily-contract";
import type { JaDailyTrack } from "@/lib/ja-daily-content";
import { JA_DAILY_PART_KO, jaDailyLineGroups } from "@/lib/ja-daily-quiz";
import { speakLineFrac, speakLineFromTap, tapCharIndex } from "@/components/use-queue-seek";
import { jaDailyTapFrac } from "@/lib/ja-daily-line-seek";

type Unit = Extract<JaDailyKaiwaView, { type: "unit" }>;
type Shadow = ReturnType<typeof useJaDailyShadow>;

/** 탭한 자리가 줄(`text`, 토큰 `tokens`)의 어디쯤인가 — 화면이 그리는 토큰 머리로 맞춘 글자 비율(0~1, 못 정하면 0). 줄 글자는 `[data-tap-text]` 안 */
function tokenTapFrac(e: MouseEvent<HTMLElement>, text: string, tokens: readonly { surface: string }[]): number {
  const box = e.target instanceof Element ? (e.target.closest("[data-tap-text]") as HTMLElement | null) : null;
  if (!box) return 0;
  return jaDailyTapFrac(text, tapCharIndex(e.clientX, e.clientY, box), tokens);
}

/**
 * 트랙 하나 — 원음(또는 합성 이어 읽기) · 따라 말하기 · 문장 목록.
 * 줄 탭 순서(§15-8-2, Codex 설계 3 #8): ① 이 트랙 따라 말하기가 재생 중·일시정지면 그 문장부터 ② 그 줄에 쓸 수 있는 원음 시각이 있으면
 * 원음을 그 줄(단어 탭 = 토큰 비율 − 0.3초)로 옮겨 재생 ③ 원음 없음 → 합성 이어 듣기가 도는 중이면 그 줄로 ④ 그 밖에는 그 줄 합성 음성.
 * 원음이 재생 중이면 지금 위치가 든 줄을 따라 강조한다(시각 있는 줄만).
 */
function KaiwaTrack({
  track: t,
  url,
  showKo,
  keySet,
  groupAt,
  sh,
  target,
}: {
  track: JaDailyTrack;
  url: string | null | undefined;
  showKo: boolean;
  keySet: ReadonlySet<string>;
  groupAt: (i: number) => string | null;
  sh: Shadow;
  target: JaDailyShadowTarget;
}) {
  const { shadow, shadowRef, startShadow, pauseShadow, stopShadow, seekShadow } = sh;
  /** 합성 이어 읽기 손잡이(원음 없음 → 합성 이어 듣기 중 줄 탭 = 그 줄로, §15-7-4 ①) */
  const synthCtl = useRef<JaDailyAudioCtl | null>(null);
  const lineAudio = useJaDailyLineAudio(t.lines);
  const active = shadow?.key === t.audioKey ? shadow : null;
  return (
    <section className="u-card p-4" data-testid="ja-daily-track">
      <p className="t-section-title mb-2">{JA_DAILY_PART_KO[t.part]}</p>
      <JaDailyAudio url={url} fallback={t.lines.map((l) => l.ja)} ctlRef={synthCtl} onAudioElement={lineAudio.onAudioElement} />
      <JaDailyShadowControls
        active={active}
        onStart={() => startShadow(target, 0)}
        onPause={pauseShadow}
        onResume={(line) => startShadow(target, line)}
        onStop={() => stopShadow(true)}
        onSeek={seekShadow}
        testId="ja-daily-shadow"
      />
      <ol className="mt-3 flex flex-col gap-2">
        {t.lines.map((l, i) => {
          // 강조(Codex review 4 #3): 따라 말하기가 **재생 중**이면 그 줄, 아니면 원음이 재생 중일 때 원음 위치 줄,
          // 둘 다 아니면 멈춘 따라 말하기 줄(이어 갈 자리)
          const hi = active?.state === "playing" ? active.line === i : lineAudio.activeLine !== null ? lineAudio.activeLine === i : active?.line === i;
          return (
            <li key={l.id}>
              {groupAt(i) ? (
                <p lang="ja" className={`t-caption font-semibold text-accent-ink ${i > 0 ? "mt-3" : ""}`} data-testid="ja-daily-line-group">
                  {groupAt(i)}
                  {groupAt(i) === "例" ? <span lang="ko"> · 예시</span> : null}
                </p>
              ) : null}
              <button
                type="button"
                className={`w-full rounded-[var(--radius-box)] border px-3 py-2 text-left ${hi ? "border-accent bg-accent-soft" : "border-line bg-surface"}`}
                data-testid="ja-daily-line"
                aria-current={hi ? "true" : undefined}
                onClick={(e) => {
                  // ① §15-7-4: 이 트랙 따라 말하기가 재생 중·일시정지면 그 문장부터 이어 간다
                  if (active) {
                    startShadow(target, i);
                    return;
                  }
                  const frac = tokenTapFrac(e, l.ja, l.tokens);
                  // 다른 트랙의 따라 말하기가 남아 있으면 먼저 끝낸다(잠금 화면 조작권도 푼다)
                  if (shadowRef.current) stopShadow(true);
                  // ② §15-8-2: 줄 시각이 있고 원음이 이 기기에 있으면(길이를 읽은 뒤 범위 안) 그 자리로 옮겨 재생
                  // 원음 play() 거절·메타데이터 뒤 범위 밖이면 그 줄 합성으로 대신(요청 번호로 낡은 대체는 막는다)
                  if (
                    lineAudio.seekLine(i, frac, () => {
                      pauseAllMedia();
                      speakLineFrac(l.ja, frac);
                    })
                  )
                    return;
                  // ③ §15-7-4 ①: 원음 없음 → 합성 이어 듣기가 이 트랙에서 도는 중이면 끊지 않고 그 줄(단어 근처)로 옮긴다
                  const ctl = synthCtl.current;
                  if (ctl?.synthOn()) {
                    ctl.jumpSynth(i, frac);
                    return;
                  }
                  pauseAllMedia();
                  // ④ 시각 없음·범위 밖·원음 없음 — 그 줄을 합성 음성으로 그 단어 근처부터
                  speakLineFromTap(e, l.ja);
                }}
              >
                <span className="flex items-start gap-2">
                  {l.speaker ? <span className="t-caption mt-1 flex-none text-ink-3">{l.speaker}</span> : null}
                  <span className="min-w-0 flex-1">
                    <span data-tap-text>
                      <JaRuby tokens={l.tokens} className="text-lg" />
                    </span>
                    {keySet.has(l.id) ? <span className="ml-1 t-caption text-accent-ink">🎤</span> : null}
                    {showKo ? <span className="t-caption mt-0.5 block text-ink-2">{l.ko}</span> : null}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export default function JaDailyKaiwa({ view, urls, onDone }: { view: Unit; urls: Record<string, string | null>; onDone: (checks: JaDailyKaiwaCheck[]) => void }) {
  const [showKo, setShowKo] = useState(true);
  const { repeat, setRepeat } = useJaDailyShadowRepeat();
  const [stage, setStage] = useState<"listen" | "check">("listen");
  const sh = useJaDailyShadow(repeat);
  const { stopShadow } = sh;
  const target = (track: JaDailyTrack): JaDailyShadowTarget => ({
    key: track.audioKey,
    lines: track.lines,
    artist: `${view.lesson.titleJa} · ${JA_DAILY_PART_KO[track.part]}`,
  });

  const keyLines = useMemo(() => {
    const all = view.tracks.flatMap((t) => t.lines);
    return view.keyLineIds.map((id) => all.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => l !== undefined);
  }, [view]);
  const keySet = useMemo(() => new Set(view.keyLineIds), [view.keyLineIds]);
  /** 회화 연습 트랙의 번호 묶음 머리(例·1番…) — 묶음이 시작하는 문장 index → 이름 */
  const groupStarts = useMemo(() => {
    const m = new Map<string, Map<number, string>>();
    for (const t of view.tracks) {
      const g = jaDailyLineGroups(t.part, t.lines);
      if (g) m.set(t.audioKey, new Map(g.map((x) => [x.start, x.label])));
    }
    return m;
  }, [view.tracks]);
  const groupAt = (t: JaDailyTrack, i: number) => groupStarts.get(t.audioKey)?.get(i) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <header className="u-card p-4">
        <p className="t-caption text-ink-3">
          {view.review ? "약한 과 다시 하기" : `${view.lesson.step}단계 ${view.lesson.lesson}과 · ${view.unit}`}
        </p>
        <p lang="ja" className="t-list-title mt-1">
          {view.lesson.titleJa}
        </p>
        <p className="t-caption text-ink-2">{view.lesson.titleKo}</p>
        {view.withPoints && view.lesson.pointsKo.length > 0 ? (
          <ul className="mt-3 list-disc pl-5 t-caption text-ink-2" data-testid="ja-daily-points">
            {view.lesson.pointsKo.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        ) : null}
      </header>

      {stage === "listen" ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="u-chip" onClick={() => setShowKo((v) => !v)} aria-pressed={showKo}>
              {showKo ? "해석 숨기기" : "해석 보기"}
            </button>
            <JaDailyShadowRepeatSelect repeat={repeat} onChange={setRepeat} />
          </div>

          {view.tracks.map((t) => (
            <KaiwaTrack
              key={t.audioKey}
              track={t}
              url={urls[t.audioKey]}
              showKo={showKo}
              keySet={keySet}
              groupAt={(i) => groupAt(t, i)}
              sh={sh}
              target={target(t)}
            />
          ))}

          <button
            type="button"
            className="u-btn u-btn-primary"
            data-testid="ja-daily-kaiwa-next"
            onClick={() => {
              stopShadow(true);
              pauseAllMedia();
              if (keyLines.length > 0) {
                setStage("check");
                window.scrollTo({ top: 0 });
              } else onDone([]);
            }}
          >
            {keyLines.length > 0 ? `🎤 핵심 문장 체크로 (${keyLines.length}문장) →` : "회화 끝 →"}
          </button>
        </>
      ) : (
        <JaDailyLineCheck lines={keyLines} onFinish={onDone} />
      )}
    </div>
  );
}
