import { appealClaimValue, isReviewBurdenMode, reviewBurdenClaim, reviewScopeKeys, reviewTerms } from './appealValues';
import { availableFeeParties, hasCounterAppeal, isNewAppealCounter } from './appealCounter';
import { isApplicantSideParty, type AppealValues, type Cost, type Party, type Stage } from './caseInput';
import { bindStampScope, isTotalStamp, syncTotalStampOwners, type StampScope } from './stampCosts';

export function patchCaseStage(stages: Stage[], id: string, patch: Partial<Stage>): Stage[] {
  return stages.map(stage => {
    if (stage.id !== id) return stage;
    const next = { ...stage, ...patch };
    if (reviewBurdenClaim(stage) === reviewBurdenClaim(next)) return next;
    return { ...next, rules: (next.rules || []).map(rule => isReviewBurdenMode(rule.mode)
      ? { ...rule, claim: reviewBurdenClaim(next) } : rule) };
  });
}

export function createStageCost(stage: Stage, parties: Party[], side: 'applicant' | 'opponent', kind: string,
  id: string, scope?: StampScope): Cost {
  const people = parties.filter(party => stage.members[party.id] &&
    isApplicantSideParty(party) === (side === 'applicant') &&
    (!scope || scope.ownerIds.includes(party.id)));
  const claim = kind === '변호사보수' && isNewAppealCounter(stage) ? '공통' : undefined;
  const candidates = kind === '변호사보수' ? availableFeeParties(stage, people, claim) : people;
  const payer = candidates.length === 1 ? candidates[0].id : '';
  const method = kind === '변호사보수' || kind === '인지대' ? '안분' : '균분';
  const cost: Cost = { id, payer, side: side === 'applicant' ? '신청인측' : '피신청인측', kind,
    paid: '', refund: '0', shared: false, ids: payer ? [payer] : [],
    method, evidence: '', title: '', ...(claim && { claim }) };
  return scope ? bindStampScope(cost, scope) : cost;
}

export function changeAppealValues(stage: Stage, appealValues: AppealValues, parties: Party[]): Partial<Stage> {
  const { values } = reviewScopeKeys(stage);
  const { appellant, respondent } = reviewTerms(stage);
  const main = appealClaimValue(appealValues.main);
  const counterClaim = hasCounterAppeal(stage) ? appealValues.counter : undefined;
  const counter = appealClaimValue(counterClaim);
  const storedValues = stage.counter && !hasCounterAppeal(stage)
    ? { ...appealValues, counter: appealValues.counter || stage[values]?.counter } : appealValues;
  const appellantIds = new Set([appealValues.main, counterClaim].filter(Boolean)
    .flatMap(claim => [...claim!.plaintiff.partyIds, ...claim!.defendant.partyIds]));
  const partyById = new Map(parties.map(party => [party.id, party]));
  const appellantSides = new Set([...appellantIds].flatMap(id => {
    const party = partyById.get(id);
    return party ? [isApplicantSideParty(party)] : [];
  }));
  const members = Object.fromEntries(Object.entries(stage.members).map(([id, value]) => {
    const party = partyById.get(id);
    const opposite = party && appellantSides.has(!isApplicantSideParty(party));
    const role = appellantIds.has(id) ? opposite ? `${appellant} 겸 ${respondent}` : appellant : opposite ? respondent : '';
    return [id, { ...value, role }];
  }));
  const nextStage = { ...stage, [values]: storedValues, members };
  return { [values]: storedValues, members, appellantSelection: undefined,
    costs: stage.costs.map(cost => isTotalStamp(cost) ? syncTotalStampOwners(cost, nextStage, parties) : cost),
    ...(main === null ? {} : { value: String(main) }),
    ...(stage.counter && counter !== null ? { counterValue: String(counter) } : {}) };
}

// Fees and stamps have specific representation and filing constraints. Add them through their own editors.
export function copyExpenseSettings(source: Cost, id: string): Cost | undefined {
  if (source.kind !== '기타 비용' && source.kind !== '송달료') return;
  const { kind, title, payer, side, shared, ids, method, ownerWeights, opponentMethod,
    claim, claimSplit, appealPart, appealSplit, ruleId, mainRuleId, counterRuleId } = source;
  return { id, kind, title, payer, side, shared, ids: [...ids], method,
    ownerWeights: ownerWeights && { ...ownerWeights }, opponentMethod, claim, claimSplit,
    appealPart, appealSplit, ruleId, mainRuleId, counterRuleId, paid: '', refund: '0', evidence: '' };
}
