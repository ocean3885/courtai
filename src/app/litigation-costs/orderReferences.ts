import { stageLevel, type Stage } from './caseInput';

// Include retained lower-court orders so switching back after a reload is safe.
export function orderReferenceLinks(stages: Stage[], kind: 'cost' | 'stage', id: string): string[] {
  return stages.flatMap((stage, index) => [...stage.rules, ...(stage.omittedRules || [])].flatMap((rule, i) =>
    (kind === 'cost' ? rule.targetCostIds : rule.targetStageIds)?.includes(id)
      ? [`${stageLevel(stage, index)} 주문 ${i + 1}`] : []));
}
