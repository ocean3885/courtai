import type { LitigationCostCaseData } from '@/lib/litigation-cost-validation';
import { type AppealClaimValues, type Cost, type Level, type Party, type Stage } from './caseInput';
import type { CaseExample } from './examples';

export const blankAppealClaim = (): AppealClaimValues => ({
  appellantSide: '미선택',
  plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: [], amount: '' },
});
export const blankStage = (id: string, level: Level = '1심'): Stage => ({
  id,
  level,
  valueMode: '합산',
  applicantValueMode: '합산',
  opponentValueMode: '합산',
  number: '',
  value: '',
  useIndividualValues: false,
  allocationByClaim: true,
  members: {},
  counter: '',
  counterValue: '',
  costs: [],
  rules: [],
  orderInput: 'pending',
});

export const templateDefaults = { costs: true, orders: false, names: false, amounts: false };

export function createExampleCase(example: CaseExample, options = templateDefaults): LitigationCostCaseData {
  // Always start with the factory's original structure, independent of edits.
  const data = structuredClone(example.create());
  data.court = data.caseNumber = data.applicationDate = '';
  delete data.statementNotes;
  if (!options.names) data.parties.forEach(p => { p.name = ''; });
  if (!options.costs) data.applicationCosts = [];
  for (const s of data.stages) {
    s.number = '';
    delete s.counterNumber;
    if (s.appealCounterFiling) s.appealCounterFiling.number = '';
    if (!options.orders) {
      s.rules = [];
      delete s.omittedRules;
      s.orderInput = 'pending';
    }
    if (!options.costs) {
      s.costs = [];
      for (const rule of [...s.rules, ...s.omittedRules ?? []]) {
        if (rule.targetCostIds?.length) throw Error('비용별 주문을 복사하려면 비용 항목도 선택하세요.');
      }
    }
    if (options.amounts) continue;
    s.value = s.counterValue = '';
    delete s.counterCombinedValue;
    if (s.appealCounterFiling) s.appealCounterFiling.value = '';
    for (const m of Object.values(s.members)) { m.value = ''; delete m.counterValue; }
    for (const rows of [s.mainValues, s.counterValues, s.claimRelations, s.counterClaimRelations])
      rows?.forEach(row => { row.amount = ''; });
    for (const scope of [s.appealValues, s.appealValuesDraft, s.cassationValues, s.cassationValuesDraft]) {
      for (const part of [scope?.main, scope?.counter]) if (part) part.plaintiff.amount = part.defendant.amount = '';
    }
    for (const manual of [s.appealManualValues, s.cassationManualValues]) if (manual) manual.value = manual.counterValue = '';
    for (const row of s.claimExpansions ?? []) { row.before = row.after = ''; delete row.stampCredit; }
  }
  for (const cost of [...data.applicationCosts, ...data.stages.flatMap(s => s.costs)]) {
    cost.evidence = '';
    if (!options.orders) {
      delete cost.ruleId;
      delete cost.mainRuleId;
      delete cost.counterRuleId;
      delete cost.application;
    }
    if (!options.amounts) {
      cost.paid = '';
      cost.refund = '0';
      delete cost.recognized;
      delete cost.feeReduction;
      delete cost.deliveryDetail;
      delete cost.expansionFeeValues;
      delete cost.expansionAllocationValues;
      delete cost.stampAllocation;
    }
  }
  return data;
}

export function findExamplePlaceholderWarnings(
  example: CaseExample,
  data: { parties: Party[]; stages: Stage[]; applicationCosts: Cost[] },
): string[] {
  const sample = example.create();
  const warnings: string[] = [];

  const sampleNames = new Map(sample.parties.map(p => [p.id, p.name.trim()]));
  const unchangedNames = data.parties
    .map(p => {
      const orig = sampleNames.get(p.id);
      return orig && p.name.trim() === orig ? orig : null;
    })
    .filter((name): name is string => Boolean(name));
  if (unchangedNames.length > 0) {
    warnings.push(`당사자명(${unchangedNames.slice(0, 3).join(', ')}${unchangedNames.length > 3 ? ' 등' : ''})`);
  }

  const extractAmounts = (stages: Stage[], appCosts: Cost[]) => [
    ...stages.flatMap(s => [
      s.value.trim(),
      s.counterValue.trim(),
      ...s.costs.map(c => c.paid.trim()),
    ]),
    ...appCosts.map(c => c.paid.trim()),
  ].filter(Boolean);

  const sampleAmounts = extractAmounts(sample.stages, sample.applicationCosts);
  const currentAmounts = extractAmounts(data.stages, data.applicationCosts);
  if (
    sampleAmounts.length > 0 &&
    sampleAmounts.length === currentAmounts.length &&
    sampleAmounts.every((amt, i) => amt === currentAmounts[i])
  ) {
    warnings.push('소가·비용 금액(예시 원본과 동일)');
  }

  return warnings;
}
