'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { validateCase } from '@/lib/case-validation';
import { MainLayout } from '@/components/layout';
import { useAuth } from '@/components/auth/AuthProvider';
import { DebtorInfoForm } from './components/DebtorInfoForm';
import { CreditorInfoForm } from './components/CreditorInfoForm';
import { PlanInfoForm } from './components/PlanInfoForm';
import type {
    DebtorInfo,
    SubrogatedCreditor,
    SecuredCreditorData,
    Creditor,
    SavedList,
    RepaymentPlan
} from './types';
import {
    SAMPLE_DEBTOR_INFO,
    SAMPLE_CREDITORS,
    SAMPLE_REPAYMENT_PLAN
} from './sample-data';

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
    repaymentCount: 0,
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

function CreditorListContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const caseId = searchParams.get('id');
    const loadTemp = searchParams.get('load_temp');

    const { user } = useAuth();
    const [activeTab, setActiveTab] = useState<'debtor' | 'creditor' | 'plan'>('debtor');
    const [debtorInfo, setDebtorInfo] = useState<DebtorInfo>(createInitialDebtorInfo);
    const [creditors, setCreditors] = useState<Creditor[]>([]);
    const [repaymentPlan, setRepaymentPlan] = useState<RepaymentPlan>(createInitialRepaymentPlan);
    const [title, setTitle] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [isGenerating, setIsGenerating] = useState(false);
    const [loadedId, setLoadedId] = useState<string | null>(null);
    const [showLoadModal, setShowLoadModal] = useState(false);
    const [savedLists, setSavedLists] = useState<SavedList[]>([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const [saveMessage, setSaveMessage] = useState<string>('');
    const [messageType, setMessageType] = useState<'success' | 'error'>('success');
    const [generationError, setGenerationError] = useState('');
    useEffect(() => {
        if (generationError) document.getElementById('generation-error')?.focus();
    }, [generationError]);

    const handleLoad = useCallback((list: SavedList) => {
        setTitle(list.title);
        if (!Array.isArray(list.data)) {
            setDebtorInfo(list.data.debtorInfo || createInitialDebtorInfo());
            setCreditors(
                (list.data.creditors || []).map(c => {
                    if (c.isSubrogated && c.subrogationData && (!c.subrogatedList || c.subrogatedList.length === 0)) {
                        return {
                            ...c,
                            subrogatedList: [c.subrogationData]
                        };
                    }
                    return c;
                })
            );
            setRepaymentPlan(list.data.repaymentPlan || createInitialRepaymentPlan());
        } else {
            // 이전 버전 호환성
            setDebtorInfo(createInitialDebtorInfo());
            setCreditors(list.data);
            setRepaymentPlan(createInitialRepaymentPlan());
        }
        setLoadedId(list.id);
        setShowLoadModal(false);
    }, []);

    const loadCaseData = useCallback(async (id: string) => {
        setIsLoading(true);
        try {
            const res = await fetch(`/api/creditors/${id}`);
            if (res.ok) {
                const data = await res.json();
                handleLoad({
                    id: data.id.toString(),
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

    // URL 파라미터로 케이스 ID가 있으면 자동으로 로드
    useEffect(() => {
        if (caseId && loadedId !== caseId) {
            loadCaseData(caseId);
            return;
        }

        // 임시 저장 데이터 로드 (비로그인 수정)
        if (loadTemp === 'true' && !caseId) {
            const raw = localStorage.getItem('temp_case_data');
            if (raw) {
                try {
                    const parsed = JSON.parse(raw);
                    setTitle(parsed.title || '');
                    if (parsed.data) {
                        setDebtorInfo(parsed.data.debtorInfo || createInitialDebtorInfo());
                        setCreditors(parsed.data.creditors || []);
                        setRepaymentPlan(parsed.data.repaymentPlan || createInitialRepaymentPlan());
                    }
                } catch (e) {
                    console.error('Failed to load temp data', e);
                }
            }
        }
    }, [caseId, loadTemp, loadedId, loadCaseData]);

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
    const hasRequiredDebtorInfo = debtorInfo.name.trim().length > 0 && debtorInfo.birthDate.trim().length === 8;

    const handleAddCreditor = () => {
        const nextNumber = creditors.length > 0
            ? Math.max(...creditors.map(c => parseInt(c.number) || 0)) + 1
            : 1;

        setCreditors([
            ...creditors,
            {
                isSecured: false,
                id: Date.now().toString(),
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
    };

    const handleRemoveCreditor = (id: string) => {
        setCreditors(creditors.filter(c => c.id !== id));
    };

    const updateCreditor = (id: string, field: keyof Creditor, value: string | number | boolean | string[]) => {
        setCreditors(creditors.map(c => {
            if (c.id === id) {
                // 대위변제자 체크 시 초기 데이터 생성
                if (field === 'isSubrogated') {
                    if (value === true) {
                        // 이미 데이터가 있다면 유지, 없다면 초기화
                        const hasData = (c.subrogatedList && c.subrogatedList.length > 0) || c.subrogationData;
                        if (!hasData) {
                            return {
                                ...c,
                                [field]: value,
                                subrogatedList: [{
                                    id: Date.now().toString() + '-sub-1',
                                    number: `${c.number}-1`,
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
                                }]
                            } as Creditor;
                        }
                    } else {
                        // 체크 해제 시 데이터 초기화 (삭제)
                        return {
                            ...c,
                            [field]: value,
                            subrogatedList: [] as SubrogatedCreditor[],
                            subrogationData: undefined
                        } as Creditor;
                    }
                }

                if (field === 'isSecured' && value === true && !c.securedData) {
                    return {
                        ...c,
                        [field]: value,
                        securedData: {
                            currentAmount: 0,
                            expectedRepaymentAmount: 0,
                            unrepayableAmount: 0,
                            securedRehabilitationAmount: 0,
                            maxAmount: 0,
                            collateralObject: '',
                            securedRightDetails: '',
                            expectedLiquidationValue: '',
                        }
                    } as Creditor;
                }
                return { ...c, [field]: value } as Creditor;
            }
            return c;
        }));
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
        setCreditors(creditors.map(c => {
            if (c.id === creditorId && c.subrogatedList) {
                const updatedList = c.subrogatedList.filter(s => s.id !== subId);
                // 번호 재정렬 (예: 2-1, 2-3 -> 2-1, 2-2)
                const reindexedList = updatedList.map((s, index) => ({
                    ...s,
                    number: `${c.number}-${index + 1}`
                }));
                return { ...c, subrogatedList: reindexedList };
            }
            return c;
        }));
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

    const handleLoadSampleData = () => {
        // if (!confirm('현재 입력된 내용이 있다면 지워집니다. 샘플 데이터를 불러오시겠습니까?')) return;

        setDebtorInfo(SAMPLE_DEBTOR_INFO);
        setCreditors(SAMPLE_CREDITORS);
        setRepaymentPlan({
            ...SAMPLE_REPAYMENT_PLAN,
            createDate: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }), // 생성일만 오늘 날짜로 갱신
        });

        setTitle('샘플(체험) 사건');
        // alert('샘플 데이터가 입력되었습니다. 각 탭을 확인해보시고 변제계획 탭에서 생성버튼을 눌러보세요.');
    };

    const handleSave = async () => {
        if (!hasRequiredDebtorInfo) {
            alert('채무자 이름과 생년월일 8자리를 입력해주세요.');
            return;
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
                if (!loadedId) setLoadedId(json.id);
                setMessageType('success');
                setSaveMessage('저장되었습니다.');
                setTimeout(() => setSaveMessage(''), 3000);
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
        setIsLoading(true);
        try {
            const res = await fetch('/api/creditors');
            const data = await res.json();
            setSavedLists(Array.isArray(data) ? data : []);
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeleteList = async (id: string, e: React.MouseEvent) => {
        e.stopPropagation();
        if (!confirm('정말 삭제하시겠습니까?')) return;
        const res = await fetch(`/api/creditors/${id}`, { method: 'DELETE' });
        if (res.ok) fetchSavedLists();
    };

    const handleGenerate = async () => {
        setGenerationError('');
        setIsGenerating(true);
        try {
            validateCase(title || '체험용 문서', { debtorInfo, creditors, repaymentPlan }, true);
            let res;
            if (isLoggedIn) {
                if (!loadedId) {
                    setGenerationError('먼저 상단 저장 버튼으로 사건을 저장해주세요.');
                    setIsGenerating(false);
                    return;
                }
                res = await fetch(`/api/creditors/${loadedId}/generate`, {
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
                    setTimeout(() => setSaveMessage(''), 2000);

                    // 생성된 문서 상세보기 페이지로 이동
                    router.push(`/documents/${data.documentId}`);
                } else {
                    const errorData = await res.json();
                    const errorMessage = errorData.error || JSON.stringify(errorData);
                    console.error('Generate failed:', errorMessage);
                    setGenerationError(errorMessage);
                }
            } else {
                // 비로그인 사용자: 로컬 스토리지에 저장하고 미리보기 페이지로 이동 (DB 저장 안 함)
                const tempData = {
                    title: title || '체험용 문서',
                    data: { debtorInfo, creditors, repaymentPlan }
                };
                localStorage.setItem('temp_case_data', JSON.stringify(tempData));

                setMessageType('success');
                setSaveMessage('문서가 생성되었습니다.');
                setTimeout(() => setSaveMessage(''), 2000);

                // 미리보기 페이지로 이동
                router.push('/documents/preview');
            }
        } catch (error: unknown) {
            console.error('Generation error:', error);
            const message = error instanceof Error ? error.message : '알 수 없는 오류';
            setGenerationError(message);
        } finally {
            setIsGenerating(false);
        }
    };


    const filteredLists = savedLists.filter(list => list.title.toLowerCase().includes(searchTerm.toLowerCase()));
    const itemsPerPage = 5;
    const totalPages = Math.ceil(filteredLists.length / itemsPerPage);
    const paginatedLists = filteredLists.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
    const escapedSearchTerm = escapeRegExp(searchTerm);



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
            <div className="case-workspace w-full max-w-5xl px-4 py-3 text-[#17365d] md:px-6">
                {/* 상단 도구 모음 + 단계 탭 */}
                <div className="sticky top-14 z-20 mb-3 overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white/95 backdrop-blur">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
                            <h1 className="whitespace-nowrap border-l-4 border-[#137975] pl-2 text-[18px] font-bold tracking-tight text-[#17365d]">
                                개인회생 서류 작성
                            </h1>
                            <input
                                type="text"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                aria-label="사건명"
                                placeholder="사건명 (미입력 시 자동 생성)"
                                className="w-full min-w-[180px] max-w-sm rounded-[3px] border border-[#bdc6d0] bg-[#fcfdfe] px-2 text-sm font-normal text-[#17365d] transition-colors placeholder:font-normal placeholder:text-[#7a8ba6] focus:border-[#137975] focus:outline-none"
                            />
                        </div>
                        {!isLoggedIn && (
                            <button
                                type="button"
                                onClick={handleLoadSampleData}
                                className="flex items-center gap-1.5 rounded-[3px] border border-[#137975] bg-[#e2f2f1] px-2.5 text-[13px] font-medium text-[#0d5c59] transition-colors hover:bg-[#d2eae8]"
                            >
                                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.384-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
                                </svg>
                                샘플데이터 입력(체험)
                            </button>
                        )}
                        {isLoggedIn && (
                            <div className="flex flex-wrap gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => { fetchSavedLists(); setSearchTerm(''); setCurrentPage(1); setShowLoadModal(true); }}
                                    className="rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-[13px] font-medium text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#f4f6f8]"
                                >
                                    불러오기
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSave}
                                    disabled={isSaving || !hasRequiredDebtorInfo}
                                    className={`rounded-[3px] border px-2.5 text-[13px] font-semibold transition-colors ${isSaving || !hasRequiredDebtorInfo
                                        ? 'cursor-not-allowed border-[#dce2e8] bg-[#f3f5f7] text-[#94a3b8]'
                                        : 'border-[#137975] bg-[#137975] text-white hover:border-[#0d605e] hover:bg-[#0d605e]'
                                        }`}
                                >
                                    {isSaving ? '저장 중...' : '저장'}
                                </button>
                                {loadedId && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setLoadedId(null);
                                            setTitle('');
                                            setCreditors([]);
                                            setDebtorInfo(createInitialDebtorInfo());
                                            setRepaymentPlan(createInitialRepaymentPlan());
                                            setActiveTab('debtor');
                                        }}
                                        className="rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-[13px] font-medium text-[#4b6086] transition-colors hover:border-[#137975] hover:text-[#17365d]"
                                    >
                                        새로작성
                                    </button>
                                )}
                            </div>
                        )}
                    </div>

                    {/* 탭 메뉴 */}
                    <div className="flex items-end gap-1 border-t border-[#dce2e8] bg-[#f4f6f8] px-3 pt-1.5" aria-label="서류 작성 단계">
                        <button
                            type="button"
                            aria-current={activeTab === 'debtor' ? 'step' : undefined}
                            onClick={() => setActiveTab('debtor')}
                            className={`whitespace-nowrap rounded-t-[3px]! rounded-b-none! border px-4 py-1 text-[13px] transition-colors ${activeTab === 'debtor'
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
                            className={`whitespace-nowrap rounded-t-[3px]! rounded-b-none! border px-4 py-1 text-[13px] transition-colors ${activeTab === 'creditor'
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
                            className={`whitespace-nowrap rounded-t-[3px]! rounded-b-none! border px-4 py-1 text-[13px] transition-colors ${activeTab === 'plan'
                                ? '-mb-px border-[#4b6086] border-b-white bg-white font-bold text-[#17365d] shadow-[inset_0_2px_0_0_#137975]'
                                : 'border-[#dce2e8] border-b-transparent bg-[#edf1f5] font-normal text-[#4b6086] hover:bg-white hover:text-[#17365d]'
                                }`}
                        >
                            3. 변제계획
                        </button>
                    </div>
                </div>

                {/* 저장 성공 메시지 */}
                {saveMessage && (
                    <div role={messageType === 'error' ? 'alert' : 'status'} className={`mb-3 rounded-[4px] border px-3 py-2 text-[13px] font-normal ${messageType === 'error' ? 'border-red-300 bg-red-50 text-red-800' : 'border-[#b9d9d7] bg-[#e2f2f1]/70 text-[#0d5c59]'}`}>
                        {saveMessage}
                    </div>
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

                {generationError && <p id="generation-error" tabIndex={-1} role="alert" className="my-3 rounded-[4px] border border-red-300 bg-red-50 p-3 text-sm text-red-800">{generationError}</p>}
                {/* 변제계획 탭 */}
                {
                    activeTab === 'plan' && (
                        <PlanInfoForm
                            repaymentPlan={repaymentPlan}
                            onChange={setRepaymentPlan}
                            onGenerate={handleGenerate}
                            isGenerating={isGenerating}
                            canGenerate={true}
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
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                        <div className="flex max-h-[80vh] w-full max-w-xl flex-col overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white shadow-xl">
                            <div className="border-b border-[#dce2e8] bg-[#f4f6f8] px-5 py-4">
                                <div className="mb-3 flex items-center justify-between">
                                    <h3 className="text-[15px] font-bold text-[#17365d]">저장된 목록 불러오기</h3>
                                    <button type="button" onClick={() => setShowLoadModal(false)} aria-label="닫기" className="rounded-[3px] p-1.5 text-[#4b6086] transition-colors hover:bg-[#e2e8f0] hover:text-[#17365d]">
                                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                                        </svg>
                                    </button>
                                </div>
                                <div className="relative">
                                    <input
                                        type="text"
                                        placeholder="검색어 입력 (사건명, 날짜 등)"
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
                            <div className="flex-1 space-y-2 overflow-y-auto p-4">
                                {isLoading ? (
                                    <div className="py-10 text-center text-sm text-[#4b6086]">로딩 중...</div>
                                ) : savedLists.length === 0 ? (
                                    <div className="py-10 text-center text-sm text-[#4b6086]">저장된 목록이 없습니다.</div>
                                ) : paginatedLists.length > 0 ? (
                                    paginatedLists.map(list => (
                                        <div
                                            key={list.id}
                                            onClick={() => handleLoad(list)}
                                            className="group flex cursor-pointer items-center justify-between rounded-[4px] border border-[#dce2e8] bg-white px-3.5 py-2.5 transition-all hover:border-[#137975] hover:bg-[#e2f2f1]/40"
                                        >
                                            <div>
                                                <p className="text-sm font-semibold text-[#17365d] group-hover:text-[#0d5c59]">
                                                    {(searchTerm ? list.title.split(new RegExp(`(${escapedSearchTerm})`, 'gi')) : [list.title]).map((part, i) =>
                                                        part.toLowerCase() === searchTerm.toLowerCase() && searchTerm
                                                            ? <span key={i} className="rounded-[2px] bg-[#e2f2f1] px-0.5 text-[#0d5c59]">{part}</span>
                                                            : part
                                                    )}
                                                </p>
                                                <p className="mt-1 text-xs text-[#4b6086]">
                                                    작성일: {new Date(list.updated_at).toLocaleDateString()} · 채권자 {Array.isArray(list.data) ? list.data.length : (list.data.creditors?.length || 0)}명
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                aria-label="삭제"
                                                onClick={(e) => handleDeleteList(list.id, e)}
                                                className="rounded-[3px] p-1.5 text-[#7a8ba6] opacity-0 transition-all hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
                                            >
                                                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                </svg>
                                            </button>
                                        </div>
                                    ))
                                ) : (
                                    <div className="py-10 text-center text-sm text-[#4b6086]">검색 결과가 없습니다.</div>
                                )}
                            </div>
                            {/* 페이지네이션 */}
                            {totalPages > 1 && (
                                <div className="flex items-center justify-center gap-4 border-t border-[#dce2e8] bg-[#f4f6f8] px-4 py-2.5">
                                    <button
                                        type="button"
                                        onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                        disabled={currentPage === 1}
                                        className="rounded-[3px] p-1.5 text-[#4b6086] transition-colors hover:bg-[#e2e8f0] disabled:opacity-30 disabled:hover:bg-transparent"
                                    >
                                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
                                        </svg>
                                    </button>
                                    <span className="text-[13px] font-medium text-[#4b6086]">
                                        {currentPage} / {totalPages}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                        disabled={currentPage === totalPages}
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
