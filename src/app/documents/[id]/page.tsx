'use client';

import React, { useCallback, useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { DocumentViewer } from '@/components/ui/DocumentViewer';
import { MainLayout } from '@/components/layout';
import { escapeHTML } from '@/lib/html';
import {
    buildRehabilitationHwpxFromHtml,
    downloadHwpxBlob,
    rehabilitationHwpxFilename,
} from '@/lib/rehabilitation-hwpx';

interface DocumentDetail {
    id: number;
    creditor_id: number;
    title: string;
    html_preview: string;
    created_at: string;
    snapshot_data?: import("@/lib/document-service").DocumentData;
    repayment_plan_html: string;
    is_legacy?: boolean;
    changes?: string;
}

type TabType = 'creditor-list' | 'repayment-plan' | 'changes';

const FIELD_NAME_MAP: Record<string, string> = {
    // Repayment Plan
    'repaymentPlan.monthlyAverageIncome': '월 평균 수입',
    'repaymentPlan.monthlyAverageLivingCost': '월 평균 생계비',
    'repaymentPlan.monthlyAverageAvailableIncome': '월 평균 가용소득',
    'repaymentPlan.monthlyTrusteeFee': '월 회생위원 보수',
    'repaymentPlan.otherEstateClaims': '기타 재단채권',
    'repaymentPlan.monthlyActualAvailableIncome': '월 실제 가용소득',
    'repaymentPlan.repaymentCount': '변제 횟수',
    'repaymentPlan.totalActualAvailableIncome': '총 실제 변제예정액',
    'repaymentPlan.liquidationValue': '청산가치',
    'repaymentPlan.seizedReservesAmount': '압류적립금',
    'repaymentPlan.companyName': '근무처',
    'repaymentPlan.incomeType': '소득유형',
    'repaymentPlan.dependentsCount': '부양가족 수',
    'repaymentPlan.adjustedLivingCost': '조정 생계비',
    'repaymentPlan.trusteeFee.preConfirmation': '회생위원 보수(인가전)',
    'repaymentPlan.trusteeFee.postConfirmationRate': '회생위원 보수율',
    'repaymentPlan.repaymentPeriod.months': '변제 기간(월)',

    // Creditor
    'name': '채권자명',
    'principal': '원금',
    'interest': '이자',
    'interestRate': '이율',
    'baseDate': '산정기준일',
    'reason': '채권발생원인',
    'isSecured': '별제권 여부',
    'isSubrogated': '대위변제 여부',
    'isPreferential': '우선변제 여부',
    'address': '주소',
    'phone': '전화번호',
    'fax': '팩스',
    'number': '채권번호',

    // Subrogated/Secured details
    'subrogationData.name': '대위변제자명',
    'subrogationData.principal': '대위변제 원금',
    'securedData.currentAmount': '채권현재액',
    'securedData.maxAmount': '채권최고액',
    'securedData.expectedRepaymentAmount': '별제권행사 변제예상액',
    'securedData.securedRehabilitationAmount': '담보부회생채권액',
    'securedData.unrepayableAmount': '별제권행사 변제불능액',
    'securedData.collateralObject': '담보목적물',
    'securedData.securedRightDetails': '별제권 내용',
    'securedData.expectedLiquidationValue': '환가예상액',
};

export default function DocumentDetailPage() {
    const router = useRouter();
    const params = useParams();
    const documentId = params.id as string;
    const [document, setDocument] = useState<DocumentDetail | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<TabType>('creditor-list');
    const [repaymentPlanHtml, setRepaymentPlanHtml] = useState<string>('');

    const fetchDocument = useCallback(async () => {
        try {
            const res = await fetch(`/api/documents/${documentId}`);
            if (res.ok) {
                const data = await res.json();
                setDocument(data);
                setRepaymentPlanHtml(data.repayment_plan_html);
            } else {
                alert('문서를 불러올 수 없습니다.');
                router.push('/case-list');
            }
        } catch (error) {
            console.error('Failed to fetch document:', error);
            alert('문서를 불러오는 중 오류가 발생했습니다.');
        } finally {
            setIsLoading(false);
        }
    }, [documentId, router]);

    useEffect(() => {
        if (documentId) {
            setRepaymentPlanHtml('');
            setIsLoading(true);
            void fetchDocument();
        }
    }, [documentId, fetchDocument]);

    const handlePrint = () => {
        // activeTab에 따라 대상 결정
        let targetSelector = '';
        let titleName = '';

        if (activeTab === 'repayment-plan') {
            if (!repaymentPlanHtml) {
                alert('변제계획안이 아직 생성되지 않았습니다.');
                return;
            }
            targetSelector = '#repayment-plan-content';
            titleName = '변제계획안';
        } else if (activeTab === 'creditor-list') {
            targetSelector = '#creditor-list-content';
            titleName = '채권자목록';
            // 미리보기 HTML이 있는지 확인
            if (!document?.html_preview) {
                alert('문서 내용을 찾을 수 없습니다.');
                return;
            }
        } else {
            alert('인쇄할 수 없는 탭입니다.');
            return;
        }

        // 화면에 렌더링된 요소에서 HTML 가져오기 (스타일 적용된 상태)
        // 만약 렌더링되지 않았으면 저장된 원본 사용
        const targetElement = window.document.querySelector(targetSelector);
        const contentHtml = targetElement ? targetElement.innerHTML : (activeTab === 'creditor-list' ? document?.html_preview || '' : repaymentPlanHtml);

        // 날짜 및 채무자명 포맷팅
        const today = new Date();
        const dateStr = today.getFullYear() + String(today.getMonth() + 1).padStart(2, '0') + String(today.getDate()).padStart(2, '0');
        const debtorName = document?.snapshot_data?.debtorInfo?.name || '채무자';
        const finalFileName = `${titleName}_${debtorName}_${dateStr}`;


        const printWindow = window.open('', '_blank');
        if (printWindow) {
            // 현재 페이지의 스타일(Tailwind 등)을 모두 복사하여 인쇄 창에 적용
            const styles = Array.from(window.document.querySelectorAll('style, link[rel="stylesheet"]'))
                .map(node => node.outerHTML)
                .join('');

            printWindow.document.write(`
                <!DOCTYPE html>
                <html lang="ko">
                <head>
                    <meta charset="UTF-8">
                    <title>${escapeHTML(finalFileName)}</title>
                    ${styles}
                    <style>
                        body { margin: 0; padding: 20px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                        /* 인쇄 시 불필요한 스크롤바 숨김, 여백 설정 */
                        @media print {
                            body { -webkit-print-color-adjust: exact; }
                            @page { margin: 10mm; }
                        }
                    </style>
                </head>
                <body>
                    ${contentHtml}
                    <script>
                        // 이미지나 폰트 로딩 대기 후 인쇄
                        window.onload = () => {
                            setTimeout(() => {
                                window.print();
                            }, 500);
                        };
                    </script>
                </body>
                </html>
            `);
            printWindow.document.close();
            // printWindow.focus(); // 일부 브라우저 보안 정책상 필요할 수 있음
        }
    };



    const handleDownloadHwpx = () => {
        if (activeTab === 'changes') {
            alert('변경사항 탭은 HWPX 저장을 지원하지 않습니다.');
            return;
        }
        const html = activeTab === 'creditor-list' ? document?.html_preview || '' : repaymentPlanHtml;
        if (!html) {
            alert('문서 내용을 찾을 수 없습니다.');
            return;
        }
        const debtorName = document?.snapshot_data?.debtorInfo?.name || '';
        const docTitle = activeTab === 'creditor-list' ? '개인회생채권자목록' : '변제계획안';
        const bytes = buildRehabilitationHwpxFromHtml(html, {
            title: debtorName ? `${docTitle} (${debtorName})` : docTitle,
        });
        downloadHwpxBlob(bytes, rehabilitationHwpxFilename(activeTab, debtorName));
    };

    const formatChangeLog = (log: string) => {
        if (!log) return '';
        let formatted = log;
        Object.entries(FIELD_NAME_MAP).forEach(([key, label]) => {
            // "key 수정" or "key: value" pattern replacement
            // Use global regex to replace all occurrences
            // Escape dots in key for regex
            const escapedKey = key.replace(/\./g, '\\.');

            // Regex to match the key when it's just the key name (e.g. in "key modified")
            // or followed by colon/value
            const regex = new RegExp(escapedKey, 'g');
            formatted = formatted.replace(regex, label);
        });
        return formatted;
    };

    if (isLoading) {
        return (
            <MainLayout wide>
                <div className="flex items-center justify-center py-20">
                    <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-[#137975]"></div>
                </div>
            </MainLayout>
        );
    }

    if (!document) {
        return (
            <MainLayout wide>
                <div className="py-20 text-center">
                    <p className="text-sm text-[#4b6086]">문서를 찾을 수 없습니다.</p>
                </div>
            </MainLayout>
        );
    }

    return (
        <MainLayout wide>
            <div className="case-workspace w-full max-w-5xl px-2.5 py-3 text-[#17365d] sm:px-4 md:px-6">
                {/* 상단 통합 도구 모음 + 문서 탭 */}
                <div className="mb-3 overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white/95 backdrop-blur md:sticky md:top-14 md:z-20 print:hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <div className="flex w-full min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1 sm:w-auto sm:flex-1">
                            <h1 className="min-w-0 break-words border-l-4 border-[#137975] pl-2 text-[16px] font-bold leading-snug tracking-tight text-[#17365d] sm:text-[18px]">
                                {document.title}
                            </h1>
                            <span className="text-xs font-normal text-[#4b6086]">
                                생성일: {new Date(document.created_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}
                            </span>
                        </div>
                        <div className="grid w-full grid-cols-3 gap-1.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                            <button
                                type="button"
                                onClick={() => router.push('/case-list')}
                                className="flex items-center justify-center rounded-[3px] border border-[#bdc6d0] bg-white px-2 text-xs font-medium text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#f4f6f8] sm:px-2.5 sm:text-[13px]"
                            >
                                목록으로
                            </button>
                            <button
                                type="button"
                                onClick={handleDownloadHwpx}
                                disabled={activeTab === 'changes'}
                                title={activeTab === 'changes' ? '채권자목록 또는 변제계획안 탭에서 저장할 수 있습니다.' : undefined}
                                className={`inline-flex items-center justify-center gap-1 rounded-[3px] border px-2 text-xs font-semibold transition-colors sm:gap-1.5 sm:px-2.5 sm:text-[13px] ${activeTab === 'changes'
                                    ? 'cursor-not-allowed border-[#dce2e8] bg-[#f3f5f7] text-[#94a3b8]'
                                    : 'border-[#137975] bg-[#e2f2f1] text-[#0d5c59] hover:bg-[#d2eae8]'
                                    }`}
                            >
                                <svg className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                </svg>
                                HWPX 저장
                            </button>
                            <button
                                type="button"
                                onClick={handlePrint}
                                disabled={activeTab === 'changes'}
                                className={`inline-flex items-center justify-center gap-1 rounded-[3px] border px-2 text-xs font-semibold transition-colors sm:gap-1.5 sm:px-3 sm:text-[13px] ${activeTab === 'changes'
                                    ? 'cursor-not-allowed border-[#dce2e8] bg-[#f3f5f7] text-[#94a3b8]'
                                    : 'border-[#137975] bg-[#137975] text-white hover:border-[#0d605e] hover:bg-[#0d605e]'
                                    }`}
                                title={activeTab === 'changes' ? '채권자목록 또는 변제계획안 탭에서 인쇄할 수 있습니다.' : "인쇄 창에서 'PDF로 저장'을 선택할 수 있습니다."}
                            >
                                <svg className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                                </svg>
                                인쇄
                            </button>
                        </div>
                    </div>

                    {/* 폴더형 문서 탭 */}
                    <div className="flex items-end gap-1 border-t border-[#dce2e8] bg-[#f4f6f8] px-2 pt-1.5 sm:px-3" role="tablist" aria-label="문서 항목 선택">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'creditor-list'}
                            onClick={() => setActiveTab('creditor-list')}
                            className={`flex-1 whitespace-nowrap rounded-t-[3px]! rounded-b-none! border px-2 py-1 text-center text-[13px] transition-colors sm:flex-none sm:px-4 ${activeTab === 'creditor-list'
                                ? '-mb-px border-[#4b6086] border-b-white bg-white font-bold text-[#17365d] shadow-[inset_0_2px_0_0_#137975]'
                                : 'border-[#dce2e8] border-b-transparent bg-[#edf1f5] font-normal text-[#4b6086] hover:bg-white hover:text-[#17365d]'
                                }`}
                        >
                            채권자목록
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'repayment-plan'}
                            onClick={() => setActiveTab('repayment-plan')}
                            className={`flex-1 whitespace-nowrap rounded-t-[3px]! rounded-b-none! border px-2 py-1 text-center text-[13px] transition-colors sm:flex-none sm:px-4 ${activeTab === 'repayment-plan'
                                ? '-mb-px border-[#4b6086] border-b-white bg-white font-bold text-[#17365d] shadow-[inset_0_2px_0_0_#137975]'
                                : 'border-[#dce2e8] border-b-transparent bg-[#edf1f5] font-normal text-[#4b6086] hover:bg-white hover:text-[#17365d]'
                                }`}
                        >
                            변제계획안
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'changes'}
                            onClick={() => setActiveTab('changes')}
                            className={`flex-1 whitespace-nowrap rounded-t-[3px]! rounded-b-none! border px-2 py-1 text-center text-[13px] transition-colors sm:flex-none sm:px-4 ${activeTab === 'changes'
                                ? '-mb-px border-[#4b6086] border-b-white bg-white font-bold text-[#17365d] shadow-[inset_0_2px_0_0_#137975]'
                                : 'border-[#dce2e8] border-b-transparent bg-[#edf1f5] font-normal text-[#4b6086] hover:bg-white hover:text-[#17365d]'
                                }`}
                        >
                            변경사항
                        </button>
                    </div>
                </div>

                {document.is_legacy && (
                    <p className="mb-3 rounded-[4px] border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
                        이전 형식의 문서입니다. 저장된 입력값에 현재 계산식을 적용해 표시합니다. 확정본이 필요하면 사건에서 새 문서를 생성해주세요.
                    </p>
                )}

                {/* 문서 미리보기 */}
                {activeTab !== 'changes' ? (
                    <DocumentViewer>
                        <div id={activeTab === 'creditor-list' ? 'creditor-list-content' : 'repayment-plan-content'} dangerouslySetInnerHTML={{
                            __html: activeTab === 'creditor-list' ? document.html_preview : repaymentPlanHtml
                        }} />
                    </DocumentViewer>
                ) : (
                    <section className="rounded-[4px] border border-[#dce2e8] bg-white p-4">
                        <h2 className="mb-3 flex items-center gap-1.5 border-b border-[#4b6086] pb-1.5 text-sm font-bold text-[#17365d]">
                            <span aria-hidden="true" className="text-[#137975]">▪</span>
                            변경 이력
                        </h2>
                        {document.changes ? (
                            <pre className="whitespace-pre-wrap rounded-[3px] border border-[#dce2e8] bg-[#f4f6f8] p-4 font-mono text-[13px] leading-relaxed text-[#17365d]">
                                {formatChangeLog(document.changes)}
                            </pre>
                        ) : (
                            <p className="py-8 text-center text-sm text-[#4b6086]">변경 이력이 없습니다.</p>
                        )}
                    </section>
                )}
            </div>
        </MainLayout>
    );
}
