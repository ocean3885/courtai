import type { AuctionCaseV2, AuctionClaimV2 } from './auction-distribution-v2';
import { money, value, type ClaimSlice } from './unsecured-review';

export const wageAmounts = [
  'lastThreeMonths',
  'lastThreeYearsRetirement',
  'injuryCompensation',
  'otherWages',
  'delayDamages',
  'subrogatedAmount',
];
export function visibleWageField(c: AuctionClaimV2, key: string) {
  if (key === 'delayTitle') return !!money(value(c, 'delayDamages'));
  if (['subrogatedBy', 'agencyProof', 'paymentDate'].includes(key)) return !!money(value(c, 'subrogatedAmount'));
  if (['registrationDate', 'faceAmount', 'paymentProof'].includes(key)) return c.participationRoute === 'registration';
  return true;
}

// Amounts are statutory tranches from the evidence, before any agency payment.
// Do not infer protected periods from the payment date or add event logs twice.
export function reviewWage(data: AuctionCaseV2, c: AuctionClaimV2) {
  const v = (key: string) => value(c, key);
  const [wage, retirement, injury, other, delay, agency] = wageAmounts.map((k) => money(v(k)));
  const top =
    wage !== undefined && retirement !== undefined && injury !== undefined ? wage + retirement + injury : undefined;
  const principal = top !== undefined && other !== undefined ? top + other : undefined;
  const issues: string[] = [];
  const deadline = data.demandDeadline,
    opening = data.firstRegistrationDate;
  const registered = c.participationRoute === 'registration';
  if (!v('employerName') || v('employerProperty') !== 'yes' || data.coOwned === 'yes')
    issues.push('사용자명과 매각재산의 사용자 소유 여부·공유 지분을 확인하세요.');
  if (v('workerProof') !== 'yes' || !c.evidenceType.trim() || !c.evidenceSubmittedDate)
    issues.push('근로자성·체불액·우선변제 범위 확인 후 증빙 종류와 제출일을 입력하세요.');
  if (
    (c.evidenceDate && c.evidenceDate > c.evidenceSubmittedDate) ||
    (data.distributionDate && c.evidenceSubmittedDate > data.distributionDate)
  )
    issues.push('증빙 작성일·제출일과 배당기일을 확인하세요.');
  if (v('hireDate') && v('retirementDate') && v('hireDate') > v('retirementDate'))
    issues.push('입사일과 퇴직일을 확인하세요.');
  if (!opening || !deadline || opening > deadline || (data.distributionDate && deadline > data.distributionDate))
    issues.push('개시결정 등기일과 배당요구 종기·배당기일을 확인하세요.');
  if (c.participationRoute === 'demand') {
    if (!c.demandDate || c.demandDate > deadline)
      issues.push('종기 내 배당요구일 또는 선행 가압류 등 별도 참가 근거를 확인하세요.');
  } else if (registered) {
    if (!v('registrationDate') || v('registrationDate') >= opening || !money(v('faceAmount')) || !v('paymentProof'))
      issues.push('개시결정 등기 전 임금 가압류의 등기일·청구액 및 지급 증빙을 확인하세요.');
    if (principal !== undefined && principal > (money(v('faceAmount')) ?? 0n))
      issues.push('가압류 청구액 초과분의 별도 참가 근거를 확인하세요.');
    if (agency || delay) issues.push('가압류와 대위변제·지연손해금이 경합합니다. 별도 배당요구 범위를 검토하세요.');
  } else issues.push('배당 참가 경로를 확인하세요. 자동 계산은 배당요구와 선행 임금 가압류를 지원합니다.');
  if (principal === undefined || delay === undefined || agency === undefined)
    issues.push('금액 항목을 모두 입력하세요. 없는 금액은 0원입니다.');
  if (principal === 0n) issues.push('임금 원금이 없습니다. 지연손해금만 청구하면 일반채권으로 검토하세요.');
  if (c.claimedPrincipal && money(c.claimedPrincipal) !== principal)
    issues.push('신고 원금을 대위 지급 전 임금·퇴직급여·재해보상금·기타 근로관계채권 합계와 대조하세요.');
  if ((c.claimedInterest && money(c.claimedInterest) !== delay) || money(c.claimedCosts))
    issues.push('신고 이자와 지연손해금을 대조하고 별도 비용의 참가 근거를 확인하세요.');
  if (delay && !v('delayTitle')) issues.push('지연손해금의 집행권원과 종기 내 배당요구 여부를 확인하세요.');
  if (agency) {
    if (
      !v('subrogatedBy').replace(/\s/g, '').startsWith('근로복지공단') ||
      v('agencyProof') !== 'yes' ||
      !v('paymentDate') ||
      !data.distributionDate ||
      v('paymentDate') > data.distributionDate
    )
      issues.push('근로복지공단 대지급금의 지급자·지급일·배당기일과 확정 전 대위 소명을 확인하세요.');
    if (top !== undefined && agency > top) issues.push('대위 지급액이 최우선변제 대상액을 초과합니다.');
  }
  if (c.initialRequestedAmount || c.laterStatementAmount) {
    const total = principal !== undefined && delay !== undefined ? principal + delay : undefined;
    if ([c.initialRequestedAmount, c.laterStatementAmount].some((s) => s && money(s) !== total))
      issues.push('최초·후속 청구액과 임금 및 지연손해금 합계가 다릅니다. 청구 범위를 확인하세요.');
  }
  const payments = c.events.filter((e) => e.kind === 'subrogation');
  if (
    payments.length &&
    (payments.some((e) => !money(e.amount)) || payments.reduce((s, e) => s + (money(e.amount) ?? 0n), 0n) !== agency)
  )
    issues.push('시점별 대위변제 내역과 대위 지급액을 대조하세요.');
  const parts: ClaimSlice[] = [];
  if (issues.length) parts.push({ kind: 'wageTop', status: 'review', settlement: 'review', reason: issues.join(' · ') });
  else {
    const settlement = registered && v('paymentProof') !== 'yes' ? 'deposit' : 'pay';
    const reason = registered
      ? '선행 임금 가압류 · ' + (settlement === 'pay' ? '지급 증빙 확인' : '지급 증빙 미확인으로 공탁')
      : '종기 내 배당요구';
    if (top)
      parts.push({
        kind: 'wageTop',
        status: 'candidate',
        amount: top,
        settlement,
        reason:
          reason +
          ' · 최종 3개월 임금, 최종 3년 퇴직급여 및 재해보상금. 소액보증금과 동순위' +
          (agency ? ' · 근로자 잔액 우선 충당 후 공단 대위' : ''),
      });
    if (other)
      parts.push({
        kind: 'wageOther',
        status: 'candidate',
        amount: other,
        settlement,
        reason: reason + ' · 담보권 등 우선변제 후 일반채권보다 먼저 배당',
      });
    if (delay)
      parts.push({
        kind: 'wageDelay',
        amount: delay,
        status: v('delayTitle') === 'yes' ? 'candidate' : 'excluded',
        settlement: 'pay',
        reason: v('delayTitle') === 'yes' ? '집행권원에 따른 일반채권 안분' : '일반채권 참가 근거 없음 · 지연손해금 제외',
      });
  }
  return { principal, top, other, delay, agency, agencyName: v('subrogatedBy'), parts, issues };
}
