import { participation } from '@/lib/auction/participation';
import { resolveRuleDate } from '@/lib/auction/prepare';
import { seizureContext } from '@/lib/auction/seizure';
import { intakeFields, guidedFields, type AuctionCaseV2, type AuctionClaimV2 } from '@/lib/auction-distribution-v2';
import { classifyTax, type Catalog } from '@/lib/auction/standards';
import { wageAmounts } from '@/lib/wage-review';
import { receiptOrder } from '@/lib/unsecured-review';
import { missingFields } from '@/lib/auction-intake';

export const invalidAmount = (value?: string) => !!value && !/^(0|[1-9]\d{0,14})$/.test(value);
export function amountLabel(c: AuctionClaimV2) {
  const f = (key: string) => c.facts[key]?.value;
  if (c.kind === 'wage') {
    const amounts = wageAmounts.slice(0, 4).map(f);
    if (amounts.some(invalidAmount)) return '';
    if (amounts.some(Boolean)) return String(amounts.reduce((n, x) => n + BigInt(x || 0), 0n));
  }
  if (c.kind === 'securityRegistration') {
    const secured = f('securedAmount');
    const claimed = c.claimedPrincipal;
    if (secured && claimed && !invalidAmount(secured) && !invalidAmount(claimed)) {
      const s = BigInt(secured);
      const p = BigInt(claimed);
      if (s > 0n && p > 0n) return String(p < s ? p : s);
    }
    return secured || claimed || '';
  }
  if (c.kind === 'pledgeSubrogation') {
    const subType = f('subType');
    if (subType === 'pledge') {
      const secured = f('securedAmount');
      const maxAmt = f('maximumAmount');
      if (secured && maxAmt && !invalidAmount(secured) && !invalidAmount(maxAmt)) {
        const s = BigInt(secured);
        const m = BigInt(maxAmt);
        if (s > 0n && m > 0n) return String(m < s ? m : s);
      }
      return secured || maxAmt || '';
    }
    if (subType === 'fullSubrogation' || subType === 'partialSubrogation') {
      return f('subrogatedAmount') || '';
    }
    return f('securedAmount') || f('subrogatedAmount') || '';
  }
  if (c.kind === 'publicCharge') {
    const principal = f('chargePrincipal');
    const surcharge = f('surcharge');
    if (invalidAmount(principal) || invalidAmount(surcharge)) return '';
    if (principal || surcharge) {
      return String(BigInt(principal || 0) + BigInt(surcharge || 0));
    }
    return c.claimedPrincipal || '';
  }
  if (c.kind === 'jeonse') {
    const deposit = f('depositAmount');
    const claimed = c.claimedPrincipal;
    if (invalidAmount(deposit) || invalidAmount(claimed)) return '';
    if (deposit && claimed) {
      const d = BigInt(deposit);
      const p = BigInt(claimed);
      if (d > 0n && p > 0n) return String(p < d ? p : d);
    }
    return deposit || claimed || '';
  }
  if (c.kind === 'housingTenant' || c.kind === 'commercialTenant') {
    const base = f('depositAmount');
    const arrears = f('rentArrears');
    const increases = c.events.filter((e) => e.kind === 'depositIncrease').map((e) => e.amount);
    if ([base, arrears, ...increases].some(invalidAmount)) return '';
    if (base) {
      const total = BigInt(base) + increases.reduce((sum, x) => sum + BigInt(x || 0), 0n);
      const net = total - BigInt(arrears || 0);
      return net > 0n ? String(net) : base;
    }
    return c.claimedPrincipal || '';
  }
  return (
    f('depositAmount') ||
    (f('seizedArrears') && f('taxPrincipal')) ||
    f('collectionAmount') ||
    f('securedPrincipal') ||
    f('securedAmount') ||
    f('subrogatedAmount') ||
    f('chargePrincipal') ||
    f('taxPrincipal') ||
    c.claimedPrincipal ||
    f('faceAmount') ||
    ''
  );
}

export function caseGuide(d: AuctionCaseV2, issues: string[]) {
  const labels: string[] = [];
  const need = (label: string, v?: string) => {
    if (!v?.trim()) labels.push(label);
  };
  need('매각대금', d.salePrice);
  need('첫 경매개시결정 등기일', d.firstRegistrationDate);
  need('배당요구 종기', d.demandDeadline);
  need('공유지분 여부', d.coOwned);
  if (d.rules) {
    if (issues.some((x) => x.includes('매각허가결정일'))) need('매각허가결정일', d.rules.approval);
  }
  const claims = d.creditors.flatMap((c) => c.claims);
  if (claims.some((q) => ['housingTenant', 'commercialTenant', 'jeonse'].includes(q.kind))) {
    const hasHousing = claims.some((q) => q.kind === 'housingTenant' || q.kind === 'jeonse');
    const hasCommercial = claims.some((q) => q.kind === 'commercialTenant');
    if (
      !d.buildingType?.trim() ||
      (hasCommercial && d.buildingType !== 'commercial') ||
      (hasHousing && d.buildingType !== 'housing')
    ) {
      labels.push('건물 유형');
    }
    if (claims.some((q) => q.kind.endsWith('Tenant')))
      need('소재지 (보호 지역)', d.location || d.rules?.zone);
  }
  if (d.ownershipTransferDate || d.previousOwnerName || d.rules?.previousAcquired || d.rules?.arrears?.length) {
    need('현재 소유자', d.ownerName);
    need('전 소유자', d.previousOwnerName);
    need('소유권 이전일', d.ownershipTransferDate);
  }
  if (
    claims.some(
      (q) =>
        q.kind === 'mortgage' &&
        q.facts.mortgageType?.value === 'maximum' &&
        q.facts.ownAuction?.value === 'no' &&
        !q.facts.claimFixedDate?.value,
    )
  )
    need('매각대금 지급일', d.salePaymentDate);
  if (
    claims.some(
      (q) =>
        (q.kind === 'general' && q.facts.calculateInterest?.value === 'yes' && q.facts.principalOnly?.value !== 'yes') ||
        (['nationalTax','localTax','publicCharge'].includes(q.kind) && !!q.facts.seizureDate?.value) ||
        (q.kind === 'provisional' && q.facts.paymentProof?.value === 'yes') ||
        (q.kind === 'wage' && Number(q.facts.subrogatedAmount?.value) > 0),
    )
  )
    need('배당기일', d.distributionDate);
  return labels;
}

// Navigation hints only. The distribution review determines participation and whether a report is available.
export function claimGuide(c: AuctionClaimV2, d: AuctionCaseV2, catalog: Catalog) {
  const labels = new Set<string>();
  const need = (label: string, v?: string) => {
    if (!v?.trim()) labels.add(label);
  };
  const defs = intakeFields[c.kind];
  const v = (key: string) => c.facts[key]?.value || '';
  if (
    (c.kind === 'localTax' || c.kind === 'nationalTax') &&
    v('propertyTax') === 'yes' &&
    (c.poolLinks?.length ?? 0) > 1
  ) {
    need('당해세 배분 방식', c.poolTaxMode);
    if (c.poolTaxMode === 'manual') {
      for (const pool of d.distributionPools?.pools ?? []) {
        const link = c.poolLinks?.find(item => item.poolId === pool.id);
        if (link) need((pool.label || '이름 미입력') + ' 당해세 부담액', link.taxShare);
      }
    }
  }
  const requireFacts = (...keys: string[]) => {
    for (const key of keys) {
      const def = defs.find((f) => f.key === key);
      if (def && (c.facts[key]?.status !== 'verified' || !v(key).trim())) labels.add(def.label);
    }
  };
  const seizure=seizureContext(d,c);
  if (seizure.split && ['nationalTax','localTax','publicCharge'].includes(c.kind)) {
    requireFacts('seizedArrears','laterArrears','seizureProof');
    if (seizure.timely && Number(v('laterArrears'))>0) requireFacts('requestedLater');
  }
  const order = receiptOrder(v('registrationDate'), v('registrationReceipt'), d.firstRegistrationDate, v('openingReceipt'));
  if (d.editor === 'unified')
    switch (c.kind) {
      case 'housingTenant':
      case 'commercialTenant': {
        const hasLeaseReg = Boolean(v('leaseRegistrationDate'));
        if (!participation(d,c).earlyLease) need('배당요구일', c.demandDate);
        requireFacts('depositAmount');
        if (hasLeaseReg) {
          requireFacts('leaseExtinguished');
          const deliveryVal = v('deliveryDate');
          const filedVal = v(c.kind === 'housingTenant' ? 'moveInDate' : 'businessApplicationDate');
          if (deliveryVal && filedVal) requireFacts('preservedUntilRegistration');
          else if (deliveryVal || filedVal) {
            requireFacts(c.kind === 'housingTenant' ? 'moveInDate' : 'businessApplicationDate', 'deliveryDate');
          }
        } else {
          requireFacts('deliveryDate', 'possessionMaintained', 'registrationMaintained');
          if (c.kind === 'housingTenant') requireFacts('moveInDate');
          else requireFacts('businessApplicationDate');
        }
        if (c.facts.fixedDate?.status !== 'notApplicable' && !hasLeaseReg) requireFacts('fixedDate');
        if (c.kind === 'housingTenant') requireFacts('priorLease', 'corporate');
        else {
          requireFacts('priorLease');
          if (v('fixedDate')) requireFacts('fixedDateIssuer');
        }
        break;
      }
      case 'nationalTax':
      case 'localTax':
        requireFacts(
          'taxItem',
          'taxpayer',
          'taxScope',
          'securedTax',
          'statutoryDate',
          'taxPrincipal',
          ...(!seizure.split || seizure.timely ? ['collectionRequestDate'] : []),
          ...(seizure.split && seizure.timely ? ['collectionAmount'] : []),
          'seizureKind',
        );
        if (classifyTax(c.kind, v('taxItem'), resolveRuleDate(d).date, catalog) === 'candidate') requireFacts('propertyTax');
        if (Number(v('surcharge')) > 0) requireFacts('surchargeClaimed');
        if (['first', 'join'].includes(v('seizureKind'))) requireFacts('seizureDate');
        break;
      case 'publicCharge':
        requireFacts('agency', 'legalBasis', 'hasPreference', 'dueDate', 'chargePrincipal');
        if (!seizure.split) requireFacts('collectionRequestDate');
        break;
      case 'jeonse':
        if (!participation(d, c).juniorJeonse) need('배당요구일', c.demandDate);
        requireFacts('residential', 'registrationDate', 'depositAmount', 'survivesSale', 'alsoTenant', 'propertyScope');
        break;
      case 'securityRegistration':
        requireFacts('registrationDate', 'isSecurity', 'reportDate', 'securedAmount');
        break;
      case 'pledgeSubrogation':
        requireFacts('parentClaimId', 'subType', 'registrationDate', 'derivativeSeizure');
        if (v('subType') === 'pledge') requireFacts('securedAmount');
        if (v('subType') === 'partialSubrogation') requireFacts('subrogatedAmount', 'priorityAgreement');
        break;
      case 'mortgage': {
        const shared = (c.poolLinks?.length ?? 0) > 1;
        for (const label of missingFields(c, d)) {
          if (!shared || !['설정등기일', '등기 접수번호'].includes(label)) labels.add(label);
        }
        if (shared && c.poolLinks?.some(link => !link.registrationDate)) labels.add('재원별 설정등기일');
        if (v('ownAuction') === 'yes') need('경매신청일', c.auctionApplicationDate);
        else if ((order === 1 || shared && c.poolLinks?.some(link =>
          !!link.registrationDate && link.registrationDate > d.firstRegistrationDate)) && v('demandFiled') !== 'no')
          need('후행 등기 배당요구일', c.demandDate);
        if (v('claimFixedDate')) requireFacts('fixedReason');
        if (v('mortgageType') === 'ordinary' && Number(v('delayInterest')) > 0) requireFacts('annualDelay');
        if (
          v('mortgageType') === 'ordinary' &&
          (Number(v('contractInterest')) > 0 || Number(v('penalty')) > 0)
        )
          requireFacts('interestRegistered');
        break;
      }
      case 'provisional': {
        const converted = v('convertedToExecution') === 'yes';
        requireFacts(
          'registrationDate',
          'faceAmount',
          'ordinaryRight',
          'reported',
          'convertedToExecution',
        );
        if (converted) need('본압류 이전일 (경매신청일)', c.auctionApplicationDate);
        const needsLaterDemand =
          order === 1 &&
          v('demandFiled') !== 'no' &&
          (!converted ||
            (!!c.auctionApplicationDate && !!d.demandDeadline && c.auctionApplicationDate > d.demandDeadline));
        if (needsLaterDemand) need('가압류 배당요구일', c.demandDate);
        if (v('reported') === 'yes') need('실제 신고 원금', c.claimedPrincipal);
        if (v('paymentProof') === 'yes' || v('titleSubmittedDate') || v('titleAttached') === 'yes')
          requireFacts('titleObtainedDate', 'titleSubmittedDate');
        if (v('titleSubmittedDate') && v('titleSubmittedDate') <= d.demandDeadline) requireFacts('titleAttached');
        break;
      }
      case 'general':
        if (c.participationRoute === 'auction') need('경매신청일', c.auctionApplicationDate);
        else {
          need('배당요구일', c.demandDate);
          if (c.demandDate && v('titleObtainedDate') > c.demandDate)
            need('집행권원 보완서류 제출일', c.evidenceSubmittedDate);
        }
        need('신고 원금', c.claimedPrincipal);
        requireFacts('titleType', 'executoryCopy', 'titleObtainedDate', 'ordinaryRight', 'principalOnly', 'limited');
        if (v('principalOnly') !== 'yes' && v('calculateInterest') === 'yes') {
          requireFacts('interestRate', 'interestStart');
        }
        if (v('limited') === 'yes') {
          need('최초 신청액', c.initialRequestedAmount);
          if (v('extension') === 'yes') {
            need('후속 채권계산서 금액', c.laterStatementAmount);
            need('채권계산서 제출일', c.laterStatementDate);
          }
        }
        break;
      case 'wage':
        missingFields(c, d).forEach((label) => labels.add(label));
        if (!wageAmounts.slice(0, 4).some(key => Number(v(key)) > 0)) labels.add('임금채권 원금');
        break;
    }
  if (
    ['mortgage', 'provisional'].includes(c.kind) &&
    v('registrationDate') &&
    v('registrationDate') === d.firstRegistrationDate &&
    v('ownAuction') !== 'yes'
  )
    requireFacts('registrationReceipt', 'openingReceipt');
  if (['jeonse', 'mortgage', 'securityRegistration', 'provisional'].includes(c.kind) && v('registrationDate') && d.creditors.some(owner =>
    owner.claims.some(other => other !== c && ['jeonse', 'mortgage', 'securityRegistration', 'provisional'].includes(other.kind) &&
      other.facts.registrationDate?.value === v('registrationDate')))) requireFacts('registrationReceipt');
  return [...labels];
}

export function badClaimAmounts(c: AuctionClaimV2, unified: boolean) {
  const fields = (unified ? intakeFields : guidedFields)[c.kind];
  const labels = fields.filter((f) => f.type === 'money' && invalidAmount(c.facts[f.key]?.value)).map((f) => f.label);
  if (c.poolLinks?.some(link => invalidAmount(link.taxShare))) labels.push('물건별 당해세 부담액');
  if (
    [
      c.claimedPrincipal,
      c.claimedInterest,
      c.claimedCosts,
      c.initialRequestedAmount,
      c.laterStatementAmount,
      ...c.events.map((e) => e.amount),
    ].some(invalidAmount)
  )
    labels.push('금액');
  return labels;
}

export function copyTaxFields(claims: AuctionClaimV2[], source: AuctionClaimV2) {
  let copied = 0;
  const updated = claims.map((q) => {
    if (q.id === source.id || !['nationalTax', 'localTax'].includes(q.kind)) return q;
    const facts = { ...q.facts };
    for (const key of ['taxpayer', 'collectionRequestDate']) {
      if (key === 'collectionRequestDate' && facts.seizureDate?.value) continue;
      const from = source.facts[key];
      if (from?.status === 'verified' && from.value.trim() && !facts[key]?.value && facts[key]?.status !== 'notApplicable') {
        facts[key] = { ...from };
        copied++;
      }
    }
    return { ...q, facts };
  });
  return { claims: updated, copied };
}

export function claimPosition(creditor: AuctionCaseV2['creditors'][number], key: string) {
  return creditor.claims.findIndex((q) => JSON.stringify([creditor.id, q.id]) === key);
}
