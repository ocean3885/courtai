import { claimPlaintiffs, customFootnoteLimit, isApplicantSideParty, stageLevel, statementTextLimit, type Cost, type Member, type Party, type Rule, type Stage, type StatementNotes } from '@/app/litigation-costs/caseInput';
import { expansionParties } from '@/app/litigation-costs/claimExpansions';
import { appealCounterFilingCandidates, isNewAppealCounter } from '@/app/litigation-costs/appealCounter';

export type LitigationCostCaseData = {
  schemaVersion: 1;
  court: string;
  caseNumber: string;
  applicationDate: string;
  parties: Party[];
  stages: Stage[];
  applicationCosts: Cost[];
  statementNotes?: StatementNotes;
};

type RecordValue = Record<string, unknown>;
const record = (v: unknown): v is RecordValue => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = 1_000_000) => typeof v === 'string' && v.length <= max;
const optional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || check(v);
const amount = (v: unknown) => typeof v === 'string' && (v === '' || /^\d{1,16}$/.test(v));
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf']);
const id = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 100 && !FORBIDDEN_KEYS.has(v);
const ids = (v: unknown) => Array.isArray(v) && v.length <= 500 && v.every(id) && new Set(v).size === v.length;
const oneOf = (...values: string[]) => (v: unknown) => typeof v === 'string' && values.includes(v);
const dictionary = (v: unknown, check: (v: unknown) => boolean) => record(v) && Object.keys(v).length <= 500 && Object.entries(v).every(([key, value]) => id(key) && check(value));
const side = oneOf('신청인측', '피신청인측');
const list = (v: unknown, check: (v: unknown) => boolean, max = 500) => Array.isArray(v) && v.length <= max && v.every(check);
const unique = (rows: unknown[]) => new Set(rows.map(row => (row as RecordValue).id)).size === rows.length;

function validStatementNotes(v: unknown): boolean {
  if (!record(v) || !record(v.overrides)) return false;
  const entries = Object.entries(v.overrides);
  return entries.length <= 11000 && entries.every(([key, entry]) =>
    key.length <= 2048 && (key.startsWith('remark:') || key.startsWith('footnote:')) &&
    record(entry) && text(entry.text, statementTextLimit) && typeof entry.basis === 'string' &&
    /^[0-9a-f]{16}$/.test(entry.basis)) &&
    list(v.customFootnotes, note => record(note) && id(note.id) && text(note.text, statementTextLimit) &&
      (note.text as string).trim().length > 0, customFootnoteLimit) && unique(v.customFootnotes as unknown[]);
}

function validMember(v: unknown): boolean {
  return record(v) && ['role', 'counterRole', 'number'].every(key => optional(v[key], text)) &&
    ['value', 'counterValue'].every(key => optional(v[key], amount)) &&
    optional(v.numberIsDefault, v => typeof v === 'boolean') &&
    optional(v.valueType, oneOf('개별', '공통', '공통2', '흡수'));
}
function validAppealClaim(v: unknown): boolean {
  return record(v) && optional(v.appellantSide, oneOf('원고', '피고', '양측', '없음', '미선택')) && ['plaintiff', 'defendant'].every(key => {
    const part = v[key];
    return record(part) && ids(part.partyIds) && amount(part.amount);
  });
}
function validApplication(v: unknown): boolean {
  return record(v) && optional(v.opponentIds, ids) &&
    ['useManualAllocation', 'useCommon'].every(key => optional(v[key], v => typeof v === 'boolean')) &&
    optional(v.opponentMethod, oneOf('균분', '직접 비율')) &&
    // Preserve unresolved draft references so the user can reselect a deleted order after loading.
    optional(v.orderReferences, v => dictionary(v, v => dictionary(v, ref => record(ref) && id(ref.stageId) && id(ref.ruleId)))) &&
    ['ownerWeights', 'opponentWeights'].every(key => optional(v[key], v => dictionary(v, amount))) &&
    optional(v.rates, v => dictionary(v, v => dictionary(v, v => record(v) && amount(v.n) && amount(v.d))));
}
function validCost(v: unknown): boolean {
  return record(v) && id(v.id) && text(v.kind, 100) &&
    ['paid', 'refund', 'recognized'].every(key => optional(v[key], amount)) &&
    ['payer', 'ruleId', 'mainRuleId', 'counterRuleId'].every(key => optional(v[key], v => text(v, 100))) &&
    ['method', 'title', 'evidence'].every(key => optional(v[key], text)) &&
    optional(v.side, side) && optional(v.shared, v => typeof v === 'boolean') && optional(v.ids, ids) &&
    optional(v.claim, oneOf('본소', '반소', '공통')) && optional(v.appealPart, oneOf('원고', '피고', '공통')) &&
    ['claimSplit', 'appealSplit'].every(key => optional(v[key], oneOf('소가 비율', '균분'))) &&
    optional(v.opponentMethod, oneOf('균분', '안분')) &&
    optional(v.ownerWeights, v => dictionary(v, amount)) &&
    optional(v.stampEntry, oneOf('claim', 'appeal', 'appeal-total', 'cassation', 'cassation-total', 'expansion', 'counter-filing')) &&
    (v.stampEntry === undefined || (v.kind === '인지대' &&
      (v.stampEntry === 'appeal-total' || v.stampEntry === 'cassation-total' ? v.claim === '공통' : oneOf('본소', '반소')(v.claim)))) &&
    optional(v.stampAllocation, v => record(v) &&
      optional(v.amounts, v => record(v) && amount(v.main) && amount(v.counter)) &&
      optional(v.partyValues, v => record(v) && ['main', 'counter'].every(key => optional(v[key], v => dictionary(v, amount))))) &&
    (v.stampAllocation === undefined || v.stampEntry === 'appeal-total' || v.stampEntry === 'cassation-total') &&
    (v.stampEntry === 'expansion' ? id(v.expansionId) && !v.shared && v.appealPart === undefined &&
      v.appealSplit === undefined && v.claimSplit === undefined && v.application === undefined : v.expansionId === undefined) &&
    (v.stampEntry !== 'counter-filing' || (v.claim === '반소' && v.appealPart === undefined && v.appealSplit === undefined &&
      v.claimSplit === undefined && v.application === undefined)) &&
    ['expansionFeeValues', 'expansionAllocationValues'].every(key => optional(v[key], values =>
      v.kind === '변호사보수' && record(values) && optional(values.main, amount) && optional(values.counter, amount))) &&
    optional(v.feeReduction, fr =>
      v.kind === '변호사보수' && record(fr) &&
      optional(fr.beforeValue, amount) &&
      optional(fr.discretionaryRate, rate => record(rate) && amount(rate.n) && amount(rate.d))) &&
    optional(v.application, validApplication) && optional(v.deliveryDetail, v => record(v) &&
      ['incurred', 'decision', 'mobile'].every(key => optional(v[key], amount)));
}
function validRule(v: unknown): boolean {
  return record(v) && id(v.id) && ids(v.left) && ids(v.right) &&
    optional(v.text, v => text(v, 20000)) &&
    ['targetStageIds', 'targetCostIds'].every(key => optional(v[key], ids)) &&
    ['leftLiability', 'rightLiability'].every(key => optional(v[key], oneOf('연대', '직접 비율'))) &&
    ['leftWeights', 'rightWeights'].every(key => optional(v[key], v => dictionary(v, amount))) &&
    ['mode', 'scope', 'leftMethod', 'rightMethod'].every(key => optional(v[key], v => text(v, 100))) &&
    ['n', 'd'].every(key => optional(v[key], amount)) &&
    optional(v.claim, oneOf('', '본소', '반소', '본소와 반소')) && optional(v.appealPart, oneOf('원고', '피고'));
}
function validRecordedValue(v: unknown): boolean {
  return record(v) && id(v.id) && ids(v.ids) && amount(v.amount) && optional(v.side, side);
}
function validStage(v: unknown): boolean {
  if (!record(v) || !id(v.id)) return false;
  if (!optional(v.level, oneOf('1심', '항소심', '상고심')) ||
    !['value', 'counterValue', 'counterCombinedValue'].every(key => optional(v[key], amount)) ||
    !['number', 'counterNumber', 'counter'].every(key => optional(v[key], text)) ||
    !['valueMode', 'applicantValueMode', 'opponentValueMode', 'counterValueMode']
      .every(key => optional(v[key], oneOf('합산', '흡수'))) ||
    !optional(v.counterFeeMode, oneOf('합산', '흡수', '직접 입력')) ||
    !['applicantValueRelation', 'opponentValueRelation', 'counterValueRelation']
      .every(key => optional(v[key], oneOf('합산', '흡수', '기타'))) ||
    !['useIndividualValues', 'useCounterIndividualValues', 'allocationByClaim', 'useClaimRelations', 'useCounterClaimRelations', 'allocateToClaimOpponents', 'allocateToCounterClaimOpponents'].every(key => optional(v[key], v => typeof v === 'boolean')) ||
    !optional(v.mainValueTarget, side) || !optional(v.appellantSelection, oneOf('신청인측', '피신청인측', '양측')) ||
    !optional(v.members, v => dictionary(v, validMember)) ||
    !['mainValues', 'counterValues'].every(key => optional(v[key], v => list(v, validRecordedValue))) ||
    !['claimRelations', 'counterClaimRelations'].every(key => optional(v[key], rows =>
      list(rows, row => record(row) && id(row.id) && (row.plaintiffId === '' || id(row.plaintiffId)) &&
        optional(row.additionalPlaintiffIds, extra => ids(extra) && Array.isArray(extra) &&
          (!extra.length || !!row.plaintiffId) && !extra.includes(row.plaintiffId)) &&
        ids(row.defendantIds) && amount(row.amount) && optional(row.common, value => typeof value === 'boolean')) && unique(rows as unknown[]))) ||
    !optional(v.costs, rows => list(rows, row => validCost(row) && record(row) &&
      (row.stampEntry !== 'cassation' && row.stampEntry !== 'cassation-total' || v.level === '상고심') &&
      (row.stampEntry !== 'counter-filing' || v.level === '항소심' && v.appealCounterMode === 'new' && Boolean(v.counter))) && unique(rows as unknown[])) ||
    !optional(v.rules, v => list(v, validRule) && unique(v as unknown[])) ||
    !optional(v.omittedRules, v => list(v, validRule) && unique(v as unknown[])) ||
    !optional(v.orderInput, oneOf('pending', 'entered', 'inherit')) ||
    (v.orderInput === 'inherit' && Array.isArray(v.rules) && v.rules.length > 0) ||
    !optional(v.partialCounter, v => record(v) && ids(v.counterPlaintiffIds) && ids(v.counterDefendantIds)) ||
    !optional(v.appealCounterMode, mode => v.level === '항소심' && Boolean(v.counter) && oneOf('pending', 'prior', 'new')(mode)) ||
    !optional(v.appealCounterFiling, filing => v.level === '항소심' && Boolean(v.counter) && record(filing) &&
      ids(filing.plaintiffIds) && ids(filing.defendantIds) && amount(filing.value) && text(filing.number, 100)) ||
    (v.appealCounterMode === 'new' && (!v.appealCounterFiling || Boolean(v.partialCounter))) ||
    !optional(v.claimExpansions, rows => v.level === '항소심' &&
      list(rows, row => record(row) && id(row.id) && (row.claim === '본소' || row.claim === '반소' && Boolean(v.counter)) &&
        (row.partyId === '' || id(row.partyId)) && amount(row.before) && amount(row.after) && optional(row.stampCredit, amount)) && unique(rows as unknown[])) ||
    !optional(v.appealManualValues, v => record(v) && amount(v.value) && amount(v.counterValue)) ||
    !optional(v.cassationManualValues, values => v.level === '상고심' && record(values) &&
      amount(values.value) && amount(values.counterValue) && optional(values.roles, roles => dictionary(roles, role => text(role, 100))))) return false;
  const scope = (value: unknown) => record(value) && validAppealClaim(value.main) &&
    (v.counter ? v.appealCounterMode === 'new' || v.appealCounterMode === 'pending' ? optional(value.counter, validAppealClaim) : validAppealClaim(value.counter)
      : value.counter === undefined);
  return ['appealValues', 'appealValuesDraft'].every(key => optional(v[key], values => v.level === '항소심' && scope(values))) &&
    ['cassationValues', 'cassationValuesDraft'].every(key => optional(v[key], values => v.level === '상고심' && scope(values)));
}

// An unfinished draft may contain empty values; its object structure must still be safe to load.
export function validateLitigationCostCaseData(v: unknown): boolean {
  if (!record(v) || (v.schemaVersion !== undefined && v.schemaVersion !== 1) ||
    !text(v.court, 200) || !text(v.caseNumber, 200) || !text(v.applicationDate, 20) ||
    !list(v.parties, p => record(p) && id(p.id) && text(p.name) &&
      oneOf('신청인', '피신청인', '신청외')(p.group) && optional(p.side, side)) ||
    !unique(v.parties as unknown[]) || !list(v.stages, validStage, 20) || !unique(v.stages as unknown[]) ||
    !list(v.applicationCosts, validCost) || !unique(v.applicationCosts as unknown[]) ||
    !optional(v.statementNotes, validStatementNotes)) return false;
  const parties = v.parties as Party[];
  const partyById = new Map(parties.map(party => [party.id, party]));
  const stages = v.stages as Stage[];
  const stageIds = new Set(stages.map(stage => stage.id));
  const costIds = new Set(stages.flatMap(stage => (stage.costs || []).map(cost => cost.id)));
  const known = (values: string[]) => values.every(value => !value || partyById.has(value));
  const costReferences = (cost: Cost) => known([cost.payer || '', ...(cost.ids || []), ...(cost.application?.opponentIds || []),
    ...Object.keys(cost.ownerWeights || {}),
    ...Object.keys(cost.application?.ownerWeights || {}), ...Object.keys(cost.application?.opponentWeights || {}),
    ...Object.entries(cost.application?.rates || {}).flatMap(([owner, rates]) => [owner, ...Object.keys(rates)])]);
  for (const stage of v.stages as Stage[]) {
    const filing = stage.appealCounterFiling;
    if (filing) {
      const eligible = (role: 'plaintiff' | 'defendant', ids: string[]) => !ids.length ||
        ids.every(id => appealCounterFilingCandidates(stage, parties, role).some(party => party.id === id));
      if (!eligible('plaintiff', filing.plaintiffIds) || !eligible('defendant', filing.defendantIds)) return false;
    }
    for (const cost of stage.costs || []) {
      if (cost.stampEntry !== 'counter-filing') continue;
      const ownerIds = [cost.payer, ...(cost.ids || [])].filter(Boolean);
      if (!filing || ownerIds.some(id => !filing.plaintiffIds.includes(id) ||
        cost.side && (cost.side === '신청인측') !== isApplicantSideParty(partyById.get(id)!))) return false;
    }
    const expansions = new Map((stage.claimExpansions || []).map(expansion => [expansion.id, expansion]));
    if (isNewAppealCounter(stage) && [...expansions.values()].some(expansion => expansion.claim === '반소')) return false;
    for (const expansion of expansions.values()) {
      if (expansion.partyId && !expansionParties(stage, parties, expansion.claim).some(party => party.id === expansion.partyId)) return false;
    }
    const paidExpansions = new Set<string>();
    for (const cost of stage.costs || []) {
      if (cost.stampEntry !== 'expansion') continue;
      const expansion = expansions.get(cost.expansionId!);
      const payer = partyById.get(cost.payer);
      if (!expansion || !payer || cost.claim !== expansion.claim || cost.payer !== expansion.partyId ||
          cost.ids?.length !== 1 || cost.ids[0] !== expansion.partyId ||
          cost.side && (cost.side === '신청인측') !== isApplicantSideParty(payer) ||
          paidExpansions.has(expansion.id)) return false;
      paidExpansions.add(expansion.id);
    }
    if (!known(Object.keys(stage.members || {})) || !(stage.costs || []).every(costReferences) ||
      ![...(stage.rules || []), ...(stage.omittedRules || [])].every(rule =>
        known([...rule.left, ...rule.right, ...Object.keys(rule.leftWeights || {}), ...Object.keys(rule.rightWeights || {})]) &&
        (rule.targetStageIds || []).every(id => stageIds.has(id)) &&
        (rule.targetCostIds || []).every(id => costIds.has(id))) ||
      ![...(stage.mainValues || []), ...(stage.counterValues || [])].every(row => known(row.ids)) ||
      ![...(stage.claimRelations || []), ...(stage.counterClaimRelations || [])].every(row => known([...claimPlaintiffs(row), ...row.defendantIds]) &&
        [...claimPlaintiffs(row), ...row.defendantIds].every(id => !id || Object.hasOwn(stage.members || {}, id))) ||
      ![stage.appealValues, stage.appealValuesDraft, stage.cassationValues, stage.cassationValuesDraft]
        .flatMap(scope => [scope?.main, scope?.counter])
        .every(claim => !claim || known([...claim.plaintiff.partyIds, ...claim.defendant.partyIds])) ||
      (stage.partialCounter && !known([...stage.partialCounter.counterPlaintiffIds, ...stage.partialCounter.counterDefendantIds]))) return false;
  }
  return (v.applicationCosts as Cost[]).every(cost => !['expansion', 'cassation', 'cassation-total', 'counter-filing'].includes(cost.stampEntry || '') && !cost.expansionFeeValues &&
    !cost.expansionAllocationValues && !cost.feeReduction && costReferences(cost)) &&
    new TextEncoder().encode(JSON.stringify(v)).byteLength <= 1_000_000;
}

export function parseLitigationCostCaseData(value: unknown): LitigationCostCaseData | null {
  if (!validateLitigationCostCaseData(value)) return null;
  const v = value as RecordValue;
  const normalizeCost = (value: unknown): Cost => {
    const cost = value as Partial<Cost> & Pick<Cost, 'id' | 'kind'>;
    return { payer: '', paid: '', refund: '0', shared: false, ids: cost.payer ? [cost.payer] : [],
      method: '', evidence: '', title: '', ...cost,
      ...(cost.application ? { application: { ...cost.application, opponentIds: cost.application.opponentIds ?? [] } } : {}) };
  };
  const normalizeRule = (rule: Rule): Rule => ({
    ...rule, mode: rule.mode ?? '', n: rule.n ?? '', d: rule.d ?? '',
    scope: rule.scope ?? '', claim: rule.claim ?? '', leftMethod: rule.leftMethod ?? '', rightMethod: rule.rightMethod ?? '',
  });
  return { schemaVersion: 1, court: v.court as string, caseNumber: v.caseNumber as string,
    applicationDate: v.applicationDate as string, parties: v.parties as Party[],
    stages: (v.stages as Stage[]).map((stage, index) => ({
      ...stage, number: stage.number ?? '', value: stage.value ?? '', counter: stage.counter ?? '',
      counterValue: stage.counterValue ?? '', level: stageLevel(stage, index),
      members: Object.fromEntries(Object.entries(stage.members || {}).map(([id, member]) =>
        [id, { ...member, role: member.role ?? '', number: member.number ?? '', value: member.value ?? '', counterRole: member.counterRole ?? '' } as Member])),
      costs: (stage.costs || []).map(normalizeCost),
      rules: (stage.rules || []).map(normalizeRule),
      ...(stage.omittedRules ? { omittedRules: stage.omittedRules.map(normalizeRule) } : {}),
    })), applicationCosts: (v.applicationCosts as unknown[]).map(normalizeCost),
    ...(v.statementNotes ? { statementNotes: v.statementNotes as StatementNotes } : {}) };
}
