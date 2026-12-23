import type { SurplusRecipient } from '@/lib/auction-distribution-v2';
import { equalShares, shareGuide } from './caseForm';
import { Field, inputClass, secondaryButton } from './IntakeFields';

function blankRecipient(): SurplusRecipient {
  return { id: crypto.randomUUID(), name: '', shareNumerator: '', shareDenominator: '', role: '' };
}

export function SurplusFields({ rows, guide, onChange }: {
  rows: SurplusRecipient[];
  guide: ReturnType<typeof shareGuide>;
  onChange: (rows: SurplusRecipient[]) => void;
}) {
  function edit(i: number, patch: Partial<SurplusRecipient>) {
    onChange(rows.map((row, index) => index === i ? { ...row, ...patch } : row));
  }
  const multiple = rows.length > 0;
  return (
    <details className="case-extra rounded border border-[#dce2e8] bg-white p-3.5" open={multiple}>
      <summary>잉여금 배분 설정 <span>{multiple ? rows.length + '명 · ' + (guide.summary || '입력 필요') : '현재 소유자 전액 귀속'}</span></summary>
      <p className="my-2 text-xs leading-5">채권자에게 배당하고 남은 금액만 나눕니다. 매각 대상의 공유지분을 입력하는 곳이 아닙니다.</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
        <label className="flex items-center gap-2">
          <input type="radio" name="surplus-mode" checked={!multiple} onChange={() => {
            if (!rows.some(r => r.name || r.shareNumerator || r.shareDenominator || r.role) ||
              window.confirm('입력한 귀속자 내역을 지우고 현재 소유자에게 전액 배분할까요?')) onChange([]);
          }} />현재 소유자 전액 귀속
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="surplus-mode" checked={multiple} onChange={() => onChange([blankRecipient(), blankRecipient()])} />
          지분별 배분
        </label>
      </div>
      {multiple && <>
        <div className="my-2 flex flex-wrap items-center gap-2" data-field-label="잉여금 지분 합계">
          <strong aria-live="polite" className={guide.issues.length ? 'text-sm text-amber-900' : 'text-sm text-[#137975]'}>
            {guide.summary || '이름과 지분을 모두 입력하세요.'}
          </strong>
          <button type="button" className={secondaryButton} onClick={() => {
            if (!rows.some(r => r.shareNumerator || r.shareDenominator) ||
              window.confirm('입력한 지분을 모두 1/' + rows.length + '로 바꿀까요?')) onChange(equalShares(rows));
          }}>균등분할</button>
        </div>
        <p className="text-xs">예) 60%는 분자 3, 분모 5로 입력합니다. 배당이유는 직접 입력하거나 목록에서 선택하세요. 비워 두면 소유자(잉여금)로 표시됩니다.</p>
        <datalist id="recipient-roles">
          {['한정상속인', '공동상속인', '신청인', '소유자'].map(role => <option key={role} value={role + '(잉여금)'} />)}
        </datalist>
        {rows.map((row, i) => {
          const { prefix, field, error, percent } = guide.entries[i];
          return (
            <div key={row.id} className="my-2 grid min-w-0 grid-cols-2 items-end gap-2 rounded border border-[#dce2e8] bg-[#f8fafc] p-2.5 md:grid-cols-[1.2fr_1.4fr_1.4fr_auto]">
              <div className="col-span-2 min-w-0 md:col-span-1">
                <Field label={prefix + ' 이름'} value={row.name} maxLength={200} onChange={name => edit(i,{name})} />
              </div>
              <div className="col-span-2 flex min-w-0 items-end gap-2 md:col-span-1">
                {(['shareNumerator','shareDenominator'] as const).map((key, j) => {
                  const label = j ? '분모' : '분자';
                  return <label key={key} className="min-w-0 text-[13px]" data-field-label={prefix + ' ' + label}>
                    {label}
                    <input className={inputClass} inputMode="numeric" maxLength={10} aria-label={prefix + ' ' + label}
                      value={row[key]} onChange={e => edit(i,{[key]: e.target.value.trim()})} />
                  </label>;
                })}
                <span className="shrink-0 self-center text-xs font-bold">{percent}</span>
              </div>
              <label className="min-w-0 text-[13px]">배당이유 (선택)
                <input className={inputClass} list="recipient-roles" value={row.role ?? ''} maxLength={100}
                  placeholder="직접 입력 또는 선택" onChange={e => edit(i,{role:e.target.value})} />
              </label>
              <button type="button" className={secondaryButton} aria-label={prefix + ' 삭제'} onClick={() => {
                if ((!row.name && !row.shareNumerator && !row.shareDenominator && !row.role) ||
                  window.confirm(prefix + ' 내역을 삭제할까요?')) onChange(rows.filter(r => r.id !== row.id));
              }}>삭제</button>
              {field && <p className="col-span-full text-xs text-amber-900">{error}</p>}
            </div>
          );
        })}
        <button type="button" className={secondaryButton} disabled={rows.length >= 50}
          onClick={() => onChange([...rows, blankRecipient()])}>+ 귀속자 추가</button>
      </>}
    </details>
  );
}
