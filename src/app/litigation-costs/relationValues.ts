import { usesClaimRelations, claimPlaintiffs, isApplicantSideParty, type Party, type Stage } from './caseInput';

export function relationOpponents(stage: Stage, party: Party, parties: Party[]): Party[] {
  return parties.filter(p => stage.members[p.id] && isApplicantSideParty(p) !== isApplicantSideParty(party));
}

export function relationValueIssue(values: Record<string, string>, opponentIds: string[], total: string): string {
  if (!/^\d{1,16}$/.test(total)) return '비용 안분용 당사자별 소가를 먼저 입력하세요.';
  if (opponentIds.some(id => !/^\d{1,16}$/.test(values[id] ?? '')))
    return '상대방별 소가를 모두 입력하세요. 해당 금액이 없으면 0원을 입력하세요.';
  const sum = opponentIds.reduce((sum, id) => sum + BigInt(values[id]), BigInt(0));
  if (sum !== BigInt(total)) return '관계별 소가 합계가 해당 당사자의 비용 안분용 소가와 같아야 합니다.';
  return '';
}

export function relationAmounts(stage: Stage, parties: Party[], owner: string, ids: string[], counter: boolean): bigint[] | null {
  const enabled = counter ? stage.useCounterIndividualValues === true : stage.useIndividualValues !== false;
  const member = stage.members[owner];
  const values = counter ? member?.counterRelationValues : member?.relationValues;
  if (!enabled || !values) return null;
  const party = parties.find(p => p.id === owner);
  if (!party) throw Error('관계별 소가의 당사자를 확인하세요.');
  const opponents = relationOpponents(stage, party, parties).map(p => p.id);
  if (ids.some(id => !opponents.includes(id))) throw Error('관계별 소가의 적용 상대방을 확인하세요.');
  const issue = relationValueIssue(values, opponents, (counter ? member.counterValue : member.value) || '');
  if (issue) throw Error(issue);
  return ids.map(id => BigInt(values[id]));
}

export function claimRelationIssue(stage: Stage, parties: Party[]): string {
  if (!stage.mainValueTarget) return '1심 원고 측을 선택하세요.';
  const plaintiffs = new Set(parties.filter(p => stage.members[p.id] &&
    isApplicantSideParty(p) === (stage.mainValueTarget === '신청인측')).map(p => p.id));
  const defendants = new Set(parties.filter(p => stage.members[p.id] && !plaintiffs.has(p.id)).map(p => p.id));
  for (const row of stage.claimRelations ?? []) {
    if (!row.plaintiffId || claimPlaintiffs(row).some(id => !plaintiffs.has(id)) || !row.defendantIds.length || row.defendantIds.some(id => !defendants.has(id)) ||
      !/^\d{1,16}$/.test(row.amount))
      return '본소 청구 관계마다 원고, 상대 피고와 비용 안분 기준 소가를 확인하세요.';
  }
  return '';
}

export function claimOpponentIds(stage: Stage, owner: string): Set<string> | undefined {
  if (!stage.allocateToClaimOpponents || !usesClaimRelations(stage)) return;
  return new Set((stage.claimRelations ?? []).flatMap(row => {
    const plaintiffs = claimPlaintiffs(row);
    if (plaintiffs.includes(owner)) return row.defendantIds;
    return row.defendantIds.includes(owner) ? plaintiffs : [];
  }));
}

export function claimRelationAmounts(stage: Stage, parties: Party[], owner: string, ids: string[]): bigint[] {
  const issue = claimRelationIssue(stage, parties);
  if (issue) throw Error(issue);
  const values = new Map<string, bigint>();
  const targets = new Set(ids);
  for (const row of stage.claimRelations ?? []) {
    const plaintiffs = claimPlaintiffs(row);
    const opponents = plaintiffs.includes(owner)
      ? row.defendantIds.filter(id => targets.has(id))
      : row.defendantIds.includes(owner) ? plaintiffs.filter(id => targets.has(id)) : [];
    const amount = BigInt(row.amount);
    if (amount > BigInt(0) && opponents.length > 1)
      throw Error('여러 당사자의 공통 청구 소가는 한 건입니다. 이 비용의 상대방 배분 기준에서 균분을 선택하거나 당사자별 청구 관계와 금액을 확인하세요.');
    for (const id of opponents) values.set(id, (values.get(id) ?? BigInt(0)) + amount);
  }
  return ids.map(id => {
    const value = values.get(id);
    if (value === undefined) throw Error('안분 대상에 해당하는 본소 청구 관계와 소가를 입력하거나 비용에 적용할 부담 관계를 확인하세요.');
    return value;
  });
}

export function claimOwnerAmounts(stage: Stage, parties: Party[], ids: string[]): bigint[] {
  const ownerIds = new Set(ids);
  const rows = (stage.claimRelations ?? []).filter(row =>
    claimPlaintiffs(row).some(id => ownerIds.has(id)) || row.defendantIds.some(id => ownerIds.has(id)));
  const issue = claimRelationIssue({ ...stage, claimRelations: rows }, parties);
  if (issue) throw Error(issue);
  const owners = parties.filter(p => ownerIds.has(p.id) && stage.members[p.id]);
  const isApplicantSide = owners.length > 0 && isApplicantSideParty(owners[0]);
  if (owners.length !== ids.length || owners.some(p => isApplicantSideParty(p) !== isApplicantSide))
    throw Error('같은 측의 비용 귀속 당사자를 확인하세요.');

  const isPlaintiffSide = (stage.mainValueTarget === '신청인측') === isApplicantSide;
  const values = new Map<string, bigint>();
  for (const row of rows) {
    const side = isPlaintiffSide ? claimPlaintiffs(row) : row.defendantIds;
    const selected = side.filter(id => ownerIds.has(id));
    const amount = BigInt(row.amount);
    if (side.length > 1 && amount > 0n)
      throw Error(`공통 청구의 ${isPlaintiffSide ? '원고' : '피고'}별 소가를 확정할 수 없습니다. 균분 또는 직접 비율을 선택하세요.`);
    for (const id of selected) values.set(id, (values.get(id) ?? 0n) + amount);
  }

  return ids.map(id => {
    const value = values.get(id);
    if (value === undefined) throw Error('선택한 귀속자의 본소 청구 관계별 소가를 입력하세요. 해당 금액이 없으면 0원을 입력하세요.');
    return value;
  });
}
