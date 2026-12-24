import { apportionWon } from '../apportion-won';
import {
  allocateJointByOwner,
  apportionByWeights,
  apportionCapped,
  orderJointMortgages,
  resolvePoolOwnerType,
  scalePartsToAmount,
  type JointAllocationBasis,
} from './multi-pool';
import { resolvePoolFunds, sumPoolAmounts } from './pool-funds';
import { participation } from './participation';
import { evaluateSurplusShares } from './surplus';
import { findParentMortgage, linkedDerivatives, derivativeKindLabel, type DerivativeKind } from './derivative';
import { verifyDistribution } from './integrity';
import { seizureContext, reviewSeizure } from './seizure';
import { monthlyRentMultiplier } from './standards/commercial';
import { firstDate, smallTenantCap, baseline, catalogLabel, taxEntry, type Catalog } from './standards';
import { classifyTax, limits, region, previousTaxLimit } from './rules';
import { settle } from './settle';
import { allocateRanks, formatWon } from '../auction-distribution';
import { reviewClaimRows, distributionFund, type ClaimRow } from './claims';
import { minimum as min } from '../unsecured-review';
import { intakeFields, usesClaimReview, guidedFields as claimFields, claimKinds, validateGuidedCase as validateAuctionCaseV2, type AuctionCaseV2, type AuctionClaimV2, type PoolOwnerType } from '../auction-distribution-v2';
import { rankAndAllocate, type Comparison, type Part, type PartKind } from './priority';

type Review = {
  key: string; creditorIndex: number; name: string; title: string; issues: string[]; reasons: string[];
  entry: ReturnType<typeof participation>; excluded: boolean; reported: bigint; admitted: bigint;
};
type Tenant = {
  review: Review;
  small: bigint;
  net: bigint;
  fixed: string;
  effective: string;
  house: boolean;
  converted: bigint;
  increases: { date: string; amount: bigint }[];
  eligibleDate?: string;
  priorityFromLeaseReg?: boolean;
};
type PendingDerivative = { review: Review; parentKey: string; subType: DerivativeKind; cap?: bigint };
const money = (s?: string) => BigInt(s || 0);

function nextDay(date: string) {
  if (!date) return '';
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0,10);
}

function add(parts: Part[], review: Review, kind: PartKind, label: string, date: string, claim: bigint, receipt = '', extra: Partial<Part> = {}) {
  if (claim <= 0n) { review.issues.push('배당 대상 금액을 확인하세요.'); return; }
  review.admitted += claim;
  parts.push({ name: review.name, kind, label, date, receipt, claim, priority: 0, paid: 0n, unpaid: claim, claimKey: review.key, ...extra });
}



function addReviewedClaim(data:AuctionCaseV2,row:ClaimRow,review:Review,parts:Part[]){
  const {claim}=row;
  review.reported=money(claim.claimedPrincipal)+money(claim.claimedInterest)+money(claim.claimedCosts);
  if (data.distributionDate && [claim.laterStatementDate,claim.amountAsOf,claim.evidenceSubmittedDate].some(d=>d>data.distributionDate))
    review.issues.push('배당기일 이후의 자료가 있습니다.');
  review.excluded=row.parts.every(p=>p.status==='excluded');
  for(const slice of row.parts){
    if(slice.status==='excluded'){review.reasons.push('제외 · '+slice.reason);continue;}
    if(slice.status==='review'||slice.settlement==='review'||slice.amount===undefined){
      review.issues.push(slice.reason||'참가 요건 및 지급 증빙 확인 필요');continue;
    }
    if(!slice.amount)continue;
    if(slice.surplusOnly&&data.creditors.some(c=>c.claims.some(q=>q!==claim))){
      review.issues.push('최고액 초과분 잉여금 충당과 다른 채권이 경합합니다.');continue;
    }
    const kind:PartKind=slice.kind==='secured'?'mortgage':slice.kind==='attachment'?'provisional':
      slice.kind==='wageTop'?'firstWage':slice.kind==='wageOther'?'wage':'general';
    const label=slice.kind==='excess'?'최고액 초과분':kind==='mortgage'?'담보권':kind==='provisional'?'가압류':
      kind==='firstWage'?'최우선 임금':kind==='wage'?'일반 임금':'일반채권';
    // Optional filings must not change rank dates or the tie-break for leftover won.
    const date=slice.rankDate || (review.entry.optional ? '' : claim.demandDate);
    if((kind==='mortgage'||kind==='provisional')&&!slice.rankDate){review.issues.push('등기일 확인 필요');continue;}
    review.reasons.push([label,slice.reason,slice.settlement==='deposit'?'공탁':'지급'].filter(Boolean).join(' · '));
    const last=parts.at(-1);
    if(kind==='general'&&last?.kind==='general'&&last.claimKey===review.key&&last.settlement===slice.settlement){
      last.claim+=slice.amount;last.unpaid+=slice.amount;review.admitted+=slice.amount;continue;
    }
    add(parts,review,kind,label,date,slice.amount,claim.facts.registrationReceipt?.value||'',
      {settlement:slice.settlement,...(kind==='firstWage'&&row.wage?.agency?{agency:row.wage.agency,agencyName:row.wage.agencyName}:{})});
  }
  if (!review.excluded && !review.admitted && !review.issues.length) review.issues.push('인정 채권액을 확인하세요.');
  if (row.wage) review.reported=(row.wage.principal||0n)+(row.wage.delay||0n);
  if (row.unsecured?.total)review.reported=row.unsecured.total;
}

function examine(
  data: AuctionCaseV2,
  claim: AuctionClaimV2,
  review: Review,
  parts: Part[],
  tenants: Tenant[],
  catalog: Catalog,
  pendingDerivatives: PendingDerivative[] = [],
) {
  const { issues, reasons } = review;
  const { firstRegistrationDate: first, demandDeadline: deadline } = data;
  const { kind, facts, auctionApplicationDate, demandDate } = claim;
  const tax = kind === 'nationalTax' || kind === 'localTax';
  const publicDebt = tax || kind === 'publicCharge';
  const tenant = kind === 'housingTenant' || kind === 'commercialTenant';
  const advanced = data.rules;
  if (advanced && data.editor === 'unified' && kind === 'pledgeSubrogation') {
    const factReq = (key: string, required = true) => {
      const entry = facts[key];
      if (entry?.status === 'verified' && entry.value.trim()) return entry.value.trim();
      if (required || entry?.value) {
        const label = intakeFields.pledgeSubrogation.find((f) => f.key === key)?.label || key;
        issues.push(label + ' 입력 및 확인 필요');
      }
      return '';
    };
    if (!first || !deadline || first > deadline) issues.push('사건의 개시결정 등기일과 배당요구 종기를 확인하세요.');
    if (claim.events.length) issues.push('시점별 금액 변동이 있는 권리는 별도 검토가 필요합니다.');
    const parentRef = factReq('parentClaimId');
    const parent = findParentMortgage(data, parentRef);
    if (!parent) {
      issues.push('연결된 원 저당권·근저당권을 선택하세요.');
    } else {
      if (linkedDerivatives(data, parent.creditor.id, parent.claim.id).length > 1) {
        issues.push('동일 담보권에 복수의 질권·대위권이 경합합니다. 개별 검토가 필요합니다.');
      }
      if (parent.claim.facts.partialTransfer?.value !== 'yes') {
        issues.push('연결된 원 담보권의 일부 이전·질권 부기등기 여부를 예로 확인하세요.');
      }
    }
    const subType = factReq('subType');
    if (subType && !['pledge', 'fullSubrogation', 'partialSubrogation'].includes(subType)) {
      issues.push('질권·전부대위·일부대위 유형을 선택하세요.');
    }
    const regDate = factReq('registrationDate');
    if (parent?.claim.facts.registrationDate?.value && regDate && regDate < parent.claim.facts.registrationDate.value) {
      issues.push('질권·대위 등기일이 원 담보권 설정일보다 앞섭니다.');
    }
    if (regDate && data.distributionDate && regDate > data.distributionDate) {
      issues.push('배당기일 이후 등기된 질권·대위권입니다.');
    }
    const seizure = factReq('derivativeSeizure');
    if (seizure === 'yes') {
      issues.push('질권·대위권에 압류·가압류 경합이 있어 공탁 및 수령자 별도 검토가 필요합니다.');
    } else if (seizure && seizure !== 'no') {
      issues.push('질권·대위권의 압류·가압류 경합 여부를 확인하세요.');
    }
    let cap: bigint | undefined;
    if (subType === 'pledge') {
      const secured = money(factReq('securedAmount'));
      if (secured <= 0n) issues.push('질권 피담보채권액을 입력하세요.');
      const maxAmt = money(factReq('maximumAmount', false));
      cap = maxAmt > 0n ? min(secured, maxAmt) : secured;
      review.reported = cap;
      if (cap > 0n) reasons.push('근저당권부 질권 · 한도 ' + formatWon(cap) + ' 우선 수령');
    } else if (subType === 'fullSubrogation') {
      const subDate = factReq('subrogatedDate', false);
      if (subDate && data.distributionDate && subDate > data.distributionDate) {
        issues.push('배당기일 이후의 대위변제일입니다.');
      }
      const subAmt = money(factReq('subrogatedAmount', false));
      review.reported = subAmt;
      reasons.push('전부대위 · 원 담보권 배당액 전액 수령');
    } else if (subType === 'partialSubrogation') {
      const prioAgree = factReq('priorityAgreement');
      if (prioAgree === 'yes') issues.push('일부대위 우선변제 특약이 있는 경우 개별 검토가 필요합니다.');
      else if (prioAgree && prioAgree !== 'no') issues.push('일부대위 우선변제 특약 여부를 확인하세요.');
      const subAmt = money(factReq('subrogatedAmount'));
      if (subAmt <= 0n) issues.push('대위변제액을 입력하세요.');
      const subDate = factReq('subrogatedDate', false);
      if (subDate && data.distributionDate && subDate > data.distributionDate) {
        issues.push('배당기일 이후의 대위변제일입니다.');
      }
      cap = subAmt;
      review.reported = subAmt;
      if (subAmt > 0n) reasons.push('일부대위(채권자 우선) · 원 담보권 잔존 채권 충당 후 ' + formatWon(subAmt) + ' 한도 수령');
    }
    if (!issues.length && parent && (subType === 'pledge' || subType === 'fullSubrogation' || subType === 'partialSubrogation')) {
      pendingDerivatives.push({ review, parentKey: parent.claimKey, subType: subType as DerivativeKind, cap });
    }
    return;
  }
  const lease = advanced && kind === 'jeonse';
  const security = advanced && kind === 'securityRegistration';
  const registered = kind === 'mortgage' || kind === 'provisional' || !!lease || !!security;
  const fact = (key: string, required = true) => {
    const entry = facts[key];
    if (entry?.status === 'verified' && entry.value.trim()) return entry.value.trim();
    if (required || entry?.value) {
      const label = (data.editor === 'unified' ? intakeFields : claimFields)[kind].find(f => f.key === key)?.label || key;
      issues.push(label + ' 입력 및 확인 필요');
    }
    return '';
  };
  const reported = money(claim.claimedPrincipal) + money(claim.claimedInterest) + money(claim.claimedCosts);
  review.reported = reported;
  if (!publicDebt && !tenant && !registered && kind !== 'general' && !(advanced && kind === 'wage')) {
    issues.push('이 권리는 개별 검토가 필요합니다. 상세 입력과 저장만 지원합니다.');
    return;
  }
  if (!first || !deadline || first > deadline) issues.push('사건의 개시결정 등기일과 배당요구 종기를 확인하세요.');
  if (claim.events.length && !(advanced && tenant && claim.events.every(e => e.kind === 'depositIncrease'))) issues.push('시점별 금액 변동이 있는 권리는 별도 검토가 필요합니다.');
  if (claim.participationRoute === 'other') issues.push('기타 참가 경로를 확인하세요.');
  if (data.distributionDate && [claim.laterStatementDate, claim.amountAsOf, claim.evidenceSubmittedDate].some(date => date > data.distributionDate))
    issues.push('배당기일 이후의 자료가 있습니다.');

  const registration = registered ? fact('registrationDate') : publicDebt ? fact('seizureDate', false) : '';
  const request = publicDebt ? fact('collectionRequestDate', !registration || !first || registration >= first) : demandDate;
  if (publicDebt && registration && (data.distributionDate ? registration > data.distributionDate : !!advanced))
    issues.push('압류등기일과 배당기일을 확인하세요. 배당기일 이후 압류는 반영할 수 없습니다.');
  if (publicDebt && request && first && request < first)
    issues.push('첫 개시결정 등기 전 교부청구입니다. 청구 대상 사건과 참가 근거를 확인하세요.');
  const splitArrears = publicDebt && seizureContext(data,claim).split;
  const leaseReg = tenant ? fact('leaseRegistrationDate', false) : '';
  const earlyLeaseReg = review.entry.earlyLease;
  const early = registration && first && registration < first;
  const entryApplication = review.entry.application ? auctionApplicationDate : '';
  const applied = entryApplication && deadline && entryApplication <= deadline;
  if (kind === 'mortgage' && entryApplication && registration > entryApplication)
    issues.push('담보권 설정일이 경매신청일보다 늦습니다.');
  if (entryApplication && deadline && entryApplication > deadline)
    issues.push('종기 이후 경매신청의 참가 경로를 확인하세요.');
  if (
    claim.participationRoute === 'demand' &&
    !request &&
    !splitArrears &&
    !((earlyLeaseReg || review.entry.juniorJeonse) && data.editor === 'unified')
  )
    issues.push('배당요구일 또는 교부청구일을 입력하세요.');
  if (registration && registration === first) issues.push('개시결정과 같은 날의 접수 순서를 확인하세요.');
  if (claim.participationRoute === 'auction' && !applied) issues.push('종기 내 경매신청일을 확인하세요.');
  if (claim.participationRoute === 'registration' && !early && !earlyLeaseReg) issues.push('선행 등기일을 확인하세요.');
  if (auctionApplicationDate && (tenant || publicDebt)) issues.push('이 권리의 경매신청 경로는 개별 검토가 필요합니다.');
  if (leaseReg && data.editor !== 'unified') issues.push('임차권등기 전후의 권리관계를 검토하세요.');
  if (leaseReg && data.editor === 'unified') {
    if (first && leaseReg === first) issues.push('임차권등기일과 첫 개시결정 등기일이 같습니다. 접수 순서를 확인하세요.');
    if (deadline && leaseReg > deadline) issues.push('배당요구 종기 이후 경료된 임차권등기입니다.');
    const ext = fact('leaseExtinguished');
    if (ext === 'no') issues.push('매수인에게 인수되는 임차권등기는 배당 대상에서 제외됩니다. 인수 여부를 확인하세요.');
    else if (ext !== 'yes') issues.push('임차권등기의 매각 소멸 여부를 확인하세요.');
  }
  if (registered && registration > deadline && deadline) issues.push('종기 이후 등기된 권리입니다.');
  if (first && deadline) {
    if (applied) reasons.push('종기 내 경매신청 ' + auctionApplicationDate);
    else if (early && registered) reasons.push('첫 개시결정 전 등기 ' + registration);
    else if (earlyLeaseReg && data.editor === 'unified') reasons.push('첫 개시결정 전 임차권등기(당연배당) ' + leaseReg);
    else if (request && request <= deadline) reasons.push((publicDebt ? '종기 내 교부청구 ' : '종기 내 배당요구 ') + request);
    else if (splitArrears && early) reasons.push('개시 전 압류의 체납 내역 검토');
    else if (publicDebt && early) issues.push('선행 압류 당시 체납분과 추가 발생분을 구분하고 압류 증빙 및 교부청구 범위를 확인하세요.');
    else if (request && request > deadline && publicDebt && !registration && facts.seizureDate?.status !== 'notApplicable')
      issues.push('종기 후 교부청구입니다. 선행 압류가 없으면 압류등기일을 해당 없음으로 확인하세요.');
    else if (request && request > deadline && tenant && !leaseReg && facts.leaseRegistrationDate?.status !== 'notApplicable')
      issues.push('종기 후 배당요구입니다. 임차권등기가 없으면 임차권등기일을 해당 없음으로 확인하세요.');
    else if (request && request > deadline && !issues.length && kind !== 'mortgage') {
      review.excluded = true;
      reasons.push((publicDebt ? '교부청구일 ' : '배당요구일 ') + request + '이 종기 ' + deadline + ' 이후입니다.');
      return;
    } else if (!publicDebt) {
      issues.push(
        leaseReg && data.editor === 'unified'
          ? '개시결정 이후 경료된 임차권등기는 종기 내 배당요구일이 필요합니다.'
          : '종기 내 배당요구일을 확인하세요. 권리신고만으로는 판단할 수 없습니다.',
      );
    }
  }
  if (kind === 'wage') {
    const priority = money(fact('lastThreeMonths')) + money(fact('lastThreeYearsRetirement')) + money(fact('injuryCompensation'));
    const regular = money(fact('otherWages')), delay = money(fact('delayDamages'));
    const sub = money(fact('subrogatedAmount'));
    const employer = fact('employerName');
    const confirmed = fact('employerConfirmed'), evidence = fact('wageEvidence');
    if (confirmed !== 'yes' || employer !== data.ownerName.trim() || evidence !== 'yes')
      issues.push('사용자와 소유자 일치 및 체불임금 증빙을 확인하세요.');
    const total = priority + regular + delay;
    if (sub > priority || !total || reported && total !== reported) issues.push('임금 항목 합계와 최우선임금 대위액을 확인하세요.');
    review.reported = total;
    if (sub) add(parts,review,'firstWage','최우선임금 대위',request,sub,'',{recipient:fact('subrogatedBy')});
    if (priority > sub) add(parts,review,'firstWage','최우선임금',request,priority-sub);
    if (regular) add(parts,review,'wage','일반임금',request,regular);
    if (delay) {
      if (fact('delayTitle') !== 'yes') issues.push('지연손해금의 일반채권 집행권원을 확인하세요.');
      add(parts,review,'general','임금 지연손해금',request,delay);
    }
    reasons.push('최우선 '+formatWon(priority)+' · 일반임금 '+formatWon(regular)+' · 지연손해금 '+formatWon(delay));
  } else if (lease) {
    const res = fact('residential');
    const survives = fact('survivesSale');
    const also = fact('alsoTenant');
    const junior = review.entry.juniorJeonse;
    if (!early) {
      issues.push('첫 경매개시결정 등기 이후 설정된 전세권은 별도 검토가 필요합니다.');
    }
    if (res === 'no') {
      issues.push('비주거용 전세권은 자동 배당 계산을 지원하지 않으므로 별도 검토가 필요합니다.');
    } else if (res === 'yes' && data.buildingType !== 'housing') {
      issues.push("주거용 전세권은 사건의 건물 유형을 '주택'으로 설정해야 합니다.");
    }
    if (survives === 'yes') {
      issues.push(
        junior
          ? "선순위 말소기준권리 이후 설정된 후순위 전세권은 매각으로 당연 소멸합니다. '매수인 인수 여부'를 확인하세요."
          : '매수인이 인수하는 전세권은 배당 대상이 아닙니다. 매수인 인수 여부를 확인하세요.',
      );
    }
    if (also === 'yes') {
      issues.push('임차인 지위와 중첩된 전세권은 중복 배당 방지 및 순위 선택을 위해 별도 검토가 필요합니다.');
    }
    if (junior) {
      if (early) reasons.push('말소기준권리 이후 후순위 전세권 · 매각 소멸(당연배당)');
    } else if (!request) {
      issues.push('선순위 전세권은 배당요구 종기 내 배당요구일이 필요합니다.');
    } else if (deadline && request > deadline) {
      issues.push('선순위 전세권의 배당요구일이 배당요구 종기 이후입니다. 매수인 인수 여부를 확인하세요.');
    }
    const deposit = money(fact('depositAmount'));
    const scope = fact('propertyScope');
    if (scope === '부분 재원 확정') reasons.push('건물 일부 · 사전 배정한 해당 부분의 재원과 참가 채권만 적용');
    else if (scope && scope !== '건물 전체') issues.push('전세권 목적물이 건물 일부이면 해당 부분의 배당재원을 별도로 확인하세요.');
    const receipt = fact('registrationReceipt', false);
    reasons.push('설정등기일 ' + registration + ' · 전세금 ' + formatWon(deposit) + ' · 신고액 ' + (reported ? formatWon(reported) : '미입력'));
    add(parts, review, 'fixed', '주거용 전세권', registration, reported ? min(deposit, reported) : deposit, receipt, { eligibleDate: registration, jeonse: true });
    review.reported = reported || deposit;
  } else if (security) {
    const isSec = fact('isSecurity');
    if (isSec === 'no') issues.push('소유권이전 보전가등기는 배당 대상이 아니며 매수인 인수·말소 여부를 별도 검토하세요.');
    else if (isSec !== 'yes') issues.push('담보가등기 여부 확인이 필요합니다.');
    if (!early) issues.push('첫 경매개시결정 등기 이후 설정된 담보가등기의 소멸 및 배당 범위를 검토하세요.');
    const noticeDate = fact('reportNoticeDate', false);
    const reportDeadline = fact('reportDeadline', false);
    const reportDate = fact('reportDate');
    const effectiveDeadline = reportDeadline || deadline;
    if (noticeDate && reportDeadline && reportDeadline < noticeDate) issues.push('채권신고 기한이 최고일보다 앞섭니다.');
    if (noticeDate && reportDate && reportDate < noticeDate) issues.push('채권신고일이 채권신고 최고일보다 앞섭니다.');
    if (reportDate && first && reportDate < first) issues.push('첫 경매개시결정 등기 전 채권신고입니다. 날짜를 확인하세요.');
    if (reportDate && data.distributionDate && reportDate > data.distributionDate)
      issues.push('배당기일 이후 제출된 채권신고입니다.');
    if (reportDate && effectiveDeadline && reportDate > effectiveDeadline && !issues.length) {
      review.excluded = true;
      reasons.push('채권신고일 ' + reportDate + '이 신고 기한 ' + effectiveDeadline + ' 이후입니다.');
      return;
    }
    const secured = money(fact('securedAmount'));
    if (secured <= 0n) issues.push('피담보채권액을 입력하세요.');
    const admittedAmount = reported ? min(secured, reported) : secured;
    const receipt = fact('registrationReceipt', false);
    reasons.push('설정등기일 ' + registration + ' · 피담보채권액 ' + formatWon(secured) + ' · 신고액 ' + (reported ? formatWon(reported) : '미입력'));
    add(parts, review, 'mortgage', '담보가등기', registration, admittedAmount, receipt);
    review.reported = reported || secured;
  } else if (kind === 'general' || registered) {
    if (reported <= 0n) issues.push('신고 원금·이자·비용을 입력하세요.');
    reasons.push('신고액 = 원금 ' + formatWon(money(claim.claimedPrincipal)) + ' + 이자 ' +
      formatWon(money(claim.claimedInterest)) + ' + 비용 ' + formatWon(money(claim.claimedCosts)) + ' = ' + formatWon(reported));
    let amount = reported;
    if (kind === 'mortgage' || kind === 'general') {
      const own = kind === 'mortgage' && fact('ownAuction') === 'yes';
      if (kind === 'mortgage' && own !== Boolean(entryApplication)) issues.push('경매신청 여부와 신청일을 확인하세요.');
      const limit = fact('requestLimit', kind === 'general' || !!entryApplication || own || !!claim.initialRequestedAmount);
      if (limit && claim.initialRequestedAmount && money(limit) > money(claim.initialRequestedAmount)
          && !facts.requestLimit.source.trim())
        issues.push('최초 신청액을 넘는 인정 상한의 근거를 출처에 기록하세요.');
      if (limit) {
        amount = min(amount, money(limit));
        reasons.push('경매신청·배당요구 인정 한도 ' + formatWon(money(limit)));
      }
    }
    if (kind === 'general') {
      if (fact('executoryCopy') !== 'yes') issues.push('집행권원의 집행력 확인이 필요합니다.');
      add(parts, review, 'general', '일반채권', '', amount);
    } else if (kind === 'mortgage') {
      const maximum = money(fact('maximumAmount'));
      const secured = money(fact('securedPrincipal')) + money(fact('securedInterest'));
      if (fact('partialTransfer') !== 'no') issues.push('일부 이전·질권 여부를 검토하세요.');
      if (!early && !applied) issues.push('개시결정 이후 설정된 담보권의 소멸 및 배당 범위를 검토하세요.');
      if (money(claim.claimedCosts)) issues.push('담보권 비용의 별도 집행비용 포함 여부를 확인하세요.');
      reasons.push('실제 피담보액 ' + formatWon(secured) + ' · 채권최고액 ' + formatWon(maximum));
      const admitted = min(amount, min(secured, maximum));
      reasons.push('한도 적용 후 신고액·피담보액·채권최고액 중 최솟값 = ' +
        [amount, secured, maximum].map(v => formatWon(v)).join(' / ') + ' 중 ' + formatWon(admitted));
      add(parts, review, 'mortgage', '담보권', registration, admitted, fact('registrationReceipt', false));
    } else {
      const face = money(fact('faceAmount'));
      if (fact('ordinaryDebt') !== 'yes') issues.push('피보전채권의 우선권을 개별 검토하세요.');
      const submitted = fact('titleSubmittedDate', false);
      if (submitted && data.distributionDate && submitted > data.distributionDate)
        issues.push('배당기일 이후 제출된 집행권원을 검토하세요.');
      if (submitted && submitted <= deadline && amount > face)
        issues.push('종기 내 집행권원 제출에 따른 초과액 순위를 별도 검토하세요.');
      if (!submitted && amount > face && facts.titleSubmittedDate?.status !== 'notApplicable')
        issues.push('청구 한도를 넘습니다. 집행권원 제출일을 확인하거나 미제출 시 해당 없음을 선택하세요.');
      if (!submitted) reasons.push('집행권원 제출 미확인 · 지급 전 공탁 검토 필요');
      reasons.push('가압류 청구 한도 ' + formatWon(face));
      add(parts, review, 'provisional', '가압류', registration, min(amount, face));
    }
  } else if (publicDebt) {
    const main = money(fact(tax ? 'taxPrincipal' : 'chargePrincipal'));
    const surcharge=money(fact('surcharge'));
    const unifiedTax=tax && data.editor==='unified';
    const include=!unifiedTax || !surcharge || fact('surchargeClaimed')==='yes';
    const total=main+(include?surcharge:0n);
    if (!include) reasons.push('청구 범위에서 가산금 제외');
    if (unifiedTax) {
      const scope=fact('taxScope');
      const taxpayer=fact('taxpayer');
      if (!data.ownershipTransferDate && data.ownerName.trim() && taxpayer !== data.ownerName.trim())
        issues.push('납세자와 현 소유자가 일치하는지 확인하세요.');
      if (scope==='previous'||(scope==='changed')!==!!data.ownershipTransferDate) issues.push('납세자와 소유권 변동 관계를 확인하세요.');
      if (fact('securedTax')!=='no') issues.push('납세담보 설정 여부를 확인하세요. 담보부 조세는 개별 검토하세요.');
      if (demandDate&&request!==demandDate) issues.push('배당요구일과 교부청구일을 대조하세요.');
      if (request && request<facts.statutoryDate?.value) issues.push('교부청구일과 법정기일 및 개시결정 등기일을 확인하세요.');
    }
    if (reported && reported !== total) issues.push('신고 합계와 본세·원금 및 가산액 합계를 맞춰주세요.');
    review.reported = total;
    const proven=splitArrears ? reviewSeizure(data,claim,total,fact,issues,reasons) : undefined;
    if (tax) {
      const item = fact('taxItem');
      const taxDate = advanced?.date || '9999-12-31';
      const taxRule = taxEntry(kind,item,taxDate,catalog);
      const classification = taxRule?.classification ?? 'unknown';
      if (advanced && taxRule) reasons.push(item + ' · ' + (kind === 'nationalTax' ? '국세' : '지방세') + ' 우선순위 적용' + (taxRule.since === firstDate ? '' : ' · ' + taxRule.since + ' 시행'));
      const property = advanced && classification === 'ordinary' ? false : fact('propertyTax') === 'yes';
      if (advanced && (classification === 'unknown' || classification === 'ordinary' && facts.propertyTax?.value === 'yes'))
        issues.push('세목과 해당 재산 부과 여부를 확인하세요. 목록에 없는 세목은 개별 검토합니다.');
      const date = fact('statutoryDate');
      const requested = proven ?? money(fact('collectionAmount'));
      if (date > deadline && deadline) issues.push('종기 이후 법정기일의 세액을 검토하세요.');
      reasons.push((property ? '당해세' : '일반조세') + ' · 법정기일 ' + date + (splitArrears?' · 압류·교부청구 인정액 ':' · 교부청구 한도 ') + formatWon(requested));
      const amount = min(total, requested);
      reasons.push('세액 ' + formatWon(total) + '과 청구 인정 한도 ' + formatWon(requested) +
        ' 중 작은 금액 ' + formatWon(amount) + '을 적용합니다.');
      const national = kind === 'nationalTax';
      const seizureKind = advanced ? fact('seizureKind') : '';
      if (advanced && seizureKind === 'join' && registration && registration > deadline)
        issues.push('종기 후 참가압류의 효력 범위를 검토하세요.');
      if (advanced && ((seizureKind === 'none') === Boolean(registration))) issues.push('압류 구분과 등기일을 일치시켜 주세요.');
      const info = { national, seizure: registration, seizureKind,
        reviewSubstitution: property && classifyTax(kind,item)!=='candidate',
        comprehensive: national && property && ['종부세','종합부동산세'].includes(item) };
      const label = (property ? '당해세' : '일반조세') + ' · ' + item + (facts.period?.value ? ' '+facts.period.value : '');
      let prior = 0n;
      if (advanced && data.ownershipTransferDate) {
        if (fact('taxpayer') !== data.ownerName.trim()) issues.push('현 소유자에게 부과된 조세인지 확인하세요.');
        if (national && !property) {
          const limit = previousTaxLimit(data);
          if (!limit) issues.push('직전 보유자 취득일과 체납국세 한도 또는 세액별 자료를 확인하세요.');
          prior = min(amount,limit?.amount || 0n);
          reasons.push('직전 보유자 체납 한도 적용분 '+formatWon(prior));
        }
      }
      if (prior) add(parts,review,'tax',label+' (한도분)',date,prior,'',{ ...info,previousLimit:true });
      if (amount > prior || !amount) add(parts, review, property ? 'propertyTax' : 'tax',label,date,amount-prior,'',info);
    } else {
      if (data.editor === 'unified') { fact('agency'); fact('legalBasis'); }
      const pref = fact('hasPreference');
      if (pref === 'no') issues.push('우선변제 규정이 없는 공과금은 자동 배당 계산 대상이 아니므로 별도 검토가 필요합니다.');
      else if (pref !== 'yes') issues.push('근거법상 공과금 우선권 확인이 필요합니다.');
      const due = fact('dueDate');
      if (due > deadline && deadline) issues.push('종기 이후 납부기한의 공과금을 검토하세요.');
      reasons.push([facts.legalBasis?.value, '공과금 납부기한 ' + due].filter(Boolean).join(' · '));
      add(parts, review, 'charge', '공과금', due, proven ?? total,'',{seizure:registration});
    }
  } else {
    const house = kind === 'housingTenant';
    if (!house && data.editor==='unified' && fact('priorLease')!=='no')
      issues.push('선행 임차권등기 여부와 소액보증금 최우선변제 가능 여부를 확인하세요.');
    if (house&&data.editor==='unified') {
      if (fact('priorLease')!=='no'||fact('corporate')!=='no')issues.push('선행 임차권등기와 법인 임차 여부를 확인하세요.');
      const household=facts.household?.value.trim();
      if(household&&data.creditors.some(c=>c.claims.some(q=>q!==claim&&q.kind==='housingTenant'&&q.facts.household?.value.trim()===household)))
        issues.push('같은 가구의 합산 보증금과 개인별 귀속액을 검토하세요.');
    }
    if (data.buildingType !== (house ? 'housing' : 'commercial') || !data.location.trim()) issues.push('소재지와 임대차 건물 유형을 확인하세요.');
    const unifiedLeaseReg = Boolean(leaseReg && data.editor === 'unified');
    let effective = '';
    let fixed = '';
    let smallAnchor = '';
    let eligibleDate: string | undefined;
    let priorityFromLeaseReg = false;
    let increases: { date: string; amount: bigint }[] = [];

    if (unifiedLeaseReg) {
      if (claim.events.length) issues.push('임차권등기와 보증금 증액이 함께 있는 경우 개별 검토가 필요합니다.');
      const delivery = fact('deliveryDate', false);
      const filed = fact(house ? 'moveInDate' : 'businessApplicationDate', false);
      const rawFixed = fact('fixedDate', false);
      if (Boolean(delivery) !== Boolean(filed)) {
        issues.push('기존 대항요건(인도일과 ' + (house ? '전입신고일' : '사업자등록 신청일') + ')을 함께 확인하세요.');
      }
      if (rawFixed && deadline && rawFixed > deadline) issues.push('종기 이후 확정일자를 검토하세요.');
      if (!house && rawFixed) fact('fixedDateIssuer');

      if (delivery && filed) {
        const priorLast = delivery > filed ? delivery : filed;
        const priorEffective = nextDay(priorLast);
        if (leaseReg < priorLast) issues.push('임차권등기일이 기존 대항요건 구비일보다 앞섭니다.');
        const preserved = fact('preservedUntilRegistration');
        if (preserved === 'yes') {
          if (priorLast === first) issues.push('개시결정 당일 대항요건 구비 시점에 대한 검토가 필요합니다.');
          effective = priorEffective && leaseReg < priorEffective ? leaseReg : priorEffective;
          smallAnchor = priorLast;
          if (rawFixed) {
            const fixedRank = rawFixed > priorEffective ? rawFixed : priorEffective;
            if (leaseReg < fixedRank) {
              fixed = leaseReg;
              eligibleDate = leaseReg;
              priorityFromLeaseReg = true;
            } else {
              fixed = fixedRank;
              eligibleDate = rawFixed;
            }
          } else {
            fixed = leaseReg;
            eligibleDate = leaseReg;
            priorityFromLeaseReg = true;
          }
        } else if (preserved === 'no') {
          effective = leaseReg;
          smallAnchor = leaseReg;
          fixed = leaseReg;
          eligibleDate = leaseReg;
          priorityFromLeaseReg = true;
        } else {
          issues.push('임차권등기 전까지 기존 대항요건 유지 여부를 확인하세요.');
        }
      } else {
        effective = leaseReg;
        smallAnchor = leaseReg;
        fixed = leaseReg;
        eligibleDate = leaseReg;
        priorityFromLeaseReg = true;
      }
      if (effective && deadline && effective > deadline) {
        issues.push('대항력 발생 시점이 배당요구 종기 이후입니다.');
      }
    } else {
      const delivery = fact('deliveryDate'), filed = fact(house ? 'moveInDate' : 'businessApplicationDate');
      const last = delivery > filed ? delivery : filed;
      effective = nextDay(last);
      smallAnchor = last;
      if (fact('possessionMaintained') !== 'yes' || fact('registrationMaintained') !== 'yes')
        issues.push('배당요구 종기까지 점유·등록 유지 여부를 확인하세요.');
      if (effective > deadline || last === first) issues.push('대항요건 충족 시점에 대한 검토가 필요합니다.');
      fixed = fact('fixedDate', facts.fixedDate?.status !== 'notApplicable');
      eligibleDate = fixed || undefined;
      if (fixed > deadline) issues.push('종기 이후 확정일자를 검토하세요.');
      if (!house && fixed) fact('fixedDateIssuer');
      increases = claim.events.map(e => ({date:e.date, amount:money(e.amount)})).sort((a,b) => a.date.localeCompare(b.date));
      if (claim.events.some(e => !e.source.trim() || !e.date || e.date <= fixed || e.date > deadline || !money(e.amount) || !fixed))
        issues.push('증액은 최초 확정일자 이후 종기 내 새 확정일자와 증빙 출처를 입력하세요.');
    }
    const deposit = money(fact('depositAmount')) + increases.reduce((sum,e) => sum + e.amount,0n);
    const converted = house ? deposit : deposit + monthlyRentMultiplier * money(fact('monthlyRent'));
    const arrears = money(fact('rentArrears'));
    if (increases.length && arrears) issues.push('보증금 증액과 연체차임이 함께 있습니다. 공제 순서를 확인하세요.');
    const net = deposit - arrears;
    if (net <= 0n || (reported && reported !== net)) issues.push('보증금에서 연체차임을 뺀 금액과 신고액을 확인하세요.');
    review.reported = net > 0n ? net : 0n;
    const automatic = advanced && limits(advanced.zone || region(data.location,advanced.date,catalog),advanced.date,house,catalog);
    if (advanced && !automatic) issues.push('지원 지역 구분과 적용 기준일을 확인하세요.');
    if (!house) {
      reasons.push('환산보증금 ' + formatWon(converted) + (automatic ? ' · 적용 상한 '+formatWon(automatic.scope) : ''));
      if (converted > (automatic?.scope ?? money(fact('commercialLimit')))) issues.push('상가 환산보증금 적용 범위를 초과합니다.');
    }
    if (!advanced && fact('uniformLimits') !== 'yes') issues.push('시기별·상대 권리별 보호 범위를 개별 검토하세요.');
    const threshold = automatic?.threshold ?? money(fact('smallThreshold'));
    const limit = automatic?.limit ?? money(fact('smallLimit'));
    if (automatic) reasons.push(automatic.zone+' 제'+automatic.band+'지역 · '+automatic.since+' 기준 · '+automatic.law+' · 소액 상한 '+formatWon(threshold)+' · 한도 '+formatWon(limit));
    if (!threshold || !limit || threshold < limit) issues.push('지역·시기별 소액보증금 상한 및 변제 한도를 확인하세요.');
    const small = smallAnchor && smallAnchor < first && converted <= threshold ? min(net, limit) : 0n;
    reasons.push('대항력 기준일 ' + effective + ' · 소액 해당액 ' + formatWon(small > 0n ? small : 0n));
    if (!small && !fixed && !issues.length) issues.push('최우선변제 대상 외 보증금의 집행권원 및 배당 근거가 필요합니다.');
    if (!issues.length) tenants.push({ review, small, net, fixed, effective, house, converted, increases, eligibleDate, priorityFromLeaseReg });
  }
  if (claim.laterStatementAmount && money(claim.laterStatementAmount) !== review.reported)
    issues.push('후속 채권계산서와 신고 합계가 다릅니다. 청구 범위를 확인하세요.');
  if (review.admitted > 0n && review.reported > review.admitted) reasons.push('한도 등으로 미산입 ' + formatWon(review.reported - review.admitted));
}

function splitTenants(tenants: Tenant[], parts: Part[], available: bigint, data: AuctionCaseV2, catalog: Catalog) {
  const availableCap = smallTenantCap(available);
  if (data.tenantFundNeedsSplit) {
    const affected = tenants.filter(t => t.small > 0n);
    if (affected.length) {
      for (const t of affected) {
        t.review.issues.push('건물과 대지의 배당재원을 구분해야 합니다. 해당 재원과 기변제액을 확인하기 전에는 전체 금액에 최우선변제 한도를 적용할 수 없습니다.');
      }
      return;
    }
  }
  const shares = tenants.map(t => ({ priority: 1, claim: t.small, paid: 0n, unpaid: t.small }));
  allocateRanks(shares, availableCap);
  const securities = parts.filter(p => p.kind === 'mortgage' || p.kind === 'fixed').map(p => p.date);
  tenants.forEach(({ review, small, net, fixed, effective, house, converted, increases, eligibleDate, priorityFromLeaseReg }, i) => {
    const amount = shares[i].paid;
    if (small > 0n) review.reasons.push(
      '법원실무제요 · 실제 배당할 금액 ' + formatWon(available) + ' × 1/2 = 전체 최우선변제 한도 ' +
      formatWon(availableCap) + ' (원 미만 버림) · 이 임차인 한도 적용액 ' + formatWon(amount),
    );
    const cutoffs = new Map<string,bigint>();
    if (data.rules && amount) {
      const dates = [...securities,...tenants.filter(t => t.review !== review && t.fixed).map(t => t.fixed > t.effective ? t.fixed : t.effective)];
      for (const date of dates) {
        const basis = limits(data.rules.zone || region(data.location,date,catalog),date,house,catalog);
        if (!basis) { review.issues.push(date+' 담보권 취득 당시 지역별 한도를 별도 검토하세요.'); continue; }
        const cap = converted <= basis.threshold ? min(amount,basis.limit) : 0n;
        cutoffs.set(date,cap);
        review.reasons.push(date+' 기준으로 다른 권리와 비교한 보호액 '+formatWon(cap)+' · '+basis.zone+' 제'+basis.band+'지역 · '+basis.since+' 시행표');
      }
      if (tenants.length > 1 && [...cutoffs.values()].some(n => n !== amount))
        review.issues.push('복수 임차인 사이의 상대적 한도가 다릅니다. 개별 안분을 검토하세요.');
    }
    const bands = [...new Set([amount,...cutoffs.values()])].sort((a,b) => a < b ? -1 : 1);
    let last = 0n;
    for (const band of bands) {
      const against = Object.fromEntries([...cutoffs].map(([date,cap]) => [date,band <= cap]));
      if (band > last) add(parts,review,'small','소액임차보증금',effective,band-last,'',{against});
      last = band;
    }
    const balance = net - amount;
    review.reasons.push('잔여 보증금 = 인정 보증금 ' + formatWon(net) + ' − 최우선변제 대상액 ' +
      formatWon(amount) + ' = ' + formatWon(balance));
    if (balance && fixed) {
      let remaining = balance;
      for (const increase of [...increases].reverse()) {
        const portion = min(remaining,increase.amount);
        if (portion) add(parts,review,'fixed','증액 보증금',increase.date > effective ? increase.date : effective,portion,'',
          house ? { eligibleDate: increase.date } : {});
        remaining -= portion;
      }
      const date = fixed > effective ? fixed : effective;
      const residualLabel = priorityFromLeaseReg ? '임차권등기 보증금' : '확정일자부 보증금';
      const subEligible = eligibleDate || fixed;
      review.reasons.push((priorityFromLeaseReg ? '임차권등기 기준일 ' : '확정일자부 잔액 기준일 ') + date);
      if (remaining) add(parts,review,'fixed',residualLabel,date,remaining,'',house ? { eligibleDate: subEligible } : {});
    } else if (balance) review.reasons.push('확정일자 없음 · 잔액 ' + formatWon(balance) + '은 우선배당에서 제외');
  });
}

export type TaxAllocation = { key: string; name?: string; total: bigint; amount: bigint; principal: bigint };
export type JointPoolAllocation = {
  key: string;
  name: string;
  capacity: bigint;
  allocation: bigint;
  ownerType?: PoolOwnerType;
  basis?: JointAllocationBasis;
};
export type SharedPoolAllocation = {
  key: string;
  name: string;
  kind: 'firstWage' | 'shared';
  total: bigint;
  allocated: bigint;
  paid: bigint;
};
type SharedAllocationInput = {
  key: string;
  name: string;
  kind: 'firstWage' | 'shared';
  amount: bigint;
  total: bigint;
  partKinds: readonly PartKind[];
  agency?: bigint;
};

function reviewSingle(data: AuctionCaseV2, catalog: Catalog, options?: {
  pool?: boolean;
  jointAllocation?: { key: string; amount: bigint; basis?: JointAllocationBasis };
  jointAllocations?: Array<{ key: string; amount: bigint; basis?: JointAllocationBasis }>;
  taxAllocation?: TaxAllocation;
  taxAllocations?: TaxAllocation[];
  sharedAllocations?: SharedAllocationInput[];
}) {
  const allTaxes = options?.taxAllocations ?? (options?.taxAllocation ? [options.taxAllocation] : []);
  const allJoints = options?.jointAllocations ?? (options?.jointAllocation ? [options.jointAllocation] : []);
  const allShared = options?.sharedAllocations ?? [];
  const issues: string[] = [], reviews: Review[] = [], parts: Part[] = [], tenants: Tenant[] = [], pendingDerivatives: PendingDerivative[] = [];
  const comparisons: Comparison[] = [];
  const valid = validateAuctionCaseV2(data);
  const fund=valid?distributionFund(data):undefined;
  const proceeds=fund?.gross??0n, cost=fund?.cost??0n, available=fund?.available??0n;
  const detailed=valid&&data.editor==='unified'?reviewClaimRows(data):null;
  const result = { detailed, standard:catalogLabel(catalog), issues, reviews, comparisons, proceeds, cost, available,
    taxAllocation: allTaxes.length === 1 ? allTaxes[0] : undefined,
    taxAllocations: allTaxes.length ? allTaxes : undefined,
    draft: undefined as ReturnType<typeof rankAndAllocate> };
  if (!valid) { issues.push('날짜·금액·입력 형식 또는 저장 한도를 확인하세요.'); return result; }
  if ((!options?.pool && !money(data.salePrice)) || !data.otherProceeds || !data.enforcementCost || fund?.available === undefined)
    issues.push('매각대금·기타 재원·집행비용을 확인하세요. 없는 항목은 0원으로 입력하세요.');
  if (!data.firstRegistrationDate || !data.demandDeadline || data.firstRegistrationDate > data.demandDeadline ||
    (data.distributionDate && data.distributionDate < data.demandDeadline)) issues.push('첫 개시결정 등기일과 배당요구 종기, 배당기일 순서를 확인하세요.');
  if (data.coOwned !== 'no' || data.shareDetails.trim()) issues.push('단독 소유의 단일 배당재단만 지원합니다. 공유지분 여부를 확인하세요.');
  const surplusCheck = evaluateSurplusShares(data.surplusRecipients);
  if (surplusCheck.kind === 'invalid') issues.push(surplusCheck.issue);
  if (data.salePaymentDate && data.distributionDate && data.salePaymentDate > data.distributionDate)
    issues.push('매각대금 지급일과 배당기일의 순서를 확인하세요.');
  if (data.rules) {
    const {date,approval,source,previousAcquired} = data.rules;
    if (date && date < data.firstRegistrationDate) issues.push('적용 기준일은 첫 개시결정 등기일 이후로 입력하세요.');
    if (!date || !source.trim()) issues.push('사건정보에서 적용 기준일과 법령·경과규정 확인 근거를 입력하세요.');
    if (approval && (approval < data.firstRegistrationDate || data.salePaymentDate && approval > data.salePaymentDate))
      issues.push('매각허가결정일을 확인하세요.');
    if (data.rules.arrears?.some(r => !r.date || !r.amount || !r.source.trim()))
      issues.push('직전 보유자 세액별 법정기일·금액·출처를 확인하세요.');
    if (data.previousOwnerName || data.ownershipTransferDate || previousAcquired || data.rules.arrears?.length) {
      if (!data.ownerName.trim() || !data.previousOwnerName.trim() || !data.ownershipTransferDate ||
        previousAcquired && previousAcquired >= data.ownershipTransferDate || data.ownershipTransferDate >= data.firstRegistrationDate)
        issues.push('직전·현재 소유자와 개시결정 전 소유권 이전일을 확인하세요.');
    }
  } else if (data.previousOwnerName.trim() || data.ownershipTransferDate) issues.push('소유권 이전 전후의 권리관계는 별도 검토가 필요합니다.');
  if (!data.creditors.length) {
    if (!options?.pool) issues.push('채권자와 권리를 추가하세요.');
    else if (!issues.length) result.draft = {
      rows: [], distributed: 0n, remainder: available, deposit: 0n, payout: 0n, movements: [], payouts: [],
    };
    if (options?.pool) return result;
  }
  const scopes = new Set(data.creditors.flatMap(c => c.claims.filter(q => q.kind==='jeonse').map(q=>q.facts.propertyScope?.value)));
  if (scopes.has('건물 전체') && scopes.has('부분 재원 확정'))
    issues.push('건물 전체와 일부의 전세권이 혼재합니다. 해당 재원에 참가하는 권리와 배정액을 다시 확인하세요.');
  const claimRows = new Map(detailed?.map(row => [row.claim, row]));
  data.creditors.forEach((creditor, creditorIndex) => {
    const label = creditor.name.trim();
    const repeated = detailed && data.creditors.some(c => c !== creditor && c.name.trim() === label);
    const name = repeated && label ? label + ' (채권자 ' + (creditorIndex + 1) + ')' : label || '채권자 ' + (creditorIndex + 1);
    if (!creditor.claims.length || !creditor.name.trim()) issues.push(name + '의 이름과 권리를 입력하세요.');
    creditor.claims.forEach((claim,i) => {
      const review: Review = { key: JSON.stringify([creditor.id,claim.id]), creditorIndex, name, title: (i+1) + '. ' + claimKinds[claim.kind],
        entry: participation(data,claim), issues: [], reasons: [], excluded: false, reported: 0n, admitted: 0n };
      reviews.push(review);
      const {entry} = review;
      if (entry.optional && !entry.publicDebt && claim.demandDate && data.distributionDate && claim.demandDate > data.distributionDate)
        review.issues.push('배당기일 이후의 배당요구일입니다. 실제 제출일을 확인하세요.');
      if (entry.optional && claim.demandDate && claim.facts.demandFiled?.value === 'no')
        review.issues.push('배당요구 미제출 표시와 실제 요구일을 대조하세요.');
      if (entry.optional && !entry.publicDebt && entry.late)
        review.reasons.push('종기 후 요구는 기존 참가 근거와 별개입니다. 이 요구만으로 청구 범위를 늘리지 않습니다.');
      if (claim.demandDate && data.firstRegistrationDate && claim.demandDate < data.firstRegistrationDate)
        review.issues.push('첫 개시결정 등기 전 배당요구입니다. 대상 사건과 별도 참가 근거를 확인하세요.');
      if (claim.kind === 'wage' && data.ownerName.trim() && claim.facts.employerName?.value.trim() &&
          claim.facts.employerName.value.trim() !== data.ownerName.trim())
        review.issues.push('사용자명과 현재 소유자가 다릅니다. 동일인 여부와 사용자 소유 재산인지 확인하세요.');
      const row=claimRows.get(claim);
      if (detailed && Object.values(claim.facts).some(f => f.status === 'unknown' && f.value.trim()))
        review.issues.push('미확인 자료가 있습니다. 해당 값을 확인하거나 지우세요.');
      if(row?.duplicate)review.issues.push('중복 채권 가능성 · 같은 채무인지 확인하고 채권 식별번호를 입력하세요.');
      else if(row && usesClaimReview(claim.kind))addReviewedClaim(data,row,review,parts);
      else examine(data, claim, review, parts, tenants, catalog, pendingDerivatives);
      if (entry.record) review.reasons.push(entry.record);
    });
  });
  for (const item of pendingDerivatives) {
    const parentReview = reviews.find((r) => r.key === item.parentKey);
    const parentParts = parts.filter((p) => p.claimKey === item.parentKey);
    if (
      !parentReview ||
      parentReview.issues.length ||
      parentReview.excluded ||
      parentParts.length !== 1 ||
      parentParts[0].kind !== 'mortgage' ||
      parentParts[0].settlement === 'deposit'
    ) {
      item.review.issues.push('연결된 원 담보권의 검토 상태, 최고액 초과분 또는 공탁 여부를 확인하세요.');
      continue;
    }
    const parentPart = parentParts[0];
    if (item.subType === 'partialSubrogation' && (item.cap === undefined || item.cap >= parentPart.claim)) {
      item.review.issues.push('일부대위 금액은 원 담보권 인정액보다 작아야 합니다. 전액 대위라면 전부대위를 선택하세요.');
      continue;
    }
    if (item.subType === 'fullSubrogation' && item.review.reported === 0n) {
      item.review.reported = parentPart.claim;
    }
    parentPart.derivativeKind = item.subType;
    parentPart.derivativeCap = item.cap;
    parentPart.derivativeName = item.review.name;
    parentPart.derivativeClaimKey = item.review.key;
    parentReview.reasons.push(item.review.name + ' (' + derivativeKindLabel(item.subType) + ') 연결 · 배당액 수령인 재분배 반영');
  }
  for (const { key, total, amount } of allTaxes) {
    const review = reviews.find(row => row.key === key)!;
    const index = parts.findIndex(row => row.claimKey === key);
    const part = parts[index];
    // Run the standard checks on the full claim before narrowing its amount in this pool.
    if (review.excluded || review.reported !== total || review.admitted !== total ||
        part?.kind !== 'propertyTax' || part.claim !== total) {
      review.issues.push('교부청구로 전액 인정된 당해세만 여러 물건에 배분할 수 있습니다.');
    } else if (!review.issues.length) {
      review.reported = review.admitted = amount;
      review.reasons.push('당해세 사건 전체 ' + formatWon(total) + ' · 이 물건 부담액 ' + formatWon(amount));
      if (amount) part.claim = part.unpaid = amount;
      else {
        parts.splice(index, 1);
        review.excluded = true;
      }
    }
  }
  if(detailed){
    const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
    // Display suffixes for creditors with the same name depend on screen order.
    const labels = new Map(reviews.map(r => [r.key, data.creditors[r.creditorIndex].name.trim()]));
    const debts = new Map(detailed.map(row => [JSON.stringify([row.creditorId,row.claimId]),row.debt]));
    const byClaim = (a:string,b:string) => order(labels.get(a)!,labels.get(b)!) ||
      order(debts.get(a) ?? '',debts.get(b) ?? '') || order(a,b);
    tenants.sort((a,b)=>byClaim(a.review.key,b.review.key));
    parts.sort((a,b)=>order(a.date,b.date)||byClaim(a.claimKey!,b.claimKey!));
  }
  splitTenants(tenants, parts, available, data, catalog);
  if (reviews.some(r => r.issues.length) || issues.length) return result;
  for (const { key, amount, basis } of allJoints) {
    const index = parts.findIndex(row => row.claimKey === key && row.kind === 'mortgage');
    const review = reviews.find(row => row.key === key);
    if (!review || index < 0) continue;
    const part = parts[index];
    if (amount > 0n) {
      part.claim = amount;
      part.jointAllocated = true;
      part.unpaid = amount;
      review.admitted = amount;
      review.reasons.push(
        basis === 'debtorFirst'
          ? '공동저당 동시배당(채무자 소유 우선 충당 · 93다25417) · 할당액 ' + formatWon(amount)
          : basis === 'guarantorRemainder'
            ? '공동저당 동시배당(물상보증인 부족분 충당 · 93다25417) · 할당액 ' + formatWon(amount)
            : '공동저당 동시배당 · 물건별 할당액 ' + formatWon(amount),
      );
    } else {
      parts.splice(index, 1);
      review.admitted = 0n;
      review.excluded = true;
      review.reasons.push(
        basis === 'guarantorRemainder'
          ? '공동저당 동시배당(채무자 소유 물건에서 전액 충당 · 93다25417) · 이 물건 할당액 0원'
          : '공동저당 동시배당 · 이 물건 할당액 0원',
      );
    }
  }
  if (allShared.length) {
    const removeParts = new Set<Part>();
    const touchedKeys = new Set<string>();
    for (const { key, kind, amount, total, partKinds, agency } of allShared) {
      const review = reviews.find(row => row.key === key);
      if (!review) continue;
      const matching = parts.filter(p => p.claimKey === key && partKinds.includes(p.kind) && !removeParts.has(p));
      if (!matching.length) continue;
      const scaled = scalePartsToAmount(matching, amount);
      let agencyRemaining = agency;
      matching.forEach((part, idx) => {
        const nextClaim = scaled[idx];
        if (nextClaim <= 0n) {
          removeParts.add(part);
        } else {
          part.claim = nextClaim;
          part.unpaid = nextClaim;
          if (kind === 'firstWage' && agencyRemaining !== undefined && part.agency !== undefined) {
            const share = agencyRemaining > nextClaim ? nextClaim : agencyRemaining;
            part.agency = share;
            agencyRemaining -= share;
          }
        }
      });
      touchedKeys.add(key);
      review.reasons.push(
        kind === 'firstWage'
          ? '최우선 임금 다물건 안분 · 전체 ' + formatWon(total) + ' 중 이 물건 ' + formatWon(amount)
          : '공통 참가 채권 잔여 재원 비율 안분 · 전체 ' + formatWon(total) + ' 중 이 물건 ' + formatWon(amount),
      );
    }
    if (removeParts.size) {
      for (let i = parts.length - 1; i >= 0; i--) {
        if (removeParts.has(parts[i])) parts.splice(i, 1);
      }
    }
    for (const key of touchedKeys) {
      const review = reviews.find(row => row.key === key);
      if (!review) continue;
      const admitted = sumPoolAmounts(parts.filter(p => p.claimKey === key).map(p => p.claim));
      review.admitted = admitted;
      if (admitted === 0n) review.excluded = true;
    }
  }
  if (!parts.length) {
    if (!options?.pool) issues.push('배당할 권리가 없습니다.');
    else if (reviews.every(review => review.excluded)) {
      result.draft = { rows: [], distributed: 0n, remainder: available, deposit: 0n, payout: 0n, movements: [], payouts: [] };
      return result;
    }
  }
  if (data.rules) {
    if (parts.some(p => p.kind === 'charge' && p.date && parts.some(q => q.kind === 'charge' && q !== p)))
      issues.push('복수 공과금의 우선권과 안분 범위를 개별 검토하세요.');
    if (data.ownershipTransferDate && parts.some(p => p.kind === 'provisional' || p.kind === 'charge' || p.kind === 'small' || p.date === data.ownershipTransferDate))
      issues.push('소유권 이전과 가압류·공과금·소액임차권 또는 같은 날 등기가 경합합니다.');
    if (data.ownershipTransferDate && new Set(parts.filter(p => p.national && p.kind === 'tax').map(p => p.claimKey)).size > 1)
      issues.push('직전 보유자 체납 한도의 복수 국세 배분을 검토하세요.');
    if (data.ownershipTransferDate && parts.some(p => p.kind === 'fixed' && p.label !== '주거용 전세권' && p.date < data.ownershipTransferDate) && parts.some(p => p.national && p.kind === 'tax'))
      issues.push('전 소유자의 임대차·전세권에 대한 체납 한도를 재검토하세요.');
    if (parts.some(p => p.kind === 'charge' && p.seizure) && parts.filter(p => p.kind === 'tax').length > 1)
      issues.push('공과금 압류가 조세 압류에 앞서는지 확인하세요.');
    const wageKeys = new Set<string>();
    for (const p of parts.filter(p => p.kind === 'firstWage' || p.kind === 'wage')) {
      const key = [p.name,p.label,p.date,p.claim].join('/');
      if (wageKeys.has(key)) issues.push('동일한 임금채권이 중복된 것으로 보입니다. 대위액과 원채권을 확인하세요.');
      wageKeys.add(key);
    }
    if (!issues.length) {
      const original = parts.map(p => ({ ...p }));
      const draft = settle(parts,available,issues,comparisons,data);
      if (draft && !issues.length) {
        const error = verifyDistribution(draft, available, original, reviews);
        if (error) issues.push('배당표 검산 실패 · ' + error);
        else result.draft = draft;
      }
    }
    return result;
  }
  for (const kind of ['propertyTax','tax','charge']) {
    if (parts.filter(p => p.kind === kind).length > 1) issues.push('동일 유형의 조세·공과금이 여러 건입니다. 압류선착 및 상호 순위를 검토하세요.');
  }
  if (parts.some(p => p.kind === 'propertyTax') && tenants.some(t => t.fixed))
    issues.push('당해세와 확정일자부 임차권이 함께 있습니다. 대신 변제 및 순환관계를 검토하세요.');
  if (!issues.length) result.draft = rankAndAllocate(parts, available, issues, comparisons);
  return result;
}


type SingleReview = ReturnType<typeof reviewSingle>;
export type PoolReview = {
  id: string;
  label: string;
  recipient: { name: string; role: string };
  input: AuctionCaseV2;
  result: SingleReview;
  joint?: { capacity: bigint; allocation: bigint };
  joints?: JointPoolAllocation[];
  sharedAllocations?: SharedPoolAllocation[];
};
export type AuctionReview = SingleReview & {
  pools?: PoolReview[];
  sharedTax?: { name: string; total: bigint };
  sharedTaxes?: Array<{ key: string; name: string; total: bigint }>;
};

const sharedMultiKinds = new Set(['wage', 'general', 'provisional', 'nationalTax', 'localTax', 'publicCharge']);
const maxBig = (a: bigint, b: bigint) => (a > b ? a : b);

export function reviewDistribution(data: AuctionCaseV2, catalog: Catalog = baseline): AuctionReview {
  if (!data.distributionPools) return reviewSingle(data, catalog);
  const valid = validateAuctionCaseV2(data);
  const fund = valid ? distributionFund(data) : undefined;
  const result: AuctionReview = {
    detailed: null, standard: catalogLabel(catalog), issues: [], reviews: [], comparisons: [],
    proceeds: fund?.gross ?? 0n, cost: fund?.cost ?? 0n, available: fund?.available ?? 0n, draft: undefined,
    taxAllocation: undefined, taxAllocations: undefined, pools: [],
  };
  const fail = (message: string) => {
    result.issues.push(message);
    return result;
  };
  if (!valid) return fail('날짜·금액·배당재원 입력 형식을 확인하세요.');
  const resolved = resolvePoolFunds(data);
  if (!resolved.amounts) return fail(resolved.issue);
  if (data.coOwned !== 'no' || data.shareDetails.trim() || data.surplusRecipients?.length)
    return fail('매각물건별 배당은 단독 소유이며 물건마다 잉여금 귀속자가 한 명인 사건을 지원합니다.');
  if (data.previousOwnerName || data.ownershipTransferDate || data.rules?.previousAcquired || data.rules?.arrears?.length)
    return fail('매각물건별 배당과 소유권 이전이 함께 있는 사건은 별도 검토가 필요합니다.');

  const config = data.distributionPools;
  const claims = data.creditors.flatMap((creditor, index) => creditor.claims.map(claim => ({
    claim, index, name: creditor.name.trim() || '채권자 ' + (index + 1), key: JSON.stringify([creditor.id, claim.id]),
  })));
  const indexes = new Map(claims.map(({ key, index }) => [key, index]));
  const namesByKey = new Map(claims.map(({ key, name }) => [key, name]));
  const ids = new Set(config.pools.map(pool => pool.id));
  if (claims.some(({ claim }) => !claim.poolLinks?.length || claim.poolLinks.some(link => !ids.has(link.poolId))))
    return fail('채권 입력에서 각 채권이 참가하는 배당 대상 물건을 연결하세요.');

  const taxes = claims.filter(({ claim }) =>
    (claim.kind === 'nationalTax' || claim.kind === 'localTax') &&
    claim.facts.propertyTax?.status === 'verified' &&
    claim.facts.propertyTax?.value === 'yes' &&
    claim.poolLinks!.length > 1,
  );
  const taxKeys = new Set(taxes.map(t => t.key));
  const joints = claims.filter(({ claim, key }) =>
    !taxKeys.has(key) &&
    claim.kind === 'mortgage' &&
    (claim.poolLinks!.length > 1 || claim.facts.jointMortgage?.value === 'yes'),
  );
  const jointKeys = new Set(joints.map(j => j.key));
  const multiOthers = claims.filter(({ claim, key }) =>
    !taxKeys.has(key) && !jointKeys.has(key) && claim.poolLinks!.length > 1,
  );
  const disallowed = multiOthers.find(({ claim }) => !sharedMultiKinds.has(claim.kind));
  if (disallowed) {
    return fail('임차권·전세권·가등기담보·질권/대위권은 특정 물건 한 곳에만 연결하세요.');
  }
  const sharedMulti = multiOthers;

  const ownerTypeByPool = new Map<string, PoolOwnerType | undefined>(
    config.pools.map(pool => [pool.id, resolvePoolOwnerType(pool, data)]),
  );

  for (const joint of joints) {
    if (joint.claim.facts.jointMortgage?.value !== 'yes' || joint.claim.poolLinks!.length < 2)
      return fail('공동저당은 두 개 이상의 물건에 연결하고 공동저당 여부를 ‘예’로 확인하세요.');
    if (joint.claim.facts.thirdOwner?.value === 'yes')
      return fail('제3취득자가 포함된 공동저당은 별도 검토가 필요합니다.');
    if (!config.jointConfirmed ||
        joint.claim.facts.partialTransfer?.value !== 'no' ||
        joint.claim.poolLinks!.some(link => !link.registrationDate))
      return fail('공동저당의 각 물건별 등기일과 전체 담보의 동시배당 여부를 확인하세요.');
    if (joint.claim.poolLinks!.some(link => ownerTypeByPool.get(link.poolId) === undefined))
      return fail('공동저당에 연결된 각 물건의 소유 구분(채무자 소유 · 물상보증인 소유)을 확인하세요.');
  }

  for (const item of sharedMulti) {
    const linkedOwnerTypes = new Set(
      item.claim.poolLinks!.map(link => ownerTypeByPool.get(link.poolId)).filter(Boolean),
    );
    if (linkedOwnerTypes.has('debtor') && linkedOwnerTypes.has('guarantor')) {
      return fail('채무자 소유 물건과 물상보증인 소유 물건에 공통 일반채권·임금·가압류·일반 조세가 함께 연결되어 있습니다. 별도 검토하세요.');
    }
  }

  result.detailed = reviewClaimRows(data);
  if (result.detailed.some(row => row.duplicate))
    return fail('물건 간 중복 채권을 확인하세요. 같은 채권은 한 번만 등록해 물건을 연결하세요.');

  // Stage 2: Multiple property taxes
  const taxByPool = new Map<string, TaxAllocation[]>();
  const sharedTaxes: Array<{ key: string; name: string; total: bigint }> = [];
  for (const sharedTax of taxes) {
    const { claim, key, name } = sharedTax;
    const { facts, poolTaxMode } = claim;
    if (facts.propertyTax?.status !== 'verified' || facts.propertyTax.value !== 'yes' ||
        facts.seizureDate?.value || facts.seizureKind?.value !== 'none')
      return fail('물건별 당해세 배분은 당해세가 확인되고 교부청구로 참가하는 경우에 지원합니다. 당해세 여부와 압류 구분을 확인하세요.');
    if (!poolTaxMode) return fail('채권 입력에서 당해세의 물건별 배분 방식을 선택하세요.');
    const principal = money(facts.taxPrincipal?.value);
    const total = principal + (facts.surchargeClaimed?.value === 'yes' ? money(facts.surcharge?.value) : 0n);
    if (!total) return fail('채권 입력에서 배분할 당해세 총액을 확인하세요.');
    const links = [...claim.poolLinks!].sort((a, b) => a.poolId < b.poolId ? -1 : a.poolId > b.poolId ? 1 : 0);
    const bases = new Map(resolved.amounts.map(item => [item.pool.id, item.available]));
    const weights = links.map(link => bases.get(link.poolId)!);
    if (poolTaxMode === 'ratio' && total > sumPoolAmounts(weights))
      return fail('연결된 물건의 배당 가능액 합계가 당해세 총액보다 작습니다. 물건 연결을 확인하거나 물건별 부담액을 직접 입력하세요.');
    if (poolTaxMode === 'manual' && links.some(link => !link.taxShare))
      return fail('연결된 물건의 당해세 부담액을 모두 입력하세요. 부담이 없는 물건은 0원을 입력하세요.');
    const shares = poolTaxMode === 'ratio' ? apportionWon(total, weights) : links.map(link => money(link.taxShare ?? ''));
    if (sumPoolAmounts(shares) !== total)
      return fail('물건별 당해세 부담액 합계와 당해세 총액을 맞춰 주세요.');
    const principals = apportionWon(principal, shares);
    for (const [i, link] of links.entries()) {
      const list = taxByPool.get(link.poolId) ?? [];
      list.push({ key, name, total, amount: shares[i], principal: principals[i] });
      taxByPool.set(link.poolId, list);
    }
    sharedTaxes.push({ key, name, total });
  }
  if (sharedTaxes.length) {
    result.sharedTaxes = sharedTaxes;
    result.sharedTax = sharedTaxes[0];
  }

  const caseOtherProceeds = money(data.otherProceeds);
  const caseFundDetails = data.fundDetails;
  const caseFundTotal = (caseFundDetails ?? []).reduce((sum, value) => sum + money(value), 0n);
  const nonZeroFundIndexes = (caseFundDetails ?? [])
    .map((value, index) => (money(value) > 0n ? index : -1))
    .filter(index => index >= 0);
  const singleFundCategory =
    caseFundDetails && caseFundTotal === caseOtherProceeds && nonZeroFundIndexes.length === 1
      ? nonZeroFundIndexes[0]
      : -1;

  const runs: PoolReview[] = resolved.amounts.map(({ pool, sale, other, cost }) => {
    const poolFundDetails =
      other === 0n
        ? undefined
        : caseFundDetails && other === caseOtherProceeds && caseFundTotal <= other
          ? [...caseFundDetails]
          : singleFundCategory >= 0
            ? [0, 1, 2, 3].map(index => (index === singleFundCategory ? String(other) : '0'))
            : undefined;
    const poolOwnerName =
      pool.ownerType === 'guarantor' || pool.recipientRole.trim() === '물상보증인'
        ? pool.recipient.trim() || data.ownerName
        : pool.ownerType === 'debtor'
          ? data.debtorName.trim() || pool.recipient.trim() || data.ownerName
          : data.ownerName;
    const input: AuctionCaseV2 = {
      ...data, ownerName: poolOwnerName, distributionPools: undefined, salePrice: String(sale), otherProceeds: String(other),
      enforcementCost: String(cost), fundDetails: poolFundDetails, distributionNotes: undefined,
      surplusRecipients: undefined,
      creditors: data.creditors.flatMap(creditor => {
        const local = creditor.claims.flatMap(claim => {
          const link = claim.poolLinks!.find(item => item.poolId === pool.id);
          if (!link) return [];
          const { poolLinks, poolTaxMode, ...plain } = claim;
          if (claim.kind === 'mortgage' && poolLinks!.length > 1) {
            const fact = (value: string) => ({ value, status: 'verified' as const, source: '물건별 등기 입력' });
            return [{ ...plain, facts: { ...plain.facts,
              jointMortgage: fact('no'),
              registrationDate: fact(link.registrationDate!),
              registrationReceipt: fact(link.registrationReceipt ?? ''),
            } }];
          }
          if (claim.kind === 'provisional' && poolLinks!.length > 1 && link.registrationDate) {
            const fact = (value: string) => ({ value, status: 'verified' as const, source: '물건별 등기 입력' });
            return [{ ...plain, facts: { ...plain.facts,
              registrationDate: fact(link.registrationDate),
              ...(link.registrationReceipt
                ? { registrationReceipt: fact(link.registrationReceipt) }
                : plain.facts.registrationReceipt
                  ? { registrationReceipt: plain.facts.registrationReceipt }
                  : {}),
            } }];
          }
          void poolTaxMode;
          return [plain];
        });
        return local.length ? [{ ...creditor, claims: local }] : [];
      }),
    };
    return {
      id: pool.id,
      label: pool.label.trim(),
      recipient: { name: pool.recipient.trim(), role: pool.recipientRole.trim() },
      input,
      result: reviewSingle(input, catalog, { pool: true, taxAllocations: taxByPool.get(pool.id) }),
    };
  });
  result.pools = runs;

  const jointByPool = new Map<string, Array<{ key: string; amount: bigint; basis?: JointAllocationBasis }>>();
  const sharedByPool = new Map<string, SharedAllocationInput[]>();
  const runAllPools = () => {
    for (const run of runs) {
      run.result = reviewSingle(run.input, catalog, {
        pool: true,
        taxAllocations: taxByPool.get(run.id),
        jointAllocations: jointByPool.get(run.id),
        sharedAllocations: sharedByPool.get(run.id),
      });
    }
  };
  const upsertShared = (poolId: string, entry: SharedAllocationInput) => {
    const list = sharedByPool.get(poolId) ?? [];
    const tierId = entry.partKinds.join(',');
    const idx = list.findIndex(item => item.key === entry.key && item.partKinds.join(',') === tierId);
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
    sharedByPool.set(poolId, list);
  };

  // Capture baseline case-level reported/admitted amounts before multi-pool scaling.
  const reportedByKey = new Map<string, bigint>();
  const fullAdmittedByKey = new Map<string, bigint>();
  const baselineDraftsByPool = new Map<string, NonNullable<SingleReview['draft']>>();
  for (const run of runs) {
    if (run.result.draft) baselineDraftsByPool.set(run.id, run.result.draft);
    for (const review of run.result.reviews) {
      if (taxKeys.has(review.key)) continue;
      if (!reportedByKey.has(review.key)) reportedByKey.set(review.key, review.reported);
      const prev = fullAdmittedByKey.get(review.key) ?? 0n;
      if (review.admitted > prev) fullAdmittedByKey.set(review.key, review.admitted);
    }
  }
  for (const tax of sharedTaxes) {
    reportedByKey.set(tax.key, tax.total);
    fullAdmittedByKey.set(tax.key, tax.total);
  }

  const collectReviews = () => {
    const reviews = new Map<string, Review>();
    for (const run of runs) {
      for (const review of run.result.reviews) {
        const previous = reviews.get(review.key);
        const issues = review.issues.map(message => run.label + ' · ' + message);
        const isTax = taxKeys.has(review.key);
        reviews.set(review.key, {
          ...review,
          creditorIndex: indexes.get(review.key)!,
          reported: reportedByKey.get(review.key) ?? review.reported,
          excluded: previous ? previous.excluded && review.excluded : review.excluded,
          admitted: review.admitted + (previous?.admitted ?? 0n),
          issues: [...(previous?.issues ?? []), ...issues],
        });
        if (!isTax && !previous && review.reasons.length && sharedMulti.some(s => s.key === review.key)) {
          reviews.get(review.key)!.reasons = [...review.reasons];
        }
      }
    }
    result.reviews = [...reviews.values()];
  };

  collectReviews();
  for (const run of runs) result.issues.push(...run.result.issues.map(issue => run.label + ' · ' + issue));
  if (runs.some(run => !run.result.draft)) return result;
  for (const tax of sharedTaxes) {
    if (result.reviews.find(row => row.key === tax.key)?.admitted !== tax.total)
      return fail('배당표 검산 실패 · 물건별 당해세 인정액 합계를 확인하세요.');
  }

  const sortByPoolId = (list: PoolReview[]) =>
    [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const allocateSharedTier = (
    partKinds: readonly PartKind[],
    kind: 'firstWage' | 'shared',
    useBaselineAmounts: boolean,
  ): Array<{ key: string; name: string; total: bigint; allocs: Map<string, bigint>; agencyTotal?: bigint; agencyAllocs?: Map<string, bigint> }> | string => {
    const entries: Array<{
      key: string;
      name: string;
      total: bigint;
      linked: PoolReview[];
      allocs: Map<string, bigint>;
      agencyTotal?: bigint;
      agencyAllocs?: Map<string, bigint>;
    }> = [];
    const sortedShared = [...sharedMulti].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    for (const item of sortedShared) {
      const linkIds = new Set(item.claim.poolLinks!.map(l => l.poolId));
      const linked = sortByPoolId(runs.filter(run => linkIds.has(run.id)));
      let total: bigint | undefined;
      let agencyTotal: bigint | undefined;
      const caps: bigint[] = [];
      let hasTierRow = false;
      for (const run of linked) {
        const draft = useBaselineAmounts ? baselineDraftsByPool.get(run.id)! : run.result.draft!;
        const matching = draft.rows.filter(r => r.claimKey === item.key && partKinds.includes(r.kind));
        if (!matching.length) {
          caps.push(0n);
          continue;
        }
        hasTierRow = true;
        const poolClaim = sumPoolAmounts(matching.map(r => r.claim));
        if (total !== undefined && poolClaim !== total) {
          return item.name + ' · 물건별 인정 채권액이 서로 다릅니다. 별도 검토하세요.';
        }
        total = poolClaim;
        if (kind === 'firstWage') {
          const ag = sumPoolAmounts(matching.map(r => r.agency ?? 0n));
          if (ag > 0n) agencyTotal = ag;
        }
        const minPriority = Math.min(...matching.map(r => r.priority));
        const seniorPaid = sumPoolAmounts(
          draft.rows.filter(r => r.priority < minPriority).map(r => r.paid),
        );
        caps.push(maxBig(0n, run.result.available - seniorPaid));
      }
      if (!hasTierRow || !total || total <= 0n) continue;
      const allocated = kind === 'firstWage'
        ? apportionCapped(total, caps, caps)
        : apportionByWeights(total, caps);
      const allocs = new Map<string, bigint>();
      linked.forEach((run, i) => allocs.set(run.id, allocated[i]));
      let agencyAllocs: Map<string, bigint> | undefined;
      if (kind === 'firstWage' && agencyTotal && agencyTotal > 0n) {
        const agSplit = apportionWon(agencyTotal, allocated);
        agencyAllocs = new Map<string, bigint>();
        linked.forEach((run, i) => agencyAllocs!.set(run.id, agSplit[i]));
      }
      entries.push({ key: item.key, name: item.name, total, linked, allocs, agencyTotal, agencyAllocs });
      for (const run of linked) {
        upsertShared(run.id, {
          key: item.key,
          name: item.name,
          kind,
          amount: allocs.get(run.id)!,
          total,
          partKinds,
          agency: agencyAllocs?.get(run.id),
        });
      }
    }
    if (!entries.length) return [];

    runAllPools();
    if (runs.some(run => !run.result.draft)) {
      return '공통 참가 채권 안분 중 배당표 계산에 실패했습니다. 개별 물건의 경합 관계를 확인하세요.';
    }

    // Iterative surplus redistribution so no linked pool keeps debtor surplus while a shared creditor is unpaid.
    for (let pass = 0; pass < runs.length + 2; pass++) {
      let changed = false;
      for (const entry of entries) {
        const paidByPool = new Map<string, bigint>();
        for (const run of entry.linked) {
          const paid = sumPoolAmounts(
            run.result.draft!.rows
              .filter(r => r.claimKey === entry.key && partKinds.includes(r.kind))
              .map(r => r.paid),
          );
          paidByPool.set(run.id, paid);
        }
        const totalPaid = sumPoolAmounts([...paidByPool.values()]);
        const shortfall = entry.total - totalPaid;
        if (shortfall <= 0n) continue;
        const surplusPools = entry.linked.filter(run => run.result.draft!.remainder > 0n);
        if (!surplusPools.length) continue;

        // Keep tight pools at their capacity-ratio share so single-pool creditors receive
        // no windfall and shortfall is absorbed strictly from linked surplus pools.
        const extraWeights = surplusPools.map(run => run.result.draft!.remainder);
        const totalSurplus = sumPoolAmounts(extraWeights);
        const absorb = shortfall < totalSurplus ? shortfall : totalSurplus;
        const extras = apportionByWeights(absorb, extraWeights);
        surplusPools.forEach((run, i) => {
          entry.allocs.set(run.id, entry.allocs.get(run.id)! + extras[i]);
        });
        if (kind === 'firstWage' && entry.agencyTotal && entry.agencyTotal > 0n) {
          const vec = entry.linked.map(run => entry.allocs.get(run.id)!);
          const agSplit = apportionWon(entry.agencyTotal, vec);
          entry.agencyAllocs = new Map<string, bigint>();
          entry.linked.forEach((run, i) => entry.agencyAllocs!.set(run.id, agSplit[i]));
        }
        for (const run of entry.linked) {
          upsertShared(run.id, {
            key: entry.key,
            name: entry.name,
            kind,
            amount: entry.allocs.get(run.id)!,
            total: entry.total,
            partKinds,
            agency: entry.agencyAllocs?.get(run.id),
          });
        }
        changed = true;
      }
      if (!changed) break;
      runAllPools();
      if (runs.some(run => !run.result.draft)) {
        return '공통 참가 채권 잔여금 재배분 중 배당표 계산에 실패했습니다.';
      }
    }
    return entries;
  };

  // Stage 3: Multi-property first-priority wages (Civil Code §368(1) analogy)
  const firstWageResult = allocateSharedTier(['firstWage'], 'firstWage', true);
  if (typeof firstWageResult === 'string') return fail(firstWageResult);

  // Stage 4: Multiple joint mortgages (sequential simultaneous distribution)
  if (joints.length > 0) {
    const edges: [string, string][] = [];
    for (const run of runs) {
      const present = run.result.draft!.rows.filter(row => row.claimKey && jointKeys.has(row.claimKey));
      for (let i = 0; i < present.length; i++) {
        for (let j = i + 1; j < present.length; j++) {
          const a = present[i];
          const b = present[j];
          if (a.claimKey === b.claimKey) continue;
          if (a.priority === b.priority)
            return fail('공동저당끼리 동순위 경합이 있어 자동 계산할 수 없습니다. 별도 검토하세요.');
          edges.push(a.priority < b.priority ? [a.claimKey!, b.claimKey!] : [b.claimKey!, a.claimKey!]);
        }
      }
    }
    const orderedJointKeys = orderJointMortgages(joints.map(j => j.key), edges);
    if (!orderedJointKeys)
      return fail('물건마다 공동저당의 선후순위가 교차하여 자동 계산할 수 없습니다. 별도 검토하세요.');

    for (const jointKey of orderedJointKeys) {
      const jointItem = joints.find(j => j.key === jointKey)!;
      const jointPoolSet = new Set(jointItem.claim.poolLinks!.map(link => link.poolId));
      const linked = sortByPoolId(runs.filter(run => jointPoolSet.has(run.id)));
      const capacities: bigint[] = [];
      let claimAmount: bigint | undefined;
      for (const run of linked) {
        const draft = run.result.draft!;
        const rows = draft.rows.filter(row => row.claimKey === jointKey);
        const row = rows[0];
        if (rows.length !== 1 || row.kind !== 'mortgage' || row.derivativeKind || draft.movements?.length ||
            draft.rows.some(other => other !== row && other.priority === row.priority) ||
            (claimAmount !== undefined && row.claim !== claimAmount))
          return fail('공동저당과 동순위·별도 지급·복합 안분이 경합하거나 물건별 인정액이 다릅니다. 별도 검토하세요.');
        if (draft.rows.some(other => other.claimKey && sharedMulti.some(s => s.key === other.claimKey) &&
            other.kind !== 'firstWage' && other.priority <= row.priority))
          return fail('여러 물건에 걸친 조세·가압류가 공동저당보다 선순위이거나 동순위로 경합합니다. 별도 검토하세요.');
        claimAmount = row.claim;
        capacities.push(maxBig(0n, run.result.available - sumPoolAmounts(
          draft.rows.filter(other => other.priority < row.priority).map(other => other.paid),
        )));
      }
      const allocated = allocateJointByOwner(
        claimAmount!,
        linked.map((run, index) => ({
          id: run.id,
          ownerType: ownerTypeByPool.get(run.id)!,
          capacity: capacities[index],
        })),
      );
      for (const [index, run] of linked.entries()) {
        const entry = allocated[index];
        const jList = jointByPool.get(run.id) ?? [];
        jList.push({ key: jointKey, amount: entry.allocation, basis: entry.basis });
        jointByPool.set(run.id, jList);
        run.joints = [...(run.joints ?? []), {
          key: jointKey,
          name: namesByKey.get(jointKey) ?? jointItem.name,
          capacity: entry.capacity,
          allocation: entry.allocation,
          ownerType: entry.ownerType,
          basis: entry.basis,
        }];
        run.result = reviewSingle(run.input, catalog, {
          pool: true,
          taxAllocations: taxByPool.get(run.id),
          jointAllocations: jointByPool.get(run.id),
          sharedAllocations: sharedByPool.get(run.id),
        });
        const allocatedDraft = run.result.draft;
        const sharedRow = allocatedDraft?.rows.find(row => row.claimKey === jointKey);
        if (!allocatedDraft || allocatedDraft.movements?.length)
          return fail(run.label + ' · 공동저당의 배정액과 선순위 공제액을 검산할 수 없습니다.');
        if (entry.allocation > 0n) {
          if (!sharedRow || sharedRow.paid !== entry.allocation ||
              maxBig(0n, run.result.available - sumPoolAmounts(allocatedDraft.rows
                .filter(row => row.priority < sharedRow.priority).map(row => row.paid))) !== entry.capacity)
            return fail(run.label + ' · 공동저당의 배정액과 선순위 공제액을 검산할 수 없습니다.');
        } else if (sharedRow) {
          return fail(run.label + ' · 공동저당 0원 배정 검산에 실패했습니다.');
        }
        if (run.joints.length === 1) {
          run.joint = { capacity: run.joints[0].capacity, allocation: run.joints[0].allocation };
        }
      }
    }
  }

  // Stage 5: Shared subordinate/general claims (Option A: remaining capacity proportional + surplus redistribution)
  const sharedTiers: Array<readonly PartKind[]> = [
    ['wage'],
    ['tax', 'charge'],
    ['provisional', 'general'],
  ];
  for (const tier of sharedTiers) {
    const tierResult = allocateSharedTier(tier, 'shared', false);
    if (typeof tierResult === 'string') return fail(tierResult);
  }

  // Populate per-pool shared allocation summaries for reporting & snapshots.
  for (const run of runs) {
    const allocatedList = sharedByPool.get(run.id);
    if (!allocatedList?.length) continue;
    const summaries: SharedPoolAllocation[] = [];
    for (const item of allocatedList) {
      const paid = sumPoolAmounts(
        run.result.draft!.rows
          .filter(r => r.claimKey === item.key && item.partKinds.includes(r.kind))
          .map(r => r.paid),
      );
      if (item.amount > 0n || paid > 0n) {
        summaries.push({
          key: item.key,
          name: item.name,
          kind: item.kind,
          total: item.total,
          allocated: item.amount,
          paid,
        });
      }
    }
    if (summaries.length) run.sharedAllocations = summaries;
  }

  // Stage 6: Post-Stage-5 joint mortgage stability check & global invariants
  if (joints.length > 0) {
    for (const run of runs) {
      for (const j of run.joints ?? []) {
        const row = run.result.draft!.rows.find(r => r.claimKey === j.key);
        if (j.allocation > 0n) {
          if (!row || row.paid !== j.allocation)
            return fail('여러 물건에 걸친 조세·가압류가 공동저당보다 선순위이거나 동순위로 경합합니다. 별도 검토하세요.');
        } else if (row) {
          return fail('여러 물건에 걸친 권리가 공동저당 배정액에 영향을 주었습니다. 별도 검토하세요.');
        }
      }
    }
  }

  collectReviews();
  for (const tax of sharedTaxes) {
    if (result.reviews.find(row => row.key === tax.key)?.admitted !== tax.total)
      return fail('배당표 검산 실패 · 물건별 당해세 인정액 합계를 확인하세요.');
  }

  const paidTotalsByKey = new Map<string, bigint>();
  const payouts = new Map<string, bigint>();
  const drafts = runs.map(run => run.result.draft!);
  for (const run of runs) {
    if (run.result.draft!.remainder > 0n && (!run.recipient.name || !run.recipient.role))
      return fail(run.label + ' · 잉여금 귀속자와 자격을 입력하세요.');
    for (const row of run.result.draft!.rows) {
      if (row.claimKey) {
        paidTotalsByKey.set(row.claimKey, (paidTotalsByKey.get(row.claimKey) ?? 0n) + row.paid);
      }
    }
    for (const payout of run.result.draft!.payouts ?? [])
      payouts.set(payout.name, (payouts.get(payout.name) ?? 0n) + payout.amount);
  }
  for (const [key, totalPaid] of paidTotalsByKey) {
    const cap = fullAdmittedByKey.get(key);
    if (cap !== undefined && totalPaid > cap)
      return fail('배당표 검산 실패 · 공통 참가 채권의 합산 배당액이 인정액을 초과했습니다.');
  }
  const distributed = sumPoolAmounts(drafts.map(draft => draft.distributed));
  const remainder = sumPoolAmounts(drafts.map(draft => draft.remainder));
  const deposit = sumPoolAmounts(drafts.map(draft => draft.deposit ?? 0n));
  if (distributed + remainder !== result.available || sumPoolAmounts([...payouts.values()]) + deposit !== distributed)
    return fail('배당표 검산 실패 · 물건별 지급액·공탁액·잉여금 합계를 확인하세요.');
  result.draft = {
    rows: drafts.flatMap(draft => draft.rows), distributed, remainder, deposit,
    payout: distributed - deposit, payouts: [...payouts].map(([name, amount]) => ({ name, amount })),
  };
  return result;
}
