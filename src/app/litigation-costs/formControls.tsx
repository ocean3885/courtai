'use client';
import { formatAmountInput, changeAmountInput } from './amountInput';
export const input =
  'mt-1 block h-11 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-blue-600 focus:outline-2 focus:outline-blue-600';
const natural = (v: string) => (/^\d{1,16}$/.test(v) ? BigInt(v) : null);
export function Field({
  label,
  value,
  change,
  numeric = false,
  claimValue = false,
  compact = false,
  disabled = false,
}: {
  label: string;
  value: string;
  change?: (v: string) => void;
  numeric?: boolean;
  claimValue?: boolean;
  compact?: boolean;
  disabled?: boolean;
}) {
  const isNumeric = numeric || claimValue;
  const parsed = isNumeric && value !== '' ? natural(value) : null;
  const invalid = !disabled && !!change && isNumeric && value !== '' && parsed === null;
  const fieldInput = compact ? input.replace('h-11', 'h-9').replace('py-2', 'py-1') : input;
  return (
    <label className={`lc-field block min-w-0 font-medium text-slate-800 ${compact ? 'text-xs' : 'text-sm'}`}>
      <span>{label}</span>
      <input
        className={isNumeric ? `${fieldInput} text-right tabular-nums read-only:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500` : fieldInput}
        value={isNumeric ? formatAmountInput(value) : value}
        aria-label={label}
        inputMode={isNumeric ? 'numeric' : 'text'}
        aria-invalid={invalid}
        disabled={disabled}
        readOnly={!change}
        onChange={change && ((e) => {
          if (isNumeric) {
            changeAmountInput(e.currentTarget, change);
          } else {
            const raw = e.currentTarget.value;
            change(raw);
          }
        })}
      />
      {invalid && (
        <span className="mt-1 block text-xs text-red-700">
          0 이상의 정수를 입력하세요 (최대 16자리).
        </span>
      )}
    </label>
  );
}
export function Pick({
  label,
  value,
  options,
  names,
  change,
}: {
  label: string;
  value: string;
  options: readonly string[];
  names?: Record<string, string>;
  change: (v: string) => void;
}) {
  return (
    <label className="lc-field block text-sm font-medium text-slate-800">
      <span>{label}</span>
      <select className={input} aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        <option value="">선택</option>
        {options.map((x) => (
          <option key={x} value={x}>
            {names?.[x] || x}
          </option>
        ))}
      </select>
    </label>
  );
}

export const button = 'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40';
export const box = 'space-y-3 rounded-lg border border-slate-200 bg-white p-3.5 shadow-2xs';
export const small = 'text-sm text-slate-600';
