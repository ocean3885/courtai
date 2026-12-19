'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/AuthProvider';
import { MainLayout } from '@/components/layout';

const TITLE_MAX = 200;
const CONTENT_MAX = 10000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function InquiryPage() {
    const { user } = useAuth();
    const router = useRouter();
    const [title, setTitle] = useState('');
    const [content, setContent] = useState('');
    const [replyEmail, setReplyEmail] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');
    const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
    const [isSubmitted, setIsSubmitted] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMessage('');

        const trimmedTitle = title.trim();
        const trimmedContent = content.trim();
        const trimmedEmail = replyEmail.trim();

        if (!trimmedTitle) {
            setErrorMessage('제목을 입력해 주세요.');
            return;
        }
        if (trimmedTitle.length > TITLE_MAX) {
            setErrorMessage(`제목은 ${TITLE_MAX}자 이하로 입력해 주세요.`);
            return;
        }
        if (!trimmedContent) {
            setErrorMessage('문의 내용을 입력해 주세요.');
            return;
        }
        if (trimmedContent.length > CONTENT_MAX) {
            setErrorMessage(`문의 내용은 ${CONTENT_MAX.toLocaleString('ko-KR')}자 이하로 입력해 주세요.`);
            return;
        }
        if (trimmedEmail && !EMAIL_RE.test(trimmedEmail)) {
            setErrorMessage('올바른 이메일 주소를 입력해 주세요.');
            return;
        }

        setIsSubmitting(true);

        try {
            const res = await fetch('/api/inquiries', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    title: trimmedTitle,
                    content: trimmedContent,
                    replyEmail: trimmedEmail || undefined,
                }),
            });

            if (res.ok) {
                setSubmittedEmail(trimmedEmail || null);
                setIsSubmitted(true);
                setTitle('');
                setContent('');
                setReplyEmail('');
            } else {
                const data = await res.json();
                setErrorMessage(data.error || '접수 중 오류가 발생했습니다.');
            }
        } catch {
            setErrorMessage('서버와 통신 중 오류가 발생했습니다.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleWriteAnother = () => {
        setIsSubmitted(false);
        setSubmittedEmail(null);
        setErrorMessage('');
    };

    return (
        <MainLayout wide>
            <div className="case-workspace w-full max-w-3xl space-y-4 px-4 py-5 text-[#17365d] md:px-7">
                <div className="border-b border-[#dce2e8] pb-3">
                    <h1 className="border-l-4 border-[#137975] pl-2.5 text-xl font-bold text-[#17365d]">문의하기</h1>
                    <p className="mt-1 text-[13px] text-[#4b6086]">사용 중 궁금한 점이나 개선 의견을 남겨주세요.</p>
                </div>

                {isSubmitted ? (
                    <section
                        role="status"
                        className="rounded-[4px] border border-[#b9d9d7] border-t-2 border-t-[#137975] bg-white p-6"
                    >
                        <h2 className="text-base font-bold text-[#0d5c59]">문의가 접수되었습니다.</h2>
                        <p className="mt-2 text-[13.5px] leading-relaxed text-[#17365d]">
                            관리자가 내용을 확인한 뒤 순차적으로 검토하겠습니다.
                            {submittedEmail ? (
                                <>
                                    <br />
                                    답변은 입력하신 이메일(<strong className="font-semibold text-[#0d5c59]">{submittedEmail}</strong>)로 회신드립니다.
                                </>
                            ) : (
                                <>
                                    <br />
                                    <span className="text-[#4b6086]">회신 이메일이 입력되지 않아 별도 답변 발송이 어렵습니다.</span>
                                </>
                            )}
                        </p>
                        <div className="mt-5 flex flex-wrap gap-2">
                            <Link
                                href="/"
                                className="inline-flex items-center rounded-[3px] bg-[#137975] px-4 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e]"
                            >
                                홈으로 이동
                            </Link>
                            <button
                                type="button"
                                onClick={handleWriteAnother}
                                className="rounded-[3px] border border-[#bdc6d0] bg-white px-4 py-1.5 text-[13px] font-semibold text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#e2f2f1]/60"
                            >
                                추가 문의 작성
                            </button>
                        </div>
                    </section>
                ) : (
                    <>
                        <div className="rounded-[4px] border border-[#b9d9d7] border-l-[3px] border-l-[#137975] bg-[#e2f2f1]/50 px-3.5 py-2.5 text-[13px] text-[#17365d]">
                            {user ? (
                                <p>
                                    <strong className="font-semibold text-[#0d5c59]">운영자에게 문의가 접수됩니다.</strong>{' '}
                                    이메일 회신을 원하시면 아래 <strong className="font-semibold">회신 이메일</strong>을 입력해 주세요.
                                </p>
                            ) : (
                                <p>
                                    비회원도 <strong className="font-semibold text-[#0d5c59]">운영자에게 문의를 접수</strong>할 수 있습니다. 답변 회신이 필요하시면{' '}
                                    <strong className="font-semibold">회신 이메일</strong>을 입력하거나{' '}
                                    <Link href="/auth/login" className="font-semibold text-[#137975] underline">로그인</Link> 후 이용해 주세요.
                                </p>
                            )}
                        </div>

                        <div className="rounded-[4px] border border-[#dce2e8] border-t-2 border-t-[#4b6086] bg-white p-5">
                            {errorMessage && (
                                <div role="alert" className="mb-4 rounded-[3px] border border-red-300 bg-[#fff6f5] px-3 py-2 text-[13px] text-[#b42318]">
                                    {errorMessage}
                                </div>
                            )}

                            <form onSubmit={handleSubmit} className="space-y-4">
                                <div>
                                    <div className="mb-1 flex items-baseline justify-between gap-2">
                                        <label htmlFor="inquiry-title" className="text-[13px] font-semibold text-[#4b6086]">
                                            제목 <span className="text-[#b42318]">*</span>
                                        </label>
                                        <span className="text-xs text-[#7a8ba6] tabular-nums">
                                            {title.length} / {TITLE_MAX}
                                        </span>
                                    </div>
                                    <input
                                        id="inquiry-title"
                                        type="text"
                                        value={title}
                                        onChange={(e) => setTitle(e.target.value)}
                                        maxLength={TITLE_MAX}
                                        required
                                        placeholder="제목을 입력해 주세요"
                                        className="block w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 py-1.5 text-sm text-[#17365d] outline-none transition placeholder:text-slate-400 focus:border-[#137975] focus:ring-2 focus:ring-[#e2f2f1]"
                                    />
                                </div>

                                <div>
                                    <label htmlFor="inquiry-reply-email" className="mb-1 block text-[13px] font-semibold text-[#4b6086]">
                                        회신 이메일 <span className="text-xs font-normal text-[#7a8ba6]">(선택 · 답변 수신용)</span>
                                    </label>
                                    <input
                                        id="inquiry-reply-email"
                                        type="email"
                                        value={replyEmail}
                                        onChange={(e) => setReplyEmail(e.target.value)}
                                        maxLength={254}
                                        autoComplete="email"
                                        placeholder="예: name@example.com"
                                        className="block w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 py-1.5 text-sm text-[#17365d] outline-none transition placeholder:text-slate-400 focus:border-[#137975] focus:ring-2 focus:ring-[#e2f2f1]"
                                    />
                                    <p className="mt-1 text-xs text-[#4b6086]">
                                        입력하시면 관리자가 해당 주소로 답변을 회신드립니다.
                                    </p>
                                </div>

                                <div>
                                    <div className="mb-1 flex items-baseline justify-between gap-2">
                                        <label htmlFor="inquiry-content" className="text-[13px] font-semibold text-[#4b6086]">
                                            내용 <span className="text-[#b42318]">*</span>
                                        </label>
                                        <span className="text-xs text-[#7a8ba6] tabular-nums">
                                            {content.length.toLocaleString('ko-KR')} / {CONTENT_MAX.toLocaleString('ko-KR')}
                                        </span>
                                    </div>
                                    <textarea
                                        id="inquiry-content"
                                        value={content}
                                        onChange={(e) => setContent(e.target.value)}
                                        maxLength={CONTENT_MAX}
                                        required
                                        rows={10}
                                        placeholder="문의하실 내용을 상세히 입력해 주세요"
                                        className="block w-full resize-none rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 py-2 text-sm text-[#17365d] outline-none transition placeholder:text-slate-400 focus:border-[#137975] focus:ring-2 focus:ring-[#e2f2f1]"
                                    />
                                </div>

                                <div className="flex items-center justify-end gap-2 border-t border-[#dce2e8] pt-4">
                                    <button
                                        type="button"
                                        onClick={() => router.back()}
                                        disabled={isSubmitting}
                                        className="rounded-[3px] border border-[#bdc6d0] bg-white px-4 py-1.5 text-[13px] font-semibold text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#f4f6f8] disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        취소
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isSubmitting}
                                        className="rounded-[3px] bg-[#137975] px-5 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e] disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        {isSubmitting ? '접수 중...' : '문의 접수하기'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </>
                )}
            </div>
        </MainLayout>
    );
}
