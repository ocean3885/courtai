import React from 'react';
import { DebtorInfo } from '../types';

interface DebtorInfoFormProps {
    debtorInfo: DebtorInfo;
    onChange: (info: DebtorInfo) => void;
}

export function DebtorInfoForm({ debtorInfo, onChange }: DebtorInfoFormProps) {
    const labelClass = 'mb-1 block text-[13px] font-medium text-[#4b6086]';
    const inputClass =
        'w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2 text-sm font-normal text-[#17365d] placeholder:text-[#8b9bb4] focus:border-[#137975] focus:outline-none';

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
                    <label htmlFor={`DebtorInfoForm--2`} className={labelClass}>
                        생년월일 <span className="text-red-600">*</span>
                    </label>
                    <input
                        id={`DebtorInfoForm--2`}
                        type="text"
                        inputMode="numeric"
                        value={debtorInfo.birthDate}
                        onChange={(e) => {
                            const value = e.target.value.replace(/[^0-9]/g, '').slice(0, 8);
                            onChange({ ...debtorInfo, birthDate: value });
                        }}
                        placeholder="19820105"
                        maxLength={8}
                        className={inputClass}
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
                        value={debtorInfo.court}
                        onChange={(e) => onChange({ ...debtorInfo, court: e.target.value })}
                        placeholder="서울회생법원"
                        className={inputClass}
                    />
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
