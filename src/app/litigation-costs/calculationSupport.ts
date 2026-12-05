import { stageLevel, type Stage } from './caseInput';
import { isExpansionStampOrder } from './claimExpansions';

export function calculationSupportIssues(stages: Stage[]): string[] {
  return stages.flatMap((stage, index) => {
    const level = stageLevel(stage, index);
    const issues: string[] = [];
    if (stage.counter && stage.partialCounter)
      issues.push(`${level} · 일부반소의 상환액 계산과 PDF 인쇄는 아직 지원하지 않습니다.`);
    stage.rules.forEach((rule, ruleIndex) => {
      if ((!isExpansionStampOrder(stage, rule) && (rule.scope === '선택 비용' || rule.targetStageIds !== undefined || rule.targetCostIds !== undefined)) ||
        rule.leftLiability || rule.rightLiability || rule.mode === '원문만 기록')
        issues.push(`${level} 주문 ${ruleIndex + 1} · 지정 비용 범위·공동소송인 분담·원문 주문은 입력·저장할 수 있습니다. 이 주문의 자동 계산과 PDF 인쇄는 아직 지원하지 않습니다.`);
    });
    return issues;
  });
}
