import { classifyTax, newRules } from '@/lib/auction/rules';
import { baseline, zones, type Catalog } from '@/lib/auction/standards';
import {
  claimFields,
  guidedFields,
  intakeFields,
  type AuctionCaseV2,
  type AuctionClaimV2,
  type ClaimKindV2,
  type Fact,
  type FactStatus,
} from '@/lib/auction-distribution-v2';

export const supportedClaimKinds: readonly ClaimKindV2[] = [
  'mortgage',
  'housingTenant',
  'commercialTenant',
  'nationalTax',
  'localTax',
  'provisional',
  'general',
  'wage',
  'jeonse',
  'publicCharge',
];

export function verifiedFact(value: string, existing?: Fact): Fact {
  return {
    value,
    status: value.trim() ? 'verified' : 'unknown',
    source: existing?.source ?? '',
  };
}

function clampDateToDistribution(date: string, distributionDate: string): string {
  if (!date) return '';
  if (distributionDate && date > distributionDate) return distributionDate;
  return date;
}

function normalizeClaim(claim: AuctionClaimV2, data: AuctionCaseV2, catalog: Catalog): AuctionClaimV2 {
  const facts: Record<string, Fact> = {};
  for (const [k, f] of Object.entries(claim.facts)) {
    facts[k] = f.value.trim() && f.status === 'unknown' ? { ...f, status: 'verified' } : { ...f };
  }

  const next: AuctionClaimV2 = {
    ...claim,
    facts,
    events: claim.events.map((e) => ({ ...e })),
  };

  const schema = (data.editor === 'unified' ? intakeFields : data.editor === 'live' ? claimFields : guidedFields)[next.kind];
  const allowedKeys = new Set(schema.map((f) => f.key));

  const setIfEmpty = (key: string, value: string, status: FactStatus = 'verified') => {
    if (!allowedKeys.has(key)) return;
    const existing = facts[key];
    if (existing?.value.trim() || existing?.status === 'notApplicable') return;
    facts[key] = { value, status, source: existing?.source ?? '' };
  };

  const setMoneyZero = (key: string) => setIfEmpty(key, '0', 'verified');

  const setNotApplicableIfEmpty = (key: string) => {
    if (!allowedKeys.has(key)) return;
    const existing = facts[key];
    if (existing?.value.trim() || existing?.status === 'notApplicable') return;
    facts[key] = { value: '', status: 'notApplicable', source: existing?.source ?? '' };
  };

  const fVal = (key: string) => (facts[key]?.status === 'notApplicable' ? '' : facts[key]?.value.trim() || '');
  const fallbackDate = data.demandDeadline || data.distributionDate || data.firstRegistrationDate;
  const clampedFallback = clampDateToDistribution(fallbackDate, data.distributionDate);

  switch (next.kind) {
    case 'mortgage': {
      setIfEmpty('mortgageType', 'maximum');
      setIfEmpty('extinguished', 'yes');
      setIfEmpty('ownAuction', 'no');
      setIfEmpty('partialTransfer', 'no');
      setIfEmpty('statementFiled', 'yes');
      setMoneyZero('contractInterest');
      setMoneyZero('delayInterest');
      setMoneyZero('penalty');
      if (!next.laterStatementDate && fVal('statementFiled') === 'yes' && clampedFallback) {
        next.laterStatementDate = clampedFallback;
      }
      if (!next.amountAsOf && data.distributionDate) {
        next.amountAsOf = data.distributionDate;
      }
      const regDate = fVal('registrationDate');
      if (
        fVal('ownAuction') === 'no' &&
        next.demandDate &&
        regDate &&
        data.firstRegistrationDate &&
        regDate >= data.firstRegistrationDate
      ) {
        setIfEmpty('demandFiled', 'yes');
      }
      if (fVal('ownAuction') === 'yes') {
        setIfEmpty('scope', 'both');
        const securedPrincipal = fVal('securedPrincipal');
        if (securedPrincipal) setIfEmpty('requestedPrincipal', securedPrincipal);
        if (Number(fVal('penalty')) > 0) setIfEmpty('penaltyClaimed', 'yes');
      }
      break;
    }

    case 'housingTenant':
    case 'commercialTenant': {
      setMoneyZero('rentArrears');
      if (next.kind === 'commercialTenant') setMoneyZero('monthlyRent');
      setIfEmpty('possessionMaintained', 'yes');
      setIfEmpty('registrationMaintained', 'yes');
      if (next.kind === 'housingTenant') {
        setIfEmpty('priorLease', 'no');
        setIfEmpty('corporate', 'no');
      }
      setNotApplicableIfEmpty('leaseRegistrationDate');
      setNotApplicableIfEmpty('fixedDate');
      if (next.kind === 'commercialTenant' && fVal('fixedDate')) {
        setIfEmpty('fixedDateIssuer', '관할 세무서');
      }
      if (!next.participationRoute && next.demandDate) {
        next.participationRoute = 'demand';
      }
      break;
    }

    case 'nationalTax':
    case 'localTax': {
      setMoneyZero('surcharge');
      const surcharge = BigInt(fVal('surcharge') || '0');
      if (surcharge > 0n) setIfEmpty('surchargeClaimed', 'yes');
      setIfEmpty('seizureKind', fVal('seizureDate') ? 'first' : 'none');
      if (fVal('seizureKind') === 'none' && !fVal('seizureDate') && allowedKeys.has('seizureDate')) {
        facts.seizureDate = { value: '', status: 'notApplicable', source: facts.seizureDate?.source ?? '' };
      }
      setIfEmpty('taxpayer', data.ownerName.trim() || data.debtorName.trim() || '소유자');
      setIfEmpty('taxScope', data.ownershipTransferDate ? 'changed' : 'current');
      setIfEmpty('securedTax', 'no');
      const rulesDate = data.rules?.date || data.distributionDate || data.demandDeadline || data.firstRegistrationDate;
      const item = fVal('taxItem');
      if (item) {
        const cls = classifyTax(next.kind, item, rulesDate, catalog);
        if (cls === 'ordinary') setIfEmpty('propertyTax', 'no');
        else if (cls === 'candidate') setIfEmpty('propertyTax', 'yes');
      }
      const taxPrincipal = fVal('taxPrincipal');
      if (taxPrincipal) {
        const computedTotal = String(BigInt(taxPrincipal) + surcharge);
        setIfEmpty('collectionAmount', computedTotal);
      }
      if (!next.participationRoute && fVal('collectionRequestDate')) {
        next.participationRoute = 'demand';
      }
      break;
    }

    case 'provisional': {
      setIfEmpty('ordinaryRight', 'yes');
      setIfEmpty('ordinaryDebt', 'yes');
      setIfEmpty('underlyingRight', '금전채권');
      setIfEmpty('convertedToExecution', 'no');
      setIfEmpty('reported', 'yes');
      const faceAmount = fVal('faceAmount');
      if (!next.claimedPrincipal && faceAmount) next.claimedPrincipal = faceAmount;
      if (!next.claimedInterest) next.claimedInterest = '0';
      if (!next.claimedCosts) next.claimedCosts = '0';
      setIfEmpty('paymentProof', 'no');
      if (fVal('paymentProof') === 'yes') {
        const proofDate = clampedFallback;
        if (proofDate) {
          setIfEmpty('titleObtainedDate', proofDate);
          setIfEmpty('titleSubmittedDate', proofDate);
        }
        if (
          fVal('titleSubmittedDate') &&
          data.demandDeadline &&
          fVal('titleSubmittedDate') <= data.demandDeadline
        ) {
          setIfEmpty('titleAttached', 'yes');
        }
        setIfEmpty('depositStatus', 'no');
      } else {
        setIfEmpty('depositStatus', 'yes');
      }
      const regDate = fVal('registrationDate');
      if (
        next.demandDate &&
        regDate &&
        data.firstRegistrationDate &&
        regDate >= data.firstRegistrationDate
      ) {
        setIfEmpty('demandFiled', 'yes');
      }
      break;
    }

    case 'general': {
      if (!next.participationRoute) {
        next.participationRoute = next.auctionApplicationDate ? 'auction' : 'demand';
      }
      setIfEmpty('titleType', '집행력 있는 정본');
      setIfEmpty('executoryCopy', 'yes');
      setIfEmpty('ordinaryRight', 'yes');
      const reqDate = next.demandDate || next.auctionApplicationDate || clampedFallback;
      if (reqDate) setIfEmpty('titleObtainedDate', reqDate);
      if (!next.claimedInterest) next.claimedInterest = '0';
      if (!next.claimedCosts) next.claimedCosts = '0';
      setIfEmpty('calculateInterest', 'no');
      setIfEmpty('limited', 'no');
      const calcInterest = fVal('calculateInterest') === 'yes';
      const hasInterest = next.claimedInterest !== '0' || calcInterest;
      const hasCosts = next.claimedCosts !== '0';
      setIfEmpty('principalOnly', !hasInterest && !hasCosts ? 'yes' : 'no');
      setIfEmpty('interestAllowed', hasInterest ? 'yes' : 'no');
      setIfEmpty('costAllowed', hasCosts ? 'yes' : 'no');
      break;
    }

    case 'wage': {
      if (!next.participationRoute) next.participationRoute = 'demand';
      setMoneyZero('lastThreeMonths');
      setMoneyZero('lastThreeYearsRetirement');
      setMoneyZero('injuryCompensation');
      setMoneyZero('otherWages');
      setMoneyZero('delayDamages');
      setMoneyZero('subrogatedAmount');
      setIfEmpty('employerName', data.ownerName.trim() || data.debtorName.trim() || '소유자');
      setIfEmpty('employerProperty', 'yes');
      setIfEmpty('workerProof', 'yes');
      setIfEmpty('employerConfirmed', 'yes');
      setIfEmpty('wageEvidence', 'yes');
      if (!next.evidenceType) next.evidenceType = '체불임금 확인서';
      if (!next.evidenceSubmittedDate) {
        const subDate = clampDateToDistribution(next.demandDate || fallbackDate, data.distributionDate);
        if (subDate) next.evidenceSubmittedDate = subDate;
      }
      if (BigInt(fVal('subrogatedAmount') || '0') > 0n) {
        setIfEmpty('subrogatedBy', '근로복지공단');
        setIfEmpty('agencyProof', 'yes');
        const payDate = data.distributionDate || next.demandDate || data.demandDeadline;
        if (payDate) setIfEmpty('paymentDate', payDate);
      }
      if (BigInt(fVal('delayDamages') || '0') > 0n) {
        setIfEmpty('delayTitle', 'no');
      }
      break;
    }

    case 'jeonse': {
      setIfEmpty('residential', data.buildingType === 'housing' ? 'yes' : 'no');
      setIfEmpty('survivesSale', 'no');
      setIfEmpty('alsoTenant', 'no');
      if (!next.participationRoute && next.demandDate) next.participationRoute = 'demand';
      break;
    }

    case 'publicCharge': {
      setIfEmpty('hasPreference', 'yes');
      setMoneyZero('surcharge');
      setNotApplicableIfEmpty('seizureDate');
      if (!next.participationRoute && fVal('collectionRequestDate')) next.participationRoute = 'demand';
      break;
    }

    default:
      break;
  }

  return next;
}

export function prepareCaseForReview(data: AuctionCaseV2, catalog: Catalog = baseline): AuctionCaseV2 {
  const baseRules = data.rules ?? (data.editor === 'unified' ? newRules() : undefined);
  const autoDate = baseRules?.date || data.distributionDate || data.demandDeadline || data.firstRegistrationDate;
  const zoneLabel = baseRules?.zone ? (zones.find(([id]) => id === baseRules.zone)?.[1] ?? baseRules.zone) : '';
  const normalizedBase: AuctionCaseV2 = {
    ...data,
    location: data.location.trim() ? data.location : zoneLabel,
    otherProceeds: data.otherProceeds || '0',
    enforcementCost: data.enforcementCost || '0',
    coOwned: data.coOwned || 'no',
    rules: baseRules
      ? {
          ...baseRules,
          date: autoDate,
          source: baseRules.source.trim() ? baseRules.source : '배당 길라잡이 기준표',
        }
      : undefined,
  };

  return {
    ...normalizedBase,
    creditors: data.creditors.map((creditor) => ({
      ...creditor,
      claims: creditor.claims.map((claim) => normalizeClaim(claim, normalizedBase, catalog)),
    })),
  };
}
