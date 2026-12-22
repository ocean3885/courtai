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
  if (claim.kind === 'general' && facts.principalOnly?.value !== 'yes') {
    const hasPositiveDigits = (raw: string) => /^\d{1,15}$/.test(raw) && BigInt(raw) > 0n;
    const interestRaw = next.claimedInterest?.trim() || '0';
    const costsRaw = next.claimedCosts?.trim() || '0';
    if (
      (hasPositiveDigits(interestRaw) || facts.calculateInterest?.value === 'yes') &&
      !facts.interestAllowed?.value &&
      facts.interestAllowed?.status !== 'notApplicable'
    ) {
      facts.interestAllowed = { value: 'yes', status: 'verified', source: '미입력 시 이자 포함 기본 적용' };
    }
    if (
      hasPositiveDigits(costsRaw) &&
      !facts.costAllowed?.value &&
      facts.costAllowed?.status !== 'notApplicable'
    ) {
      facts.costAllowed = { value: 'yes', status: 'verified', source: '미입력 시 비용 포함 기본 적용' };
    }
  }
  if (claim.kind === 'general' || claim.kind === 'wage') next.participationRoute ||= 'demand';
  if (['nationalTax', 'localTax'].includes(claim.kind)) {
    if (facts.seizureKind?.value === 'none' && !facts.seizureDate?.value) {
      facts.seizureDate = { value: '', status: 'notApplicable', source: '교부청구만 선택' };
    }
    const surchargeRaw = facts.surcharge?.value?.trim() || '0';
    const principalRaw = facts.taxPrincipal?.value?.trim() || '';
    const isValidDigits = (raw: string) => /^\d{1,15}$/.test(raw);
    if (
      isValidDigits(surchargeRaw) &&
      BigInt(surchargeRaw) > 0n &&
      !facts.surchargeClaimed?.value &&
      facts.surchargeClaimed?.status !== 'notApplicable'
    ) {
      facts.surchargeClaimed = { value: 'yes', status: 'verified', source: '미입력 시 가산금 포함 기본 적용' };
    }
    if (
      facts.collectionRequestDate?.value &&
      !facts.collectionAmount?.value &&
      facts.collectionAmount?.status !== 'notApplicable' &&
      !facts.seizedArrears?.value &&
      isValidDigits(principalRaw) &&
      isValidDigits(surchargeRaw)
    ) {
      const includeSurcharge = facts.surchargeClaimed?.value !== 'no';
      const total = BigInt(principalRaw) + (includeSurcharge ? BigInt(surchargeRaw) : 0n);
      facts.collectionAmount = {
        value: String(total),
        status: 'verified',
        source: '미입력 시 본세+가산금 자동 적용',
      };
    }
  }
  return next;
}

export type RuleDateResolution = {
  date: string;
  source:
    | 'manual'
    | 'distributionDate'
    | 'salePaymentDate'
    | 'approval'
    | 'demandDeadline'
    | 'firstRegistrationDate'
    | 'none';
  label: string;
};

export function resolveRuleDate(data: AuctionCaseV2): RuleDateResolution {
  const candidates: Array<[RuleDateResolution['source'], string | undefined, string]> = [
    ['manual', data.rules?.date, '직접 지정'],
    ['distributionDate', data.distributionDate, '배당기일 자동'],
    ['salePaymentDate', data.salePaymentDate, '매각대금 지급일 자동'],
    ['approval', data.rules?.approval, '매각허가결정일 자동'],
    ['demandDeadline', data.demandDeadline, '배당요구 종기 자동'],
    ['firstRegistrationDate', data.firstRegistrationDate, '개시결정 등기일 자동'],
  ];
  for (const [source, raw, label] of candidates) {
    const date = raw?.trim() || '';
    if (date) return { date, source, label };
  }
  return { date: '', source: 'none', label: '미입력' };
}

export function prepareCaseForReview(data: AuctionCaseV2): AuctionCaseV2 {
  if (data.editor !== 'unified') return data;
  const baseRules = data.rules ?? newRules();
  const resolved = resolveRuleDate(data);
  const rules = {
    ...baseRules,
    date: resolved.date,
    source: baseRules.source?.trim() || (resolved.date ? '자동 기준일 적용' : ''),
  };
  return {
    ...data,
    rules,
    location: data.location.trim() || zones.find(([id]) => id === rules.zone)?.[1] || '',
    otherProceeds: data.otherProceeds || '0',
    enforcementCost: data.enforcementCost || '0',
    creditors: data.creditors.map((c) => ({ ...c, claims: c.claims.map(prepareClaim) })),
  };
}
