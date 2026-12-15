'use client';

import { useState } from 'react';
import { amountText, individualPatch, priorAllocation, type Claim } from './allocationReuse';
import { claimPlaintiffs, type ClaimRelation, type Stage, type Party } from './caseInput';
import { button } from './formControls';
import { stageClaimRelations } from './relationValues';

type Props = {
  source: Stage;
  stage: Stage;
  parties: Party[];
  label: (party: Party) => string;
  patch: (patch: Partial<Stage>) => void;
  claim: Claim;
};

export function PriorAllocation({ source, stage, parties, label, patch, claim }: Props) {
  const [draft, setDraft] = useState<{ copyPartial: boolean; excluded: string[] } | null>(null);
  const { copyPartial, excluded } = draft ?? { copyPartial: false, excluded: [] };
  const plan = priorAllocation(source, stage, parties, claim, copyPartial);
  if (!plan || !(plan.rows.length || plan.values.size || plan.partialCounter)) return null;
  const { rows, available, values, partialCounter } = plan;
  const names = (ids: string[]) => ids.map(id => {
    const p = parties.find(item => item.id === id);
    return p ? label(p) : '미참여';
  }).join(', ');
  const describe = (row: ClaimRelation) =>
    `${names(claimPlaintiffs(row))} → ${names(row.defendantIds)} · ${amountText(row.amount)}`;
  const counter = claim === '반소';
  const current = stageClaimRelations(stage, claim);
  const selected = available.filter(r => !excluded.includes(r.id));
  const chosen = new Map([...values].filter(([id]) => !excluded.includes(id)));
  const selection = copyPartial && partialCounter;
  const pick = (id: string, title: string, disabled = false) => (
    <label key={id} className="flex items-center gap-2 py-1">
      <input type="checkbox" disabled={disabled} checked={!disabled && !excluded.includes(id)}
        onChange={() => setDraft({ copyPartial, excluded: excluded.includes(id) ? excluded.filter(x => x !== id) : [...excluded, id] })} />
      {title}{disabled && ' (당사자 또는 금액 확인 필요 · 제외)'}
    </label>
  );
  return (
    <details className="rounded border border-slate-300 bg-white p-2 text-sm">
      <summary className="cursor-pointer font-semibold">{source.level} {claim} {rows.length ? '청구 관계' : '안분 자료'} 가져오기</summary>
      <p className="my-2">현재 심급의 {claim} 안분 기준에만 적용합니다. 전체 소가, 불복금액, 비용과 주문은 유지됩니다.</p>
      {partialCounter && <label className="flex items-center gap-2 py-1 font-semibold">
        <input type="checkbox" checked={copyPartial} onChange={e => setDraft({ copyPartial: e.currentTarget.checked, excluded })} />
        일부반소 참여자도 변경 · {names(partialCounter.counterPlaintiffIds)} → {names(partialCounter.counterDefendantIds)}
      </label>}
      {rows.map(row => pick(row.id, describe(row), !available.includes(row)))}
      {[...values].map(([id, v]) => pick(id, `${names([id])} · ${amountText(stage.members[id][counter ? 'counterValue' : 'value'])} → ${amountText(v)}`))}
      {rows.length > 0 && <>
        <p className="font-semibold">현재 상세표 {current.length}건 → 선택한 {selected.length}건으로 교체</p>
        {current.map(row => <p key={row.id} className="text-xs text-slate-600">{describe(row)}</p>)}
      </>}
      {values.size > 0 && <p>기본 입력으로 전환하고 선택한 당사자의 금액만 변경합니다. 상세표는 보관됩니다.</p>}
      <button type="button" className={button} disabled={!selected.length && !chosen.size && !(selection && !rows.length && !values.size)}
        onClick={e => {
          const next: Partial<Stage> = selection ? { partialCounter: selection } : {};
          if (selected.length) {
            const copies = selected.map(row => ({ ...structuredClone(row), id: crypto.randomUUID() }));
            next.allocationByClaim = true;
            if (counter) {
              next.counterClaimRelations = copies;
              next.useCounterClaimRelations = true;
            } else {
              next.claimRelations = copies;
              next.useClaimRelations = true;
            }
          } else if (chosen.size) Object.assign(next, individualPatch(stage, claim, chosen));
          if (!window.confirm(`${source.level} ${claim} 선택 항목을 적용할까요?\n${selected.length ? '현재 상세표를 교체하고 상세 입력으로 전환합니다.' : '선택한 입력을 변경합니다.'}${selection ? '\n일부반소 참여자도 변경합니다.' : ''}`)) return;
          e.currentTarget.closest('details')!.open = false;
          patch(next);
          setDraft(null);
        }}>선택 항목 적용</button>
    </details>
  );
}
