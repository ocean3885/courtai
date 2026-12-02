import { isApplicantSideParty, stageLevel, type AppealAppellantSide, type AppealClaimValues, type AppealRole, type Party, type PartySide, type Stage } from './caseInput';

const maxAmount = BigInt('9999999999999999');
const amount = (value: string): bigint | null => /^\d{1,16}$/.test(value) ? BigInt(value) : null;

// Older saved cases express the selection through their appellant lists.
export function appealAppellantSide(claim: AppealClaimValues): AppealAppellantSide {
  return claim.appellantSide ?? (claim.plaintiff.partyIds.length
    ? claim.defendant.partyIds.length ? '양측' : '원고'
    : claim.defendant.partyIds.length ? '피고' : '없음');
}

export function appealPortionValue(claim: AppealClaimValues | undefined, role: AppealRole): bigint | null {
  if (!claim) return null;
  const part = role === '원고' ? claim.plaintiff : claim.defendant;
  if (!part) return null;
  if (!part.partyIds.length) return part.amount === '' || part.amount === '0' ? BigInt(0) : null;
  const parsed = amount(part.amount);
  return parsed !== null && parsed > BigInt(0) ? parsed : null;
}

export function appealClaimValue(claim: AppealClaimValues | undefined): bigint | null {
  if (claim?.appellantSide === '미선택') return null;
  if (claim?.appellantSide) {
    const selected = appealAppellantSide(claim);
    for (const role of ['원고', '피고'] as const) {
      const part = role === '원고' ? claim.plaintiff : claim.defendant;
      const active = selected === role || selected === '양측';
      if (active ? !part.partyIds.length : part.partyIds.length || (part.amount !== '' && part.amount !== '0')) return null;
    }
  }
  const plaintiff = appealPortionValue(claim, '원고');
  const defendant = appealPortionValue(claim, '피고');
  if (plaintiff === null || defendant === null || plaintiff + defendant > maxAmount) return null;
  return plaintiff + defendant;
}

export function appealValueIssues(stage: Stage, parties: Party[]): string[] {
  if (!stage.appealValues) return stage.rules.some(rule => rule.appealPart)
    ? ['반소 불복 부분별 부담 주문을 사용하려면 항소심 반소 불복분을 입력하세요.'] : [];
  const issues: string[] = [];
  if (stageLevel(stage, 0) !== '항소심') issues.push('불복분 상세 입력은 항소심에만 적용하세요.');
  if (!stage.mainValueTarget) issues.push('본소 원고 측을 선택하세요.');
  const counterPlaintiffSide: PartySide | undefined = stage.mainValueTarget
    ? stage.mainValueTarget === '신청인측' ? '피신청인측' : '신청인측' : undefined;
  const claims: { name: string; claim?: AppealClaimValues; plaintiffSide?: PartySide }[] = [
    { name: '본소', claim: stage.appealValues.main, plaintiffSide: stage.mainValueTarget },
    ...(stage.counter ? [{ name: '반소', claim: stage.appealValues.counter, plaintiffSide: counterPlaintiffSide }] : []),
  ];
  if (!stage.counter && stage.appealValues.counter) issues.push('반소가 없는 항소심에 반소 불복분이 남아 있습니다.');
  for (const rule of stage.rules) {
    if (!rule.appealPart) continue;
    if (rule.claim !== '반소' || !stage.counter || !stage.appealValues.counter)
      issues.push('불복 부분별 부담 주문의 적용 청구와 반소 불복분을 확인하세요.');
    else if (appealPortionValue(stage.appealValues.counter, rule.appealPart) === BigInt(0))
      issues.push(`반소 ${rule.appealPart} 불복분에 항소인이 없는데 부담 주문이 지정되었습니다.`);
  }
  for (const { name, claim, plaintiffSide } of claims) {
    if (!claim) { issues.push(`${name} 불복분 입력을 확인하세요.`); continue; }
    const initialIssueCount = issues.length;
    if (claim.appellantSide === '미선택') issues.push(`${name} 항소한 측을 선택하세요. 항소가 없으면 항소 없음을 선택하세요.`);
    for (const role of ['원고', '피고'] as const) {
      if ((claim.appellantSide === role || claim.appellantSide === '양측') &&
        !(role === '원고' ? claim.plaintiff : claim.defendant).partyIds.length)
        issues.push(`${name} ${role} 항소인을 선택하세요.`);
    }
    const seen = new Set<string>();
    for (const role of ['원고', '피고'] as const) {
      const part = role === '원고' ? claim.plaintiff : claim.defendant;
      if (!part) { issues.push(`${name} ${role} 불복분 입력을 확인하세요.`); continue; }
      if (new Set(part.partyIds).size !== part.partyIds.length) issues.push(`${name} ${role} 항소인이 중복되었습니다.`);
      for (const id of part.partyIds) {
        const party = parties.find(p => p.id === id);
        const expectedApplicantSide = role === '원고' ? plaintiffSide === '신청인측' : plaintiffSide === '피신청인측';
        if (!party || !stage.members[id] || (plaintiffSide && isApplicantSideParty(party) !== expectedApplicantSide))
          issues.push(`${name} ${role} 항소인의 참여·지위를 확인하세요.`);
        if (seen.has(id)) issues.push(`${name}에서 한 당사자가 원고·피고 양쪽 항소인으로 선택되었습니다.`);
        seen.add(id);
      }
      if (appealPortionValue(claim, role) === null) issues.push(`${name} ${role} 불복 금액을 확인하세요. 항소한 측에는 0원보다 큰 금액을 입력하세요.`);
    }
    if (appealClaimValue(claim) === null && issues.length === initialIssueCount)
      issues.push(`${name} 항소심 소가를 확인하세요 (최대 16자리).`);
  }
  if (stage.counter && !stage.appealValues.counter) issues.push('반소 불복분을 입력하세요.');
  if (!claims.some(({ claim }) => claim?.appellantSide === '미선택') &&
    !claims.some(({ claim }) => claim && (claim.plaintiff.partyIds.length || claim.defendant.partyIds.length)))
    issues.push('본소 또는 반소의 항소인을 선택하세요.');
  return [...new Set(issues)];
}
