import React, { useState } from 'react';
import { Creditor, SubrogatedCreditor, SecuredCreditorData } from '../types';
import { formatCurrency, normalizeInterestRateInput, parseCurrency } from '../utils';

interface CreditorInfoFormProps {
    creditors: Creditor[];
    onAdd: () => string;
    onRemove: (id: string) => void;
    onUpdate: (id: string, field: keyof Creditor, value: string | number | boolean | string[]) => void;
    onUpdateSubrogation: (creditorId: string, subId: string, field: keyof SubrogatedCreditor, value: string | number) => void;
    onAddSubrogation: (creditorId: string) => void;
    onRemoveSubrogation: (creditorId: string, subId: string) => void;
    onUpdateSecured: (id: string, field: keyof SecuredCreditorData, value: string | number) => void;
}

const inputClass =
    'w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2 text-sm font-normal text-[#17365d] placeholder:text-[#8b9bb4] focus:border-[#137975] focus:outline-none';
const labelClass = 'mb-0.5 block text-[13px] font-medium text-[#4b6086]';

function getSubrogatedList(creditor: Creditor): SubrogatedCreditor[] {
    return creditor.subrogatedList ?? (creditor.subrogationData ? [creditor.subrogationData] : []);
}

function InterestRateInput({
    id,
    value,
    onChange,
}: {
    id: string;
    value: string;
    onChange: (value: string) => void;
}) {
    const isNumberMode = value !== '약정' && value !== '연체';
    return (
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <input
                    id={id}
                    type="text"
                    value={value}
                    onChange={(e) => {
                        const next = normalizeInterestRateInput(value, e.target.value);
                        if (next !== null) onChange(next);
                    }}
                    placeholder="예: 12.5"
                    className={`${inputClass} min-w-0 flex-1`}
                />
                {isNumberMode && (
                    <span className="shrink-0 text-xs font-medium text-[#4b6086]" aria-hidden="true">%</span>
                )}
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:flex sm:shrink-0 sm:items-center">
                {(['약정', '연체'] as const).map((preset) => (
                    <button
                        type="button"
                        key={preset}
                        onClick={() => onChange(preset)}
                        className={`flex items-center justify-center rounded-[3px] border px-2 text-xs transition-colors ${value === preset
                            ? 'border-[#137975] bg-[#e2f2f1] font-semibold text-[#0d5c59]'
                            : 'border-[#bdc6d0] bg-white font-normal text-[#4b6086] hover:bg-[#f4f6f8]'
                            }`}
                    >
                        {preset}
                    </button>
                ))}
                <button
                    type="button"
                    onClick={() => {
                        if (value === '약정' || value === '연체') {
                            onChange('');
                        }
                        setTimeout(() => document.getElementById(id)?.focus(), 0);
                    }}
                    className={`flex items-center justify-center rounded-[3px] border px-2 text-xs transition-colors ${isNumberMode && value !== ''
                        ? 'border-[#137975] bg-[#e2f2f1] font-semibold text-[#0d5c59]'
                        : 'border-[#bdc6d0] bg-white font-normal text-[#4b6086] hover:bg-[#f4f6f8]'
                        }`}
                >
                    숫자
                </button>
            </div>
        </div>
    );
}

function CreditorSection({
    creditor,
    isOpen,
    onToggle,
    children,
}: {
    creditor: Creditor;
    isOpen: boolean;
    onToggle: () => void;
    children: React.ReactNode;
}) {
    const subList = getSubrogatedList(creditor);
    const hasName = creditor.name.trim().length > 0;

    return (
        <details
            id={`creditor-${creditor.id}`}
            data-creditor-card
            open={isOpen}
            className="group overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white"
        >
            <summary
                onClick={(e) => {
                    e.preventDefault();
                    onToggle();
                }}
                className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 bg-[#f4f6f8] px-3 py-2 text-[#17365d] [&::-webkit-details-marker]:hidden"
            >
                <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="rounded-[3px] bg-[#e2f2f1] px-2 py-0.5 text-xs font-bold text-[#0d5c59]">{creditor.number}</span>
                    <span className={`min-w-0 break-all text-sm font-bold ${hasName ? 'text-[#17365d]' : 'text-[#7a8ba6]'}`}>
                        {creditor.name || '새 채권자'}
                    </span>
                    {creditor.isSecured && (
                        <span className="rounded-[3px] border border-[#dad3ea] bg-[#efeaf8] px-1.5 py-0.5 text-[11px] font-semibold text-[#4c3c78]">
                            별제권
                        </span>
                    )}
                    {creditor.isPreferential && (
                        <span className="rounded-[3px] border border-[#fde68a] bg-[#fef3c7] px-1.5 py-0.5 text-[11px] font-semibold text-[#92400e]">
                            우선권
                        </span>
                    )}
                    {subList.length > 0 && (
                        <span className="rounded-[3px] border border-[#b9d9d7] bg-[#e2f2f1] px-1.5 py-0.5 text-[11px] font-semibold text-[#0d5c59]">
                            대위변제 {subList.length}명
                        </span>
                    )}
                    <span className="text-[13px] font-normal text-[#4b6086] tabular-nums">
                        원금 {formatCurrency(creditor.principal)}원
                        {creditor.interest > 0 && ` · 이자 ${formatCurrency(creditor.interest)}원`}
                        {creditor.isSecured && creditor.securedData && ` · 변제불능 ${formatCurrency(creditor.securedData.unrepayableAmount)}원`}
                    </span>
                </span>
                <span className="text-[13px] font-medium text-[#137975]">{isOpen ? '접기' : '상세 입력'}</span>
            </summary>
            {children}
        </details>
    );
}

export function CreditorInfoForm({
    creditors,
    onAdd,
    onRemove,
    onUpdate,
    onUpdateSubrogation,
    onAddSubrogation,
    onRemoveSubrogation,
    onUpdateSecured
}: CreditorInfoFormProps) {
    const [openMap, setOpenMap] = useState<Record<string, boolean>>(() =>
        Object.fromEntries(creditors.map((c) => [c.id, !c.name.trim()]))
    );

    const totalPrincipal = creditors.reduce((sum, c) => sum + (c.principal || 0), 0);
    const totalInterest = creditors.reduce((sum, c) => sum + (c.interest || 0), 0);
    const allOpen = creditors.length > 0 && creditors.every((c) => Boolean(openMap[c.id]));

    const handleAdd = () => {
        const newId = onAdd();
        setOpenMap((prev) => ({ ...prev, [newId]: true }));
        requestAnimationFrame(() => {
            document.getElementById(`creditor-${newId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            document.getElementById(`CreditorInfoForm-${newId}-2`)?.focus();
        });
    };

    const handleToggleCard = (id: string) => {
        setOpenMap((prev) => ({ ...prev, [id]: !prev[id] }));
    };

    const handleToggleAll = () => {
        const nextOpen = !allOpen;
        setOpenMap(Object.fromEntries(creditors.map((c) => [c.id, nextOpen])));
    };

    return (
        <div className="space-y-2.5">
            <div className="flex flex-col gap-2 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <h2 className="text-sm font-bold text-[#17365d]">채권자 {creditors.length}명</h2>
                    {creditors.length > 0 ? (
                        <p className="text-[13px] font-normal text-[#4b6086] tabular-nums">
                            원금 합계 {formatCurrency(totalPrincipal)}원 · 이자 {formatCurrency(totalInterest)}원
                        </p>
                    ) : (
                        <p className="text-[13px] font-normal text-[#4b6086]">채권자를 추가해 상세 정보를 입력하세요.</p>
                    )}
                </div>
                {creditors.length > 0 && (
                    <div className="flex w-full flex-col gap-1.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                        <label className="flex w-full items-center gap-1.5 text-[13px] font-medium text-[#4b6086] sm:w-auto">
                            <span className="whitespace-nowrap">빠른 이동</span>
                            <select
                                aria-label="채권자 빠른 이동"
                                value=""
                                onChange={event => {
                                    const targetId = event.target.value;
                                    if (!targetId) return;
                                    setOpenMap((prev) => ({ ...prev, [targetId]: true }));
                                    requestAnimationFrame(() => {
                                        const card = document.getElementById(`creditor-${targetId}`) as HTMLDetailsElement | null;
                                        if (card) {
                                            card.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                            card.querySelector('summary')?.focus();
                                        }
                                    });
                                }}
                                className="min-w-0 flex-1 rounded-[3px] border border-[#bdc6d0] bg-white px-2 text-[13px] font-normal text-[#17365d] focus:border-[#137975] sm:w-48 sm:flex-none"
                            >
                                <option value="">채권자 선택</option>
                                {creditors.map(c => <option key={c.id} value={c.id}>{c.number}. {c.name || '새 채권자'}</option>)}
                            </select>
                        </label>
                        <div className="grid grid-cols-2 gap-1.5 sm:flex sm:items-center">
                            <button
                                type="button"
                                onClick={handleToggleAll}
                                className="flex items-center justify-center rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-[13px] font-medium text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#e2f2f1]/50"
                            >
                                {allOpen ? '전체 접기' : '전체 펼치기'}
                            </button>
                            <button
                                type="button"
                                onClick={handleAdd}
                                className="flex items-center justify-center rounded-[3px] border border-[#137975] bg-[#137975] px-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e]"
                            >
                                + 채권자 추가
                            </button>
                        </div>
                    </div>
                )}
            </div>
            {creditors.length === 0 ? (
                <div className="rounded-[4px] border border-dashed border-[#bdc6d0] bg-[#f4f6f8]/60 p-6 text-center">
                    <p className="mb-2.5 text-sm text-[#4b6086]">입력된 채권자가 없습니다.</p>
                    <button
                        type="button"
                        onClick={handleAdd}
                        className="rounded-[3px] border border-[#137975] bg-[#137975] px-4 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e]"
                    >
                        + 첫 번째 채권자 추가
                    </button>
                </div>
            ) : (
                creditors.map((c) => {
                    const subList = getSubrogatedList(c);
                    return (
                    <CreditorSection
                        key={c.id}
                        creditor={c}
                        isOpen={Boolean(openMap[c.id])}
                        onToggle={() => handleToggleCard(c.id)}
                    >
                        <div className="space-y-2.5 border-t border-[#dce2e8] p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dce2e8] pb-2">
                                <div className="flex flex-wrap items-center gap-3 text-[13px] font-normal text-[#17365d]">
                                    <label className="flex cursor-pointer items-center gap-1.5">
                                        <input
                                            type="checkbox"
                                            checked={c.isSubrogated}
                                            onChange={(e) => onUpdate(c.id, 'isSubrogated', e.target.checked)}
                                        />
                                        <span>대위변제자 있음</span>
                                    </label>
                                    <label
                                        className="flex cursor-pointer items-center gap-1.5"
                                        title="별제권부채권과 우선권 있는 채권은 동시에 선택할 수 없습니다."
                                    >
                                        <input
                                            type="checkbox"
                                            checked={c.isSecured}
                                            onChange={(e) => onUpdate(c.id, 'isSecured', e.target.checked)}
                                        />
                                        <span>별제권부채권 (담보)</span>
                                    </label>
                                    <label
                                        className="flex cursor-pointer items-center gap-1.5"
                                        title="별제권부채권과 우선권 있는 채권은 동시에 선택할 수 없습니다."
                                    >
                                        <input
                                            type="checkbox"
                                            checked={c.isPreferential}
                                            onChange={(e) => onUpdate(c.id, 'isPreferential', e.target.checked)}
                                        />
                                        <span>우선권 있는 채권</span>
                                    </label>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => { if (confirm(`${c.name || '이 채권자'} 정보를 삭제하시겠습니까?`)) onRemove(c.id); }}
                                    className="rounded-[3px] border border-red-200 bg-white px-2.5 text-[13px] font-medium text-red-700 transition-colors hover:bg-red-50"
                                >
                                    채권자 삭제
                                </button>
                            </div>

                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-6 lg:grid-cols-12">
                                <div className="sm:col-span-2 lg:col-span-2">
                                    <label htmlFor={`CreditorInfoForm-${c.id}-1`} className={labelClass}>채권번호</label>
                                    <input
                                        id={`CreditorInfoForm-${c.id}-1`}
                                        type="text"
                                        value={c.number}
                                        onChange={(e) => onUpdate(c.id, 'number', e.target.value)}
                                        className={inputClass}
                                    />
                                </div>
                                <div className="sm:col-span-4 lg:col-span-4">
                                    <label htmlFor={`CreditorInfoForm-${c.id}-2`} className={labelClass}>
                                        채권자명 <span className="text-red-600">*</span>
                                    </label>
                                    <input
                                        id={`CreditorInfoForm-${c.id}-2`}
                                        type="text"
                                        value={c.name}
                                        onChange={(e) => onUpdate(c.id, 'name', e.target.value)}
                                        placeholder="(주)엔씨자산관리대부"
                                        className={inputClass}
                                    />
                                </div>
                                <div className="sm:col-span-6 lg:col-span-6">
                                    <label htmlFor={`CreditorInfoForm-${c.id}-3`} className={labelClass}>주소</label>
                                    <input
                                        id={`CreditorInfoForm-${c.id}-3`}
                                        type="text"
                                        value={c.address}
                                        onChange={(e) => onUpdate(c.id, 'address', e.target.value)}
                                        placeholder="서울시 구로구 디지털로30길 28, 209호"
                                        className={inputClass}
                                    />
                                </div>
                                <div className="sm:col-span-6 lg:col-span-12">
                                    <label htmlFor={`CreditorInfoForm-${c.id}-4`} className={labelClass}>원인</label>
                                    <textarea
                                        id={`CreditorInfoForm-${c.id}-4`}
                                        value={c.reason}
                                        onChange={(e) => onUpdate(c.id, 'reason', e.target.value)}
                                        placeholder="2002.12.20.자 (주)나이스대부 대출금 양수채권"
                                        rows={1}
                                        className={`${inputClass} resize-y`}
                                    />
                                </div>
                                <div className="sm:col-span-3 lg:col-span-3">
                                    <label htmlFor={`CreditorInfoForm-${c.id}-5`} className={labelClass}>전화</label>
                                    <input id={`CreditorInfoForm-${c.id}-5`} type="text" value={c.phone} onChange={(e) => onUpdate(c.id, 'phone', e.target.value)} placeholder="02-2135-7339" className={inputClass} />
                                </div>
                                <div className="sm:col-span-3 lg:col-span-3">
                                    <label htmlFor={`CreditorInfoForm-${c.id}-6`} className={labelClass}>팩스</label>
                                    <input id={`CreditorInfoForm-${c.id}-6`} type="text" value={c.fax} onChange={(e) => onUpdate(c.id, 'fax', e.target.value)} placeholder="0504-847-9030" className={inputClass} />
                                </div>
                                <div className="sm:col-span-3 lg:col-span-3">
                                    <label htmlFor={`CreditorInfoForm-${c.id}-7`} className={labelClass}>원금</label>
                                    <input id={`CreditorInfoForm-${c.id}-7`} type="text" value={formatCurrency(c.principal)} onChange={(e) => onUpdate(c.id, 'principal', parseCurrency(e.target.value))} className={`${inputClass} text-right tabular-nums`} />
                                </div>
                                <div className="sm:col-span-3 lg:col-span-3">
                                    <label htmlFor={`CreditorInfoForm-${c.id}-8`} className={labelClass}>이자</label>
                                    <input id={`CreditorInfoForm-${c.id}-8`} type="text" value={formatCurrency(c.interest)} onChange={(e) => onUpdate(c.id, 'interest', parseCurrency(e.target.value))} className={`${inputClass} text-right tabular-nums`} />
                                </div>
                                <div className="sm:col-span-3 lg:col-span-3">
                                    <label htmlFor={`CreditorInfoForm-${c.id}-9`} className={labelClass}>이자기산일</label>
                                    <input id={`CreditorInfoForm-${c.id}-9`} type="date" max="9999-12-31" value={c.interestStartDate} onChange={(e) => onUpdate(c.id, 'interestStartDate', e.target.value)} className={inputClass} />
                                </div>
                                <div className="sm:col-span-3 lg:col-span-3">
                                    <label htmlFor={`CreditorInfoForm-${c.id}-11`} className={labelClass}>산정기준일</label>
                                    <input id={`CreditorInfoForm-${c.id}-11`} type="date" max="9999-12-31" value={c.baseDate} onChange={(e) => onUpdate(c.id, 'baseDate', e.target.value)} className={inputClass} />
                                </div>
                                <div className="sm:col-span-6 lg:col-span-6">
                                    <label htmlFor={`interest-rate-${c.id}`} className={labelClass}>이자이율</label>
                                    <InterestRateInput
                                        id={`interest-rate-${c.id}`}
                                        value={c.interestRate}
                                        onChange={(val) => onUpdate(c.id, 'interestRate', val)}
                                    />
                                </div>
                            </div>

                            <div className="border-t border-[#dce2e8] pt-2">
                                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                                    <span className="text-[13px] font-medium text-[#4b6086]">부속서류</span>
                                    {[
                                        { id: '1', label: '1. 별제권부 채권 및 이에 준하는 채권' },
                                        { id: '2', label: '2. 다툼이 있거나 예상되는 채권의 내역' },
                                        { id: '3', label: '3. 전부명령 내역' },
                                        { id: '4', label: '4. 기타의 경우' }
                                    ].map((opt) => (
                                        <label key={opt.id} className="flex cursor-pointer items-center gap-1.5 text-[13px] font-normal text-[#17365d]">
                                            <input
                                                type="checkbox"
                                                checked={(c.attachmentTypes || []).includes(opt.id)}
                                                onChange={(e) => {
                                                    const current = c.attachmentTypes || [];
                                                    const next = e.target.checked
                                                        ? [...current, opt.id]
                                                        : current.filter(id => id !== opt.id);
                                                    onUpdate(c.id, 'attachmentTypes', next);
                                                }}
                                            />
                                            <span>{opt.label}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* 대위변제자 목록 렌더링 */}
                        {c.isSubrogated && (
                            <div className="space-y-2.5 border-t-2 border-[#137975] bg-[#f0f7f7] p-3">
                                {subList.map((sub, idx) => (
                                    <div key={sub.id} className="relative rounded-[4px] border border-[#c7dfdd] bg-white p-3">
                                        <div className="mb-2.5 flex items-center justify-between">
                                            <div className="flex items-center gap-2">
                                                <span className="rounded-[3px] bg-[#137975] px-2 py-0.5 text-xs font-bold text-white">
                                                    {sub.number}
                                                </span>
                                                <h4 className="text-[13px] font-bold text-[#17365d]">대위변제자 정보 {idx + 1}</h4>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (confirm(`${sub.name || '이 대위변제자'} 정보를 삭제하시겠습니까?`)) {
                                                        onRemoveSubrogation(c.id, sub.id);
                                                    }
                                                }}
                                                className="rounded-[3px] border border-red-200 bg-white px-2.5 text-[13px] font-medium text-red-700 transition-colors hover:bg-red-50"
                                            >
                                                삭제
                                            </button>
                                        </div>
                                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-6 lg:grid-cols-12">
                                            <div className="sm:col-span-2 lg:col-span-2">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-12`} className={labelClass}>채권번호</label>
                                                <input id={`CreditorInfoForm-${sub.id}-12`} readOnly value={sub.number} className={`${inputClass} cursor-default bg-[#f3f5f7] text-[#4b6086]`} />
                                            </div>
                                            <div className="sm:col-span-4 lg:col-span-4">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-13`} className={labelClass}>대위변제자명</label>
                                                <input id={`CreditorInfoForm-${sub.id}-13`} type="text" value={sub.name} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'name', e.target.value)} className={inputClass} />
                                            </div>
                                            <div className="sm:col-span-6 lg:col-span-6">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-14`} className={labelClass}>주소</label>
                                                <input id={`CreditorInfoForm-${sub.id}-14`} type="text" value={sub.address} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'address', e.target.value)} className={inputClass} />
                                            </div>
                                            <div className="sm:col-span-6 lg:col-span-12">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-15`} className={labelClass}>원인 (대위변제)</label>
                                                <textarea id={`CreditorInfoForm-${sub.id}-15`} value={sub.reason} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'reason', e.target.value)} rows={1} className={`${inputClass} resize-y`} />
                                            </div>
                                            <div className="sm:col-span-3 lg:col-span-3">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-16`} className={labelClass}>전화</label>
                                                <input id={`CreditorInfoForm-${sub.id}-16`} type="text" value={sub.phone} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'phone', e.target.value)} className={inputClass} />
                                            </div>
                                            <div className="sm:col-span-3 lg:col-span-3">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-fax`} className={labelClass}>팩스</label>
                                                <input id={`CreditorInfoForm-${sub.id}-fax`} type="text" value={sub.fax || ''} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'fax', e.target.value)} className={inputClass} />
                                            </div>
                                            <div className="sm:col-span-3 lg:col-span-3">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-17`} className={labelClass}>원금</label>
                                                <input id={`CreditorInfoForm-${sub.id}-17`} type="text" value={formatCurrency(sub.principal)} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'principal', parseCurrency(e.target.value))} className={`${inputClass} text-right tabular-nums`} />
                                            </div>
                                            <div className="sm:col-span-3 lg:col-span-3">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-18`} className={labelClass}>이자</label>
                                                <input id={`CreditorInfoForm-${sub.id}-18`} type="text" value={formatCurrency(sub.interest || 0)} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'interest', parseCurrency(e.target.value))} className={`${inputClass} text-right tabular-nums`} />
                                            </div>
                                            <div className="sm:col-span-3 lg:col-span-3">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-19`} className={labelClass}>이자기산일</label>
                                                <input id={`CreditorInfoForm-${sub.id}-19`} type="date" max="9999-12-31" value={sub.interestStartDate || ''} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'interestStartDate', e.target.value)} className={inputClass} />
                                            </div>
                                            <div className="sm:col-span-3 lg:col-span-3">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-21`} className={labelClass}>산정기준일</label>
                                                <input id={`CreditorInfoForm-${sub.id}-21`} type="date" max="9999-12-31" value={sub.baseDate} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'baseDate', e.target.value)} className={inputClass} />
                                            </div>
                                            <div className="sm:col-span-6 lg:col-span-6">
                                                <label htmlFor={`sub-interest-rate-${sub.id}`} className={labelClass}>이자이율</label>
                                                <InterestRateInput
                                                    id={`sub-interest-rate-${sub.id}`}
                                                    value={sub.interestRate || ''}
                                                    onChange={(val) => onUpdateSubrogation(c.id, sub.id, 'interestRate', val)}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                ))}
                                <div>
                                    <button
                                        type="button"
                                        onClick={() => onAddSubrogation(c.id)}
                                        className="w-full rounded-[3px] border border-dashed border-[#137975] bg-white/80 py-1.5 text-[13px] font-medium text-[#0d5c59] transition-colors hover:bg-[#e2f2f1]"
                                    >
                                        + 대위변제자 추가
                                    </button>
                                </div>
                            </div>
                        )}

                        {c.isSecured && c.securedData && (
                            <div className="border-t-2 border-[#6b5b95] bg-[#f7f5fa] p-3">
                                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <span className="rounded-[3px] bg-[#5b4b8a] px-2 py-0.5 text-xs font-bold text-white">
                                            별제권
                                        </span>
                                        <h4 className="text-[13px] font-bold text-[#3d315b]">별제권부채권 정보</h4>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => onUpdateSecured(c.id, 'currentAmount', (c.principal || 0) + (c.interest || 0))}
                                        className="rounded-[3px] border border-[#c8bede] bg-white px-2.5 text-xs font-medium text-[#4c3c78] transition-colors hover:bg-[#efeaf8]"
                                    >
                                        원금+이자 반영
                                    </button>
                                </div>
                                <div className="space-y-2.5 rounded-[4px] border border-[#dad3ea] bg-white p-3">
                                    <div className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                                        <div>
                                            <label htmlFor={`CreditorInfoForm-${c.id}-22`} className="mb-0.5 block text-[13px] font-medium text-[#3d315b]">채권현재액</label>
                                            <input
                                                id={`CreditorInfoForm-${c.id}-22`}
                                                type="text"
                                                value={formatCurrency(c.securedData.currentAmount)}
                                                onChange={(e) => onUpdateSecured(c.id, 'currentAmount', parseCurrency(e.target.value))}
                                                className={`${inputClass} border-[#c8bede] text-right tabular-nums focus:border-[#6b5b95]`}
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor={`CreditorInfoForm-${c.id}-23`} className="mb-0.5 block text-[13px] font-medium text-[#3d315b]">채권최고액</label>
                                            <input
                                                id={`CreditorInfoForm-${c.id}-23`}
                                                type="text"
                                                value={formatCurrency(c.securedData.maxAmount)}
                                                onChange={(e) => onUpdateSecured(c.id, 'maxAmount', parseCurrency(e.target.value))}
                                                className={`${inputClass} border-[#c8bede] text-right tabular-nums focus:border-[#6b5b95]`}
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor={`CreditorInfoForm-${c.id}-24`} className="mb-0.5 block text-[13px] font-medium text-[#3d315b]">별제권행사 변제예상액</label>
                                            <input
                                                id={`CreditorInfoForm-${c.id}-24`}
                                                type="text"
                                                value={formatCurrency(c.securedData.expectedRepaymentAmount)}
                                                onChange={(e) => onUpdateSecured(c.id, 'expectedRepaymentAmount', parseCurrency(e.target.value))}
                                                className={`${inputClass} border-[#c8bede] text-right tabular-nums focus:border-[#6b5b95]`}
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor={`CreditorInfoForm-${c.id}-25`} className="mb-0.5 block text-[13px] font-medium text-[#3d315b]">담보부회생채권액</label>
                                            <input
                                                id={`CreditorInfoForm-${c.id}-25`}
                                                type="text"
                                                value={formatCurrency(c.securedData.securedRehabilitationAmount)}
                                                onChange={(e) => onUpdateSecured(c.id, 'securedRehabilitationAmount', parseCurrency(e.target.value))}
                                                className={`${inputClass} border-[#c8bede] bg-[#f2eff8] text-right font-medium text-[#3d315b] tabular-nums focus:border-[#6b5b95]`}
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor={`CreditorInfoForm-${c.id}-26`} className="mb-0.5 block text-[13px] font-medium text-[#3d315b]">별제권행사 변제불능액</label>
                                            <input
                                                id={`CreditorInfoForm-${c.id}-26`}
                                                type="text"
                                                value={formatCurrency(c.securedData.unrepayableAmount)}
                                                onChange={(e) => onUpdateSecured(c.id, 'unrepayableAmount', parseCurrency(e.target.value))}
                                                className={`${inputClass} border-[#c8bede] bg-[#f2eff8] text-right font-medium text-[#3d315b] tabular-nums focus:border-[#6b5b95]`}
                                            />
                                        </div>
                                    </div>
                                    <p className="text-[11px] text-[#6b5b95]">
                                        자동 계산: 담보부회생채권액 = 변제예상액 · 변제불능액 = 채권최고액(미입력 시 현재액) − 변제예상액 (직접 수정 가능)
                                    </p>
                                    <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-3">
                                        <div>
                                            <label htmlFor={`CreditorInfoForm-${c.id}-27`} className="mb-0.5 block text-[13px] font-medium text-[#3d315b]">환가예상액 (계산식)</label>
                                            <input
                                                id={`CreditorInfoForm-${c.id}-27`}
                                                type="text"
                                                value={c.securedData.expectedLiquidationValue}
                                                onChange={(e) => onUpdateSecured(c.id, 'expectedLiquidationValue', e.target.value)}
                                                placeholder="예: 12,950,000 X 0.7 = 9,065,000"
                                                className={`${inputClass} border-[#c8bede] focus:border-[#6b5b95]`}
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor={`CreditorInfoForm-${c.id}-28`} className="mb-0.5 block text-[13px] font-medium text-[#3d315b]">목적물</label>
                                            <textarea
                                                id={`CreditorInfoForm-${c.id}-28`}
                                                value={c.securedData.collateralObject}
                                                onChange={(e) => onUpdateSecured(c.id, 'collateralObject', e.target.value)}
                                                placeholder="예: 서울시 강남구 테헤란로 123 아파트 101호"
                                                rows={1}
                                                className={`${inputClass} resize-y border-[#c8bede] focus:border-[#6b5b95]`}
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor={`CreditorInfoForm-${c.id}-29`} className="mb-0.5 block text-[13px] font-medium text-[#3d315b]">별제권내용</label>
                                            <textarea
                                                id={`CreditorInfoForm-${c.id}-29`}
                                                value={c.securedData.securedRightDetails}
                                                onChange={(e) => onUpdateSecured(c.id, 'securedRightDetails', e.target.value)}
                                                placeholder="예: 근저당권, 전세권 등"
                                                rows={1}
                                                className={`${inputClass} resize-y border-[#c8bede] focus:border-[#6b5b95]`}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                    </CreditorSection>
                    );
                })
            )}

            {creditors.length > 0 && (
                <div className="pt-1">
                    <button
                        type="button"
                        onClick={handleAdd}
                        className="w-full rounded-[4px] border border-dashed border-[#4b6086] bg-[#f4f6f8]/60 py-2 text-[13px] font-medium text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#e2f2f1]/50 hover:text-[#0d5c59]"
                    >
                        + 다음 채권자 추가
                    </button>
                </div>
            )}
        </div>
    );
}
