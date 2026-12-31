import React, { useEffect, useState } from 'react';
import { formatCurrency, parseCurrency } from '../utils';

interface WageBusinessData {
    wageName: string;
    wageAmount: number;
    businessName: string;
    businessAmount: number;
}

interface WageBusinessModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: (data: WageBusinessData) => void;
    initialData?: WageBusinessData;
}

function WageBusinessModalContent({
    onClose,
    onConfirm,
    initialData
}: Omit<WageBusinessModalProps, 'isOpen'>) {
    const [wageName, setWageName] = useState(initialData?.wageName || '');
    const [wageAmount, setWageAmount] = useState(initialData?.wageAmount || 0);
    const [businessName, setBusinessName] = useState(initialData?.businessName || '');
    const [businessAmount, setBusinessAmount] = useState(initialData?.businessAmount || 0);

    const handleConfirm = () => {
        if (!wageName.trim() || !businessName.trim()) {
            alert('업체명을 모두 입력해주세요.');
            return;
        }
        onConfirm({
            wageName,
            wageAmount,
            businessName,
            businessAmount
        });
    };

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    const inputClass =
        'w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-sm font-normal text-[#17365d] placeholder:text-[#8b9bb4] focus:border-[#137975] focus:outline-none';
    const labelClass = 'mb-1 block text-[13px] font-medium text-[#4b6086]';

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2.5 sm:p-4"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="소득 상세 입력 (급여 + 영업)"
                onClick={(e) => e.stopPropagation()}
                className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white shadow-xl"
            >
                <div className="flex shrink-0 items-center justify-between border-b border-[#dce2e8] bg-[#f4f6f8] px-4 py-3">
                    <h3 className="text-[15px] font-bold text-[#17365d]">소득 상세 입력 (급여 + 영업)</h3>
                    <button type="button" onClick={onClose} aria-label="닫기" className="rounded-[3px] p-1 text-[#4b6086] transition-colors hover:bg-[#e2e8f0] hover:text-[#17365d]">
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto p-3.5 sm:p-4">
                    {/* 급여 소득 섹션 */}
                    <div className="rounded-[4px] border border-[#b9d9d7] bg-[#f0f7f7] p-3">
                        <h4 className="mb-2 flex items-center gap-1.5 text-[13px] font-bold text-[#0d5c59]">
                            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                            </svg>
                            근무(급여) 소득
                        </h4>
                        <div className="space-y-2">
                            <div>
                                <label htmlFor={`WageBusinessModal--1`} className={labelClass}>근무업체명</label>
                                <input
                                    id={`WageBusinessModal--1`}
                                    type="text"
                                    value={wageName}
                                    onChange={(e) => setWageName(e.target.value)}
                                    placeholder="예: 삼성전자"
                                    className={inputClass}
                                />
                            </div>
                            <div>
                                <label htmlFor={`WageBusinessModal--2`} className={labelClass}>월평균 수입</label>
                                <input
                                    id={`WageBusinessModal--2`}
                                    type="text"
                                    value={formatCurrency(wageAmount)}
                                    onChange={(e) => setWageAmount(parseCurrency(e.target.value))}
                                    placeholder="0"
                                    className={`${inputClass} text-right tabular-nums`}
                                />
                            </div>
                        </div>
                    </div>

                    {/* 영업 소득 섹션 */}
                    <div className="rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] p-3">
                        <h4 className="mb-2 flex items-center gap-1.5 text-[13px] font-bold text-[#17365d]">
                            <svg className="h-4 w-4 text-[#137975]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                            </svg>
                            운영(영업) 소득
                        </h4>
                        <div className="space-y-2">
                            <div>
                                <label htmlFor={`WageBusinessModal--3`} className={labelClass}>운영업체명</label>
                                <input
                                    id={`WageBusinessModal--3`}
                                    type="text"
                                    value={businessName}
                                    onChange={(e) => setBusinessName(e.target.value)}
                                    placeholder="예: 스타벅스"
                                    className={inputClass}
                                />
                            </div>
                            <div>
                                <label htmlFor={`WageBusinessModal--4`} className={labelClass}>월평균 수입</label>
                                <input
                                    id={`WageBusinessModal--4`}
                                    type="text"
                                    value={formatCurrency(businessAmount)}
                                    onChange={(e) => setBusinessAmount(parseCurrency(e.target.value))}
                                    placeholder="0"
                                    className={`${inputClass} text-right tabular-nums`}
                                />
                            </div>
                        </div>
                    </div>

                    {/* 합계 */}
                    <div className="flex items-center justify-between rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1]/70 px-3 py-2">
                        <span className="text-[13px] font-medium text-[#4b6086]">총 월평균 수입</span>
                        <span className="text-base font-bold text-[#0d5c59] tabular-nums">{formatCurrency(wageAmount + businessAmount)}원</span>
                    </div>
                </div>

                <div className="flex shrink-0 justify-end gap-2 border-t border-[#dce2e8] bg-[#f4f6f8] px-4 py-2.5">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-[3px] border border-[#bdc6d0] bg-white px-4 text-[13px] font-medium text-[#4b6086] transition-colors hover:bg-[#e9edf2] hover:text-[#17365d]"
                    >
                        취소
                    </button>
                    <button
                        type="button"
                        onClick={handleConfirm}
                        className="rounded-[3px] border border-[#137975] bg-[#137975] px-5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e]"
                    >
                        확인
                    </button>
                </div>
            </div>
        </div>
    );
}

export function WageBusinessModal({ isOpen, onClose, onConfirm, initialData }: WageBusinessModalProps) {
    if (!isOpen) return null;

    return (
        <WageBusinessModalContent
            key={JSON.stringify(initialData || {})}
            onClose={onClose}
            onConfirm={onConfirm}
            initialData={initialData}
        />
    );
}
