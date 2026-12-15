import { costOwnerIds, isApplicantCost, isApplicantSideParty, stageLevel, type AppealRole, type ClaimExpansion, type Cost, type CostClaim, type Level, type Party, type PartySide, type Stage } from './caseInput';
import { appealPortionValue, inferAppellantSelection, reviewScopeValues, reviewTerms } from './appealValues';
import { expansionAmount, expansionIncrease, expansionParties } from './claimExpansions';
import { counterPartyIds, hasCounterAppeal, isNewAppealCounter } from './appealCounter';

export type StampScope = {
  key: string;
  claim: '본소' | '반소';
  appealPart?: AppealRole;
  ownerIds: string[];
  label: string;
  source: 'claim' | 'appeal' | 'cassation';
};

export const isTotalStamp = (cost: Pick<Cost, 'stampEntry'>) => cost.stampEntry === 'appeal-total' || cost.stampEntry === 'cassation-total';

// 민사소송 등 인지법 제2조~제4조 및 제16조 기준(동일 목적 반소 차액 제외).
export function stampFeeEstimate(value: bigint, level: Level) {
  const [rate, addition] = value < 10_000_000n ? [50n, 0n]
    : value < 100_000_000n ? [45n, 5_000n]
    : value < 1_000_000_000n ? [40n, 55_000n]
    : [35n, 555_000n];
  const multiplier = { '1심': 10n, '항소심': 15n, '상고심': 20n }[level];
  const scale = 100_000n;
  const scaled = (value * rate + addition * 10_000n) * multiplier;
  const rounded = scaled / (100n * scale) * 100n;
  const amount = rounded < 1_000n ? 1_000n : rounded;
  const adjustment = rounded < 1_000n ? '최저액 적용' : scaled !== amount * scale ? '100원 미만 버림' : '';
  return { amount, ...electronicStampEstimate(amount), rate, addition, multiplier, adjustment };
}

function electronicStampEstimate(paper: bigint) {
  const discounted = paper * 9n / 10n;
  const electronicAmount = discounted / 100n * 100n;
  return { electronicAmount, electronicTruncated: electronicAmount !== discounted };
}

export function expansionStampEstimate(expansion: ClaimExpansion) {
  const beforeValue = expansionAmount(expansion.before), afterValue = expansionAmount(expansion.after);
  if (beforeValue === null || afterValue === null || afterValue <= beforeValue) return null;
  const beforeFee = beforeValue === 0n ? null : stampFeeEstimate(beforeValue, '항소심');
  const afterFee = stampFeeEstimate(afterValue, '항소심');
  const paper = afterFee.amount - (beforeFee?.amount ?? 0n);
  return { beforeValue, afterValue, beforeFee, afterFee, paper, ...electronicStampEstimate(paper) };
}

export function stampCostLabel(cost: Pick<Cost, 'title' | 'claim' | 'appealPart' | 'stampEntry'>, stage: Stage, claim: CostClaim | undefined = cost.claim,
  appealPart: Cost['appealPart'] = cost.appealPart): string {
  if (cost.title) return cost.title;
  if (cost.stampEntry === 'appeal-total') return isNewAppealCounter(stage) ? '인지대 (본소항소)' : '인지대 (항소심)';
  if (cost.stampEntry === 'cassation-total') return '인지대 (상고심)';
  if (cost.stampEntry === 'expansion') return claim ? `인지대 (${claim} 청구확장)` : '인지대 (청구확장)';
  if (cost.stampEntry === 'counter-filing') return '인지대 (신규반소)';
  if (claim === '공통') return '인지대 (본소·반소 공통)';
  const level = stageLevel(stage, 0);
  const appeal = level === '1심' ? '' : reviewTerms(stage).action;
  const prefix = stage.counter && claim ? claim : '';
  const detail = [prefix, appeal].filter(Boolean).join('');
  const partSuffix = claim === '반소' && appealPart && appealPart !== '공통' ? ` · ${appealPart} 불복분` : '';
  return detail || partSuffix ? `인지대 (${detail}${partSuffix})` : '인지대';
}

export function stampScopes(stage: Stage, parties: Party[], side: PartySide): StampScope[] {
  const people = parties.filter(p => stage.members[p.id] && isApplicantSideParty(p) === (side === '신청인측'));
  const ids = people.map(p => p.id);
  const counterIds = counterPartyIds(stage, parties);
  if (!ids.length) return [];
  const reviewValues = reviewScopeValues(stage);
  if (reviewValues) {
    const source = stage.level === '상고심' ? 'cassation' : 'appeal';
    const result: StampScope[] = [];
    for (const claim of ['본소', '반소'] as const) {
      const values = claim === '본소' ? reviewValues.main : stage.counter ? reviewValues.counter : undefined;
      if (!values) continue;
      if (claim === '본소') {
        const ownerIds = ids.filter(id => [...values.plaintiff.partyIds, ...values.defendant.partyIds].includes(id));
        if (ownerIds.length) result.push({ key: claim, claim, ownerIds, source,
          label: stampCostLabel({ title: '' }, stage, claim) });
        continue;
      }
      for (const role of ['원고', '피고'] as const) {
        const part = role === '원고' ? values.plaintiff : values.defendant;
        const ownerIds = ids.filter(id => part.partyIds.includes(id) && (!counterIds || counterIds.includes(id)));
        if (!ownerIds.length) continue;
        const appealPart = role;
        result.push({ key: claim + ':' + role, claim, appealPart, ownerIds, source,
          label: stampCostLabel({ title: '' }, stage, claim, appealPart) });
      }
    }
    return result;
  }
  if (isNewAppealCounter(stage)) {
    const appellants = stage.appellantSelection || inferAppellantSelection(stage, parties);
    if (appellants !== '양측' && appellants !== side) return [];
  }
  const claims: ('본소' | '반소')[] = !hasCounterAppeal(stage) ? ['본소']
    : stageLevel(stage, 0) === '1심' && stage.mainValueTarget
      ? [stage.mainValueTarget === side ? '본소' : '반소'] : ['본소', '반소'];
  return claims.flatMap<StampScope>(claim => {
    const ownerIds = claim === '반소' && counterIds ? ids.filter(id => counterIds.includes(id)) : ids;
    return ownerIds.length ? [{ key: claim, claim, ownerIds, source: 'claim',
      label: stampCostLabel({ title: '' }, stage, claim) }] : [];
  });
}

export function bindStampScope(cost: Cost, scope: StampScope): Cost {
  return { ...cost, kind: '인지대', claim: scope.claim, appealPart: scope.appealPart,
    stampEntry: scope.source, stampAllocation: undefined, claimSplit: undefined, appealSplit: undefined };
}

export function totalStampOwnerIds(stage: Stage, parties: Party[], side: PartySide): string[] {
  return [...new Set(stampScopes(stage, parties, side).flatMap(scope => scope.ownerIds))];
}

export function stampScopeValue(scope: StampScope, stage: Stage): bigint | null {
  const reviewValues = reviewScopeValues(stage);
  if (!reviewValues) {
    const value = scope.claim === '본소' ? stage.value : stage.counterValue;
    return /^\d{1,16}$/.test(value) ? BigInt(value) : null;
  }
  const claim = scope.claim === '본소' ? reviewValues.main : reviewValues.counter;
  if (!claim) return null;
  const roles = (['원고', '피고'] as const).filter(role =>
    (!scope.appealPart || scope.appealPart === role) &&
    (role === '원고' ? claim.plaintiff : claim.defendant).partyIds.some(id => scope.ownerIds.includes(id)));
  const values = roles.map(role => appealPortionValue(claim, role));
  return values.some(value => value === null) ? null : values.reduce<bigint>((sum, value) => sum + value!, BigInt(0));
}

export function summedStampScopeValues(stage: Stage, level: Level, scopes: StampScope[]) {
  if (level === '1심' || !stage.counter || stage.counterFeeMode !== '합산' || scopes.length < 2) return null;
  let main = 0n;
  let counter = 0n;
  for (const scope of scopes) {
    const value = stampScopeValue(scope, stage);
    if (value === null) return null;
    if (scope.claim === '본소') main += value;
    else counter += value;
  }
  return main > 0n && counter > 0n ? { main, counter, total: main + counter } : null;
}

export function syncTotalStampOwners(cost: Cost, stage: Stage, parties: Party[]): Cost {
  const side = isApplicantCost(cost, parties) ? '신청인측' : '피신청인측';
  const ids = totalStampOwnerIds(stage, parties, side);
  return { ...cost, side, payer: ids[0] || '', ids, shared: ids.length > 1 };
}

export function stampScopeIssue(cost: Cost, stage: Stage, parties?: Party[]): string {
  if (cost.kind !== '인지대' || !cost.stampEntry) return '';
  const counterIds = stage.partialCounter && cost.claim === '반소' && counterPartyIds(stage, parties);
  if (counterIds && costOwnerIds(cost).some(id => !counterIds.includes(id)))
    return '일부반소 인지대의 납부 당사자를 확인하세요.';
  if (cost.stampEntry === 'counter-filing') {
    const owners = costOwnerIds(cost);
    if (!isNewAppealCounter(stage) || cost.claim !== '반소' || cost.appealPart || !owners.length ||
        owners.some(id => !stage.members[id] || !stage.appealCounterFiling?.plaintiffIds.includes(id)))
      return '신규 반소 인지대의 납부 당사자를 확인하세요.';
    return '';
  }
  if (isNewAppealCounter(stage) && (cost.claim === '반소' && cost.stampEntry !== 'expansion' ||
      isTotalStamp(cost) && !/^0*$/.test(cost.stampAllocation?.amounts?.counter || '')))
    return '반소 항소 인지대와 신규 반소 제기 인지대의 납부액을 구분하세요.';
  if (cost.stampEntry === 'expansion') {
    const expansion = stage.claimExpansions?.find(row => row.id === cost.expansionId);
    if (!expansion || stageLevel(stage, 0) !== '항소심' || expansion.claim !== cost.claim ||
        costOwnerIds(cost).length !== 1 || costOwnerIds(cost)[0] !== expansion.partyId ||
        (parties && !expansionParties(stage, parties, expansion.claim).some(p => p.id === expansion.partyId)))
      return '청구확장 인지대에 연결된 청구와 납부 당사자를 확인하세요.';
    if (expansionIncrease(expansion) === null) return '청구확장 인지대에 연결된 변경 전·후 청구액을 확인하세요.';
    return '';
  }
  const { level, action } = reviewTerms(stage);
  if (isTotalStamp(cost)) {
    const expectedLevel = cost.stampEntry === 'cassation-total' ? '상고심' : '항소심';
    if (stageLevel(stage, 0) !== expectedLevel) return `합계 인지대는 ${expectedLevel}에만 적용하세요.`;
    if (cost.stampEntry === 'cassation-total' && !stage.cassationValues) return '합계 인지대를 적용할 상고범위를 확인하세요.';
    if (reviewScopeValues(stage) && parties) {
      const expected = totalStampOwnerIds(stage, parties, isApplicantCost(cost, parties) ? '신청인측' : '피신청인측');
      const owners = costOwnerIds(cost);
      if (!expected.length || expected.length !== owners.length || owners.some(id => !expected.includes(id)))
        return `${action}범위와 인지대 귀속 당사자가 다릅니다. ${action}범위에 맞춰 귀속 당사자를 갱신하세요.`;
    }
    return '';
  }
  if (cost.claim !== '본소' && cost.claim !== '반소') return '인지대의 청구별 입력 구역을 확인하세요.';
  if (cost.claim === '반소' && !stage.counter) return '반소 범위 변경으로 확인이 필요한 인지대입니다. 기존 금액을 확인하세요.';
  if (cost.stampEntry !== 'appeal' && cost.stampEntry !== 'cassation') {
    if (stageLevel(stage, 0) === '1심' && stage.mainValueTarget && cost.side &&
      (cost.claim === '본소') !== (cost.side === stage.mainValueTarget))
      return '청구 당사자 범위 변경으로 확인이 필요한 인지대입니다. 기존 금액과 귀속 당사자를 확인하세요.';
    return '';
  }
  const scope = reviewScopeValues(stage);
  const values = cost.claim === '본소' ? scope?.main : scope?.counter;
  if (!values || stageLevel(stage, 0) !== level || (cost.stampEntry === 'cassation') !== (level === '상고심'))
    return `${action}범위 변경으로 확인이 필요한 인지대입니다. 청구별 ${action}범위를 확인하세요.`;
  if (cost.claim === '반소' && cost.appealPart !== '원고' && cost.appealPart !== '피고')
    return `${action}범위 변경으로 확인이 필요한 인지대입니다. 반소 불복 부분을 확인하세요.`;
  const ids = cost.claim === '반소'
    ? (cost.appealPart === '원고' ? values.plaintiff : values.defendant).partyIds
    : [...values.plaintiff.partyIds, ...values.defendant.partyIds];
  const owners = costOwnerIds(cost);
  return owners.some(id => !ids.includes(id))
    ? `${action}범위 변경으로 확인이 필요한 인지대입니다. 기존 금액과 귀속 당사자를 확인하세요.` : '';
}

export type StampSplitEntry = { id: string; scope: StampScope; paid: string; refund: string; recognized?: string };
export function splitStampCost(cost: Cost, entries: StampSplitEntry[]): Cost[] {
  const amount = (value: string | undefined) => {
    if (!value || !/^\d{1,16}$/.test(value)) throw Error('납부액·환급액·인정액은 0 이상의 정수로 입력하세요.');
    return BigInt(value);
  };
  if (cost.kind !== '인지대') throw Error('인지대 내역만 나눌 수 있습니다.');
  if (!entries.length) throw Error('나눌 청구의 금액을 입력하세요.');
  const hasRecognized = Boolean(cost.recognized);
  const owners = costOwnerIds(cost);
  for (const entry of entries) {
    if (owners.some(id => !entry.scope.ownerIds.includes(id)))
      throw Error('기존 공동지출 당사자를 유지할 수 없는 범위입니다. 당사자별 납부내역을 먼저 확인하세요.');
    const net = amount(entry.paid) - amount(entry.refund);
    if (net < BigInt(0)) throw Error('환급액이 납부액을 초과합니다.');
    if (hasRecognized && amount(entry.recognized) > net) throw Error('인정액이 실지출액을 초과합니다.');
  }
  for (const key of ['paid', 'refund', ...(hasRecognized ? ['recognized' as const] : [])] as const) {
    if (entries.reduce((sum, entry) => sum + amount(entry[key]), BigInt(0)) !== amount(cost[key]))
      throw Error(`${key === 'paid' ? '납부액' : key === 'refund' ? '환급액' : '인정액'} 합계가 기존 내역과 같아야 합니다.`);
  }
  return entries.map(entry => ({ ...bindStampScope(cost, entry.scope), id: entry.id,
    paid: entry.paid, refund: entry.refund, recognized: hasRecognized ? entry.recognized : cost.recognized }));
}
