import { parseLitigationCostCaseData, type LitigationCostCaseData } from '@/lib/litigation-cost-validation';
import { inferredCostAppealPart, inferredCostClaim } from './costReview';

// Run once at the persistence boundary, never as a side effect of editing a field.
export function restoreLitigationCase(input: unknown): LitigationCostCaseData | null {
  const data = parseLitigationCostCaseData(input);
  if (!data) return null;
  return { ...data, stages: data.stages.map(stage => ({ ...stage, costs: stage.costs.map(cost => {
    if (cost.kind !== '인지대' || cost.stampEntry) return cost;
    const claim = cost.claim || inferredCostClaim(cost, stage, data.parties);
    return { ...cost, claim, appealPart: cost.appealPart ||
      (claim === '반소' || claim === '공통' ? inferredCostAppealPart(cost, stage) : undefined) };
  }) })) };
}
