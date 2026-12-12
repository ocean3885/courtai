export const levels = ['1심', '항소심', '상고심'] as const;
export type Level = (typeof levels)[number];
export type ValueMode = '합산' | '흡수';
export type CounterFeeMode = ValueMode | '직접 입력';
export type ValueRelation = ValueMode | '기타';
export type CostClaim = '본소' | '반소' | '공통';
export type ClaimSplit = '소가 비율' | '균분';
export type MemberValueType = '개별' | '공통' | '공통2' | '흡수';
export type Group = '신청인' | '피신청인' | '신청외';
export type PartySide = '신청인측' | '피신청인측';
export type AppellantSelection = PartySide | '양측';
export type AppealRole = '원고' | '피고';
export type AppealPortion = { partyIds: string[]; amount: string };
export type AppealAppellantSide = AppealRole | '양측' | '없음' | '미선택';
export type AppealClaimValues = { plaintiff: AppealPortion; defendant: AppealPortion; appellantSide?: AppealAppellantSide };
export type AppealValues = { main: AppealClaimValues; counter?: AppealClaimValues };
export type AppealCounterMode = 'pending' | 'prior' | 'new';
export type AppealCounterFiling = { plaintiffIds: string[]; defendantIds: string[]; value: string; number: string };
export type ClaimExpansion = {
  id: string;
  claim: Exclude<CostClaim, '공통'>;
  partyId: string;
  before: string;
  after: string;
  stampCredit?: string; // Legacy saved reference input; new estimates use the before value.
};
export type Party = { id: string; group: Group; side?: PartySide; name: string };
export const statementTextLimit = 5000;
export const customFootnoteLimit = 100;
export type StatementNotes = {
  overrides: Record<string, { text: string; basis: string }>;
  customFootnotes: { id: string; text: string }[];
};

export type Member = {
  role: string;
  number: string;
  numberIsDefault?: boolean;
  value: string;
  valueType?: MemberValueType;
  counterRole: string;
  counterValue?: string;
};
export type DeliveryDetail = {
  incurred?: string;
  decision?: string;
  mobile?: string;
};
export type ApplicationOrderReference = { stageId: string; ruleId: string };
export type ApplicationOrderReferences = Record<string, Record<string, ApplicationOrderReference>>;
export type FeeReduction = {
  beforeValue?: string;
  discretionaryRate?: { n: string; d: string };
};
export type Cost = {
  application?: {
    useManualAllocation?: boolean;
    orderReferences?: ApplicationOrderReferences;
    useCommon?: boolean;
    ownerWeights?: Record<string, string>;
    opponentIds: string[];
    opponentMethod?: '균분' | '직접 비율';
    opponentWeights?: Record<string, string>;
    rates?: Record<string, Record<string, { n: string; d: string }>>;
  };
  deliveryDetail?: DeliveryDetail;
  id: string;
  payer: string;
  side?: PartySide;
  kind: string;
  paid: string;
  recognized?: string;
  feeReduction?: FeeReduction;
  ruleId?: string;
  claim?: CostClaim;
  stampEntry?: 'claim' | 'appeal' | 'appeal-total' | 'cassation' | 'cassation-total' | 'expansion' | 'counter-filing';
  expansionId?: string;
  expansionFeeValues?: { main?: string; counter?: string }; // Legacy per-fee overrides.
  expansionAllocationValues?: { main?: string; counter?: string };
  stampAllocation?: {
    amounts?: { main: string; counter: string };
    partyValues?: { main?: Record<string, string>; counter?: Record<string, string> };
  };
  appealPart?: AppealRole | '공통';
  appealSplit?: ClaimSplit;
  claimSplit?: ClaimSplit;
  mainRuleId?: string;
  counterRuleId?: string;
  opponentMethod?: '균분' | '안분';
  ownerWeights?: Record<string, string>;
  refund: string;
  shared: boolean;
  ids: string[];
  method: string;
  evidence: string;
  title: string;
};
export type ApplicationPolicy = {
  mode: '판결 기준' | '별도 기준';
  stageId?: string;
  claim?: '본소' | '반소';
  allocation?: Cost['application'];
};
export type Rule = {
  id: string;
  left: string[];
  right: string[];
  mode: string;
  n: string;
  d: string;
  scope: string;
  claim: string;
  appealPart?: AppealRole;
  leftMethod: string;
  rightMethod: string;
  text?: string;
  // Explicit scope and joint obligations are recorded independently of the
  // legacy calculator's side-to-side fraction.
  targetStageIds?: string[];
  targetCostIds?: string[];
  leftLiability?: '연대' | '직접 비율';
  rightLiability?: '연대' | '직접 비율';
  leftWeights?: Record<string, string>;
  rightWeights?: Record<string, string>;
};
export type RecordedValue = { id: string; side?: PartySide; ids: string[]; amount: string };
export type ClaimRelation = { id: string; plaintiffId: string; additionalPlaintiffIds?: string[]; defendantIds: string[]; amount: string; common?: boolean };
export function claimPlaintiffs(row: ClaimRelation): string[] {
  return [row.plaintiffId, ...(row.additionalPlaintiffIds ?? [])].filter(Boolean);
}

export type PartialCounterParties = { counterPlaintiffIds: string[]; counterDefendantIds: string[] };
export type Stage = {
  useClaimRelations?: boolean;
  useCounterClaimRelations?: boolean;
  claimRelations?: ClaimRelation[];
  counterClaimRelations?: ClaimRelation[];
  allocateToClaimOpponents?: boolean;
  allocateToCounterClaimOpponents?: boolean;
  mainValues?: RecordedValue[];
  counterValues?: RecordedValue[];
  id: string;
  level?: Level;
  valueMode?: ValueMode;
  applicantValueMode?: ValueMode;
  opponentValueMode?: ValueMode;
  applicantValueRelation?: ValueRelation;
  opponentValueRelation?: ValueRelation;
  counterValueRelation?: ValueRelation;
  number: string;
  value: string;
  mainValueTarget?: PartySide;
  appellantSelection?: AppellantSelection;
  appealValues?: AppealValues;
  appealCounterMode?: AppealCounterMode;
  appealCounterFiling?: AppealCounterFiling;
  claimExpansions?: ClaimExpansion[];
  // Preserve detailed entry while the user edits manual stage values.
  appealValuesDraft?: AppealValues;
  appealManualValues?: { value: string; counterValue: string };
  cassationValues?: AppealValues;
  cassationValuesDraft?: AppealValues;
  cassationManualValues?: { value: string; counterValue: string; roles?: Record<string, string> };
  useIndividualValues?: boolean;
  // Missing on older cases: retain their side-based allocation until edited.
  allocationByClaim?: boolean;
  members: Record<string, Member>;
  counter: string;
  partialCounter?: PartialCounterParties;
  counterValue: string;
  useCounterIndividualValues?: boolean;
  counterValueMode?: ValueMode;
  counterFeeMode?: CounterFeeMode;
  counterCombinedValue?: string;
  counterNumber?: string;
  costs: Cost[];
  rules: Rule[];
  orderInput?: 'pending' | 'entered' | 'inherit';
  omittedRules?: Rule[];
};

export function stageLevel(s: { level?: string }, index: number): Level {
  if (s.level === '1심' || s.level === '항소심' || s.level === '상고심') return s.level;
  return levels[index] || '1심';
}

export function isTotalCostScope(scope: string): boolean {
  return scope === '소송총비용' || scope === '항소 이후 총비용';
}

export function orderCoversPriorStage(rule: Pick<Rule, 'scope'>, targetStage: { level?: string }, targetIndex: number): boolean {
  if (rule.scope === '소송총비용') return true;
  if (rule.scope === '항소 이후 총비용') return stageLevel(targetStage, targetIndex) !== '1심';
  return false;
}

export function expenseInputId(stageId: string | undefined, costId: string): string {
  return `cost-expense-${stageId ?? 'application'}:${costId}`;
}

export function usesClaimRelations(stage: Stage, claim: '본소' | '반소' = '본소'): boolean {
  if (claim === '반소') {
    if (!stage.counter) return false;
    if (stage.useCounterClaimRelations !== undefined) return stage.useCounterClaimRelations;
    return Boolean(stage.counterClaimRelations?.length);
  }
  if (stage.useClaimRelations !== undefined) return stage.useClaimRelations;
  return Boolean(stage.claimRelations?.length);
}

export function inferFirstStagePlaintiffSide(s: Stage, parties: Party[]): PartySide | undefined {
  const applicant = parties.find(party => party.group === '신청인' && s.members[party.id]?.role);
  const opponent = parties.find(party => party.group === '피신청인' && s.members[party.id]?.role);
  if (applicant) return s.members[applicant.id].role === '원고' ? '신청인측' : '피신청인측';
  if (opponent) return s.members[opponent.id].role === '원고' ? '피신청인측' : '신청인측';
  return undefined;
}

export function isApplicantSideParty(p: Party): boolean {
  if (p.side) return p.side === '신청인측';
  return p.group === '신청인';
}

export function sideValueRelation(stage: Stage, applicant: boolean, counter: boolean): ValueRelation {
  if (counter) return stage.counterValueRelation ?? stage.counterValueMode ?? stage.valueMode ?? '합산';
  if (applicant) return stage.applicantValueRelation ?? stage.applicantValueMode ?? stage.valueMode ?? '합산';
  return stage.opponentValueRelation ?? stage.opponentValueMode ?? stage.valueMode ?? '합산';
}

export type CostOwnership = { type: 'individual'; partyId: string } |
  { type: 'shared'; partyIds: string[]; method: '균분' | '안분' | '직접 비율' | undefined };

export function costOwnership(cost: Cost): CostOwnership {
  if (!cost.shared) return { type: 'individual', partyId: cost.payer };
  const method = cost.method === '소가 비율' ? '안분' : cost.method;
  return { type: 'shared', partyIds: cost.ids,
    method: method === '균분' || method === '안분' || method === '직접 비율' ? method : undefined };
}

export function costOwnerIds(cost: Cost): string[] {
  const ownership = costOwnership(cost);
  return (ownership.type === 'individual' ? [ownership.partyId] : ownership.partyIds).filter(Boolean);
}

export function isApplicantCost(cost: Cost, parties: Party[]): boolean {
  if (cost.side) return cost.side === '신청인측';
  const firstOwner = costOwnerIds(cost)[0] || cost.payer;
  const party = parties.find(p => p.id === firstOwner);
  return !party || isApplicantSideParty(party);
}
