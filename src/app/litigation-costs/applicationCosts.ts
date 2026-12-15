import { costOwnerIds, isTotalCostScope, stageLevel, type ApplicationOrderReference, type ApplicationOrderReferences, type ApplicationPolicy, type Cost, type Party, type Rule, type Stage } from './caseInput';
import { add, burden, calculateSteps, expenseNet, fraction, nothing, product, resolveRuleRoutes, type Amount, type CalculationStep, type ReviewedExpense } from './costReview';
import { orderIssues } from './burdenOrders';
import { calculationSupportIssues } from './calculationSupport';
import { isExpansionStampOrder } from './claimExpansions';
import { isReviewBurdenMode } from './appealValues';
import { relationKey } from './relationIndex';
import { appealCounterFilingIds, isNewAppealCounter } from './appealCounter';
import { preserveUncoveredOrders } from './orderInheritance';

export const unallocatedApplicationNotice = '소송비용확정신청비용은 지출 내역에 표시됩니다. 항소·상고로 인한 부분을 각자 부담하는 주문에서 단일 부담률을 산정할 수 없는 신청비용은 상환액에 반영하지 않았습니다.';

const natural = (value: string | undefined, label: string) => {
  if (!value || !/^\d{1,16}$/.test(value)) throw Error(label + '을 확인하세요.');
  return BigInt(value);
};
export const applicationOwners = (c: Cost) => costOwnerIds(c);

function shares(ids: string[], method: string, values?: Record<string, string>): Amount[] {
  if (ids.length === 1) return [fraction(BigInt(1))];
  if (method !== '균분' && method !== '직접 비율') throw Error('배분 기준을 확인하세요.');
  const weights = ids.map(id => method === '균분' ? BigInt(1) : natural(values?.[id], '배분 비율'));
  const sum = weights.reduce((a, b) => a + b, BigInt(0));
  if (!sum) throw Error('배분 비율 합계는 0보다 커야 합니다.');
  return weights.map(n => fraction(n, sum));
}

export type ApplicationLine = {
  costId: string; kind: string; owner: string; debtor: string; amount: Amount; formula: string; basis: string;
  allocationBasis: string; burdenRate: Amount;
  exactAmount: Amount; steps: CalculationStep[];
};

type ApplicationReview = { lines: ApplicationLine[]; errors: string[]; ownerTotals: Map<string, Amount>; expenses: ReviewedExpense[];
  errorCostIds?: (string | undefined)[]; unallocatedRelations?: Set<string> };

export type ApplicationBasisPatch = Partial<Pick<Cost, 'application' | 'method'>>;

function costApplicationBasis(cost: Cost): ApplicationBasisPatch {
  const a = cost.application;
  if (a?.useManualAllocation) return {
    method: cost.method || '균분',
    application: {
      useManualAllocation: true, opponentIds: a.opponentIds, opponentMethod: a.opponentMethod,
      opponentWeights: a.opponentWeights, ownerWeights: a.ownerWeights, rates: a.rates,
    },
  };
  if (a?.orderReferences) return { application: { opponentIds: [], orderReferences: a.orderReferences } };
  return {};
}

export function commonApplicationBasis(costs: Cost[]): ApplicationBasisPatch | undefined {
  if (!costs.length) return {};
  const key = (basis: ApplicationBasisPatch) => JSON.stringify(basis, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value);
  const first = costApplicationBasis(costs[0]);
  const firstKey = key(first);
  return costs.every(cost => key(costApplicationBasis(cost)) === firstKey) ? first : undefined;
}

function matchesApplicationOrder(stage: Stage, rule: Rule, owner: string, debtor: string) {
  if (rule.claim === '반소' && isNewAppealCounter(stage)) {
    const participants = appealCounterFilingIds(stage.appealCounterFiling);
    if (!participants.includes(owner) || !participants.includes(debtor)) return false;
  }
  return !isExpansionStampOrder(stage, rule) && (
    (rule.left.includes(owner) && rule.right.includes(debtor)) ||
    (rule.right.includes(owner) && rule.left.includes(debtor)));
}

function findAutomaticApplicationOrders(stages: Stage[], owner: string, debtor: string) {
  // Application expenses are separate from merits costs. Prefer the highest
  // total-cost order covering this pair (e.g. appellate 소송총비용 over a
  // cassation-only 각자 부담 order); otherwise use the highest stage order.
  let fallback: { stage: Stage; index: number; rules: Rule[] } | undefined;
  for (let index = stages.length - 1; index >= 0; index--) {
    const stage = stages[index];
    const rules = stage.rules.filter(rule => matchesApplicationOrder(stage, rule, owner, debtor));
    if (!rules.length) continue;
    if (rules.some(rule => isTotalCostScope(rule.scope))) return { stage, index, rules };
    fallback ??= { stage, index, rules };
  }
  return fallback;
}

type ApplicationOrderSelection = NonNullable<ReturnType<typeof findAutomaticApplicationOrders>>;
type ApplicationOrderRate = { kind: 'rate'; rate: Amount } | { kind: 'review-order' };

function resolveApplicationOrderRate({ stage, index, rules }: ApplicationOrderSelection, owner: string, parties: Party[]): ApplicationOrderRate {
  for (const rule of rules) {
    const issues = orderIssues(stage, rule, parties);
    if (issues.length) throw Error(`${stageLevel(stage, index)} 판결 주문을 확인하세요: ${issues.join(' ')}`);
    if (stage.counter && !['본소', '반소', '본소와 반소'].includes(rule.claim))
      throw Error('판결 주문 입력에서 본소·반소의 적용 청구를 확인하세요.');
  }
  if (rules.length === 1 && isReviewBurdenMode(rules[0].mode)) return { kind: 'review-order' };
  if (isNewAppealCounter(stage) && rules.some(rule => isReviewBurdenMode(rule.mode)))
    throw Error('본소 항소와 신규 반소의 부담 방식이 다릅니다. 판결 주문을 지정하거나 부담률을 직접 입력하세요.');

  const [rate, ...otherRates] = rules.map(rule => burden(rule, rule.left.includes(owner)));
  const hasAppealParts = rules.some(rule => rule.appealPart);
  if (!hasAppealParts && rules.length > 1) {
    const claims = new Set(rules.map(rule => rule.claim));
    if (rules.length !== 2 || !claims.has('본소') || !claims.has('반소'))
      throw Error('같은 당사자 관계의 판결 주문이 중복되어 있습니다. 판결 주문 입력에서 적용 대상을 정리하세요.');
  }
  if (otherRates.some(other => other.n * rate.d !== rate.n * other.d)) {
    throw Error(hasAppealParts
      ? '반소 불복 부분별 부담 주문이 달라 신청비용을 자동 계산할 수 없습니다. 신청비용 항목에서 부담률을 직접 입력하세요.'
      : '본소·반소의 부담비율이 달라 신청비용을 자동 계산할 수 없습니다. 판결 주문의 부담 내용을 확인하세요.');
  }
  return { kind: 'rate', rate };
}

function formatApplicationRate({ n, d }: Amount) {
  return n * 100n % d === 0n ? `${n * 100n / d}%` : `${n}/${d}`;
}

function describeApplicationOrders({ stage, index, rules }: ApplicationOrderSelection) {
  const numbers = rules.map(rule => stage.rules.indexOf(rule) + 1).join('·');
  const scopes = [...new Set(rules.flatMap(rule => [rule.scope, rule.claim, rule.appealPart && `${rule.appealPart} 불복분`]).filter(Boolean))];
  return [`${stageLevel(stage, index)} 주문 ${numbers}`, ...scopes].join(' · ');
}

export function applicationOrderReference(references: ApplicationOrderReferences | undefined, owner: string, debtor: string) {
  const ownerOrders = references && Object.hasOwn(references, owner) ? references[owner] : undefined;
  return ownerOrders && Object.hasOwn(ownerOrders, debtor) ? ownerOrders[debtor] : undefined;
}

export function applicationOrderOptions(stages: Stage[], parties: Party[], owner: string, debtor: string) {
  return preserveUncoveredOrders(stages).flatMap((stage, index) => stage.rules.flatMap(rule => {
    if (!matchesApplicationOrder(stage, rule, owner, debtor)) return [];
    const selection = { stage, index, rules: [rule] };
    try {
      const decision = resolveApplicationOrderRate(selection, owner, parties);
      if (decision.kind !== 'rate') return [];
      return [{ stageId: stage.id, ruleId: rule.id,
        label: `${describeApplicationOrders(selection)} · 피신청인 ${formatApplicationRate(decision.rate)}` }];
    } catch {
      return []; // Invalid or non-calculable orders cannot be linked.
    }
  }));
}

// undefined means automatic; null means the user chose order linking but has not selected this pair yet.
export function applicationOrderBasis(stages: Stage[], parties: Party[], owner: string, debtor: string,
  reference?: ApplicationOrderReference | null) {
  return resolveApplicationOrderBasis(preserveUncoveredOrders(stages), parties, owner, debtor, reference);
}

function resolveApplicationOrderBasis(stages: Stage[], parties: Party[], owner: string, debtor: string,
  reference?: ApplicationOrderReference | null) {
  if (reference === null) throw Error('연결할 판결 주문을 선택하세요.');
  let selection: ApplicationOrderSelection | undefined;
  if (reference) {
    const index = stages.findIndex(stage => stage.id === reference.stageId);
    const stage = stages[index];
    const rule = stage?.rules.find(rule => rule.id === reference.ruleId);
    if (!rule || !matchesApplicationOrder(stage, rule, owner, debtor))
      throw Error('연결한 주문이 삭제되었거나 적용 대상이 달라졌습니다. 판결 주문을 다시 선택하세요.');
    selection = { stage, index, rules: [rule] };
  } else {
    selection = findAutomaticApplicationOrders(stages, owner, debtor);
    if (!selection) {
      const pending = stages.findIndex(stage => stage.members[owner] && stage.members[debtor] && !stage.rules.length);
      const hint = pending >= 0 ? ` ${stageLevel(stages[pending], pending)} 판결 주문 입력에서 이 관계의 부담 내용을 확인하세요.`
        : ' 판결 주문 입력에서 보완하세요.';
      throw Error('당사자 사이의 부담 내용이 없습니다.' + hint);
    }
  }
  const decision = resolveApplicationOrderRate(selection, owner, parties);
  const order = describeApplicationOrders(selection);
  if (decision.kind === 'review-order') {
    if (reference) throw Error('연결한 주문에서 단일 부담률을 산정할 수 없습니다. 다른 주문을 선택하거나 별도 부담률을 입력하세요.');
    return { ...decision, basis: `${order} · 단일 부담률 없음 (상환액 미반영)` };
  }
  return { ...decision, basis: `${order} · ${reference ? '판결 주문 지정' : '판결 주문 자동 적용'} · 피신청인 ${formatApplicationRate(decision.rate)}` };
}

export function reviewAutomaticApplicationCosts(costs: Cost[], parties: Party[], inputStages: Stage[]): ApplicationReview {
  const stages = preserveUncoveredOrders(inputStages);
  const unsupported = calculationSupportIssues(stages);
  if (unsupported.length) return { lines: [], errors: unsupported, ownerTotals: new Map(), expenses: [] };
  const automaticCosts: Cost[] = [], linkedCosts: Cost[] = [], manualCosts: Cost[] = [];
  for (const cost of costs) {
    if (cost.application?.useManualAllocation) manualCosts.push(cost);
    else if (cost.application?.orderReferences) linkedCosts.push(cost);
    else automaticCosts.push(cost);
  }
  const result = reviewApplicationCostsByOrder(automaticCosts, parties, stages);
  const additional = linkedCosts.map(cost => reviewApplicationCostsByOrder([cost], parties, stages, cost.application!.orderReferences));
  if (manualCosts.length) {
    const applicantIds = parties.filter(p => p.group === '신청인').map(p => p.id);
    additional.push(reviewApplicationCosts(manualCosts.map(cost => ({ ...cost, payer: applicantIds[0] || '',
      ids: applicantIds, shared: applicantIds.length > 1, method: cost.method || '균분' })), parties));
  }
  for (const review of additional) {
    result.lines.push(...review.lines);
    if (review.errorCostIds) {
      result.errorCostIds ??= Array(result.errors.length);
      result.errorCostIds.push(...review.errorCostIds);
    } else if (result.errorCostIds) result.errorCostIds.length += review.errors.length;
    result.errors.push(...review.errors);
    result.expenses.push(...review.expenses);
    review.ownerTotals.forEach((amount, id) => result.ownerTotals.set(id, add(result.ownerTotals.get(id) ?? nothing, amount)));
    if (review.unallocatedRelations?.size) {
      result.unallocatedRelations ??= new Set();
      for (const key of review.unallocatedRelations) result.unallocatedRelations.add(key);
    }
  }
  return result;
}

function reviewApplicationCostsByOrder(costs: Cost[], parties: Party[], stages: Stage[], references?: ApplicationOrderReferences): ApplicationReview {
  if (!costs.length) return { lines: [], errors: [], ownerTotals: new Map(), expenses: [] };
  const applicants = parties.filter(p => p.group === '신청인');
  const respondents = parties.filter(p => p.group === '피신청인');
  const rates: NonNullable<NonNullable<Cost['application']>['rates']> = Object.create(null);
  const bases = new Map<string, string>();
  const reviewOrderRelations = new Set<string>();
  try {
    if (!applicants.length || !respondents.length) throw Error('사건·당사자에서 신청인과 피신청인을 입력하세요.');
    for (const [i, applicant] of applicants.entries()) {
      const owner = applicant.id;
      rates[owner] = Object.create(null);
      for (const [j, respondent] of respondents.entries()) {
        const debtor = respondent.id;
        let decision: ReturnType<typeof resolveApplicationOrderBasis>;
        try {
          const reference = references ? applicationOrderReference(references, owner, debtor) ?? null : undefined;
          decision = resolveApplicationOrderBasis(stages, parties, owner, debtor, reference);
        } catch (error) {
          const relation = `신청인 ${i + 1}${applicant.name ? ` ${applicant.name}` : ''}–피신청인 ${j + 1}${respondent.name ? ` ${respondent.name}` : ''}`;
          throw Error(`${relation} · ${(error as Error).message}`);
        }
        const key = relationKey(owner, debtor);
        if (decision.kind === 'review-order') {
          reviewOrderRelations.add(key);
          continue;
        }
        const { rate } = decision;
        rates[owner][debtor] = { n: String(rate.n), d: String(rate.d) };
        bases.set(key, decision.basis);
      }
    }
  } catch (error) {
    const prefix = references ? `${costs[0].title || costs[0].kind} — ` : '';
    return { lines: [], errors: [prefix + (error as Error).message], errorCostIds: [references ? costs[0].id : undefined], ownerTotals: new Map(), expenses: [] };
  }
  const owners = applicants.map(p => p.id), opponents = respondents.map(p => p.id);
  const normalized = costs.map(c => ({ ...c, payer: owners[0], ids: owners, shared: owners.length > 1, method: '균분',
    application: { opponentIds: opponents, opponentMethod: '균분' as const, rates } }));
  const result = reviewApplicationCosts(normalized, parties, [], undefined, reviewOrderRelations);
  return { ...result, lines: result.lines.map(line => ({ ...line, basis: bases.get(relationKey(line.owner, line.debtor))! })) };
}

export function reviewApplicationCosts(costs: Cost[], parties: Party[], stages: Stage[] = [], policy?: ApplicationPolicy,
  reviewOrderRelations?: ReadonlySet<string>): ApplicationReview {
  const lines: ApplicationLine[] = [], errors: string[] = [], errorCostIds: string[] = [];
  const ownerTotals = new Map<string, Amount>();
  const expenses: ReviewedExpense[] = [];
  const unallocatedRelations = new Set<string>();
  for (const c of costs) {
    try {
      const owners = applicationOwners(c);
      const common = policy && c.application?.useCommon !== false;
      const allocation = common ? {
        ...policy.allocation,
        opponentIds: policy.allocation?.opponentIds ?? parties.filter(p => p.group === '피신청인').map(p => p.id),
        ownerWeights: c.application?.ownerWeights,
      } : c.application;
      const opponents = allocation?.opponentIds || [];
      if (!owners.length || (c.shared && owners.length < 2) || new Set(owners).size !== owners.length || owners.some(id => !parties.some(p => p.id === id && p.group === '신청인')))
        throw Error('신청비용 귀속 신청인을 선택하세요.');
      const net = expenseNet(c);
      const recognized = c.recognized ? natural(c.recognized, '신청비용 인정액') : net;
      if (recognized > net) throw Error('신청비용 인정액이 납부액에서 환급액을 뺀 금액을 초과합니다.');
      if (!opponents.length || new Set(opponents).size !== opponents.length || opponents.some(id => !parties.some(p => p.id === id && p.group === '피신청인')))
        throw Error('신청비용을 배분할 피신청인을 선택하세요.');
      const ownerShares = shares(owners, c.method || '균분', allocation?.ownerWeights);
      const opponentShares = shares(opponents, allocation?.opponentMethod || '균분', allocation?.opponentWeights);
      const pending: ApplicationLine[] = [];
      const unallocated: string[] = [];
      owners.forEach((owner, i) => {
        const index = policy?.stageId ? stages.findIndex(s => s.id === policy.stageId) : 0;
        const judgment = common && policy.mode === '판결 기준';
        if (judgment && !stages[index]) throw Error('신청비용에 연결할 판결의 심급을 선택하세요.');
        if (judgment && policy.claim === '반소' && !stages[index].counter)
          throw Error('선택한 판결 심급에 반소가 없습니다. 신청비용의 적용 청구를 확인하세요.');
        const routes = judgment ? resolveRuleRoutes(stages, index, owner, undefined, policy.claim) : [];
        opponents.forEach((debtor, j) => {
          const route = routes.find(r => r.debtor === debtor);
          if (judgment && !route) throw Error('선택한 판결 기준에 신청비용 대상 상대방이 없습니다. 적용 심급·청구·당사자를 확인하세요.');
          const key = relationKey(owner, debtor);
          if (reviewOrderRelations?.has(key) || isReviewBurdenMode(route?.rule.mode)) {
            if (recognized > 0n && ownerShares[i].n > 0n && opponentShares[j].n > 0n) unallocated.push(key);
            return;
          }
          const liveRate = route ? burden(route.rule, route.rule.left.includes(owner)) : undefined;
          const rate = liveRate ? { n: String(liveRate.n), d: String(liveRate.d) } : allocation?.rates?.[owner]?.[debtor];
          const n = natural(rate?.n, '신청비용 부담 분자'), d = natural(rate?.d, '신청비용 부담 분모');
          if (!d || n > d) throw Error('신청비용 부담률은 0 이상 1 이하로 입력하세요.');
          const calculation = calculateSteps(fraction(recognized), [
            { label: '공동비용 귀속', factor: ownerShares[i] },
            { label: '부담률 적용', factor: fraction(n, d) },
            { label: '상대방별 배분', factor: opponentShares[j] },
          ]);
          const basis = route ? stageLevel(stages[route.source], route.source) + ' · ' + route.rule.scope
            : c.application?.useManualAllocation ? `별도 부담률 입력 · 피신청인 ${formatApplicationRate({ n, d })}`
            : common ? '신청비용 공통 · 별도 기준' : '이 비용 개별 기준';
          pending.push({ allocationBasis: allocation?.opponentMethod === '직접 비율'
            ? `직접 비율 ${opponentShares[j].n}/${opponentShares[j].d}` : `피신청인 ${opponents.length}명 · 1/${opponents.length}`,
            burdenRate: fraction(n, d), costId: c.id, kind: c.title || c.kind, owner, debtor, basis,
            ...calculation,
          });
        });
      });
      lines.push(...pending);
      unallocated.forEach(key => unallocatedRelations.add(key));
      expenses.push({ cost: c, owners, paid: BigInt(c.paid), refund: BigInt(c.refund), net, recognized, feeBasis: null, feeLimit: null });
      owners.forEach((owner, i) => ownerTotals.set(owner, add(ownerTotals.get(owner) || nothing, product(fraction(recognized), ownerShares[i]))));
    } catch (error) {
      errorCostIds.push(c.id);
      errors.push((c.title || c.kind) + ' — ' + (error as Error).message);
    }
  }
  return { lines: errors.length ? [] : lines, errors, errorCostIds, ownerTotals, expenses, unallocatedRelations };
}

