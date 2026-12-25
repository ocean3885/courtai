'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FOOTNOTE_CATEGORIES,
  FOOTNOTE_SOURCE_REF_LIMIT,
  FOOTNOTE_TITLE_LIMIT,
  type FootnoteCategory,
  type FootnoteLibraryItem,
  type FootnoteScope,
  type FootnoteSort,
} from '@/lib/footnote-library-validation';
import { statementTextLimit } from './caseInput';
import {
  createFootnoteLibraryItem,
  deleteFootnoteLibraryItem,
  filterAndSortFootnotes,
  formatFootnoteInsertText,
  getCachedFootnoteLibrary,
  loadAllFootnoteLibrary,
  recordFootnoteUse,
  setCachedFootnoteLibrary,
  updateFootnoteLibraryItem,
} from './footnoteLibraryRepository';

const PAGE_SIZE = 30;

export type FootnoteLibraryModalInitialView =
  | { mode: 'browse' }
  | { mode: 'create'; content: string; autoInsert: boolean };

type Props = {
  initialView: FootnoteLibraryModalInitialView;
  existingTexts: string[];
  canInsertMore: boolean;
  isGuest?: boolean;
  onInsert: (text: string) => void;
  onClose: () => void;
};

type FormState = {
  editingId: number | null;
  title: string;
  category: FootnoteCategory;
  scope: FootnoteScope;
  tagsText: string;
  sourceRef: string;
  content: string;
  autoInsert: boolean;
};

const blankForm = (
  initial?: { content: string; autoInsert: boolean },
  defaultScope: FootnoteScope = 'personal',
): FormState => ({
  editingId: null,
  title: '',
  category: '기타',
  scope: defaultScope,
  tagsText: '',
  sourceRef: '',
  content: initial?.content ?? '',
  autoInsert: initial?.autoInsert ?? false,
});

export function FootnoteLibraryModal({
  initialView,
  existingTexts,
  canInsertMore,
  isGuest = false,
  onInsert,
  onClose,
}: Props) {
  const [initialCache] = useState(() => getCachedFootnoteLibrary());
  const [view, setView] = useState<'browse' | 'form'>(initialView.mode === 'create' && !isGuest ? 'form' : 'browse');
  const [form, setForm] = useState<FormState>(() => {
    const defaultScope: FootnoteScope = initialCache?.canManageShared ? 'shared' : 'personal';
    return initialView.mode === 'create' && !isGuest ? blankForm(initialView, defaultScope) : blankForm(undefined, defaultScope);
  });
  const scopeTouchedRef = useRef(false);

  const [allItems, setAllItems] = useState<FootnoteLibraryItem[]>(() => initialCache?.items ?? []);
  const [canManageShared, setCanManageShared] = useState(() => initialCache?.canManageShared ?? false);
  const [isAuthenticated, setIsAuthenticated] = useState(() => initialCache?.isAuthenticated ?? !isGuest);
  const [loading, setLoading] = useState(() => !initialCache);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [q, setQ] = useState('');
  const deferredQ = useDeferredValue(q);
  const [categoryFilter, setCategoryFilter] = useState<FootnoteCategory | ''>('');
  const [scopeFilter, setScopeFilter] = useState<FootnoteScope | ''>('');
  const [sort, setSort] = useState<FootnoteSort>('popular');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [localUseDelta, setLocalUseDelta] = useState<Record<number, number>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const normalizedExisting = useMemo(
    () => new Set(existingTexts.map(text => text.trim()).filter(Boolean)),
    [existingTexts],
  );

  const filteredItems = useMemo(
    () => filterAndSortFootnotes(allItems, { q: deferredQ, category: categoryFilter, scope: scopeFilter, sort }),
    [allItems, deferredQ, categoryFilter, scopeFilter, sort],
  );

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount],
  );

  const isFiltered = Boolean(deferredQ.trim() || categoryFilter || scopeFilter);
  const remainingCount = Math.max(0, filteredItems.length - visibleItems.length);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    let active = true;
    const hadCache = Boolean(getCachedFootnoteLibrary());
    void loadAllFootnoteLibrary({ force: true })
      .then(result => {
        if (!active) return;
        setAllItems(result.items);
        setCanManageShared(result.canManageShared);
        setIsAuthenticated(result.isAuthenticated);
        if (!result.isAuthenticated) {
          setView('browse');
        }
        if (result.canManageShared && !scopeTouchedRef.current) {
          setForm(prev => (prev.editingId === null ? { ...prev, scope: 'shared' } : prev));
        }
        setError('');
        setLoading(false);
      })
      .catch(err => {
        if (!active) return;
        if (!hadCache) {
          setError((err as Error).message);
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const modalRootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    const siblings = Array.from(document.body.children).filter((el): el is HTMLElement =>
      el instanceof HTMLElement && el !== modalRootRef.current && !el.inert);
    siblings.forEach(el => { el.inert = true; });
    modalRootRef.current?.focus();
    return () => {
      siblings.forEach(el => { el.inert = false; });
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.key !== 'Escape') return;
      if (view === 'form') {
        event.preventDefault();
        setView('browse');
        return;
      }
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, view]);

  function handleQueryChange(nextQ: string) {
    setQ(nextQ);
    setVisibleCount(PAGE_SIZE);
  }

  function handleScopeChange(nextScope: FootnoteScope | '') {
    setScopeFilter(nextScope);
    setVisibleCount(PAGE_SIZE);
  }

  function handleCategoryChange(nextCategory: FootnoteCategory | '') {
    setCategoryFilter(nextCategory);
    setVisibleCount(PAGE_SIZE);
  }

  function handleSortChange(nextSort: FootnoteSort) {
    setSort(nextSort);
    setVisibleCount(PAGE_SIZE);
    if (Object.keys(localUseDelta).length > 0) {
      const cached = getCachedFootnoteLibrary();
      if (cached) {
        setAllItems(cached.items);
      }
      setLocalUseDelta({});
    }
  }

  function openCreateForm() {
    setError('');
    setNotice('');
    scopeTouchedRef.current = false;
    setForm(blankForm(undefined, canManageShared ? 'shared' : 'personal'));
    setView('form');
  }

  function openEditForm(item: FootnoteLibraryItem) {
    setError('');
    setNotice('');
    scopeTouchedRef.current = true;
    setForm({
      editingId: item.id,
      title: item.title,
      category: item.category,
      scope: item.scope,
      tagsText: item.tags.join(', '),
      sourceRef: item.sourceRef,
      content: item.content,
      autoInsert: false,
    });
    setView('form');
  }

  function handleInsert(item: FootnoteLibraryItem) {
    const insertText = formatFootnoteInsertText(item);
    if (!insertText || normalizedExisting.has(insertText) || normalizedExisting.has(item.content.trim()) || !canInsertMore) return;
    onInsert(insertText);
    const nowIso = new Date().toISOString();
    setLocalUseDelta(prev => ({ ...prev, [item.id]: (prev[item.id] ?? 0) + 1 }));
    const cached = getCachedFootnoteLibrary();
    const baseItems = cached?.items ?? allItems;
    setCachedFootnoteLibrary({
      items: baseItems.map(row =>
        row.id === item.id ? { ...row, useCount: row.useCount + 1, lastUsedAt: nowIso } : row,
      ),
      canManageShared: cached?.canManageShared ?? canManageShared,
      isAuthenticated: cached?.isAuthenticated ?? isAuthenticated,
    });
    setNotice(`‘${item.title}’ 주석을 사건에 추가했습니다.`);
    void recordFootnoteUse(item.id);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError('');
    setNotice('');

    const payload = {
      title: form.title.trim(),
      content: form.content.trim(),
      category: form.category,
      scope: canManageShared ? form.scope : ('personal' as const),
      tags: form.tagsText
        .split(',')
        .map(tag => tag.trim())
        .filter(Boolean),
      sourceRef: form.sourceRef.trim(),
    };

    if (!payload.title) {
      setError('주석 제목을 입력하세요.');
      return;
    }
    if (!payload.content) {
      setError('주석 본문을 입력하세요.');
      return;
    }

    setSaving(true);
    try {
      if (form.editingId !== null) {
        const res = await updateFootnoteLibraryItem(form.editingId, payload);
        const cached = getCachedFootnoteLibrary();
        const baseItems = cached?.items ?? allItems;
        const nextItems = baseItems.map(row => (row.id === res.item.id ? res.item : row));
        setAllItems(nextItems);
        setCachedFootnoteLibrary({ items: nextItems, canManageShared });
        setLocalUseDelta({});
        setNotice(res.message);
        setView('browse');
      } else {
        const res = await createFootnoteLibraryItem(payload);
        const cached = getCachedFootnoteLibrary();
        const baseItems = cached?.items ?? allItems;
        const insertText = formatFootnoteInsertText(res.item);
        const shouldAutoInsert =
          form.autoInsert &&
          canInsertMore &&
          Boolean(insertText) &&
          !normalizedExisting.has(insertText) &&
          !normalizedExisting.has(res.item.content.trim());
        const storedItem = shouldAutoInsert
          ? { ...res.item, useCount: res.item.useCount + 1, lastUsedAt: new Date().toISOString() }
          : res.item;
        const nextItems = [storedItem, ...baseItems];
        setAllItems(nextItems);
        setCachedFootnoteLibrary({ items: nextItems, canManageShared, isAuthenticated });
        setLocalUseDelta({});
        if (shouldAutoInsert) {
          onInsert(insertText);
          void recordFootnoteUse(res.item.id);
          onClose();
          return;
        }
        setNotice(res.message);
        setView('browse');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    setError('');
    setNotice('');
    try {
      const res = await deleteFootnoteLibraryItem(id);
      const cached = getCachedFootnoteLibrary();
      const baseItems = cached?.items ?? allItems;
      const nextItems = baseItems.filter(row => row.id !== id);
      setAllItems(nextItems);
      setCachedFootnoteLibrary({ items: nextItems, canManageShared });
      setLocalUseDelta({});
      setConfirmDeleteId(null);
      setNotice(res.message);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const dialog = (
    <div
      ref={modalRootRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="주석 라이브러리"
      className="lc-modal-open fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 outline-none"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* 헤더 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
          <div>
            <h3 className="text-base font-bold text-slate-900">주석 라이브러리</h3>
            <p className="text-xs text-slate-600">
              {isAuthenticated
                ? '자주 쓰는 계산서 주석을 계정에 저장하고 검색해 현재 사건에 바로 추가할 수 있습니다.'
                : '공용 주석을 검색해 현재 사건에 바로 추가할 수 있습니다. 개인 주석 등록·관리는 로그인 후 이용할 수 있습니다.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {view === 'browse' ? (
              isAuthenticated && (
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  + 새 주석 등록
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => { setError(''); setView('browse'); }}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                목록으로
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="주석 라이브러리 닫기"
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              닫기
            </button>
          </div>
        </div>

        {/* 알림 / 오류 */}
        {(error || notice) && (
          <div className="space-y-1 border-b border-slate-200 px-4 py-2 text-xs sm:px-5">
            {error && <p role="alert" className="font-medium text-red-700">{error}</p>}
            {notice && <p role="status" className="font-medium text-emerald-700">{notice}</p>}
          </div>
        )}

        {view === 'browse' ? (
          <>
            {/* 검색 · 필터 바 */}
            <div className="space-y-2.5 border-b border-slate-200 bg-white px-4 py-3 sm:px-5">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  aria-label="주석 검색"
                  placeholder="제목, 본문, 판례번호, 태그 검색..."
                  value={q}
                  onChange={event => handleQueryChange(event.currentTarget.value)}
                  className="min-w-[200px] flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-2 focus:outline-blue-600"
                />
                {isAuthenticated && (
                  <select
                    aria-label="공유 범위 필터"
                    value={scopeFilter}
                    onChange={event => handleScopeChange(event.currentTarget.value as FootnoteScope | '')}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                  >
                    <option value="">전체 범위</option>
                    <option value="personal">내 주석</option>
                    <option value="shared">공용 주석</option>
                  </select>
                )}
                <select
                  aria-label="주석 정렬"
                  value={sort}
                  onChange={event => handleSortChange(event.currentTarget.value as FootnoteSort)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                >
                  <option value="popular">자주 사용 순</option>
                  <option value="recent">최근 사용 순</option>
                  <option value="latest">최신 등록·수정 순</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="주석 분류 필터">
                  <button
                    type="button"
                    aria-pressed={categoryFilter === ''}
                    onClick={() => handleCategoryChange('')}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                      categoryFilter === ''
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    전체
                  </button>
                  {FOOTNOTE_CATEGORIES.map(category => (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={categoryFilter === category}
                      onClick={() => handleCategoryChange(category)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                        categoryFilter === category
                          ? 'border-blue-600 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {category}
                    </button>
                  ))}
                </div>
                {!loading && (
                  <p className="text-xs text-slate-500 tabular-nums">
                    {isFiltered
                      ? `검색 결과 ${filteredItems.length}건 (전체 ${allItems.length}건)`
                      : `총 ${allItems.length}건`}
                  </p>
                )}
              </div>
            </div>

            {/* 목록 */}
            <div className="flex-1 space-y-2.5 overflow-y-auto bg-slate-50/50 p-4 sm:p-5">
              {loading ? (
                <p className="py-8 text-center text-sm text-slate-500">주석 라이브러리를 불러오는 중...</p>
              ) : filteredItems.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
                  <p>조건에 맞는 저장된 주석이 없습니다.</p>
                  <p className="mt-1 text-xs text-slate-500">
                    상단의 ‘+ 새 주석 등록’ 버튼이나 계산서 주석 입력란의 ‘라이브러리 추가’로 축적할 수 있습니다.
                  </p>
                </div>
              ) : (
                <>
                {visibleItems.map(item => {
                  const insertText = formatFootnoteInsertText(item);
                  const alreadyInserted =
                    normalizedExisting.has(insertText) || normalizedExisting.has(item.content.trim());
                  const displayUseCount = item.useCount + (localUseDelta[item.id] ?? 0);
                  return (
                    <article
                      key={item.id}
                      className="space-y-2 rounded-lg border border-slate-200 bg-white p-3.5 shadow-2xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                item.scope === 'shared'
                                  ? 'bg-emerald-50 text-emerald-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {item.scope === 'shared' ? '공용' : '내 주석'}
                            </span>
                            <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-800">
                              {item.category}
                            </span>
                            <h4 className="text-sm font-bold text-slate-900">{item.title}</h4>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-slate-500">사용 {displayUseCount}회</span>
                          <button
                            type="button"
                            disabled={alreadyInserted || !canInsertMore}
                            onClick={() => handleInsert(item)}
                            className="rounded-md bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                          >
                            {alreadyInserted ? '추가됨' : !canInsertMore ? '한도 초과' : '이 사건에 추가'}
                          </button>
                        </div>
                      </div>

                      <p className="whitespace-pre-wrap break-words rounded bg-slate-50 px-2.5 py-2 text-xs leading-relaxed text-slate-800">
                        {item.content}
                      </p>

                      {(item.tags.length > 0 || item.sourceRef || item.canEdit) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.tags.map(tag => (
                              <span key={tag} className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-600">
                                #{tag}
                              </span>
                            ))}
                            {item.sourceRef && (
                              <span className="text-[11px] text-slate-500">근거: {item.sourceRef}</span>
                            )}
                          </div>
                          {item.canEdit && (
                            <div className="flex items-center gap-2 font-medium">
                              <button
                                type="button"
                                onClick={() => openEditForm(item)}
                                className="text-blue-700 hover:underline"
                              >
                                수정
                              </button>
                              {confirmDeleteId === item.id ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleDelete(item.id)}
                                    className="text-red-700 hover:underline"
                                  >
                                    삭제 확인
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="text-slate-600 hover:underline"
                                  >
                                    취소
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  className="text-slate-600 hover:text-red-700 hover:underline"
                                >
                                  삭제
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
                {remainingCount > 0 && (
                  <div className="pt-1 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleCount(prev => prev + PAGE_SIZE)}
                      className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      더 보기 ({Math.min(PAGE_SIZE, remainingCount)}건 더 표시 · 남은 {remainingCount}건)
                    </button>
                  </div>
                )}
                </>
              )}
            </div>
          </>
        ) : (
          /* 등록·수정 폼 */
          <form onSubmit={handleSubmit} className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
            <h4 className="text-sm font-bold text-slate-900">
              {form.editingId !== null ? '라이브러리 주석 수정' : '새 라이브러리 주석 등록'}
            </h4>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-800 sm:col-span-2">
                제목 (필수)
                <input
                  type="text"
                  required
                  maxLength={FOOTNOTE_TITLE_LIMIT}
                  placeholder="예: 예비적 병합 시 피고별 소가 흡수 안분"
                  value={form.title}
                  onChange={event => {
                    const title = event.currentTarget.value;
                    setForm(prev => ({ ...prev, title }));
                  }}
                  className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-normal text-slate-900"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-800">
                분류
                <select
                  value={form.category}
                  onChange={event => {
                    const category = event.currentTarget.value as FootnoteCategory;
                    setForm(prev => ({ ...prev, category }));
                  }}
                  className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-normal text-slate-900"
                >
                  {FOOTNOTE_CATEGORIES.map(category => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
              </label>

              {canManageShared && (
                <label className="block text-xs font-semibold text-slate-800">
                  공유 범위
                  <select
                    value={form.scope}
                    onChange={event => {
                      const scope = event.currentTarget.value as FootnoteScope;
                      scopeTouchedRef.current = true;
                      setForm(prev => ({ ...prev, scope }));
                    }}
                    className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-normal text-slate-900"
                  >
                    <option value="shared">전체 공용 주석</option>
                    <option value="personal">내 주석</option>
                  </select>
                </label>
              )}

              <label className="block text-xs font-semibold text-slate-800">
                태그 (쉼표로 구분)
                <input
                  type="text"
                  placeholder="예: 2021마7326, 예비적청구, 흡수"
                  value={form.tagsText}
                  onChange={event => {
                    const tagsText = event.currentTarget.value;
                    setForm(prev => ({ ...prev, tagsText }));
                  }}
                  className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-normal text-slate-900"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-800">
                근거 법령·판례 출처 (선택)
                <input
                  type="text"
                  maxLength={FOOTNOTE_SOURCE_REF_LIMIT}
                  placeholder="예: 대법원 2022. 7. 18.자 2021마7326 결정"
                  value={form.sourceRef}
                  onChange={event => {
                    const sourceRef = event.currentTarget.value;
                    setForm(prev => ({ ...prev, sourceRef }));
                  }}
                  className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-normal text-slate-900"
                />
              </label>
            </div>

            <label className="block text-xs font-semibold text-slate-800">
              주석 본문 (필수)
              <textarea
                required
                rows={4}
                maxLength={statementTextLimit}
                value={form.content}
                onChange={event => {
                  const content = event.currentTarget.value;
                  setForm(prev => ({ ...prev, content }));
                }}
                className="mt-1 block w-full rounded-md border border-slate-300 bg-white p-2.5 text-sm font-normal leading-relaxed text-slate-900"
              />
            </label>

            {form.editingId === null && (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.autoInsert}
                  disabled={
                    !canInsertMore ||
                    normalizedExisting.has(formatFootnoteInsertText({ content: form.content, sourceRef: form.sourceRef })) ||
                    normalizedExisting.has(form.content.trim())
                  }
                  onChange={event => {
                    const autoInsert = event.currentTarget.checked;
                    setForm(prev => ({ ...prev, autoInsert }));
                  }}
                  className="accent-blue-700"
                />
                저장 후 이 사건 주석에도 바로 추가
              </label>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => { setError(''); setView('browse'); }}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:bg-slate-300"
              >
                {saving ? '저장 중...' : form.editingId !== null ? '수정 저장' : '라이브러리에 저장'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(dialog, document.body) : dialog;
}
