'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { DocumentViewer } from '@/components/ui/DocumentViewer';
import { MainLayout } from '@/components/layout';
import { useAuth } from '@/components/auth/AuthProvider';
import { enrichDocumentData, generateDocumentHTML } from '@/lib/document-service';
import { generateRepaymentPlanHTML } from '@/lib/repayment-plan-service';
import {
    buildRehabilitationHwpxFromHtml,
    downloadHwpxBlob,
    rehabilitationHwpxFilename,
} from '@/lib/rehabilitation-hwpx';

export default function DocumentPreviewPage() {
    const router = useRouter();
    const { user } = useAuth();
    const [title, setTitle] = useState('문서 미리보기');
    const [debtorName, setDebtorName] = useState('');
    const [isExamplePreview, setIsExamplePreview] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<'creditor-list' | 'repayment-plan'>('creditor-list');
    const [creditorListHtml, setCreditorListHtml] = useState('');
    const [repaymentPlanHtml, setRepaymentPlanHtml] = useState('');

    useEffect(() => {
        const loadData = async () => {
            try {
                const storedData = localStorage.getItem('temp_case_data');
                if (!storedData) {
                    alert('데이터가 없습니다. 다시 입력해주세요.');
                    router.push('/case-input');
                    return;
                }

                const rawData = JSON.parse(storedData);
                const { title, data, exampleId } = rawData;
                setTitle(title || '문서 미리보기');
                setIsExamplePreview(Boolean(exampleId));

                // 1. 데이터 강화
                const enrichedData = enrichDocumentData(data);
                setDebtorName(enrichedData.debtorInfo?.name || '');

                // 2. 채권자 목록 HTML 생성
                const html1 = generateDocumentHTML(title || '체험용 문서', enrichedData);
                setCreditorListHtml(html1);

                // 3. 변제계획안 HTML 생성
                // 기준 중위 소득 등은 이미 입력 단계에서 가져왔다고 가정하거나, 필요시 여기서 fetch 가능
                const creationDate = new Date().toLocaleDateString('ko-KR', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric'
                });

                const html2 = generateRepaymentPlanHTML({
                    debtorInfo: enrichedData.debtorInfo,
                    creditors: enrichedData.creditors,
                    repaymentPlan: enrichedData.repaymentPlan,
                    creationDate
                });
                setRepaymentPlanHtml(html2);

            } catch (error) {
                console.error('Preview generation error:', error);
                alert('문서 생성 중 오류가 발생했습니다.');
            } finally {
                setIsLoading(false);
            }
        };

        loadData();
    }, [router]);

    const handleDownloadHwpx = () => {
        const html = activeTab === 'creditor-list' ? creditorListHtml : repaymentPlanHtml;
        if (!html) {
            alert('문서 내용을 찾을 수 없습니다.');
            return;
        }
        const docTitle = activeTab === 'creditor-list' ? '개인회생채권자목록' : '변제계획안';
        const bytes = buildRehabilitationHwpxFromHtml(html, {
            title: debtorName ? `${docTitle} (${debtorName})` : docTitle,
        });
        downloadHwpxBlob(bytes, rehabilitationHwpxFilename(activeTab, debtorName));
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

    return (
        <MainLayout wide>
            <div className="case-workspace w-full max-w-5xl px-2.5 py-3 text-[#17365d] sm:px-4 md:px-6">
                {/* 상단 통합 도구 모음 + 문서 탭 */}
                <div className="mb-3 overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white/95 backdrop-blur md:sticky md:top-14 md:z-20 print:hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:flex-1">
                            <h1 className="min-w-0 break-words border-l-4 border-[#137975] pl-2 text-[16px] font-bold leading-snug tracking-tight text-[#17365d] sm:text-[18px]">
                                {title}
                            </h1>
                            <span className="shrink-0 rounded-[3px] border border-[#b9d9d7] bg-[#e2f2f1] px-2 py-0.5 text-xs font-semibold text-[#0d5c59]">
                                {isExamplePreview ? '예시 미리보기' : '임시 미리보기'}
                            </span>
                        </div>
                        <div className="grid w-full grid-cols-3 gap-1.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                            <button
                                type="button"
                                onClick={() => router.push('/case-input?load_temp=true')}
                                className="inline-flex items-center justify-center gap-1 rounded-[3px] border border-[#bdc6d0] bg-white px-2 text-xs font-medium text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#f4f6f8] sm:gap-1.5 sm:px-2.5 sm:text-[13px]"
                            >
                                <svg className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                </svg>
                                수정하기
                            </button>
                            <button
                                type="button"
                                onClick={handleDownloadHwpx}
                                className="inline-flex items-center justify-center gap-1 rounded-[3px] border border-[#137975] bg-[#e2f2f1] px-2 text-xs font-semibold text-[#0d5c59] transition-colors hover:bg-[#d2eae8] sm:gap-1.5 sm:px-2.5 sm:text-[13px]"
                            >
                                <svg className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                </svg>
                                HWPX 저장
                            </button>
                            <button
                                type="button"
                                onClick={() => window.print()}
                                title="인쇄 창에서 'PDF로 저장'을 선택할 수 있습니다."
                                className="inline-flex items-center justify-center gap-1 rounded-[3px] border border-[#137975] bg-[#137975] px-2 text-xs font-semibold text-white transition-colors hover:border-[#0d605e] hover:bg-[#0d605e] sm:gap-1.5 sm:px-3 sm:text-[13px]"
                            >
                                <svg className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                                </svg>
                                인쇄
                            </button>
                        </div>
                    </div>

                    {/* 폴더형 문서 탭 */}
                    <div className="flex items-end gap-1 border-t border-[#dce2e8] bg-[#f4f6f8] px-2 pt-1.5 sm:px-3" role="tablist" aria-label="미리보기 문서 선택">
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
                    </div>
                </div>

                {/* 회원가입 유도 배너 (비로그인 사용자만 표시) */}
                {!user && (
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#b9d9d7] border-l-[3px] border-l-[#137975] bg-[#e2f2f1]/60 px-3 py-2 text-xs text-[#17365d] sm:text-[13px] print:hidden">
                        <p className="min-w-0">
                            <strong className="font-semibold text-[#0d5c59]">사건을 저장하고 이어서 작성하세요.</strong>{' '}
                            <span className="text-[#4b6086]">회원가입 후 저장하면 언제든지 다시 불러와 수정·생성할 수 있습니다.</span>
                        </p>
                        <Link
                            href="/auth/signup"
                            className="shrink-0 whitespace-nowrap font-semibold text-[#0d5c59] underline-offset-2 hover:underline"
                        >
                            회원가입하러 가기 &rarr;
                        </Link>
                    </div>
                )}

                <DocumentViewer>
                    <div className="document-preview prose max-w-none" dangerouslySetInnerHTML={{
                        __html: activeTab === 'creditor-list' ? creditorListHtml : repaymentPlanHtml
                    }} />
                </DocumentViewer>

                <style jsx global>{`
                    /* 문서 스타일 */
                    .document-preview table {
                        width: 100%;
                        border-collapse: collapse;
                        margin-bottom: 1rem;
                        font-size: 13px;
                    }
                    .document-preview th, .document-preview td {
                        border: 1px solid #444;
                        padding: 6px 8px;
                        line-height: 1.4;
                    }
                    .document-preview th {
                        background-color: #f3f4f6;
                        font-weight: bold;
                        text-align: center;
                    }
                    .document-preview h1 {
                        font-size: 24px;
                        font-weight: bold;
                        text-align: center;
                        margin-bottom: 30px;
                        margin-top: 20px;
                    }
                    .document-preview h2 {
                        font-size: 16px;
                        font-weight: bold;
                        margin-top: 24px;
                        margin-bottom: 12px;
                    }
                    .document-preview .text-right { text-align: right; }
                    .document-preview .text-center { text-align: center; }
                    .document-preview .center { text-align: center; }
                    .document-preview .left-align { text-align: left; }
                
                    @media print {
                        body * {
                            visibility: hidden;
                        }
                        .document-preview, .document-preview * {
                            visibility: visible;
                        }
                        .document-preview {
                            position: absolute;
                            left: 0;
                            top: 0;
                            width: 100%;
                            padding: 20px;
                        }
                    }
                `}</style>
            </div>
        </MainLayout>
    );
}
