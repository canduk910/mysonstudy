"use client";

/**
 * 단어장 목록 화면 (단어장 정복 V1) — 클라이언트 컴포넌트.
 *
 * 서버(`app/english/vocab/page.tsx`)가 읽어 줄인 목록을 받아 **고르고 지우는 일만** 한다.
 * 클라이언트인 이유: 관리 모드·인라인 삭제 확인 — 서버 왕복 없이 즉시 반응한다.
 *
 * 삭제는 `window.confirm` 대신 그 항목 자리에서 인라인 확인을 거친다(수학 서재와 같은 규약).
 * 관리 모드를 켜야 삭제 버튼이 나타난다(아이가 눌러 지우는 사고 방지).
 *
 * 디자인: 새 CSS 없음 — `app/globals.css`의 토큰(`u-*`·`t-*`)만. 위계는 글자 크기로(DESIGN §4).
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useReorder } from "@/components/use-reorder";
import { formatKstDate } from "@/lib/kst";
import type { TestStatusBadge } from "@/lib/test-status";
import TestStatusChip from "@/components/test-status-chip";
import { personFetch } from "@/lib/person-fetch";
import { areaHref, canEditSharedContent, ownerView, type PersonView } from "@/lib/person-scope";

/** 서버가 목록 줄에 필요한 것만 줄여 넘긴다 (레코드 전문 X — entries 배열이 무겁다) */
export interface VocabLibraryItem {
  id: string;
  titleKo: string;
  dayLabel: string | null;
  wordCount: number;
  photoCount: number;
  createdAt: string; // ISO 8601
  /** 수동 정렬 값(서재와 동일 규약). null이면 미정렬(맨 위 블록). 정렬은 서버(page.tsx)가 끝낸다. */
  sortIndex: number | null;
  /** 시험 응시 배지(SPEC §15-4) — 서버가 lib/test-status로 정한다 */
  test: TestStatusBadge;
}

export default function VocabLibraryView({
  items,
  skippedCount = 0,
  view = ownerView("eunwoo-english"),
}: {
  items: VocabLibraryItem[];
  /** 서버가 읽지 못해 건너뛴 레코드 수 — 조용히 사라지게 두지 않는다(수학 서재와 같은 안내) */
  skippedCount?: number;
  /** 누구의 화면인가(SPEC §29-9) — 사람 경로에서는 관리(순서·삭제) 버튼을 두지 않는다(공용 단어장 — 내용 편집은 주인 화면) */
  view?: PersonView;
}) {
  const editable = canEditSharedContent(view);
  const router = useRouter();
  const [manageMode, setManageMode] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const [noticeKo, setNoticeKo] = useState<string | null>(null);
  const [errorKo, setErrorKo] = useState<string | null>(null);

  const visibleItems = items.filter((item) => !deletedIds.includes(item.id));

  /*
   * 수동 정렬(서재와 동일) — 공유 프리미티브 useReorder에 배선. 단어장 목록엔 검색/필터가 없어
   * 게이트는 관리 모드 하나뿐이다(reorderEnabled = manageMode).
   */
  const reorderEnabled = manageMode;
  const reorder = useReorder({
    ids: visibleItems.map((item) => item.id),
    enabled: reorderEnabled,
    onPersist: async (orderedIds) => {
      const res = await personFetch(view.person, "/api/english/vocab/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderedIds }),
      });
      if (!res.ok) throw new Error("reorder failed");
      setErrorKo(null);
      router.refresh(); // 서버가 sortIndex로 다시 정렬해 순서를 확정한다
    },
    onError: () => setErrorKo("순서를 저장하지 못했어요. 잠시 후 다시 시도해 주세요."),
  });

  // 훅이 정한 순서대로 항목을 세운다(관리 모드 재배치 반영).
  const itemById = new Map(visibleItems.map((item) => [item.id, item]));
  const orderedItems = reorder.order
    .map((id) => itemById.get(id))
    .filter((item): item is VocabLibraryItem => item != null);

  function toggleManage() {
    setManageMode((on) => !on);
    setConfirmId(null);
    setErrorKo(null);
    setNoticeKo(null);
  }

  async function runDelete(item: VocabLibraryItem) {
    setDeletingId(item.id);
    setErrorKo(null);
    try {
      const res = await personFetch(view.person, `/api/english/vocab/${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; messageKo?: string }
        | null;

      if (res.ok && data?.ok) {
        setDeletedIds((prev) => [...prev, item.id]);
        setConfirmId(null);
        setNoticeKo("단어장 하나를 지웠어요.");
        router.refresh();
        return;
      }

      if (res.status === 404) {
        // 이미 지워진 것(다른 기기·중복 클릭) — 목록에서 빼는 것이 맞다
        setDeletedIds((prev) => [...prev, item.id]);
        setConfirmId(null);
        setNoticeKo("이미 지워져 있었어요.");
        router.refresh();
        return;
      }

      setErrorKo(data?.messageKo ?? "지우지 못했어요. 잠시 후 다시 시도해 주세요.");
    } catch {
      setErrorKo("네트워크 문제로 지우지 못했어요. 연결을 확인하고 다시 시도해 주세요.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <>
      {skippedCount > 0 && (
        <p role="status" className="u-box t-caption mb-4 border border-line-strong">
          ⚠️ 예전 형식이라 열지 못한 단어장이 {skippedCount}개 있어요. 아래 목록에는 빠져 있어요.
        </p>
      )}

      {/*
       * 단어장 정복 랜딩의 액션행 — 새 단어장 만들기(주요 행동)와 전체 오답노트를 한 줄로.
       * 오답노트는 DAY를 넘어 통합된 전체 오답(`/english/vocab/wrong`)이라 이 자리(단어장 정복 바로 밑)가
       * 맞다 — 셸 최상단 메뉴에서 내려왔다. 아래 "내 단어장" 목록과 함께 정복 > {오답노트·새단어장·목록}.
       */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Link href={areaHref(view, "/english/vocab/new")} className="u-btn u-btn-primary flex-1">
          <span aria-hidden>📷</span> 사진으로 단어장 만들기
        </Link>
        <Link href={areaHref(view, "/english/vocab/wrong")} className="u-btn u-btn-secondary sm:flex-none">
          <span aria-hidden>📕</span> 오답노트
        </Link>
      </div>

      <section aria-label="단어장 목록" className="mt-8">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="t-section-title">내 단어장</h2>
          {editable && visibleItems.length > 0 && (
            <button
              type="button"
              onClick={toggleManage}
              aria-pressed={manageMode}
              className={`u-btn flex-none px-3 py-1.5 text-meta-chip ${
                manageMode ? "u-btn-primary" : "u-btn-secondary"
              }`}
            >
              {manageMode ? "완료" : "관리"}
            </button>
          )}
        </div>

        {manageMode && (
          <p className="t-caption mb-3 rounded-[var(--radius-box)] border border-dashed border-line px-4 py-3">
            <span className="font-medium text-ink">≡ 손잡이를 끌어</span> 순서를 바꾸거나{" "}
            <span className="font-medium text-ink">↑ ↓ 버튼</span>으로 옮겨요. 지울 단어장은{" "}
            <span className="font-medium text-ink">🗑 지우기</span> —{" "}
            <span className="font-medium text-ink">되돌릴 수 없어요.</span>
          </p>
        )}

        {noticeKo && (
          <p role="status" className="u-box-accent t-question-ko mb-3 text-ink">
            ✅ {noticeKo}
          </p>
        )}
        {errorKo && (
          <p
            role="alert"
            className="t-question-ko mb-3 rounded-[var(--radius-box)] border border-danger bg-danger-soft px-4 py-3 text-danger"
          >
            {errorKo}
          </p>
        )}

        {visibleItems.length === 0 ? (
          <p className="t-caption rounded-[var(--radius-box)] border border-dashed border-line px-5 py-6 text-center">
            아직 만든 단어장이 없어요. 위 버튼으로 첫 단어장을 만들어 볼까요?
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {orderedItems.map((item) =>
              confirmId === item.id ? (
                /* 인라인 확인 — 그 자리에서 묻는다 (window.confirm 금지) */
                <li key={item.id}>
                  <div
                    role="group"
                    aria-label="삭제 확인"
                    className="rounded-[var(--radius-box)] border border-danger bg-danger-soft p-4"
                  >
                    <p className="t-list-title">{item.titleKo}</p>
                    <p className="t-caption mt-1">
                      이 단어장을 지울까요?{" "}
                      <span className="font-medium text-danger">되돌릴 수 없어요.</span>
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => void runDelete(item)}
                        disabled={deletingId === item.id}
                        className="u-btn flex-1 bg-danger text-bg"
                      >
                        {deletingId === item.id ? "지우는 중…" : "지우기"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmId(null)}
                        disabled={deletingId === item.id}
                        className="u-btn u-btn-secondary flex-1"
                      >
                        취소
                      </button>
                    </div>
                  </div>
                </li>
              ) : (
                <li
                  key={item.id}
                  {...reorder.getRowProps(item.id)}
                  className={`flex min-w-0 items-stretch gap-2 rounded-[var(--radius-box)] ${
                    reorder.draggingId === item.id ? "opacity-90 ring-2 ring-accent" : ""
                  }`}
                >
                  {/* 드래그 손잡이 — 관리 모드에서만. touch-action:none으로 드래그가 스크롤로 안 샌다.
                      키보드는 ↑/↓로 이동(핸들 aria-label 안내). */}
                  {reorderEnabled && (
                    <div
                      {...reorder.getHandleProps(item.id)}
                      className="t-list-title flex w-8 flex-none select-none items-center justify-center rounded-[var(--radius-box)] border border-line bg-bg text-ink-3 hover:border-line-strong focus-visible:outline-2 focus-visible:outline-accent print:hidden"
                    >
                      <span aria-hidden>≡</span>
                    </div>
                  )}
                  <Link href={areaHref(view, `/english/vocab/${item.id}`)} className="u-item min-w-0 flex-1">
                    <span className="u-item-thumb" aria-hidden>
                      📓
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="t-list-title block truncate">{item.titleKo}</span>
                      <span className="t-caption mt-0.5 flex flex-wrap items-center gap-1.5">
                        <TestStatusChip badge={item.test} />
                        <span className="u-chip">단어 {item.wordCount}개</span>
                        {item.dayLabel && item.dayLabel !== item.titleKo && (
                          <span className="u-chip">{item.dayLabel}</span>
                        )}
                        <span className="t-caption">{formatKstDate(item.createdAt)}</span>
                      </span>
                    </span>
                  </Link>

                  {/* ↑/↓ 이동 버튼 — 드래그가 어려운 상황·a11y 폴백 */}
                  {reorderEnabled && (
                    <div className="flex w-9 flex-none flex-col gap-1 print:hidden">
                      <button
                        type="button"
                        onClick={() => reorder.moveUp(item.id)}
                        disabled={!reorder.canMoveUp(item.id) || reorder.saving}
                        aria-label={`${item.titleKo} 위로`}
                        className="t-list-title flex flex-1 items-center justify-center rounded-[var(--radius-box)] border border-line bg-bg text-ink disabled:opacity-30 hover:enabled:border-line-strong"
                      >
                        <span aria-hidden>↑</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => reorder.moveDown(item.id)}
                        disabled={!reorder.canMoveDown(item.id) || reorder.saving}
                        aria-label={`${item.titleKo} 아래로`}
                        className="t-list-title flex flex-1 items-center justify-center rounded-[var(--radius-box)] border border-line bg-bg text-ink disabled:opacity-30 hover:enabled:border-line-strong"
                      >
                        <span aria-hidden>↓</span>
                      </button>
                    </div>
                  )}

                  {manageMode && (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmId(item.id);
                        setErrorKo(null);
                        setNoticeKo(null);
                      }}
                      aria-label="이 단어장 지우기"
                      className="t-meta-chip flex w-14 flex-none flex-col items-center justify-center gap-0.5 rounded-[var(--radius-box)] border border-danger bg-bg text-danger transition hover:bg-danger-soft print:hidden"
                    >
                      <span aria-hidden>🗑</span>
                      지우기
                    </button>
                  )}
                </li>
              ),
            )}
          </ul>
        )}
      </section>
    </>
  );
}
