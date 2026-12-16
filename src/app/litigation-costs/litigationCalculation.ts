import { isApplicantSideParty, stageLevel, type Cost, type Party, type Rule, type Stage } from './caseInput';
import { reviewCosts, stageEffectiveValue, stageClaimValueWithExpansion, counterEffectiveValue, combineCounterStageValue, burden, type ReviewedExpense } from './costReview';
import { reviewAutomaticApplicationCosts } from './applicationCosts';
import { settleCosts } from './settlements';
import { ordinaryFeeFormula } from './ordinaryFee';
import { calculationSupportIssues, hasPartialCounter } from './calculationSupport';
import { isReviewBurdenMode, reviewBurdenBasis, reviewBurdenDescription } from './appealValues';
import { isNewAppealCounter } from './appealCounter';
import { orderIssues, orderScopeIssues } from './burdenOrders';
import { preserveUncoveredOrders } from './orderInheritance';

const sum = (expenses: ReviewedExpense[]) => expenses.reduce((total, e) => total + e.recognized, BigInt(0));

// Recognition totals are before ownership allocation, burden rates and rounding.
// Recovery and settlement amounts are kept separately in main/application/settlements.
export function calculateLitigationCosts(parties: Party[], inputStages: Stage[], costs: Cost[]) {
  const stages = preserveUncoveredOrders(inputStages);
  const main = reviewCosts(stages, parties);
  if (hasPartialCounter(stages) && !main.errors.length) {
    stages.forEach((stage, index) => stage.rules.forEach((rule, i) => {
      for (const issue of [...orderIssues(stage, rule, parties), ...orderScopeIssues(rule, stages)])
        main.errors.push(`${stageLevel(stage, index)} 주문 ${i + 1} · ${issue}`);
    }));
  }
  const application = reviewAutomaticApplicationCosts(costs, parties, stages);
  const sideTotals = (expenses: ReviewedExpense[]) => ({
    applicant: sum(expenses.filter(e => e.owners.some(id => parties.some(p => p.id === id && isApplicantSideParty(p))))),
    respondent: sum(expenses.filter(e => e.owners.some(id => parties.some(p => p.id === id && !isApplicantSideParty(p))))),
  });
  const stageResults = stages.map((stage, index) => {
    const expenses = main.expenses.filter(e => e.stageId === stage.id);
    const mainValue = stageEffectiveValue(stage);
    const mainBasis = isNewAppealCounter(stage) ? stageClaimValueWithExpansion(stage, '본소') : mainValue;
    const counterValue = stage.counter ? counterEffectiveValue(stage) : null;
    const value = stage.counter
      ? combineCounterStageValue(stage, mainBasis, counterValue)
      : mainValue;
    return { stage, level: stageLevel(stage, index), expenses, totals: sideTotals(expenses), mainValue, counterValue, value };
  });
  const mainTotals = sideTotals(main.expenses);
  const applicationTotal = sum(application.expenses);
  return {
    supported: calculationSupportIssues(stages, parties).length === 0,
    main, application, stageResults, mainTotals, applicationTotal,
    totals: { applicant: mainTotals.applicant + applicationTotal, respondent: mainTotals.respondent },
    errors: [...new Set([...main.errors, ...application.errors])],
    settlements: hasPartialCounter(stages) && (main.errors.length || application.errors.length) ? [] : settleCosts(parties, main, application, stages),
    roundingDescription: hasPartialCounter(stages)
      ? '일부반소 사례 기준으로 당사자별 본안비용에 신청비용 부담액을 더하고, 각 방향의 합계에서 10원 미만을 버린 뒤 상계합니다.'
      : '본소·반소 배분이 필요한 경우 이를 먼저 적용한 뒤, 공동비용 귀속 → 부담률 적용 → 상대방별 배분 순서로 계산합니다. 중간 절사 없이 본안비용을 합산·상계하고 소송비용확정신청비용을 더한 뒤, 당사자 관계별 최종 지급액에서만 소수점 이하(1원 미만)를 버립니다.',
  };
}
export type LitigationCalculation = ReturnType<typeof calculateLitigationCosts>;

export function expenseRemark(expense: ReviewedExpense): string {
  const { cost, feeBasis, feeLimit, net, recognized, refund } = expense;
  const won = (n: bigint) => n.toLocaleString('ko-KR') + '원';
  if (cost.kind === '변호사보수') {
    return [feeBasis === null ? '소가 미확인' : `보수 산정 소가 ${won(feeBasis)}`,
      feeBasis === null || feeLimit === null ? '증빙 검토 인정액 적용' : `한도 ${ordinaryFeeFormula(feeBasis)} = ${won(feeLimit)}`,
      `실지출 ${won(net)} → 산입 ${won(recognized)}`].join(' · ');
  }
  const detail = cost.deliveryDetail;
  const delivery = detail ? ([['기발생', detail.incurred], ['결정정본', detail.decision], ['모바일단문메시지', detail.mobile]] as const)
    .filter(([, value]) => value && /^\d+$/.test(value) && BigInt(value) > BigInt(0))
    .map(([title, value]) => `${title} ${won(BigInt(value!))}`).join(' + ') : '';
  return [delivery, refund > BigInt(0) ? `환급액 ${won(refund)} 제외` : '',
    recognized !== net ? `실지출 ${won(net)} → 검토 인정액 ${won(recognized)}` : '', cost.evidence].filter(Boolean).join(' · ');
}

export function describeOrder(rule: Rule, parties: Party[], label: (p: Party) => string, stage?: Stage): string {
  const names = (ids: string[]) => [...parties.filter(p => ids.includes(p.id)).map(label),
    ...ids.filter(id => !parties.some(p => p.id === id)).map(() => '당사자 확인 필요')].join(', ');
  const left = names(rule.left), right = names(rule.right);
  let content: string;
  try {
    if (isReviewBurdenMode(rule.mode)) {
      content = `${rule.mode} (인지대 각자 부담 · 변호사보수 불복금액 비율 · 송달료 양측 균분)`;
      if (stage) content += ` · ${reviewBurdenDescription(reviewBurdenBasis(stage, rule))}`;
    } else {
      const leftRate = burden(rule, false), rightRate = burden(rule, true);
      content = rule.mode === '각자 부담' ? '각자 부담'
        : `${left} ${leftRate.n}/${leftRate.d} 부담 · ${right} ${rightRate.n}/${rightRate.d} 부담`;
    }
  } catch { content = '부담 내용 입력 확인 필요'; }
  return `${left} ↔ ${right} · ${rule.scope}${rule.claim ? ` · ${rule.claim}` : ''}${rule.appealPart ? ` · ${rule.appealPart} 불복분` : ''} : ${content}`;
}
