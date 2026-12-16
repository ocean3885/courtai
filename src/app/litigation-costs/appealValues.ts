import { isApplicantSideParty, stageLevel, type AppealAppellantSide, type AppealClaimValues, type AppealRole, type AppealValues, type AppellantSelection, type Level, type Party, type PartySide, type Rule, type Stage } from './caseInput';
import { counterPartyIds, appealCounterFilingIssue, hasCounterAppeal, isNewAppealCounter } from './appealCounter';

export const appealBurdenMode = '각자의 항소로 인한 비용 부담';
export const cassationBurdenMode = '각자의 상고로 인한 비용 부담';
export const isReviewBurdenMode = (mode: string | undefined) => mode === appealBurdenMode || mode === cassationBurdenMode;
export const reviewBurdenMode = (level: Level) => level === '항소심' ? appealBurdenMode : level === '상고심' ? cassationBurdenMode : undefined;

export function appealRole(party: Party, selection: AppellantSelection): string {
  if (selection === '양측') return '항소인 겸 피항소인';
  return isApplicantSideParty(party) === (selection === '신청인측') ? '항소인' : '피항소인';
}

export function inferAppellantSelection(stage: Stage, parties: Party[]): AppellantSelection | undefined {
  const participants = parties.filter(party => stage.members[party.id]?.role);
  if (!participants.length) return undefined;
  return (['신청인측', '피신청인측', '양측'] as const).find(selection =>
    participants.every(party => stage.members[party.id].role === appealRole(party, selection)));
}

export function reviewScopeKeys(stage: Stage) {
  return stage.level === '상고심'
    ? { values: 'cassationValues', draft: 'cassationValuesDraft', manual: 'cassationManualValues' } as const
    : { values: 'appealValues', draft: 'appealValuesDraft', manual: 'appealManualValues' } as const;
}

export function reviewScopeValues(stage: Stage): AppealValues | undefined {
  const values = stage[reviewScopeKeys(stage).values];
  return values?.counter && stage.counter && !hasCounterAppeal(stage) ? { main: values.main } : values;
}

export const reviewBurdenClaim = (stage: Stage): Rule['claim'] =>
  isNewAppealCounter(stage) ? '본소' : stage.counter ? '본소와 반소' : '';

export function reviewTerms(stage: Stage) {
  return stage.level === '상고심'
    ? { action: '상고', level: '상고심', appellant: '상고인', respondent: '피상고인' } as const
    : { action: '항소', level: '항소심', appellant: '항소인', respondent: '피항소인' } as const;
}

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

export function isUnchallengedCassationClaim(stage: Stage, claim: '본소' | '반소' | undefined): boolean {
  return Boolean(claim && stage.cassationValues &&
    appealClaimValue(stage.cassationValues[claim === '본소' ? 'main' : 'counter']) === 0n);
}

export function reviewBurdenBasis(stage: Stage, rule: Rule) {
  const { action, level, appellant } = reviewTerms(stage);
  if (stage.level !== level || rule.mode !== reviewBurdenMode(level) || rule.scope !== `${level} 비용` || rule.appealPart ||
    rule.claim !== reviewBurdenClaim(stage) || rule.targetStageIds || rule.targetCostIds) {
    if (isNewAppealCounter(stage)) throw Error('항소로 인한 비용 부담은 본소에 지정하고, 신규 반소의 부담은 판결 주문에 따라 별도로 입력하세요.');
    throw Error(`${rule.mode}은 ${rule.mode === cassationBurdenMode ? '상고심' : '항소심'} 비용 전체에만 적용할 수 있습니다.`);
  }
  const values = reviewScopeValues(stage);
  if (!values || !stage.mainValueTarget) throw Error(`${action}범위 상세 입력에서 양측 ${appellant}과 불복금액을 확인하세요.`);

  const main = appealClaimValue(values.main);
  const counter = hasCounterAppeal(stage) ? appealClaimValue(values.counter) : 0n;
  if (main === null || counter === null || main + counter === 0n)
    throw Error(`본소·반소 ${action}범위와 불복금액을 확인하세요. 전체 ${level} 소가는 0원보다 커야 합니다.`);
  if (main > 0n && counter > 0n && stage.counterFeeMode !== '합산')
    throw Error(`본소와 반소를 모두 ${action}한 경우 이 주문의 비율은 소가 관계가 합산일 때 계산할 수 있습니다.`);

  const applicantIsPlaintiff = stage.mainValueTarget === '신청인측';
  let applicant = 0n;
  let respondent = 0n;
  const collect = (claim: AppealClaimValues, applicantAsPlaintiff: boolean) => {
    const applicantPart = applicantAsPlaintiff ? claim.plaintiff : claim.defendant;
    const respondentPart = applicantAsPlaintiff ? claim.defendant : claim.plaintiff;
    if (applicantPart.partyIds.some(id => !rule.left.includes(id)) || respondentPart.partyIds.some(id => !rule.right.includes(id)))
      throw Error(`이 주문의 비율을 적용하려면 입력한 불복금액에 해당하는 양측 ${appellant}을 모두 주문 대상에 포함해야 합니다.`);
    applicant += appealPortionValue(claim, applicantAsPlaintiff ? '원고' : '피고')!;
    respondent += appealPortionValue(claim, applicantAsPlaintiff ? '피고' : '원고')!;
  };
  collect(values.main, applicantIsPlaintiff);
  if (hasCounterAppeal(stage) && values.counter) collect(values.counter, !applicantIsPlaintiff);
  const totalLabel = stage.claimExpansions?.length || isNewAppealCounter(stage) ? `전체 ${level} 불복금액` : `전체 ${level} 소가`;
  return { applicant, respondent, total: applicant + respondent, totalLabel };
}

export function reviewBurdenDescription({ applicant, respondent, total, totalLabel }: ReturnType<typeof reviewBurdenBasis>): string {
  return `신청인 측 불복금액 ${applicant.toLocaleString('ko-KR')}원 · 피신청인 측 불복금액 ${respondent.toLocaleString('ko-KR')}원 · ${totalLabel} ${total.toLocaleString('ko-KR')}원`;
}

export function appealValueIssues(stage: Stage, parties: Party[]): string[] {
  const values = reviewScopeValues(stage);
  const { action, level, appellant } = reviewTerms(stage);
  const filingIssue = appealCounterFilingIssue(stage, parties);
  const issues = filingIssue ? [filingIssue] : [];
  if (!values) {
    if (stage.rules.some(rule => rule.appealPart)) issues.push(`반소 불복 부분별 부담 주문을 사용하려면 ${level} 반소 불복분을 입력하세요.`);
    return issues;
  }
  if (stageLevel(stage, 0) !== level) issues.push(`불복분 상세 입력은 ${level}에만 적용하세요.`);
  if (stage.level === '상고심' && stage.appealValues) issues.push('항소심 불복분을 상고심에 적용할 수 없습니다.');
  if (!stage.mainValueTarget) issues.push('본소 원고 측을 선택하세요.');
  const counterPlaintiffSide: PartySide | undefined = stage.mainValueTarget
    ? stage.mainValueTarget === '신청인측' ? '피신청인측' : '신청인측' : undefined;
  const claims: { name: string; claim?: AppealClaimValues; plaintiffSide?: PartySide }[] = [
    { name: '본소', claim: values.main, plaintiffSide: stage.mainValueTarget },
    ...(hasCounterAppeal(stage) ? [{ name: '반소', claim: values.counter, plaintiffSide: counterPlaintiffSide }] : []),
  ];
  if (!stage.counter && values.counter) issues.push(`반소가 없는 ${level}에 반소 불복분이 남아 있습니다.`);
  for (const rule of stage.rules) {
    if (!rule.appealPart) continue;
    if (rule.claim !== '반소' || !stage.counter || !values.counter)
      issues.push('불복 부분별 부담 주문의 적용 청구와 반소 불복분을 확인하세요.');
    else if (appealPortionValue(values.counter, rule.appealPart) === BigInt(0))
      issues.push(`반소 ${rule.appealPart} 불복분에 ${appellant}이 없는데 부담 주문이 지정되었습니다.`);
  }
  const counterIds = counterPartyIds(stage, parties);
  for (const { name, claim, plaintiffSide } of claims) {
    if (!claim) { issues.push(`${name} 불복분 입력을 확인하세요.`); continue; }
    const initialIssueCount = issues.length;
    if (claim.appellantSide === '미선택') issues.push(`${name} ${action}한 측을 선택하세요. ${action}가 없으면 ${action} 없음을 선택하세요.`);
    for (const role of ['원고', '피고'] as const) {
      if ((claim.appellantSide === role || claim.appellantSide === '양측') &&
        !(role === '원고' ? claim.plaintiff : claim.defendant).partyIds.length)
        issues.push(`${name} ${role} ${appellant}을 선택하세요.`);
    }
    const seen = new Set<string>();
    for (const role of ['원고', '피고'] as const) {
      const part = role === '원고' ? claim.plaintiff : claim.defendant;
      if (!part) { issues.push(`${name} ${role} 불복분 입력을 확인하세요.`); continue; }
      if (new Set(part.partyIds).size !== part.partyIds.length) issues.push(`${name} ${role} ${appellant}이 중복되었습니다.`);
      for (const id of part.partyIds) {
        const party = parties.find(p => p.id === id);
        const expectedApplicantSide = role === '원고' ? plaintiffSide === '신청인측' : plaintiffSide === '피신청인측';
        if (!party || !stage.members[id] || (name === '반소' && counterIds && !counterIds.includes(id)) || (plaintiffSide && isApplicantSideParty(party) !== expectedApplicantSide))
          issues.push(`${name} ${role} ${appellant}의 참여·지위를 확인하세요.`);
        if (seen.has(id)) issues.push(`${name}에서 한 당사자가 원고·피고 양쪽 ${appellant}으로 선택되었습니다.`);
        seen.add(id);
      }
      if (appealPortionValue(claim, role) === null) issues.push(`${name} ${role} 불복 금액을 확인하세요. ${action}한 측에는 0원보다 큰 금액을 입력하세요.`);
    }
    if (appealClaimValue(claim) === null && issues.length === initialIssueCount)
      issues.push(`${name} ${level} 소가를 확인하세요 (최대 16자리).`);
  }
  if (hasCounterAppeal(stage) && !values.counter) issues.push('반소 불복분을 입력하세요.');
  if (!claims.some(({ claim }) => claim?.appellantSide === '미선택') &&
    !claims.some(({ claim }) => claim && (claim.plaintiff.partyIds.length || claim.defendant.partyIds.length)))
    issues.push(`본소 또는 반소의 ${appellant}을 선택하세요.`);
  return [...new Set(issues)];
}
