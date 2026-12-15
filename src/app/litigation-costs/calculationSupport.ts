import { stageLevel, type Party, type Stage } from './caseInput';
import { counterParticipants } from './appealCounter';
import { isExpansionStampOrder } from './claimExpansions';

export const partialStatementNotice = '일부반소는 화면에서 상환액을 확인할 수 있습니다. 계산서 미리보기·PDF 인쇄·HWPX 저장은 아직 지원하지 않습니다.';

export function hasPartialCounter(stages: Stage[]) {
  return stages.some(stage => stage.counter && stage.partialCounter);
}

export function calculationSupportIssues(stages: Stage[], parties?: Party[]): string[] {
  return stages.flatMap((stage, index) => {
    const level = stageLevel(stage, index);
    const issues: string[] = [];
    if (stage.counter && stage.partialCounter) {
      const selected = counterParticipants(stage, parties);
      const { counterPlaintiffIds, counterDefendantIds } = stage.partialCounter;
      if (!stage.mainValueTarget || !selected?.plaintiffIds.length || !selected.defendantIds.length ||
          selected.plaintiffIds.length !== counterPlaintiffIds.length || selected.defendantIds.length !== counterDefendantIds.length)
        issues.push(`${level} · 일부반소의 반소원고와 반소피고를 확인하세요.`);
      else if (selected.plaintiffIds.length + selected.defendantIds.length === Object.keys(stage.members).length)
        issues.push(`${level} · 모든 당사자가 반소에 참여하면 일부반소 선택을 해제하세요.`);
    }
    stage.rules.forEach((rule, ruleIndex) => {
      if ((!isExpansionStampOrder(stage, rule) && (rule.scope === '선택 비용' || rule.targetStageIds !== undefined || rule.targetCostIds !== undefined)) ||
        rule.leftLiability || rule.rightLiability || rule.mode === '원문만 기록')
        issues.push(`${level} 주문 ${ruleIndex + 1} · 지정 비용 범위·공동소송인 분담·원문 주문은 입력·저장할 수 있습니다. 이 주문의 자동 계산과 PDF 인쇄는 아직 지원하지 않습니다.`);
    });
    return issues;
  });
}
