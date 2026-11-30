export type LitigationCostCaseData = {
  court: string;
  caseNumber: string;
  applicationDate: string;
  parties: unknown[];
  stages: unknown[];
  applicationCosts: unknown[];
};

const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const amount = (value: unknown) => typeof value === 'string' && (value === '' || /^\d{1,16}$/.test(value));
function validAppealClaim(value: unknown): boolean {
  if (!record(value)) return false;
  return ['plaintiff', 'defendant'].every(role => {
    const part = value[role];
    return record(part) && Array.isArray(part.partyIds) && part.partyIds.length <= 500 &&
      part.partyIds.every(id => typeof id === 'string' && id.length <= 100) && amount(part.amount);
  });
}

export function validateLitigationCostCaseData(data: unknown): data is LitigationCostCaseData {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const value = data as Record<string, unknown>;
  if (
    typeof value.court !== 'string' || value.court.length > 200 ||
    typeof value.caseNumber !== 'string' || value.caseNumber.length > 200 ||
    typeof value.applicationDate !== 'string' || value.applicationDate.length > 20 ||
    !Array.isArray(value.parties) || value.parties.length > 500 ||
    !Array.isArray(value.stages) || value.stages.length > 20 ||
    !Array.isArray(value.applicationCosts) || value.applicationCosts.length > 500
  ) return false;

  if (!value.stages.every(stage => {
    if (!record(stage)) return true;
    if (stage.appealManualValues !== undefined &&
      (!record(stage.appealManualValues) || !amount(stage.appealManualValues.value) || !amount(stage.appealManualValues.counterValue))) return false;
    if (Array.isArray(stage.costs) && stage.costs.some(cost => record(cost) &&
      ((cost.appealPart !== undefined && !['공통', '원고', '피고'].includes(String(cost.appealPart))) ||
       (cost.appealSplit !== undefined && !['소가 비율', '균분'].includes(String(cost.appealSplit))) ||
       (record(cost.application) && cost.application.useManualAllocation !== undefined &&
        typeof cost.application.useManualAllocation !== 'boolean')))) return false;
    if (Array.isArray(stage.rules) && stage.rules.some(rule => record(rule) &&
      rule.appealPart !== undefined && !['원고', '피고'].includes(String(rule.appealPart)))) return false;
    if (stage.appealValues === undefined) return true;
    const appeal = stage.appealValues;
    return stage.level === '항소심' && record(appeal) && validAppealClaim(appeal.main) &&
      (stage.counter ? validAppealClaim(appeal.counter) : appeal.counter === undefined) &&
      amount(stage.value) && amount(stage.counterValue);
  })) return false;
  if (value.applicationCosts.some(cost => record(cost) && record(cost.application) &&
    cost.application.useManualAllocation !== undefined && typeof cost.application.useManualAllocation !== 'boolean')) return false;
  return Buffer.byteLength(JSON.stringify(data), 'utf8') <= 1_000_000;
}
