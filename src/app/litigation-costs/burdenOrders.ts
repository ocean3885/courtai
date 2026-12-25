import { claimOpponentIds } from './relationValues';
import { isApplicantSideParty, orderCoversPriorStage, stageLevel, type AppealRole, type Party, type Rule, type Stage } from './caseInput';
import { resolveRuleRoutes } from './costReview';
import { appealPortionValue, isReviewBurdenMode, isUnchallengedCassationClaim, reviewBurdenBasis, reviewScopeValues, reviewTerms } from './appealValues';
import { isExpansionStampOrder } from './claimExpansions';
import { counterPartyIds, isNewAppealCounter } from './appealCounter';
import { preserveUncoveredOrders } from './orderInheritance';

export function suggestedOrder(stage: Stage, parties: Party[], index: number, id: string): Rule {
  const people = parties.filter(p => stage.members[p.id]);
  return {
    id,
    left: people.filter(isApplicantSideParty).map(p => p.id),
    right: people.filter(p => !isApplicantSideParty(p)).map(p => p.id),
    mode: '2측 전부 부담', n: '1', d: '2',
    scope: stageLevel(stage, index) + ' 비용',
    claim: stage.counter ? '본소와 반소' : '',
    leftMethod: '균분', rightMethod: '균분',
  };
}

// Prefill participants and scope only. Neither liability nor a ratio may be inferred from editing those fields.
export function blankOrder(stage: Stage, parties: Party[], index: number, id: string): Rule {
  return { ...suggestedOrder(stage, parties, index, id), mode: '', n: '', d: '' };
}

export function patchOrder(stage: Stage, rule: Rule, patch: Partial<Rule>): Rule[] {
  const updated = { ...rule, ...patch, id: rule.id };
  for (const side of ['left', 'right'] as const) {
    const key = `${side}Weights` as const;
    if (patch[side] && updated[key])
      updated[key] = Object.fromEntries(Object.entries(updated[key]!).filter(([id]) => updated[side].includes(id)));
  }
  const existingConflicts = new Set(conflictingOrderPairs(stage, rule));
  if (conflictingOrderPairs(stage, updated).some(pair => !existingConflicts.has(pair))) return stage.rules;
  return stage.rules.some(r => r.id === rule.id)
    ? stage.rules.map(r => r.id === rule.id ? updated : r)
    : [...stage.rules, updated];
}

export function percentageFraction(value: string): Pick<Rule, 'n' | 'd'> | null {
  if (value === '') return { n: '', d: '100' };
  if (!/^\d{1,3}(\.\d{1,6})?$/.test(value)) return null;
  const [whole, decimal = ''] = value.split('.');
  const n = BigInt(whole + decimal).toString();
  const d = '100' + '0'.repeat(decimal.length);
  return BigInt(n) <= BigInt(d) ? { n, d } : null;
}

export function conflictingOrderPairs(stage: Stage, rule: Rule): string[] {
  const overlaps = (other: Rule) => !(
    rule.mode === '원문만 기록' || other.mode === '원문만 기록' ||
    (rule.scope !== '선택 비용' && isExpansionStampOrder(stage, other)) ||
    (other.scope !== '선택 비용' && isExpansionStampOrder(stage, rule)) ||
    (rule.scope === '선택 비용' && other.scope === '선택 비용' && (
      !rule.targetStageIds?.some(id => other.targetStageIds?.includes(id)) ||
      (rule.targetCostIds && other.targetCostIds && !rule.targetCostIds.some(id => other.targetCostIds?.includes(id)))
    )) ||
    (rule.claim === '본소' && other.claim === '반소') ||
    (rule.claim === '반소' && other.claim === '본소') ||
    (rule.claim === '반소' && other.claim === '반소' && rule.appealPart && other.appealPart && rule.appealPart !== other.appealPart)
  );
  return rule.left.flatMap(left => rule.right.filter(right => stage.rules.some(other =>
    other.id !== rule.id && overlaps(other) && other.left.includes(left) && other.right.includes(right),
  )).map(right => left + ':' + right));
}

export function canSelectOrderParty(stage: Stage, rule: Rule, side: 'left' | 'right', id: string): boolean {
  if (rule[side].includes(id)) return true; // Existing selections must remain removable.
  return !conflictingOrderPairs(stage, { ...rule, [side]: [...rule[side], id] }).length;
}

export function orderDescription(rule: Rule, { left = '신청인 측', right = '피신청인 측' } = {}): string {
  switch (rule.mode) {
    case '1측 전부 부담': return `${left} 전부 부담`;
    case '2측 전부 부담': return `${right} 전부 부담`;
    case '비율로 분담': {
      if (!/^\d+$/.test(rule.n) || !/^\d+$/.test(rule.d)) return '부담 비율 입력 확인 필요';
      const n = BigInt(rule.n), d = BigInt(rule.d);
      if (d === BigInt(0) || n > d) return '부담 비율 입력 확인 필요';
      return `${left} ${n}/${d} · ${right} ${d - n}/${d}`;
    }
    default: return rule.mode || '부담 방식 미선택';
  }
}

export function orderIssues(stage: Stage, rule: Rule, parties: Party[]): string[] {
  const issues: string[] = [];
  if (!rule.mode) issues.push('부담 방식을 선택하세요.');
  const counterIds = counterPartyIds(stage, parties);
  if (counterIds && rule.claim === '반소' && [...rule.left, ...rule.right].some(id => !counterIds.includes(id)))
    issues.push(isNewAppealCounter(stage) ? '신규 반소의 부담 주문에는 반소 당사자를 지정하세요.' : '일부반소의 부담 주문에는 반소 당사자를 지정하세요.');
  if (isReviewBurdenMode(rule.mode)) {
    try { reviewBurdenBasis(stage, rule); }
    catch (error) { issues.push((error as Error).message); }
  }
  if (rule.mode === '원문만 기록') {
    if (!rule.text?.trim()) issues.push('기록할 부담주문 원문을 입력하세요.');
  }
  const counter = reviewScopeValues(stage)?.counter;
  const { level, appellant } = reviewTerms(stage);
  if (rule.appealPart && (stageLevel(stage, 0) !== level || !stage.counter || rule.claim !== '반소' || !counter))
    issues.push(`반소 불복 부분별 주문은 ${level} 반소 불복분 상세 입력과 함께 사용하세요.`);
  if (rule.appealPart && counter && appealPortionValue(counter, rule.appealPart) === BigInt(0))
    issues.push(`선택한 반소 불복 부분에 ${appellant}이 없습니다.`);
  if (rule.mode !== '원문만 기록' && (!rule.left.length || !rule.right.length)) issues.push('주문을 적용할 양측 당사자를 선택하세요.');
  const ids = [...rule.left, ...rule.right];
  if (new Set(ids).size !== ids.length) issues.push('주문 양측에 같은 당사자가 중복되어 있습니다.');
  if (conflictingOrderPairs(stage, rule).length) issues.push('다른 주문에 이미 지정된 신청인–상대방 관계가 중복되어 있습니다. 적용 당사자를 정리하세요.');
  if (ids.some(id => !stage.members[id] || !parties.some(p => p.id === id)))
    issues.push('주문 대상에 해당 심급의 비참여자가 있습니다. 적용 당사자를 다시 선택하세요.');
  if (rule.left.some(id => parties.some(p => p.id === id && !isApplicantSideParty(p))) ||
      rule.right.some(id => parties.some(p => p.id === id && isApplicantSideParty(p))))
    issues.push('주문 대상의 신청인 측·피신청인 측 구분을 확인하세요.');
  if (rule.mode === '비율로 분담' &&
      (!/^\d+$/.test(rule.n) || !/^\d+$/.test(rule.d) || BigInt(rule.d) === BigInt(0) || BigInt(rule.n) > BigInt(rule.d)))
    issues.push('부담 분자는 0 이상, 분모 이하로 입력하고 분모는 0보다 크게 입력하세요.');
  for (const side of ['left', 'right'] as const) {
    if (rule[`${side}Liability`] !== '직접 비율') continue;
    const weights = rule[`${side}Weights`];
    const values = rule[side].map(id => weights?.[id] || '');
    if (!values.length || values.some(value => !/^\d{1,16}$/.test(value)) ||
      values.every(value => /^\d+$/.test(value) && BigInt(value) === BigInt(0)))
      issues.push(`${side === 'left' ? '신청인 측' : '피신청인 측'} 당사자별 분담 비율을 입력하세요. 합계는 0보다 커야 합니다.`);
  }
  if (rule.scope === '선택 비용' && (!rule.targetStageIds?.length || rule.targetCostIds?.length === 0))
    issues.push('주문이 적용되는 심급과 비용 항목을 선택하세요.');
  return issues;
}

export function orderScopeIssues(rule: Rule, stages: Stage[]): string[] {
  if (rule.scope !== '선택 비용') return [];
  const costs = stages.filter(stage => rule.targetStageIds?.includes(stage.id)).flatMap(stage => stage.costs);
  return rule.targetCostIds?.some(id => !costs.some(cost => cost.id === id))
    ? ['선택한 비용 항목이 적용 심급에 속하지 않습니다. 비용 범위를 다시 확인하세요.'] : [];
}

export type OrderSummaryRow = {
  stage: number;
  owner: string;
  opponent: string;
  source: number;
  rule: Rule;
  claim?: '본소' | '반소';
  appealPart?: AppealRole;
};

// Use the calculation engine's routing so the preview and actual calculation agree.
// Earlier relationships remain intact as the allocation denominator even after
// a later total-cost order replaces only some opponents' burden ratios.
export function summarizeOrders(inputStages: Stage[], parties: Party[]) {
  const stages = preserveUncoveredOrders(inputStages);
  const rows: OrderSummaryRow[] = [];
  const issues = new Set<string>();
  stages.forEach((stage, index) => {
    stage.rules.forEach(rule => orderIssues(stage, rule, parties).forEach(issue =>
      issues.add(`${stageLevel(stage, index)}: ${issue}`)));
    const owners = parties.filter(p => isApplicantSideParty(p) && stage.members[p.id]);
    const counterIds = counterPartyIds(stage, parties);
    const claims: ('본소' | '반소' | undefined)[] = stage.counter ||
      stages.slice(index).some(s => s.rules.some(r => r.claim === '본소' || r.claim === '반소'))
      ? stage.counter || !stages.slice(index + 1).some(isNewAppealCounter) ? ['본소', '반소'] : ['본소'] : [undefined];
    for (const owner of owners) {
      for (const claim of claims) {
        if (isUnchallengedCassationClaim(stage, claim)) continue;
        if (claim === '반소' && counterIds && !counterIds.includes(owner.id)) continue;
        const effectiveClaim = claim ?? (!stage.counter ? '본소' : undefined);
        const opponents = effectiveClaim ? claimOpponentIds(stage, owner.id, parties, effectiveClaim) : undefined;
        const directionStage = claim === '반소' ? stages.slice(index).find((s, offset) => reviewScopeValues(s)?.counter &&
          s.rules.some(r => (offset === 0 || orderCoversPriorStage(r, stage, index)) && r.claim === '반소' && r.appealPart)) : undefined;
        const counter = directionStage && reviewScopeValues(directionStage)?.counter;
        const parts: (AppealRole | undefined)[] = counter
          ? (['원고', '피고'] as const).filter(role => {
            const value = appealPortionValue(counter, role);
            return value !== null && value > BigInt(0);
          })
          : [undefined];
        for (const appealPart of parts) {
          try {
            for (const route of resolveRuleRoutes(stages, index, owner.id, undefined, claim, appealPart, undefined, parties)) {
              if (opponents && !opponents.has(route.debtor)) continue;
              rows.push({ stage: index, owner: owner.id, opponent: route.debtor, source: route.source, rule: route.rule, claim, appealPart });
            }
          } catch (error) {
            issues.add(`${stageLevel(stage, index)}${claim ? ` ${claim}` : ''}${appealPart ? ` ${appealPart} 불복분` : ''}: ${error instanceof Error ? error.message : '주문 적용 대상을 확인하세요.'}`);
            if (!stage.rules.length && index < stages.length - 1)
              issues.add(`${stageLevel(stage, index)} 주문 입력을 생략하려면 상급심 소송총비용 주문이 해당 비용의 전체 당사자 관계를 포함해야 합니다. 일부 관계만 포함되거나 상급심 비용만 정한 경우에는 종전 주문을 입력하세요.`);
          }
        }
      }
    }
  });
  return { rows, issues: [...issues] };
}

// The judgment uses the original parties' roles, even when the appellant changes.
export function judgmentSides(stages: Stage[], stage: Stage, parties: Party[]) {
  const first = stages.find((s, i) => stageLevel(s, i) === '1심');
  const sides = new Set([first?.mainValueTarget, stage.mainValueTarget].filter(Boolean));
  for (const party of parties) {
    const role = first?.members[party.id]?.role;
    if (role === '원고' || role === '피고')
      sides.add((role === '원고') === isApplicantSideParty(party) ? '신청인측' : '피신청인측');
  }
  if (sides.size !== 1) return { left: '신청인 측', right: '상대방' };
  return sides.has('신청인측') ? { left: '원고', right: '피고' } : { left: '피고', right: '원고' };
}

export function splitClaimOrders(stage: Stage, rule: Rule, id: string): Rule[] {
  const main = { ...rule, claim: '본소' };
  const counter = { ...rule, claim: '반소', id };
  const ids = counterPartyIds(stage);
  if (ids) {
    for (const side of ['left', 'right'] as const) {
      counter[side] = rule[side].filter(key => ids.includes(key));
      const key = `${side}Weights` as const;
      if (rule[key]) counter[key] = Object.fromEntries(Object.entries(rule[key]!).filter(([id]) => ids.includes(id)));
    }
  }
  return [main, counter];
}

export function matchingClaimTargets(main: Rule, counter: Rule) {
  const settings = (r: Rule) => JSON.stringify({
    ...r, id: '', claim: '', mode: '', n: '', d: '', text: r.text || '',
  });
  return settings(main) === settings(counter);
}

export const orderInputId = (stageId: string, ruleId: string) =>
  `lc-rule-${stageId.length}-${stageId}-${ruleId}`;

export function separateBurdenPreset(stage: Stage, rules: Rule[], plaintiffOnLeft: boolean, newId: string) {
  const pair = rules.length === 1 ? splitClaimOrders(stage, rules[0], newId) : rules;
  return pair.map(rule => ({
    ...rule,
    mode: (rule.claim === '본소') === plaintiffOnLeft ? '1측 전부 부담' : '2측 전부 부담',
  }));
}

// Only partition an ordinary order. Explicit links and joint liabilities must remain intact.
export function canSplitPartyOrder(rule: Rule, side: 'left' | 'right') {
  return rule[side].length >= 2 && !rule.leftLiability && !rule.rightLiability && !rule.leftWeights && !rule.rightWeights &&
    rule.scope !== '선택 비용' && !rule.targetCostIds && !rule.targetStageIds &&
    rule.mode !== '원문만 기록' && !isReviewBurdenMode(rule.mode);
}

export function splitPartyOrder(rule: Rule, side: 'left' | 'right', newId: () => string) {
  if (!canSplitPartyOrder(rule, side)) return;
  return rule[side].map((id, i) => ({ ...rule, id: i === 0 ? rule.id : newId(), [side]: [id] }));
}
