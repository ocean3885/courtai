import { orderCoversPriorStage, type Stage } from './caseInput';

// A partial total-cost order replaces rates for covered relationships. Keep
// the earlier order as a whole so its original allocation denominator survives.
export function preserveUncoveredOrders(stages: Stage[]): Stage[] {
  if (!stages.some(stage => stage.orderInput === 'inherit' && stage.omittedRules?.length)) return stages;

  return stages.map((stage, index) => {
    if (stage.orderInput !== 'inherit' || stage.rules.length || !stage.omittedRules?.length) return stage;
    const laterOrders = stages.slice(index + 1).flatMap(later => later.rules
      .filter(rule => orderCoversPriorStage(rule, stage, index) && rule.mode !== '원문만 기록')
      .map(rule => ({ later, rule })));
    if (!laterOrders.length) return stage;

    const hasUncoveredPair = stage.omittedRules.some(earlier => earlier.left.some(left => earlier.right.some(right =>
      !laterOrders.some(({ later, rule }) => later.members[left] && later.members[right] &&
        rule.left.includes(left) && rule.right.includes(right) &&
        (!stage.counter || rule.claim === '본소와 반소' || rule.claim === earlier.claim) &&
        !rule.appealPart),
    )));
    return hasUncoveredPair ? { ...stage, rules: stage.omittedRules } : stage;
  });
}
