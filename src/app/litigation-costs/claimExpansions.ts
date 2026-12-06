import { isApplicantSideParty, type ClaimExpansion, type Cost, type Party, type Rule, type Stage } from './caseInput';

export function expansionParties(stage: Stage, parties: Party[], claim: ClaimExpansion['claim']) {
  if (!stage.mainValueTarget || claim === '반소' && !stage.counter) return [];
  const mainPlaintiffIsApplicant = stage.mainValueTarget === '신청인측';
  return parties.filter(party => stage.members?.[party.id] &&
    isApplicantSideParty(party) === (claim === '본소' ? mainPlaintiffIsApplicant : !mainPlaintiffIsApplicant) &&
    (claim !== '반소' || !stage.partialCounter || stage.partialCounter.counterPlaintiffIds.includes(party.id)));
}

export function expansionAmount(value: string): bigint | null {
  return /^\d{1,16}$/.test(value) ? BigInt(value) : null;
}

export function expansionIncrease(expansion: ClaimExpansion): bigint | null {
  const before = expansionAmount(expansion.before), after = expansionAmount(expansion.after);
  return before !== null && after !== null && after > before ? after - before : null;
}

export function claimExpansionIncreaseTotal(stage: Stage, claim: ClaimExpansion['claim']): bigint | null {
  let total = 0n;
  for (const expansion of stage.claimExpansions || []) {
    if (expansion.claim !== claim) continue;
    const increase = expansionIncrease(expansion);
    if (increase === null) return null;
    total += increase;
  }
  return total;
}

export function expansionFeeClaims(cost: Cost, stage: Stage): ClaimExpansion['claim'][] {
  return [...new Set((stage.claimExpansions || []).filter(expansion =>
    (!cost.claim || cost.claim === '공통' || cost.claim === expansion.claim) &&
    (expansion.claim !== '반소' || !cost.appealPart || cost.appealPart === '공통')).map(expansion => expansion.claim))];
}

export const expansionClaimKey = (claim: ClaimExpansion['claim']) => claim === '본소' ? 'main' : 'counter';

export function isExpansionStampOrder(stage: Stage, rule: Rule): boolean {
  const targets = rule.targetCostIds;
  if (rule.scope !== '선택 비용' || rule.appealPart || rule.targetStageIds?.length !== 1 ||
      rule.targetStageIds[0] !== stage.id || !targets?.length) return false;
  return targets.every(id => stage.costs.some(cost => cost.id === id && cost.stampEntry === 'expansion' &&
    (rule.claim === cost.claim || rule.claim === '본소와 반소' || !stage.counter && !rule.claim)));
}
