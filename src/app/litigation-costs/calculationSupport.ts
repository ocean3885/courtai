import { stageLevel, type Stage } from './caseInput';

export function calculationSupportIssues(stages: Stage[]): string[] {
  return stages.flatMap((stage, index) => stage.counter && stage.partialCounter
    ? [`${stageLevel(stage, index)} · 일부반소의 상환액 계산과 PDF 인쇄는 아직 지원하지 않습니다.`] : []);
}
