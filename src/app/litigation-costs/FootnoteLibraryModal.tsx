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

type FormOrigin = 'create' | 'edit' | 'copy';
type LibraryTab = 'personal' | 'shared' | 'recent' | 'popular';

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
  const [formOrigin, setFormOrigin] = useState<FormOrigin>('create');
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

  const [activeTab, setActiveTab] = useState<LibraryTab>(() => {
    if (!(initialCache?.isAuthenticated ?? !isGuest)) return 'shared';
    if (!initialCache) return 'personal';
    return initialCache.items.some(item => item.scope === 'personal') ? 'personal' : 'shared';
  });
  const tabTouchedRef = useRef(false);

  const [q, setQ] = useState('');
  const deferredQ = useDeferredValue(q);
  const [categoryFilter, setCategoryFilter] = useState<FootnoteCategory | ''>('');
  const [sort, setSort] = useState<FootnoteSort>('popular');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [localUseDelta, setLocalUseDelta] = useState<Record<number, number>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const normalizedExisting = useMemo(
    () => new Set(existingTexts.map(text => text.trim()).filter(Boolean)),
    [existingTexts],
  );

  const effectiveTab: LibraryTab = isAuthenticated ? activeTab : 'shared';

  const tabCounts = useMemo(() => {
    let personal = 0;
    let shared = 0;
    let used = 0;
    for (const item of allItems) {
      if (item.scope === 'personal') personal += 1;
      else shared += 1;
      if ((item.myUseCount ?? 0) + (localUseDelta[item.id] ?? 0) > 0) used += 1;
    }
    return { personal, shared, used };
  }, [allItems, localUseDelta]);

  const tabBaseItems = useMemo(() => {
    if (effectiveTab === 'personal') return allItems.filter(item => item.scope === 'personal');
    if (effectiveTab === 'shared') return allItems.filter(item => item.scope === 'shared');
    return allItems.filter(item => (item.myUseCount ?? 0) + (localUseDelta[item.id] ?? 0) > 0);
  }, [allItems, effectiveTab, localUseDelta]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<FootnoteCategory, number>();
    for (const item of tabBaseItems) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return counts;
  }, [tabBaseItems]);

  const filteredItems = useMemo(() => {
    if (effectiveTab === 'recent' || effectiveTab === 'popular') {
      return filterAndSortFootnotes(tabBaseItems, {
        q: deferredQ,
        category: categoryFilter,
        sort: effectiveTab,
        usePersonalUsage: true,
      });
    }
    return filterAndSortFootnotes(tabBaseItems, {
      q: deferredQ,
      category: categoryFilter,
      scope: effectiveTab,
      sort,
      usePersonalUsage: isAuthenticated,
    });
  }, [tabBaseItems, deferredQ, categoryFilter, effectiveTab, sort, isAuthenticated]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount],
  );

  const isFiltered = Boolean(deferredQ.trim() || categoryFilter);
  const hasActiveFilter = Boolean(q.trim() || categoryFilter);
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
          setActiveTab('shared');
        } else if (!tabTouchedRef.current) {
          setActiveTab(result.items.some(item => item.scope === 'personal') ? 'personal' : 'shared');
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

  function handleTabChange(nextTab: LibraryTab) {
    tabTouchedRef.current = true;
    setActiveTab(nextTab);
    setVisibleCount(PAGE_SIZE);
    if (Object.keys(localUseDelta).length > 0) {
      const cached = getCachedFootnoteLibrary();
      if (cached) {
        setAllItems(cached.items);
      }
      setLocalUseDelta({});
    }
  }

  function handleCategoryChange(nextCategory: FootnoteCategory | '') {
    setCategoryFilter(nextCategory);
    setVisibleCount(PAGE_SIZE);
  }

  function handleResetFilters() {
    setQ('');
    setCategoryFilter('');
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
    setFormOrigin('create');
    setForm(blankForm(undefined, canManageShared ? 'shared' : 'personal'));
    setView('form');
  }

  function openEditForm(item: FootnoteLibraryItem) {
    setError('');
    setNotice('');
    scopeTouchedRef.current = true;
    setFormOrigin('edit');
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

  function openCopyToPersonalForm(item: FootnoteLibraryItem) {
    setError('');
    setNotice('');
    scopeTouchedRef.current = true;
    setFormOrigin('copy');
    setForm({
      editingId: null,
      title: item.title,
      category: item.category,
      scope: 'personal',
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
        row.id === item.id
          ? {
              ...row,
              useCount: row.useCount + 1,
              lastUsedAt: nowIso,
              myUseCount: isAuthenticated ? (row.myUseCount ?? 0) + 1 : (row.myUseCount ?? 0),
              myLastUsedAt: isAuthenticated ? nowIso : row.myLastUsedAt,
            }
          : row,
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
        const nowIso = new Date().toISOString();
        const storedItem = shouldAutoInsert
          ? {
              ...res.item,
              useCount: res.item.useCount + 1,
              lastUsedAt: nowIso,
              myUseCount: (res.item.myUseCount ?? 0) + 1,
              myLastUsedAt: nowIso,
            }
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
        tabTouchedRef.current = true;
        setActiveTab(res.item.scope === 'personal' ? 'personal' : 'shared');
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

  const controlClass =
    'h-[30px] rounded-[2px] border border-[#bdc6d0] bg-white px-2.5 text-[13px] text-[#17365d] focus-visible:outline-2 focus-visible:outline-[#137975] focus-visible:outline-offset-0';
  const secondaryBtnClass =
    'inline-flex h-[30px] items-center rounded-[3px] border border-[#bdc6d0] bg-white px-3 text-xs font-semibold text-[#17365d] hover:border-[#137975] hover:bg-[#eef7f7] disabled:cursor-not-allowed disabled:opacity-50';
  const primaryBtnClass =
    'inline-flex h-[30px] items-center rounded-[3px] border border-[#137975] bg-[#137975] px-3 text-xs font-semibold text-white hover:bg-[#0d605e] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#cbd5e1]';

  const dialog = (
    <div
      ref={modalRootRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="주석 라이브러리"
      className="lc-modal-open fixed inset-0 z-50 flex items-center justify-center bg-[#142c48]/40 p-3 sm:p-5 outline-none"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-[840px] flex-col overflow-hidden rounded-[5px] border border-[#4b6086] bg-white text-[13px] text-[#17365d] shadow-lg break-keep">
        {/* 헤더 */}
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b9d9d7] bg-[#e5f2f1] px-3.5 py-2">
          <h3 className="text-[15px] font-bold text-[#17365d]">주석 라이브러리</h3>
          <div className="flex items-center gap-1.5">
            {view === 'browse' ? (
              isAuthenticated && (
                <button
                  type="button"
                  onClick={openCreateForm}
                  className={primaryBtnClass}
                >
                  + 새 주석 등록
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => { setError(''); setView('browse'); }}
                className={secondaryBtnClass}
              >
                목록으로
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="주석 라이브러리 닫기"
              className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-[3px] border border-[#b9d9d7] bg-white text-sm font-semibold text-[#17365d] hover:border-[#137975] hover:bg-[#eef7f7]"
            >
              ✕
            </button>
          </div>
        </header>

        {/* 알림 / 오류 */}
        {(error || notice) && (
          <div className="border-b border-[#dce2e8] text-xs">
            {error && <p role="alert" className="bg-[#fff6f5] px-3.5 py-2 font-medium text-[#b42318]">{error}</p>}
            {notice && <p role="status" className="bg-[#e2f2f1] px-3.5 py-2 font-medium text-[#0d5c59]">{notice}</p>}
          </div>
        )}

        {view === 'browse' ? (
          <>
            {/* 상단 범위·사용기록 탭 (로그인 시) */}
            {isAuthenticated && (
              <div
                role="tablist"
                aria-label="주석 목록 보기"
                className="flex flex-wrap items-center gap-1 border-b border-[#b9d9d7] bg-[#f3f8f7] px-3.5 pt-2"
              >
                {(
                  [
                    ['personal', `내 주석${!loading ? ` (${tabCounts.personal})` : ''}`],
                    ['shared', `공용 주석${!loading ? ` (${tabCounts.shared})` : ''}`],
                    ['recent', `최근 사용${!loading ? ` (${tabCounts.used})` : ''}`],
                    ['popular', `자주 사용${!loading ? ` (${tabCounts.used})` : ''}`],
                  ] as const
                ).map(([tabKey, tabLabel]) => {
                  const selected = effectiveTab === tabKey;
                  return (
                    <button
                      key={tabKey}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => handleTabChange(tabKey)}
                      className={`-mb-px rounded-t-[3px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-[#b9d9d7] border-b-white bg-white text-[#0d5c59]'
                          : 'border-transparent bg-transparent text-[#4b6086] hover:bg-[#e8f2f0] hover:text-[#17365d]'
                      }`}
                    >
                      {tabLabel}
                    </button>
                  );
                })}
              </div>
            )}

            {/* 검색 · 필터 바 */}
            <div className="space-y-2 border-b border-[#dce2e8] bg-white px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="search"
                  aria-label="주석 검색"
                  placeholder="제목, 본문, 판례번호, 태그 검색..."
                  value={q}
                  onChange={event => handleQueryChange(event.currentTarget.value)}
                  className={`${controlClass} min-w-[200px] flex-1`}
                />
                {(effectiveTab === 'personal' || effectiveTab === 'shared') && (
                  <select
                    aria-label="주석 정렬"
                    value={sort}
                    onChange={event => handleSortChange(event.currentTarget.value as FootnoteSort)}
                    className={`${controlClass} font-medium`}
                  >
                    <option value="popular">자주 사용 순</option>
                    <option value="recent">최근 사용 순</option>
                    <option value="latest">최신 등록·수정 순</option>
                  </select>
                )}
                <button
                  type="button"
                  disabled={!hasActiveFilter}
                  onClick={handleResetFilters}
                  className={secondaryBtnClass}
                >
                  초기화
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="주석 분류 필터">
                <button
                  type="button"
                  aria-pressed={categoryFilter === ''}
                  onClick={() => handleCategoryChange('')}
                  className={`inline-flex h-[26px] items-center rounded-[3px] border px-2.5 text-xs font-medium ${
                    categoryFilter === ''
                      ? 'border-[#137975] bg-[#137975] text-white'
                      : 'border-[#cdd6e0] bg-white text-[#17365d] hover:border-[#137975] hover:bg-[#eef7f7]'
                  }`}
                >
                  전체{!loading ? ` (${tabBaseItems.length})` : ''}
                </button>
                {FOOTNOTE_CATEGORIES.map(category => (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={categoryFilter === category}
                    onClick={() => handleCategoryChange(category)}
                    className={`inline-flex h-[26px] items-center rounded-[3px] border px-2.5 text-xs font-medium ${
                      categoryFilter === category
                        ? 'border-[#137975] bg-[#137975] text-white'
                        : 'border-[#cdd6e0] bg-white text-[#17365d] hover:border-[#137975] hover:bg-[#eef7f7]'
                    }`}
                  >
                    {category}{!loading ? ` (${categoryCounts.get(category) ?? 0})` : ''}
                  </button>
                ))}
              </div>
            </div>

            {/* 목록 */}
            <div className="flex-1 space-y-2 overflow-y-auto bg-[#f6f8fa] p-3.5">
              {loading ? (
                <p className="py-8 text-center text-sm text-[#4b6086]">주석 라이브러리를 불러오는 중...</p>
              ) : filteredItems.length === 0 ? (
                <div className="space-y-2.5 rounded-[3px] border border-dashed border-[#bdc6d0] bg-white p-6 text-center text-[13px] text-[#17365d]">
                  {isFiltered ? (
                    <>
                      <p>조건에 맞는 저장된 주석이 없습니다.</p>
                      <div className="flex justify-center">
                        <button type="button" onClick={handleResetFilters} className={secondaryBtnClass}>
                          필터 초기화
                        </button>
                      </div>
                    </>
                  ) : effectiveTab === 'personal' ? (
                    <>
                      <p>아직 저장된 내 주석이 없습니다.</p>
                      <p className="text-xs text-[#4b6086]">
                        공용 주석을 내 주석으로 복사해 수정하거나 새 주석을 직접 등록할 수 있습니다.
                      </p>
                      <div className="flex flex-wrap justify-center gap-2 pt-0.5">
                        <button type="button" onClick={() => handleTabChange('shared')} className={secondaryBtnClass}>
                          공용 주석 둘러보기
                        </button>
                        <button type="button" onClick={openCreateForm} className={primaryBtnClass}>
                          + 새 주석 등록
                        </button>
                      </div>
                    </>
                  ) : effectiveTab === 'recent' || effectiveTab === 'popular' ? (
                    <>
                      <p>아직 사용한 주석이 없습니다.</p>
                      <p className="text-xs text-[#4b6086]">
                        내 주석이나 공용 주석에서 ‘+ 추가’를 누르면 여기에 자동으로 모입니다.
                      </p>
                      <div className="flex justify-center pt-0.5">
                        <button type="button" onClick={() => handleTabChange('shared')} className={secondaryBtnClass}>
                          공용 주석 둘러보기
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p>조건에 맞는 저장된 주석이 없습니다.</p>
                      <p className="text-xs text-[#4b6086]">
                        {isAuthenticated
                          ? '상단의 ‘+ 새 주석 등록’ 버튼이나 계산서 주석 입력란의 ‘라이브러리 추가’로 축적할 수 있습니다.'
                          : '로그인하면 개인 주석을 등록·관리하고 계산서 주석 입력란의 ‘라이브러리 추가’로 축적할 수 있습니다.'}
                      </p>
                    </>
                  )}
                </div>
              ) : (
                <>
                {visibleItems.map(item => {
                  const insertText = formatFootnoteInsertText(item);
                  const alreadyInserted =
                    normalizedExisting.has(insertText) || normalizedExisting.has(item.content.trim());
                  const delta = localUseDelta[item.id] ?? 0;
                  const displayUseCount = isAuthenticated
                    ? (item.myUseCount ?? 0) + delta
                    : item.useCount + delta;
                  return (
                    <article
                      key={item.id}
                      className="space-y-1.5 rounded-[3px] border border-[#dce2e8] bg-white px-3 py-2.5 hover:border-[#99cdc9]"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-[2px] border px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
                                item.scope === 'shared'
                                  ? 'border-[#99cdc9] bg-[#e2f2f1] text-[#0d5c59]'
                                  : 'border-[#cbd5e1] bg-[#f1f5f9] text-[#334155]'
                              }`}
                            >
                              {item.scope === 'shared' ? '공용' : '내 주석'}
                            </span>
                            <span className="rounded-[2px] border border-[#dce2e8] bg-[#f8fafc] px-1.5 py-0.5 text-[11px] font-semibold leading-none text-[#4b6086]">
                              {item.category}
                            </span>
                            <h4 className="text-[13px] font-bold text-[#17365d]">{item.title}</h4>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <span className="text-[11px] tabular-nums text-[#536377]">
                            {isAuthenticated ? `내 사용 ${displayUseCount}회` : `사용 ${displayUseCount}회`}
                          </span>
                          {isAuthenticated && item.scope === 'shared' && (
                            <button
                              type="button"
                              onClick={() => openCopyToPersonalForm(item)}
                              className="inline-flex h-[26px] items-center rounded-[3px] border border-[#bdc6d0] bg-white px-2 text-xs font-medium text-[#17365d] hover:border-[#137975] hover:bg-[#eef7f7]"
                            >
                              내 주석으로 복사
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={alreadyInserted || !canInsertMore}
                            onClick={() => handleInsert(item)}
                            className="inline-flex h-[26px] items-center rounded-[3px] border border-[#137975] bg-[#137975] px-2.5 text-xs font-semibold text-white hover:bg-[#0d605e] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#cbd5e1]"
                          >
                            {alreadyInserted ? '✓ 추가됨' : !canInsertMore ? '한도 초과' : '+ 추가'}
                          </button>
                        </div>
                      </div>

                      <p className="whitespace-pre-wrap break-words rounded-[2px] border border-[#e7edf2] bg-[#f8fafc] px-2.5 py-1.5 text-xs leading-relaxed text-[#17365d]">
                        {item.content}
                      </p>

                      {(item.tags.length > 0 || item.sourceRef || item.canEdit) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4b6086]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.tags.map(tag => (
                              <span key={tag} className="rounded-[2px] border border-[#dce2e8] bg-white px-1.5 py-0.5 text-[11px] text-[#4b6086]">
                                #{tag}
                              </span>
                            ))}
                            {item.sourceRef && (
                              <span className="text-[11px] text-[#536377]">근거: {item.sourceRef}</span>
                            )}
                          </div>
                          {item.canEdit && (
                            <div className="flex items-center gap-2 font-medium">
                              <button
                                type="button"
                                onClick={() => openEditForm(item)}
                                className="text-[#137975] hover:underline"
                              >
                                수정
                              </button>
                              {confirmDeleteId === item.id ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleDelete(item.id)}
                                    className="text-[#b42318] hover:underline"
                                  >
                                    삭제 확인
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="text-[#536377] hover:underline"
                                  >
                                    취소
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  className="text-[#536377] hover:text-[#b42318] hover:underline"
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
                      className={secondaryBtnClass}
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
          <form onSubmit={handleSubmit} className="flex-1 space-y-3 overflow-y-auto bg-white p-3.5 sm:p-4">
            <h4 className="border-b border-[#4b6086] pb-1.5 text-[14px] font-bold text-[#17365d]">
              {formOrigin === 'edit'
                ? '라이브러리 주석 수정'
                : formOrigin === 'copy'
                  ? '공용 주석을 내 주석으로 복사'
                  : '새 라이브러리 주석 등록'}
            </h4>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-[#17365d] sm:col-span-2">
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
                  className={`${controlClass} mt-1 block w-full font-normal`}
                />
              </label>

              <label className="block text-xs font-semibold text-[#17365d]">
                분류
                <select
                  value={form.category}
                  onChange={event => {
                    const category = event.currentTarget.value as FootnoteCategory;
                    setForm(prev => ({ ...prev, category }));
                  }}
                  className={`${controlClass} mt-1 block w-full font-normal`}
                >
                  {FOOTNOTE_CATEGORIES.map(category => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
              </label>

              {canManageShared && (
                <label className="block text-xs font-semibold text-[#17365d]">
                  공유 범위
                  <select
                    value={form.scope}
                    onChange={event => {
                      const scope = event.currentTarget.value as FootnoteScope;
                      scopeTouchedRef.current = true;
                      setForm(prev => ({ ...prev, scope }));
                    }}
                    className={`${controlClass} mt-1 block w-full font-normal`}
                  >
                    <option value="shared">전체 공용 주석</option>
                    <option value="personal">내 주석</option>
                  </select>
                </label>
              )}

              <label className="block text-xs font-semibold text-[#17365d]">
                태그 (쉼표로 구분)
                <input
                  type="text"
                  placeholder="예: 2021마7326, 예비적청구, 흡수"
                  value={form.tagsText}
                  onChange={event => {
                    const tagsText = event.currentTarget.value;
                    setForm(prev => ({ ...prev, tagsText }));
                  }}
                  className={`${controlClass} mt-1 block w-full font-normal`}
                />
              </label>

              <label className="block text-xs font-semibold text-[#17365d]">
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
                  className={`${controlClass} mt-1 block w-full font-normal`}
                />
              </label>
            </div>

            <label className="block text-xs font-semibold text-[#17365d]">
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
                className="mt-1 block w-full rounded-[2px] border border-[#bdc6d0] bg-white p-2.5 text-[13px] font-normal leading-relaxed text-[#17365d] focus-visible:outline-2 focus-visible:outline-[#137975] focus-visible:outline-offset-0"
              />
            </label>

            {form.editingId === null && (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#17365d]">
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
                  className="accent-[#137975]"
                />
                저장 후 이 사건 주석에도 바로 추가
              </label>
            )}

            <div className="flex flex-wrap justify-end gap-1.5 border-t border-[#dce2e8] pt-3">
              <button
                type="button"
                onClick={() => { setError(''); setView('browse'); }}
                className={secondaryBtnClass}
              >
                취소
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`${primaryBtnClass} px-4`}
              >
                {saving ? '저장 중...' : form.editingId !== null ? '수정 저장' : '라이브러리에 저장'}
              </button>
            </div>
          </form>
        )}

        {/* 푸터 */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#b9d9d7] bg-[#e5f2f1] px-3.5 py-2 text-xs text-[#17365d]">
          {view === 'browse' ? (
            <>
              <span aria-live="polite" className="tabular-nums">
                {loading ? (
                  '불러오는 중...'
                ) : isFiltered ? (
                  <><b>{filteredItems.length}건</b> (전체 {allItems.length}건)</>
                ) : (
                  <b>{allItems.length}건</b>
                )}
              </span>
              <span className="text-[#36516d]">
                {isAuthenticated
                  ? '자주 쓰는 계산서 주석을 저장·검색해 현재 사건에 바로 추가할 수 있습니다.'
                  : '공용 주석을 검색해 추가할 수 있으며, 개인 주석 등록·관리는 로그인 후 이용할 수 있습니다.'}
              </span>
            </>
          ) : (
            <span className="text-[#36516d]">Esc 키를 누르거나 ‘목록으로’를 클릭하면 목록으로 돌아갑니다.</span>
          )}
        </footer>
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(dialog, document.body) : dialog;
}
