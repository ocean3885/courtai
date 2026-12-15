import type { LitigationCostCaseData } from '@/lib/litigation-cost-validation';
import { levels, type AppealClaimValues, type Level, type Party, type PartySide, type Stage } from './caseInput';
import type { CaseExample } from './examples';
import { partyLimit } from './partyBatch';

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

export const claims = ['본소만', '본소·반소', '일부반소'] as const;
export type Configuration = {
  applicants: number;
  opponents: number;
  plaintiff: PartySide;
  selected: Level[];
  claim: typeof claims[number];
};

export function setupError(config: Configuration) {
  const { applicants, opponents, selected, claim } = config;
  if (!levels.some(level => selected.includes(level))) return '심급을 하나 이상 선택하세요.';
  if (![applicants, opponents].every(n => Number.isInteger(n) && n > 0) || applicants + opponents > partyLimit)
    return `양측 각 1명 이상, 총 ${partyLimit}명 이내로 입력하세요.`;
  if (claim === '일부반소' && applicants + opponents < 3) return '일부반소는 한쪽이 2명 이상이어야 합니다.';
}

export function createConfiguredCase(config: Configuration): LitigationCostCaseData {
  const error = setupError(config);
  if (error) throw Error(error);
  const { applicants, opponents, selected, plaintiff, claim } = config;
  const parties: Party[] = [];
  for (const group of ['신청인', '피신청인'] as const) {
    const prefix = group === '신청인' ? 'a' : 'b';
    const count = group === '신청인' ? applicants : opponents;
    for (let i = 0; i < count; i++) parties.push({ id: prefix + (i || ''), group, name: '' });
  }
  const stages = levels.filter(level => selected.includes(level)).map(level => {
    const s = blankStage('stage-' + levels.indexOf(level), level);
    s.mainValueTarget = plaintiff;
    parties.forEach((p, i) => {
      s.members[p.id] = {
        number: String((i < applicants ? i : i - applicants) + 1), numberIsDefault: true,
        role: level === '1심' ? (p.group + '측' === plaintiff ? '원고' : '피고') : '',
        value: '', counterRole: '',
      };
    });
    if (claim !== '본소만') {
      s.counter = '반소';
      s.counterFeeMode = '합산';
      if (claim === '일부반소') s.partialCounter = { counterPlaintiffIds: [], counterDefendantIds: [] };
      if (level === '항소심') s.appealCounterMode = 'prior';
    }
    if (level !== '1심') {
      const scope = { main: blankAppealClaim(), counter: s.counter ? blankAppealClaim() : undefined };
      const manual = { value: '', counterValue: '' };
      if (level === '항소심') { s.appealValues = scope; s.appealManualValues = manual; }
      else { s.cassationValues = scope; s.cassationManualValues = manual; }
    }
    return s;
  });
  return { schemaVersion: 1, court: '', applicationDate: '', caseNumber: '', parties, stages, applicationCosts: [] };
}

export const templateDefaults = { costs: true, orders: false, names: false, amounts: false };

export function createExampleCase(example: CaseExample, options = templateDefaults): LitigationCostCaseData {
  // Always start with the factory's original structure, independent of practice edits.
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
