'use client';

import { changeAmountInput, formatAmountInput } from './amountInput';
import { isNewAppealCounter } from './appealCounter';
import { claimPlaintiffs, type ClaimRelation, type Level, type Party, type Stage } from './caseInput';
import { button, Field, input } from './formControls';
import { claimRelationIssue, claimRelationParties, stageAllocateToClaimOpponents, stageClaimRelations } from './relationValues';

const natural = (v: string) => (/^\d{1,16}$/.test(v) ? BigInt(v) : null);
const num = (v: bigint) => v.toLocaleString('ko-KR');

type MatrixTableProps = {
  level: Level;
  claim: '본소' | '반소';
  pRole: string;
  dRole: string;
  scopePrefix: string;
  tableAriaLabel: string;
  rows: ClaimRelation[];
  stageValue: string;
  plaintiffs: Party[];
  defendants: Party[];
  label: (party: Party) => string;
  canAdd: boolean;
  onChange: (rows: ClaimRelation[]) => void;
};

function ClaimMatrixTable({
  level,
  claim,
  pRole,
  dRole,
  scopePrefix,
  tableAriaLabel,
  rows,
  stageValue,
  plaintiffs,
  defendants,
  label,
  canAdd,
  onChange,
}: MatrixTableProps) {
  const pIds = new Set(plaintiffs.map(p => p.id));
  const dIds = new Set(defendants.map(p => p.id));
  const referencesUnknownParty = (row: ClaimRelation) =>
    claimPlaintiffs(row).some(id => !pIds.has(id)) || row.defendantIds.some(id => !dIds.has(id));

  const orphanRows = rows.filter(referencesUnknownParty);
  const activeRows = rows.filter(row => !referencesUnknownParty(row));

  const cellMap = new Map<string, ClaimRelation>();
  const extraRows: ClaimRelation[] = [];
  for (const row of activeRows) {
    const rowPlaintiffs = claimPlaintiffs(row);
    if (!row.common && rowPlaintiffs.length === 1 && row.defendantIds.length === 1) {
      const key = `${rowPlaintiffs[0]}:${row.defendantIds[0]}`;
      if (!cellMap.has(key)) {
        cellMap.set(key, row);
        continue;
      }
    }
    extraRows.push(row);
  }

  const updateCell = (plaintiffId: string, defendantId: string, amount: string) => {
    const existing = cellMap.get(`${plaintiffId}:${defendantId}`);
    if (amount === '') {
      if (!existing) return;
      onChange(rows.filter(row => row.id !== existing.id));
      return;
    }
    if (existing) {
      onChange(rows.map(row => (row.id === existing.id ? { ...row, amount } : row)));
      return;
    }
    onChange([...rows, { id: crypto.randomUUID(), plaintiffId, defendantIds: [defendantId], amount }]);
  };

  const fillEmptyZero = () => {
    const additions: ClaimRelation[] = [];
    for (const p of plaintiffs) {
      for (const d of defendants) {
        if (!cellMap.has(`${p.id}:${d.id}`)) {
          additions.push({ id: crypto.randomUUID(), plaintiffId: p.id, defendantIds: [d.id], amount: '0' });
        }
      }
    }
    if (additions.length) onChange([...rows, ...additions]);
  };

  const hasEmptyCell = canAdd && plaintiffs.some(p => defendants.some(d => !cellMap.has(`${p.id}:${d.id}`)));

  const partyTotal = (id: string, isPlaintiff: boolean) => {
    let sum = 0n;
    let hasCommon = false;
    for (const row of activeRows) {
      const rowPlaintiffs = claimPlaintiffs(row);
      const matched = isPlaintiff ? rowPlaintiffs.includes(id) : row.defendantIds.includes(id);
      if (!matched) continue;
      if (isPlaintiff ? rowPlaintiffs.length > 1 : row.defendantIds.length > 1) hasCommon = true;
      const parsed = natural(row.amount);
      if (parsed !== null) sum += parsed;
    }
    return { sum, hasCommon };
  };

  const grandTotal = activeRows.reduce((sum, row) => sum + (natural(row.amount) ?? 0n), 0n);
  const parsedStageValue = natural(stageValue);
  const hasAnyPositiveRow = activeRows.some(row => {
    const v = natural(row.amount);
    return v !== null && v > 0n;
  });
  const missingParties = canAdd && hasAnyPositiveRow
    ? [...plaintiffs, ...defendants].filter(party => !activeRows.some(row => {
        const v = natural(row.amount);
        return v !== null && v > 0n && (claimPlaintiffs(row).includes(party.id) || row.defendantIds.includes(party.id));
      }))
    : [];

  const cellInput = (p: Party, d: Party) => {
    const existing = cellMap.get(`${p.id}:${d.id}`);
    const value = existing?.amount ?? '';
    const parsed = value !== '' ? natural(value) : null;
    const invalid = value !== '' && parsed === null;
    const extraCount = extraRows.filter(row => {
      const rp = claimPlaintiffs(row);
      return rp.length === 1 && rp[0] === p.id && row.defendantIds.length === 1 && row.defendantIds[0] === d.id;
    }).length;

    return (
      <div className="space-y-0.5">
        <input
          className={`${input.replace('mt-1 ', '').replace('h-11', 'h-9').replace('py-2', 'py-1')} text-right tabular-nums text-sm`}
          value={formatAmountInput(value)}
          placeholder="청구 없음"
          aria-label={`${scopePrefix}${label(p)} → ${label(d)} 안분 기준 소가 (원)`}
          inputMode="numeric"
          aria-invalid={invalid}
          onChange={e => changeAmountInput(e.currentTarget, next => updateCell(p.id, d.id, next))}
        />
        {extraCount > 0 && <span className="block text-right text-[11px] text-blue-700">+ 추가 청구 {extraCount}건</span>}
      </div>
    );
  };

  const toggleExtraPlaintiff = (row: ClaimRelation, id: string, checked: boolean) => {
    const current = claimPlaintiffs(row);
    const next = checked ? (current.includes(id) ? current : [...current, id]) : current.filter(item => item !== id);
    onChange(rows.map(item => (item.id === row.id ? {
      ...item,
      plaintiffId: next[0] || '',
      additionalPlaintiffIds: next.length > 1 ? next.slice(1) : undefined,
    } : item)));
  };

  const toggleExtraDefendant = (row: ClaimRelation, id: string, checked: boolean) => {
    const next = checked
      ? (row.defendantIds.includes(id) ? row.defendantIds : [...row.defendantIds, id])
      : row.defendantIds.filter(item => item !== id);
    onChange(rows.map(item => (item.id === row.id ? { ...item, defendantIds: next } : item)));
  };

  return (
    <div className="space-y-3 rounded-md border border-slate-200 bg-white p-3">
      {hasEmptyCell && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" className={button} onClick={fillEmptyZero}>빈 칸 0원 채우기</button>
        </div>
      )}

      {canAdd && (plaintiffs.length === 1 || defendants.length === 1) && (
        <div className="overflow-x-auto rounded-md border border-slate-200">
          <table className="w-full text-sm" aria-label={tableAriaLabel}>
            <thead className="bg-slate-50 text-xs text-slate-700">
              <tr>
                <th scope="col" className="px-3 py-2 text-left">{plaintiffs.length === 1 ? `상대 ${dRole}` : pRole}</th>
                <th scope="col" className="border-l border-slate-200 px-3 py-2 text-right">안분 기준 소가 (원)</th>
              </tr>
            </thead>
            <tbody>
              {(plaintiffs.length === 1 ? defendants : plaintiffs).map(other => {
                const p = plaintiffs.length === 1 ? plaintiffs[0] : other;
                const d = plaintiffs.length === 1 ? other : defendants[0];
                return (
                  <tr key={other.id} className="border-t border-slate-200">
                    <th scope="row" className="px-3 py-2 text-left font-medium text-slate-800">
                      {label(p)} → {label(d)}
                    </th>
                    <td className="border-l border-slate-200 px-2 py-1.5">{cellInput(p, d)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <th scope="row" className="px-3 py-2 text-left">안분 소가 합계</th>
                <td className="border-l border-slate-200 px-3 py-2 text-right tabular-nums">{num(grandTotal)}원</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {canAdd && plaintiffs.length > 1 && defendants.length > 1 && (
        <div className="overflow-x-auto rounded-md border border-slate-200">
          <table className="w-full min-w-[520px] border-collapse text-sm" aria-label={tableAriaLabel}>
            <thead className="bg-slate-50 text-xs text-slate-700">
              <tr>
                <th scope="col" className="sticky left-0 z-10 border-b border-r border-slate-200 bg-slate-50 px-3 py-2 text-left">
                  {pRole} \ {dRole}
                </th>
                {defendants.map(d => (
                  <th key={d.id} scope="col" className="min-w-[140px] border-b border-r border-slate-200 px-2 py-2 text-center">
                    {label(d)}
                  </th>
                ))}
                <th scope="col" className="min-w-[110px] border-b border-slate-200 px-3 py-2 text-right">{pRole}별 합계</th>
              </tr>
            </thead>
            <tbody>
              {plaintiffs.map(p => {
                const rowSum = partyTotal(p.id, true);
                return (
                  <tr key={p.id} className="border-b border-slate-200">
                    <th scope="row" className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-2 text-left font-medium text-slate-900">
                      {label(p)}
                    </th>
                    {defendants.map(d => (
                      <td key={d.id} className="border-r border-slate-200 px-2 py-1.5 align-middle">
                        {cellInput(p, d)}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right font-medium tabular-nums text-slate-800">
                      {num(rowSum.sum)}원{rowSum.hasCommon && <span className="block text-[11px] text-slate-500">공통 청구 포함</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 font-semibold text-slate-900">
                <th scope="row" className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-3 py-2 text-left">
                  {dRole}별 합계
                </th>
                {defendants.map(d => {
                  const colSum = partyTotal(d.id, false);
                  return (
                    <td key={d.id} className="border-r border-slate-200 px-3 py-2 text-right tabular-nums">
                      {num(colSum.sum)}원{colSum.hasCommon && <span className="block text-[11px] font-normal text-slate-500">공통 청구 포함</span>}
                    </td>
                  );
                })}
                <td className="px-3 py-2 text-right tabular-nums text-blue-950">
                  <span className="block text-[11px] font-normal text-slate-600">안분 소가 합계</span>
                  {num(grandTotal)}원
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {canAdd && hasAnyPositiveRow && parsedStageValue !== null && grandTotal !== parsedStageValue && (
        <p className="text-xs text-slate-600">
          안분 소가 합계({num(grandTotal)}원)는 비율 안분용 합계이며, 변호사보수 한도는 {level} {claim} 전체 소가({num(parsedStageValue)}원) 기준입니다.
        </p>
      )}
      {missingParties.length > 0 && (
        <p className="text-xs text-amber-800">
          미연결 당사자(0원 또는 미입력): {missingParties.map(label).join(', ')}
        </p>
      )}

      {extraRows.map((row, idx) => {
        const selectedPlaintiffs = claimPlaintiffs(row);
        return (
          <fieldset key={row.id} className="space-y-3 rounded-md border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <legend className="text-xs font-semibold text-slate-700">공통 · 추가 청구 {idx + 1}</legend>
              <button
                type="button"
                className={button}
                aria-label={`${scopePrefix}공통 청구 ${idx + 1} 삭제`}
                onClick={() => onChange(rows.filter(item => item.id !== row.id))}
              >
                삭제
              </button>
            </div>
            <div className="grid items-start gap-3 md:grid-cols-3">
              <fieldset className="min-w-0">
                <legend className="text-sm font-medium text-slate-800">{pRole}</legend>
                <div className="mt-1 flex flex-wrap gap-2">
                  {plaintiffs.map(p => (
                    <label key={p.id} className="inline-flex min-h-9 items-center gap-2 rounded border border-slate-200 bg-white px-2 text-sm">
                      <input
                        type="checkbox"
                        checked={selectedPlaintiffs.includes(p.id)}
                        onChange={e => toggleExtraPlaintiff(row, p.id, e.currentTarget.checked)}
                      />
                      {label(p)}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="min-w-0">
                <legend className="text-sm font-medium text-slate-800">상대 {dRole}</legend>
                <div className="mt-1 flex flex-wrap gap-2">
                  {defendants.map(d => (
                    <label key={d.id} className="inline-flex min-h-9 items-center gap-2 rounded border border-slate-200 bg-white px-2 text-sm">
                      <input
                        type="checkbox"
                        checked={row.defendantIds.includes(d.id)}
                        onChange={e => toggleExtraDefendant(row, d.id, e.currentTarget.checked)}
                      />
                      {label(d)}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Field
                label="안분 기준 소가 (원)"
                value={row.amount}
                claimValue
                change={amount => onChange(rows.map(item => (item.id === row.id ? { ...item, amount } : item)))}
              />
            </div>
          </fieldset>
        );
      })}

      {canAdd && (
        <button
          type="button"
          className={button}
          disabled={rows.length >= 500}
          onClick={() => onChange([...rows, {
            id: crypto.randomUUID(),
            plaintiffId: plaintiffs.length === 1 ? plaintiffs[0].id : '',
            defendantIds: defendants.length === 1 ? [defendants[0].id] : [],
            amount: '',
            common: true,
          }])}
        >
          + 공통 청구 추가
        </button>
      )}

      {orphanRows.length > 0 && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950">
          <span>참여 해제되거나 당사자 구도가 변경되어 현재 청구 관계별 소가표에 없는 보관 청구 관계 {orphanRows.length}건이 있습니다.</span>
          <button type="button" className={button} onClick={() => onChange(activeRows)}>정리하기</button>
        </div>
      )}
    </div>
  );
}

export function ClaimRelationInput({
  stage,
  level = stage.level || '1심',
  claim = '본소',
  parties,
  label,
  change,
  changeScope,
}: {
  stage: Stage;
  level?: Level;
  claim?: '본소' | '반소';
  parties: Party[];
  label: (party: Party) => string;
  changeScope: (enabled: boolean) => void;
  change: (rows: ClaimRelation[]) => void;
}) {
  const isCounter = claim === '반소';
  const pRole = isCounter ? '반소원고' : '원고';
  const dRole = isCounter ? '반소피고' : '피고';
  const rows = stageClaimRelations(stage, claim);
  const allocateScope = stageAllocateToClaimOpponents(stage, claim);
  const { plaintiffs, defendants } = claimRelationParties(stage, parties, claim);
  const canAdd = Boolean(stage.mainValueTarget && plaintiffs.length && defendants.length);
  const issue = rows.length ? claimRelationIssue(stage, parties, claim) : '';
  const stageValue = isCounter
    ? (isNewAppealCounter(stage) ? (stage.appealCounterFiling?.value ?? '') : stage.counterValue)
    : stage.value;
  const mainIsApplicant = stage.mainValueTarget === '신청인측';
  const pSideLabel = isCounter ? (mainIsApplicant ? '피신청인 측' : '신청인 측') : (mainIsApplicant ? '신청인 측' : '피신청인 측');
  const dSideLabel = isCounter ? (mainIsApplicant ? '신청인 측' : '피신청인 측') : (mainIsApplicant ? '피신청인 측' : '신청인 측');

  const missingTargetMessage = !stage.mainValueTarget
    ? `${level} 본소 원고 측과 양쪽 참여 당사자를 먼저 선택하세요.`
    : isCounter && isNewAppealCounter(stage)
      ? '신규 반소 제기자와 상대방을 먼저 선택하세요.'
      : isCounter && stage.partialCounter
        ? '일부반소의 반소원고와 반소피고를 먼저 선택하세요.'
        : `${level} 양쪽 참여 당사자를 먼저 선택하세요.`;

  return (
    <fieldset className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <legend className="px-1 text-sm font-semibold text-slate-900">
        {claim} 청구 관계별 소가 · 비용 안분용
      </legend>
      <div className="flex flex-wrap items-center gap-2">
        {stage.mainValueTarget && (
          <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${
            isCounter ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-blue-200 bg-blue-50 text-blue-950'
          }`}>
            {isCounter ? '반소원고' : '본소원고'}({pSideLabel}) → {isCounter ? '반소피고' : '본소피고'}({dSideLabel})
          </span>
        )}
      </div>
      <p className="text-xs leading-relaxed text-slate-600">
        {pRole}와 {dRole} 사이의 청구별 소가를 표에 입력해 공동 변호사보수·인지대 귀속과 상대방 배분 비율에 사용합니다.
        청구가 없는 칸은 비워두고, 실제 청구가 있으나 금액을 0원으로 계산할 때는 0을 입력하세요. 변호사보수 한도는 {level} {claim} 전체 소가를 사용합니다.
      </p>
      {(rows.length > 0 || allocateScope) && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={allocateScope}
            onChange={e => changeScope(e.currentTarget.checked)}
          />
          {level} {claim} 비용을 각 지출자의 {claim} 청구 상대방에게만 배분
        </label>
      )}
      {!canAdd && <p className="text-sm text-slate-700">{missingTargetMessage}</p>}
      <ClaimMatrixTable
        level={level}
        claim={claim}
        pRole={pRole}
        dRole={dRole}
        scopePrefix={isCounter ? `${claim} · ` : ''}
        tableAriaLabel={`${claim} 청구 관계별 소가 표`}
        rows={rows}
        stageValue={stageValue}
        plaintiffs={plaintiffs}
        defendants={defendants}
        label={label}
        canAdd={canAdd}
        onChange={change}
      />
      {issue && <p role="status" className="text-xs text-amber-800">{issue}</p>}
    </fieldset>
  );
}
