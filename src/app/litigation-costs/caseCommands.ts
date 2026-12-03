import { appealClaimValue } from './appealValues';
import { costOwnerIds, isApplicantSideParty, usesClaimRelations, type AppealValues, type Cost, type Party, type Stage } from './caseInput';
import { bindStampScope, syncTotalStampOwners, type StampScope } from './stampCosts';

export function patchCaseStage(stages: Stage[], id: string, patch: Partial<Stage>): Stage[] {
  return stages.map(stage => stage.id === id ? { ...stage, ...patch } : stage);
}

export function createStageCost(stage: Stage, parties: Party[], side: 'applicant' | 'opponent', kind: string,
  id: string, scope?: StampScope): Cost {
  const assigned = new Set(stage.costs.filter(cost => cost.kind === '변호사보수').flatMap(costOwnerIds));
  const candidates = parties.filter(party => stage.members[party.id] &&
    isApplicantSideParty(party) === (side === 'applicant') &&
    (kind !== '변호사보수' || !assigned.has(party.id)) && (!scope || scope.ownerIds.includes(party.id)));
  const payer = candidates.length === 1 ? candidates[0].id : '';
  const method = kind === '변호사보수' || kind === '인지대'
    ? usesClaimRelations(stage) ? '직접 비율' : '안분'
    : '균분';
  const cost: Cost = { id, payer, side: side === 'applicant' ? '신청인측' : '피신청인측', kind,
    paid: '', refund: '0', shared: false, ids: payer ? [payer] : [],
    method, evidence: '', title: '' };
  return scope ? bindStampScope(cost, scope) : cost;
}

export function changeAppealValues(stage: Stage, appealValues: AppealValues, parties: Party[]): Partial<Stage> {
  const main = appealClaimValue(appealValues.main);
  const counter = appealClaimValue(appealValues.counter);
  const appellantIds = new Set([appealValues.main, appealValues.counter].filter(Boolean)
    .flatMap(claim => [...claim!.plaintiff.partyIds, ...claim!.defendant.partyIds]));
  const partyById = new Map(parties.map(party => [party.id, party]));
  const appellantSides = new Set([...appellantIds].flatMap(id => {
    const party = partyById.get(id);
    return party ? [isApplicantSideParty(party)] : [];
  }));
  const members = Object.fromEntries(Object.entries(stage.members).map(([id, value]) => {
    const party = partyById.get(id);
    const opposite = party && appellantSides.has(!isApplicantSideParty(party));
    const role = appellantIds.has(id) ? opposite ? '항소인 겸 피항소인' : '항소인' : opposite ? '피항소인' : '';
    return [id, { ...value, role }];
  }));
  return { appealValues, members, appellantSelection: undefined,
    costs: stage.costs.map(cost => cost.stampEntry === 'appeal-total'
      ? syncTotalStampOwners(cost, { ...stage, appealValues, members }, parties) : cost),
    ...(main === null ? {} : { value: String(main) }),
    ...(stage.counter && counter !== null ? { counterValue: String(counter) } : {}) };
}
