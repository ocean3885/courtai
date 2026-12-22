import { invalidAmount } from './inputGuide';
import { createContext, useContext, useId, useState } from 'react';
import { parseWon, readWon } from '@/lib/auction-intake';
import type { FieldDefinition, Fact } from '@/lib/auction-distribution-v2';

export const inputClass =
  'w-full rounded-[3px] border border-[#bdc6d0] bg-white px-2 text-sm font-normal text-[#17365d] placeholder:text-[#8b9bb4] focus:border-[#137975] focus:outline-none';
export const secondaryButton =
  'rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 py-1 text-[13px] font-medium text-[#17365d] transition-colors hover:border-[#137975] hover:bg-[#f4f6f8] disabled:cursor-not-allowed disabled:opacity-50';
export const primaryButton =
  'rounded-[3px] border border-[#137975] bg-[#137975] px-3 py-1 text-[13px] font-semibold text-white transition-colors hover:border-[#0d605e] hover:bg-[#0d605e] disabled:cursor-not-allowed disabled:opacity-50';
export const dangerButton =
  'rounded-[3px] border border-red-200 bg-white px-2.5 py-1 text-[13px] font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50';

const labelClass = 'mb-0.5 block text-[13px] font-medium text-[#4b6086]';

export const MissingLabels = createContext<string[]>([]);
function Marker({label}:{label:string}) {
  const labels = useContext(MissingLabels);
  return labels.includes(label) ? <span className="ml-1 text-xs font-semibold text-red-700">* 입력 필요</span> : null;
}

export function MoneyInput({
  id,
  ariaLabel,
  value,
  onChange,
}: {
  id?: string;
  ariaLabel: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const error = invalidAmount(value);
  const [editing, setEditing] = useState(false);
  const formatted = !error && value && Number(value).toLocaleString('ko-KR');

  return (
    <>
      <input
        id={id}
        data-fact-control="true"
        aria-label={ariaLabel}
        className={`${inputClass} text-right tabular-nums`}
        inputMode="numeric"
        aria-invalid={error}
        value={error || editing ? value : formatted || ''}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(e) => {
          const amount = parseWon(e.target.value);
          // Retain the invalid draft so it cannot silently revert to a valid amount on navigation.
          onChange(amount ?? e.target.value);
        }}
      />
      {error && (
        <span role="alert" className="mt-0.5 block text-xs text-red-700">
          금액 오류 · 원 단위 숫자 15자리 이내로 입력하세요.
        </span>
      )}
      {!error && value && (
        <span className="mt-0.5 block text-right text-[11px] font-normal text-[#137975]">
          {editing && formatted + '원 · '}
          {readWon(value)}
        </span>
      )}
    </>
  );
}

function MoneyField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="min-w-0" data-field-label={label}>
      <label htmlFor={id} className={labelClass}>
        {label} (원)<Marker label={label} />
      </label>
      <MoneyInput id={id} ariaLabel={label} value={value} onChange={onChange} />
    </div>
  );
}

export function Field({
  label,
  value,
  onChange,
  type = 'text',
  maxLength = 500,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'date' | 'money' | 'memo';
  maxLength?: number;
  placeholder?: string;
}) {
  const id = useId();
  if (type === 'money') return <MoneyField label={label} value={value} onChange={onChange} />;
  const invalidDate = type === 'date' && value && !/^(?:0[1-9]\d{2}|[1-9]\d{3})-\d{2}-\d{2}$/.test(value);
  const inputProps = {
    id,
    value,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
    className: type === 'memo' ? `${inputClass} resize-y` : inputClass,
    placeholder,
    maxLength,
  };
  return (
    <div className="min-w-0" data-field-label={label}>
      <label htmlFor={id} className={labelClass}>
        {label}<Marker label={label} />
      </label>
      {type === 'memo' ? (
        <textarea {...inputProps} data-fact-control="true" rows={1} />
      ) : (
        <input {...inputProps} data-fact-control="true" type={type} aria-invalid={!!invalidDate} />
      )}
      {invalidDate && (
        <span role="alert" className="mt-0.5 block text-xs text-red-700">
          연도를 네 자리로 입력하세요.
        </span>
      )}
    </div>
  );
}

export function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="min-w-0" data-field-label={label}>
      <label htmlFor={id} className={labelClass}>
        {label}<Marker label={label} />
      </label>
      <select
        id={id}
        data-fact-control="true"
        className={inputClass}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

const isYesNoSegment = (options?: readonly { value: string; label: string }[]) =>
  !!options &&
  options.length === 3 &&
  options[0].value === '' &&
  options[1].value === 'yes' &&
  options[2].value === 'no';

export function FactField({
  definition,
  fact,
  onChange,
}: {
  definition: FieldDefinition;
  fact: Fact | undefined;
  onChange: (change: Partial<Fact>) => void;
}) {
  const inputId = useId();
  const current = fact || { value: '', status: 'unknown' as const, source: '' };
  const isInvalidDate =
    definition.type === 'date' &&
    current.value &&
    !/^(?:0[1-9]\d{2}|[1-9]\d{3})-\d{2}-\d{2}$/.test(current.value);

  const commit = (value: string) => {
    onChange({ value, status: value.trim() ? 'verified' : 'unknown' });
  };

  return (
    <div className="min-w-0" data-field-label={definition.label}>
      <label htmlFor={inputId} className={labelClass} title={definition.label}>
        {definition.label}<Marker label={definition.label} />
        {definition.type === 'money' ? ' (원)' : ''}
      </label>

      {definition.type === 'choice' && isYesNoSegment(definition.options) ? (
        <div
          id={inputId}
          role="group"
          aria-label={definition.label}
          className="grid grid-cols-3 overflow-hidden rounded-[3px] border border-[#bdc6d0]"
        >
          {definition.options!.map((opt, index) => {
            const pressed = current.value === opt.value;
            const activeClass =
              opt.value === ''
                ? 'bg-[#f3f5f7] font-medium text-[#4b6086]'
                : 'bg-[#e2f2f1] font-semibold text-[#0d5c59]';
            return (
              <button
                key={opt.value}
                type="button"
                data-fact-control={index === 0 ? 'true' : undefined}
                aria-pressed={pressed}
                onClick={() => commit(opt.value)}
                className={`min-h-[29px] rounded-none! border-r border-[#dce2e8] px-1.5 text-[12px] transition-colors last:border-r-0 ${
                  pressed ? activeClass : 'bg-white font-normal text-[#4b6086] hover:bg-[#f8fafb]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      ) : definition.type === 'choice' ? (
        <select
          id={inputId}
          data-fact-control="true"
          className={inputClass}
          value={current.value}
          onChange={(e) => commit(e.target.value)}
        >
          {(definition.options || []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      ) : definition.type === 'money' ? (
        <MoneyInput id={inputId} ariaLabel={definition.label} value={current.value} onChange={commit} />
      ) : definition.type === 'memo' ? (
        <textarea
          id={inputId}
          data-fact-control="true"
          rows={1}
          maxLength={1000}
          placeholder={definition.placeholder}
          value={current.value}
          onChange={(e) => commit(e.target.value)}
          className={`${inputClass} resize-y`}
        />
      ) : (
        <>
          <input
            id={inputId}
            data-fact-control="true"
            type={definition.type}
            maxLength={definition.type === 'date' ? 10 : 1000}
            aria-invalid={!!isInvalidDate}
            placeholder={definition.placeholder}
            value={current.value}
            onChange={(e) => commit(e.target.value)}
            className={inputClass}
          />
          {isInvalidDate && (
            <span role="alert" className="mt-0.5 block text-xs text-red-700">
              연도를 네 자리로 입력하세요.
            </span>
          )}
        </>
      )}

      {(definition.key === 'fixedDate' || (definition.key === 'seizureDate' && definition.label === '압류등기일')) && !current.value && (
        <label className="mt-1 flex items-center gap-1 text-xs text-[#4b6086]">
          <input type="checkbox" checked={current.status === 'notApplicable'}
            onChange={(e) => onChange({value:'',status:e.target.checked ? 'notApplicable' : 'unknown'})} />
          {definition.key === 'fixedDate' ? '확정일자 없음 (소액임차인 등)' : `${definition.label} 해당 없음`}
        </label>
      )}
      {current.value && current.status === 'unknown' &&
        <button type="button" className="text-xs text-teal-800 underline" onClick={() => commit(current.value)}>입력값 확인</button>}
      {definition.hint && <p className="mt-0.5 text-[11px] leading-4 text-[#64748b]">{definition.hint}</p>}
    </div>
  );
}

export const won = (amount: bigint) => amount.toLocaleString('ko-KR') + '원';
