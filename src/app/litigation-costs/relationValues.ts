import { counterParticipants, counterPartyIds } from './appealCounter';
import { usesClaimRelations, claimPlaintiffs, isApplicantSideParty, type ClaimRelation, type Party, type Stage } from './caseInput';

export function stageClaimRelations(stage: Stage, claim: '본소' | '반소' = '본소'): ClaimRelation[] {
  return claim === '반소' ? (stage.counterClaimRelations ?? []) : (stage.claimRelations ?? []);
}

export function stageAllocateToClaimOpponents(stage: Stage, claim: '본소' | '반소' = '본소'): boolean {
  return claim === '반소' ? Boolean(stage.allocateToCounterClaimOpponents) : Boolean(stage.allocateToClaimOpponents);
}

export function claimAllocationParties(stage: Stage, parties: Party[], claim: '본소' | '반소'): Party[] {
  const active = parties.filter(party => stage.members[party.id]);
  if (claim === '본소') return active;
  const ids = counterPartyIds(stage, parties);
  return ids ? active.filter(party => ids.includes(party.id)) : active;
}

export function claimRelationParties(
  stage: Stage,
  parties: Party[],
  claim: '본소' | '반소' = '본소',
): { plaintiffs: Party[]; defendants: Party[] } {
  if (!stage.mainValueTarget) return { plaintiffs: [], defendants: [] };
  const active = parties.filter(p => stage.members[p.id]);
  const mainIsApplicant = stage.mainValueTarget === '신청인측';
  if (claim === '본소') {
    return {
      plaintiffs: active.filter(p => isApplicantSideParty(p) === mainIsApplicant),
      defendants: active.filter(p => isApplicantSideParty(p) !== mainIsApplicant),
    };
  }
  const selected = counterParticipants(stage, parties);
  if (selected) return {
    plaintiffs: active.filter(p => selected.plaintiffIds.includes(p.id)),
    defendants: active.filter(p => selected.defendantIds.includes(p.id)),
  };
  return {
    plaintiffs: active.filter(p => isApplicantSideParty(p) !== mainIsApplicant),
    defendants: active.filter(p => isApplicantSideParty(p) === mainIsApplicant),
  };
}

export function invalidRelation(stage: Stage, parties: Party[], claim: '본소' | '반소') {
  const { plaintiffs, defendants } = claimRelationParties(stage, parties, claim);
  const pIds = new Set(plaintiffs.map(p => p.id));
  const dIds = new Set(defendants.map(p => p.id));
  for (const row of stageClaimRelations(stage, claim)) {
    if (!row.plaintiffId || claimPlaintiffs(row).some(id => !pIds.has(id)))
      return { id: row.id, field: 'plaintiff' } as const;
    if (!row.defendantIds.length || row.defendantIds.some(id => !dIds.has(id)))
      return { id: row.id, field: 'defendant' } as const;
    if (!/^\d{1,16}$/.test(row.amount)) return { id: row.id, field: 'amount' } as const;
  }
}

export function claimRelationIssue(stage: Stage, parties: Party[], claim: '본소' | '반소' = '본소'): string {
  if (!stage.mainValueTarget) return '본소 원고 측을 선택하세요.';
  if (invalidRelation(stage, parties, claim)) {
    return `${claim} 청구 관계마다 ${claim === '반소' ? '반소원고, 반소피고' : '원고, 상대 피고'}와 비용 안분 기준 소가를 확인하세요.`;
  }
  return '';
}

export function claimOpponentIds(
  stage: Stage,
  owner: string,
  parties?: Party[],
  claim: '본소' | '반소' = '본소',
): Set<string> | undefined {
  const selected = claim === '반소' && counterParticipants(stage, parties);
  const allowed = selected ? new Set(selected.plaintiffIds.includes(owner) ? selected.defendantIds :
    selected.defendantIds.includes(owner) ? selected.plaintiffIds : []) : undefined;
  if (!stageAllocateToClaimOpponents(stage, claim) || !usesClaimRelations(stage, claim)) return allowed;
  return new Set(stageClaimRelations(stage, claim).flatMap(row => {
    if (!/^\d{1,16}$/.test(row.amount) || BigInt(row.amount) <= BigInt(0)) return [];
    const plaintiffs = claimPlaintiffs(row);
    if (plaintiffs.includes(owner)) return row.defendantIds;
    return row.defendantIds.includes(owner) ? plaintiffs : [];
  }).filter(id => !allowed || allowed.has(id)));
}

// A single joint amount is not a sum of individual claims. When every
// selected party shares exactly the same rows their weights are equal.
function jointBasis(stage: Stage, rows: ClaimRelation[], ids: string[], side: (row: ClaimRelation) => string[]) {
  if (!stage.partialCounter || ids.length < 2) return;
  const selected = new Set(ids);
  const relevant = rows.filter(row => BigInt(row.amount) > 0n && side(row).some(id => selected.has(id)));
  if (relevant.length && relevant.every(row => {
    const members = new Set(side(row));
    return ids.every(id => members.has(id));
  })) {
    const basis = relevant.reduce((sum, row) => sum + BigInt(row.amount), 0n);
    return ids.map(() => basis);
  }
}

export function claimRelationAmounts(
  stage: Stage,
  parties: Party[],
  owner: string,
  ids: string[],
  claim: '본소' | '반소' = '본소',
): bigint[] {
  const issue = claimRelationIssue(stage, parties, claim);
  if (issue) throw Error(issue);
  const sourceRows = stageClaimRelations(stage, claim);
  const values = new Map<string, bigint>();
  const joint = jointBasis(stage, sourceRows, ids, row => {
    const plaintiffs = claimPlaintiffs(row);
    return plaintiffs.includes(owner) ? row.defendantIds : row.defendantIds.includes(owner) ? plaintiffs : [];
  });
  if (joint) return joint;
  const targets = new Set(ids);
  for (const row of sourceRows) {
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
    if (value === undefined) throw Error(`안분 대상에 해당하는 ${claim} 청구 관계와 소가를 입력하거나 비용에 적용할 부담 관계를 확인하세요.`);
    return value;
  });
}

export function claimOwnerAmounts(
  stage: Stage,
  parties: Party[],
  ids: string[],
  claim: '본소' | '반소' = '본소',
): bigint[] {
  const ownerIds = new Set(ids);
  const owners = claimAllocationParties(stage, parties, claim).filter(p => ownerIds.has(p.id));
  const isApplicantSide = owners.length > 0 && isApplicantSideParty(owners[0]);
  if (owners.length !== ids.length || owners.some(p => isApplicantSideParty(p) !== isApplicantSide))
    throw Error('같은 측의 비용 귀속 당사자를 확인하세요.');

  const mainPlaintiffIsApplicant = stage.mainValueTarget === '신청인측';
  const isPlaintiffSide = claim === '반소'
    ? mainPlaintiffIsApplicant !== isApplicantSide
    : mainPlaintiffIsApplicant === isApplicantSide;
  const sourceRows = stageClaimRelations(stage, claim);
  const rows = sourceRows.filter(row =>
    claimPlaintiffs(row).some(id => ownerIds.has(id)) || row.defendantIds.some(id => ownerIds.has(id)));
  const issue = claimRelationIssue(
    { ...stage, [claim === '반소' ? 'counterClaimRelations' : 'claimRelations']: rows },
    parties,
    claim,
  );
  if (issue) throw Error(issue);

  const joint = jointBasis(stage, rows, ids, row => isPlaintiffSide ? claimPlaintiffs(row) : row.defendantIds);
  if (joint) return joint;
  const values = new Map<string, bigint>();
  for (const row of rows) {
    const side = isPlaintiffSide ? claimPlaintiffs(row) : row.defendantIds;
    const selected = side.filter(id => ownerIds.has(id));
    const amount = BigInt(row.amount);
    if (side.length > 1 && amount > 0n) {
      const roleLabel = claim === '반소'
        ? (isPlaintiffSide ? '반소원고' : '반소피고')
        : (isPlaintiffSide ? '원고' : '피고');
      throw Error(`공통 청구의 ${roleLabel}별 소가를 확정할 수 없습니다. 균분 또는 직접 비율을 선택하세요.`);
    }
    for (const id of selected) values.set(id, (values.get(id) ?? 0n) + amount);
  }

  return ids.map(id => {
    const value = values.get(id);
    if (value === undefined) throw Error(`선택한 귀속자의 ${claim} 청구 관계별 소가를 입력하세요. 해당 금액이 없으면 0원을 입력하세요.`);
    return value;
  });
}

// Keep the amount on the original claim group. A joint claim can link several
// pairs, and separate claims can link the same pair more than once.
export function stageClaimStructure(stage: Stage, parties: Party[], claim: '본소' | '반소') {
  const { plaintiffs, defendants } = claimRelationParties(stage, parties, claim);
  const plaintiffIds = plaintiffs.map(p => p.id);
  const defendantIds = defendants.map(p => p.id);
  const enabled = claim === '본소' || Boolean(stage.counter);
  const explicit = enabled && usesClaimRelations(stage, claim);
  const issue = explicit ? claimRelationIssue(stage, parties, claim) : '';
  const groups = explicit && !issue ? stageClaimRelations(stage, claim)
    .filter(row => BigInt(row.amount) > 0n)
    .map(row => {
      const ids = claimPlaintiffs(row);
      return { id: row.id, plaintiffIds: ids, defendantIds: row.defendantIds, amount: row.amount,
        common: Boolean(row.common || ids.length > 1 || row.defendantIds.length > 1) };
    }) : [];
  const pairs = new Map<string, { plaintiffId: string; defendantId: string }>();
  if (enabled) {
    for (const group of explicit ? groups : [{ plaintiffIds, defendantIds }]) {
      for (const plaintiffId of group.plaintiffIds) {
        for (const defendantId of group.defendantIds) {
          pairs.set(JSON.stringify([plaintiffId, defendantId]), { plaintiffId, defendantId });
        }
      }
    }
  }
  return { groups, pairs: [...pairs.values()], explicit, issue };
}
