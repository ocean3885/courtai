import React from 'react';
import { DebtorInfo } from '../types';
import { formatBirthDateDisplay, isValidBirthDate } from '../utils';

interface DebtorInfoFormProps {
    debtorInfo: DebtorInfo;
    onChange: (info: DebtorInfo) => void;
}

const MAJOR_COURTS = [
    '서울회생법원',
    '수원회생법원',
    '부산회생법원',
    '대전회생법원',
    '대구회생법원',
    '광주회생법원',
    '인천지방법원',
    '의정부지방법원',
    '춘천지방법원',
    '청주지방법원',
    '울산지방법원',
    '창원지방법원',
    '전주지방법원',
    '제주지방법원',
];

export function DebtorInfoForm({ debtorInfo, onChange }: DebtorInfoFormProps) {
    const labelClass = 'mb-1 block text-[13px] font-medium text-[#4b6086]';
    const inputClass =
        'w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2 text-sm font-normal text-[#17365d] placeholder:text-[#8b9bb4] focus:border-[#137975] focus:outline-none';
    const birthDateLen = debtorInfo.birthDate.length;
    const isBirthDateComplete = birthDateLen === 8;
    const isBirthDateInvalid = isBirthDateComplete && !isValidBirthDate(debtorInfo.birthDate);
    const formattedBirthDate = isBirthDateComplete ? formatBirthDateDisplay(debtorInfo.birthDate) : '';

    return (
        <div className="rounded-[4px] border border-[#dce2e8] bg-white p-3.5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#4b6086] pb-1.5">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#17365d]">
                    <span aria-hidden="true" className="text-[#137975]">▪</span>
                    채무자 기본정보
                </h2>
                <p className="text-[13px] font-normal text-[#0d5c59]">* 성명·생년월일은 저장 및 문서 생성 필수 항목입니다.</p>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                    <label htmlFor={`DebtorInfoForm--1`} className={labelClass}>
                        성명 <span className="text-red-600">*</span>
                    </label>
                    <input
                        id={`DebtorInfoForm--1`}
                        type="text"
                        value={debtorInfo.name}
                        onChange={(e) => onChange({ ...debtorInfo, name: e.target.value })}
                        placeholder="홍길동"
                        className={inputClass}
                    />
                </div>
                <div>
                    <div className="mb-1 flex items-center justify-between gap-1">
                        <label htmlFor={`DebtorInfoForm--2`} className="block text-[13px] font-medium text-[#4b6086]">
                            생년월일 <span className="text-red-600">*</span>
                        </label>
                        {birthDateLen > 0 && (
                            isBirthDateComplete ? (
                                isBirthDateInvalid ? (
                                    <span className="text-[11px] font-medium text-red-600">날짜 확인 필요</span>
                                ) : (
                                    <span className="text-[11px] text-[#0d5c59] tabular-nums">{formattedBirthDate}</span>
                                )
                            ) : (
                                <span className="text-[11px] text-amber-700 tabular-nums">{birthDateLen}/8자리</span>
                            )
                        )}
                    </div>
                    <input
                        id={`DebtorInfoForm--2`}
                        type="text"
                        inputMode="numeric"
                        aria-invalid={isBirthDateInvalid ? true : undefined}
                        value={debtorInfo.birthDate}
                        onChange={(e) => {
                            const value = e.target.value.replace(/[^0-9]/g, '').slice(0, 8);
                            onChange({ ...debtorInfo, birthDate: value });
                        }}
                        placeholder="19820105"
                        maxLength={8}
                        className={`${inputClass} ${isBirthDateInvalid ? 'border-red-400 focus:border-red-500' : ''}`}
                    />
                </div>
                <div>
                    <label htmlFor={`DebtorInfoForm--3`} className={labelClass}>전화번호</label>
                    <input
                        id={`DebtorInfoForm--3`}
                        type="tel"
                        value={debtorInfo.phone}
                        onChange={(e) => onChange({ ...debtorInfo, phone: e.target.value })}
                        placeholder="010-1234-5678"
                        className={inputClass}
                    />
                </div>
                <div>
                    <label htmlFor={`DebtorInfoForm--5`} className={labelClass}>관할법원</label>
                    <input
                        id={`DebtorInfoForm--5`}
                        type="text"
                        list="debtor-court-list"
                        value={debtorInfo.court}
                        onChange={(e) => onChange({ ...debtorInfo, court: e.target.value })}
                        placeholder="서울회생법원"
                        className={inputClass}
                    />
                    <datalist id="debtor-court-list">
                        {MAJOR_COURTS.map((court) => (
                            <option key={court} value={court} />
                        ))}
                    </datalist>
                </div>
                <div className="sm:col-span-2 lg:col-span-4">
                    <label htmlFor={`DebtorInfoForm--4`} className={labelClass}>주소</label>
                    <input
                        id={`DebtorInfoForm--4`}
                        type="text"
                        value={debtorInfo.address}
                        onChange={(e) => onChange({ ...debtorInfo, address: e.target.value })}
                        placeholder="서울시 강남구 테헤란로 123"
                        className={inputClass}
                    />
                </div>
            </div>
        </div>
    );
}
