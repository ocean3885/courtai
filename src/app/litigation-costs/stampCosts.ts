import { costOwnerIds, isApplicantSideParty, stageLevel, type AppealRole, type Cost, type CostClaim, type Party, type PartySide, type Stage } from './caseInput';

export type StampScope = {
  key: string;
  claim: '본소' | '반소';
  appealPart?: AppealRole;
  ownerIds: string[];
  label: string;
  source: NonNullable<Cost['stampEntry']>;
};

export function stampCostLabel(cost: Pick<Cost, 'title' | 'claim' | 'appealPart'>, stage: Stage, claim: CostClaim | undefined = cost.claim,
  appealPart: Cost['appealPart'] = cost.appealPart): string {
  if (cost.title) return cost.title;
  if (claim === '공통') return '본소·반소 공통 인지대';
  const appeal = stageLevel(stage, 0) === '항소심' ? '항소 ' : '';
  const prefix = stage.counter && claim ? claim + ' ' : '';
  return `${prefix}${appeal}인지대${claim === '반소' && appealPart && appealPart !== '공통' ? ' · ' + appealPart + ' 불복분' : ''}`;
}

export function stampScopes(stage: Stage, parties: Party[], side: PartySide): StampScope[] {
  const people = parties.filter(p => stage.members[p.id] && isApplicantSideParty(p) === (side === '신청인측'));
  const ids = people.map(p => p.id);
  if (!ids.length) return [];
  if (stage.appealValues) {
    const result: StampScope[] = [];
    for (const claim of ['본소', '반소'] as const) {
      const values = claim === '본소' ? stage.appealValues.main : stage.counter ? stage.appealValues.counter : undefined;
      if (!values) continue;
      if (claim === '본소') {
        const ownerIds = ids.filter(id => [...values.plaintiff.partyIds, ...values.defendant.partyIds].includes(id));
        if (ownerIds.length) result.push({ key: claim, claim, ownerIds, source: 'appeal',
          label: stampCostLabel({ title: '' }, stage, claim) });
        continue;
      }
      for (const role of ['원고', '피고'] as const) {
        const part = role === '원고' ? values.plaintiff : values.defendant;
        const ownerIds = ids.filter(id => part.partyIds.includes(id));
        if (!ownerIds.length) continue;
        const appealPart = role;
        result.push({ key: claim + ':' + role, claim, appealPart, ownerIds, source: 'appeal',
          label: stampCostLabel({ title: '' }, stage, claim, appealPart) });
      }
    }
    return result;
  }
  const claims: ('본소' | '반소')[] = !stage.counter ? ['본소']
    : stageLevel(stage, 0) === '1심' && stage.mainValueTarget
      ? [stage.mainValueTarget === side ? '본소' : '반소'] : ['본소', '반소'];
  return claims.map(claim => ({ key: claim, claim, ownerIds: ids, source: 'claim',
    label: stampCostLabel({ title: '' }, stage, claim) }));
}

export function bindStampScope(cost: Cost, scope: StampScope): Cost {
  return { ...cost, kind: '인지대', claim: scope.claim, appealPart: scope.appealPart,
    stampEntry: scope.source, claimSplit: undefined, appealSplit: undefined };
}

export function stampScopeIssue(cost: Cost, stage: Stage): string {
  if (cost.kind !== '인지대' || !cost.stampEntry) return '';
  if (cost.claim !== '본소' && cost.claim !== '반소') return '인지대의 청구별 입력 구역을 확인하세요.';
  if (cost.claim === '반소' && !stage.counter) return '반소 범위 변경으로 확인이 필요한 인지대입니다. 기존 금액을 확인하세요.';
  if (cost.stampEntry !== 'appeal') {
    if (stageLevel(stage, 0) === '1심' && stage.mainValueTarget && cost.side &&
      (cost.claim === '본소') !== (cost.side === stage.mainValueTarget))
      return '청구 당사자 범위 변경으로 확인이 필요한 인지대입니다. 기존 금액과 귀속 당사자를 확인하세요.';
    return '';
  }
  const values = cost.claim === '본소' ? stage.appealValues?.main : stage.appealValues?.counter;
  if (!values || stageLevel(stage, 0) !== '항소심') return '항소범위 변경으로 확인이 필요한 인지대입니다. 청구별 항소범위를 확인하세요.';
  if (cost.claim === '반소' && cost.appealPart !== '원고' && cost.appealPart !== '피고')
    return '항소범위 변경으로 확인이 필요한 인지대입니다. 반소 불복 부분을 확인하세요.';
  const ids = cost.claim === '반소'
    ? (cost.appealPart === '원고' ? values.plaintiff : values.defendant).partyIds
    : [...values.plaintiff.partyIds, ...values.defendant.partyIds];
  const owners = costOwnerIds(cost);
  return owners.some(id => !ids.includes(id))
    ? '항소범위 변경으로 확인이 필요한 인지대입니다. 기존 금액과 귀속 당사자를 확인하세요.' : '';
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
