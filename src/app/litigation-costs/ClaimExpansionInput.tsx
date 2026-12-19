import { type ClaimExpansion, type Party, type Stage } from './caseInput';
import { expansionIncrease, expansionParties } from './claimExpansions';
import { Field, Pick, button } from './formControls';

type Props = {
  stage: Stage;
  claim: ClaimExpansion['claim'];
  parties: Party[];
  label: (party: Party) => string;
  change: (expansions: ClaimExpansion[]) => void;
  compactEmpty?: boolean;
};

export function createClaimExpansion(stage: Stage, claim: ClaimExpansion['claim'], parties: Party[]): ClaimExpansion {
  const candidates = expansionParties(stage, parties, claim);
  return {
    id: crypto.randomUUID(),
    claim,
    partyId: candidates.length === 1 ? candidates[0].id : '',
    before: '',
    after: '',
  };
}

export function ClaimExpansionInput({ stage, claim, parties, label, change, compactEmpty = false }: Props) {
  const expansions = stage.claimExpansions || [];
  const rows = expansions.filter(expansion => expansion.claim === claim);
  const candidates = expansionParties(stage, parties, claim);
  if (compactEmpty && rows.length === 0) return null;
  return <div className="space-y-2 border-t border-slate-100 pt-2">
    {rows.map((row, index) => {
      const hasPayment = stage.costs.some(cost => cost.expansionId === row.id);
      const party = candidates.find(p => p.id === row.partyId);
      const delta = expansionIncrease(row);
      const update = (patch: Partial<ClaimExpansion>) => change(expansions.map(expansion => expansion.id === row.id ? { ...row, ...patch } : expansion));
      return <fieldset key={row.id} className="min-w-0 space-y-2 rounded-lg border border-slate-200 p-2.5">
        <legend className="px-1 text-xs font-semibold">{claim} 청구확장{rows.length > 1 ? ` ${index + 1}` : ''}</legend>
        <div className="grid grid-cols-1 items-start gap-2.5 lg:grid-cols-3">
          {hasPayment ? <p className="text-sm text-slate-700">확장한 당사자 · {party ? label(party) : '확인 필요'}</p> :
            <Pick label={`${claim} 확장한 당사자`} value={row.partyId} options={candidates.map(p => p.id)}
              names={Object.fromEntries(candidates.map(p => [p.id, label(p)]))}
              change={partyId => update({ partyId })} />}
          <Field claimValue label={`${claim} 변경 전 청구액 (원)`} value={row.before}
            change={before => update({ before })} />
          <Field claimValue label={`${claim} 변경 후 청구액 (원)`} value={row.after} change={after => update({ after })} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {delta !== null ? <p className="text-xs text-slate-700" role="status">확장액 · <strong>{delta.toLocaleString('ko-KR')}원</strong></p>
              : row.before && row.after && <p role="status" className="text-xs text-amber-800">변경 후 청구액은 변경 전보다 커야 합니다.</p>}
          </div>
          {!hasPayment && <button type="button" className={button} onClick={() => change(expansions.filter(item => item.id !== row.id))}>청구확장 삭제</button>}
        </div>
        {!party && candidates.length > 0 && <p className="text-xs text-slate-600">확장한 당사자를 선택하면 해당 측 지출 비용에 인지대 계산 내역이 표시됩니다.</p>}
        {hasPayment && <p className="text-xs text-slate-600">당사자를 변경하거나 이 기록을 삭제하려면 연결된 인지대 내역을 먼저 정리하세요.</p>}
      </fieldset>;
    })}
    <button type="button" className={button} onClick={() => change([...expansions, createClaimExpansion(stage, claim, parties)])}>+ 청구확장 추가</button>
    {rows.length > 0 && !candidates.length && <p className="text-xs text-slate-600">본소 원고 측과 이 심급에 참여할 확장 당사자를 먼저 지정하세요.</p>}
  </div>;
}
