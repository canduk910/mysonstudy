"use client";

/**
 * 가족 보드(가족 스트릭 강화) — `/api/streak`를 헤드라인과 나눠 읽어(useStreak — seq 가드·STREAK_REFRESH_EVENT)
 * 어제 한 줄 · 오늘 · 최근 7일(SPEC §17-12, 칸을 누르면 그날 이유) · 기록을 그린다. 보조 화면이라 실패는 조용히.
 * - 아빠는 사람 하나(`appaPerson`, 2026-10-09 사용자 결정): 2026-10-10부터 어학·운동 **둘 다** 해야 ✓(그 전 날짜는 둘 중 하나).
 *   오늘 줄 라벨은 한 것/남은 것("운동 ✓ · 어학 남음") — 아직이어도 무엇이 남았는지 보인다. 배지 줄도 아빠 하나.
 * - 🔔 알림 설정 링크(머리)·👉 콕(오늘 아직인 사람 옆, 서버에 알림 키가 있을 때만 — 스펙 §6-2). 보낸 사람 = 이 기기의 "나는 누구".
 */

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { ensureFreshStreak, useStreak } from "@/components/use-streak";
import { PUSH_PERSON_STORAGE_KEY, isPushPerson, type PushPerson } from "@/lib/push-contract";
import type { StreakResponse, PersonStreak } from "@/lib/streak-contract";
import { APPA_BOTH_FROM, appaRepairHintOf, repairHintText, type WeekCell } from "@/lib/streak-v2";
import {
  dayFullKo,
  recentDayHead,
  recentReasonText,
  recentTrackLines,
  recentUncertain,
  type RecentDay,
  type RecentWho,
  type StreakRecent,
} from "@/lib/streak-recent";

const CELL: Record<WeekCell, { icon: string; label: string }> = {
  lit: { icon: "🔥", label: "했음" },
  freeze: { icon: "🧊", label: "쉬는 날 카드" },
  repaired: { icon: "🔁", label: "만회" },
  pending: { icon: "⏳", label: "만회 대기" },
  missed: { icon: "✗", label: "놓침" },
  future: { icon: "·", label: "아직" },
  none: { icon: "", label: "기록 전" },
};
/** 최근 7일 상세의 상태 말 — 표의 짧은 말과 다른 것만 */
const faceOf = (d: RecentDay, known: boolean): { icon: string; label: string } =>
  recentUncertain(d, known) ? { icon: "?", label: "기록을 다 읽지 못했어요" } : d.cell === "repaired" ? { icon: "🔁", label: "만회됨" } : CELL[d.cell];
const RECENT_ROWS: readonly { who: RecentWho; name: string }[] = [
  { who: "eunwoo", name: "은우" },
  { who: "appa", name: "아빠" },
  { who: "mom", name: "엄마" },
];
const DOW = ["월", "화", "수", "목", "금", "토", "일"];
const BADGE_NAME = { eunwoo: "은우", appa: "아빠", appaLanguage: "아빠 어학", appaWorkout: "아빠 운동", mom: "엄마", family: "가족" } as const;

const POKE_FAIL: Record<number, string> = {
  404: "그 폰은 알림이 꺼져 있어요",
  409: "벌써 했어요!",
  429: "오늘은 더 못 찔러요",
  501: "아직 알림 준비 중이에요",
};

/** 409 reason "quiet" — 조용한 시간(스펙 §6-2) */
const POKE_QUIET = "지금은 조용한 시간이에요 (밤 10시 반~아침 8시)";

/**
 * 오늘 줄 하나. `person` = 사람 단위 info(만회 대기·판 수·연속은 이 값). 없으면 p.info.
 * 만회 대기에 판이 모자라면(한 판 했어도) ✓로 보이지 않는다 — 자정에 어제가 끊기니까(needsMoreToday).
 * `labelWhenPending` — 아직이어도 라벨을 붙인다(아빠: "운동 ✓ · 어학 남음").
 */
function Today({
  name,
  emoji,
  p,
  person,
  labelWhenPending = false,
  repairHint,
  onPoke,
}: {
  name: string;
  emoji: string;
  p: PersonStreak | null | undefined;
  person?: PersonStreak["info"];
  labelWhenPending?: boolean;
  /** 만회 안내를 밖에서 정한다(아빠 — appaRepairHintOf). undefined면 공용 repairHintText(who) */
  repairHint?: string | null;
  onPoke?: () => Promise<string>;
}) {
  const [pokeMsg, setPokeMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!p) return null;
  const who = person ?? p.info;
  const hint = repairHint !== undefined ? repairHint : repairHintText(who);
  const done = p.info.doneToday && hint === null;
  // 연속 숫자 — 오늘 한 트랙이면 그 트랙, 아무 트랙도 안 했으면 사람 단위(아빠가 운동만 이어 온 날 📚 0일로 보이지 않게)
  const current = p.info.doneToday ? p.info.current : who.current;
  return (
    <li className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
      <span className="t-body shrink-0 font-medium">
        {emoji} {name}
      </span>
      <span className="t-caption flex min-w-0 items-center justify-end gap-2 text-right text-ink-2">
        <span>
          {hint ?? (done ? `✓ ${p.todayLabel ?? "오늘 완료"}` : labelWhenPending && p.todayLabel ? `아직 · ${p.todayLabel}` : "아직")}
          {" · "}🔥{current}일
          {pokeMsg && <span role="status"> · {pokeMsg}</span>}
        </span>
        {!done && onPoke && (
          <button
            type="button"
            className="u-chip shrink-0"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setPokeMsg(await onPoke());
              setBusy(false);
            }}
          >
            👉 콕
          </button>
        )}
      </span>
    </li>
  );
}

/** 옛 "이번 주" 표 — `recent`가 없는 응답(v2·상세 실패)에서만 그린다 */
function WeekTable({ data, rows }: { data: StreakResponse; rows: { key: "eunwoo" | "appa" | "mom"; name: string }[] }) {
  return (
    <section aria-label="이번 주">
      <h2 className="t-section-title mb-2">이번 주</h2>
      <table className="w-full table-fixed text-center">
        <thead>
          <tr>
            <th className="w-12" />
            {DOW.map((d, i) => (
              <th key={d} className={`t-caption ${data.week.days[i] === data.today ? "font-bold text-ink" : "text-ink-3"}`}>
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th className="t-caption text-left font-medium text-ink">{r.name}</th>
              {(data.week.rows[r.key] ?? []).map((c, i) => (
                <td key={i} className="py-1" title={CELL[c].label} aria-label={`${DOW[i]} ${CELL[c].label}`}>
                  {CELL[c].icon}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="t-caption mt-2">🔥 했음 · 🧊 쉬는 날 카드 · 🔁 만회 · ⏳ 만회 대기 · ✗ 놓침</p>
    </section>
  );
}

/**
 * 최근 7일(SPEC §17-12) — 열은 오늘-6 … 오늘. 칸(버튼)을 누르면 표 아래에 그 사람·그날의 이유가 열리고, 다시 누르면 닫힌다(기본 닫힘).
 * 문구는 전부 lib/streak-recent.ts(단일 정의처), 만회 안내는 오늘 줄·알림과 같은 공용 함수.
 */
function RecentBoard({ data, recent }: { data: StreakResponse; recent: StreakRecent }) {
  const [open, setOpen] = useState<{ who: RecentWho; date: string } | null>(null);
  const detailId = useId();
  const rows = RECENT_ROWS.flatMap(({ who, name }) => {
    const row = recent.rows[who];
    return row ? [{ who, name, row }] : [];
  });
  // 날짜로 기억한다 — 자정을 넘겨 다시 읽어 열이 밀려도 같은 날을 가리킨다(7일 밖으로 나가면 닫힌다)
  const at = open ? recent.days.indexOf(open.date) : -1;
  const sel = open && at >= 0 ? rows.find((r) => r.who === open.who) : undefined;
  const day = sel?.row.cells[at];
  const hint = sel ? (sel.who === "appa" ? appaRepairHintOf(data) : repairHintText(sel.who === "mom" ? (data.mom?.info ?? {}) : data.eunwoo.info)) : null;
  const reason = day ? recentReasonText(day, hint, sel?.row.known ?? false) : null;
  return (
    <section aria-label="최근 7일">
      <h2 className="t-section-title mb-2">최근 7일</h2>
      <table className="w-full table-fixed text-center">
        <thead>
          <tr>
            <th className="w-9" />
            {recent.days.map((d) => (
              <th key={d} className={`t-caption whitespace-nowrap ${d === recent.days[recent.days.length - 1] ? "font-bold text-ink" : "text-ink-3"}`}>
                {recentDayHead(d, data.today)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ who, name, row }) => (
            <tr key={who}>
              <th className="t-caption text-left font-medium text-ink">{name}</th>
              {row.cells.map((c, i) => {
                const date = recent.days[i];
                const on = day !== undefined && open?.who === who && open.date === date;
                const face = faceOf(c, row.known);
                return (
                  <td key={date} className="p-0">
                    <button
                      type="button"
                      className={`t-body flex h-11 w-full items-center justify-center rounded-xl border ${on ? "border-accent bg-accent-soft" : "border-transparent"}`}
                      aria-expanded={on}
                      aria-controls={on ? detailId : undefined}
                      aria-label={`${name} ${dayFullKo(date)} ${face.label}`}
                      onClick={() => setOpen(on ? null : { who, date })}
                    >
                      {face.icon}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {sel && day && (
        <div id={detailId} role="status" className="mt-2 rounded-xl border border-line bg-surface px-4 py-3" data-recent-detail={sel.who}>
          <p className="t-body font-medium text-ink">
            {sel.name} · {dayFullKo(recent.days[at])} · {day.cell === "future" ? "" : `${faceOf(day, sel.row.known).icon} `}
            {faceOf(day, sel.row.known).label}
          </p>
          {day.cell !== "none" &&
            day.tracks
              .flatMap((t) => recentTrackLines(sel.who, t))
              .map((line, i) => (
                <p key={i} className="t-body text-ink-2">
                  {line}
                </p>
              ))}
          {reason && <p className="t-body mt-1 text-ink">{reason}</p>}
        </div>
      )}
      <p className="t-caption mt-2">🔥 했음 · 🧊 쉬는 날 카드 · 🔁 만회 · ⏳ 만회 대기 · ✗ 놓침 — 칸을 누르면 이유가 보여요</p>
    </section>
  );
}

export default function FamilyBoard() {
  const data = useStreak();
  /** 서버에 알림 키가 있을 때만 콕 버튼 */
  const [pushReady, setPushReady] = useState(false);
  const [me, setMe] = useState<PushPerson | null>(null);
  useEffect(() => {
    try {
      const v = window.localStorage.getItem(PUSH_PERSON_STORAGE_KEY);
      if (isPushPerson(v)) setMe(v);
    } catch {
      /* 기기 편의 — 조용히 */
    }
    let alive = true;
    fetch("/api/push/subscribe", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { publicKey?: string | null } | null) => alive && setPushReady(!!j?.publicKey))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  // 들어올 때마다 새로 읽는다(헤드라인이 이미 읽는 중이면 그 응답을 같이 쓴다)
  useEffect(() => ensureFreshStreak(), []);
  if (!data) return <p className="t-body text-ink-3">불러오는 중…</p>;

  /** 콕 찌르기 — 결과 문구를 돌려준다(그 줄에 짧게 보인다). 자기 자신 줄에는 버튼이 없다 */
  const pokeFor = (to: PushPerson): (() => Promise<string>) | undefined => {
    if (!pushReady || me === to) return undefined;
    return async () => {
      if (!me) return "🔔 알림 설정에서 '나는 누구'를 먼저 골라요";
      try {
        const res = await fetch("/api/push/poke", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: me, to }) });
        if (res.ok) return "콕 찔렀어요!";
        const j = (await res.json().catch(() => null)) as { reason?: string } | null;
        if (res.status === 409 && j?.reason === "quiet") return POKE_QUIET;
        return POKE_FAIL[res.status] ?? "보내지 못했어요";
      } catch {
        return "보내지 못했어요";
      }
    };
  };

  // 아빠 오늘 — 사람 하나(appaPerson). 없는 응답(옛 서버·폴백 실패)이면 옛 고르기(어학·운동 중 하나라도 했으면 그 트랙)
  const appa: PersonStreak = data.appaPerson ?? (data.appaLanguage.info.doneToday || !data.appaWorkout.info.doneToday ? data.appaLanguage : data.appaWorkout);
  const badges = data.badges;
  const rows: { key: "eunwoo" | "appa" | "mom"; name: string }[] = [
    { key: "eunwoo", name: "은우" },
    { key: "appa", name: "아빠" },
    ...(data.week.rows.mom ? [{ key: "mom" as const, name: "엄마" }] : []),
  ];
  const notes = RECENT_ROWS.flatMap(({ who, name }) => {
    const note = data.recent?.rows[who]?.note;
    return note ? [{ name, ...note }] : [];
  });
  return (
    <div className="flex flex-col gap-6">
      <header>
        <div className="flex items-center justify-between gap-3">
          <h1 className="t-book-title">👪 가족 보드</h1>
          <Link href="/family/settings" className="u-navbtn shrink-0">
            🔔 알림 설정
          </Link>
        </div>
        <p className="t-body mt-1 text-ink-2">
          가족 🔥 {data.family.info.current}일 · 최고 {data.family.info.best}일
        </p>
      </header>
      {notes.length > 0 && (
        <ul aria-label="어제 한 줄" className="flex flex-col gap-2">
          {notes.map((n) => (
            <li key={n.name} className="t-body rounded-xl border border-line bg-accent-soft px-4 py-3 text-accent-ink" data-recent-note={n.kind}>
              <b className="font-medium">{n.name}</b> · {n.text}
            </li>
          ))}
        </ul>
      )}
      <section aria-label="오늘">
        <h2 className="t-section-title mb-2">오늘</h2>
        <ul className="flex flex-col gap-2">
          <Today name="은우" emoji="🧒" p={data.eunwoo} onPoke={pokeFor("eunwoo")} />
          <Today name="아빠" emoji="🧑" p={appa} person={data.appaPerson?.info} labelWhenPending={data.appaPerson != null} repairHint={appaRepairHintOf(data)} onPoke={pokeFor("appa")} />
          <Today name="엄마" emoji="👩" p={data.mom} onPoke={pokeFor("mom")} />
        </ul>
      </section>
      {data.recent ? <RecentBoard data={data} recent={data.recent} /> : <WeekTable data={data} rows={rows} />}
      <section aria-label="기록">
        <h2 className="t-section-title mb-2">기록</h2>
        <ul className="t-body flex flex-col gap-1">
          <li>
            🧊 이번 달 남은 쉬는 날 카드 — 은우 {data.eunwoo.info.freezeLeftThisMonth ?? 0}장 · 아빠 {appa.info.freezeLeftThisMonth ?? 0}장
            {data.mom ? ` · 엄마 ${data.mom.info.freezeLeftThisMonth ?? 0}장` : ""}
          </li>
          {badges.map((b) => (
            <li key={b.key}>
              🏅 {BADGE_NAME[b.key]} — {b.earned.length > 0 ? b.earned.map((n) => `${n}일`).join(" · ") : "아직 없음"}
            </li>
          ))}
        </ul>
        <p className="t-caption mt-2">
          {data.v2From}부터 한 판을 끝까지 해야 🔥가 켜져요. 하루를 놓치면 쉬는 날 카드(한 달 2장)가 자동으로 쓰이고, 카드가 없으면 다음 날 두 판으로 메울 수 있어요. 아빠는 {APPA_BOTH_FROM}부터 어학과 운동을 둘 다 해야 켜져요(운동 쉬는 날은 어학만).
        </p>
      </section>
    </div>
  );
}
