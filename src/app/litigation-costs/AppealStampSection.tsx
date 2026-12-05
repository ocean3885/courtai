'use client';
import { type ReactNode } from 'react';
import { costOwnerIds, isApplicantSideParty, type Cost, type Party, type PartySide, type Stage } from './caseInput';
import { CostEditor } from './CostEditor';
import { StampFeeReference } from './StampFeeReference';
import { Field, Pick, button } from './formControls';
import { expansionStampEstimate, stampScopeIssue, stampScopes, stampScopeValue, syncTotalStampOwners, totalStampOwnerIds } from './stampCosts';
import { totalStampPartyValue } from './costReview';
import { convertTotalStampCosts } from './totalStampConversion';

const won = (value: bigint) => `${value.toLocaleString('ko-KR')}원`;

type Props = { stage: Stage; stages: Stage[]; parties: Party[]; side: PartySide; label: (party: Party) => string;
  onCostsChange: (costs: Cost[]) => void; onExpansionCreditChange: (id: string, credit: string) => void;
  costs: Cost[]; legacy: ReactNode; section?: 'expense' | 'all' };

export function AppealStampSection({ stage: s, stages, parties, side, label, onCostsChange, onExpansionCreditChange, costs, legacy, section = 'all' }: Props) {
  const totals = costs.filter(cost => cost.stampEntry === 'appeal-total');
  const old = costs.filter(cost => cost.stampEntry !== 'appeal-total' && cost.stampEntry !== 'expansion');
  const expansions = (s.claimExpansions || []).flatMap(expansion => {
    const payer = parties.find(p => p.id === expansion.partyId);
    return payer && isApplicantSideParty(payer) === (side === '신청인측') ? [{ expansion, payer }] : [];
  });
  const ownerIds = totalStampOwnerIds(s, parties, side);
  const scopes = stampScopes(s, parties, side);
  const hasBothClaims = scopes.some(scope => scope.claim === '본소') && scopes.some(scope => scope.claim === '반소');
  const replace = (cost: Cost, patch: Partial<Cost>) => onCostsChange(s.costs.some(row => row.id === cost.id)
    ? s.costs.map(row => row.id === cost.id ? { ...cost, ...patch } : row)
    : [...s.costs, { ...cost, ...patch }]);
  const baseId = `stamp:${s.id.slice(0, 36)}:${side}:total`;
  let draftId = baseId, suffix = 0;
  while (s.costs.some(cost => cost.id === draftId)) draftId = `${baseId}:${++suffix}`;
  const draft: Cost = { id: draftId, side, kind: '인지대', claim: '공통', stampEntry: 'appeal-total',
    payer: ownerIds[0] || '', ids: ownerIds, shared: ownerIds.length > 1, method: '안분', paid: '', refund: '0', title: '', evidence: '' };
  const entries = totals.length ? totals : !old.length && ownerIds.length ? [draft] : [];
  const conversion = old.length && !totals.length ? convertTotalStampCosts(old, s, stages, parties, side) : undefined;
  const showFeeReference = Boolean(s.appealValues) || !s.appellantSelection || s.appellantSelection === '양측' || s.appellantSelection === side;
  return <section aria-label={side + ' 인지대'} className="space-y-3 border-t border-slate-200 pt-3">
    {entries.length > 0 && hasBothClaims && <p className="text-xs text-slate-600">본소·반소 인지대는 합산해 납부액과 환급액을 각각 한 번만 입력하세요.</p>}
    {showFeeReference && <StampFeeReference stage={s} level="항소심" scopes={scopes} />}
    {entries.map(cost => {
      const update = (patch: Partial<Cost>) => replace(cost, patch);
      const allocation = cost.stampAllocation;
      const manual = allocation?.amounts;
      const ids = costOwnerIds(cost);
      const needsDetails = scopes.length > 1 || scopes.some(scope => scope.ownerIds.length > 1) || manual;
      const missingValues = cost.method !== '균분' && scopes.some(scope => scope.ownerIds.length > 1 &&
        scope.ownerIds.some(id => totalStampPartyValue(cost, s, id, scope.claim) === null));
      return <div key={cost.id} className="space-y-2">
        <CostEditor section={section} cost={cost} stage={s} stages={stages} parties={parties} label={label} update={update}
          remove={totals.length ? () => onCostsChange(s.costs.filter(row => row.id !== cost.id)) : undefined} />
        <p className="text-xs text-slate-700">귀속 당사자 · {ids.map(id => parties.find(p => p.id === id)).filter(p => p !== undefined).map(label).join(', ') || '항소인 선택 필요'}</p>
        {stampScopeIssue(cost, s, parties) && <button type="button" className={button}
          onClick={() => update(syncTotalStampOwners(cost, s, parties))}>항소범위에 맞춰 귀속 당사자 갱신</button>}
        {needsDetails && <details className="space-y-3 rounded-md border border-blue-200 bg-blue-50/30 p-3" open={Boolean(manual || missingValues)}>
          <summary className="cursor-pointer text-sm font-semibold text-blue-950">청구별 배분·당사자별 안분 설정</summary>
          {scopes.length > 1 && <Pick label="본소·반소 인지대 배분 방식" value={manual ? '직접 입력' : '자동 배분'}
            options={['자동 배분', '직접 입력']} names={{ '자동 배분': s.appealValues ? '해당 측 불복금액 비율' : '항소심 소가 비율' }} change={value => update({ stampAllocation: { ...allocation,
              amounts: value === '직접 입력' ? { main: '', counter: '' } : undefined } })} />}
          {manual && <div className="grid gap-2 sm:grid-cols-2">
            {(['main', 'counter'] as const).map(key => <Field key={key} numeric
              label={`${key === 'main' ? '본소' : '반소'} 인지대 실지출 배분액 (원)`} value={manual[key]}
              change={value => update({ stampAllocation: { ...allocation, amounts: { ...manual, [key]: value } } })} />)}
            <p className="text-xs text-slate-600 sm:col-span-2">두 배분액의 합계는 실지출액(납부액 − 환급액)과 같아야 합니다.</p>
            {scopes.length <= 1 && <button type="button" className={button} onClick={() => update({ stampAllocation: { ...allocation, amounts: undefined } })}>자동 배분으로 전환</button>}
          </div>}
          {ownerIds.length > 1 && <Pick label="인지대 공동지출 배분 기준" value={cost.method === '소가 비율' ? '안분' : cost.method}
            options={['안분', '균분']} names={{ 안분: '청구별 당사자 소가 비율 안분', 균분: '각 청구의 항소인 사이 균분' }}
            change={method => update({ method })} />}
          {scopes.map(scope => {
            const key = scope.claim === '본소' ? 'main' : 'counter';
            const basis = stampScopeValue(scope, s);
            const rules = s.rules.filter(rule => (rule.claim === scope.claim || rule.claim === '본소와 반소' || !s.counter && !rule.claim) &&
              (!rule.appealPart || rule.appealPart === scope.appealPart));
            const ruleKey = scope.claim === '본소' ? 'mainRuleId' : 'counterRuleId';
            return <div key={scope.key} className="space-y-2 border-t border-blue-100 pt-2">
              <p className="text-xs font-semibold text-slate-800">{scope.claim}{scope.appealPart ? ` ${scope.appealPart} 불복분` : ''} · {scope.ownerIds.map(id => label(parties.find(p => p.id === id)!)).join(', ')}
                {!manual && ` · 배분 기준 ${basis === null ? '금액 확인 필요' : basis.toLocaleString('ko-KR') + '원'}`}</p>
              {scope.ownerIds.length > 1 && cost.method !== '균분' && scope.ownerIds.map(id => <Field key={id} numeric
                label={`${scope.claim} ${label(parties.find(p => p.id === id)!)} 안분 소가 (원)`}
                value={allocation?.partyValues?.[key]?.[id] ?? totalStampPartyValue(cost, s, id, scope.claim)?.toString() ?? ''}
                change={value => update({ stampAllocation: { ...allocation, partyValues: { ...allocation?.partyValues,
                  [key]: { ...allocation?.partyValues?.[key], [id]: value } } } })} />)}
              {section !== 'expense' && (rules.length > 1 || cost[ruleKey] || cost.ruleId) && <Pick label={scope.claim + ' 인지대 부담 관계'}
                value={cost[ruleKey] || cost.ruleId || ''} options={rules.map(rule => rule.id)}
                names={Object.fromEntries(rules.map(rule => [rule.id, `관계 ${s.rules.indexOf(rule) + 1}만 적용`]))}
                change={value => update({ [ruleKey]: value || undefined, ruleId: undefined })} />}
            </div>;
          })}
        </details>}
      </div>;
    })}
    {!entries.length && !old.length && !expansions.length && <p className="text-xs text-slate-600">항소장 인지대를 입력하려면 본소·반소 항소범위에서 해당 측 항소인을 먼저 선택하세요.</p>}
    {expansions.map(({ expansion, payer }) => {
      const saved = costs.find(cost => cost.expansionId === expansion.id);
      const draft: Cost = { id: expansion.id, kind: '인지대', stampEntry: 'expansion', expansionId: expansion.id,
        claim: expansion.claim, payer: payer.id, side, ids: [payer.id], shared: false, method: '', paid: '', refund: '0', title: '', evidence: '' };
      const estimate = expansionStampEstimate(expansion);
      return <div key={expansion.id} className="space-y-2">
        <CostEditor section={section} cost={saved || draft} stage={s} stages={stages} parties={parties} label={label}
          update={patch => replace(saved || { ...draft, id: crypto.randomUUID() }, patch)}
          remove={saved ? () => onCostsChange(s.costs.filter(cost => cost.id !== saved.id)) : undefined} />
        <p className="text-xs text-slate-600">항소장 인지대에 이미 입력한 납부액은 중복 입력하지 마세요.</p>
        {estimate && <details className="space-y-2 rounded-md border border-slate-200 p-3">
          <summary className="cursor-pointer text-sm font-medium text-slate-800">
            인지대 차액 계산 {estimate.electronic === null ? '· 공제액 확인 필요' : `· 전자소송 참고 ${won(estimate.electronic)}`}
          </summary>
          <p className="text-xs text-slate-700">변경 후 기준 인지액 · {won(estimate.afterFee)}</p>
          <Field numeric label="공제할 인지액 (서면 기준, 원)" value={expansion.stampCredit}
            change={value => onExpansionCreditChange(expansion.id, value)} />
          {estimate.paper !== null && estimate.credit !== null && estimate.electronic !== null ? <div className="space-y-1 text-xs tabular-nums text-slate-700" aria-live="polite">
            <p>서면 제출 · {won(estimate.afterFee)} − {won(estimate.credit)} = <strong>{won(estimate.paper)}</strong></p>
            <p>전자소송 · {won(estimate.paper)} × 0.9 → <strong>{won(estimate.electronic)}</strong> (100원 미만 버림)</p>
          </div> : <p role="status" className="text-xs text-slate-600">{estimate.credit !== null && estimate.credit > estimate.afterFee
            ? '공제할 인지액이 변경 후 기준 인지액보다 큽니다.' : '변경 전 청구에 대해 확인한 공제액을 입력하세요. 공제액이 없으면 0원을 입력하세요.'}</p>}
        </details>}
      </div>;
    })}
    {old.length > 0 && <div className="space-y-3">
      <h4 className="text-sm font-bold text-slate-800">기존 인지대 내역</h4>
      {conversion?.cost && <button type="button" className={button} onClick={() => {
        const ids = new Set(old.map(cost => cost.id));
        onCostsChange([...s.costs.filter(cost => !ids.has(cost.id)), conversion.cost!]);
      }}>계산 결과를 유지하며 합계 입력으로 전환</button>}
      {conversion?.reason && <p className="text-xs text-slate-600">{conversion.reason}</p>}
      {legacy}
    </div>}
  </section>;
}
