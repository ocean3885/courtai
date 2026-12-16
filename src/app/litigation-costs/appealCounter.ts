import { costOwnerIds, isApplicantSideParty, type AppealCounterFiling, type Cost, type Party, type Stage } from './caseInput';

export function isNewAppealCounter(stage: Stage): boolean {
  return stage.level === '항소심' && Boolean(stage.counter) && stage.appealCounterMode === 'new';
}

export function hasCounterAppeal(stage: Stage): boolean {
  return Boolean(stage.counter) && (stage.level !== '항소심' || !stage.appealCounterMode || stage.appealCounterMode === 'prior');
}

export function appealCounterFilingCandidates(stage: Stage, parties: Party[], side: 'plaintiff' | 'defendant'): Party[] {
  if (!stage.mainValueTarget) return [];
  const isApplicant = (stage.mainValueTarget === '신청인측') === (side === 'defendant');
  return parties.filter(party => stage.members?.[party.id] && isApplicantSideParty(party) === isApplicant);
}

export function appealCounterFilingIds(filing: AppealCounterFiling | undefined): string[] {
  return filing ? [...filing.plaintiffIds, ...filing.defendantIds] : [];
}

// An empty selection is restricted to nobody. Only undefined means the entire stage.
export function counterParticipants(stage: Stage, parties?: Party[]) {
  if (!stage.counter) return;
  const partial = stage.partialCounter;
  const filing = isNewAppealCounter(stage);
  if (!filing && !partial) return;
  const plaintiffs = filing ? stage.appealCounterFiling?.plaintiffIds ?? [] : partial!.counterPlaintiffIds;
  const defendants = filing ? stage.appealCounterFiling?.defendantIds ?? [] : partial!.counterDefendantIds;
  const active = (ids: string[], side: 'plaintiff' | 'defendant') => {
    const eligible = parties && new Set(appealCounterFilingCandidates(stage, parties, side).map(p => p.id));
    return [...new Set(ids)].filter(id => stage.members[id] && (!eligible || eligible.has(id)));
  };
  return { plaintiffIds: active(plaintiffs, 'plaintiff'), defendantIds: active(defendants, 'defendant') };
}

export function counterPartyIds(stage: Stage, parties?: Party[]) {
  const selected = counterParticipants(stage, parties);
  return selected && [...selected.plaintiffIds, ...selected.defendantIds];
}

export function appealCounterFilingValue(stage: Stage): bigint | null {
  const value = stage.appealCounterFiling?.value || '';
  return /^\d{1,16}$/.test(value) && BigInt(value) > 0n ? BigInt(value) : null;
}

export function appealCounterFilingIssue(stage: Stage, parties: Party[]): string {
  if (stage.level === '항소심' && stage.counter && stage.appealCounterMode === 'pending') return '항소심 반소 유형을 선택하세요.';
  if (!isNewAppealCounter(stage)) return '';
  const filing = stage.appealCounterFiling;
  const eligiblePlaintiffs = new Set(appealCounterFilingCandidates(stage, parties, 'plaintiff').map(p => p.id));
  const eligibleDefendants = new Set(appealCounterFilingCandidates(stage, parties, 'defendant').map(p => p.id));
  if (!filing?.plaintiffIds.length || !filing.defendantIds.length ||
      !filing.plaintiffIds.every(id => eligiblePlaintiffs.has(id)) || !filing.defendantIds.every(id => eligibleDefendants.has(id)))
    return '신규 반소 제기자와 상대방을 확인하세요.';
  return appealCounterFilingValue(stage) === null ? '신규 반소 소가를 입력하세요.' : '';
}

export function feeOwnerKeys(stage: Stage, claim: Cost['claim'], ownerId: string): string[] {
  if (!isNewAppealCounter(stage)) return [ownerId];
  if (claim === '본소' || claim === '반소') return [`${claim}:${ownerId}`];
  return [`본소:${ownerId}`, `반소:${ownerId}`];
}

export function availableFeeParties(stage: Stage, parties: Party[], claim?: Cost['claim'], exceptId?: string): Party[] {
  const assigned = new Set(stage.costs.filter(cost => cost.kind === '변호사보수' && cost.id !== exceptId)
    .flatMap(cost => costOwnerIds(cost).flatMap(id => feeOwnerKeys(stage, cost.claim, id))));
  const filingIds = claim === '반소' || (isNewAppealCounter(stage) && claim !== '본소') ? counterPartyIds(stage, parties) : undefined;
  return parties.filter(party => (!filingIds || filingIds.includes(party.id)) &&
    feeOwnerKeys(stage, claim, party.id).every(key => !assigned.has(key)));
}
