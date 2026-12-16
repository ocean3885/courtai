import type { AuctionCaseV2, AuctionClaimV2 } from './auction-distribution-v2';

export function tenantFact(claim: AuctionClaimV2, key: string) {
  const f = claim.facts[key];
  return !f || f.status === 'notApplicable' ? '' : f.value.trim();
}
const day = (s: string) => (/^\d{4}-\d\d-\d\d$/.test(s) ? s : '');
function tomorrow(s: string) {
  if (!s) return '';
  const date = new Date(s + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== s || s === '9999-12-31') return '';
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
type Status = 'candidate' | 'excluded' | 'review';
function decision(status: Status, reason: string) {
  return { status, reason };
}
const review = (reason: string) => decision('review', reason);
const exclude = (reason: string) => decision('excluded', reason);

export function reviewTenant(data: AuctionCaseV2, claim: AuctionClaimV2) {
  const v = (key: string) => tenantFact(claim, key);
  const delivery = day(v('deliveryDate')),
    move = day(v('moveInDate')),
    fixed = day(v('fixedDate'));
  const completed = delivery && move ? [delivery, move].sort()[1] : '';
  const effective = tomorrow(completed);
  const registered = day(v('leaseRegistrationDate'));
  const opening = day(data.firstRegistrationDate),
    deadline = day(data.demandDeadline);
  const demand = day(claim.demandDate);
  const maintained = [v('possessionMaintained'), v('registrationMaintained')];
  const contract = day(v('contractDate'));
  const fixedPriority = effective && fixed ? [effective, fixed].sort()[1] : '';
  const preserved = !!registered && v('preservedUntilRegistration') === 'yes';
  const registrationEarlier = !!registered && (!fixedPriority || registered < fixedPriority);
  const rankDate = registered && (registrationEarlier || !preserved) ? registered : fixedPriority;
  const opposition = registered && (!effective || registered < effective || !preserved) ? registered : effective;
  const midnight = !!fixedPriority && fixed <= completed && rankDate === fixedPriority && (!registered || preserved);
  function participation() {
    if (data.buildingType && data.buildingType !== 'housing') return review('물건의 주택 해당 여부 확인');
    if (!opening || !deadline || deadline < opening) return review('첫 경매개시결정 등기일과 최종 배당요구 종기 확인');
    if (
      contract &&
      ((completed && contract > completed) || (registered && contract > registered) || (demand && contract > demand))
    )
      return review('계약일과 점유·등기·배당요구 선후 확인');
    if (demand && demand < opening) return review('배당요구일이 경매개시결정 등기보다 앞섭니다.');
    if (claim.participationRoute === 'auction' || claim.participationRoute === 'other')
      return review('직접 신청·기타 참가 근거 검토');
    if (registered && registered < opening && v('leaseExtinguished') === 'yes')
      return decision('candidate', '선행 임차권등기 및 매각 소멸');
    if (!demand || demand > deadline) {
      if (registered && registered <= opening) return review('임차권등기 선후 및 매각 소멸 확인');
      return demand ? exclude('배당요구 종기 경과') : review('배당요구일 확인');
    }
    return decision('candidate', '종기 내 배당요구');
  }
  const entry = participation();
  function continuity() {
    if (entry.status !== 'candidate') return entry;
    if (registered && registered <= deadline) return decision('candidate', '임차권등기');
    if (maintained.includes('no')) return exclude('종기까지 점유·전입 유지 미충족');
    if (!maintained.every((x) => x === 'yes')) return review('종기까지 점유·전입 유지 확인');
    if (!effective) return review('인도일과 전입신고일 확인');
    return decision('candidate', '종기까지 대항요건 유지');
  }
  const continuityResult = continuity();
  function smallClaim() {
    if (v('priorLease') === 'yes') return exclude('선행 임차권등기 후 임차');
    if (v('corporate') === 'yes') return exclude('법인 임차인 · 소액 보호 제외');
    if (opening && completed && completed > opening) return exclude('개시결정 등기 후 대항요건 구비');
    if (continuityResult.status !== 'candidate') return continuityResult;
    if (!completed || completed === opening) return review('개시결정 등기 전 인도·전입 선후 확인');
    if (registered && registered <= deadline && (!preserved || registered < completed))
      return review('등기 전 소액임차 요건 유지 확인');
    if (v('priorLease') !== 'no' || v('corporate') !== 'no') return review('선행 임차권등기 및 법인 여부 확인');
    return decision('candidate', '소액변제 요건 충족 후보');
  }
  function residualClaim() {
    if (continuityResult.status !== 'candidate') return continuityResult;
    if (v('corporate') !== 'no') return review('법인 여부와 특례 적용 요건 확인');
    if (!rankDate) return review('확정일자 또는 임차권등기 확인');
    if (registered && !registrationEarlier && !v('preservedUntilRegistration')) return review('등기 전 순위 유지 여부 확인');
    if (registered && registered > deadline && !fixedPriority) return review('종기 후 임차권등기 검토');
    if (rankDate > deadline) return review('우선변제 기준일이 종기 후입니다.');
    if (claim.events.some((e) => e.kind === 'depositIncrease')) return review('증액분의 별도 확정일자·금액 검토');
    return decision('candidate', registered && rankDate === registered ? '임차권등기 기준' : '확정일자와 대항요건 기준');
  }
  const small = smallClaim(),
    residual = residualClaim();
  const notes: string[] = [];
  if (registered && !preserved) notes.push('등기 전 권리 보전 여부를 확인하세요. 등기일 기준으로 표시합니다.');
  if (Number(v('rentArrears')) || claim.events.length)
    notes.push('연체 차임과 변동 내역은 자동 가감하지 않습니다. 보증금 잔액을 대조하세요.');
  if (Object.values(claim.facts).some((f) => f.value && f.status === 'unknown'))
    notes.push('미확인 입력값을 포함한 검토입니다.');
  return { completed, effective, opposition, rankDate, midnight, entry, small, residual, notes };
}

export function compareTenant(r: ReturnType<typeof reviewTenant>, mortgageDate: string) {
  if (!day(mortgageDate) || !r.rankDate || r.residual.status !== 'candidate') return '검토 필요';
  if (r.rankDate === mortgageDate && !r.midnight) return '같은 날 · 순위 검토';
  return r.rankDate <= mortgageDate ? '임차인 선순위' : '담보권 선순위';
}
