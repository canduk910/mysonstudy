"use client";

/**
 * 🤔 헷갈린 단어 모음 화면 (SPEC §23-12) — 거르기·차례·🔊·예문 접기·인쇄. 클라이언트 컴포넌트, AI·저장 없음.
 *
 * - 조건(`src`·`judge`·`now`)의 진실은 주소 쿼리다(useSearchParams) — 바꾸면 `history.replaceState`(Next 라우터와 동기화, 서버 왕복 없음).
 * - 화면 목록과 인쇄 표는 같은 배열(`selectJaWeakWords`)을 그린다. 인쇄는 `window.print()` + 모듈 CSS의 @media print(이 화면만).
 * - 🔊는 탭할 때만(speak). 프리페치 없음. 렌더 중 시각을 읽지 않는다(오늘 = 서버가 넘긴 KST 일자).
 */

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import JaRuby from "@/components/ja-ruby";
import {
  JA_WEAK_FILTER_DEFAULT,
  JA_WEAK_JUDGE_LABEL_KO,
  JA_WEAK_SORTS,
  JA_WEAK_SORT_LABEL_KO,
  JA_WEAK_SOURCE_LABEL_KO,
  jaWeakConditionKo,
  jaWeakCountsKo,
  jaWeakFilterQuery,
  jaWeakSelectionRead,
  parseJaWeakFilter,
  selectJaWeakWords,
  type JaWeakFilter,
  type JaWeakSort,
  type JaWeakWordList,
} from "@/lib/ja-weak-words";
import { speak, stopSpeaking } from "@/lib/speech";
import s from "./ja-weak-view.module.css";

const SRC_OPTIONS: readonly [JaWeakFilter["src"], string][] = [
  ["all", "전체"],
  ["daily", JA_WEAK_SOURCE_LABEL_KO.daily],
  ["book", JA_WEAK_SOURCE_LABEL_KO.book],
];
const JUDGE_OPTIONS: readonly [JaWeakFilter["judge"], string][] = [
  ["all", "전체"],
  ["unsure", JA_WEAK_JUDGE_LABEL_KO.unsure],
  ["forgot", JA_WEAK_JUDGE_LABEL_KO.forgot],
];

function Options<T extends string>({ label, name, options, value, onPick }: { label: string; name: string; options: readonly (readonly [T, string])[]; value: T; onPick: (v: T) => void }) {
  return (
    <div className={s.filterRow} role="group" aria-label={label}>
      <span className={s.filterLabel}>{label}</span>
      {options.map(([v, text]) => (
        <button key={v} type="button" className={`${s.opt} ${v === value ? s.optOn : ""}`} aria-pressed={v === value} onClick={() => onPick(v)} data-testid={`ja-weak-${name}-${v}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

export default function JaWeakView({ list, today }: { list: JaWeakWordList; today: string }) {
  const params = useSearchParams();
  const filter = useMemo(() => parseJaWeakFilter((k) => params.get(k)), [params]);
  const [sort, setSort] = useState<JaWeakSort>("recent");
  const [withExample, setWithExample] = useState(false);
  const shown = useMemo(() => selectJaWeakWords(list.words, filter, sort), [list.words, filter, sort]);
  // 고른 출처를 못 읽었으면 0개여도 비었다고 하지 않는다 — 실패 안내만
  const unknownEmpty = shown.length === 0 && !jaWeakSelectionRead(list.failed, filter.src);

  useEffect(() => () => stopSpeaking(), []);

  const setFilter = (patch: Partial<JaWeakFilter>) => {
    // 지금 주소에서 읽어 덮는다 — 라우터 동기화는 한 박자 늦어, 연달아 누르면 화면의 filter가 앞 선택을 아직 모른다
    const now = new URLSearchParams(window.location.search);
    window.history.replaceState(null, "", `${window.location.pathname}${jaWeakFilterQuery({ ...parseJaWeakFilter((k) => now.get(k)), ...patch })}`);
  };

  const notices = (
    <>
      {list.failed.map((src) => (
        <p key={src} className={`t-caption ${s.warn}`} data-testid={`ja-weak-failed-${src}`}>
          {JA_WEAK_SOURCE_LABEL_KO[src]} 단어를 불러오지 못했어요.
        </p>
      ))}
      {list.missing > 0 && (
        <p className="t-caption" data-testid="ja-weak-missing">
          원본을 찾지 못한 단어 {list.missing}개
        </p>
      )}
    </>
  );

  if (list.words.length === 0 && list.failed.length === 0) {
    return (
      <section className="u-box" data-testid="ja-weak-empty">
        {list.missing === 0 && <p className="t-body">아직 없어요 — 오늘의 복습에서 헷갈렸어요·몰랐어요를 고르면 여기 모여요</p>}
        {notices}
        <Link href="/japanese/review" className="u-btn u-btn-primary mt-4 w-full">
          📅 오늘의 복습 하러 가기
        </Link>
      </section>
    );
  }

  return (
    <>
      <div className={`${s.wrap} print-hide`}>
        <section className={s.filters}>
          <Options label="출처" name="src" options={SRC_OPTIONS} value={filter.src} onPick={(src) => setFilter({ src })} />
          <Options label="판정" name="judge" options={JUDGE_OPTIONS} value={filter.judge} onPick={(judge) => setFilter({ judge })} />
          <Options label="차례" name="sort" options={JA_WEAK_SORTS.map((v) => [v, JA_WEAK_SORT_LABEL_KO[v]] as const)} value={sort} onPick={setSort} />
          <div className={s.filterRow}>
            <button type="button" className={`${s.opt} ${filter.now ? s.optOn : ""}`} aria-pressed={filter.now} onClick={() => setFilter({ now: !filter.now })} data-testid="ja-weak-now">
              아직 헷갈리는 것만
            </button>
          </div>
        </section>

        <section className={s.printBar}>
          <button type="button" className="u-btn u-btn-secondary" disabled={shown.length === 0} onClick={() => window.print()} data-testid="ja-weak-print">
            🖨️ 인쇄 · PDF 저장
          </button>
          <label className={s.check}>
            <input type="checkbox" checked={withExample} onChange={(e) => setWithExample(e.currentTarget.checked)} data-testid="ja-weak-print-example" />
            예문도 인쇄
          </label>
        </section>

        <div>
          {!unknownEmpty && (
            <p className="t-section-title" data-testid="ja-weak-count">
              {shown.length}개
            </p>
          )}
          {notices}
        </div>

        {shown.length === 0 ? (
          !unknownEmpty && (
            <div className="u-box" data-testid="ja-weak-filtered-empty">
              <p className="t-body">이 조건에 맞는 단어가 없어요.</p>
              <button type="button" className="u-btn u-btn-secondary mt-3" onClick={() => setFilter(JA_WEAK_FILTER_DEFAULT)} data-testid="ja-weak-reset">
                조건 지우기
              </button>
            </div>
          )
        ) : (
          <ul className={s.list} data-testid="ja-weak-list">
            {shown.map((w) => (
              <li key={w.key} className={s.item} data-testid="ja-weak-item" data-word={w.word}>
                <div className={s.head}>
                  <div className={s.text}>
                    <p className={s.word} lang="ja">
                      {w.ruby ? <JaRuby tokens={w.ruby} /> : w.word}
                      {!w.ruby && w.reading !== w.word && <span className={s.reading}>{w.reading}</span>}
                    </p>
                    <p className="t-vocab-meaning">{w.meaningKo}</p>
                  </div>
                  {w.speak && (
                    <button type="button" className={s.speak} onClick={() => w.speak && speak(w.speak.text, w.speak.lang)} aria-label={`${w.word} 듣기`} data-testid="ja-weak-speak">
                      🔊
                    </button>
                  )}
                </div>
                <div className={s.meta}>
                  {w.sources.map((src) => (
                    <span key={src} className="u-chip">
                      {JA_WEAK_SOURCE_LABEL_KO[src]}
                    </span>
                  ))}
                  <span className={s.counts} data-testid="ja-weak-counts">
                    {jaWeakCountsKo(w)}
                  </span>
                  <span className="t-caption">
                    마지막 {JA_WEAK_JUDGE_LABEL_KO[w.lastJudge]}
                    {w.lastOn ? ` · ${w.lastOn.replace(/-/g, ".")}` : ""}
                  </span>
                </div>
                {w.example && (
                  <details className={s.example}>
                    <summary className={s.exampleSummary}>예문</summary>
                    <p className={s.exampleJa} lang="ja">
                      <JaRuby tokens={w.example.tokens} />
                    </p>
                    <p className="t-vocab-example">{w.example.ko}</p>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 인쇄 전용 — 화면과 같은 shown을 같은 차례로 */}
      <section className={s.sheet} data-testid="ja-weak-sheet">
        <h1 className="t-book-title">헷갈린 단어 모음</h1>
        <p className={s.sheetMeta}>
          {today.replace(/-/g, ".")} · {jaWeakConditionKo(filter, sort)}
          {!unknownEmpty && ` · ${shown.length}개`}
        </p>
        {list.failed.map((src) => (
          <p key={src} className={s.sheetMeta}>
            {JA_WEAK_SOURCE_LABEL_KO[src]} 단어를 불러오지 못했어요.
          </p>
        ))}
        {shown.length > 0 && (
          <table className={`u-table ${s.table}`}>
            <thead>
              <tr>
                <th className={s.colNo}>번호</th>
                <th className={s.colWord}>단어</th>
                <th className={s.colReading}>읽기</th>
                <th>뜻</th>
                <th className={s.colCounts}>횟수</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((w, i) => (
                <tr key={w.key} data-word={w.word}>
                  <td className={s.colNo}>{i + 1}</td>
                  <td className={s.cellWord} lang="ja">
                    {w.word}
                  </td>
                  <td lang="ja">{w.reading}</td>
                  <td>
                    {w.meaningKo}
                    {withExample && w.example && (
                      <div className={s.sheetExample}>
                        <span lang="ja">{w.example.ja}</span>
                        <span>{w.example.ko}</span>
                      </div>
                    )}
                  </td>
                  <td className={s.colCounts}>{jaWeakCountsKo(w)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
