'use client';

import React, { useEffect, useState } from 'react';
import { MainLayout } from '@/components/layout';

interface Inquiry {
    id: number;
    user_id: number | null;
    user_name: string | null;
    reply_email: string | null;
    title: string;
    content: string;
    created_at: string;
}

export default function AdminInquiriesPage() {
    const [inquiries, setInquiries] = useState<Inquiry[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');

    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 10;

    useEffect(() => {
        const fetchInquiries = async () => {
            try {
                const res = await fetch('/api/admin/inquiries');
                if (res.ok) {
                    const data = await res.json();
                    setInquiries(data);
                } else {
                    setError('문의 목록을 불러오는 중 오류가 발생했습니다.');
                }
            } catch {
                setError('서버와 통신 중 오류가 발생했습니다.');
            } finally {
                setIsLoading(false);
            }
        };

        fetchInquiries();
    }, []);

    // 페이지네이션 계산
    const totalPages = Math.ceil(inquiries.length / itemsPerPage);
    const startIndex = (currentPage - 1) * itemsPerPage;
    const currentInquiries = inquiries.slice(startIndex, startIndex + itemsPerPage);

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
                        <h1 className="border-l-4 border-[#137975] pl-2.5 text-xl font-bold text-[#17365d]">문의 확인</h1>
                        <p className="mt-1 text-[13px] text-[#4b6086]">사용자들이 남긴 문의 사항을 확인합니다.</p>
                    </div>
                    <span className="rounded-[3px] border border-[#b9d9d7] bg-[#e2f2f1] px-3 py-1 text-[13px] font-bold text-[#0d5c59] tabular-nums">
                        총 {inquiries.length}건
                    </span>
                </div>

                {error && (
                    <div role="alert" className="rounded-[4px] border border-red-300 bg-[#fff6f5] px-4 py-3 text-[13px] text-[#b42318]">
                        {error}
                    </div>
                )}

                {inquiries.length === 0 ? (
                    <div className="rounded-[4px] border border-[#dce2e8] bg-white py-16 text-center text-sm text-[#4b6086]">
                        접수된 문의가 없습니다.
                    </div>
                ) : (
                    <>
                        <div className="space-y-3">
                            {currentInquiries.map((inquiry) => (
                                <article key={inquiry.id} className="overflow-hidden rounded-[4px] border border-[#dce2e8] border-t-2 border-t-[#4b6086] bg-white">
                                    <div className="border-b border-[#dce2e8] bg-[#f4f6f8] px-4 py-3">
                                        <h2 className="text-[15px] font-bold text-[#17365d]">{inquiry.title}</h2>
                                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#4b6086]">
                                            <span className="rounded-[3px] bg-[#e2f2f1] px-2 py-0.5 font-semibold text-[#0d5c59]">
                                                {inquiry.user_name ? `${inquiry.user_name}님` : '비회원'}
                                            </span>
                                            {inquiry.reply_email && (
                                                <a
                                                    href={`mailto:${inquiry.reply_email}?subject=${encodeURIComponent(`[Court-Easy 답변] ${inquiry.title}`)}`}
                                                    className="inline-flex items-center gap-1 rounded-[3px] border border-[#bdc6d0] bg-white px-2 py-0.5 font-medium text-[#17365d] transition-colors hover:border-[#137975] hover:text-[#0d5c59]"
                                                    title="이메일로 답변 작성"
                                                >
                                                    회신: {inquiry.reply_email}
                                                </a>
                                            )}
                                            <span className="tabular-nums">
                                                {new Date(inquiry.created_at + (inquiry.created_at.includes('Z') ? '' : 'Z')).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="bg-white px-4 py-3.5">
                                        <pre className="whitespace-pre-wrap font-sans text-[13.5px] leading-relaxed text-[#17365d]">
                                            {inquiry.content}
                                        </pre>
                                    </div>
                                </article>
                            ))}
                        </div>

                        {/* 페이지네이션 UI */}
                        {totalPages > 1 && (
                            <div className="mt-4 flex items-center justify-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setCurrentPage(prev => Math.max(1, prev - 1));
                                        window.scrollTo(0, 0);
                                    }}
                                    disabled={currentPage === 1}
                                    className={`rounded-[3px] px-3 text-[13px] font-medium ${currentPage === 1
                                        ? 'cursor-not-allowed border border-[#dce2e8] bg-[#f3f5f7] text-[#94a3b8]'
                                        : 'border border-[#bdc6d0] bg-white text-[#17365d] hover:border-[#137975] hover:bg-[#e2f2f1]/60'
                                        }`}
                                >
                                    이전
                                </button>

                                <div className="flex gap-1">
                                    {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                                        <button
                                            type="button"
                                            key={page}
                                            onClick={() => {
                                                setCurrentPage(page);
                                                window.scrollTo(0, 0);
                                            }}
                                            className={`min-w-8 rounded-[3px] px-2.5 text-[13px] font-semibold ${page === currentPage
                                                ? 'border border-[#137975] bg-[#137975] text-white'
                                                : 'border border-[#bdc6d0] bg-white text-[#17365d] hover:border-[#137975] hover:bg-[#e2f2f1]/60'
                                                }`}
                                        >
                                            {page}
                                        </button>
                                    ))}
                                </div>

                                <button
                                    type="button"
                                    onClick={() => {
                                        setCurrentPage(prev => Math.min(totalPages, prev + 1));
                                        window.scrollTo(0, 0);
                                    }}
                                    disabled={currentPage === totalPages}
                                    className={`rounded-[3px] px-3 text-[13px] font-medium ${currentPage === totalPages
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
