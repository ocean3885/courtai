import { useState } from 'react';
import { parseWon, readWon } from '@/lib/auction-intake';
import type { FieldDefinition, Fact } from '@/lib/auction-distribution-v2';
export const inputClass =
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600';
export const secondaryButton =
  'rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';

function MoneyField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState(false);
  const formatted = value && Number(value).toLocaleString('ko-KR');
  return (
    <label className="block min-w-0 text-sm font-medium text-slate-700">
      {label} (원)
      <input
        aria-label={label}
        className={inputClass + ' text-right tabular-nums'}
        inputMode="numeric"
        value={editing ? value : formatted}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(e) => {
          const amount = parseWon(e.target.value);
          setError(amount === null);
          if (amount !== null) onChange(amount);
        }}
      />
      {error && (
        <span role="alert" className="block text-xs text-red-700">
          입력을 반영하지 않았습니다. 원 단위 숫자 15자리 이내로 입력하세요.
        </span>
      )}
      {value && (
        <span className="block text-right text-xs text-blue-700">
          {editing && formatted + '원 · '}
          {readWon(value)}
        </span>
      )}
    </label>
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
  if (type === 'money') return <MoneyField label={label} value={value} onChange={onChange} />;
  const invalidDate = type === 'date' && value && !/^(?:0[1-9]\d{2}|[1-9]\d{3})-\d{2}-\d{2}$/.test(value);
  const inputProps = {
    value,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
    className: inputClass,
    placeholder,
    maxLength,
  };
  return (
    <label className="block min-w-0 text-sm font-medium text-slate-700">
      {label}
      {type === 'memo' ? (
        <textarea {...inputProps} rows={2} />
      ) : (
        <input {...inputProps} type={type} aria-invalid={!!invalidDate} />
      )}
      {invalidDate && (
        <span role="alert" className="text-xs text-red-700">
          연도를 네 자리로 입력하세요.
        </span>
      )}
    </label>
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
  return (
    <label className="block min-w-0 text-sm font-medium text-slate-700">
      {label}
      <select className={inputClass} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FactField({
  definition,
  fact,
  onChange,
}: {
  definition: FieldDefinition;
  fact: Fact | undefined;
  onChange: (change: Partial<Fact>) => void;
}) {
  const current = fact || { value: '', status: 'unknown', source: '' };
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      {definition.type === 'choice' ? (
        <SelectField
          label={definition.label}
          value={current.value}
          options={definition.options || []}
          onChange={(value) => onChange({ value, status: 'unknown' })}
        />
      ) : (
        <Field
          label={definition.label}
          value={current.value}
          type={definition.type}
          maxLength={definition.type === 'money' ? 15 : definition.type === 'date' ? 10 : 1000}
          onChange={(value) => onChange({ value, status: 'unknown' })}
        />
      )}
      {definition.hint && <p className="mt-1 text-xs text-slate-500">{definition.hint}</p>}
      <details className="mt-2 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600">
        <summary className="cursor-pointer font-medium">
          확인 상태: {current.status === 'verified' ? '확인' : current.status === 'notApplicable' ? '해당 없음' : '미확인'} ·
          출처
        </summary>
        <div className="mt-2 grid gap-2 pb-2 sm:grid-cols-2">
          <SelectField
            label={`${definition.label} 확인 상태`}
            value={current.status}
            options={[
              { value: 'unknown', label: '미확인' },
              { value: 'verified', label: '확인' },
              { value: 'notApplicable', label: '해당 없음' },
            ]}
            onChange={(value) => onChange({ status: value as Fact['status'] })}
          />
          <Field
            label={`${definition.label} 출처`}
            value={current.source}
            maxLength={500}
            onChange={(source) => onChange({ source })}
            placeholder="등기사항증명서, 채권계산서 등"
          />
        </div>
      </details>
    </div>
  );
}

export const won = (amount: bigint) => amount.toLocaleString('ko-KR') + '원';
