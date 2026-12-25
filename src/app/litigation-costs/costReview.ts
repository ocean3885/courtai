import {
  claimPlaintiffs,
  costOwnerIds,
  isApplicantCost,
  isApplicantSideParty,
  orderCoversPriorStage,
  stageLevel,
  usesClaimRelations,
  type AppealRole,
  type Cost,
  type CostClaim,
  type MemberValueType,
  type Party,
  type RecordedValue,
  type Rule,
  type Stage,
  type ValueMode,
} from './caseInput';
import { appealClaimValue, appealPortionValue, appealValueIssues, isReviewBurdenMode, isUnchallengedCassationClaim, reviewBurdenBasis, reviewScopeValues, reviewTerms } from './appealValues';
import { ordinaryFeeLimit } from './ordinaryFee';
import { claimOpponentIds, claimRelationIssue, claimOwnerAmounts, claimRelationAmounts, stageClaimRelations } from './relationValues';
import { isTotalStamp, stampCostLabel, stampScopeIssue, stampScopes, stampScopeValue } from './stampCosts';
import { calculationSupportIssues } from './calculationSupport';
import { counterPartyIds, appealCounterFilingValue, feeOwnerKeys, isNewAppealCounter } from './appealCounter';
import { claimExpansionIncreaseTotal, expansionClaimKey, expansionFeeClaims, expansionIncrease, expansionParties, isExpansionStampOrder } from './claimExpansions';

export type Amount = { n: bigint; d: bigint };
const zero = BigInt(0);
const one = BigInt(1);
export function fraction(n: bigint, d = one): Amount {
  let a = n < zero ? -n : n,
    b = d;
  while (b) [a, b] = [b, a % b];
  return { n: n / a, d: d / a };
}
export const add = (a: Amount, b: Amount) => fraction(a.n * b.d + b.n * a.d, a.d * b.d);
export const subtract = (a: Amount, b: Amount) => add(a, { n: -b.n, d: b.d });
export const product = (a: Amount, b: Amount) => fraction(a.n * b.n, a.d * b.d);
export const nothing = fraction(zero);
export const money = (a: Amount) =>
  a.d === one
    ? a.n.toLocaleString('ko-KR') + '원'
    : a.n.toLocaleString('ko-KR') + '/' + a.d.toLocaleString('ko-KR') + '원';
const ratio = (a: Amount) => a.n + '/' + a.d;
// Truncate only the final settlement, after all allocations and offsets.
export const truncateWon = (amount: Amount): Amount => fraction(amount.n / amount.d);
export type CalculationStep = {
  label: string; input: Amount; factor: Amount; raw: Amount; amount: Amount; discarded: Amount;
};

// Keep rational amounts through every intermediate calculation.
export function calculateSteps(value: Amount, factors: { label: string; factor: Amount }[]) {
  let amount = value;
  const steps: CalculationStep[] = [];
  for (const { label, factor } of factors) {
    if (factor.n === factor.d) continue;
    const raw = product(amount, factor);
    steps.push({ label, input: amount, factor, raw, amount: raw, discarded: nothing });
    amount = raw;
  }
  return { amount, exactAmount: amount, steps,
    formula: steps.length ? steps.map(s => `${s.label}: ${money(s.input)} × ${ratio(s.factor)} = ${money(s.raw)}`).join(' → ') : money(value),
  };
}
function integer(s: string | undefined, label: string) {
  if (!s || !/^\d{1,16}$/.test(s)) throw Error(label + '을 확인하세요.');
  return BigInt(s);
}
const parseNatural = (s: string | undefined): bigint | null =>
  s && /^\d{1,16}$/.test(s) ? BigInt(s) : null;

export function combinePartyValues(values: bigint[], mode: ValueMode = '합산'): bigint {
  if (!values.length) return zero;
  return mode === '흡수'
    ? values.reduce((a, b) => (a > b ? a : b), zero)
    : values.reduce((a, b) => a + b, zero);
}

export function sideValueMode(s: Stage, isApplicantSide: boolean, counter = false): ValueMode {
  if (counter) return s.counterValueMode || '합산';
  return (isApplicantSide ? s.applicantValueMode : s.opponentValueMode) || s.valueMode || '합산';
}

function bundleMemberValue(s: Stage, row: RecordedValue, id: string, counter: boolean): bigint | null {
  return parseNatural(row.amount) ?? (!counter && s.useIndividualValues === undefined ? parseNatural(s.members[id]?.value) : null);
}

function individualMemberValue(s: Stage, id: string, counter: boolean): bigint | null {
  if (counter) return s.useCounterIndividualValues ? parseNatural(s.members[id]?.counterValue) : null;
  // Stages created before the checkbox used their individual values by default.
  return s.useIndividualValues === false ? null : parseNatural(s.members[id]?.value);
}

export function stageMemberValue(s: Stage, id: string, counter = false): bigint | null {
  const bundle = (counter ? s.counterValues : s.mainValues)?.find((row) => row.ids.includes(id));
  return bundle ? bundleMemberValue(s, bundle, id, counter) : individualMemberValue(s, id, counter);
}

export function allocationMemberValue(s: Stage, p: Party, claim?: '본소' | '반소'): bigint | null {
  if (claim) return stageMemberValue(s, p.id, claim === '반소');
  if (!s.counter || !s.mainValueTarget || (s.mainValueTarget === '신청인측') === isApplicantSideParty(p)) {
    return stageMemberValue(s, p.id);
  }
  return s.counter ? stageMemberValue(s, p.id, true) : null;
}

export function combineStageMemberValues(
  s: Stage,
  memberIds: string[],
  defaultMode: ValueMode = '합산',
  counter = false
): bigint | null {
  const bundledRows = (counter ? s.counterValues : s.mainValues) || [];
  const handledByBundle = new Set<string>();
  let bundleSum = zero;
  let bundleMax = zero;
  let hasAnyValue = false;

  for (const row of bundledRows) {
    const overlappingIds = row.ids.filter((id) => memberIds.includes(id));
    if (!overlappingIds.length) continue;
    overlappingIds.forEach((id) => handledByBundle.add(id));
    const amount =
      overlappingIds.map((id) => bundleMemberValue(s, row, id, counter)).find((v) => v !== null) ?? null;
    if (amount !== null) {
      hasAnyValue = true;
      bundleSum += amount;
      if (amount > bundleMax) bundleMax = amount;
    }
  }

  const validEntries: { val: bigint; type: MemberValueType }[] = [];
  for (const id of memberIds) {
    if (handledByBundle.has(id)) continue;
    const val = individualMemberValue(s, id, counter);
    if (val === null) continue;
    const type = (!counter && s.members[id]?.valueType) || (defaultMode === '흡수' ? '흡수' : '개별');
    validEntries.push({ val, type });
  }
  if (!validEntries.length && !hasAnyValue) return null;

  let individualSum = zero;
  let common1Max = zero;
  let common2Max = zero;
  let absorbedMax = zero;

  for (const entry of validEntries) {
    if (entry.type === '개별') {
      individualSum += entry.val;
    } else if (entry.type === '공통') {
      if (entry.val > common1Max) common1Max = entry.val;
    } else if (entry.type === '공통2') {
      if (entry.val > common2Max) common2Max = entry.val;
    } else if (entry.type === '흡수') {
      if (entry.val > absorbedMax) absorbedMax = entry.val;
    }
  }

  if (defaultMode === '흡수') {
    const maxUnbundled = [individualSum, common1Max, common2Max, absorbedMax].reduce(
      (a, b) => (a > b ? a : b),
      zero
    );
    return bundleMax >= maxUnbundled ? bundleMax : maxUnbundled;
  }

  const baseSum = bundleSum + individualSum + common1Max + common2Max;
  return baseSum >= absorbedMax ? baseSum : absorbedMax;
}

export function sideEffectiveValue(s: Stage, parties: Party[], isApplicantSide: boolean, counter = false): bigint | null {
  const mode = sideValueMode(s, isApplicantSide, counter);
  const sideIds = parties
    .filter((p) => isApplicantSideParty(p) === isApplicantSide && s.members[p.id])
    .map((p) => p.id);
  return combineStageMemberValues(s, sideIds, mode, counter);
}

// The entered stage values are independent of individual values and relation labels.
export function stageEffectiveValue(s: Stage): bigint | null {
  const values = reviewScopeValues(s);
  return values ? appealClaimValue(values.main) : parseNatural(s.value);
}

export function counterEffectiveValue(s: Stage): bigint | null {
  if (isNewAppealCounter(s)) return appealCounterFilingValue(s);
  if (s.appealCounterMode === 'pending') return null;
  const values = reviewScopeValues(s);
  return s.counter ? values ? appealClaimValue(values.counter) : parseNatural(s.counterValue) : null;
}

export function stageClaimValueWithExpansion(s: Stage, claim: SpecificClaim): bigint | null {
  const base = claim === '본소' ? stageEffectiveValue(s) : counterEffectiveValue(s);
  const increase = claimExpansionIncreaseTotal(s, claim);
  if (base === null || increase === null) return null;
  return s.appealValues ? base + increase : base;
}

function costCounterValue(cost: Cost, stage: Stage): bigint | null {
  if (cost.appealPart && cost.appealPart !== '공통') {
    const counter = reviewScopeValues(stage)?.counter;
    if (counter) return appealPortionValue(counter, cost.appealPart);
    if (stageLevel(stage, 0) === '항소심' || stage.cassationValues) return null;
  }
  return counterEffectiveValue(stage);
}

export function combineCounterStageValue(s: Stage, main: bigint | null, counter: bigint | null): bigint | null {
  if (!s.counterFeeMode) return null;
  if (s.counterFeeMode === '직접 입력') return parseNatural(s.counterCombinedValue || '');
  if (main === null || counter === null) return null;
  return combinePartyValues([main, counter], s.counterFeeMode);
}

export function resolveFeeBasisValue(cost: Cost, s: Stage): bigint | null {
  const affectedClaims = expansionFeeClaims(cost, s);
  const expandedBasis = (claim: SpecificClaim) => {
    const value = parseNatural(cost.expansionFeeValues?.[expansionClaimKey(claim)] || '');
    return value !== null && value > zero ? value : stageClaimValueWithExpansion(s, claim);
  };
  const main = affectedClaims.includes('본소') ? expandedBasis('본소') : stageEffectiveValue(s);
  if (!s.counter) return main;
  const claim = cost.claim || '공통';
  if (claim === '본소') return main;
  const counter = affectedClaims.includes('반소') ? expandedBasis('반소') : costCounterValue(cost, s);
  if (claim === '반소') return counter;
  return combineCounterStageValue(s, main, counter);
}

export function expenseNet(c: Cost) {
  const net = integer(c.paid, c.kind === '변호사보수' ? '변호사보수액' : '납부액') - integer(c.refund, '환급액');
  if (net < zero) throw Error('환급액이 납부액을 초과합니다.');
  return net;
}
export type FeeLimitDetail = {
  limit: bigint;
  baseLimit: bigint;
  beforeValue?: bigint;
  beforeLimit?: bigint;
  afterLimit?: bigint;
  discretionaryRate?: { n: bigint; d: bigint };
};

export function resolveFeeLimit(cost: Cost, feeBasis: bigint | null): FeeLimitDetail | null {
  if (feeBasis === null) return null;
  const fr = cost.feeReduction;
  const afterLimit = feeBasis === zero && fr?.beforeValue ? zero : ordinaryFeeLimit(feeBasis);
  let beforeValue: bigint | undefined;
  let beforeLimit: bigint | undefined;
  let baseLimit = afterLimit;

  if (fr?.beforeValue) {
    beforeValue = integer(fr.beforeValue, '감축 전 소가');
    if (beforeValue <= feeBasis) {
      throw Error('감축 전 소가는 현재 심급 소가(감축 후)보다 커야 합니다.');
    }
    beforeLimit = ordinaryFeeLimit(beforeValue);
    baseLimit = beforeLimit - afterLimit;
  }

  let discretionaryRate: { n: bigint; d: bigint } | undefined;
  let limit = baseLimit;
  if (fr?.discretionaryRate) {
    const n = integer(fr.discretionaryRate.n, '재량감액 분자');
    const d = integer(fr.discretionaryRate.d, '재량감액 분모');
    if (d <= zero || n <= zero || n > d) {
      throw Error('재량감액 비율은 0보다 크고 1 이하로 입력하세요.');
    }
    discretionaryRate = { n, d };
    limit = (baseLimit * n) / d;
  }

  return {
    limit,
    baseLimit,
    ...(beforeValue !== undefined ? { beforeValue, beforeLimit, afterLimit } : {}),
    ...(discretionaryRate ? { discretionaryRate } : {}),
  };
}

export type ReviewedExpense = {
  cost: Cost;
  displayName?: string;
  owners: string[];
  paid: bigint;
  refund: bigint;
  net: bigint;
  recognized: bigint;
  feeBasis: bigint | null;
  feeLimit: bigint | null;
  feeLimitDetail?: FeeLimitDetail | null;
};

export function recognizedExpenseAmount(cost: Cost, net: bigint, feeLimit: bigint | null): bigint {
  if (cost.recognized) {
    const reviewed = integer(cost.recognized, '검토 인정액');
    if (reviewed > net) throw Error(cost.kind === '변호사보수' ? '검토 인정액이 입력한 변호사보수액을 초과합니다.' : '검토 인정액이 실지출액을 초과합니다.');
    if (feeLimit !== null && reviewed > feeLimit)
      throw Error('보수 인정액이 일반 본안 한도를 초과합니다.');
    return reviewed;
  }
  if (cost.kind !== '변호사보수') return net;
  if (feeLimit === null) throw Error('해당 심급 소가 또는 보수의 증빙 검토 인정액을 입력하세요.');
  return feeLimit < net ? feeLimit : net;
}

function reviewExpense(cost: Cost, s: Stage, parties: Party[]): ReviewedExpense {
  const net = expenseNet(cost);
  const feeBasis = cost.kind === '변호사보수' ? resolveFeeBasisValue(cost, s) : null;
  const feeLimitDetail = cost.kind === '변호사보수' ? resolveFeeLimit(cost, feeBasis) : null;
  const feeLimit = feeLimitDetail?.limit ?? null;
  if (cost.kind === '변호사보수' && feeBasis === null && expansionFeeClaims(cost, s).length)
    throw Error('변호사보수 산정에 적용할 항소심 소가와 청구확장 금액, 보수 대리 범위를 확인하세요.');
  if (cost.kind === '변호사보수' && s.counter && (s.counterFeeMode || cost.claim) && feeBasis === null)
    throw Error('보수 대리 범위에 해당하는 본소·반소 소가와 합산·흡수 기준을 확인하세요.');
  const recognized = recognizedExpenseAmount(cost, net, feeLimit);
  return { cost, displayName: cost.kind === '인지대'
    ? stampCostLabel(cost, s, inferredCostClaim(cost, s, parties), inferredCostAppealPart(cost, s)) : undefined,
    owners: costOwnerIds(cost),
    paid: BigInt(cost.paid), refund: BigInt(cost.refund), net, recognized, feeBasis, feeLimit, feeLimitDetail };
}
function allocationValues(ids: string[], method: string, s: Stage, parties: Party[], claim?: '본소' | '반소') {
  if (!ids.length || ids.some((id) => !s.members[id])) throw Error('해당 심급의 대상 당사자를 확인하세요.');
  if (ids.length === 1) return [one];
  if (method !== '균분' && method !== '소가 비율' && method !== '안분')
    throw Error('여러 당사자 사이의 기준(균분/안분)을 선택하세요.');
  return ids.map((id) => {
    if (method === '균분') return one;
    const party = parties.find((p) => p.id === id);
    const value = party ? allocationMemberValue(s, party, claim) : null;
    if (value !== null) return value;
    throw Error('안분 대상의 공통소가를 입력하거나, 해당 청구의 당사자별 소가(비용 안분용)를 선택하고 금액을 입력하세요.');
  });
}
function normalizedWeights(values: bigint[]) {
  const sum = values.reduce((a, b) => a + b, zero);
  if (!sum) throw Error('대상 당사자의 소가 합계가 0원입니다.');
  return values.map((n) => fraction(n, sum));
}

export function claimFeeOwnerAllocation(stage: Stage, parties: Party[], ids: string[], claim: '본소' | '반소' = '본소') {
  const values = claimOwnerAmounts(stage, parties, ids, claim);
  const total = values.reduce((sum, value) => sum + value, zero);
  if (!total) throw Error('선택한 귀속자의 소가 합계가 0원입니다. 소가를 확인하거나 균분 또는 직접 비율을 선택하세요.');
  return { total, rows: ids.map((id, i) => ({ id, value: values[i], share: fraction(values[i], total) })) };
}

function costOwnerWeights(cost: Cost, ids: string[], stage: Stage, parties: Party[], claim?: '본소' | '반소') {
  const effectiveClaim = claim ?? (!stage.counter ? '본소' : undefined);
  if (ids.length > 1 && effectiveClaim && usesClaimRelations(stage, effectiveClaim) && cost.method !== '균분' && cost.method !== '직접 비율') {
    if (cost.kind === '변호사보수' || cost.kind === '인지대') {
      if (cost.method === '안분' || cost.method === '소가 비율')
        return claimFeeOwnerAllocation(stage, parties, ids, effectiveClaim).rows.map(row => row.share);
    }
    throw Error('공동 지출의 귀속 기준을 선택하세요. 균분하거나 당사자별 비율을 직접 입력할 수 있습니다.');
  }
  if (ids.length > 1 && !effectiveClaim && (usesClaimRelations(stage, '본소') || usesClaimRelations(stage, '반소')) &&
      (cost.method === '안분' || cost.method === '소가 비율')) {
    const hasAll1D = ids.every(id => {
      const party = parties.find(p => p.id === id);
      return party && allocationMemberValue(stage, party, claim) !== null;
    });
    if (!hasAll1D)
      throw Error('본소·반소 청구 관계별 소가표를 사용할 때 본소·반소 공통 비용을 안분하려면 비용 발생 범위(본소/반소)를 지정하거나 균분·직접 비율을 선택하세요.');
  }
  if (ids.length < 2 || cost.method !== '직접 비율')
    return normalizedWeights(allocationValues(ids, cost.method, stage, parties, claim));
  if (ids.some(id => !stage.members[id])) throw Error('해당 심급의 비용 귀속자를 확인하세요.');
  const values = ids.map(id => integer(cost.ownerWeights?.[id], '공동 지출의 당사자별 귀속 비율'));
  const total = values.reduce((sum, value) => sum + value, zero);
  if (!total) throw Error('공동 지출의 귀속 비율 합계가 0입니다.');
  return values.map(value => fraction(value, total));
}
export function burden(rule: Rule, ownerOnLeft: boolean) {
  switch (rule.mode) {
    case '각자 부담':
      return nothing;
    case '1측 전부 부담':
      return fraction(ownerOnLeft ? zero : one);
    case '2측 전부 부담':
      return fraction(ownerOnLeft ? one : zero);
    case '비율로 분담': {
      const n = integer(rule.n, '부담 분자'),
        d = integer(rule.d, '분모');
      if (!d || n > d) throw Error('부담 비율을 확인하세요.');
      return fraction(ownerOnLeft ? d - n : n, d);
    }
    default:
      throw Error('부담 방식을 선택하세요.');
  }
}

function expenseBurden(expense: ReviewedExpense, rule: Rule, owner: string, basis?: ReturnType<typeof reviewBurdenBasis>) {
  const ownerOnLeft = rule.left.includes(owner);
  if (!isReviewBurdenMode(rule.mode)) return { label: '부담률 적용', factor: burden(rule, ownerOnLeft) };
  if (!basis) throw Error('해당 심급의 부담 주문과 불복금액을 확인하세요.');
  if (expense.cost.kind === '인지대') return { label: '인지대 각자 부담', factor: nothing };
  if (expense.cost.kind === '송달료') return { label: '송달료 양측 균분', factor: fraction(1n, 2n) };
  if (expense.cost.kind === '변호사보수') {
    const opponentValue = ownerOnLeft ? basis.respondent : basis.applicant;
    const side = ownerOnLeft ? '피신청인 측' : '신청인 측';
    return {
      label: `${side} 불복금액 ${money(fraction(opponentValue))} ÷ ${basis.totalLabel} ${money(fraction(basis.total))}`,
      factor: fraction(opponentValue, basis.total),
    };
  }
  if (expense.recognized === zero) return { label: '산입액 없음', factor: nothing };
  throw Error('이 주문은 인지대·변호사보수·송달료만 자동 계산합니다. 기타 비용의 부담 기준을 확인하세요.');
}
const includesOwner = (r: Rule, id: string) => r.left.includes(id) || r.right.includes(id);
type SpecificClaim = '본소' | '반소';
function counterOrderLimit(stages: Stage[], index: number): number {
  const newCounter = stages.findIndex((stage, i) => i > index && isNewAppealCounter(stage));
  return newCounter < 0 ? stages.length : newCounter;
}

export function needsClaimAllocation(stages: Stage[], index: number, ownerIds?: string[]): boolean {
  if (stages[index] && (isNewAppealCounter(stages[index]) || (stages[index].counter && stages[index].partialCounter))) return true;
  const counterLimit = counterOrderLimit(stages, index);
  return stages.some((s, i) => i >= index && s.rules.some(r =>
    (i === index || orderCoversPriorStage(r, stages[index], index)) && !isExpansionStampOrder(s, r) && (r.claim === '본소' || r.claim === '반소') &&
    (r.claim !== '반소' || i < counterLimit) &&
    (!ownerIds?.length || ownerIds.some(id => includesOwner(r, id)))
  ));
}

export function inferredCostClaim(c: Cost, s: Stage, parties: Party[]): CostClaim | undefined {
  if (c.claim) return c.claim;
  if (!s.counter) return '본소';
  if (c.kind !== '인지대') return '공통';
  const owners = costOwnerIds(c);
  const values = reviewScopeValues(s);
  if (values) {
    const claims = owners.map(id => {
      const inClaim = (claim: typeof values.main | undefined) => Boolean(claim &&
        [...claim.plaintiff.partyIds, ...claim.defendant.partyIds].includes(id));
      const main = inClaim(values.main), counter = inClaim(values.counter);
      return main === counter ? undefined : main ? '본소' : '반소';
    });
    return claims.length && claims[0] && claims.every(claim => claim === claims[0]) ? claims[0] : undefined;
  }
  const claims = owners.map(id => {
    const m = s.members[id];
    const p = parties.find(p => p.id === id);
    if (s.mainValueTarget && p)
      return (s.mainValueTarget === '신청인측') === isApplicantSideParty(p) ? '본소' : '반소';
    if (m?.counterRole === '반소원고') return '반소';
    if (m?.role === '원고') return '본소';
    return undefined;
  });
  return claims.length && claims[0] && claims.every(c => c === claims[0]) ? claims[0] : undefined;
}

export function inferredCostAppealPart(c: Cost, s: Stage): Cost['appealPart'] {
  if (isTotalStamp(c) || c.stampEntry === 'expansion') return undefined;
  if (c.appealPart) return c.appealPart;
  // Preserve saved common-cost allocations and infer only this appeal's stamp costs.
  const counter = reviewScopeValues(s)?.counter;
  if (c.appealSplit || c.kind !== '인지대' || stageLevel(s, 0) === '1심' || !counter)
    return undefined;
  const owners = costOwnerIds(c);
  const parts = owners.map(id => {
    const plaintiff = counter.plaintiff.partyIds.includes(id);
    const defendant = counter.defendant.partyIds.includes(id);
    return plaintiff === defendant ? undefined : plaintiff ? '원고' : '피고';
  });
  return parts.length && parts[0] && parts.every(part => part === parts[0]) ? parts[0] : undefined;
}

type ClaimPortion = { claim?: SpecificClaim; appealPart?: AppealRole; weight: Amount; ownerWeight?: Amount; label: string };

export function needsAppealPartAllocation(stages: Stage[], index: number, ownerIds: string[]): boolean {
  const counterLimit = counterOrderLimit(stages, index);
  return stages.some((stage, i) => i >= index && i < counterLimit && stage.rules.some(rule =>
    (i === index || orderCoversPriorStage(rule, stages[index], index)) && rule.claim === '반소' && rule.appealPart &&
    ownerIds.some(id => includesOwner(rule, id))));
}

function claimPortions(c: Cost, stages: Stage[], index: number, parties: Party[]): ClaimPortion[] {
  const s = stages[index];
  const owners = costOwnerIds(c);
  const separate = needsClaimAllocation(stages, index, owners);
  const claim = inferredCostClaim(c, s, parties);
  const appealPart = inferredCostAppealPart(c, s);
  const expandedFeeClaims = c.kind === '변호사보수' ? expansionFeeClaims(c, s) : [];
  const reviewValues = reviewScopeValues(s);
  if ((stageLevel(s, index) === '항소심' || s.cassationValues) && c.appealPart && !reviewValues?.counter)
    throw Error(`반소 불복 부분별 비용을 적용하려면 ${reviewTerms(s).level} 반소 불복분 상세 입력을 확인하세요.`);
  if (reviewValues && c.kind === '인지대' && !claim) {
    // A legacy stamp can stay unsplit if every applicable order excludes it from recovery.
    const onlySelfPaid = !separate && s.rules.some(rule => isReviewBurdenMode(rule.mode)) && owners.every(owner => {
      const routes = resolveRuleRoutes(stages, index, owner, c.ruleId);
      return routes.every(route => isReviewBurdenMode(route.rule.mode));
    });
    if (!onlySelfPaid)
      throw Error(`${reviewTerms(s).appellant} 정보만으로 이 인지대의 청구를 확정할 수 없습니다. 청구별 인지대 내역으로 지정하거나 나누어 입력하세요.`);
  }
  if (claim !== '공통' && isUnchallengedCassationClaim(s, claim))
    throw Error('상고하지 않은 청구에 지정된 비용의 발생 범위를 확인하세요.');
  const activeClaims = (['본소', '반소'] as const).filter(part => !isUnchallengedCassationClaim(s, part));
  let portions: ClaimPortion[];
  if (!separate) portions = [{ claim: claim === '본소' || claim === '반소' ? claim : undefined, weight: fraction(one), label: '' }];
  else if (!claim) throw Error('인지대가 본소·반소 중 어느 청구의 비용인지 선택하세요.');
  else if (claim !== '공통') portions = [{ claim, weight: fraction(one), label: claim }];
  else if (activeClaims.length === 1) portions = [{ claim: activeClaims[0], weight: fraction(one), label: activeClaims[0] }];
  else {
    const split = c.claimSplit || (c.kind === '변호사보수' ? '소가 비율' : '균분');
    if (split === '균분') portions = [
      { claim: '본소', weight: fraction(one, BigInt(2)), label: '본소 · 공통비용 균분' },
      { claim: '반소', weight: fraction(one, BigInt(2)), label: '반소 · 공통비용 균분' },
    ];
    else {
      const main = expandedFeeClaims.includes('본소') ? parseNatural(c.expansionAllocationValues?.main || '') : stageEffectiveValue(s);
      const counter = expandedFeeClaims.includes('반소') ? parseNatural(c.expansionAllocationValues?.counter || '') : costCounterValue(c, s);
      if (main === null || counter === null || main + counter === zero)
        throw Error('공통비용의 본소·반소 소가 비율을 계산할 소가를 확인하세요.');
      portions = [
        { claim: '본소' as const, weight: fraction(main, main + counter), label: '본소 · 공통비용 소가 비율' },
        { claim: '반소' as const, weight: fraction(counter, main + counter), label: '반소 · 공통비용 소가 비율' },
      ].filter(p => p.weight.n !== zero);
    }
  }
  if (!portions.some(portion => portion.claim === '반소') || !needsAppealPartAllocation(stages, index, owners)) return portions;
  if (expandedFeeClaims.includes('반소')) {
    if (!c.counterRuleId && !c.ruleId) throw Error('확장된 반소 전체에 적용할 변호사보수 부담 관계를 선택하세요.');
    return portions;
  }
  const source = stages.slice(index, counterOrderLimit(stages, index)).find((stage, offset) => reviewScopeValues(stage)?.counter &&
    stage.rules.some(rule => (offset === 0 || orderCoversPriorStage(rule, stages[index], index)) && rule.claim === '반소' && rule.appealPart));
  const counterValues = source && reviewScopeValues(source)?.counter;
  if (!counterValues) throw Error('반소 불복 부분별 주문을 적용하려면 해당 심급의 반소 불복분을 입력하세요.');
  const plaintiff = appealPortionValue(counterValues, '원고');
  const defendant = appealPortionValue(counterValues, '피고');
  if (plaintiff === null || defendant === null || plaintiff + defendant === zero)
    throw Error('반소 원고·피고 불복분을 확인하세요.');
  return portions.flatMap(portion => {
    if (portion.claim !== '반소') return [portion];
    const prefix = portion.label && portion.label !== '반소' ? `${portion.label} · ` : '';
    if (appealPart && appealPart !== '공통') {
      if ((appealPart === '원고' ? plaintiff : defendant) === zero)
        throw Error(`선택한 반소 불복 부분에 ${reviewTerms(source || s).action}한 당사자와 금액이 없습니다.`);
      return [{ ...portion, appealPart, label: `${prefix}반소 ${appealPart} 불복분` }];
    }
    const active = (['원고', '피고'] as const).filter(role => (role === '원고' ? plaintiff : defendant) > zero);
    const split = c.appealSplit;
    if (active.length > 1 && !split) throw Error('반소 양측 불복분의 공통비용 배분 기준(소가 비율/균분)을 선택하세요.');
    return active.map(role => ({
      ...portion, appealPart: role,
      weight: product(portion.weight, fraction(split === '균분' ? one : role === '원고' ? plaintiff : defendant,
        split === '균분' ? BigInt(active.length) : plaintiff + defendant)),
      label: `${prefix}반소 ${role} 불복분`,
    }));
  });
}

type RuleRoute = { debtor: string; rule: Rule; source: number; baseRule: Rule };

function oppositeIds(rule: Rule, owner: string): string[] {
  if (!rule.left.length || !rule.right.length) throw Error('부담 관계 양측 당사자를 선택하세요.');
  if (new Set([...rule.left, ...rule.right]).size !== rule.left.length + rule.right.length)
    throw Error('부담 관계에 중복된 당사자가 있습니다.');
  return rule.left.includes(owner) ? rule.right : rule.left;
}

export function resolveRuleRoutes(stages: Stage[], index: number, id: string, selected?: string, claim?: SpecificClaim, appealPart?: AppealRole, expansionCostId?: string, parties?: Party[]): RuleRoute[] {
  const stage = stages[index];
  const filingIds = claim === '반소' ? counterPartyIds(stage, parties) : undefined;
  if (filingIds && !filingIds.includes(id)) throw Error(isNewAppealCounter(stage) ? '신규 반소 비용의 귀속 당사자와 대리 범위를 확인하세요.' : '일부반소 비용은 반소 당사자에게만 귀속할 수 있습니다.');
  const limit = claim === '반소' ? counterOrderLimit(stages, index) : stages.length;
  const dedicated = expansionCostId ? stage.rules.filter(r => isExpansionStampOrder(stage, r) && r.targetCostIds?.includes(expansionCostId)) : [];
  const matches = (r: Rule, s: Stage) => includesOwner(r, id) &&
    (!isExpansionStampOrder(s, r) || dedicated.includes(r)) &&
    (!claim || r.claim === claim || r.claim === '본소와 반소' || (!s.counter && !r.claim)) &&
    (!r.appealPart || (claim === '반소' && r.appealPart === appealPart));
  let baseRules = (dedicated.length ? dedicated : stage.rules).filter(r => matches(r, stage));
  if (dedicated.length && !baseRules.length) throw Error('청구확장 인지대의 지정 부담 주문과 납부 당사자를 확인하세요.');
  if (selected) {
    baseRules = baseRules.filter((r) => r.id === selected);
    if (!baseRules.length) throw Error('선택한 부담 관계에 비용 귀속자가 포함되는지 확인하세요.');
  }
  const originalMembers = Object.keys(stage.members);
  let opponents = stage.partialCounter && claim ? claimOpponentIds(stage, id, parties, claim) : undefined;
  // A total-cost order may be split into several rows. Check coverage against
  // this owner's opposing parties, without requiring unrelated co-plaintiffs.
  if (stage.partialCounter && claim === '본소' && !opponents && parties) {
    const owner = parties.find(p => p.id === id);
    if (owner) opponents = new Set(parties.filter(p => stage.members[p.id] &&
      isApplicantSideParty(p) !== isApplicantSideParty(owner)).map(p => p.id));
  }
  const claimMembers = opponents ? [id, ...opponents] : filingIds || originalMembers;
  let baseSource = index;
  // Without an earlier order, the first total-cost order must explain the full
  // original relationship. A partial later order cannot invent the missing part.
  if (!baseRules.length) {
    if (stages[index].orderInput === 'pending')
      throw Error('부담주문이 미입력 상태입니다. ②에서 주문을 입력하거나 상급심 주문 적용을 선택하세요.');
    for (let i = index + 1; i < limit; i++) {
      const later = stages[i].rules.filter(r => orderCoversPriorStage(r, stage, index) && matches(r, stages[i]));
      if (!later.length) continue;
      const covered = new Set(later.flatMap(r => [...r.left, ...r.right]).filter(id => !filingIds || filingIds.includes(id)));
      if ((!opponents && covered.size !== claimMembers.length) || claimMembers.some(id => !covered.has(id)))
        throw Error('종전 심급의 비용 범위와 소송총비용 주문의 대상 당사자를 확인하세요.');
      baseRules = later;
      baseSource = i;
      break;
    }
  }
  if (!baseRules.length) throw Error('이 비용에 적용할 부담 관계를 입력하세요.');
  const validate = (r: Rule, source: number) => {
    if ((stages[index].counter || stages[source].counter) && !claim && r.claim !== '본소와 반소')
      throw Error('부담 관계의 적용 청구를 확인하세요.');
    if ([...r.left, ...r.right].some(id => !originalMembers.includes(id)))
      throw Error('부담 관계에 해당 비용 발생 심급의 참여자가 아닌 당사자가 포함되어 있습니다.');
    if ([...r.left, ...r.right].some(id => !stages[source].members[id]))
      throw Error('부담 관계의 해당 심급 참여자를 확인하세요.');
    const sourceIds = claim === '반소' ? counterPartyIds(stages[source], parties) : undefined;
    if (sourceIds && r.claim === '반소' && [...r.left, ...r.right].some(key => !sourceIds.includes(key)))
      throw Error(isNewAppealCounter(stages[source]) ? '신규 반소의 부담 주문에는 반소 당사자를 지정하세요.' : '일부반소의 부담 주문에는 반소 당사자를 지정하세요.');
    if (sourceIds && !sourceIds.includes(id)) return [];
    return oppositeIds(r, id).filter(debtor => (!filingIds || filingIds.includes(debtor)) &&
      (!sourceIds || sourceIds.includes(debtor)) && (!opponents || opponents.has(debtor)));
  };
  const routes = new Map<string, RuleRoute>();
  for (const rule of baseRules) {
    for (const debtor of validate(rule, baseSource)) {
      if (routes.has(debtor)) throw Error('같은 상대방에 적용할 부담 관계가 겹칩니다. 비용의 적용 관계를 선택하거나 주문 범위를 정리하세요.');
      routes.set(debtor, { debtor, rule, source: baseSource, baseRule: rule });
    }
  }
  if (filingIds && !routes.size) throw Error(isNewAppealCounter(stage) ? '신규 반소 당사자 사이에 적용할 부담 주문을 입력하세요.' : '일부반소 당사자 사이에 적용할 부담 주문을 입력하세요.');
  for (let i = baseSource + 1; i < limit; i++) {
    const later = stages[i].rules.filter(r => orderCoversPriorStage(r, stage, index) && matches(r, stages[i]));
    const seen = new Set<string>();
    for (const rule of later) {
      for (const debtor of validate(rule, i)) {
        const original = routes.get(debtor);
        if (!original) {
          if (selected) continue; // An explicitly restricted cost keeps its scope.
          throw Error('소송총비용 주문에 종전 비용의 배분 대상 외 당사자가 포함되어 있습니다. 비용 범위를 확인하세요.');
        }
        if (seen.has(debtor)) throw Error('같은 상대방의 소송총비용 주문이 겹칩니다. 상급심 주문 범위를 정리하세요.');
        seen.add(debtor);
        routes.set(debtor, { ...original, rule, source: i });
      }
    }
  }
  if (opponents && !selected && !dedicated.length && [...opponents].some(key => !routes.has(key)))
    throw Error('일부반소 사건의 청구 상대방 전체에 적용할 부담 주문을 확인하세요.');
  return [...routes.values()];
}

function opponentMethod(routes: RuleRoute[], owner: string, cost: Cost): string | undefined {
  if (cost.opponentMethod) return cost.opponentMethod;
  if (routes.length === 1) return '균분';
  const methods = new Set([...new Set(routes.map(r => r.baseRule))].flatMap(r => {
    const method = r.left.includes(owner) ? r.rightMethod : r.leftMethod;
    return method ? [method === '소가 비율' ? '안분' : method] : [];
  }));
  return methods.size === 1 ? [...methods][0] : undefined;
}

function hasOpponentValues(stage: Stage, parties: Party[], owner: string, routes: RuleRoute[], claim?: SpecificClaim) {
  const effectiveClaim = claim ?? (!stage.counter ? '본소' : undefined);
  if (effectiveClaim && usesClaimRelations(stage, effectiveClaim)) {
    return stageClaimRelations(stage, effectiveClaim).some(row => claimPlaintiffs(row).includes(owner) || row.defendantIds.includes(owner));
  }
  const ownerParty = parties.find(p => p.id === owner);
  // With multiple parties on both sides, totals alone do not identify this owner’s share of each relationship.
  if (!ownerParty || parties.some(p => p.id !== owner && stage.members[p.id] &&
    isApplicantSideParty(p) === isApplicantSideParty(ownerParty))) return false;
  return routes.some(({ debtor }) => {
    const party = parties.find(p => p.id === debtor);
    return party && allocationMemberValue(stage, party, claim) !== null;
  });
}

function ownerPortions(cost: Cost, stages: Stage[], index: number, parties: Party[]) {
  const s = stages[index];
  if (isTotalStamp(cost)) return totalStampPortions(cost, s, parties);
  const portions: ClaimPortion[] = cost.stampEntry === 'expansion' && (cost.claim === '본소' || cost.claim === '반소')
    ? [{ claim: cost.claim, weight: fraction(one), label: '' }]
    : claimPortions(cost, stages, index, parties);
  const owners = costOwnerIds(cost);
  if (!s.partialCounter) return owners.map(owner => ({ owner, portions }));
  const counterIds = new Set(counterPartyIds(s, parties));
  const shared = inferredCostClaim(cost, s, parties) === '공통';
  const byOwner = new Map(owners.map(id => [id, [] as ClaimPortion[]]));
  for (const portion of portions) {
    const ids = portion.claim === '반소' ? owners.filter(id => counterIds.has(id)) : owners;
    if (!ids.length || (!shared && ids.length !== owners.length))
      throw Error('반소 비용을 부담할 참여자를 확인하세요. 본소에만 발생한 비용은 본소로 지정하세요.');
    // Normalize inside each claim, before multiplying by its share of the cost.
    const weights = costOwnerWeights(cost, ids, s, parties, portion.claim);
    ids.forEach((id, i) => byOwner.get(id)!.push({ ...portion, ownerWeight: weights[i] }));
  }
  return owners.map(owner => ({ owner, portions: byOwner.get(owner)! }));
}

export function resolveCostContext(cost: Cost, stages: Stage[], index: number, parties: Party[]) {
  return routeOwnerPortions(cost, stages, index, parties, ownerPortions(cost, stages, index, parties));
}

function routeOwnerPortions(cost: Cost, stages: Stage[], index: number, parties: Party[],
  allocations: ReturnType<typeof ownerPortions>) {
  const s = stages[index];
  return allocations.map(({ owner, portions }) => ({ owner, portions: portions.map(portion => {
    const selected = portion.claim === '본소' ? cost.mainRuleId || cost.ruleId :
      portion.claim === '반소' ? cost.counterRuleId || cost.ruleId : cost.ruleId;
    const orderRoutes = resolveRuleRoutes(stages, index, owner, selected, portion.claim, portion.appealPart,
      cost.stampEntry === 'expansion' ? cost.id : undefined, parties);
    const effectiveClaim = portion.claim ?? (!s.counter ? '본소' : undefined);
    const opponents = effectiveClaim ? claimOpponentIds(s, owner, parties, effectiveClaim) : undefined;
    if (opponents && effectiveClaim && usesClaimRelations(s, effectiveClaim)) {
      const issue = claimRelationIssue(s, parties, effectiveClaim);
      if (issue) throw Error(issue);
    }
    const routes = opponents ? orderRoutes.filter(route => opponents.has(route.debtor)) : orderRoutes;
    if (!routes.length) throw Error('이 비용 귀속자의 청구 상대방과 부담 주문을 확인하세요.');
    let method = opponentMethod(routes, owner, cost);
    if (!cost.opponentMethod && routes.length > 1 && (s.partialCounter || (!isTotalStamp(cost) && stageLevel(s, index) === '1심')) &&
        (cost.kind === '변호사보수' || cost.kind === '인지대') &&
        hasOpponentValues(s, parties, owner, routes, portion.claim)) {
      method = '안분';
    }
    return { portion, routes, method };
  }) }));
}

export function totalStampPartyValue(cost: Cost, stage: Stage, owner: string, claim: SpecificClaim): bigint | null {
  const key = claim === '본소' ? 'main' : 'counter';
  const override = cost.stampAllocation?.partyValues?.[key]?.[owner];
  return override !== undefined ? parseNatural(override) : stageMemberValue(stage, owner, claim === '반소');
}

function totalStampPortions(cost: Cost, stage: Stage, parties: Party[]) {
  const owners = costOwnerIds(cost);
  const issue = stampScopeIssue(cost, stage, parties);
  if (issue) throw Error(issue);
  const scopes = stampScopes(stage, parties, isApplicantCost(cost, parties) ? '신청인측' : '피신청인측')
    .map(scope => ({ ...scope, ownerIds: scope.ownerIds.filter(id => owners.includes(id)) }))
    .filter(scope => scope.ownerIds.length);
  if (!scopes.length) throw Error(`인지대에 해당하는 ${reviewTerms(stage).appellant}을 선택하세요.`);
  const manual = cost.stampAllocation?.amounts;
  let basis: bigint[];
  if (manual) {
    const main = integer(manual.main, '본소 배분액'), counter = integer(manual.counter, '반소 배분액');
    if (main + counter !== expenseNet(cost)) throw Error('본소·반소 배분액 합계가 인지대 실지출액과 같아야 합니다.');
    if ((main > zero && !scopes.some(scope => scope.claim === '본소')) ||
      (counter > zero && !scopes.some(scope => scope.claim === '반소')))
      throw Error(`${reviewTerms(stage).action}하지 않은 청구에는 인지대를 배분할 수 없습니다.`);
    basis = scopes.map(scope => scope.claim === '본소' ? main : counter);
  } else {
    basis = scopes.map(scope => {
      if (scopes.length === 1) return one;
      const value = stampScopeValue(scope, stage);
      if (value === null) throw Error('인지대 배분에 사용할 해당 측 청구별 불복금액을 확인하세요.');
      return value;
    });
  }
  let sum = basis.reduce((total, value) => total + value, zero);
  if (sum === zero) {
    if (expenseNet(cost) !== zero) throw Error('인지대 배분에 사용할 불복금액 또는 소가 합계가 0원입니다.');
    basis = scopes.map(() => one); sum = BigInt(scopes.length);
  }
  const portions = scopes.flatMap<{ owner: string; portion: ClaimPortion }>((scope, i) => {
    if (basis[i] === zero) return [];
    const key = scope.claim === '본소' ? 'main' : 'counter';
    const hasPartyOverride = Boolean(
      cost.stampAllocation?.partyValues?.[key] &&
      Object.keys(cost.stampAllocation.partyValues[key]!).length > 0,
    );
    let values: bigint[];
    if (scope.ownerIds.length > 1 && cost.method !== '균분' && !hasPartyOverride && usesClaimRelations(stage, scope.claim)) {
      if (cost.method !== '안분' && cost.method !== '소가 비율') throw Error('인지대 공동지출 배분 기준을 선택하세요.');
      values = claimOwnerAmounts(stage, parties, scope.ownerIds, scope.claim);
    } else {
      values = scope.ownerIds.map(id => {
        if (scope.ownerIds.length === 1 || cost.method === '균분') return one;
        if (cost.method !== '안분' && cost.method !== '소가 비율') throw Error('인지대 공동지출 배분 기준을 선택하세요.');
        const value = totalStampPartyValue(cost, stage, id, scope.claim);
        if (value === null) throw Error(`${scope.claim} 인지대의 당사자별 안분 소가를 입력하세요.`);
        return value;
      });
    }
    const total = values.reduce((sum, value) => sum + value, zero);
    if (total === zero) throw Error(`${scope.claim} 인지대의 당사자별 안분 소가 합계가 0원입니다.`);
    return scope.ownerIds.flatMap((owner, j) => values[j] === zero ? [] : [{ owner, portion: {
      claim: scope.claim, appealPart: scope.appealPart, weight: fraction(basis[i], sum),
      ownerWeight: fraction(values[j], total), label: scope.claim + (scope.appealPart ? ` ${scope.appealPart} 불복분` : ''),
    } satisfies ClaimPortion }]);
  });
  return owners.map(owner => ({ owner, portions: portions.filter(row => row.owner === owner)
    .map(row => row.portion) }));
}

function checkPartialOwners(cost: Cost, stage: Stage, parties: Party[]) {
  const owners = costOwnerIds(cost);
  const selected = parties.filter(p => owners.includes(p.id) && stage.members[p.id]);
  if (!owners.length || selected.length !== owners.length || new Set(owners).size !== owners.length ||
      selected.some(p => isApplicantSideParty(p) !== isApplicantSideParty(selected[0])) || (cost.shared && owners.length < 2))
    throw Error('같은 측의 비용 귀속 당사자를 확인하세요.');
  if (cost.kind === '인지대' && cost.claim === '공통' && !cost.stampEntry && reviewScopeValues(stage))
    throw Error('공통 인지대는 해당 측 불복금액을 적용할 수 있도록 합계 인지대로 입력하세요.');
}

// Pre-judgment distribution only. No burden ratios, offset or won rounding.
export function partialCostAllocation(cost: Cost, stages: Stage[], index: number, parties: Party[]) {
  const stage = stages[index];
  if (!stage?.partialCounter || !stage.counter) throw Error('일부반소 설정을 확인하세요.');
  checkPartialOwners(cost, stage, parties);
  const owners = costOwnerIds(cost);
  const ids = counterPartyIds(stage, parties);
  const partial = stage.partialCounter;
  if (!partial.counterPlaintiffIds.length || !partial.counterDefendantIds.length ||
      ids?.length !== partial.counterPlaintiffIds.length + partial.counterDefendantIds.length)
    throw Error('해당 심급의 반소원고와 반소피고를 확인하세요.');
  const issue = stampScopeIssue(cost, stage, parties);
  if (issue) throw Error(issue);
  if (cost.kind === '변호사보수' && stage.costs.some(other => other.id !== cost.id &&
      other.kind === '변호사보수' && costOwnerIds(other).some(id => owners.includes(id))))
    throw Error('같은 심급에서 동일 당사자의 변호사보수가 중복 입력되었습니다.');
  const appealIssue = appealValueIssues(stage, parties)[0];
  if (appealIssue) throw Error(appealIssue);
  const expense = reviewExpense(cost, stage, parties);
  const allocations = ownerPortions(cost, stages, index, parties);
  const rows = allocations.flatMap(({ owner, portions }) =>
    portions.map(({ claim, weight, ownerWeight, appealPart }) => {
      if (!claim || !ownerWeight) throw Error('청구별 비용 배분 기준을 확인하세요.');
      return { owner, claim, appealPart, weight, ownerWeight,
        amount: product(fraction(expense.recognized), product(weight, ownerWeight)) };
    }));
  const total = rows.reduce((sum, row) => add(sum, row.amount), nothing);
  if (total.n !== expense.recognized * total.d) throw Error('청구별 배분액과 인정액이 일치하지 않습니다.');
  const pairs: { owner: string; debtor: string; claim: SpecificClaim; amount: Amount }[] = [];
  let orderIssue = '';
  try {
    for (const { owner, portions } of routeOwnerPortions(cost, stages, index, parties, allocations)) {
      for (const { portion, routes, method } of portions) {
        const { parts } = opponentShares(stage, parties, owner, portion, routes, method, false);
        const owned = product(fraction(expense.recognized), product(portion.weight, portion.ownerWeight!));
        routes.forEach(({ debtor }, k) => pairs.push({
          owner, debtor, claim: portion.claim!, amount: product(owned, parts[k]),
        }));
      }
    }
    const paired = pairs.reduce((sum, pair) => add(sum, pair.amount), nothing);
    if (paired.n !== expense.recognized * paired.d) throw Error('상대방별 배분액과 인정액이 일치하지 않습니다.');
  } catch (error) {
    pairs.length = 0;
    orderIssue = (error as Error).message;
  }
  return { expense, rows, pairs, orderIssue };
}

export function opponentAllocationGroups(cost: Cost, stages: Stage[], index: number, parties: Party[]) {
  const groups: { owner: string; claim?: SpecificClaim; ids: string[]; method?: string; multipleRules: boolean; laterOrder: boolean }[] = [];
  try {
    for (const { owner, portions } of resolveCostContext(cost, stages, index, parties)) {
      for (const { portion, routes, method } of portions) {
        groups.push({ owner, claim: portion.claim, ids: routes.map(r => r.debtor), method, multipleRules: new Set(routes.map(r => r.baseRule)).size > 1, laterOrder: routes.some(r => r.source > index) });
      }
    }
  } catch {
    // Incomplete inputs are explained by reviewCosts; the editor remains usable.
  }
  return groups;
}
type Line = {
  claim?: SpecificClaim;
  expenseName: string;
  costId: string;
  stageId: string;
  stage: string;
  kind: string;
  owner: string;
  debtor: string;
  amount: Amount;
  formula: string;
  order: string;
  allocationBasis: string;
  burdenRate: Amount;
  reviewBurdenRuleId?: string;
  exactAmount: Amount;
  steps: CalculationStep[];
};
function opponentShares(s: Stage, parties: Party[], owner: string, portion: ClaimPortion,
  routes: RuleRoute[], method: string | undefined, allZero: boolean) {
  if (!allZero && routes.length > 1 && !method)
    throw Error('상대방 전체의 비용 배분 기준(균분/안분)을 선택하세요.');
  const counterpartIds = routes.map(r => r.debtor);
  const effectiveClaim = portion.claim ?? (!s.counter ? '본소' : undefined);
  const related = !allZero && method !== '균분' && effectiveClaim && usesClaimRelations(s, effectiveClaim)
    ? routes.length > 1 ? claimRelationAmounts(s, parties, owner, counterpartIds, effectiveClaim) : null
    : null;
  if (!allZero && method !== '균분' && routes.length > 1 && !effectiveClaim &&
      (usesClaimRelations(s, '본소') || usesClaimRelations(s, '반소'))) {
    const hasAll1D = counterpartIds.every(id => {
      const party = parties.find(p => p.id === id);
      return party && allocationMemberValue(s, party, portion.claim) !== null;
    });
    if (!hasAll1D)
      throw Error('본소·반소 청구 관계별 소가표를 사용할 때 본소·반소 공통 비용을 안분하려면 비용 발생 범위(본소/반소)를 지정하거나 균분·직접 비율을 선택하세요.');
  }
  const values = allZero ? [] : related ?? allocationValues(counterpartIds, method || '', s, parties, portion.claim);
  const total = values.reduce((sum, n) => sum + n, zero);
  if (!allZero && !total) throw Error(related ? '안분할 관계별 소가 합계가 0원입니다.' : '대상 당사자의 소가 합계가 0원입니다.');
  const parts = routes.map((_, i) => allZero ? fraction(one) : fraction(values[i], total));
  return { related, values, total, parts };
}

export function reviewCosts(stages: Stage[], parties: Party[]) {
  const lines: Line[] = [],
    errors: string[] = [];
  const expenseIssues: { errorIndex: number; stageId: string; costId: string }[] = [];
  const unsupported = calculationSupportIssues(stages, parties);
  if (unsupported.length) return { lines, errors: unsupported, expenseIssues, ownerTotals: new Map<string, Amount>(),
    expenses: [] as (ReviewedExpense & { stageId: string })[] };
  const reviewBases = new Map<Rule, ReturnType<typeof reviewBurdenBasis>>();
  stages.forEach((stage, index) => {
    const level = stageLevel(stage, index);
    appealValueIssues(stage, parties).forEach(issue => errors.push(`${level} · ${issue}`));
    stage.rules.forEach((rule, i) => {
      if (!isReviewBurdenMode(rule.mode)) return;
      try {
        reviewBases.set(rule, reviewBurdenBasis(stage, rule));
      } catch (error) {
        errors.push(`${level} 주문 ${i + 1} · ${(error as Error).message}`);
      }
    });
  });
  for (const stage of stages) {
    const seenExpansions = new Set<string>();
    for (const expansion of stage.claimExpansions || []) {
      if (expansionIncrease(expansion) === null || !expansionParties(stage, parties, expansion.claim).some(p => p.id === expansion.partyId)) {
        errors.push(`항소심 · ${expansion.claim} 청구확장 — 당사자와 변경 전·후 청구액을 확인하세요.`);
        continue;
      }
      const key = JSON.stringify([expansion.claim, expansion.partyId, BigInt(expansion.before).toString(), BigInt(expansion.after).toString()]);
      if (seenExpansions.has(key)) errors.push(`항소심 · ${expansion.claim} 청구확장 — 같은 당사자와 청구액으로 중복 입력된 내역을 확인하세요.`);
      seenExpansions.add(key);
    }
  }
  const ownerTotals = new Map<string, Amount>();
  const expenses: (ReviewedExpense & { stageId: string })[] = [];
  stages.forEach((s, index) => {
    const feeOwners = new Set<string>();
    s.costs.forEach((c) => {
      try {
        if (s.counter && s.partialCounter) checkPartialOwners(c, s, parties);
        const stampIssue = stampScopeIssue(c, s, parties);
        if (stampIssue) throw Error(stampIssue);
        const owners = costOwnerIds(c);
        if (!owners.length) throw Error('이 비용에 해당하는 당사자를 선택하세요.');
        if (owners.length > 1) {
          const ownerParties = owners.map(id => parties.find(p => p.id === id)).filter((p): p is Party => Boolean(p));
          if (ownerParties.some(isApplicantSideParty) && ownerParties.some(p => !isApplicantSideParty(p))) {
            throw Error('공동 지출은 같은 측(신청인 측 또는 피신청인 측) 당사자끼리만 지정할 수 있습니다.');
          }
        }
        if (c.kind === '변호사보수') {
          const keys = owners.flatMap(id => feeOwnerKeys(s, c.claim, id));
          if (keys.some(key => feeOwners.has(key))) {
            throw Error('같은 심급에서 동일 당사자의 변호사보수가 중복 입력되었습니다.');
          }
          keys.forEach(key => feeOwners.add(key));
        }
        const expense = reviewExpense(c, s, parties);
        const value = fraction(expense.recognized);
        if (c.shared && owners.length < 2) throw Error('공동 지출의 귀속 당사자를 두 명 이상 선택하세요.');
        const contexts = resolveCostContext(c, stages, index, parties);
        const pending: Line[] = [];
        const pendingTotals = new Map<string, Amount>();
        for (const [j, { owner, portions }] of contexts.entries()) {
          let owned = nothing;
          for (const { portion, routes, method } of portions) {
            const ownerShare = portion.ownerWeight || costOwnerWeights(c, owners, s, parties, portion.claim)[j];
            owned = add(owned, product(value, product(portion.weight, ownerShare)));
            const rates = routes.map(({ rule }) => expenseBurden(expense, rule, owner, reviewBases.get(rule)));
            const allZero = rates.every(rate => rate.factor.n === zero);
            const { related, values, total, parts } = opponentShares(s, parties, owner, portion, routes, method, allZero);
            routes.forEach(({ debtor, rule, source }, k) => {
              const calculation = calculateSteps(value, [
                { label: '본소·반소 배분', factor: portion.weight },
                { label: '공동비용 귀속', factor: ownerShare },
                rates[k],
                { label: related ? '상대방별 배분 (관계별 소가)' : '상대방별 배분', factor: parts[k] },
              ]);
              pending.push({
                costId: c.id,
                stageId: s.id,
                stage: stageLevel(s, index),
                claim: portion.claim ?? (!s.counter ? '본소' : undefined),
                expenseName: c.title || c.kind,
                kind: isTotalStamp(c) ? `${stampCostLabel(c, s)} · ${portion.label}` : c.stampEntry ? stampCostLabel(c, s, portion.claim, portion.appealPart) :
                  (c.title || c.kind) + (portion.label ? ' · ' + portion.label : ''),
                owner,
                debtor,
                allocationBasis: allZero ? '상환 없음' : method === '균분' || routes.length === 1
                  ? `상대방 ${routes.length}명 · 1/${routes.length}`
                  : `소가 안분 ${values[k].toLocaleString('ko-KR')}원 ÷ ${total.toLocaleString('ko-KR')}원`,
                burdenRate: rates[k].factor,
                ...calculation,
                ...(isReviewBurdenMode(rule.mode) ? { reviewBurdenRuleId: rule.id } : {}),
                order: stageLevel(stages[source], source) + ' · ' + rule.scope +
                  (isReviewBurdenMode(rule.mode) ? ` · ${rule.mode}` : '') +
                  (rule.appealPart ? ` · 반소 ${rule.appealPart} 불복분` : ''),
              });
            });
          }
          pendingTotals.set(owner, owned);
        }
        lines.push(...pending);
        pendingTotals.forEach((amount, owner) => ownerTotals.set(owner, add(ownerTotals.get(owner) ?? nothing, amount)));
        expenses.push({ ...expense, stageId: s.id });
      } catch (e) {
        expenseIssues.push({ errorIndex: errors.length, stageId: s.id, costId: c.id });
        errors.push(
          stageLevel(s, index) +
            ' · ' +
            ((c.shared ? c.ids : [c.payer])
              .filter(Boolean)
              .map((id) => parties.find((p) => p.id === id)?.name || '이름 미입력')
              .join(', ') || '당사자 미선택') +
            ' · ' +
            (c.stampEntry === 'expansion' ? stampCostLabel(c, s) : c.kind) +
            ' — ' +
            (e as Error).message
        );
      }
    });
  });
  return { lines: errors.length ? [] : lines, errors, expenseIssues, ownerTotals, expenses };
}
