import React, { useState } from 'react';
import { Creditor, SubrogatedCreditor, SecuredCreditorData } from '../types';
import { formatCurrency, parseCurrency } from '../utils';

interface CreditorInfoFormProps {
    creditors: Creditor[];
    onAdd: () => void;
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

function CreditorSection({ creditor, children }: { creditor: Creditor; children: React.ReactNode }) {
    const [open, setOpen] = useState(!creditor.name.trim());
    return (
        <details
            id={`creditor-${creditor.id}`}
            data-creditor-card
            open={open}
            onToggle={event => setOpen(event.currentTarget.open)}
            className="group overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white"
        >
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 bg-[#f4f6f8] px-3 py-2 text-[#17365d] [&::-webkit-details-marker]:hidden">
                <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="rounded-[3px] bg-[#e2f2f1] px-2 py-0.5 text-xs font-bold text-[#0d5c59]">{creditor.number}</span>
                    <span className="min-w-0 break-all text-sm font-bold text-[#17365d]">{creditor.name || '새 채권자'}</span>
                    <span className="text-[13px] font-normal text-[#4b6086] tabular-nums">원금 {formatCurrency(creditor.principal)}원</span>
                </span>
                <span className="text-[13px] font-medium text-[#137975]">{open ? '접기' : '상세 입력'}</span>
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
    return (
        <div className="space-y-2.5">
            <div className="flex flex-col gap-2 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <h2 className="text-sm font-bold text-[#17365d]">채권자 {creditors.length}명</h2>
                    <p className="text-[13px] font-normal text-[#4b6086]">채권자를 선택해 상세 정보를 펼치세요.</p>
                </div>
                {creditors.length > 0 && (
                    <label className="flex items-center gap-2 text-[13px] font-medium text-[#4b6086]">
                        <span className="whitespace-nowrap">빠른 이동</span>
                        <select
                            aria-label="채권자 빠른 이동"
                            value=""
                            onChange={event => {
                                const card = document.getElementById(`creditor-${event.target.value}`) as HTMLDetailsElement | null;
                                if (card) { card.open = true; card.scrollIntoView({ behavior: 'smooth', block: 'start' }); card.querySelector('summary')?.focus(); }
                            }}
                            className="w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2 text-[13px] font-normal text-[#17365d] focus:border-[#137975] sm:w-52"
                        >
                            <option value="">채권자 선택</option>
                            {creditors.map(c => <option key={c.id} value={c.id}>{c.number}. {c.name || '새 채권자'}</option>)}
                        </select>
                    </label>
                )}
            </div>
            {creditors.length === 0 ? (
                <div className="rounded-[4px] border border-dashed border-[#bdc6d0] bg-[#f4f6f8]/60 p-6 text-center">
                    <p className="mb-2.5 text-sm text-[#4b6086]">입력된 채권자가 없습니다.</p>
                    <button
                        type="button"
                        onClick={onAdd}
                        className="rounded-[3px] border border-[#137975] bg-[#137975] px-4 text-[13px] font-semibold text-white transition-colors hover:bg-[#0d605e]"
                    >
                        + 첫 번째 채권자 추가
                    </button>
                </div>
            ) : (
                creditors.map((c) => (
                    <CreditorSection key={c.id} creditor={c}>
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
                                    <label className="flex cursor-pointer items-center gap-1.5">
                                        <input
                                            type="checkbox"
                                            checked={c.isSecured}
                                            onChange={(e) => onUpdate(c.id, 'isSecured', e.target.checked)}
                                        />
                                        <span>별제권부채권 (담보)</span>
                                    </label>
                                    <label className="flex cursor-pointer items-center gap-1.5">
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
                                    <label htmlFor={`CreditorInfoForm-${c.id}-2`} className={labelClass}>채권자명</label>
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
                                    <div className="flex items-center gap-1.5">
                                        <input
                                            id={`interest-rate-${c.id}`}
                                            type="text"
                                            value={c.interestRate}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                // Allow max 2 decimals, max 2 digits integer (block 100 or >= 100 logic by digit count), allow empty
                                                if ((/^\d{0,2}(\.\d{0,2})?$/.test(val)) || val === '') {
                                                    onUpdate(c.id, 'interestRate', val);
                                                }
                                            }}
                                            placeholder="숫자 입력"
                                            className={`${inputClass} min-w-0 flex-1`}
                                        />
                                        {['약정', '연체'].map(val => (
                                            <button
                                                type="button"
                                                key={val}
                                                onClick={() => onUpdate(c.id, 'interestRate', val)}
                                                className={`rounded-[3px] border px-2 text-xs transition-colors ${c.interestRate === val
                                                    ? 'border-[#137975] bg-[#e2f2f1] font-semibold text-[#0d5c59]'
                                                    : 'border-[#bdc6d0] bg-white font-normal text-[#4b6086] hover:bg-[#f4f6f8]'
                                                    }`}
                                            >
                                                {val}
                                            </button>
                                        ))}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onUpdate(c.id, 'interestRate', '0');
                                                setTimeout(() => document.getElementById(`interest-rate-${c.id}`)?.focus(), 0);
                                            }}
                                            className={`rounded-[3px] border px-2 text-xs transition-colors ${c.interestRate !== '약정' && c.interestRate !== '연체' && c.interestRate !== ''
                                                ? 'border-[#137975] bg-[#e2f2f1] font-semibold text-[#0d5c59]'
                                                : 'border-[#bdc6d0] bg-white font-normal text-[#4b6086] hover:bg-[#f4f6f8]'
                                                }`}
                                        >
                                            숫자
                                        </button>
                                    </div>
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
                                {((c.subrogatedList) || (c.subrogationData ? [c.subrogationData] : [])).map((sub, idx) => (
                                    <div key={sub.id} className="relative rounded-[4px] border border-[#c7dfdd] bg-white p-3">
                                        <div className="mb-2.5 flex items-center justify-between">
                                            <div className="flex items-center gap-2">
                                                <span className="rounded-[3px] bg-[#137975] px-2 py-0.5 text-xs font-bold text-white">
                                                    {sub.number}
                                                </span>
                                                <h4 className="text-[13px] font-bold text-[#17365d]">대위변제자 정보 {idx + 1}</h4>
                                            </div>
                                            {/* 첫 번째 대위변제자 삭제 불가 정책이 있다면 idx > 0 조건 추가 가능하지만, 
                                                기본적으로 모든 대위변제자는 삭제 가능하게 하고, 다 지워지면 대위변제 여부를 false로 끌지는 UX 결정 사항.
                                                여기서는 자유롭게 삭제 가능하게 함. */}
                                            <button
                                                type="button"
                                                onClick={() => onRemoveSubrogation(c.id, sub.id)}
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
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-17`} className={labelClass}>원금</label>
                                                <input id={`CreditorInfoForm-${sub.id}-17`} type="text" value={formatCurrency(sub.principal)} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'principal', parseCurrency(e.target.value))} className={`${inputClass} text-right tabular-nums`} />
                                            </div>
                                            <div className="sm:col-span-3 lg:col-span-3">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-18`} className={labelClass}>이자</label>
                                                <input id={`CreditorInfoForm-${sub.id}-18`} type="text" value={formatCurrency(sub.interest || 0)} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'interest', parseCurrency(e.target.value))} className={`${inputClass} text-right tabular-nums`} />
                                            </div>
                                            <div className="sm:col-span-3 lg:col-span-3">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-21`} className={labelClass}>산정기준일</label>
                                                <input id={`CreditorInfoForm-${sub.id}-21`} type="date" max="9999-12-31" value={sub.baseDate} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'baseDate', e.target.value)} className={inputClass} />
                                            </div>
                                            <div className="sm:col-span-2 lg:col-span-4">
                                                <label htmlFor={`CreditorInfoForm-${sub.id}-19`} className={labelClass}>이자기산일</label>
                                                <input id={`CreditorInfoForm-${sub.id}-19`} type="date" max="9999-12-31" value={sub.interestStartDate || ''} onChange={(e) => onUpdateSubrogation(c.id, sub.id, 'interestStartDate', e.target.value)} className={inputClass} />
                                            </div>
                                            <div className="sm:col-span-4 lg:col-span-8">
                                                <label htmlFor={`sub-interest-rate-${sub.id}`} className={labelClass}>이자이율</label>
                                                <div className="flex items-center gap-1.5">
                                                    <input
                                                        id={`sub-interest-rate-${sub.id}`}
                                                        type="text"
                                                        value={sub.interestRate || ''}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            if ((/^\d{0,2}(\.\d{0,2})?$/.test(val)) || val === '') {
                                                                onUpdateSubrogation(c.id, sub.id, 'interestRate', val);
                                                            }
                                                        }}
                                                        placeholder="숫자 입력"
                                                        className={`${inputClass} min-w-0 flex-1`}
                                                    />
                                                    {['약정', '연체'].map(val => (
                                                        <button
                                                            type="button"
                                                            key={val}
                                                            onClick={() => onUpdateSubrogation(c.id, sub.id, 'interestRate', val)}
                                                            className={`rounded-[3px] border px-2 text-xs transition-colors ${sub.interestRate === val
                                                                ? 'border-[#137975] bg-[#e2f2f1] font-semibold text-[#0d5c59]'
                                                                : 'border-[#bdc6d0] bg-white font-normal text-[#4b6086] hover:bg-[#f4f6f8]'
                                                                }`}
                                                        >
                                                            {val}
                                                        </button>
                                                    ))}
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            onUpdateSubrogation(c.id, sub.id, 'interestRate', '0');
                                                            setTimeout(() => document.getElementById(`sub-interest-rate-${sub.id}`)?.focus(), 0);
                                                        }}
                                                        className={`rounded-[3px] border px-2 text-xs transition-colors ${sub.interestRate && sub.interestRate !== '약정' && sub.interestRate !== '연체'
                                                            ? 'border-[#137975] bg-[#e2f2f1] font-semibold text-[#0d5c59]'
                                                            : 'border-[#bdc6d0] bg-white font-normal text-[#4b6086] hover:bg-[#f4f6f8]'
                                                            }`}
                                                    >
                                                        숫자
                                                    </button>
                                                </div>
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
                                <div className="mb-2 flex items-center gap-2">
                                    <span className="rounded-[3px] bg-[#5b4b8a] px-2 py-0.5 text-xs font-bold text-white">
                                        별제권
                                    </span>
                                    <h4 className="text-[13px] font-bold text-[#3d315b]">별제권부채권 정보</h4>
                                </div>
                                <div className="space-y-2.5 rounded-[4px] border border-[#dad3ea] bg-white p-3">
                                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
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
                ))
            )}

            {creditors.length > 0 && (
                <div className="pt-1">
                    <button
                        type="button"
                        onClick={onAdd}
                        className="w-full rounded-[4px] border border-dashed border-[#4b6086] bg-[#f4f6f8]/60 py-2 text-[13px] font-medium text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#e2f2f1]/50 hover:text-[#0d5c59]"
                    >
                        + 다음 채권자 추가
                    </button>
                </div>
            )}
        </div>
    );
}
