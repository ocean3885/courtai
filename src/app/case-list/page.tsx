'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/auth/AuthProvider';
import { MainLayout } from '@/components/layout';

type WorkCategory = 'all' | 'rehab' | 'litigation' | 'auction';
type SortOrder = 'updated_desc' | 'updated_asc' | 'title_asc';

interface CaseDocument {
    id: number;
    title: string;
    created_at: string;
}

interface CreditorCase {
    id: number;
    title: string;
    created_at: string;
    updated_at: string;
    documents: CaseDocument[];
}

interface LitigationCase {
    id: number;
    title: string;
    court: string | null;
    case_number: string | null;
    application_date: string | null;
    created_at: string;
    updated_at: string;
}

interface AuctionCase {
    id: number;
    title: string;
    court: string | null;
    case_number: string | null;
    updated_at: string;
}

interface WorkItem {
    key: string;
    category: Exclude<WorkCategory, 'all'>;
    id: number;
    title: string;
    subtitle: string;
    updatedAt: string;
    createdAt?: string;
    openHref: string;
    openLabel: string;
    documents?: CaseDocument[];
}

const CATEGORY_TABS: { key: WorkCategory; label: string }[] = [
    { key: 'all', label: '전체' },
    { key: 'rehab', label: '개인회생' },
    { key: 'litigation', label: '소송비용액확정' },
    { key: 'auction', label: '경매배당' },
];

const CATEGORY_META: Record<Exclude<WorkCategory, 'all'>, { label: string; badgeClass: string; deleteUrl: (id: number) => string }> = {
    rehab: {
        label: '개인회생',
        badgeClass: 'border-[#b9d9d7] bg-[#e2f2f1] text-[#0d5c59]',
        deleteUrl: (id) => `/api/creditors/${id}`,
    },
    litigation: {
        label: '소송비용액확정',
        badgeClass: 'border-[#cbd5e1] bg-[#eef2f6] text-[#17365d]',
        deleteUrl: (id) => `/api/litigation-costs/${id}`,
    },
    auction: {
        label: '경매배당',
        badgeClass: 'border-[#d6d3d1] bg-[#f5f5f4] text-[#44403c]',
        deleteUrl: (id) => `/api/auction-distributions/${id}`,
    },
};

function CaseListContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const urlQuery = searchParams.get('q') || '';
    const { user } = useAuth();

    const [rehabCases, setRehabCases] = useState<CreditorCase[]>([]);
    const [litigationCases, setLitigationCases] = useState<LitigationCase[]>([]);
    const [auctionCases, setAuctionCases] = useState<AuctionCase[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [partialWarning, setPartialWarning] = useState('');
    const [deletingKey, setDeletingKey] = useState<string | null>(null);

    const [category, setCategory] = useState<WorkCategory>('all');
    const [searchInput, setSearchInput] = useState(urlQuery);
    const [sortOrder, setSortOrder] = useState<SortOrder>('updated_desc');
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 10;

    // Sync input when navigating from Header search bar
    useEffect(() => {
        setSearchInput(urlQuery);
        setCurrentPage(1);
    }, [urlQuery]);

    const fetchAllWork = useCallback(async () => {
        if (!user) return;
        setIsLoading(true);
        setError('');
        setPartialWarning('');

        try {
            const [rehabRes, litRes, aucRes] = await Promise.allSettled([
                fetch('/api/creditors'),
                fetch('/api/litigation-costs'),
                fetch('/api/auction-distributions'),
            ]);

            const failed: string[] = [];

            if (rehabRes.status === 'fulfilled' && rehabRes.value.ok) {
                const data = await rehabRes.value.json();
                setRehabCases(Array.isArray(data) ? data : []);
            } else {
                setRehabCases([]);
                failed.push('개인회생');
            }

            if (litRes.status === 'fulfilled' && litRes.value.ok) {
                const data = await litRes.value.json();
                setLitigationCases(Array.isArray(data) ? data : []);
            } else {
                setLitigationCases([]);
                failed.push('소송비용액확정');
            }

            if (aucRes.status === 'fulfilled' && aucRes.value.ok) {
                const data = await aucRes.value.json();
                setAuctionCases(Array.isArray(data) ? data : []);
            } else {
                setAuctionCases([]);
                failed.push('경매배당');
            }

            if (failed.length === 3) {
                setError('작업 목록을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
            } else if (failed.length > 0) {
                setPartialWarning(`일부 서비스(${failed.join(', ')}) 목록을 불러오지 못했습니다.`);
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : '서버와 통신하지 못했습니다.');
        } finally {
            setIsLoading(false);
        }
    }, [user]);

    useEffect(() => {
        if (user) {
            void fetchAllWork();
        }
    }, [user, fetchAllWork]);

    const allItems = useMemo<WorkItem[]>(() => {
        const rehab: WorkItem[] = rehabCases.map((c) => ({
            key: `rehab-${c.id}`,
            category: 'rehab',
            id: c.id,
            title: c.title,
            subtitle: '',
            updatedAt: c.updated_at,
            createdAt: c.created_at,
            openHref: `/case-input?id=${c.id}`,
            openLabel: '수정',
            documents: c.documents || [],
        }));

        const litigation: WorkItem[] = litigationCases.map((c) => ({
            key: `litigation-${c.id}`,
            category: 'litigation',
            id: c.id,
            title: c.title,
            subtitle: [c.court, c.case_number].filter(Boolean).join(' · '),
            updatedAt: c.updated_at,
            createdAt: c.created_at,
            openHref: `/litigation-costs?id=${c.id}`,
            openLabel: '열기',
        }));

        const auction: WorkItem[] = auctionCases.map((c) => ({
            key: `auction-${c.id}`,
            category: 'auction',
            id: c.id,
            title: c.title,
            subtitle: [c.court, c.case_number].filter(Boolean).join(' · '),
            updatedAt: c.updated_at,
            openHref: '/auction-distribution',
            openLabel: '열기',
        }));

        return [...rehab, ...litigation, ...auction];
    }, [rehabCases, litigationCases, auctionCases]);

    const categoryCounts = useMemo(() => ({
        all: allItems.length,
        rehab: rehabCases.length,
        litigation: litigationCases.length,
        auction: auctionCases.length,
    }), [allItems.length, rehabCases.length, litigationCases.length, auctionCases.length]);

    const normalizedQuery = searchInput.trim().toLowerCase();

    const filteredItems = useMemo(() => {
        const base = allItems.filter((item) => {
            if (category !== 'all' && item.category !== category) return false;
            if (!normalizedQuery) return true;
            return (
                item.title.toLowerCase().includes(normalizedQuery) ||
                item.subtitle.toLowerCase().includes(normalizedQuery)
            );
        });

        return [...base].sort((a, b) => {
            if (sortOrder === 'title_asc') return a.title.localeCompare(b.title, 'ko');
            const timeA = new Date(a.updatedAt).getTime() || 0;
            const timeB = new Date(b.updatedAt).getTime() || 0;
            return sortOrder === 'updated_asc' ? timeA - timeB : timeB - timeA;
        });
    }, [allItems, category, normalizedQuery, sortOrder]);

    const totalPages = Math.ceil(filteredItems.length / itemsPerPage);
    const page = Math.min(currentPage, Math.max(1, totalPages));
    const currentItems = filteredItems.slice((page - 1) * itemsPerPage, page * itemsPerPage);

    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        setCurrentPage(1);
        const trimmed = searchInput.trim();
        router.replace(trimmed ? `/case-list?q=${encodeURIComponent(trimmed)}` : '/case-list');
    };

    const handleClearSearch = () => {
        setSearchInput('');
        setCurrentPage(1);
        router.replace('/case-list');
    };

    const handleDeleteItem = async (item: WorkItem) => {
        const confirmMsg =
            item.category === 'rehab'
                ? '정말 삭제하시겠습니까? 연결된 모든 문서도 함께 삭제됩니다.'
                : '정말 삭제하시겠습니까?';
        if (!confirm(confirmMsg)) return;

        setDeletingKey(item.key);
        setError('');
        setNotice('');

        try {
            const res = await fetch(CATEGORY_META[item.category].deleteUrl(item.id), { method: 'DELETE' });
            if (res.ok) {
                setNotice(`'${item.title}' 항목을 삭제했습니다.`);
                await fetchAllWork();
            } else {
                const data = await res.json().catch(() => null);
                setError(data?.error || '삭제에 실패했습니다.');
            }
        } catch {
            setError('삭제 중 오류가 발생했습니다.');
        } finally {
            setDeletingKey(null);
        }
    };

    const handleDeleteDocument = async (docId: number, docTitle: string) => {
        if (!confirm('이 문서를 삭제하시겠습니까?')) return;

        const key = `doc-${docId}`;
        setDeletingKey(key);
        setError('');
        setNotice('');

        try {
            const res = await fetch(`/api/documents/${docId}`, { method: 'DELETE' });
            if (res.ok) {
                setNotice(`문서 '${docTitle}'을 삭제했습니다.`);
                await fetchAllWork();
            } else {
                const data = await res.json().catch(() => null);
                setError(data?.error || '문서 삭제에 실패했습니다.');
            }
        } catch {
            setError('문서 삭제 중 오류가 발생했습니다.');
        } finally {
            setDeletingKey(null);
        }
    };

    if (!user) {
        return (
            <MainLayout wide>
                <div className="case-workspace w-full max-w-5xl space-y-4 px-4 py-5 text-[#17365d] md:px-7">
                    <div className="border-b border-[#dce2e8] pb-3">
                        <h1 className="border-l-4 border-[#137975] pl-2.5 text-xl font-bold text-[#17365d]">최근 작업</h1>
                        <p className="mt-1 text-[13px] text-[#4b6086]">저장한 개인회생·소송비용액확정·경매배당 작업을 한곳에서 관리합니다.</p>
                    </div>
                    <div className="rounded-[4px] border border-[#dce2e8] border-t-2 border-t-[#137975] bg-white px-5 py-12 text-center">
                        <h2 className="text-base font-bold text-[#17365d]">로그인 후 확인할 수 있습니다</h2>
                        <p className="mt-1.5 text-[13.5px] text-[#4b6086]">
                            저장된 사건과 생성된 문서는 계정별로 안전하게 보관됩니다.
                        </p>
                        <div className="mt-5 flex flex-wrap justify-center gap-2">
                            <Link
                                href="/auth/login"
                                className="inline-flex items-center rounded-[3px] bg-[#137975] px-4 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e]"
                            >
                                로그인
                            </Link>
                            <Link
                                href="/auth/signup"
                                className="inline-flex items-center rounded-[3px] border border-[#bdc6d0] bg-white px-4 py-1.5 text-[13px] font-semibold text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#e2f2f1]/60"
                            >
                                회원가입
                            </Link>
                        </div>
                    </div>
                </div>
            </MainLayout>
        );
    }

    if (isLoading) {
        return (
            <MainLayout wide>
                <div className="flex items-center justify-center py-20">
                    <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-[#137975]"></div>
                </div>
            </MainLayout>
        );
    }

    return (
        <MainLayout wide>
            <div className="case-workspace w-full max-w-5xl space-y-4 px-4 py-5 text-[#17365d] md:px-7">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dce2e8] pb-3">
                    <div>
                        <h1 className="border-l-4 border-[#137975] pl-2.5 text-xl font-bold text-[#17365d]">최근 작업</h1>
                        <p className="mt-1 text-[13px] text-[#4b6086]">저장된 개인회생·소송비용액확정·경매배당 자료를 한곳에서 확인하고 관리합니다.</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        <Link
                            href="/case-input"
                            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[3px] bg-[#137975] px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e]"
                        >
                            + 개인회생
                        </Link>
                        <Link
                            href="/litigation-costs"
                            className="inline-flex shrink-0 items-center whitespace-nowrap rounded-[3px] border border-[#bdc6d0] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#e2f2f1]/60"
                        >
                            소송비용
                        </Link>
                        <Link
                            href="/auction-distribution"
                            className="inline-flex shrink-0 items-center whitespace-nowrap rounded-[3px] border border-[#bdc6d0] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#e2f2f1]/60"
                        >
                            경매배당
                        </Link>
                    </div>
                </div>

                {/* 서비스 필터 탭 */}
                <div className="flex flex-wrap items-end gap-1 border-b border-[#dce2e8]" role="tablist" aria-label="서비스별 작업 필터">
                    {CATEGORY_TABS.map((tab) => {
                        const active = category === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                onClick={() => {
                                    setCategory(tab.key);
                                    setCurrentPage(1);
                                }}
                                className={`whitespace-nowrap rounded-t-[3px]! rounded-b-none! border px-3.5 py-1.5 text-[13px] transition-colors ${active
                                    ? '-mb-px border-[#4b6086] border-b-white bg-white font-bold text-[#17365d] shadow-[inset_0_2px_0_0_#137975]'
                                    : 'border-[#dce2e8] border-b-transparent bg-[#edf1f5] font-normal text-[#4b6086] hover:bg-white hover:text-[#17365d]'
                                    }`}
                            >
                                {tab.label} ({categoryCounts[tab.key]})
                            </button>
                        );
                    })}
                </div>

                {/* 검색 + 정렬 */}
                <div className="flex flex-wrap items-center gap-2">
                    <form onSubmit={handleSearchSubmit} role="search" className="flex min-w-[220px] flex-1 gap-1.5">
                        <label htmlFor="case-list-query" className="sr-only">작업 제목 검색</label>
                        <input
                            id="case-list-query"
                            name="q"
                            type="search"
                            value={searchInput}
                            onChange={(e) => {
                                setSearchInput(e.target.value);
                                setCurrentPage(1);
                            }}
                            placeholder="제목 또는 사건번호로 검색"
                            className="min-w-0 flex-1 rounded-[3px] border border-[#bdc6d0] bg-white px-3 text-sm text-[#17365d] outline-none transition placeholder:text-slate-400 focus:border-[#137975] focus:ring-2 focus:ring-[#e2f2f1]"
                        />
                        <button
                            type="submit"
                            className="shrink-0 rounded-[3px] bg-[#137975] px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e]"
                        >
                            검색
                        </button>
                        {(searchInput || urlQuery) && (
                            <button
                                type="button"
                                onClick={handleClearSearch}
                                className="shrink-0 rounded-[3px] border border-[#bdc6d0] bg-white px-3 text-[13px] font-medium text-[#4b6086] transition-colors hover:border-[#137975] hover:text-[#17365d]"
                            >
                                초기화
                            </button>
                        )}
                    </form>

                    <label className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[#4b6086]">
                        <span>정렬</span>
                        <select
                            value={sortOrder}
                            onChange={(e) => {
                                setSortOrder(e.target.value as SortOrder);
                                setCurrentPage(1);
                            }}
                            className="rounded-[3px] border border-[#bdc6d0] bg-white px-2 text-[13px] font-normal text-[#17365d] outline-none focus:border-[#137975]"
                        >
                            <option value="updated_desc">최근 수정순</option>
                            <option value="updated_asc">오래된 순</option>
                            <option value="title_asc">제목순</option>
                        </select>
                    </label>
                </div>

                {/* 검색 요약 및 알림 */}
                {normalizedQuery && (
                    <p className="text-[13px] text-[#4b6086]" aria-live="polite">
                        ‘<strong className="font-semibold text-[#17365d]">{searchInput.trim()}</strong>’ 검색 결과{' '}
                        <strong className="font-semibold text-[#0d5c59] tabular-nums">{filteredItems.length}건</strong>
                    </p>
                )}

                {partialWarning && (
                    <div role="status" className="rounded-[4px] border border-amber-300 bg-amber-50 px-3.5 py-2 text-[13px] text-amber-900">
                        {partialWarning}
                    </div>
                )}

                {notice && (
                    <div role="status" className="rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1] px-3.5 py-2 text-[13px] text-[#0d5c59]">
                        {notice}
                    </div>
                )}

                {error && (
                    <div role="alert" className="rounded-[4px] border border-red-300 bg-[#fff6f5] px-4 py-3 text-[13.5px] text-[#b42318]">
                        {error}
                        <button type="button" onClick={() => void fetchAllWork()} className="ml-3 font-semibold underline">
                            다시 시도
                        </button>
                    </div>
                )}

                {!error && filteredItems.length === 0 ? (
                    <div className="rounded-[4px] border border-[#dce2e8] bg-white py-14 text-center">
                        <h3 className="text-sm font-bold text-[#17365d]">
                            {normalizedQuery ? '검색 결과가 없습니다' : '저장된 작업이 없습니다'}
                        </h3>
                        <p className="mt-1 text-[13px] text-[#4b6086]">
                            {normalizedQuery
                                ? '다른 검색어를 입력하거나 검색을 초기화해 보세요.'
                                : '상단 버튼에서 새 작업을 시작해 저장할 수 있습니다.'}
                        </p>
                        {normalizedQuery && (
                            <button
                                type="button"
                                onClick={handleClearSearch}
                                className="mt-4 rounded-[3px] border border-[#bdc6d0] bg-white px-4 py-1.5 text-[13px] font-semibold text-[#17365d] hover:border-[#137975] hover:bg-[#e2f2f1]/60"
                            >
                                검색 초기화
                            </button>
                        )}
                    </div>
                ) : (
                    <>
                        <div className="space-y-2.5">
                            {currentItems.map((item) => {
                                const meta = CATEGORY_META[item.category];
                                const hasDocuments = Boolean(item.documents && item.documents.length > 0);
                                const isDeleting = deletingKey === item.key;

                                return (
                                    <div key={item.key} className="overflow-hidden rounded-[4px] border border-[#dce2e8] border-t-2 border-t-[#4b6086] bg-white">
                                        <div className="border-b border-[#dce2e8] bg-[#f4f6f8] px-4 py-2.5">
                                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                                                        <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-[3px] border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}>
                                                            {meta.label}
                                                        </span>
                                                        <Link
                                                            href={item.openHref}
                                                            className="break-words text-[15px] font-bold text-[#17365d] hover:text-[#137975] hover:underline"
                                                        >
                                                            {item.title}
                                                        </Link>
                                                        {hasDocuments && (
                                                            <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-[3px] border border-[#b9d9d7] bg-[#e2f2f1] px-1.5 py-0.5 text-[11px] font-semibold text-[#0d5c59]">
                                                                문서 {item.documents!.length}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#4b6086]">
                                                        {item.subtitle && <span>{item.subtitle}</span>}
                                                        {item.createdAt && (
                                                            <span>생성: {new Date(item.createdAt).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}</span>
                                                        )}
                                                        <span>수정: {new Date(item.updatedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</span>
                                                    </div>
                                                </div>
                                                <div className="flex shrink-0 items-center justify-end gap-1.5 sm:ml-4">
                                                    <Link
                                                        href={item.openHref}
                                                        className="inline-flex h-[29px] items-center whitespace-nowrap rounded-[3px] bg-[#137975] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e]"
                                                    >
                                                        {item.openLabel}
                                                    </Link>
                                                    <button
                                                        type="button"
                                                        disabled={isDeleting}
                                                        onClick={() => void handleDeleteItem(item)}
                                                        className="inline-flex items-center justify-center rounded-[3px] border border-[#dce2e8] bg-white px-2 text-[#4b6086] transition-colors hover:border-[#b42318]/40 hover:bg-[#fff6f5] hover:text-[#b42318] disabled:cursor-not-allowed disabled:opacity-40"
                                                        title="삭제"
                                                        aria-label={`${item.title} 삭제`}
                                                    >
                                                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                        </svg>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>

                                        {item.category === 'rehab' && hasDocuments && (
                                            <div className="px-4 py-2.5">
                                                <h4 className="mb-1.5 text-xs font-semibold text-[#4b6086]">생성된 문서</h4>
                                                <div className="space-y-1.5">
                                                    {item.documents!.map((doc) => {
                                                        const isDocDeleting = deletingKey === `doc-${doc.id}`;
                                                        return (
                                                            <div
                                                                key={doc.id}
                                                                className="flex flex-col gap-2 rounded-[3px] border border-[#dce2e8] bg-[#fcfdfe] px-3 py-2 transition-colors hover:border-[#137975] hover:bg-[#f0f8f8] sm:flex-row sm:items-center sm:justify-between"
                                                            >
                                                                <div className="min-w-0 flex-1">
                                                                    <p className="break-words text-[13.5px] font-medium text-[#17365d]">{doc.title}</p>
                                                                    <p className="text-xs text-[#4b6086]">
                                                                        {new Date(doc.created_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}
                                                                    </p>
                                                                </div>
                                                                <div className="flex justify-end gap-1.5">
                                                                    <Link
                                                                        href={`/documents/${doc.id}`}
                                                                        className="inline-flex h-[29px] shrink-0 items-center whitespace-nowrap rounded-[3px] border border-[#137975] bg-[#e2f2f1] px-3 text-[13px] font-semibold text-[#0d5c59] transition-colors hover:bg-[#d2eae8]"
                                                                    >
                                                                        보기
                                                                    </Link>
                                                                    <button
                                                                        type="button"
                                                                        disabled={isDocDeleting}
                                                                        onClick={() => void handleDeleteDocument(doc.id, doc.title)}
                                                                        className="inline-flex shrink-0 items-center justify-center rounded-[3px] border border-[#dce2e8] bg-white px-2 text-[#4b6086] transition-colors hover:border-[#b42318]/40 hover:bg-[#fff6f5] hover:text-[#b42318] disabled:cursor-not-allowed disabled:opacity-40"
                                                                        title="문서 삭제"
                                                                        aria-label={`${doc.title} 삭제`}
                                                                    >
                                                                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                                        </svg>
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        {/* 페이지네이션 */}
                        {totalPages > 1 && (
                            <div className="mt-4 flex items-center justify-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setCurrentPage(Math.max(1, page - 1))}
                                    disabled={page === 1}
                                    className={`rounded-[3px] px-3 text-[13px] font-medium ${page === 1
                                        ? 'cursor-not-allowed border border-[#dce2e8] bg-[#f3f5f7] text-[#94a3b8]'
                                        : 'border border-[#bdc6d0] bg-white text-[#17365d] hover:border-[#137975] hover:bg-[#e2f2f1]/60'
                                        }`}
                                >
                                    이전
                                </button>

                                {Array.from({ length: totalPages }, (_, i) => i + 1).map(pageNum => (
                                    <button
                                        type="button"
                                        key={pageNum}
                                        onClick={() => setCurrentPage(pageNum)}
                                        className={`min-w-8 rounded-[3px] px-2.5 text-[13px] font-semibold ${pageNum === page
                                            ? 'border border-[#137975] bg-[#137975] text-white'
                                            : 'border border-[#bdc6d0] bg-white text-[#17365d] hover:border-[#137975] hover:bg-[#e2f2f1]/60'
                                            }`}
                                    >
                                        {pageNum}
                                    </button>
                                ))}

                                <button
                                    type="button"
                                    onClick={() => setCurrentPage(Math.min(totalPages, page + 1))}
                                    disabled={page === totalPages}
                                    className={`rounded-[3px] px-3 text-[13px] font-medium ${page === totalPages
                                        ? 'cursor-not-allowed border border-[#dce2e8] bg-[#f3f5f7] text-[#94a3b8]'
                                        : 'border border-[#bdc6d0] bg-white text-[#17365d] hover:border-[#137975] hover:bg-[#e2f2f1]/60'
                                        }`}
                                >
                                    다음
                                </button>
                            </div>
                        )}
                    </>
                )}
            </div>
        </MainLayout>
    );
}

export default function CaseListPage() {
    return (
        <Suspense fallback={<p role="status" className="p-5 text-sm text-[#4b6086]">불러오는 중입니다.</p>}>
            <CaseListContent />
        </Suspense>
    );
}
