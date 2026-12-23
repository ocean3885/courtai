import { receiptOrder } from './unsecured-review';
import type { AuctionCaseV2, AuctionClaimV2 } from './auction-distribution-v2';
import { linkedDerivatives } from './auction/derivative';
import { mortgageValue } from './mortgage-fields';

const min = (a: bigint, b: bigint) => (a < b ? a : b);
const positive = (n: bigint) => (n > 0n ? n : 0n);
const amount = (value: string) => (/^\d{1,15}$/.test(value) ? BigInt(value) : undefined);
const sum = (...parts: (bigint | undefined)[]) =>
  parts.some((p) => p === undefined) ? undefined : parts.reduce<bigint>((a, b) => a + b!, 0n);
const validDate = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s);

function participation(data: AuctionCaseV2, c: AuctionClaimV2) {
  const v = (key: string) => mortgageValue(c, key);
  const own = v('ownAuction');
  const start = data.firstRegistrationDate;
  const date = v('registrationDate');
  const deadline = data.demandDeadline;
  function decision(status: 'candidate' | 'excluded' | 'review', reason: string) {
    return { status, reason };
  }
  const review = (reason: string) => decision('review', reason);
  if (!validDate(date) || !validDate(start)) return review('설정등기일과 첫 경매개시결정 등기일을 확인하세요.');
  if (!own || v('extinguished') !== 'yes') return review('매각 소멸 여부와 경매신청 여부를 확인하세요.');
  if (deadline && deadline < start) return review('배당요구 종기가 개시결정등기보다 앞섭니다.');
  if (own === 'yes') {
    if (!validDate(c.auctionApplicationDate) || !validDate(deadline)) return review('신청일과 배당요구 종기가 필요합니다.');
    if (c.auctionApplicationDate < date || c.auctionApplicationDate > deadline)
      return review('신청 시점과 별도 참가 근거를 검토하세요.');
    return decision('candidate', '종기 내 이 담보권으로 경매신청');
  }
  if (c.participationRoute === 'auction') return review('경매신청 여부와 참가 경로가 일치하지 않습니다.');
  const order = receiptOrder(date, v('registrationReceipt'), start, v('openingReceipt'));
  if (!order) return review('같은 날 등기되어 두 접수번호의 선후 확인이 필요합니다.');
  if (order < 0) return decision('candidate', '개시결정 등기 전 설정 · 매각 소멸');
  if (v('demandFiled') === 'no')
    return c.demandDate || c.participationRoute === 'other'
      ? review('미제출 표시와 요구일 또는 별도 참가 근거를 대조하세요.')
      : decision('excluded', '후행 등기 · 배당요구 미제출 경로 제외');
  if (!validDate(deadline) || !validDate(c.demandDate)) return review('후행 등기입니다. 배당요구일과 종기를 확인하세요.');
  if (c.demandDate < date) return review('배당요구가 설정등기보다 앞섭니다.');
  if (c.demandDate > deadline)
    return c.participationRoute === 'other'
      ? review('종기 후 요구 · 별도 참가 근거 확인')
      : decision('excluded', '종기 후 배당요구 · 이 참가 경로 제외');
  return decision('candidate', '후행 등기 · 종기 내 배당요구');
}

function classifyExcess(data: AuctionCaseV2, c: AuctionClaimV2, excess: bigint | undefined) {
  function decision(route: 'excluded' | 'surplus' | 'ordinary' | 'review', reason: string) {
    return { route, reason };
  }
  if (excess === undefined) return decision('review', '산정 대기');
  if (!excess) return decision('excluded', '초과분 없음');
  const v = (key: string) => mortgageValue(c, key);
  if (v('sameDebtor') === 'no' || v('thirdOwner') === 'yes')
    return decision('excluded', '물상보증인·제3취득자 보호 · 이 부동산 잉여금 충당 제외');
  if (v('sameDebtor') !== 'yes' || v('thirdOwner') !== 'no')
    return decision('review', '설정자·채무자 동일성 및 제3취득자 확인 필요');
  if (v('excessClaimed') === 'no') return decision('excluded', '초과분 미청구 · 별도 배당 없음');
  if (v('excessClaimed') !== 'yes') return decision('review', '초과분 청구 여부 확인 필요');
  if (v('competing') === 'no') return decision('surplus', '다른 배당채권자가 없을 때 잉여금 범위에서 충당 검토');
  if (v('competing') !== 'yes') return decision('review', '다른 참가 채권자 확인 필요');
  if (v('extraBasis') === 'no') return decision('excluded', '별도 참가 근거 없음 · 일반채권 배당 제외');
  if (v('extraBasis') !== 'yes' || !validDate(v('extraDemand')) || !validDate(data.demandDeadline))
    return decision('review', '별도 일반채권 참가 근거와 배당요구일 확인 필요');
  return v('extraDemand') <= data.demandDeadline
    ? decision('ordinary', '일반채권 안분 후보 · 별도 참가 근거 대조')
    : decision('excluded', '종기 경과 · 초과분 배당요구 경로 제외');
}

export function reviewMortgage(data: AuctionCaseV2, c: AuctionClaimV2) {
  const v = (key: string) => mortgageValue(c, key);
  const money = (key: string) => amount(v(key));
  const issues: string[] = [];
  const entry = participation(data, c);
  const type = v('mortgageType');
  const maximum = type === 'maximum';
  const ordinary = type === 'ordinary';
  const own = v('ownAuction');
  const scope = v('scope');
  if (!type) issues.push('일반 저당권과 근저당권 중 유형을 선택하세요.');
  if (entry.status !== 'candidate') issues.push(entry.reason);
  if (v('jointMortgage') === 'yes') {
    issues.push('공동저당(동시·이시배당)은 공동담보 가액 안분과 차순위자 대위를 별도 검토해야 합니다.');
  }
  const owner = data.creditors.find((cr) => cr.claims.includes(c));
  const linked = data.editor === 'unified' && owner ? linkedDerivatives(data, owner.id, c.id) : [];
  if (v('partialTransfer') === 'yes') {
    if (linked.length === 0) issues.push('일부 이전·질권 부기등기 여부와 수령자를 별도 확인하세요.');
    else if (linked.length > 1) issues.push('동일 담보권에 복수의 질권·대위권이 경합합니다. 개별 검토가 필요합니다.');
  } else if (v('partialTransfer') !== 'no') {
    issues.push('일부 이전·질권 부기등기 여부와 수령자를 별도 확인하세요.');
  }
  if (!v('statementFiled')) issues.push('채권계산서 제출 여부를 확인하세요.');
  if (v('statementFiled') === 'no') issues.push('계산서 미제출 · 등기액 적용 가능성과 실제 채권 증빙을 검토하세요.');
  if (v('statementFiled') === 'yes' && !c.laterStatementDate) issues.push('상세 내역에서 채권계산서 제출일을 확인하세요.');
  const inferred = own === 'yes' ? c.auctionApplicationDate : own === 'no' ? data.salePaymentDate : '';
  let fixedDate = maximum && validDate(inferred) ? inferred : '';
  let fixedReason = own === 'yes' ? '경매신청일' : '매각대금 완납일';
  if (maximum && v('claimFixedDate')) {
    const explicit = v('claimFixedDate');
    if (!validDate(explicit) || !v('fixedReason') || (fixedDate && explicit > fixedDate)) {
      issues.push('별도 확정일과 근거를 확인하세요. 원칙적 확정일보다 늦은 날짜는 적용하지 않습니다.');
      fixedDate = '';
    } else {
      fixedDate = explicit;
      fixedReason = v('fixedReason');
    }
  }
  if (maximum && !fixedDate) issues.push('경매신청일 또는 매각대금 완납일과 별도 확정사유를 확인하세요.');
  if (maximum && fixedDate && fixedDate < v('registrationDate')) {
    issues.push('확정일이 설정등기보다 앞섭니다.');
    fixedDate = '';
  }
  if (data.salePaymentDate && data.distributionDate && data.salePaymentDate > data.distributionDate)
    issues.push('매각대금 지급일이 배당기일보다 늦습니다.');
  if (c.amountAsOf && data.distributionDate && c.amountAsOf !== data.distributionDate)
    issues.push('이자 산정 기준일과 배당기일이 다릅니다.');
  const principal = money('securedPrincipal');
  const interest = money('contractInterest'),
    delay = money('delayInterest'),
    penalty = money('penalty');
  const actual = sum(principal, interest, delay, penalty);
  if (actual === undefined) issues.push('원금·약정이자·지연손해금·위약금을 입력하세요. 없는 금액은 0원으로 표시하세요.');
  if (money('securedInterest') !== undefined && money('securedInterest') !== sum(interest, delay))
    issues.push('기존 이자 합계와 분리 입력한 금액을 대조하세요.');
  if (c.laterStatementAmount && actual !== undefined && amount(c.laterStatementAmount) !== actual)
    issues.push('후속 채권계산서 금액과 입력 합계가 다릅니다.');
  if (c.claimedPrincipal && principal !== amount(c.claimedPrincipal))
    issues.push('신고 원금과 실제 원금의 차이를 확인하세요.');
  let after = 0n,
    loans = 0n;
  let eligiblePrincipal = principal;
  for (const event of c.events) {
    if (event.kind !== 'additionalLoan') {
      issues.push('기타 변동 내역은 자동 가감하지 않습니다. 원금 반영 여부를 확인하세요.');
      continue;
    }
    const balance = amount(event.amount);
    if (!maximum || balance === undefined || !fixedDate || !validDate(event.date) || event.date === fixedDate) {
      issues.push('추가 대출의 잔액과 발생일을 확인하세요. 확정일 당일 대출은 선후 검토가 필요합니다.');
      eligiblePrincipal = undefined;
      continue;
    }
    loans += balance;
    if (event.date > fixedDate) after += balance;
  }
  if (principal !== undefined && loans > principal) {
    issues.push('추가 대출 잔액 합계가 원금을 초과합니다.');
    eligiblePrincipal = undefined;
  }
  if (eligiblePrincipal !== undefined) eligiblePrincipal -= after;
  if (after) issues.push('확정 후 원금을 제외했습니다. 부대채권에서도 해당 대출분을 제외했는지 확인하세요.');
  const ceiling = money(maximum ? 'maximumAmount' : 'registeredPrincipal');
  if (type && !ceiling) issues.push(maximum ? '채권최고액을 확인하세요.' : '등기된 채권 원금을 확인하세요.');
  let allowedInterest = interest;
  let allowedDelay = delay;
  let allowedPenalty = penalty;
  if (ordinary) {
    if (eligiblePrincipal !== undefined && ceiling) eligiblePrincipal = min(eligiblePrincipal, ceiling);
    allowedDelay = delay === 0n ? 0n : money('annualDelay');
    if (allowedDelay === undefined || delay === undefined || allowedDelay > delay) {
      allowedDelay = undefined;
      issues.push('지연손해금 중 민법 제360조의 1년분 제한을 적용한 금액을 입력하세요.');
    }
    const hasAccessory = (interest !== undefined && interest > 0n) || (penalty !== undefined && penalty > 0n);
    const interestReg = v('interestRegistered');
    if (hasAccessory) {
      if (interestReg === 'no') {
        allowedInterest = 0n;
        allowedPenalty = 0n;
        issues.push('미등기 약정이자·위약금은 일반 저당권 우선변제 범위에서 제외했습니다.');
      } else if (interestReg === 'yes') {
        issues.push('일반 저당권은 등기된 이자·위약금 등 담보 범위를 확인하세요.');
      } else {
        allowedInterest = undefined;
        allowedPenalty = undefined;
        issues.push('일반 저당권의 약정이자·위약금 등기(등록) 여부를 확인하세요.');
      }
    } else {
      issues.push('일반 저당권은 등기된 이자·위약금 등 담보 범위를 확인하세요.');
    }
  }
  const collateral =
    type && ceiling && (!maximum || fixedDate)
      ? sum(eligiblePrincipal, allowedInterest, allowedDelay, allowedPenalty)
      : undefined;
  // The secured debt and the procedural request are separate upper bounds.
  let recognized: bigint | undefined;
  if (collateral !== undefined && eligiblePrincipal !== undefined) {
    if (own === 'no') recognized = collateral;
    if (own === 'yes') {
      const requested = money('requestedPrincipal');
      if (scope === 'fixed') {
        const total = amount(c.initialRequestedAmount);
        if (total) recognized = min(collateral, total);
        else issues.push('상세 내역에 최초 신청액을 입력하세요.');
      } else if (['principal', 'interest', 'delay', 'both'].includes(scope) && requested) {
        const base = min(eligiblePrincipal, requested);
        const partial = requested !== principal;
        function accessory(key: string, available: bigint, include: boolean) {
          if (!include || !available) return 0n;
          if (!partial) return available;
          const part = money(key);
          if (part === undefined || part > available) {
            issues.push('일부 청구 원금에 해당하는 이자·지연손해금 범위를 확인하세요.');
            return undefined;
          }
          return part;
        }
        const fee =
          scope === 'principal' || !allowedPenalty || v('penaltyClaimed') === 'no'
            ? 0n
            : v('penaltyClaimed') === 'yes'
              ? allowedPenalty
              : undefined;
        if (fee === undefined) issues.push('위약금 청구 범위를 확인하세요.');
        recognized = sum(
          base,
          accessory('requestedInterest', allowedInterest!, ['interest', 'both'].includes(scope)),
          accessory('requestedDelay', allowedDelay!, ['delay', 'both'].includes(scope)),
          fee,
        );
        if (requested > eligiblePrincipal) issues.push('신청 원금을 담보 대상 원금으로 제한했습니다.');
      } else issues.push('신청서의 청구 범위와 신청 원금을 확인하세요.');
    }
  }
  const statementAmount = amount(c.laterStatementAmount);
  if (
    own === 'yes' &&
    v('statementFiled') === 'yes' &&
    validDate(c.laterStatementDate) &&
    validDate(data.demandDeadline) &&
    c.laterStatementDate > data.demandDeadline &&
    statementAmount !== undefined &&
    recognized !== undefined &&
    statementAmount > recognized
  ) {
    issues.push('배당요구 종기 후 채권계산서로는 최초 경매신청 청구 범위를 확장할 수 없습니다.');
  }
  const secured = recognized === undefined ? undefined : maximum ? min(ceiling!, recognized) : recognized;
  const excess = maximum && collateral !== undefined ? positive(collateral - ceiling!) : undefined;
  const claimedExcess = maximum && recognized !== undefined ? positive(recognized - ceiling!) : undefined;
  const excessDecision =
    excess &&
    own === 'yes' &&
    v('excessClaimed') === 'yes' &&
    v('competing') === 'no' &&
    (claimedExcess === undefined || claimedExcess < excess)
      ? { route: 'review' as const, reason: '신청 범위와 초과분 청구 표시가 다릅니다. 추가 청구 근거를 확인하세요.' }
      : classifyExcess(data, c, excess);
  const excessReason = excessDecision.reason;
  if (excess) issues.push(excessReason);
  if (Object.values(c.facts).some((f) => f.value && f.status === 'unknown'))
    issues.push('미확인 자료가 포함되어 있습니다. 증빙과 대조하세요.');
  return {
    entry,
    issues: [...new Set(issues)],
    fixedDate,
    fixedReason,
    actual,
    after,
    collateral,
    recognized,
    secured,
    excess,
    excessRoute: excessDecision.route,
    excessReason,
    claimedExcess,
    priorityDate: v('registrationDate'),
    receipt: v('registrationReceipt'),
    candidate: entry.status === 'candidate' ? secured : undefined,
  };
}
