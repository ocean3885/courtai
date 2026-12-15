'use client';
import { InputFold } from './InputFold';
import type { InputIssue } from './workspaceTools';
import type { ReactNode } from 'react';
import { ordinaryFeeFormula } from './ordinaryFee';
import { costOwnerIds, expenseInputId, isApplicantCost, isApplicantSideParty, stageLevel, usesClaimRelations, type Cost, type CostClaim, type ClaimSplit, type FeeReduction, type Party, type Stage } from './caseInput';
import { Field, Pick, input, button, box, small } from './formControls';
import { reviewScopeValues } from './appealValues';
import { add, nothing, partialCostAllocation, allocationMemberValue, claimFeeOwnerAllocation, fraction, inferredCostClaim, inferredCostAppealPart, needsClaimAllocation,
  needsAppealPartAllocation, opponentAllocationGroups, product, recognizedExpenseAmount, resolveFeeBasisValue, resolveFeeLimit, type Amount, type FeeLimitDetail } from './costReview';
import { isTotalStamp, stampCostLabel, stampScopeIssue, stampScopes } from './stampCosts';
import { expansionClaimKey, expansionFeeClaims, isExpansionStampOrder } from './claimExpansions';
import { counterPartyIds, availableFeeParties, isNewAppealCounter } from './appealCounter';
const splitOptions = ['균분', '안분'] as const;
const natural = (v: string) => (/^\d{1,16}$/.test(v) ? BigInt(v) : null);
const won = (v: bigint) => v.toLocaleString('ko-KR') + '원';
const percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 4 });
type Props = { cost: Cost; stage?: Stage; parties: Party[]; stages: Stage[]; label: (party: Party) => string;
  update: (patch: Partial<Cost>) => void; remove?: () => void; section?: 'expense' | 'allocation' | 'all';
  issues?: InputIssue[];
  ownershipPanel?: ReactNode;
  footerContent?: ReactNode;
  onOpenAllocation?: (claim: '본소' | '반소') => void };

function previewWon({ n, d }: Amount): string {
  if (d === 1n) return won(n);
  const hundredths = (n * 100n + d / 2n) / d;
  if (hundredths === 0n) return '0.01원 미만';
  const whole = (hundredths / 100n).toLocaleString('ko-KR');
  const decimal = (hundredths % 100n).toString().padStart(2, '0');
  return `${(n * 100n) % d === 0n ? '' : '약 '}${whole}.${decimal}원`;
}

function PartialAllocationPreview({ cost, stage, stages, parties, label }: Pick<Props, 'cost' | 'stages' | 'parties' | 'label'> & { stage: Stage }) {
  let allocation;
  try {
    allocation = partialCostAllocation(cost, stages, stages.findIndex(s => s.id === stage.id), parties);
  } catch (error) {
    return <p role="status" className="text-xs text-amber-800">청구별 배분 확인 · {(error as Error).message}</p>;
  }
  const { expense, rows, pairs, orderIssue } = allocation;
  const names = new Map(parties.map(p => [p.id, label(p)]));
  return <div className="space-y-1 border-t border-slate-200 pt-2 text-xs tabular-nums">
    <p className="font-semibold">부담비율 적용 전 귀속액 · 인정액 {won(expense.recognized)}</p>
    {(['본소', '반소'] as const).map(claim => {
      const items = rows.filter(row => row.claim === claim);
      if (!items.length) return null;
      const total = items.reduce((sum, row) => add(sum, row.amount), nothing);
      return <div key={claim} className="flex flex-wrap gap-x-4">
        <strong>{claim} {previewWon(total)}</strong>
        {items.map(({ owner, amount, appealPart }) => <span key={owner + (appealPart || '')}>
          {names.get(owner)} {appealPart && `(${appealPart} 불복분) `}{previewWon(amount)}
        </span>)}
      </div>;
    })}
    {orderIssue ? <p className="text-amber-800">상대방별 배분 확인 · {orderIssue}</p> :
      <details><summary className="cursor-pointer">상대방별 배분 내역</summary>
        {pairs.map((row, i) => <p key={i}>{row.claim} · 귀속자 {names.get(row.owner)} · 상대방 {names.get(row.debtor)} · {previewWon(row.amount)}</p>)}
      </details>}
    <p className="text-slate-600">표시 금액은 소수 둘째 자리까지 반올림합니다. 계산에는 원래 비율을 사용합니다.</p>
  </div>;
}

function FeeAllocationPreview({ stage, parties, owners, label, recognized, kind, claim }: Pick<Props, 'parties' | 'label'> & {
  stage: Stage; owners: string[]; recognized: bigint | null; kind: string; claim: '본소' | '반소';
}) {
  let allocation;
  try {
    allocation = claimFeeOwnerAllocation(stage, parties, owners, claim);
  } catch (error) {
    return <p role="status" className="mt-2 text-xs text-amber-800">{(error as Error).message}</p>;
  }

  return <div className="mt-2 space-y-1 text-xs text-slate-700">
    <p>안분 기준 소가 합계 <strong>{won(allocation.total)}</strong></p>
    <div className="overflow-x-auto">
      <table aria-label={`공동 ${kind} 귀속 내역`} className="w-full text-left tabular-nums">
        <thead className="text-slate-600"><tr>
          <th scope="col" className="py-1 pr-2">비용 귀속자</th>
          <th scope="col" className="px-2 py-1 text-right">기준 소가</th>
          <th scope="col" className="px-2 py-1 text-right">귀속 비율</th>
          <th scope="col" className="py-1 pl-2 text-right">귀속액</th>
        </tr></thead>
        <tbody>{allocation.rows.map(({ id, value, share }) => {
          const party = parties.find(p => p.id === id);
          return <tr key={id} className="border-t border-slate-200">
            <th scope="row" className="py-1 pr-2 font-medium">{party ? label(party) : id}</th>
            <td className="whitespace-nowrap px-2 py-1 text-right">{won(value)}</td>
            <td className="whitespace-nowrap px-2 py-1 text-right">{percent.format(Number(share.n) / Number(share.d))}</td>
            <td className="whitespace-nowrap py-1 pl-2 text-right">{recognized === null ? '—' : previewWon(product(fraction(recognized), share))}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p className="text-slate-600">{recognized === null ? '소송비용 산입액이 확인되면 귀속액을 표시합니다.' : '귀속액은 소송비용 산입액 기준입니다. 1원 미만은 최종 지급액에서 버립니다.'}</p>
  </div>;
}

export function CostEditor({ cost: c, stage: s, parties, stages, label, update, remove, issues, section = 'all', ownershipPanel, footerContent, onOpenAllocation }: Props) {
  const showExpense = section !== 'allocation';
  const showAllocation = section !== 'expense';
  const paid = natural(c.paid),
    refund = natural(c.refund);
  const net = paid !== null && refund !== null && paid >= refund ? paid - refund : null;
  const costIsApplicant = isApplicantCost(c, parties);
  const totalStamp = isTotalStamp(c);
  const filingStamp = c.stampEntry === 'counter-filing';
  const expansionStamp = c.stampEntry === 'expansion';
  const rawOwners = costOwnerIds(c);
  const counterIds = s && c.claim === '반소' ? counterPartyIds(s, parties) : undefined;
  const invalidOwner = counterIds && rawOwners.some(id => !counterIds.includes(id));
  const boundScope = s && c.stampEntry ? stampScopes(s, parties, costIsApplicant ? '신청인측' : '피신청인측')
    .find(scope => scope.source === c.stampEntry && scope.claim === c.claim && scope.appealPart === c.appealPart) : undefined;
  const stampIssue = s ? stampScopeIssue(c, s, parties) : '';
  const eligible = s
    ? parties.filter(
        (p) => s.members[p.id] && (!counterIds || counterIds.includes(p.id) || rawOwners.includes(p.id)) && (costIsApplicant ? isApplicantSideParty(p) : !isApplicantSideParty(p)) &&
          (filingStamp ? s.appealCounterFiling?.plaintiffIds.includes(p.id) :
            !c.stampEntry || totalStamp || boundScope?.ownerIds.includes(p.id) || rawOwners.includes(p.id))
      )
    : parties.filter(p => p.group === '신청인');
  const owners = s ? costOwnerIds(c) : eligible.map(p => p.id);
  const normalizedMethod = c.method === '소가 비율' ? '안분' : c.method;
  const costClaim = s ? inferredCostClaim(c, s, parties) : undefined;
  const effectiveClaim = costClaim === '본소' || costClaim === '반소' ? costClaim : !s?.counter ? '본소' : undefined;
  const claimRelations = Boolean(s && effectiveClaim && usesClaimRelations(s, effectiveClaim));
  const anyClaimRelations = Boolean(s && (usesClaimRelations(s, '본소') || usesClaimRelations(s, '반소')));
  const claimAllocatable = claimRelations && (c.kind === '변호사보수' || c.kind === '인지대');
  const directOwnership = normalizedMethod === '직접 비율';
  const ownershipOptions = claimRelations && !claimAllocatable ? ['균분', '직접 비율'] :
    [...splitOptions, '직접 비율'];
  const weights = owners.map((id) => {
    if (normalizedMethod === '균분') return BigInt(1);
    const party = parties.find((p) => p.id === id);
    return s && party ? allocationMemberValue(s, party,
      c.claim === '본소' || c.claim === '반소' ? c.claim : !s.counter ? '본소' : undefined) : null;
  });
  const sum = weights.reduce<bigint>((total, w) => total + (w ?? BigInt(0)), BigInt(0));
  const feeBasis = s && c.kind === '변호사보수' ? resolveFeeBasisValue(c, s) : null;
  let feeLimitDetail: FeeLimitDetail | null = null;
  let recognizedFee: bigint | null = null;
  let recognizedFeeIssue = '';
  if (showExpense && s && c.kind === '변호사보수') {
    try {
      feeLimitDetail = resolveFeeLimit(c, feeBasis);
    } catch (error) {
      recognizedFeeIssue = (error as Error).message;
    }
  }
  const feeLimit = feeLimitDetail?.limit ?? null;
  if (showExpense && s && c.kind === '변호사보수' && !recognizedFeeIssue && net !== null && (feeLimit !== null || c.recognized)) {
    try {
      recognizedFee = recognizedExpenseAmount(c, net, feeLimit);
    } catch (error) {
      recognizedFeeIssue = (error as Error).message;
    }
  }
  const separateClaims = Boolean(s?.counter && needsClaimAllocation(stages, stages.findIndex(v => v.id === s.id), owners));
  const directionalAppeal = Boolean(s?.counter && (needsAppealPartAllocation(stages, stages.findIndex(v => v.id === s.id), owners) || c.appealPart || c.appealSplit));
  const expandedFeeClaims = s && c.kind === '변호사보수' ? expansionFeeClaims(c, s) : [];
  const expansionCounterOrder = expandedFeeClaims.includes('반소') && directionalAppeal;
  const costAppealPart = s ? inferredCostAppealPart(c, s) || '공통' : '공통';
  const showClaim = Boolean(!totalStamp && s?.counter && (c.kind === '인지대'
    ? costClaim === '공통' && (separateClaims || c.claimSplit || c.mainRuleId || c.counterRuleId)
    : true));
  const appealDelivery = Boolean(s && (stageLevel(s, stages.findIndex(v => v.id === s.id)) === '항소심' || s.cassationValues) && c.kind === '송달료');
  const showAppealScope = Boolean(s && (directionalAppeal || reviewScopeValues(s)?.counter) && !c.stampEntry &&
    (costClaim === '반소' || costClaim === '공통'));
  const showAppealAllocation = showAllocation && showAppealScope && directionalAppeal && costAppealPart === '공통' && !expansionCounterOrder;
  const showClaimSplit = showAllocation && showClaim && separateClaims && costClaim === '공통';
  const showClearClaimSplit = showAllocation && showClaim && !separateClaims && Boolean(c.claimSplit || c.mainRuleId || c.counterRuleId);
  const showSavedFeeAppealScope = showExpense && c.kind === '변호사보수' && costAppealPart !== '공통';
  const savedDeliveryScope = Boolean((c.claim && c.claim !== '공통') || c.appealPart || c.appealSplit ||
    c.claimSplit || c.mainRuleId || c.counterRuleId);
  const claimScopeInput = <Pick
    label={c.kind === '변호사보수' ? '보수 대리 범위' : '비용 발생 범위'}
    value={costClaim || ''} options={['본소', '반소', '공통']} names={{ 공통: '본소·반소 공통' }}
    change={value => update({
      claim: (value || undefined) as CostClaim | undefined,
      claimSplit: undefined, appealPart: undefined, appealSplit: undefined,
      ruleId: undefined, mainRuleId: undefined, counterRuleId: undefined,
      expansionFeeValues: undefined, expansionAllocationValues: undefined,
    })} />;
  const appealScopeInput = <Pick label="반소 비용 적용 불복 부분" value={c.appealPart || '공통'}
    options={['공통', '원고', '피고']}
    names={{ 공통: '반소 양측 불복분 공통', 원고: '반소 원고 불복분', 피고: '반소 피고 불복분' }}
    change={value => update({ appealPart: value === '공통' ? undefined : value as Cost['appealPart'], ruleId: undefined, counterRuleId: undefined })} />;
  const hasDedicatedOrder = expansionStamp && s?.rules.some(r => isExpansionStampOrder(s, r) && r.targetCostIds?.includes(c.id));
  const candidateRules =
    s?.rules.filter(
      (r) => owners.length && owners.every((id) => r.left.includes(id) || r.right.includes(id)) &&
        (isExpansionStampOrder(s, r) ? expansionStamp && r.targetCostIds?.includes(c.id) : !hasDedicatedOrder) &&
        (expansionStamp ? r.claim === costClaim || r.claim === '본소와 반소' || !s.counter && !r.claim :
          !separateClaims || costClaim === '공통' || r.claim === costClaim || r.claim === '본소와 반소') &&
        (!r.appealPart || !expansionStamp && !expansionCounterOrder && (costAppealPart === '공통' || r.appealPart === costAppealPart))
    ) || [];
  const opponentGroups = s ? opponentAllocationGroups(c, stages, stages.findIndex(v => v.id === s.id), parties) : [];
  const stageOpponents = s ? parties.filter(p => s.members[p.id] && isApplicantSideParty(p) !== costIsApplicant) : [];
  const showOpponentAllocation = Boolean(showAllocation && s && (
    c.opponentMethod ||
    opponentGroups.some(g => g.ids.length > 1 && (!g.method || g.method === '안분' || anyClaimRelations || g.multipleRules || g.laterOrder)) ||
    (stageOpponents.length > 1 && !s.rules.length)
  ));
  const selectedRuleId = (costClaim === '본소' ? c.mainRuleId : costClaim === '반소' ? c.counterRuleId : undefined) || c.ruleId || '';
  const showRuleSelection = showAllocation && s && !totalStamp && !(separateClaims && costClaim === '공통') &&
    !(directionalAppeal && !expansionCounterOrder && !c.stampEntry && (costClaim === '반소' || costClaim === '공통')) &&
    (candidateRules.length > 1 || selectedRuleId || expansionCounterOrder || expansionStamp && candidateRules.length > 0);
  const stampRuleChoices = showAllocation && s && totalStamp ? stampScopes(s, parties, costIsApplicant ? '신청인측' : '피신청인측').flatMap(scope => {
    const key: 'mainRuleId' | 'counterRuleId' = scope.claim === '본소' ? 'mainRuleId' : 'counterRuleId';
    const rules = s.rules.filter(rule => (rule.claim === scope.claim || rule.claim === '본소와 반소' || !s.counter && !rule.claim) &&
      (!rule.appealPart || rule.appealPart === scope.appealPart));
    return rules.length > 1 || c[key] || c.ruleId ? [{ scope, key, rules }] : [];
  }) : [];
  const hasAllocationDetails = Boolean(showClaimSplit || showClearClaimSplit || showAppealAllocation || showRuleSelection || stampRuleChoices.length || showOpponentAllocation);
  const hasSavedAllocationOverride = Boolean(
    c.opponentMethod || c.claimSplit || c.appealSplit || c.ruleId || c.mainRuleId || c.counterRuleId ||
    c.expansionAllocationValues?.main || c.expansionAllocationValues?.counter,
  );
  const needsOpponentChoice = Boolean(showOpponentAllocation && opponentGroups.some(g => g.ids.length > 1 && !g.method));
  const automaticMethods = new Set(opponentGroups.map(g => g.method));
  const automaticOpponentMethod = automaticMethods.size === 1 ? opponentGroups[0]?.method || '' : '';
  const allowsRefund =
    c.kind !== '변호사보수' &&
    (c.kind.endsWith('송달료') || c.kind === '인지대' || c.kind === '기타 비용' || c.refund !== '0');
  const hasDeliveryDetail = !s && (c.kind.includes('송달료') || Boolean(c.deliveryDetail));

  const availableFeeIds = s && c.kind === '변호사보수' ? new Set(availableFeeParties(s, eligible, c.claim, c.id).map(p => p.id)) : undefined;

  const targetCounts = (['신청인', '피신청인', '신청외'] as const).map(group => {
    const count = eligible.filter(p => p.group === group && owners.includes(p.id)).length;
    return count ? group + ' ' + count + '명' : '';
  }).filter(Boolean).join(' + ');

  function setCostOwners(nextIds: string[]) {
    const ids = nextIds.filter(id => !availableFeeIds || availableFeeIds.has(id) || owners.includes(id));
    update({
      payer: ids[0] || '', shared: ids.length > 1, ids,
      ...(c.ownerWeights && { ownerWeights: Object.fromEntries(Object.entries(c.ownerWeights).filter(([id]) => ids.includes(id))) }),
    });
  }

  function toggleOwnerParty(partyId: string) {
    if (owners.includes(partyId)) {
      if (eligible.length === 1) return;
      setCostOwners(owners.filter((id) => id !== partyId));
    } else {
      if (!availableFeeIds || availableFeeIds.has(partyId)) setCostOwners([...owners, partyId]);
    }
  }

  const allocationControls = s && hasAllocationDetails ? (
    <>
      {(showClearClaimSplit || showClaimSplit) && (
        <div className="space-y-2 rounded-md border border-blue-100 bg-blue-50/40 p-3">
          {showClearClaimSplit && (
            <button type="button" className={button} onClick={() => update({ claimSplit: undefined, mainRuleId: undefined, counterRuleId: undefined })}>청구별 배분 설정 해제</button>
          )}
          {showClaimSplit && (
            <>
              <Pick
                label="공통비용의 본소·반소 배분 기준"
                value={c.claimSplit || (c.kind === '변호사보수' ? '소가 비율' : '균분')}
                options={['소가 비율', '균분']}
                change={(value) => update({ claimSplit: (value || undefined) as ClaimSplit | undefined })}
              />
              <p className="text-xs text-slate-600">본소·반소별 부담 주문을 적용하기 위한 구분입니다. 당사자 사이의 균분·안분과는 별도로 계산합니다.</p>
              {c.claimSplit !== '균분' && expandedFeeClaims.map(claim => {
                const key = expansionClaimKey(claim);
                return <Field key={claim} numeric label={`${claim} 확장 반영 공통보수 안분 소가 (원)`}
                  value={c.expansionAllocationValues?.[key] || ''}
                  change={value => update({ expansionAllocationValues: { ...c.expansionAllocationValues, [key]: value } })} />;
              })}
              {c.ruleId && <button type="button" className={button} onClick={() => update({ ruleId: undefined })}>기존 전액 부담 관계 해제</button>}
              {(['본소', '반소'] as const).map(claim => {
                const key = claim === '본소' ? 'mainRuleId' : 'counterRuleId';
                const candidates = candidateRules.filter(r => r.claim === claim || r.claim === '본소와 반소');
                if (claim === '반소' && directionalAppeal && !expansionCounterOrder) return null;
                if (candidates.length <= 1 && !c[key] && !(claim === '반소' && expansionCounterOrder)) return null;
                return (
                  <label key={claim} className="block text-sm font-medium text-slate-800">
                    {claim} 부분의 부담 관계
                    <select className={input} value={c[key] || ''} onChange={e => update({ [key]: e.target.value || undefined, ruleId: undefined })}>
                      <option value="">{claim === '반소' && expansionCounterOrder ? '확장된 반소 전체에 적용할 관계 선택' : '해당 청구의 상대방별로 자동 적용'}</option>
                      {candidates.map(r => <option key={r.id} value={r.id}>관계 {s.rules.indexOf(r) + 1}만 적용 · {r.right.concat(r.left).map(id => label(parties.find(p => p.id === id)!)).join(', ')}</option>)}
                    </select>
                  </label>
                );
              })}
            </>
          )}
        </div>
      )}
      {showAppealAllocation && (
        <div className="space-y-2 rounded-md border border-blue-200 bg-blue-50/40 p-3">
          <Pick label="반소 공통비용의 불복 부분별 배분 기준"
            value={c.appealSplit || ''} options={['소가 비율', '균분']}
            change={value => update({ appealSplit: (value || undefined) as ClaimSplit | undefined })} />
          <p className="text-xs text-slate-600">반소 원고·피고 불복 부분에 다른 부담 주문을 적용할 때 사용합니다.</p>
        </div>
      )}
      {showRuleSelection && (
        <label className="block text-sm font-medium text-slate-800">
          비용의 부담 관계 적용
          <select
            className={input}
            value={selectedRuleId}
            onChange={e => update({ ruleId: e.target.value || undefined,
              ...(c.stampEntry || costClaim === '본소' ? { mainRuleId: undefined } : {}),
              ...(c.stampEntry || costClaim === '반소' ? { counterRuleId: undefined } : {}) })}
          >
            <option value="">{expansionCounterOrder ? '확장된 반소 전체에 적용할 관계 선택' : '해당 상대방별로 자동 적용'}</option>
            {candidateRules.map((r) => (
              <option key={r.id} value={r.id}>
                관계 {s.rules.indexOf(r) + 1}만 적용 ·{' '}
                {r.left.map((id) => label(parties.find((p) => p.id === id)!)).join(', ')} /{' '}
                {r.right.map((id) => label(parties.find((p) => p.id === id)!)).join(', ')}
              </option>
            ))}
          </select>
        </label>
      )}
      {stampRuleChoices.map(({ scope, key, rules }) => (
        <Pick key={scope.key} label={scope.claim + ' 인지대 부담 관계'} value={c[key] || c.ruleId || ''}
          options={rules.map(rule => rule.id)} names={Object.fromEntries(rules.map(rule => [rule.id, `관계 ${s.rules.indexOf(rule) + 1}만 적용`]))}
          change={value => update({ [key]: value || undefined, ruleId: undefined })} />
      ))}
      {showOpponentAllocation && (
        <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
          <Pick
            label="상대방 전체 비용 배분 기준"
            value={c.opponentMethod || automaticOpponentMethod}
            options={['균분', '안분']}
            names={{ 균분: '균분 — 전체 상대방 수 기준', 안분: anyClaimRelations ? '안분 — 청구 관계별 소가 비율' : '안분 — 당사자별 소가 비율' }}
            change={value => update({ opponentMethod: (value || undefined) as Cost['opponentMethod'] })}
          />
          {opponentGroups.map((g, i) => (
            <p key={i} className="text-xs text-slate-700">
              {label(parties.find(p => p.id === g.owner)!)}의 {g.claim ? g.claim + ' ' : ''}비용 →{' '}
              {g.ids.map(id => label(parties.find(p => p.id === id)!)).join(', ')} · 전체 {g.ids.length}명
            </p>
          ))}
          <p className="text-xs text-slate-600">자기 측 비용 귀속 후 상대방 부담비율을 적용하고, 선택한 기준으로 전체 상대방에게 배분합니다. {stages.some(stage => stage.counter && stage.partialCounter) ? '각 방향의 합계에서 10원 미만을 버린 뒤 상계합니다.' : '중간 절사 없이 계산하며 최종 지급액에서만 1원 미만을 버립니다.'} 상소에 참여하지 않은 상대방의 몫도 원래 심급의 분모에 유지합니다.</p>
        </div>
      )}
    </>
  ) : null;

  const title = s && c.kind === '인지대' && !filingStamp && !(totalStamp && isNewAppealCounter(s))
    ? stampCostLabel(c, s, costClaim, costAppealPart) : c.kind;
  const editor = (
    <div key={c.id} id={showExpense ? expenseInputId(s?.id, c.id) : undefined} tabIndex={showExpense ? -1 : undefined}
      className={`scroll-mt-40 ${s ? box : 'min-w-0 space-y-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-2xs'}`}>
      <div className={`flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 ${s ? 'pb-2' : 'pb-1.5'}`}>
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-sm font-bold text-slate-900">{title}</strong>
          {!s && hasDeliveryDetail && <span className="text-xs text-slate-500">합계 자동 계산</span>}
          {((!totalStamp && eligible.length === 1 && owners.length === 1) || (totalStamp && owners.length === 1)) && (
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
              비용 귀속자 · {(() => { const owner = parties.find(p => p.id === owners[0]); return owner ? label(owner) : '당사자 확인 필요'; })()}
            </span>
          )}
          {c.paid !== '' && (
            <span className={small}>
              {net === null ? (
                <span className="font-medium text-amber-800">금액 확인</span>
              ) : (
                <span>
                  {c.kind === '변호사보수' ? '입력 보수' : '실지출'} <strong className="font-semibold text-slate-900">{won(net)}</strong>
                </span>
              )}
            </span>
          )}
        </div>
        {showExpense && remove && (
          <button
            type="button"
            className={s ? button : 'rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-50'}
            onClick={remove}
          >
            삭제
          </button>
        )}
      </div>

      {s && (filingStamp || totalStamp && isNewAppealCounter(s)) &&
        <p className="text-xs text-slate-600">{stampCostLabel(c, s, costClaim, costAppealPart)}</p>}

      {invalidOwner && <p role="alert">반소에 참여하지 않는 비용 귀속자가 있습니다. 반소 당사자 또는 비용 귀속자를 확인하세요.</p>}
      {stampIssue && (!filingStamp || c.paid || c.refund !== '0' || owners.length > 0) &&
        <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">{stampIssue} 금액은 보존되어 있습니다.</p>}
      {!showExpense && <p className="text-xs text-slate-600">비용 귀속자: {owners.map(id => {
        const party = parties.find(p => p.id === id);
        return party ? label(party) : '당사자 확인 필요';
      }).join(', ') || '미선택'} · {costClaim || '전체 청구'}{c.appealPart ? ` · ${c.appealPart} 불복분` : ''}</p>}

      {/* 해당 측 당사자가 2인 이상일 때만 당사자 선택 칩 & 기준 : [균분] [안분] 노출 */}
      {showExpense && s && !totalStamp && (eligible.length > 1 || owners.length === 0) && (
        <div className="rounded-md bg-slate-50 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-semibold text-slate-600">비용 귀속자</span>
              {eligible.map((p) => {
                const selected = owners.includes(p.id);
                const disabled = !selected && availableFeeIds !== undefined && !availableFeeIds.has(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={disabled}
                    aria-pressed={selected}
                    title={disabled ? '대리 범위의 참여 당사자와 다른 변호사보수 항목의 귀속자를 확인하세요.' : undefined}
                    onClick={() => toggleOwnerParty(p.id)}
                    className={`rounded-md border px-2.5 py-1 text-sm transition-colors ${
                      selected
                        ? costIsApplicant
                          ? 'border-blue-600 bg-blue-700 font-semibold text-white'
                          : 'border-slate-800 bg-slate-900 font-semibold text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40'
                    }`}
                  >
                    {selected ? '✓ ' : ''}
                    {label(p)}
                  </button>
                );
              })}
              {s && (
                <button
                  type="button"
                  onClick={() => setCostOwners(eligible.map((p) => p.id))}
                  className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  전원 선택
                </button>
              )}
            </div>

            {s && owners.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-600">기준 :</span>
                {ownershipOptions.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={normalizedMethod === opt}
                    onClick={() => update({ method: opt })}
                    className={`rounded border px-2.5 py-1 text-sm font-medium ${
                      normalizedMethod === opt
                        ? 'border-blue-500 bg-blue-100 text-blue-950'
                        : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {opt === '균분' ? '균분(1/n)' : opt === '직접 비율' ? '직접 비율' : '소가 비율 안분'}
                  </button>
                ))}
              </div>
            )}
          </div>

          {s && owners.length > 1 && <p className="mt-2 text-sm font-semibold">{targetCounts}, 총 {owners.length}명{normalizedMethod === '균분' ? '에게 균분' : normalizedMethod === '안분' && (!claimRelations || claimAllocatable) ? '에게 소가 비율 안분' : ' 선택'}</p>}
          {s && owners.length > 1 && directOwnership && (
            <fieldset className="mt-2 grid gap-2 sm:grid-cols-2">
              <legend className="text-xs font-medium text-slate-700">공동 지출 귀속 비율</legend>
              {eligible.filter(p => owners.includes(p.id)).map(p => (
                <Field key={p.id} numeric compact label={`${label(p)} 귀속 비율`} value={c.ownerWeights?.[p.id] ?? ''}
                  change={value => update({ ownerWeights: { ...c.ownerWeights, [p.id]: value } })} />
              ))}
            </fieldset>
          )}
          {s && !s.partialCounter && claimAllocatable && effectiveClaim && owners.length > 1 && normalizedMethod === '안분' && (
            <FeeAllocationPreview stage={s} parties={parties} owners={owners} label={label} kind={c.kind} claim={effectiveClaim}
              recognized={c.kind === '변호사보수' ? recognizedFee : (c.recognized && natural(c.recognized) !== null ? natural(c.recognized) : net)} />
          )}
          {s?.counter && c.claim !== '본소' && c.claim !== '반소' && owners.length > 1 && normalizedMethod === '안분'
            ? <p className="mt-2 text-xs text-slate-600">{anyClaimRelations && !s.partialCounter
              ? '본소·반소 청구 관계별 소가표를 사용할 때 본소·반소 공통 비용을 안분하려면 비용 발생 범위(본소/반소)를 지정하거나 균분·직접 비율을 선택하세요.'
              : '본소·반소로 비용을 나눈 뒤 각 청구의 당사자별 소가 비율로 안분합니다.'}</p>
            : s && !claimRelations && owners.length > 1 && normalizedMethod === '안분' && (
            <>
              <p className="mt-2 text-xs text-slate-600">
                {owners.map((id,i) => {
                  const m = s.members[id];
                  const who = [m?.role, m?.number, label(parties.find(p=>p.id===id)!)].filter(Boolean).join(' ');
                  return who + ' · ' + (weights[i] === null ? '기준 확인 필요' : won(weights[i]!));
                }).join(' / ')}
                {weights.some((w) => w === null) &&
                  ' · 안분 대상의 공통소가를 입력하거나 해당 청구의 당사자별 소가(비용 안분용)를 선택하세요.'}
                {weights.every(w=>w !== null) && !sum && ' · 기준 소가 합계 확인 필요'}
              </p>
              {weights.some((w) => w === null) && onOpenAllocation && (c.claim === '본소' || c.claim === '반소') && (
                <button type="button" className={`${button} mt-1.5`} onClick={() => onOpenAllocation(c.claim as '본소' | '반소')}>
                  {c.claim} 비용 안분 기준 설정
                </button>
              )}
            </>
          )}
        </div>
      )}
      {showExpense && s && totalStamp && ownershipPanel}

      {/* 송달료 세부 구성 (기발생 + 결정정본 + 모바일단문) */}
      {showExpense && <div className={hasDeliveryDetail ? 'grid items-end gap-2 sm:grid-cols-3' : undefined}>
      {hasDeliveryDetail && (
        <div className="contents">
          <div className="contents">
            <Field
              numeric
              label="기발생 송달료 (원)"
              compact
              value={c.deliveryDetail?.incurred || ''}
              change={(v) => {
                const detail = {
                  incurred: v,
                  decision: c.deliveryDetail?.decision ?? '',
                  mobile: c.deliveryDetail?.mobile || '',
                };
                const total = BigInt(detail.incurred || '0') + BigInt(detail.decision || '0') + BigInt(detail.mobile || '0');
                update({ deliveryDetail: detail, paid: total > 0n ? total.toString() : '' });
              }}
            />
            <Field
              numeric
              label="결정정본 송달료 (원)"
              compact
              value={c.deliveryDetail?.decision ?? ''}
              change={(v) => {
                const detail = {
                  incurred: c.deliveryDetail?.incurred || '',
                  decision: v,
                  mobile: c.deliveryDetail?.mobile || '',
                };
                const total = BigInt(detail.incurred || '0') + BigInt(detail.decision || '0') + BigInt(detail.mobile || '0');
                update({ deliveryDetail: detail, paid: total > 0n ? total.toString() : '' });
              }}
            />
            <Field
              numeric
              label="모바일단문 (원)"
              compact
              value={c.deliveryDetail?.mobile || ''}
              change={(v) => {
                const detail = {
                  incurred: c.deliveryDetail?.incurred || '',
                  decision: c.deliveryDetail?.decision ?? '',
                  mobile: v,
                };
                const total = BigInt(detail.incurred || '0') + BigInt(detail.decision || '0') + BigInt(detail.mobile || '0');
                update({ deliveryDetail: detail, paid: total > 0n ? total.toString() : '' });
              }}
            />
          </div>
        </div>
      )}

      <div
        className={
          hasDeliveryDetail
            ? 'contents'
            : c.kind === '변호사보수'
            ? 'grid gap-2.5'
            : !s
              ? c.kind === '기타 비용'
                ? 'grid gap-2 sm:grid-cols-3'
                : allowsRefund
                  ? 'grid gap-2 sm:grid-cols-2'
                  : 'grid gap-2'
              : c.kind === '기타 비용'
                ? 'grid gap-2.5 sm:grid-cols-3'
                : 'grid gap-2.5 sm:grid-cols-2'
        }
      >
        {c.kind === '기타 비용' && (
          <Field compact={!s} label="비용명" value={c.title} change={(title) => update({ title })} />
        )}
        {!hasDeliveryDetail && <Field
          numeric
          label={c.kind === '변호사보수' ? '변호사보수액 (원)' : '납부액 (원)'}
          compact={!s}
          value={c.paid}
          change={(paid) => update({ paid })}
        />}
        {allowsRefund && !hasDeliveryDetail && (
          <Field
            numeric
            label="환급액 (원)"
            compact={!s}
            value={c.refund}
            change={(refund) => update({ refund })}
          />
        )}
      </div>
      {s && c.kind === '변호사보수' && (() => {
        const fr = c.feeReduction;
        const rate = fr?.discretionaryRate;
        const isHalf = Boolean(rate && rate.n === '1' && rate.d === '2');
        const isCustomRate = Boolean(rate && !isHalf);
        const hasAdjust = Boolean(fr?.beforeValue || rate || c.recognized);
        const patchReduction = (patch: Partial<FeeReduction>) => {
          const next: FeeReduction = { ...fr, ...patch };
          if (!next.beforeValue) delete next.beforeValue;
          if (!next.discretionaryRate) delete next.discretionaryRate;
          update({ feeReduction: next.beforeValue || next.discretionaryRate ? next : undefined });
        };
        const summaryParts = [
          fr?.beforeValue ? `감축 전 ${natural(fr.beforeValue) !== null ? won(natural(fr.beforeValue)!) : fr.beforeValue}` : '',
          rate ? `재량감액 ${rate.n || '?'}/${rate.d || '?'}` : '',
          c.recognized ? `인정액 ${natural(c.recognized) !== null ? won(natural(c.recognized)!) : c.recognized}` : '',
        ].filter(Boolean);
        return (
          <details open={hasAdjust || undefined} className="pt-0.5">
            <summary className="cursor-pointer select-none text-xs font-medium text-slate-500 hover:text-slate-800">
              감축 · 인정액 조정{summaryParts.length ? ` · ${summaryParts.join(' · ')}` : ''}
            </summary>
            <div className="mt-2 space-y-2.5 rounded-md border border-slate-200 bg-slate-50/70 p-2.5">
              <Field
                numeric
                compact
                label="감축 전 소가 (원)"
                value={fr?.beforeValue || ''}
                change={(beforeValue) => patchReduction({ beforeValue: beforeValue || undefined })}
              />
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-700">재량감액</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={!rate}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium ${!rate ? 'border-blue-600 bg-blue-50 text-blue-900' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}
                    onClick={() => patchReduction({ discretionaryRate: undefined })}
                  >
                    없음
                  </button>
                  <button
                    type="button"
                    aria-pressed={isHalf}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium ${isHalf ? 'border-blue-600 bg-blue-50 text-blue-900' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}
                    onClick={() => patchReduction({ discretionaryRate: { n: '1', d: '2' } })}
                  >
                    1/2
                  </button>
                  <button
                    type="button"
                    aria-pressed={isCustomRate}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium ${isCustomRate ? 'border-blue-600 bg-blue-50 text-blue-900' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}
                    onClick={() => patchReduction({ discretionaryRate: isCustomRate ? rate : { n: '1', d: '3' } })}
                  >
                    직접 비율
                  </button>
                  {isCustomRate && rate && (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-700">
                      <input
                        aria-label="재량감액 분자"
                        inputMode="numeric"
                        className={input + ' w-14 py-1 text-right tabular-nums'}
                        value={rate.n}
                        onChange={e => patchReduction({ discretionaryRate: { n: e.target.value.replace(/\D/g, ''), d: rate.d } })}
                      />
                      <span>/</span>
                      <input
                        aria-label="재량감액 분모"
                        inputMode="numeric"
                        className={input + ' w-14 py-1 text-right tabular-nums'}
                        value={rate.d}
                        onChange={e => patchReduction({ discretionaryRate: { n: rate.n, d: e.target.value.replace(/\D/g, '') } })}
                      />
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[160px] flex-1">
                  <Field
                    numeric
                    compact
                    label="인정액 (원)"
                    value={c.recognized || ''}
                    change={(recognized) => update({ recognized: recognized === '' ? undefined : recognized })}
                  />
                </div>
                {hasAdjust && (
                  <button
                    type="button"
                    className={button}
                    onClick={() => update({ feeReduction: undefined, recognized: undefined })}
                  >
                    해제
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                청구감축 시 심급 소가에 감축 후 소가를 적고, 감축 전 소가·재량감액을 입력하세요.
              </p>
            </div>
          </details>
        );
      })()}
      {s && c.kind !== '변호사보수' && (
        <details open={Boolean(c.recognized) || undefined} className="pt-0.5">
          <summary className="cursor-pointer select-none text-xs font-medium text-slate-500 hover:text-slate-800">
            인정액 직접 입력{c.recognized ? ` · ${natural(c.recognized) !== null ? won(natural(c.recognized)!) : c.recognized}` : ''}
          </summary>
          <div className="mt-2 flex flex-wrap items-end gap-2 rounded-md border border-slate-200 bg-slate-50/70 p-2.5">
            <div className="min-w-[160px] flex-1">
              <Field
                numeric
                compact
                label="인정액 (원)"
                value={c.recognized || ''}
                change={(recognized) => update({ recognized: recognized === '' ? undefined : recognized })}
              />
            </div>
            {c.recognized && (
              <button
                type="button"
                className={button}
                onClick={() => update({ recognized: undefined })}
              >
                해제
              </button>
            )}
            <p className="w-full text-[11px] text-slate-500">
              감액·불산입 시 입력 (비우면 자동 계산)
            </p>
            {c.recognized && net !== null && natural(c.recognized) !== null && natural(c.recognized)! > net && (
              <p role="status" className="w-full text-xs text-amber-800">
                검토 인정액이 실지출액을 초과합니다.
              </p>
            )}
          </div>
        </details>
      )}
      </div>}

      {showExpense && appealDelivery && showClaim && <details open={savedDeliveryScope}
        className="space-y-2 rounded-md border border-slate-200 p-3">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">청구별·불복분별 비용 구분 (선택)</summary>
        <div className="space-y-3 pt-2">
          <p className="text-xs text-slate-600">별도로 구분하지 않으면 공통비용으로 처리합니다. 특정 청구나 불복분에만 발생한 송달료인 경우 변경하세요.</p>
          {claimScopeInput}
          {showAppealScope && appealScopeInput}
          {(c.appealPart || c.appealSplit) && <button className={button} type="button"
            onClick={() => update({ appealPart: undefined, appealSplit: undefined })}>불복 부분별 비용 설정 해제</button>}
        </div>
      </details>}

      {showAllocation && !showExpense && appealDelivery && (separateClaims || directionalAppeal) && <p className="text-xs text-slate-600">
        청구별·불복분별 부담 주문이 있습니다. 송달료가 특정 청구나 불복분에만 발생했다면 ① 지출 비용 입력의 ‘청구별·불복분별 비용 구분’에서 확인하세요.
      </p>}

      {showExpense && showClaim && !appealDelivery && (
        <div className="space-y-2 rounded-md border border-blue-100 bg-blue-50/40 p-3">
          {c.kind === '인지대' ? <p className="text-sm font-semibold text-slate-800">기존 공통 인지대의 발생 범위: 본소·반소 공통</p> : claimScopeInput}
        </div>
      )}

      {showExpense && showAppealScope && !appealDelivery &&
        (c.kind !== '변호사보수' || showSavedFeeAppealScope) && (
        <div className="space-y-2 rounded-md border border-blue-200 bg-blue-50/40 p-3">
          {c.kind !== '변호사보수' && (c.kind === '인지대' ? <p className="text-sm font-semibold text-slate-800">
            {costAppealPart === '공통' ? '기존 반소 불복분 공통 인지대' : '반소 ' + costAppealPart + ' 불복분 인지대'}
          </p> : appealScopeInput)}
          {showSavedFeeAppealScope && <p className="text-sm font-medium text-slate-800">기존 대리 범위: 반소 {costAppealPart} 불복분</p>}
          {c.kind !== '변호사보수' && <p className="text-xs text-slate-600">반소 원고·피고 불복 부분에 다른 부담 주문을 적용할 때 사용합니다.</p>}
          {c.kind !== '인지대' && (c.appealPart || c.appealSplit) && <button className={button} type="button"
            onClick={() => update({ appealPart: undefined, appealSplit: undefined })}>불복 부분별 비용 설정 해제</button>}
        </div>
      )}

      {showExpense && s && c.kind === '변호사보수' && (
        <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
          <p className="text-sm font-semibold text-blue-950">소가 기준 보수 한도 계산</p>
          <p className="text-xs leading-relaxed text-slate-600">변호사보수의 소송비용 산입에 관한 규칙 별표 기준</p>
          {recognizedFeeIssue && <p role="status" className="text-xs text-amber-800">{recognizedFeeIssue}</p>}
          {feeBasis !== null && feeLimit !== null && feeLimitDetail ? (
            <div className="space-y-2 text-sm text-slate-800">
              {feeLimitDetail.beforeValue !== undefined && feeLimitDetail.beforeLimit !== undefined && feeLimitDetail.afterLimit !== undefined ? (
                <>
                  <p className="break-words">
                    감축 전 <strong className="tabular-nums">{won(feeLimitDetail.beforeValue)}</strong> → 감축 후 <strong className="tabular-nums">{won(feeBasis)}</strong>
                  </p>
                  <p className="break-words text-xs leading-relaxed tabular-nums">
                    감축분 한도: {won(feeLimitDetail.beforeLimit)} − {won(feeLimitDetail.afterLimit)} = <strong>{won(feeLimitDetail.baseLimit)}</strong>
                  </p>
                  {feeLimitDetail.discretionaryRate && (
                    <p className="break-words text-xs leading-relaxed tabular-nums">
                      재량감액 ({feeLimitDetail.discretionaryRate.n.toString()}/{feeLimitDetail.discretionaryRate.d.toString()}) 적용 한도: <strong>{won(feeLimit)}</strong>
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p className="break-words">
                    적용 소가 <strong className="tabular-nums">{won(feeBasis)}</strong>
                    <span className="ml-1 text-xs text-slate-600">
                      ({!s.counter ? '본소' : (c.claim || '공통') === '공통' ? `본소·반소 ${s.counterFeeMode}` : c.claim})
                    </span>
                  </p>
                  <p className="break-words text-xs leading-relaxed tabular-nums">
                    한도 계산식: {ordinaryFeeFormula(feeBasis)} = <strong>{won(feeLimitDetail.baseLimit)}</strong>
                  </p>
                  {feeLimitDetail.discretionaryRate && (
                    <p className="break-words text-xs leading-relaxed tabular-nums">
                      재량감액 ({feeLimitDetail.discretionaryRate.n.toString()}/{feeLimitDetail.discretionaryRate.d.toString()}) 적용 한도: <strong>{won(feeLimit)}</strong>
                    </p>
                  )}
                  {feeBasis <= BigInt(3000000) && <p className="text-xs text-slate-600">소가 300만원 이하 구간의 보수 한도는 30만원입니다.</p>}
                </>
              )}
              <div className="border-t border-blue-200 pt-2">
                {recognizedFee !== null && net !== null ? (
                  <>
                    <p className="break-words text-xs leading-relaxed">{c.recognized ? '검토 인정액 적용' : <>입력 보수 {won(net)}와 적용 한도 {won(feeLimit)} 중 작은 금액 적용</>}</p>
                    <p className="mt-1 font-semibold text-blue-950">소송비용 산입액 <span className="tabular-nums">{won(recognizedFee)}</span></p>
                  </>
                ) : (
                  !recognizedFeeIssue && <p className="text-xs text-slate-600">변호사보수액을 입력하면 한도와 비교한 소송비용 산입액을 표시합니다.</p>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-slate-600">
              {expandedFeeClaims.length ? '항소심 소가와 청구확장의 변경 전·후 금액, 보수 대리 범위를 확인하세요.' : !s.counter || c.claim === '본소'
                ? '해당 심급의 본소 소가를 확인하세요.'
                : c.claim === '반소'
                  ? '반소 전체 소가를 확인하세요.'
                  : '본소·반소 전체 소가와 합산·흡수 선택을 확인하세요.'}
              {' '}입력을 완료하면 보수 한도 계산식을 표시합니다.
            </p>
          )}
        </div>
      )}

      {s?.counter && s.partialCounter && c.paid && <PartialAllocationPreview cost={c} stage={s} stages={stages} parties={parties} label={label} />}
      {showExpense && footerContent}
      {allocationControls && (showExpense ? (
        <details open={hasSavedAllocationOverride || needsOpponentChoice || undefined}
          className="rounded-md border border-slate-200 bg-slate-50/70 p-3">
          <summary className="cursor-pointer text-sm font-medium text-slate-800">상세 배분 설정 (선택)</summary>
          <div className="mt-3 space-y-3">{allocationControls}</div>
        </details>
      ) : (
        <div className="space-y-3">{allocationControls}</div>
      ))}
    </div>
  );
  if (!issues || !showExpense) return editor;
  const issue = issues.find(item => item.stageId === s?.id && item.costId === c.id);
  const warning = Boolean(issue || invalidOwner || stampIssue || recognizedFeeIssue || needsOpponentChoice);
  const first = parties.find(p => p.id === owners[0]);
  const owner = s && first ? label(first) + (owners.length > 1 ? ` 외 ${owners.length - 1}명` : '') : '';
  const info = [owner, s?.counter && c.kind !== '인지대' && costClaim, c.title].filter(Boolean).join(' · ');
  return (
    <InputFold title={<b>{title}</b>} info={info} incomplete={net === null || !owners.length}
      warning={warning} amount={net === null ? '금액 입력' : won(net)}>
      {issue && <p className="p-2 text-xs text-amber-800">{issue.message}</p>}
      {editor}
    </InputFold>
  );
}
