import { isNewAppealCounter, hasCounterAppeal, counterParticipants } from './appealCounter';
import { reviewScopeValues } from './appealValues';
import { claimPlaintiffs, isApplicantSideParty, sideValueRelation, usesClaimRelations, type Party, type Stage } from './caseInput';
import { claimAllocationParties, claimRelationIssue, claimRelationParties, stageClaimRelations } from './relationValues';

export type Claim = '본소' | '반소';
const valid = (v?: string) => /^\d{1,16}$/.test(v ?? '');
export const amountText = (v?: string) => valid(v) ? BigInt(v!).toLocaleString('ko-KR') + '원' : v || '미입력';

export function individualPatch(s: Stage, claim: Claim, values: Map<string, string>) {
  const members = { ...s.members };
  for (const [id, value] of values) {
    members[id] = { ...members[id], [claim === '본소' ? 'value' : 'counterValue']: value };
  }
  return { allocationByClaim: true, members, ...(claim === '본소'
    ? { useIndividualValues: true, useClaimRelations: false }
    : { useCounterIndividualValues: true, useCounterClaimRelations: false }) };
}

// Row totals count each joint claim once. Party totals count it once for each participant.
export function relationSummary(s: Stage, parties: Party[], claim: Claim) {
  const rows = stageClaimRelations(s, claim);
  if (!rows.length || claimRelationIssue(s, parties, claim)) return;
  const totals = new Map<string, bigint>();
  let total = 0n;
  for (const row of rows) {
    const amount = BigInt(row.amount);
    total += amount;
    for (const id of new Set([...claimPlaintiffs(row), ...row.defendantIds])) {
      totals.set(id, (totals.get(id) ?? 0n) + amount);
    }
  }
  return { total, totals };
}

export function allocationSums(s: Stage, parties: Party[], claim: Claim) {
  if (usesClaimRelations(s, claim)) {
    const summary = relationSummary(s, parties, claim);
    return summary ? [{ title: '안분 합계', total: summary.total }] : [];
  }
  const counter = claim === '반소';
  if (counter ? !s.useCounterIndividualValues || s.counterValues?.length : s.useIndividualValues === false || s.mainValues?.length) return [];
  const people = claimAllocationParties(s, parties, claim);
  return [true, false].flatMap(applicant => {
    const side = people.filter(p => isApplicantSideParty(p) === applicant);
    if (side.length < 2 || sideValueRelation(s, applicant, counter) !== '합산') return [];
    // Full participation amounts on one side of a joint claim cannot be added together.
    if (stageClaimRelations(s, claim).some(row =>
      side.filter(p => claimPlaintiffs(row).includes(p.id) || row.defendantIds.includes(p.id)).length > 1)) return [];
    const amounts = side.map(p => s.members[p.id][counter ? 'counterValue' : 'value']);
    return amounts.every(valid) ? [{ title: (applicant ? '신청인' : '피신청인') + ' 측 안분 합계',
      total: amounts.reduce((sum, v) => sum + BigInt(v!), 0n) }] : [];
  });
}

export function sumPatch(s: Stage, claim: Claim, total: bigint): Partial<Stage> | undefined {
  const value = String(total);
  if (!valid(value)) return;
  if (claim === '반소' && isNewAppealCounter(s)) {
    return s.appealCounterFiling && { appealCounterFiling: { ...s.appealCounterFiling, value } };
  }
  if (reviewScopeValues(s)) return;
  return claim === '본소' ? { value } : { counterValue: value };
}

export function priorAllocation(source: Stage, target: Stage, parties: Party[], claim: Claim, copyPartial: boolean) {
  const counter = claim === '반소';
  if (counter && (!source.counter || !hasCounterAppeal(target))) return;
  if (source.mainValueTarget !== target.mainValueTarget) return;
  const partial = counter && source.partialCounter && target.mainValueTarget ? counterParticipants(source, parties) : undefined;
  const active = (id: string) => Boolean(target.members[id]);
  const partialCounter = partial && partial.plaintiffIds.some(active) && partial.defendantIds.some(active) ? {
    counterPlaintiffIds: partial.plaintiffIds.filter(active), counterDefendantIds: partial.defendantIds.filter(active),
  } : undefined;
  const next = copyPartial && partialCounter ? { ...target, partialCounter } : target;
  const eligible = claimRelationParties(next, parties, claim);
  const matches = (people: Party[], ids: string[]) => ids.length && ids.every(id => people.some(p => p.id === id));
  const matrix = usesClaimRelations(source, claim);
  const rows = matrix ? stageClaimRelations(source, claim) : [];
  const sourceRoles = claimRelationParties(source, parties, claim);
  const available = rows.filter(row => valid(row.amount) && [sourceRoles, eligible].every(roles =>
    matches(roles.plaintiffs, claimPlaintiffs(row)) && matches(roles.defendants, row.defendantIds)));
  const values = new Map<string, string>();
  const key = counter ? 'counterValue' : 'value';
  const enabled = counter ? source.useCounterIndividualValues : source.useIndividualValues !== false;
  const bundles = counter ? source.counterValues?.length || target.counterValues?.length : source.mainValues?.length || target.mainValues?.length;
  if (!matrix && enabled && !bundles) {
    const participants = claimAllocationParties(next, parties, claim);
    const allowed = new Set(participants.filter(p => participants.some(other =>
      other.id !== p.id && isApplicantSideParty(p) === isApplicantSideParty(other))).map(p => p.id));
    for (const p of claimAllocationParties(source, parties, claim)) {
      const v = source.members[p.id][key];
      if (allowed.has(p.id) && valid(v)) values.set(p.id, v!);
    }
  }
  return { partialCounter, rows, available, values };
}

// Only fill empty cells on the chosen side. Never split a saved joint claim into individual amounts.
export function suggestAmounts(s: Stage, claim: Claim, people: Party[], whole: bigint | null) {
  if (people.length < 2 || whole === null || whole <= 0n || !valid(String(whole))) return;
  const counter = claim === '반소';
  const side = isApplicantSideParty(people[0]);
  const mode = sideValueRelation(s, side, counter);
  if (mode === '기타' || usesClaimRelations(s, claim) ||
      people.some(p => !s.members[p.id] || isApplicantSideParty(p) !== side) ||
      (counter ? s.counterValues : s.mainValues)?.some(row => people.some(p => row.ids.includes(p.id))) ||
      stageClaimRelations(s, claim).some(row =>
        people.filter(p => claimPlaintiffs(row).includes(p.id) || row.defendantIds.includes(p.id)).length > 1)) return;

  const empty: string[] = [];
  let remaining = whole;
  for (const p of people) {
    const value = s.members[p.id][counter ? 'counterValue' : 'value'];
    if (!value) empty.push(p.id);
    else if (!valid(value) || BigInt(value) > whole) return;
    else if (mode === '합산') remaining -= BigInt(value);
  }
  if (!empty.length) return;
  const count = BigInt(empty.length);
  if (mode === '합산' && remaining < count) return;
  const base = mode === '흡수' ? whole : remaining / count;
  const extra = mode === '흡수' ? 0 : Number(remaining % count);
  const values = new Map(empty.map((id, i) => [id, String(base + (i < extra ? 1n : 0n))]));
  const action = mode === '흡수' ? '전체 소가 적용' : empty.length === 1 ? '잔액 채우기'
    : empty.length === people.length ? '전체 소가 균등 배분' : '잔액 균등 배분';
  return { action, base, extra, values };
}
