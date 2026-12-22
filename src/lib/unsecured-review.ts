import type { AuctionCaseV2, AuctionClaimV2 } from './auction-distribution-v2';

export type EntryStatus = 'candidate' | 'review' | 'excluded';
export type Settlement = 'pay' | 'deposit' | 'review';
export type ClaimSlice = {
  kind:
    | 'tax'
    | 'propertyTax'
    | 'wageTop'
    | 'wageOther'
    | 'wageDelay'
    | 'ordinary'
    | 'attachment'
    | 'secured'
    | 'excess'
    | 'small'
    | 'lease'
    | 'unsupported';
  amount?: bigint;
  status: EntryStatus;
  reason: string;
  settlement: Settlement;
  rankDate?: string;
  midnight?: boolean;
  surplusOnly?: boolean;
};
export const money = (s: string) => (/^\d{1,15}$/.test(s) ? BigInt(s) : undefined);
export const minimum = (a: bigint, b: bigint) => (a < b ? a : b);
export function value(c: AuctionClaimV2, key: string) {
  const f = c.facts[key];
  return f && f.status !== 'notApplicable' ? f.value.trim() : '';
}

export function simpleInterest(principal: bigint, rate: string, start: string, end: string) {
  if (!/^\d{1,3}(\.\d{1,6})?$/.test(rate) || !start || !end || start > end) return;
  const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  if (!Number.isSafeInteger(days) || days < 1) return;
  const [whole, fraction = ''] = rate.split('.');
  const units = BigInt(whole + fraction.padEnd(6, '0'));
  return { days, amount: (principal * units * BigInt(days)) / 36500000000n };
}

export function receiptOrder(date: string, receipt: string, other: string, otherReceipt: string) {
  if (!date || !other) return;
  if (date !== other) return date < other ? -1 : 1;
  const a = money(receipt),
    b = money(otherReceipt);
  if (!a || !b || a === b) return;
  return a < b ? -1 : 1;
}

export function reviewGeneral(data: AuctionCaseV2, c: AuctionClaimV2) {
  const v = (k: string) => value(c, k);
  const issues: string[] = [],
    notes: string[] = [];
  const auction = c.participationRoute === 'auction';
  const filed = auction ? c.auctionApplicationDate : c.demandDate;
  const deadline = data.demandDeadline;
  const title = v('titleObtainedDate');
  if (
    (data.firstRegistrationDate && deadline && deadline < data.firstRegistrationDate) ||
    (data.distributionDate && deadline > data.distributionDate)
  )
    issues.push('경매 일정의 선후를 확인하세요.');
  if (!auction && filed && data.firstRegistrationDate && filed < data.firstRegistrationDate)
    issues.push('경매개시 전 요구의 유효성을 검토하세요.');
  let excluded = '';
  if (!auction && c.participationRoute !== 'demand') issues.push('경매신청 또는 배당요구 경로를 선택하세요.');
  else if (!filed || !deadline) issues.push('신청·요구일과 배당요구 종기를 입력하세요.');
  else if (filed > deadline) excluded = '배당요구 종기 경과 · 해당 경로 제외';
  else notes.push(auction ? '종기 내 경매신청' : '종기 내 배당요구');
  if (!v('titleType') || v('executoryCopy') !== 'yes' || !title) issues.push('집행권원 종류·집행력·취득일 확인 필요');
  if (title && deadline && title > deadline) excluded = '종기 후 집행력 취득 · 일반채권 경로 제외';
  if (title && filed && title > filed) {
    if (auction || !c.evidenceSubmittedDate || c.evidenceSubmittedDate < title || c.evidenceSubmittedDate > deadline)
      issues.push('신청 당시 집행력 또는 종기 내 보완 서류 확인 필요');
    else notes.push('요구 후 종기 내 집행권원 보완 · 2012다96045');
  }
  if (v('ordinaryRight') !== 'yes') issues.push('집행권원의 실질이 임금 등 우선권 있는 채권인지 확인하세요.');
  if (data.ownershipTransferDate && filed >= data.ownershipTransferDate) issues.push('소유권 이전과 책임재산 확인 필요');
  const principal = money(c.claimedPrincipal);
  const only = v('principalOnly');
  if (!only || !v('limited')) issues.push('원금 한정 여부와 일부 청구 여부를 확인하세요.');
  let interest = money(c.claimedInterest),
    costs = money(c.claimedCosts);
  if (only === 'yes') {
    interest = 0n;
    costs = 0n;
    notes.push('원금만 청구하여 이자와 비용 제외');
  } else {
    if (v('interestAllowed') === 'no') {
      interest = 0n;
      notes.push('이자 청구 근거 없음 · 이자 제외');
    } else if (v('calculateInterest') === 'yes') {
      const end = v('interestEnd') || data.distributionDate;
      const calc =
        principal !== undefined && data.distributionDate && end <= data.distributionDate
          ? simpleInterest(principal, v('interestRate'), v('interestStart'), end)
          : undefined;
      interest = calc?.amount;
      if (!calc) issues.push('연이율·기산일·종료일과 배당기일을 확인하세요.');
      else {
        notes.push('연 ' + v('interestRate') + '% × ' + calc.days + '일 ÷ 365 · 신고 이자와 중복 합산하지 않음');
        if (c.claimedInterest && money(c.claimedInterest) !== interest) issues.push('신고 이자와 계산액이 다릅니다.');
      }
    }
    if (interest && v('interestAllowed') !== 'yes') issues.push('집행권원과 청구 문구의 이자 범위 확인 필요');
    if (costs && v('costAllowed') === 'no') {
      costs = 0n;
      notes.push('별도 청구할 수 없는 비용 제외');
    }
    if (costs && v('costAllowed') !== 'yes') issues.push('비용 인정 근거와 집행비용 중복 여부 확인 필요');
  }
  const total =
    principal === undefined || interest === undefined || costs === undefined ? undefined : principal + interest + costs;
  if (!total) issues.push('원금·이자·비용을 확인하세요. 해당 없는 금액은 0원으로 입력하세요.');
  const initial = money(c.initialRequestedAmount);
  let base = total,
    extra = 0n;
  if (v('limited') === 'yes') {
    if (!initial || total === undefined) {
      issues.push('한정 청구한 최초 신청액을 입력하세요.');
      base = undefined;
    } else {
      base = minimum(initial, total);
      notes.push('최초 청구액 한도 적용');
      const later = money(c.laterStatementAmount);
      if (v('extension') === 'yes') {
        if (!auction || !later || !c.laterStatementDate || !deadline || c.laterStatementDate < filed || later < initial)
          issues.push('추가 배당요구의 경로·총액·제출일을 확인하세요.');
        else if (c.laterStatementDate > deadline) notes.push('종기 후 증액분 제외');
        else {
          extra = minimum(total, later) - base;
          notes.push('종기 내 적법한 추가 요구분만 분리 · 83마393');
        }
      } else if (later && later > initial && !v('extension')) issues.push('후속 증액분의 배당요구 여부 확인 필요');
    }
  } else if (initial && principal && initial < principal)
    issues.push('최초 신청액이 원금보다 작습니다. 한정 청구 여부를 확인하세요.');
  if (c.events.length) issues.push('변동 내역은 자동 가감하지 않습니다. 잔액을 확인하세요.');
  const status: EntryStatus = excluded ? 'excluded' : issues.length ? 'review' : 'candidate';
  const reason = excluded || [...issues, ...notes].join(' · ');
  const parts: ClaimSlice[] = [
    { kind: 'ordinary', status, amount: base, reason, settlement: status === 'candidate' ? 'pay' : 'review' },
  ];
  if (extra)
    parts.push({
      kind: 'ordinary',
      status,
      amount: extra,
      reason: '추가 배당요구분 · 83마393',
      settlement: status === 'candidate' ? 'pay' : 'review',
    });
  return { principal, interest, costs, total, parts, relations: [] };
}

export function reviewProvisional(data: AuctionCaseV2, c: AuctionClaimV2) {
  const v = (k: string) => value(c, k);
  const issues: string[] = [],
    notes: string[] = [];
  const date = v('registrationDate'),
    deadline = data.demandDeadline,
    opening = data.firstRegistrationDate;
  const order = receiptOrder(date, v('registrationReceipt'), opening, v('openingReceipt'));
  const converted = v('convertedToExecution') === 'yes';
  const convertedDate = c.auctionApplicationDate.trim();
  const convertedDateValid =
    converted &&
    !!convertedDate &&
    (!date || convertedDate >= date) &&
    (!data.distributionDate || convertedDate <= data.distributionDate);
  const convertedTimely = convertedDateValid && !!deadline && convertedDate <= deadline;
  const submitted = v('titleSubmittedDate'),
    obtained = v('titleObtainedDate');
  const proof = !!submitted && !!obtained && obtained <= submitted;
  const expanded = proof && !!deadline && submitted <= deadline && v('titleAttached') === 'yes';
  let excluded = '';
  if (!order) issues.push('가압류와 개시결정의 등기일 및 같은 날 접수번호 확인 필요');
  else if (order < 0) notes.push(convertedDateValid ? '선행 가압류 · 본압류 이전' : '선행 가압류 · 별도 요구 불필요');
  else if (!deadline) issues.push('배당요구 종기 확인 필요');
  else if (date > deadline) excluded = '종기 후 가압류 집행';
  else if (converted && !convertedDate) {
    // 본압류 이전일 미입력 오류는 아래에서 별도 안내
  } else if (convertedTimely) notes.push('후행 가압류 · 종기 내 본압류 이전(경매신청)');
  else if (v('demandFiled') === 'no' && c.demandDate) issues.push('배당요구 여부와 날짜 불일치');
  else if (v('demandFiled') === 'no' || c.demandDate > deadline)
    excluded = converted ? '후행 가압류 · 종기 내 본압류 이전 또는 배당요구 없음' : '후행 가압류 · 종기 내 요구 없음';
  else if (!c.demandDate) issues.push('후행 가압류의 배당요구일 확인 필요');
  else
    notes.push(
      c.demandDate < date ? '종기 내 가압류 집행으로 선행 요구 하자 보완 검토 · 2003다27696' : '후행 가압류 · 종기 내 요구',
    );
  if (excluded && expanded) {
    issues.push(excluded + ' · 집행권원에 의한 별도 참가 경로를 검토하세요.');
    excluded = '';
  }
  if ((deadline && deadline < opening) || (data.distributionDate && deadline > data.distributionDate))
    issues.push('경매 일정의 선후를 확인하세요.');
  if (c.events.length) issues.push('변동 내역은 자동 가감하지 않습니다. 잔액을 확인하세요.');
  if (order === 1 && c.demandDate && c.demandDate < opening) issues.push('경매개시 전 요구의 유효성을 검토하세요.');
  if (data.ownershipTransferDate && date <= data.ownershipTransferDate)
    issues.push('가압류 후 소유권 이전 · 전소유자 책임재산 범위 검토');
  if (v('ordinaryRight') !== 'yes') issues.push('피보전채권 성격과 우선변제권 소명 여부 확인 필요');
  if (!v('convertedToExecution')) issues.push('본압류 이전 여부 확인 필요');
  if (converted) {
    if (!convertedDate) issues.push('본압류 이전일(경매신청일)을 입력하세요.');
    else if (date && convertedDate < date) issues.push('본압류 이전일은 가압류 등기일 이후여야 합니다.');
    else if (data.distributionDate && convertedDate > data.distributionDate)
      issues.push('본압류 이전일은 배당기일 이전이어야 합니다.');
  }
  if ((submitted && !proof) || (v('titleAttached') === 'yes' && !proof)) issues.push('집행권원 취득일·제출일 확인 필요');
  if (proof && submitted <= deadline && !v('titleAttached')) issues.push('종기 내 집행권원 첨부 신고의 적법성 확인 필요');
  if (proof && submitted > deadline) notes.push('종기 후 집행권원 제출 · 가압류 한도 유지');
  const face = money(v('faceAmount')),
    principal = money(c.claimedPrincipal),
    interest = money(c.claimedInterest),
    costs = money(c.claimedCosts);
  const total =
    principal === undefined || interest === undefined || costs === undefined ? undefined : principal + interest + costs;
  const hasClaimed = Boolean(
    c.claimedPrincipal.trim() ||
      (c.claimedInterest.trim() && c.claimedInterest.trim() !== '0') ||
      (c.claimedCosts.trim() && c.claimedCosts.trim() !== '0'),
  );
  const hasReported = v('reported') === 'yes' || (converted && hasClaimed);
  const convertedExpanded = convertedTimely && hasReported;
  const canExpand = expanded || convertedExpanded;
  if (!face) issues.push('가압류 청구금액을 확인하세요.');
  let base = face && total !== undefined ? minimum(face, total) : undefined;
  if (converted && !hasReported) {
    base = face;
    notes.push('본압류 이전 · 가압류 청구금액 적용');
  } else if (v('reported') === 'no' && !hasReported && !canExpand) {
    base = face;
    notes.push('미신고 · 가압류 청구액 잠정 적용');
    if (total !== undefined && face && total < face)
      issues.push('입력 채권액이 청구액보다 작습니다. 미신고 여부를 확인하세요.');
  } else if (!total || !hasReported) issues.push('신고 여부와 원금·이자·비용 확인 필요');
  if (face && total !== undefined && total > face && !canExpand)
    notes.push(converted ? '종기 후 본압류 이전 · 가압류 한도 유지' : '가압류 청구금액 한도 적용 · 초과분 제외');
  if (convertedExpanded && face && total !== undefined && total > face)
    notes.push('종기 내 본압류 이전 · 초과분 일반채권 분리');
  else if (expanded) notes.push('종기 내 동일 채권 집행권원 첨부 신고');
  const payout =
    convertedDateValid ||
    (proof && !!data.distributionDate && submitted <= data.distributionDate && v('paymentProof') === 'yes');
  let settlement: Settlement = payout ? 'pay' : 'deposit';
  if (
    (v('depositStatus') === 'yes' && payout) ||
    (v('depositStatus') === 'no' && !payout) ||
    (v('paymentProof') === 'yes' && !proof)
  ) {
    settlement = 'review';
    issues.push('공탁 검토 표시와 지급 증빙을 대조하세요.');
  }
  if (!payout && v('paymentProof') === 'yes' && !data.distributionDate) issues.push('지급 증빙과 배당기일 확인 필요');
  const status: EntryStatus = excluded ? 'excluded' : issues.length ? 'review' : 'candidate';
  const parts: ClaimSlice[] = [
    {
      kind: 'attachment',
      amount: base,
      rankDate: date,
      status,
      reason: [excluded, ...issues, ...notes].filter(Boolean).join(' · '),
      settlement: status === 'candidate' ? settlement : 'review',
    },
  ];
  if (canExpand && face && total && total > face) {
    const beyond = total - face;
    const uncertain = !!costs || !!excluded;
    parts.push({
      kind: 'ordinary',
      amount: beyond,
      status: uncertain ? 'review' : status,
      settlement: uncertain || status !== 'candidate' ? 'review' : settlement,
      reason: uncertain
        ? '초과분의 비용·별도 참가 범위 확인'
        : convertedExpanded
          ? '본압류 이전 초과분 · 가압류 선행 효력 제외'
          : '집행권원상 초과분 · 가압류 선행 효력 제외',
    });
  }
  const relations = data.creditors.flatMap((creditor, i) =>
    creditor.claims.flatMap((item, j) => {
      if (item.kind !== 'mortgage') return [];
      const compared = receiptOrder(
        date,
        v('registrationReceipt'),
        value(item, 'registrationDate'),
        value(item, 'registrationReceipt'),
      );
      return [
        {
          creditorId: creditor.id,
          claimId: item.id,
          name: (creditor.name || '채권자 ' + (i + 1)) + ' #' + (j + 1),
          relation:
            !compared || status !== 'candidate'
              ? '검토 필요'
              : compared < 0
                ? '선행 가압류 한도에서 동순위 후보'
                : '담보권 선순위 후보',
        },
      ];
    }),
  );
  return { principal, interest, costs, total, parts, relations };
}
