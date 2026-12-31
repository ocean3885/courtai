'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { validateCase } from '@/lib/case-validation';
import { calculatePresentValue, calculateRepayment } from '@/lib/repayment-calculator';
import { MainLayout } from '@/components/layout';
import { useAuth } from '@/components/auth/AuthProvider';
import { DebtorInfoForm } from './components/DebtorInfoForm';
import { CreditorInfoForm } from './components/CreditorInfoForm';
import { PlanInfoForm } from './components/PlanInfoForm';
import { CaseExamplePicker } from './components/CaseExamplePicker';
import {
    applyCreditorFieldUpdate,
    formatCurrency,
    isValidBirthDate,
    matchesSavedListSearch,
    removeSubrogatedFromCreditor,
} from './utils';
import type {
    DebtorInfo,
    SubrogatedCreditor,
    SecuredCreditorData,
    Creditor,
    SavedList,
    SavedListSummary,
    RepaymentPlan
} from './types';
import {
    caseExamples,
    findCaseExamplePlaceholderWarnings,
    summarizeCaseMetrics,
    type CaseInputExample,
} from './examples';

const createInitialDebtorInfo = (): DebtorInfo => ({
    name: '',
    birthDate: '',
    address: '',
    phone: '',
    court: '',
});

const createInitialRepaymentPlan = (): RepaymentPlan => ({
    repaymentPeriod: {
        startDate: '',
        endDate: '',
        months: 36,
    },
    incomeType: 'wage',
    companyName: '',
    monthlyAverageIncome: 0,
    monthlyAverageLivingCost: 0,
    monthlyAverageAvailableIncome: 0,
    monthlyTrusteeFee: 0,
    otherEstateClaims: 0,
    monthlyActualAvailableIncome: 0,
    repaymentCount: 36,
    totalActualAvailableIncome: 0,
    liquidationValue: 0,
    seizedReservesStatus: 'no',
    seizedReservesAmount: 0,
    trusteeFee: {
        preConfirmation: 0,
        postConfirmationRate: 0,
    },
    dependentsCount: 1,
    standardMedianIncome: 0,
    adjustedLivingCost: 0,
    createDate: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }),
});

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const serializeCaseSnapshot = (value: {
    title: string;
    debtorInfo: DebtorInfo;
    creditors: Creditor[];
    repaymentPlan: RepaymentPlan;
}) => JSON.stringify(value);

function CreditorListContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const caseId = searchParams.get('id');
    const exampleId = searchParams.get('example');
    const loadTemp = searchParams.get('load_temp');
    const matchedExample = exampleId ? caseExamples.find(item => item.id === exampleId) : undefined;

    const { user } = useAuth();
    const [activeTab, setActiveTab] = useState<'debtor' | 'creditor' | 'plan'>('debtor');
    const [debtorInfo, setDebtorInfo] = useState<DebtorInfo>(createInitialDebtorInfo);
    const [creditors, setCreditors] = useState<Creditor[]>([]);
    const [repaymentPlan, setRepaymentPlan] = useState<RepaymentPlan>(createInitialRepaymentPlan);
    const [title, setTitle] = useState('');
    const [activeExample, setActiveExample] = useState<CaseInputExample | undefined>(undefined);
    const [baseline, setBaseline] = useState<string | null>(null);
    const appliedExampleRef = useRef<string | null>(null);
    const pendingUrlCaseIdRef = useRef<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [isLoadingList, setIsLoadingList] = useState(false);
    const [loadListError, setLoadListError] = useState('');
    const [loadingCaseId, setLoadingCaseId] = useState<string | null>(null);
    const [deletingListId, setDeletingListId] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [isGenerating, setIsGenerating] = useState(false);
    const [loadedId, setLoadedId] = useState<string | null>(null);
    const [showLoadModal, setShowLoadModal] = useState(false);
    const [savedLists, setSavedLists] = useState<SavedListSummary[]>([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const [saveMessage, setSaveMessage] = useState<string>('');
    const [messageType, setMessageType] = useState<'success' | 'error'>('success');
    const [generationError, setGenerationError] = useState('');
    useEffect(() => {
        if (generationError) document.getElementById('generation-error')?.focus();
    }, [generationError]);
    useEffect(() => {
        if (!saveMessage || messageType !== 'success') return;
        const timer = setTimeout(() => setSaveMessage(''), 3000);
        return () => clearTimeout(timer);
    }, [saveMessage, messageType]);
    useEffect(() => {
        if (!showLoadModal) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setShowLoadModal(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [showLoadModal]);

    const currentSnapshot = useMemo(
        () => serializeCaseSnapshot({ title, debtorInfo, creditors, repaymentPlan }),
        [title, debtorInfo, creditors, repaymentPlan],
    );
    const isDirty = baseline !== null && baseline !== currentSnapshot;

    const applyExampleData = useCallback((example: CaseInputExample) => {
        const snapshot = example.create();
        setTitle(snapshot.title);
        setDebtorInfo(snapshot.debtorInfo);
        setCreditors(snapshot.creditors);
        setRepaymentPlan(snapshot.repaymentPlan);
        setLoadedId(null);
        setActiveExample(example);
        setBaseline(serializeCaseSnapshot(snapshot));
        setGenerationError('');
        appliedExampleRef.current = example.id;
    }, []);

    const handleLoad = useCallback((list: SavedList, options?: { syncUrl?: boolean; announce?: boolean }) => {
        const normalizedId = String(list.id);
        const nextDebtor = !Array.isArray(list.data)
            ? (list.data.debtorInfo || createInitialDebtorInfo())
            : createInitialDebtorInfo();
        const nextCreditors = !Array.isArray(list.data)
            ? (list.data.creditors || []).map(c => {
                if (c.isSubrogated && c.subrogationData && (!c.subrogatedList || c.subrogatedList.length === 0)) {
                    return {
                        ...c,
                        subrogatedList: [c.subrogationData]
                    };
                }
                return c;
            })
            : list.data;
        const nextPlan = !Array.isArray(list.data)
            ? (list.data.repaymentPlan || createInitialRepaymentPlan())
            : createInitialRepaymentPlan();

        setTitle(list.title);
        setDebtorInfo(nextDebtor);
        setCreditors(nextCreditors);
        setRepaymentPlan(nextPlan);
        setLoadedId(normalizedId);
        setActiveExample(undefined);
        appliedExampleRef.current = null;
        setBaseline(serializeCaseSnapshot({
            title: list.title,
            debtorInfo: nextDebtor,
            creditors: nextCreditors,
            repaymentPlan: nextPlan,
        }));
        setShowLoadModal(false);
        if (options?.syncUrl && (caseId !== normalizedId || Boolean(exampleId))) {
            pendingUrlCaseIdRef.current = normalizedId;
            router.replace(`/case-input?id=${normalizedId}`);
        } else if (exampleId) {
            pendingUrlCaseIdRef.current = normalizedId;
            router.replace(`/case-input?id=${normalizedId}`);
        }
        if (options?.announce) {
            setMessageType('success');
            setSaveMessage(`'${list.title}' 사건을 불러왔습니다.`);
        }
    }, [caseId, exampleId, router]);

    const loadCaseData = useCallback(async (id: string) => {
        setIsLoading(true);
        try {
            const res = await fetch(`/api/creditors/${id}`);
            if (res.ok) {
                const data = await res.json();
                handleLoad({
                    id: String(data.id),
                    title: data.title,
                    data: data.data,
                    updated_at: data.updated_at
                });
            } else {
                alert('사건 정보를 불러올 수 없습니다.');
                router.push('/case-list');
            }
        } catch (error) {
            console.error('Failed to load case:', error);
            alert('사건 로딩 중 오류가 발생했습니다.');
        } finally {
            setIsLoading(false);
        }
    }, [handleLoad, router]);

    // URL 파라미터로 케이스 ID / 임시 저장 / 예시 로드
    useEffect(() => {
        if (caseId) {
            if (pendingUrlCaseIdRef.current) {
                if (caseId === pendingUrlCaseIdRef.current) {
                    pendingUrlCaseIdRef.current = null;
                }
                return;
            }
            if (loadedId !== caseId) loadCaseData(caseId);
            return;
        }
        pendingUrlCaseIdRef.current = null;

        // 임시 저장 데이터 로드 (미리보기에서 수정하기 복귀)
        if (loadTemp === 'true') {
            const raw = localStorage.getItem('temp_case_data');
            if (raw) {
                try {
                    const parsed = JSON.parse(raw);
                    const nextTitle = parsed.title || '';
                    const nextDebtor = parsed.data?.debtorInfo || createInitialDebtorInfo();
                    const nextCreditors = parsed.data?.creditors || [];
                    const nextPlan = parsed.data?.repaymentPlan || createInitialRepaymentPlan();
                    setTitle(nextTitle);
                    setDebtorInfo(nextDebtor);
                    setCreditors(nextCreditors);
                    setRepaymentPlan(nextPlan);
                    const restoredExample = parsed.exampleId
                        ? caseExamples.find(item => item.id === parsed.exampleId)
                        : undefined;
                    if (restoredExample) {
                        setActiveExample(restoredExample);
                        appliedExampleRef.current = restoredExample.id;
                        setBaseline(serializeCaseSnapshot(restoredExample.create()));
                    } else {
                        setActiveExample(undefined);
                        appliedExampleRef.current = null;
                        setBaseline(null);
                    }
                    return;
                } catch (e) {
                    console.error('Failed to load temp data', e);
                }
            }
        }

        if (matchedExample && appliedExampleRef.current !== matchedExample.id) {
            applyExampleData(matchedExample);
            setMessageType('success');
            setSaveMessage(`예시 ${matchedExample.no} · ${matchedExample.title}을 불러왔습니다.`);
            return;
        }

        if (!exampleId && appliedExampleRef.current !== null) {
            appliedExampleRef.current = null;
        }
    }, [caseId, exampleId, matchedExample, loadTemp, loadedId, loadCaseData, applyExampleData]);

    // 월평균가용소득 자동 계산
    useEffect(() => {
        const income = repaymentPlan.monthlyAverageIncome;
        const livingCost = repaymentPlan.monthlyAverageLivingCost;
        const available = Math.max(0, income - livingCost); // 음수 방지

        if (repaymentPlan.monthlyAverageAvailableIncome !== available) {
            setRepaymentPlan(prev => ({
                ...prev,
                monthlyAverageAvailableIncome: available
            }));
        }
    }, [repaymentPlan.monthlyAverageIncome, repaymentPlan.monthlyAverageLivingCost, repaymentPlan.monthlyAverageAvailableIncome]);

    // 월회생위원보수 자동 계산
    useEffect(() => {
        const availableIncome = repaymentPlan.monthlyAverageAvailableIncome;
        const rate = repaymentPlan.trusteeFee.postConfirmationRate;
        const fee = Math.floor(availableIncome * (rate / 100));

        if (repaymentPlan.monthlyTrusteeFee !== fee) {
            setRepaymentPlan(prev => ({
                ...prev,
                monthlyTrusteeFee: fee
            }));
        }
    }, [repaymentPlan.monthlyAverageAvailableIncome, repaymentPlan.monthlyTrusteeFee, repaymentPlan.trusteeFee.postConfirmationRate]);

    // 월실제가용소득 자동 계산 (월평균가용소득 - 월회생위원보수 - 기타재단채권)
    useEffect(() => {
        const availableIncome = repaymentPlan.monthlyAverageAvailableIncome;
        const trusteeFee = repaymentPlan.monthlyTrusteeFee;
        const otherClaims = repaymentPlan.otherEstateClaims;
        const actualAvailable = Math.max(0, availableIncome - trusteeFee - otherClaims);

        if (repaymentPlan.monthlyActualAvailableIncome !== actualAvailable) {
            setRepaymentPlan(prev => ({
                ...prev,
                monthlyActualAvailableIncome: actualAvailable
            }));
        }
    }, [repaymentPlan.monthlyAverageAvailableIncome, repaymentPlan.monthlyTrusteeFee, repaymentPlan.otherEstateClaims, repaymentPlan.monthlyActualAvailableIncome]);

    // 총실제가용소득 자동 계산 (월실제가용소득 * 변제기간)
    useEffect(() => {
        const actualAvailable = repaymentPlan.monthlyActualAvailableIncome;
        const months = repaymentPlan.repaymentPeriod.months;
        const totalActual = actualAvailable * months;

        if (repaymentPlan.totalActualAvailableIncome !== totalActual) {
            setRepaymentPlan(prev => ({
                ...prev,
                totalActualAvailableIncome: totalActual
            }));
        }
    }, [repaymentPlan.monthlyActualAvailableIncome, repaymentPlan.repaymentPeriod.months, repaymentPlan.totalActualAvailableIncome]);

    const isLoggedIn = !!user;
    const hasRequiredDebtorInfo =
        debtorInfo.name.trim().length > 0 && isValidBirthDate(debtorInfo.birthDate.trim());

    const handleAddCreditor = (): string => {
        const nextNumber = creditors.length > 0
            ? Math.max(...creditors.map(c => parseInt(c.number) || 0)) + 1
            : 1;
        const id = Date.now().toString();

        setCreditors([
            ...creditors,
            {
                isSecured: false,
                id,
                number: nextNumber.toString(),
                name: '',
                reason: '',
                address: '',
                phone: '',
                fax: '',
                principal: 0,
                interest: 0,
                interestStartDate: '',
                interestRate: '약정',
                baseDate: '',
                isSubrogated: false,
                isPreferential: false,
            }
        ]);
        return id;
    };

    const handleRemoveCreditor = (id: string) => {
        setCreditors(creditors.filter(c => c.id !== id));
    };

    const updateCreditor = (id: string, field: keyof Creditor, value: string | number | boolean | string[]) => {
        setCreditors(creditors.map(c => (c.id === id ? applyCreditorFieldUpdate(c, field, value) : c)));
    };

    const handleAddSubrogation = (creditorId: string) => {
        setCreditors(creditors.map(c => {
            if (c.id === creditorId) {
                const currentList = [...(c.subrogatedList || [])];
                // 기존 subrogationData가 있다면 마이그레이션해서 리스트에 포함
                if (currentList.length === 0 && c.subrogationData) {
                    currentList.push(c.subrogationData);
                }

                const nextSubNumber = currentList.length + 1;
                const newSub: SubrogatedCreditor = {
                    id: Date.now().toString() + `-sub-${nextSubNumber}`,
                    number: `${c.number}-${nextSubNumber}`,
                    name: '',
                    reason: '',
                    address: '',
                    phone: '',
                    fax: '',
                    principal: 0,
                    damages: 0,
                    interest: 0,
                    interestStartDate: '',
                    interestRate: '약정',
                    baseDate: c.baseDate,
                };

                return {
                    ...c,
                    subrogatedList: [...currentList, newSub]
                };
            }
            return c;
        }));
    };

    const handleRemoveSubrogation = (creditorId: string, subId: string) => {
        setCreditors(creditors.map(c => (c.id === creditorId ? removeSubrogatedFromCreditor(c, subId) : c)));
    };

    const updateSubrogation = (creditorId: string, subId: string, field: keyof SubrogatedCreditor, value: string | number) => {
        setCreditors(creditors.map(c => {
            if (c.id === creditorId) {
                // subrogatedList 업데이트
                if (c.subrogatedList) {
                    return {
                        ...c,
                        subrogatedList: (c.subrogatedList || []).map(s =>
                            s.id === subId ? { ...s, [field]: value } as SubrogatedCreditor : s
                        )
                    } as Creditor;
                }
                // 하위 호환성 (subrogationData만 있는 경우)
                else if (c.subrogationData && c.subrogationData.id === subId) {
                    return {
                        ...c,
                        subrogationData: { ...c.subrogationData, [field]: value } as SubrogatedCreditor
                    } as Creditor;
                }
            }
            return c;
        }));
    };

    const updateSecuredData = (id: string, field: keyof SecuredCreditorData, value: string | number) => {
        setCreditors(creditors.map(c => {
            if (c.id === id && c.securedData) {
                const updatedSecuredData = { ...c.securedData, [field]: value } as SecuredCreditorData;

                // 별제권행사 변제예상액이 변경되면 담보부회생채권액에 같은 값을 복사
                if (field === 'expectedRepaymentAmount') {
                    updatedSecuredData.securedRehabilitationAmount = typeof value === 'number' ? value : 0;
                }

                // 별제권행사 변제불능액 자동 계산 (별제권행사 변제예상액, 채권최고액, 채권현재액 변경 시)
                if (field === 'expectedRepaymentAmount' || field === 'maxAmount' || field === 'currentAmount') {
                    const expectedRepayment = field === 'expectedRepaymentAmount'
                        ? (typeof value === 'number' ? value : 0)
                        : (updatedSecuredData.expectedRepaymentAmount || 0);
                    const maxAmount = field === 'maxAmount'
                        ? (typeof value === 'number' ? value : 0)
                        : (updatedSecuredData.maxAmount || 0);
                    const currentAmount = field === 'currentAmount'
                        ? (typeof value === 'number' ? value : 0)
                        : (updatedSecuredData.currentAmount || 0);

                    // 채권최고액이 있으면 채권최고액 - 별제권행사변제예상액, 없으면 채권현재액 - 별제권행사변제예상액
                    const baseAmount = maxAmount > 0 ? maxAmount : currentAmount;
                    updatedSecuredData.unrepayableAmount = Math.max(0, baseAmount - expectedRepayment);
                }

                return {
                    ...c,
                    securedData: updatedSecuredData
                };
            }
            return c;
        }));
    };

    const handleSelectExample = (next: CaseInputExample): boolean => {
        const hasUnsavedInput =
            isDirty ||
            (!activeExample &&
                !loadedId &&
                (title.trim().length > 0 || debtorInfo.name.trim().length > 0 || creditors.length > 0));
        if (hasUnsavedInput && !window.confirm('현재 입력 중인 내용을 지우고 예시를 불러올까요?')) {
            return false;
        }
        router.push(`/case-input?example=${next.id}`);
        return true;
    };

    const handleStartNewCase = () => {
        if (isDirty && !window.confirm('현재 입력 중인 내용을 지우고 새 사건을 작성할까요?')) {
            return;
        }
        setLoadedId(null);
        setActiveExample(undefined);
        appliedExampleRef.current = null;
        pendingUrlCaseIdRef.current = null;
        setBaseline(null);
        setTitle('');
        setCreditors([]);
        setDebtorInfo(createInitialDebtorInfo());
        setRepaymentPlan(createInitialRepaymentPlan());
        setGenerationError('');
        setActiveTab('debtor');
        setMessageType('success');
        setSaveMessage('새 사건을 입력합니다.');
        if (caseId || exampleId || loadTemp) {
            router.replace('/case-input');
        }
    };

    const handleSave = async () => {
        if (!hasRequiredDebtorInfo) {
            alert('채무자 이름과 유효한 생년월일 8자리를 입력해주세요.');
            return;
        }

        if (activeExample && !loadedId) {
            const warnings = findCaseExamplePlaceholderWarnings(activeExample, {
                title,
                debtorInfo,
                creditors,
            });
            if (
                warnings.length > 0 &&
                !window.confirm(`예시 기본값(${warnings.join(', ')})이 그대로 남아 있습니다. 이대로 내 사건으로 저장할까요?`)
            ) {
                return;
            }
        }

        // 제목 생성 로직: 사용자가 입력한 제목이 있으면 그것을 우선 사용
        // 제목이 공란이면 채무자 정보를 기반으로 자동 생성
        let saveTitle = title.trim();

        if (!saveTitle) {
            const autoTitle = `${debtorInfo.court || ''} ${debtorInfo.name || ''} ${debtorInfo.birthDate || ''}`.trim();
            if (autoTitle) {
                saveTitle = autoTitle;
            } else {
                // 채무자 정보도 없고 제목도 없으면 임시 제목 생성
                saveTitle = `임시저장 ${new Date().toLocaleDateString()}`;
            }
        }

        // 상태 업데이트
        setTitle(saveTitle);
        setIsSaving(true);
        setSaveMessage('');

        try {
            const res = await fetch(loadedId ? `/api/creditors/${loadedId}` : '/api/creditors', {
                method: loadedId ? 'PATCH' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    title: saveTitle,
                    data: { debtorInfo, creditors, repaymentPlan }
                }),
            });

            if (res.ok) {
                const json = await res.json();
                const savedId = loadedId || String(json.id);
                if (!loadedId) setLoadedId(savedId);
                if (activeExample) {
                    setActiveExample(undefined);
                    appliedExampleRef.current = null;
                    pendingUrlCaseIdRef.current = savedId;
                    router.replace(`/case-input?id=${savedId}`);
                }
                setBaseline(serializeCaseSnapshot({
                    title: saveTitle,
                    debtorInfo,
                    creditors,
                    repaymentPlan,
                }));
                setMessageType('success');
                setSaveMessage('저장되었습니다.');
            } else {
                const failure = await res.json();
                setMessageType('error');
                setSaveMessage(failure.error || '저장 실패.');
            }
        } catch (e) {
            console.error(e);
            setMessageType('error');
            setSaveMessage('저장 중 오류가 발생했습니다.');
        } finally {
            setIsSaving(false);
        }
    };

    const fetchSavedLists = async () => {
        setIsLoadingList(true);
        setLoadListError('');
        try {
            const res = await fetch('/api/creditors?summary=1');
            if (res.status === 401) {
                setLoadListError('로그인 후 저장된 사건 목록을 불러올 수 있습니다.');
                return;
            }
            const data = await res.json().catch(() => null);
            if (!res.ok) {
                const errorMessage = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
                    ? data.error
                    : '저장된 목록을 불러오지 못했습니다.';
                setLoadListError(errorMessage);
                return;
            }
            setSavedLists(Array.isArray(data) ? data : []);
        } catch (error) {
            console.error('Failed to fetch saved lists:', error);
            setLoadListError('목록 조회 중 오류가 발생했습니다.');
        } finally {
            setIsLoadingList(false);
        }
    };

    const handleSelectSavedList = async (summary: SavedListSummary) => {
        if (loadingCaseId || deletingListId) return;
        if (isDirty && !window.confirm('현재 수정 중인 내용을 지우고 선택한 사건을 불러올까요?')) {
            return;
        }
        setLoadingCaseId(summary.id);
        setLoadListError('');
        try {
            const res = await fetch(`/api/creditors/${summary.id}`);
            if (res.status === 401) {
                setLoadListError('로그인 후 사건을 불러올 수 있습니다.');
                return;
            }
            const data = await res.json().catch(() => null);
            if (!res.ok || !data) {
                const errorMessage = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
                    ? data.error
                    : '선택한 사건을 불러오지 못했습니다.';
                setLoadListError(errorMessage);
                return;
            }
            handleLoad(
                {
                    id: String(data.id),
                    title: data.title,
                    data: data.data,
                    updated_at: data.updated_at,
                },
                { syncUrl: true, announce: true },
            );
        } catch (error) {
            console.error('Failed to load selected case:', error);
            setLoadListError('사건을 불러오는 중 오류가 발생했습니다.');
        } finally {
            setLoadingCaseId(null);
        }
    };

    const handleDeleteList = async (id: string, e: React.MouseEvent) => {
        e.stopPropagation();
        if (deletingListId || loadingCaseId) return;
        if (!confirm('정말 삭제하시겠습니까?')) return;
        setDeletingListId(id);
        setLoadListError('');
        try {
            const res = await fetch(`/api/creditors/${id}`, { method: 'DELETE' });
            const data = await res.json().catch(() => null);
            if (!res.ok) {
                const errorMessage = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
                    ? data.error
                    : '사건 삭제에 실패했습니다.';
                setLoadListError(errorMessage);
                return;
            }
            setSavedLists(prev => prev.filter(item => String(item.id) !== String(id)));
            if (loadedId && String(id) === String(loadedId)) {
                setLoadedId(null);
                setBaseline(null);
                pendingUrlCaseIdRef.current = null;
                if (caseId) {
                    router.replace('/case-input');
                }
                setMessageType('success');
                setSaveMessage('현재 열려 있던 사건이 삭제되어 새 저장 상태로 전환되었습니다.');
            }
        } catch (error) {
            console.error('Failed to delete case:', error);
            setLoadListError('사건 삭제 중 오류가 발생했습니다.');
        } finally {
            setDeletingListId(null);
        }
    };

    const handleGenerate = async () => {
        setGenerationError('');
        setIsGenerating(true);
        try {
            const effectiveTitle = title.trim() || (activeExample ? activeExample.title : '체험용 문서');
            validateCase(effectiveTitle, { debtorInfo, creditors, repaymentPlan }, true);
            if (!isLoggedIn || (activeExample && !loadedId)) {
                // 비로그인 사용자 또는 예시 열람 중(미저장): DB 저장 없이 미리보기 페이지로 이동
                const tempData = {
                    title: effectiveTitle,
                    data: { debtorInfo, creditors, repaymentPlan },
                    ...(activeExample ? { exampleId: activeExample.id } : {}),
                };
                localStorage.setItem('temp_case_data', JSON.stringify(tempData));

                setMessageType('success');
                setSaveMessage('미리보기 문서를 준비했습니다.');

                router.push('/documents/preview');
                return;
            }

            if (!loadedId) {
                setGenerationError('먼저 상단 저장 버튼으로 사건을 저장해주세요.');
                setIsGenerating(false);
                return;
            }
            const res = await fetch(`/api/creditors/${loadedId}/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    title,
                    data: { debtorInfo, creditors, repaymentPlan }
                }),
            });

            if (res.ok) {
                const data = await res.json();
                setMessageType('success');
                setSaveMessage('채권자목록 및 변제계획안이 생성되었습니다.');

                // 생성된 문서 상세보기 페이지로 이동
                router.push(`/documents/${data.documentId}`);
            } else {
                const errorData = await res.json();
                const errorMessage = errorData.error || JSON.stringify(errorData);
                console.error('Generate failed:', errorMessage);
                setGenerationError(errorMessage);
            }
        } catch (error: unknown) {
            console.error('Generation error:', error);
            const message = error instanceof Error ? error.message : '알 수 없는 오류';
            setGenerationError(message);
        } finally {
            setIsGenerating(false);
        }
    };

    const originalExampleMetrics = useMemo(() => {
        if (!activeExample) return null;
        const original = activeExample.create();
        return summarizeCaseMetrics(original.creditors, original.repaymentPlan);
    }, [activeExample]);

    const currentMetrics = useMemo(
        () => (activeExample ? summarizeCaseMetrics(creditors, repaymentPlan) : null),
        [activeExample, creditors, repaymentPlan],
    );

    const presentValue = useMemo(() => {
        if (!creditors.length) return undefined;
        try {
            const { schedule } = calculateRepayment(creditors, repaymentPlan);
            const hasSeized =
                repaymentPlan.seizedReservesStatus === 'yes' &&
                Number(repaymentPlan.seizedReservesAmount) > 0;
            return calculatePresentValue(schedule, hasSeized).presentValue;
        } catch {
            return undefined;
        }
    }, [creditors, repaymentPlan]);


    const filteredLists = savedLists.filter(list => matchesSavedListSearch(list, searchTerm));
    const itemsPerPage = 8;
    const totalPages = Math.ceil(filteredLists.length / itemsPerPage);
    const safeCurrentPage = Math.min(currentPage, Math.max(1, totalPages));
    const paginatedLists = filteredLists.slice((safeCurrentPage - 1) * itemsPerPage, safeCurrentPage * itemsPerPage);
    const escapedSearchTerm = escapeRegExp(searchTerm.trim());



    if (exampleId !== null && !matchedExample && !caseId) {
        return (
            <MainLayout wide>
                <div className="p-5 text-sm text-[#17365d]">
                    등록되지 않은 예시입니다.{' '}
                    <Link className="font-semibold text-[#137975] underline" href="/case-input">
                        개인회생 서류 작성으로 이동
                    </Link>
                </div>
            </MainLayout>
        );
    }

    if (isLoading) {
        return (
            <MainLayout wide>
                <div className="flex justify-center items-center py-20">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#137975]"></div>
                </div>
            </MainLayout>
        );
    }

    return (
        <MainLayout wide>
            <div className="case-workspace w-full max-w-5xl px-3 py-3 text-[#17365d] sm:px-4 md:px-6">
                {/* 상단 도구 모음 + 단계 탭 */}
                <div className="mb-3 overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white/95 backdrop-blur md:sticky md:top-14 md:z-20">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <div className="flex w-full min-w-0 flex-col gap-2 sm:flex-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
                            <h1 className="border-l-4 border-[#137975] pl-2 text-[17px] font-bold leading-snug tracking-tight text-[#17365d] sm:text-[18px]">
                                개인회생 서류 작성
                                {activeExample && (
                                    <span className="block text-[13px] font-semibold text-[#0d5c59] sm:ml-1.5 sm:inline sm:text-[14px]">
                                        · 예시 {activeExample.no} {activeExample.title}
                                    </span>
                                )}
                            </h1>
                            <input
                                type="text"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                aria-label="사건명"
                                placeholder="사건명 (미입력 시 자동 생성)"
                                className="w-full min-w-0 flex-1 rounded-[3px] border border-[#bdc6d0] bg-[#fcfdfe] px-2 text-sm font-normal text-[#17365d] transition-colors placeholder:font-normal placeholder:text-[#7a8ba6] focus:border-[#137975] focus:outline-none sm:max-w-sm"
                            />
                        </div>
                        <div className="grid w-full grid-cols-2 gap-1.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                            <CaseExamplePicker
                                practice={Boolean(activeExample)}
                                onSelect={handleSelectExample}
                            />
                            <button
                                type="button"
                                onClick={handleStartNewCase}
                                className="flex items-center justify-center rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-[13px] font-medium text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#f4f6f8]"
                            >
                                새 사건
                            </button>
                            {isLoggedIn && (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSearchTerm('');
                                            setCurrentPage(1);
                                            setLoadListError('');
                                            setShowLoadModal(true);
                                            void fetchSavedLists();
                                        }}
                                        className="flex items-center justify-center rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-[13px] font-medium text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#f4f6f8]"
                                    >
                                        불러오기
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleSave}
                                        disabled={isSaving || !hasRequiredDebtorInfo}
                                        className={`flex items-center justify-center rounded-[3px] border px-2.5 text-[13px] font-semibold transition-colors ${isSaving || !hasRequiredDebtorInfo
                                            ? 'cursor-not-allowed border-[#dce2e8] bg-[#f3f5f7] text-[#94a3b8]'
                                            : 'border-[#137975] bg-[#137975] text-white hover:border-[#0d605e] hover:bg-[#0d605e]'
                                            }`}
                                    >
                                        {isSaving ? '저장 중...' : '저장'}
                                    </button>
                                </>
                            )}
                        </div>
                    </div>

                    {/* 탭 메뉴 */}
                    <div className="flex items-end gap-1 border-t border-[#dce2e8] bg-[#f4f6f8] px-2 pt-1.5 sm:px-3" aria-label="서류 작성 단계">
                        <button
                            type="button"
                            aria-current={activeTab === 'debtor' ? 'step' : undefined}
                            onClick={() => setActiveTab('debtor')}
                            className={`flex-1 whitespace-nowrap rounded-t-[3px]! rounded-b-none! border px-2 py-1 text-center text-[13px] transition-colors sm:flex-none sm:px-4 ${activeTab === 'debtor'
                                ? '-mb-px border-[#4b6086] border-b-white bg-white font-bold text-[#17365d] shadow-[inset_0_2px_0_0_#137975]'
                                : 'border-[#dce2e8] border-b-transparent bg-[#edf1f5] font-normal text-[#4b6086] hover:bg-white hover:text-[#17365d]'
                                }`}
                        >
                            1. 채무자
                        </button>
                        <button
                            type="button"
                            aria-current={activeTab === 'creditor' ? 'step' : undefined}
                            onClick={() => setActiveTab('creditor')}
                            className={`flex-1 whitespace-nowrap rounded-t-[3px]! rounded-b-none! border px-2 py-1 text-center text-[13px] transition-colors sm:flex-none sm:px-4 ${activeTab === 'creditor'
                                ? '-mb-px border-[#4b6086] border-b-white bg-white font-bold text-[#17365d] shadow-[inset_0_2px_0_0_#137975]'
                                : 'border-[#dce2e8] border-b-transparent bg-[#edf1f5] font-normal text-[#4b6086] hover:bg-white hover:text-[#17365d]'
                                }`}
                        >
                            2. 채권자 ({creditors.length})
                        </button>
                        <button
                            type="button"
                            aria-current={activeTab === 'plan' ? 'step' : undefined}
                            onClick={() => setActiveTab('plan')}
                            className={`flex-1 whitespace-nowrap rounded-t-[3px]! rounded-b-none! border px-2 py-1 text-center text-[13px] transition-colors sm:flex-none sm:px-4 ${activeTab === 'plan'
                                ? '-mb-px border-[#4b6086] border-b-white bg-white font-bold text-[#17365d] shadow-[inset_0_2px_0_0_#137975]'
                                : 'border-[#dce2e8] border-b-transparent bg-[#edf1f5] font-normal text-[#4b6086] hover:bg-white hover:text-[#17365d]'
                                }`}
                        >
                            3. 변제계획
                        </button>
                    </div>
                </div>

                {/* 예시 사건 해설 배너 */}
                {activeExample && originalExampleMetrics && currentMetrics && (
                    <details
                        open
                        className="mb-3 rounded-[4px] border border-[#dce2e8] border-l-[3px] border-l-[#137975] bg-white px-3 py-2 text-[13px] leading-relaxed text-[#17365d]"
                    >
                        <summary className="cursor-pointer font-semibold text-[#17365d]">
                            예시 {activeExample.no} · {activeExample.title} · 사건 해설
                        </summary>
                        <ol className="my-1.5 divide-y divide-[#dce2e8]">
                            <li className="py-1">
                                <strong className="block font-semibold text-[#096966] sm:inline-block sm:min-w-[96px]">사례 구성</strong>
                                {activeExample.summary}
                            </li>
                            <li className="py-1">
                                <strong className="block font-semibold text-[#096966] sm:inline-block sm:min-w-[96px]">입력 핵심</strong>
                                {activeExample.tip}
                            </li>
                            <li className="py-1 tabular-nums">
                                <strong className="block font-semibold text-[#096966] sm:inline-block sm:min-w-[96px]">변제 요약</strong>
                                예시 원본 {formatCurrency(originalExampleMetrics.totalPayment)}원 (변제율 {originalExampleMetrics.averageRate.toFixed(1)}%)
                                {' · '}
                                {currentMetrics.error ? (
                                    <span className="font-medium text-amber-800">현재 입력 확인 필요 ({currentMetrics.error})</span>
                                ) : (
                                    <>
                                        현재 {formatCurrency(currentMetrics.totalPayment)}원 (변제율 {currentMetrics.averageRate.toFixed(1)}%)
                                        {currentMetrics.totalPayment !== originalExampleMetrics.totalPayment && (
                                            <span className="ml-1 font-semibold text-[#0d5c59]">
                                                (원본 대비 {currentMetrics.totalPayment > originalExampleMetrics.totalPayment ? '+' : ''}
                                                {formatCurrency(currentMetrics.totalPayment - originalExampleMetrics.totalPayment)}원)
                                            </span>
                                        )}
                                    </>
                                )}
                            </li>
                        </ol>
                        <p className="mt-1.5 rounded-[3px] bg-[#e2f2f1] px-2.5 py-1 text-[13px] text-[#0d5c59]">
                            예시 내용을 수정해 저장 없이 바로 문서 미리보기를 확인하거나, 내 사건으로 저장할 수 있습니다.
                        </p>
                    </details>
                )}

                {/* 저장 성공 메시지 */}
                {saveMessage && (
                    <div role={messageType === 'error' ? 'alert' : 'status'} className={`mb-3 rounded-[4px] border px-3 py-2 text-[13px] font-normal ${messageType === 'error' ? 'border-red-300 bg-red-50 text-red-800' : 'border-[#b9d9d7] bg-[#e2f2f1]/70 text-[#0d5c59]'}`}>
                        {saveMessage}
                    </div>
                )}

                {generationError && (
                    <p id="generation-error" tabIndex={-1} role="alert" className="my-3 rounded-[4px] border border-red-300 bg-red-50 p-3 text-sm text-red-800">
                        {generationError}
                    </p>
                )}

                {/* 채무자정보 탭 */}
                {activeTab === 'debtor' && (
                    <DebtorInfoForm
                        debtorInfo={debtorInfo}
                        onChange={setDebtorInfo}
                    />
                )}

                {/* 채권자정보 탭 */}
                {activeTab === 'creditor' && (
                    <CreditorInfoForm
                        creditors={creditors}
                        onAdd={handleAddCreditor}
                        onRemove={handleRemoveCreditor}
                        onUpdate={updateCreditor}
                        onUpdateSubrogation={updateSubrogation}
                        onAddSubrogation={handleAddSubrogation}
                        onRemoveSubrogation={handleRemoveSubrogation}
                        onUpdateSecured={updateSecuredData}
                    />
                )}

                {/* 변제계획 탭 */}
                {
                    activeTab === 'plan' && (
                        <PlanInfoForm
                            repaymentPlan={repaymentPlan}
                            onChange={setRepaymentPlan}
                            onGenerate={handleGenerate}
                            isGenerating={isGenerating}
                            canGenerate={true}
                            presentValue={presentValue}
                            generateLabel={!isLoggedIn || (activeExample && !loadedId) ? '문서 미리보기' : '문서 생성'}
                            onPrevStep={() => { setActiveTab('creditor'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                        />
                    )
                }
                {activeTab !== 'plan' && (
                    <nav className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-2" aria-label="입력 단계 이동">
                        {activeTab !== 'debtor' ? (
                            <button
                                type="button"
                                className="rounded-[3px] border border-[#bdc6d0] bg-white px-3 text-[13px] font-medium text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#f8fafc]"
                                onClick={() => { setActiveTab('debtor'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                            >
                                이전 단계
                            </button>
                        ) : (
                            <p className="text-[13px] font-normal text-[#4b6086]">1/3 · 채무자 기본정보</p>
                        )}
                        <button
                            type="button"
                            className="rounded-[3px] border border-[#137975] bg-[#137975] px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e]"
                            onClick={() => { setActiveTab(activeTab === 'debtor' ? 'creditor' : 'plan'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                        >
                            다음: {activeTab === 'debtor' ? '채권자 입력' : '변제계획'}
                        </button>
                    </nav>
                )}
            </div>

            {/* 불러오기 모달 */}
            {
                showLoadModal && (
                    <div
                        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2.5 sm:p-4"
                        onClick={() => setShowLoadModal(false)}
                    >
                        <div
                            role="dialog"
                            aria-modal="true"
                            aria-label="저장된 사건 불러오기"
                            onClick={(e) => e.stopPropagation()}
                            className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white shadow-xl sm:max-h-[80vh]"
                        >
                            <div className="border-b border-[#dce2e8] bg-[#f4f6f8] px-3.5 py-3 sm:px-5 sm:py-4">
                                <div className="mb-3 flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-[15px] font-bold text-[#17365d]">저장된 목록 불러오기</h3>
                                        {isLoadingList && savedLists.length > 0 && (
                                            <span className="text-xs text-[#4b6086]">갱신 중...</span>
                                        )}
                                    </div>
                                    <button type="button" onClick={() => setShowLoadModal(false)} aria-label="닫기" className="rounded-[3px] p-1.5 text-[#4b6086] transition-colors hover:bg-[#e2e8f0] hover:text-[#17365d]">
                                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                                        </svg>
                                    </button>
                                </div>
                                <div className="relative">
                                    <input
                                        type="text"
                                        placeholder="검색어 입력 (사건명, 채무자명, 날짜)"
                                        value={searchTerm}
                                        onChange={(e) => {
                                            setSearchTerm(e.target.value);
                                            setCurrentPage(1);
                                        }}
                                        className="w-full rounded-[3px] border border-[#bdc6d0] bg-white py-2 pl-9 pr-3 text-sm text-[#17365d] outline-none transition-all focus:border-[#137975] focus:ring-2 focus:ring-[#e2f2f1]"
                                    />
                                    <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4b6086]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                    </svg>
                                </div>
                            </div>
                            {loadListError && (
                                <div role="alert" className="flex items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-5 py-2.5 text-xs text-red-700">
                                    <span>{loadListError}</span>
                                    <button
                                        type="button"
                                        onClick={() => void fetchSavedLists()}
                                        className="shrink-0 rounded-[3px] border border-red-200 bg-white px-2 py-1 font-medium text-red-700 hover:bg-red-100"
                                    >
                                        다시 시도
                                    </button>
                                </div>
                            )}
                            <div className="flex-1 space-y-2 overflow-y-auto p-3 sm:p-4">
                                {isLoadingList && savedLists.length === 0 ? (
                                    <div className="py-10 text-center text-sm text-[#4b6086]">목록을 불러오는 중...</div>
                                ) : savedLists.length === 0 && !loadListError ? (
                                    <div className="py-10 text-center text-sm text-[#4b6086]">저장된 목록이 없습니다.</div>
                                ) : paginatedLists.length > 0 ? (
                                    paginatedLists.map(list => {
                                        const isCurrentCase = Boolean(loadedId && String(list.id) === String(loadedId));
                                        const isSelectingThis = loadingCaseId === list.id;
                                        const isDeletingThis = deletingListId === list.id;
                                        const trimmedQuery = searchTerm.trim();
                                        const dateObj = new Date(list.updated_at);
                                        const dateLabel = Number.isNaN(dateObj.getTime()) ? '-' : dateObj.toLocaleDateString('ko-KR');

                                        return (
                                            <div
                                                key={list.id}
                                                onClick={() => void handleSelectSavedList(list)}
                                                className={`group flex cursor-pointer items-center justify-between rounded-[4px] border px-3.5 py-2.5 transition-all ${
                                                    isCurrentCase
                                                        ? 'border-[#137975] bg-[#e2f2f1]/30'
                                                        : 'border-[#dce2e8] bg-white hover:border-[#137975] hover:bg-[#e2f2f1]/40'
                                                } ${isSelectingThis || isDeletingThis ? 'pointer-events-none opacity-60' : ''}`}
                                            >
                                                <div className="min-w-0">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <p className="min-w-0 break-all text-sm font-semibold text-[#17365d] group-hover:text-[#0d5c59]">
                                                            {(trimmedQuery ? list.title.split(new RegExp(`(${escapedSearchTerm})`, 'gi')) : [list.title]).map((part, i) =>
                                                                part.toLowerCase() === trimmedQuery.toLowerCase() && trimmedQuery
                                                                    ? <span key={i} className="rounded-[2px] bg-[#e2f2f1] px-0.5 text-[#0d5c59]">{part}</span>
                                                                    : part
                                                            )}
                                                        </p>
                                                        {isCurrentCase && (
                                                            <span className="rounded-[3px] bg-[#137975] px-1.5 py-0.5 text-[11px] font-semibold text-white">
                                                                현재 열림
                                                            </span>
                                                        )}
                                                        {isSelectingThis && (
                                                            <span className="text-[11px] font-medium text-[#0d5c59]">불러오는 중...</span>
                                                        )}
                                                    </div>
                                                    <p className="mt-1 text-xs text-[#4b6086] tabular-nums">
                                                        {list.debtorName ? `채무자 ${list.debtorName} · ` : ''}
                                                        작성일: {dateLabel} · 채권자 {list.creditorCount}명
                                                    </p>
                                                </div>
                                                <button
                                                    type="button"
                                                    aria-label="삭제"
                                                    disabled={isDeletingThis || Boolean(loadingCaseId)}
                                                    onClick={(e) => void handleDeleteList(list.id, e)}
                                                    className="shrink-0 rounded-[3px] p-1.5 text-[#7a8ba6] transition-all hover:bg-red-50 hover:text-red-600 sm:opacity-0 sm:focus-visible:opacity-100 sm:group-hover:opacity-100"
                                                >
                                                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                    </svg>
                                                </button>
                                            </div>
                                        );
                                    })
                                ) : savedLists.length > 0 ? (
                                    <div className="py-10 text-center text-sm text-[#4b6086]">검색 결과가 없습니다.</div>
                                ) : null}
                            </div>
                            {/* 페이지네이션 */}
                            {totalPages > 1 && (
                                <div className="flex items-center justify-center gap-4 border-t border-[#dce2e8] bg-[#f4f6f8] px-4 py-2.5">
                                    <button
                                        type="button"
                                        onClick={() => setCurrentPage(Math.max(1, safeCurrentPage - 1))}
                                        disabled={safeCurrentPage === 1}
                                        className="rounded-[3px] p-1.5 text-[#4b6086] transition-colors hover:bg-[#e2e8f0] disabled:opacity-30 disabled:hover:bg-transparent"
                                    >
                                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
                                        </svg>
                                    </button>
                                    <span className="text-[13px] font-medium text-[#4b6086]">
                                        {safeCurrentPage} / {totalPages}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setCurrentPage(Math.min(totalPages, safeCurrentPage + 1))}
                                        disabled={safeCurrentPage === totalPages}
                                        className="rounded-[3px] p-1.5 text-[#4b6086] transition-colors hover:bg-[#e2e8f0] disabled:opacity-30 disabled:hover:bg-transparent"
                                    >
                                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
                                        </svg>
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                )
            }
        </MainLayout>
    );
}

export default function CreditorListPage() {
    return (
        <React.Suspense fallback={
            <MainLayout wide>
                <div className="flex justify-center items-center py-20">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#137975]"></div>
                </div>
            </MainLayout>
        }>
            <CreditorListContent />
        </React.Suspense>
    );
}
