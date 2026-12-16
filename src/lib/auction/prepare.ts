import { zones } from './standards';
import { newRules } from './rules';
import type { AuctionCaseV2, AuctionClaimV2, ClaimKindV2 } from '../auction-distribution-v2';

// These amounts are optional. Keep defaults out of the stored evidence.
const zeroAmounts: Partial<Record<ClaimKindV2, string[]>> = {
  mortgage: ['contractInterest', 'delayInterest', 'penalty'],
  housingTenant: ['rentArrears'],
  commercialTenant: ['rentArrears', 'monthlyRent'],
  nationalTax: ['surcharge'],
  localTax: ['surcharge'],
  publicCharge: ['surcharge'],
  wage: [
    'lastThreeMonths',
    'lastThreeYearsRetirement',
    'injuryCompensation',
    'otherWages',
    'delayDamages',
    'subrogatedAmount',
  ],
};

function prepareClaim(claim: AuctionClaimV2) {
  const facts = { ...claim.facts };
  const next = { ...claim, facts };
  for (const key of zeroAmounts[claim.kind] ?? []) {
    if (!facts[key]?.value && facts[key]?.status !== 'notApplicable')
      facts[key] = { value: '0', status: 'verified', source: '빈 금액은 계산 시 0원' };
  }
  if (claim.kind === 'general' || claim.kind === 'provisional') {
    next.claimedCosts ||= '0';
    if (claim.kind !== 'general' || facts.calculateInterest?.value !== 'yes') next.claimedInterest ||= '0';
  }
  if (claim.kind === 'general' || claim.kind === 'wage') next.participationRoute ||= 'demand';
  if (['nationalTax', 'localTax'].includes(claim.kind) && facts.seizureKind?.value === 'none' && !facts.seizureDate?.value)
    facts.seizureDate = { value: '', status: 'notApplicable', source: '교부청구만 선택' };
  return next;
}

export function prepareCaseForReview(data: AuctionCaseV2): AuctionCaseV2 {
  if (data.editor !== 'unified') return data;
  return {
    ...data,
    rules: data.rules ?? newRules(),
    location: data.location.trim() || zones.find(([id]) => id === data.rules?.zone)?.[1] || '',
    otherProceeds: data.otherProceeds || '0',
    enforcementCost: data.enforcementCost || '0',
    creditors: data.creditors.map((c) => ({ ...c, claims: c.claims.map(prepareClaim) })),
  };
}
