import { hasPartialCounter } from './calculationSupport';
import { summarizeOrders } from './burdenOrders';
import type { LitigationCalculation } from './litigationCalculation';
import { relationKey } from './relationIndex';
import { claimAllocationParties, stageClaimRelations } from './relationValues';
import { claimPlaintiffs, inferFirstStagePlaintiffSide, isApplicantSideParty, sideValueRelation, stageLevel, usesClaimRelations, type Cost, type CounterFeeMode, type Party, type Stage } from './caseInput';
import { claimExpansionIncreaseTotal, expansionIncrease } from './claimExpansions';
import { ordinaryFeeFormula } from './ordinaryFee';
import { isReviewBurdenMode, reviewBurdenBasis, reviewBurdenDescription, reviewScopeValues } from './appealValues';
import { isNewAppealCounter } from './appealCounter';
import { burden, combinePartyValues, combineStageMemberValues, type Amount, stageMemberValue, type ReviewedExpense } from './costReview';
import type { buildSettlementReport } from './settlementReport';

const won = (amount: bigint) => `${amount.toLocaleString('ko-KR')}원`;
const num = (amount: bigint) => amount.toLocaleString('ko-KR');

function rateText({ n, d }: Amount) {
  return n * 100n % d === 0n ? `${n * 100n / d}%` : `${num(n)}/${num(d)}`;
}

export type AppliedOrderSummaryRow = {
  key: string;
  target: string;
  leftParties: string;
  rightParties: string;
  orderSource: string;
  orderScope?: string;
  applicantRate?: string;
  opponentRate?: string;
  burdenText: string;
};

function formatStageTargets(
  stages: Stage[],
  stageTargets: Map<number, { claim?: string; appealPart?: string }[]>,
): string {
  const claimOrder = (c?: string) => c === '본소' ? 0 : c === '반소' ? 1 : 2;
  const partOrder = (p?: string) => p === '원고' ? 0 : p === '피고' ? 1 : 2;
  return [...stageTargets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([stageIndex, items]) => {
      const level = stageLevel(stages[stageIndex], stageIndex);
      const unique = [...new Map(items.map(item => [`${item.claim ?? ''}:${item.appealPart ?? ''}`, item])).values()]
        .sort((a, b) => claimOrder(a.claim) - claimOrder(b.claim) || partOrder(a.appealPart) - partOrder(b.appealPart));
      if (unique.every(item => !item.claim && !item.appealPart)) return level;

      const byClaim = new Map<string, Set<string>>();
      for (const item of unique) {
        const key = item.claim ?? '';
        const parts = byClaim.get(key) ?? new Set<string>();
        if (item.appealPart) parts.add(item.appealPart);
        byClaim.set(key, parts);
      }
      const labels = [...byClaim.entries()].map(([claim, parts]) => {
        const partList = [...parts].sort((a, b) => partOrder(a) - partOrder(b));
        const partLabel = partList.length ? `${partList.join('·')} 불복분` : '';
        return [claim, partLabel].filter(Boolean).join(' ');
      }).filter(Boolean);
      return labels.length ? `${level} (${labels.join('·')})` : level;
    })
    .join(' · ');
}

export function buildAppliedOrderSummary(
  stages: Stage[],
  parties: Party[],
  label: (p: Party) => string,
): AppliedOrderSummaryRow[] {
  const { rows, issues } = summarizeOrders(stages, parties);
  const useFallback =
    (stages.length === 1 && !stages[0].allocateToClaimOpponents && !stages[0].allocateToCounterClaimOpponents) ||
    issues.length > 0 ||
    !rows.length ||
    stages.some(s => s.rules.some(r => isReviewBurdenMode(r.mode)));

  if (useFallback) {
    const names = (ids: string[]) => [
      ...parties.filter(p => ids.includes(p.id)).map(label),
      ...ids.filter(id => !parties.some(p => p.id === id)).map(() => '당사자 확인 필요'),
    ].join(', ');
    return stages.flatMap((stage, i) => stage.rules.map((rule, ruleIdx) => {
      const level = stageLevel(stage, i);
      const leftParties = names(rule.left);
      const rightParties = names(rule.right);
      const detailParts = [rule.claim, rule.appealPart && `${rule.appealPart} 불복분`].filter(Boolean);
      const target = detailParts.length ? `${level} (${detailParts.join(' · ')})` : level;
      const orderSource = `${level} 주문`;
      const orderScope = rule.scope && rule.scope !== `${level} 비용` ? rule.scope : undefined;
      let burdenText: string;
      try {
        if (isReviewBurdenMode(rule.mode)) {
          burdenText = `${rule.mode} (인지대 각자 부담 · 변호사보수 불복금액 비율 · 송달료 양측 균분) · ${reviewBurdenDescription(reviewBurdenBasis(stage, rule))}`;
        } else if (rule.mode === '각자 부담') {
          burdenText = '각자 부담';
        } else {
          const leftRate = burden(rule, false);
          const rightRate = burden(rule, true);
          burdenText = `${leftParties} ${leftRate.n}/${leftRate.d} 부담 · ${rightParties} ${rightRate.n}/${rightRate.d} 부담`;
        }
      } catch {
        burdenText = '부담 내용 입력 확인 필요';
      }
      return {
        key: `fallback:${stage.id}:${rule.id}:${ruleIdx}`,
        target,
        leftParties,
        rightParties,
        orderSource,
        orderScope,
        burdenText,
      };
    }));
  }

  const position = new Map(parties.map((party, i) => [party.id, i]));
  rows.sort((a, b) => a.stage - b.stage || position.get(a.owner)! - position.get(b.owner)! ||
    position.get(a.opponent)! - position.get(b.opponent)!);

  // 1) Collect opponents for each (owner, stage, source, rule, claim, appealPart, rates)
  const step1 = new Map<string, {
    owner: Party; stage: number; source: number; rule: typeof rows[number]['rule'];
    claim?: string; appealPart?: string;
    applicantRate?: string; opponentRate?: string; burdenText: string;
    opponents: Set<string>;
  }>();
  for (const row of rows) {
    const owner = parties.find(p => p.id === row.owner)!;
    const rule = row.rule;
    const ownerOnLeft = rule.left.includes(row.owner);
    const hasRates = rule.mode === '비율로 분담' || rule.mode === '1측 전부 부담' || rule.mode === '2측 전부 부담';
    const applicantRate = hasRates ? rateText(burden(rule, !ownerOnLeft)) : undefined;
    const opponentRate = hasRates ? rateText(burden(rule, ownerOnLeft)) : undefined;
    const burdenText = hasRates ? `신청인 측 ${applicantRate} · 피신청인 측 ${opponentRate}` : rule.mode;
    const key = JSON.stringify([owner.id, row.stage, row.source, rule.id, row.claim, row.appealPart, burdenText]);
    const group = step1.get(key) ?? {
      owner, stage: row.stage, source: row.source, rule, claim: row.claim, appealPart: row.appealPart,
      applicantRate, opponentRate, burdenText, opponents: new Set<string>(),
    };
    group.opponents.add(row.opponent);
    step1.set(key, group);
  }

  // 2) Merge identical (owner, opponents, source, rule, burden) across stages and claims
  const step2 = new Map<string, {
    owner: Party; opponents: Party[]; opponentsKey: string;
    source: number; rule: typeof rows[number]['rule'];
    applicantRate?: string; opponentRate?: string; burdenText: string;
    stageTargets: Map<number, { claim?: string; appealPart?: string }[]>;
    firstStage: number;
  }>();
  for (const entry of step1.values()) {
    const opponents = parties.filter(p => entry.opponents.has(p.id));
    const opponentsKey = opponents.map(p => p.id).join(',');
    const key = JSON.stringify([entry.owner.id, opponentsKey, entry.source, entry.rule.id, entry.burdenText]);
    const merged = step2.get(key) ?? {
      owner: entry.owner, opponents, opponentsKey,
      source: entry.source, rule: entry.rule,
      applicantRate: entry.applicantRate, opponentRate: entry.opponentRate, burdenText: entry.burdenText,
      stageTargets: new Map<number, { claim?: string; appealPart?: string }[]>(),
      firstStage: entry.stage,
    };
    merged.firstStage = Math.min(merged.firstStage, entry.stage);
    const list = merged.stageTargets.get(entry.stage) ?? [];
    list.push({ claim: entry.claim, appealPart: entry.appealPart });
    merged.stageTargets.set(entry.stage, list);
    step2.set(key, merged);
  }

  // 3) Merge owners that share the exact same targets, opponents, order, and burden
  const step3 = new Map<string, {
    owners: Party[]; opponents: Party[];
    target: string; source: number; rule: typeof rows[number]['rule'];
    applicantRate?: string; opponentRate?: string; burdenText: string;
    firstStage: number;
  }>();
  for (const entry of step2.values()) {
    const target = formatStageTargets(stages, entry.stageTargets);
    const key = JSON.stringify([target, entry.opponentsKey, entry.source, entry.rule.id, entry.burdenText]);
    const merged = step3.get(key) ?? {
      owners: [], opponents: entry.opponents,
      target, source: entry.source, rule: entry.rule,
      applicantRate: entry.applicantRate, opponentRate: entry.opponentRate, burdenText: entry.burdenText,
      firstStage: entry.firstStage,
    };
    if (!merged.owners.some(o => o.id === entry.owner.id)) merged.owners.push(entry.owner);
    step3.set(key, merged);
  }

  return [...step3.values()]
    .sort((a, b) =>
      a.firstStage - b.firstStage ||
      (position.get(a.owners[0].id) ?? 0) - (position.get(b.owners[0].id) ?? 0) ||
      (position.get(a.opponents[0]?.id ?? '') ?? 0) - (position.get(b.opponents[0]?.id ?? '') ?? 0),
    )
    .map((group, idx) => {
      const owners = [...group.owners].sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
      const sourceLevel = stageLevel(stages[group.source], group.source);
      const orderSource = `${sourceLevel} 주문`;
      const orderScope = group.rule.scope && group.rule.scope !== `${sourceLevel} 비용` ? group.rule.scope : undefined;
      return {
        key: `applied:${group.source}:${group.rule.id}:${idx}`,
        target: group.target,
        leftParties: owners.map(label).join(', '),
        rightParties: group.opponents.map(label).join(', '),
        orderSource,
        orderScope,
        applicantRate: group.applicantRate,
        opponentRate: group.opponentRate,
        burdenText: group.burdenText,
      };
    });
}

export function appliedOrderSummary(stages: Stage[], parties: Party[], label: (p: Party) => string) {
  return buildAppliedOrderSummary(stages, parties, label).map(row =>
    [row.target, `${row.leftParties} ↔ ${row.rightParties}`, [row.orderSource, row.orderScope].filter(Boolean).join(' · '), row.burdenText].join(' · '),
  );
}

export function buildStatementBurdenLines(stages: Stage[], parties: Party[], label: (p: Party) => string): string[] {
  const rows = buildAppliedOrderSummary(stages, parties, label);
  if (!rows.length) return [];
  const multipleGroups = new Set(rows.map(row => `${row.leftParties}↔${row.rightParties}`)).size > 1;
  return rows.map(row => {
    const scopeLabel = row.orderScope ? `${row.target} · ${row.orderScope}` : `${row.target} 비용`;
    const pairSuffix = multipleGroups ? ` (${row.leftParties} ↔ ${row.rightParties})` : '';
    let burdenSummary: string;
    if (row.applicantRate !== undefined && row.opponentRate !== undefined) {
      if (row.applicantRate === '0%' && row.opponentRate === '100%') burdenSummary = `${row.rightParties} 전부 부담`;
      else if (row.applicantRate === '100%' && row.opponentRate === '0%') burdenSummary = `${row.leftParties} 전부 부담`;
      else burdenSummary = `${row.leftParties} ${row.applicantRate}, ${row.rightParties} ${row.opponentRate} 각 부담`;
    } else if (row.burdenText === `${row.leftParties} 0/1 부담 · ${row.rightParties} 1/1 부담`) {
      burdenSummary = `${row.rightParties} 전부 부담`;
    } else if (row.burdenText === `${row.leftParties} 1/1 부담 · ${row.rightParties} 0/1 부담`) {
      burdenSummary = `${row.leftParties} 전부 부담`;
    } else {
      burdenSummary = row.burdenText;
    }
    return `${scopeLabel}${pairSuffix} : ${burdenSummary}`;
  });
}

export function pairDetails(details: Map<string, string[]>, rows: LitigationCalculation['settlements']) {
  return rows.flatMap(({ a, b }) => [...(details.get(relationKey(a.id, b.id)) ?? []),
    ...(details.get(relationKey(b.id, a.id)) ?? [])]);
}

export function allocationDetails(calculation: LitigationCalculation, name: (id: string) => string) {
  const details = new Map<string, string[]>();
  for (const line of [...calculation.main.lines, ...calculation.application.lines]) {
    const key = relationKey(line.owner, line.debtor);
    const texts = details.get(key) ?? [];
    const main = 'stage' in line;
    const input = line.steps[0]?.input ?? line.amount;
    const portion = line.steps.filter(s => s.label === '공동비용 귀속' || s.label === '본소·반소 배분')
      .map(s => s.label + ' ' + rateText(s.factor));
    texts.push([main ? line.stage : '확정신청', line.kind, name(line.owner) + ' 지출 → ' + name(line.debtor) + ' 부담',
      '산입액 ' + num(input.n / input.d) + '원', ...portion, line.allocationBasis, '부담률 ' + rateText(line.burdenRate),
      main ? line.order : line.basis].join(' · '));
    details.set(key, texts);
  }
  return details;
}

export type SettlementDetailItem = {
  key: string;
  stage: string;
  kind: string;
  inputAmount: bigint;
  allocationParts: string[];
  burdenRate: string;
  orderBasis: string;
  amount: Amount;
};

export type SettlementDetailGroup = {
  id: 'forward' | 'reverse' | 'application';
  code: 'A' | 'B' | 'C';
  sign: '+' | '−';
  title: string;
  direction: string;
  items: SettlementDetailItem[];
  subtotal: Amount;
};

function stripRedundantBurdenSuffix(basis: string, rate: string): string {
  const suffixes = [` · 피신청인 ${rate}`, ` · 신청인 ${rate}`];
  for (const suffix of suffixes) {
    if (basis.endsWith(suffix)) return basis.slice(0, -suffix.length);
  }
  return basis;
}

function toDetailItem(
  line: LitigationCalculation['main']['lines'][number] | LitigationCalculation['application']['lines'][number],
  index: number,
): SettlementDetailItem {
  const main = 'stage' in line;
  const input = line.steps[0]?.input ?? line.amount;
  const portion = line.steps
    .filter(s => s.label === '공동비용 귀속' || s.label === '본소·반소 배분')
    .map(s => `${s.label} ${rateText(s.factor)}`);
  const allocationParts = [
    ...portion,
    ...(line.allocationBasis && line.allocationBasis !== '상대방 1명 · 1/1' ? [line.allocationBasis] : []),
  ];
  const burdenRate = rateText(line.burdenRate);
  const orderBasis = main ? line.order : stripRedundantBurdenSuffix(line.basis, burdenRate);
  return {
    key: `${main ? line.stageId : 'app'}:${line.costId}:${index}`,
    stage: main ? line.stage : '확정신청',
    kind: line.kind,
    inputAmount: input.n / input.d,
    allocationParts,
    burdenRate,
    orderBasis,
    amount: line.amount,
  };
}

export function buildSettlementDetailGroups(
  calculation: LitigationCalculation,
  rows: LitigationCalculation['settlements'],
  label: (p: Party) => string,
): SettlementDetailGroup[] {
  const row = rows[0];
  if (!row) return [];
  const forwardItems = calculation.main.lines
    .filter(line => line.owner === row.a.id && line.debtor === row.b.id)
    .map(toDetailItem);
  const reverseItems = calculation.main.lines
    .filter(line => line.owner === row.b.id && line.debtor === row.a.id)
    .map(toDetailItem);
  const applicationItems = calculation.application.lines
    .filter(line => line.owner === row.a.id && line.debtor === row.b.id)
    .map(toDetailItem);

  const groups: SettlementDetailGroup[] = [];
  if (forwardItems.length) {
    groups.push({
      id: 'forward',
      code: 'A',
      sign: '+',
      title: '피신청인이 부담할 본안비용',
      direction: `${label(row.a)} 지출 → ${label(row.b)} 부담`,
      items: forwardItems,
      subtotal: row.forward,
    });
  }
  if (reverseItems.length) {
    groups.push({
      id: 'reverse',
      code: 'B',
      sign: '−',
      title: '신청인이 부담할 본안비용 (상계)',
      direction: `${label(row.b)} 지출 → ${label(row.a)} 부담`,
      items: reverseItems,
      subtotal: row.reverse,
    });
  }
  if (applicationItems.length) {
    groups.push({
      id: 'application',
      code: 'C',
      sign: '+',
      title: row.applicationUnallocated ? '확정신청비용 중 산출된 부담액' : '확정신청비용 중 피신청인 부담액',
      direction: `${label(row.a)} 지출 → ${label(row.b)} 부담`,
      items: applicationItems,
      subtotal: row.applicationAmount,
    });
  }
  return groups;
}

export function isApplicantExpense(expense: ReviewedExpense, parties: Party[]): boolean {
  return expense.owners.some(id => parties.some(p => p.id === id && isApplicantSideParty(p)));
}

export function hasRespondentColumn(calculation: LitigationCalculation, parties: Party[]): boolean {
  return calculation.main.expenses.some(expense =>
    !isApplicantExpense(expense, parties) &&
    (expense.recognized > 0n || expense.paid > 0n || Boolean(expense.cost.evidence?.trim())),
  );
}

export function expenseItemLabel(expense: ReviewedExpense): string {
  return expense.displayName || expense.cost.title || expense.cost.kind;
}

export type MergedExpenseRow = {
  key: string;
  label: string;
  applicant?: ReviewedExpense;
  respondent?: ReviewedExpense;
};

export function buildStageExpenseRows(
  expenses: ReviewedExpense[],
  parties: Party[],
  twoColumns: boolean,
): MergedExpenseRow[] {
  const rows: MergedExpenseRow[] = [];
  for (const expense of expenses) {
    const isApp = isApplicantExpense(expense, parties);
    if (!twoColumns && !isApp && expense.paid === 0n && expense.recognized === 0n &&
      !expense.cost.title?.trim() && !expense.cost.evidence?.trim()) {
      continue;
    }
    const label = expenseItemLabel(expense);
    if (twoColumns) {
      const target = rows.find(row => row.label === label && (isApp ? !row.applicant : !row.respondent));
      if (target) {
        if (isApp) target.applicant = expense;
        else target.respondent = expense;
        continue;
      }
    }
    rows.push({
      key: expense.cost.id,
      label,
      ...(isApp ? { applicant: expense } : { respondent: expense }),
    });
  }
  return rows;
}

function deliveryBreakdown(cost: Cost): string {
  const detail = cost.deliveryDetail;
  if (!detail) return '';
  return ([['기발생', detail.incurred], ['결정정본', detail.decision], ['모바일단문메시지', detail.mobile]] as const)
    .filter(([, value]) => value && /^\d+$/.test(value) && BigInt(value) > 0n)
    .map(([title, value]) => `${title} ${num(BigInt(value!))}`)
    .join(' + ');
}

function expenseRemarkParts(expense: ReviewedExpense, isApplication: boolean): string[] {
  const { cost, feeBasis, feeLimit, feeLimitDetail, net, recognized, refund } = expense;
  const parts: string[] = [];
  if (cost.kind === '변호사보수') {
    if (feeBasis !== null && feeLimit !== null) {
      const rateSuffix = feeLimitDetail?.discretionaryRate
        ? `, 재량감액(${feeLimitDetail.discretionaryRate.n}/${feeLimitDetail.discretionaryRate.d}) 적용 시 ${won(feeLimit)}`
        : '';
      if (feeLimitDetail?.beforeValue !== undefined && feeLimitDetail.beforeLimit !== undefined && feeLimitDetail.afterLimit !== undefined) {
        parts.push(
          `청구감축 전 한도 ${won(feeLimitDetail.beforeLimit)}(${ordinaryFeeFormula(feeLimitDetail.beforeValue)}) − 감축 후 한도 ${won(feeLimitDetail.afterLimit)} = ${won(feeLimitDetail.baseLimit)}${rateSuffix}`,
        );
      } else {
        parts.push(
          `변호사보수의 소송비용산입에 관한 규칙 제3조에 의거 산정하면 ${ordinaryFeeFormula(feeBasis)}=${won(feeLimitDetail?.baseLimit ?? feeLimit)}${rateSuffix}`,
        );
      }
      if (recognized !== net && recognized !== feeLimit) {
        parts.push(`실제 지급액 ${won(net)} 중 검토 인정액 ${won(recognized)}을 소송비용으로 산입함`);
      } else if (recognized < feeLimit) {
        parts.push('실제 지급한 변호사보수를 소송비용으로 산입함');
      } else if (net > feeLimit) {
        parts.push(`실제 지급액 ${won(net)} 중 한도액 산입`);
      }
    } else {
      parts.push(`증빙 검토 인정액 ${won(recognized)} 산입`);
    }
  } else if (cost.kind === '송달료') {
    const breakdown = deliveryBreakdown(cost);
    if (breakdown) {
      parts.push(isApplication ? `${breakdown}(잔액은 확정 후 등록된 환급계좌로 자동 환급됨)` : breakdown);
    } else if (refund > 0n) {
      parts.push(`환급액 ${num(refund)} 제외`);
    } else if (recognized !== net) {
      parts.push(`실제 지출액 ${won(net)} 중 검토 인정액 ${won(recognized)} 산입`);
    }
  } else {
    if (refund > 0n) parts.push(`환급액 ${num(refund)} 제외`);
    if (recognized !== net) parts.push(`실제 지출액 ${won(net)} 중 검토 인정액 ${won(recognized)} 산입`);
  }

  if (cost.evidence?.trim()) parts.push(cost.evidence.trim());

  return [...new Set(parts)];
}

export function formatExpenseRemarkLines(
  { applicant, respondent }: Pick<MergedExpenseRow, 'applicant' | 'respondent'>,
  parties: Party[],
  partyName: (id: string) => string,
  isApplication = false,
): string[] {
  const appParts = applicant ? expenseRemarkParts(applicant, isApplication) : [];
  const respParts = respondent ? expenseRemarkParts(respondent, isApplication) : [];
  const common = appParts.filter(part => respParts.includes(part));
  const lines = common.length ? [`[양측 공통] ${common.join(' · ')}`] : [];

  function addSide(expense: ReviewedExpense | undefined, group: '신청인' | '피신청인', parts: string[]) {
    if (!expense) return;
    const groupIds = parties.filter(party => party.group === group).map(party => party.id);
    const coversGroup = groupIds.length === expense.owners.length && groupIds.every(id => expense.owners.includes(id));
    const names = coversGroup ? '' : expense.owners.map(partyName).join(', ');
    const remaining = parts.filter(part => !common.includes(part));
    if (!names && !remaining.length) return;
    const sideTag = applicant && respondent ? group : '';
    const prefix = [sideTag, names].filter(Boolean).join(': ');
    lines.push([prefix && `[${prefix}]`, remaining.join(' · ')].filter(Boolean).join(' '));
  }

  addSide(applicant, '신청인', appParts);
  addSide(respondent, '피신청인', respParts);
  return lines;
}

export function formatSubtotalRemarks(calculation: LitigationCalculation, twoColumns: boolean) {
  const sideStages = (side: 'applicant' | 'respondent') => calculation.stageResults
    .filter(result => result.totals[side] > 0n)
    .map(result => `${result.level} ${num(result.totals[side])}`);

  const appParts = sideStages('applicant');
  const respParts = sideStages('respondent');
  const mainSubtotalLines: string[] = [];
  if (appParts.length > 1) mainSubtotalLines.push(twoColumns ? `[신청인] ${appParts.join(' ＋ ')}` : appParts.join(' ＋ '));
  if (twoColumns && respParts.length > 1) mainSubtotalLines.push(`[피신청인] ${respParts.join(' ＋ ')}`);

  const grandTotalLines: string[] = [];
  if (calculation.mainTotals.applicant > 0n && calculation.applicationTotal > 0n) {
    const appText = `본안비용 ${num(calculation.mainTotals.applicant)} ＋ 신청비용 ${num(calculation.applicationTotal)}`;
    grandTotalLines.push(twoColumns ? `[신청인] ${appText}` : appText);
  }
  return { mainSubtotalLines, grandTotalLines };
}

type PartyValueRow = { partyId: string; partyName: string; cells: string[]; sideSummary?: true; indented?: true };

export type PartyValueSummaryTable = {
  mode: 'parties';
  columns: { key: string; stageLabel: string; claimLabel: string }[];
  rows: PartyValueRow[];
  totals: { key: string; span: number; direct: boolean; amount: bigint | null; combineMode?: CounterFeeMode }[];
  totalLabel: string;
  claimTotals?: (bigint | null)[];
};

export type ValueSummaryTable =
  | PartyValueSummaryTable
  | {
      mode: 'stages';
      columns: { key: string; label: string }[];
      rows: { label: string; cells: (bigint | null)[] }[];
    };

export function groupValueSummaryColumns(table: PartyValueSummaryTable) {
  let offset = 0;
  return table.totals.map(total => {
    const cols = table.columns.slice(offset, offset + total.span);
    offset += total.span;
    return { total, cols, stageLabel: cols[0]?.stageLabel ?? '' };
  });
}

function sideValueSummary(stage: Stage, side: Party[], applicant: boolean, counter: boolean): string {
  const claim = counter ? '반소' : '본소';
  const enabled = counter ? stage.useCounterIndividualValues === true : stage.useIndividualValues !== false;
  if (!enabled || usesClaimRelations(stage, claim)) return '—';

  const ids = side.map(party => party.id);
  if (ids.length < 2) return '—';

  const bundles = (counter ? stage.counterValues : stage.mainValues) ?? [];
  const values = new Map<string, bigint | null>();
  for (const id of ids) {
    const bundleIndex = bundles.findIndex(bundle => bundle.ids.includes(id));
    const key = bundleIndex < 0 ? `party:${id}` : `bundle:${bundleIndex}`;
    if (values.get(key) == null) values.set(key, stageMemberValue(stage, id, counter));
  }

  const entered = [...values.values()].filter(value => value !== null);
  if (!entered.length) return '—';
  const relation = sideValueRelation(stage, applicant, counter);
  if (relation === '기타') return '기타 · 별도 산정';
  if (entered.length !== values.size) return `${relation} · 미입력`;

  const savedRelation = applicant ? stage.applicantValueRelation : stage.opponentValueRelation;
  if (!counter && !savedRelation && ids.some(id => stage.members[id].valueType)) {
    const total = combineStageMemberValues(stage, ids, relation);
    return total === null ? `${relation} · 미입력` : `${relation} · ${num(total)}`;
  }
  const total = num(combinePartyValues(entered, relation));
  if (relation === '흡수') return `흡수 · 최댓값 ${total}`;
  return `합산 · ${total}`;
}

type PartyValueColumn = {
  key: string;
  stage: Stage;
  stageLabel: string;
  claimLabel: string;
  amount: bigint | null;
  counter: boolean;
  expansionClaim?: '본소' | '반소';
};

export function buildValueSummaryTable(
  stages: Stage[],
  stageResults: LitigationCalculation['stageResults'],
  parties: Party[],
  label: (p: Party) => string,
): ValueSummaryTable | null {
  if (!stages.length) return null;
  const hasMultipleStages = stages.length > 1;
  const hasCounter = stages.some(s => Boolean(s.counter));
  const hasScopeValues = stages.some(s => Boolean(reviewScopeValues(s)));
  const hasExpansions = stages.some(s => Boolean(s.claimExpansions?.length));
  const hasIndividual = stages.some(s =>
    Boolean(usesClaimRelations(s, '본소') && s.claimRelations?.length) ||
    Boolean(usesClaimRelations(s, '반소') && s.counterClaimRelations?.length) ||
    s.useIndividualValues === true ||
    s.useCounterIndividualValues === true ||
    Boolean(s.mainValues?.length) ||
    Boolean(s.counterValues?.length) ||
    Object.values(s.members).some(m => Boolean(m.value || m.counterValue)),
  );
  if (!hasMultipleStages && !hasCounter && !hasScopeValues && !hasExpansions && !hasIndividual) return null;

  if (hasIndividual) {
    const columns = stageResults.flatMap(({ stage, level, mainValue, counterValue }): PartyValueColumn[] => {
      const base = stage.counter
        ? [
            { key: `${stage.id}:main`, stage, stageLabel: level, claimLabel: '본소', counter: false, amount: mainValue },
            { key: `${stage.id}:counter`, stage, stageLabel: level, claimLabel: isNewAppealCounter(stage) ? '신규 반소' : '반소', counter: true, amount: counterValue },
          ]
        : [{ key: `${stage.id}:main`, stage, stageLabel: level, claimLabel: '소가', counter: false, amount: mainValue }];
      const expClaims = (['본소', '반소'] as const).filter(claim =>
        stage.claimExpansions?.some(expansion => expansion.claim === claim),
      );
      return [
        ...base,
        ...expClaims.map(claim => ({
          key: `${stage.id}:exp:${claim}`,
          stage,
          stageLabel: level,
          claimLabel: `${claim} 청구확장`,
          counter: claim === '반소',
          expansionClaim: claim,
          amount: claimExpansionIncreaseTotal(stage, claim),
        })),
      ];
    }).map(col => {
      const { stage, counter } = col;
      const claim = counter ? '반소' : '본소';
      const people = claimAllocationParties(stage, parties, claim);
      const applicants = people.filter(isApplicantSideParty);
      const respondents = people.filter(party => !isApplicantSideParty(party));
      const usesMatrix = usesClaimRelations(stage, claim);
      return {
        ...col, claim, applicants, respondents,
        participantIds: new Set(people.map(party => party.id)),
        singlePartyIds: new Set([applicants, respondents].filter(side => side.length === 1).map(side => side[0].id)),
        individualEnabled: counter ? stage.useCounterIndividualValues === true : stage.useIndividualValues !== false,
        usesMatrix,
        relations: usesMatrix ? stageClaimRelations(stage, claim) : [],
      };
    });

    const activeParties = parties.filter(party => stages.some(s => Boolean(s.members[party.id])));
    const singlePartyValue = (col: typeof columns[number], id: string) => {
      if (!col.singlePartyIds.has(id) || col.amount === null) return null;
      return num(col.amount);
    };
    const rows: PartyValueRow[] = activeParties.map(party => ({
      partyId: party.id, partyName: label(party),
      cells: columns.map(col => {
        const { stage } = col;
        if (!stage.members[party.id])
          return col.stageLabel === '항소심' ? '항소 미참여' : col.stageLabel + ' 미참여';
        if (!col.participantIds.has(party.id)) return '반소 미참여';
        if (col.expansionClaim) {
          const matched = (stage.claimExpansions || []).filter(
            expansion => expansion.claim === col.expansionClaim && expansion.partyId === party.id,
          );
          if (!matched.length) return '—';
          const increases = matched.map(expansionIncrease);
          return increases.some(v => v === null)
            ? '미입력'
            : num(increases.reduce<bigint>((sum, v) => sum + v!, 0n));
        }
        if (col.relations.length) return '—'; // Filled from the active claim matrix below.
        const entered = col.usesMatrix ? null : stageMemberValue(stage, party.id, col.counter);
        if (entered !== null) return num(entered);
        return singlePartyValue(col, party.id) ??
          (col.singlePartyIds.has(party.id) || col.usesMatrix || col.individualEnabled ? '미입력' : '균분 적용');
      }),
    }));
    for (const [i, col] of columns.entries()) {
      if (col.expansionClaim || !col.relations.length) continue;
      const { stage, claim: colClaim, relations: claims } = col;

      const compact = new Set(claims.map(r => r.plaintiffId)).size === 1 &&
        claims.every(r => claimPlaintiffs(r).length === 1 && r.defendantIds.length === 1);
      const pSimple = claims.every(r => claimPlaintiffs(r).length === 1);
      const dSimple = claims.every(r => r.defendantIds.length === 1);

      for (const row of rows) {
        if (!col.participantIds.has(row.partyId)) continue;
        const matchedClaims = claims.filter(r => claimPlaintiffs(r).includes(row.partyId) || r.defendantIds.includes(row.partyId));
        if (!matchedClaims.length) {
          row.cells[i] = '청구 관계 없음';
          continue;
        }
        const [firstClaim] = matchedClaims;
        if (matchedClaims.length === 1 && claimPlaintiffs(firstClaim).length === 1 && firstClaim.defendantIds.length === 1) {
          row.cells[i] = /^\d{1,16}$/.test(firstClaim.amount) ? num(BigInt(firstClaim.amount)) : '미입력';
          continue;
        }
        const wholeValue = singlePartyValue(col, row.partyId);
        if (wholeValue !== null) {
          row.cells[i] = wholeValue;
          continue;
        }
        const party = activeParties.find(p => p.id === row.partyId);
        const isMainPlaintiff = Boolean(party && stage.mainValueTarget &&
          (stage.mainValueTarget === '신청인측') === isApplicantSideParty(party));
        const isPlaintiff = colClaim === '반소' ? !isMainPlaintiff : isMainPlaintiff;

        if (compact) {
          const against = claims.filter(r => r.defendantIds.includes(row.partyId));
          if (against.length) {
            row.cells[i] = against.every(r => /^\d{1,16}$/.test(r.amount))
              ? num(against.reduce((sum, r) => sum + BigInt(r.amount), 0n)) : '미입력';
          } else {
            const filed = claims.some(r => claimPlaintiffs(r).includes(row.partyId));
            row.cells[i] = filed ? '상대방별 표시' : '미입력';
          }
          continue;
        }

        if (isPlaintiff && pSimple) {
          const matched = claims.filter(r => claimPlaintiffs(r).includes(row.partyId));
          row.cells[i] = matched.length
            ? matched.every(r => /^\d{1,16}$/.test(r.amount))
              ? num(matched.reduce((sum, r) => sum + BigInt(r.amount), 0n)) : '미입력'
            : '미입력';
        } else if (!isPlaintiff && dSimple) {
          const matched = claims.filter(r => r.defendantIds.includes(row.partyId));
          row.cells[i] = matched.length
            ? matched.every(r => /^\d{1,16}$/.test(r.amount))
              ? num(matched.reduce((sum, r) => sum + BigInt(r.amount), 0n)) : '미입력'
            : '미입력';
        } else {
          const hasAny = claims.some(r =>
            isPlaintiff ? claimPlaintiffs(r).includes(row.partyId) : r.defendantIds.includes(row.partyId));
          row.cells[i] = hasAny ? '청구별 표시' : '미입력';
        }
      }

      if (!compact && (!pSimple || !dSimple)) {
        const name = (id: string) => rows.find(row => row.partyId === id)?.partyName || '당사자 미선택';
        const pRole = colClaim === '반소' ? '반소원고' : '원고';
        const dRole = colClaim === '반소' ? '반소피고' : '피고';
        for (const claim of claims) {
          if (claimPlaintiffs(claim).length <= 1 && claim.defendantIds.length <= 1) continue;
          const cells = columns.map(() => '—');
          cells[i] = /^\d{1,16}$/.test(claim.amount) ? num(BigInt(claim.amount)) : '미입력';
          rows.push({
            partyId: `${col.key}:${claim.id}`,
            cells,
            partyName: `${claimPlaintiffs(claim).map(name).join(', ') || `${pRole} 미선택`} → ${claim.defendantIds.map(name).join(', ') || `${dRole} 미선택`} (공통 청구)`,
          });
        }
      }
    }
    const sides = [true, false].map(applicant => {
      const side = activeParties.filter(party => isApplicantSideParty(party) === applicant);
      const sideIds = new Set(side.map(party => party.id));
      const cells = columns.map(col => col.expansionClaim ? '—' :
        sideValueSummary(col.stage, applicant ? col.applicants : col.respondents, applicant, col.counter));
      const summary: PartyValueRow = {
        partyId: applicant ? 'applicant' : 'respondent',
        partyName: applicant ? '신청인 측' : '피신청인 측',
        cells,
        sideSummary: true,
      };
      return { applicant, summary, rows: rows.slice(0, activeParties.length).filter(row => sideIds.has(row.partyId)) };
    });
    const hasSideSummary = sides.some(({ summary }) => summary.cells.some(cell => cell !== '—'));
    const groupedRows: PartyValueRow[] = hasSideSummary ? [
      ...sides.flatMap(({ applicant, summary, rows: sideRows }) => {
        if (!sideRows.length) return [];
        const formattedSummary: PartyValueRow = {
          ...summary,
          cells: summary.cells.map((cell, i) => {
            if (cell !== '—') return cell;
            const col = columns[i];
            if (col.expansionClaim) return '—';
            return (applicant ? col.applicants : col.respondents).length === 1 ? '단독' : '—';
          }),
        };
        return [formattedSummary, ...sideRows.map(row => ({ ...row, indented: true as const }))];
      }),
      ...rows.slice(activeParties.length),
    ] : rows;

    const totals = stageResults.map(({ stage, value }) => {
      const expCount = (['본소', '반소'] as const).filter(c => stage.claimExpansions?.some(e => e.claim === c)).length;
      return {
        key: stage.id,
        span: (stage.counter ? 2 : 1) + expCount,
        direct: !stage.counter && !reviewScopeValues(stage),
        amount: value,
        ...(stage.counter && stage.counterFeeMode && !expCount ? { combineMode: stage.counterFeeMode } : {}),
      };
    });
    const totalLabel = stages.every(stage => !stage.counter && !reviewScopeValues(stage))
      ? '심급 전체 소가(직접 입력)' : '심급 전체 소가';
    const claimTotals = hasCounter || hasExpansions ? columns.map(col => col.amount) : undefined;
    return {
      mode: 'parties',
      columns: columns.map(({ key, stageLabel, claimLabel }) => ({ key, stageLabel, claimLabel })),
      rows: groupedRows,
      totals,
      totalLabel,
      claimTotals,
    };
  }

  const columns: { key: string; label: string; main: bigint | null; counter: bigint | null; total: bigint | null }[] = [];
  for (const sr of stageResults) {
    const scope = reviewScopeValues(sr.stage);
    const parseOpt = (v: string | undefined) => v && /^\d{1,16}$/.test(v) ? BigInt(v) : null;
    if (scope) {
      const hasPriorCounter = Boolean(scope.counter);
      const pMain = scope.main.plaintiff.partyIds.length ? parseOpt(scope.main.plaintiff.amount) : 0n;
      const dMain = scope.main.defendant.partyIds.length ? parseOpt(scope.main.defendant.amount) : 0n;
      const pCounterDefendant = scope.counter ? (scope.counter.defendant.partyIds.length ? parseOpt(scope.counter.defendant.amount) : 0n) : null;
      const dCounterPlaintiff = scope.counter ? (scope.counter.plaintiff.partyIds.length ? parseOpt(scope.counter.plaintiff.amount) : 0n) : null;
      const combineClaim = (m: bigint, c: bigint) =>
        hasPriorCounter && sr.stage.counterFeeMode === '흡수' ? (m > c ? m : c) : m + c;
      if ((pMain ?? 0n) > 0n || (pCounterDefendant ?? 0n) > 0n) {
        const m = pMain ?? 0n, c = pCounterDefendant ?? 0n;
        columns.push({
          key: `${sr.stage.id}:p`,
          label: `${sr.level} ${hasPriorCounter ? '원고(반소피고)' : '원고'} 불복`,
          main: m,
          counter: hasPriorCounter ? c : null,
          total: combineClaim(m, c),
        });
      }
      if ((dMain ?? 0n) > 0n || (dCounterPlaintiff ?? 0n) > 0n) {
        const m = dMain ?? 0n, c = dCounterPlaintiff ?? 0n;
        columns.push({
          key: `${sr.stage.id}:d`,
          label: `${sr.level} ${hasPriorCounter ? '피고(반소원고)' : '피고'} 불복`,
          main: m,
          counter: hasPriorCounter ? c : null,
          total: combineClaim(m, c),
        });
      }
      if (isNewAppealCounter(sr.stage) && sr.counterValue !== null) {
        columns.push({ key: `${sr.stage.id}:new-counter`, label: `${sr.level} 신규 반소`, main: null, counter: sr.counterValue, total: sr.counterValue });
      }
    } else {
      columns.push({ key: sr.stage.id, label: sr.level, main: sr.mainValue, counter: sr.stage.counter ? sr.counterValue : null, total: sr.value });
    }
    if (sr.stage.claimExpansions?.length) {
      const hasMainExp = sr.stage.claimExpansions.some(e => e.claim === '본소');
      const hasCounterExp = sr.stage.claimExpansions.some(e => e.claim === '반소');
      const mainExp = hasMainExp ? claimExpansionIncreaseTotal(sr.stage, '본소') : null;
      const counterExp = hasCounterExp ? claimExpansionIncreaseTotal(sr.stage, '반소') : null;
      const expLabel = hasMainExp && hasCounterExp
        ? `${sr.level} 청구확장`
        : hasCounterExp
          ? `${sr.level} 반소원고 청구확장`
          : `${sr.level} 원고 청구확장`;
      const expTotal = hasMainExp && hasCounterExp
        ? (mainExp !== null && counterExp !== null
            ? (sr.stage.counterFeeMode === '흡수' ? (mainExp > counterExp ? mainExp : counterExp) : mainExp + counterExp)
            : null)
        : hasCounterExp ? counterExp : mainExp;
      columns.push({
        key: `${sr.stage.id}:exp`,
        label: expLabel,
        main: hasMainExp ? mainExp : null,
        counter: hasCounterExp ? counterExp : null,
        total: expTotal,
      });
    }
  }
  if (!columns.length) return null;
  const rows: { label: string; cells: (bigint | null)[] }[] = [
    { label: '본소', cells: columns.map(c => c.main) },
    ...(hasCounter ? [{ label: '반소', cells: columns.map(c => c.counter) }] : []),
    { label: '합계(전체 소가)', cells: columns.map(c => c.total) },
  ];
  return { mode: 'stages', columns: columns.map(({ key, label: colLabel }) => ({ key, label: colLabel })), rows };
}

export function subjectParticle(name: string): string {
  const cleaned = name.replace(/\([^)]*\)\s*$/, '').trim() || name.trim();
  if (!cleaned) return '이(가)';
  const ch = cleaned[cleaned.length - 1];
  const last = cleaned.charCodeAt(cleaned.length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) {
    return (last - 0xac00) % 28 !== 0 ? '이' : '가';
  }
  if (/[A-Za-z]/.test(ch)) {
    return /[LMNRlmnr]/.test(ch) ? '이' : '가';
  }
  if (/[0-9]/.test(ch)) {
    return /[013678]/.test(ch) ? '이' : '가';
  }
  return '이(가)';
}

export function partialStatementIssue(stages: Stage[], calculation: LitigationCalculation) {
  if (!hasPartialCounter(stages)) return '';
  if (calculation.errors.length) return calculation.errors.join(' ');
  if (calculation.application.unallocatedRelations?.size) return '일부반소 신청비용의 부담 기준을 확인하세요.';
  if (!calculation.settlements.length || calculation.settlements.some(row => row.missing || !row.offset))
    return '일부반소의 비용과 부담 주문을 확인하세요.';
  return '';
}

export function partialPartySummary(stage: Stage, parties: Party[], label: (party: Party) => string) {
  if (!stage.counter || !stage.partialCounter) return '';
  const names = (ids: string[]) => parties.filter(p => ids.includes(p.id)).map(label).join(', ');
  return `일부반소 · 반소원고 ${names(stage.partialCounter.counterPlaintiffIds)} · 반소피고 ${names(stage.partialCounter.counterDefendantIds)}`;
}

export function offsetSummary(row: LitigationCalculation['settlements'][number]) {
  if (!row.offset) return '';
  const { forward, reverse } = row.offset;
  const [first, second] = row.negative ? [reverse, forward] : [forward, reverse];
  return `상계 후 ${row.negative ? '② − ①' : '① − ②'} = ${won(first.n)} − ${won(second.n)} = ${won(row.payable.n)}`;
}

export function settlementSectionTitle(
  parties: Party[],
  report: ReturnType<typeof buildSettlementReport>,
  applicationUnallocated: boolean,
): string {
  const suffix = applicationUnallocated ? '소송비용 산출액' : '소송비용액';
  const settled = report.flatMap(g => g.rows).filter(r => !r.missing);
  const allForward = settled.length > 0 && settled.every(r => !r.negative);
  if (!allForward) return `2. 당사자별 상환하여야 할 ${suffix}`;
  const applicants = parties.filter(p => p.group === '신청인');
  const respondents = parties.filter(p => p.group === '피신청인');
  const respWord = respondents.length > 1 ? '피신청인들이' : '피신청인이';
  const appWord = applicants.length > 1 ? '신청인들에게' : '신청인에게';
  return `2. ${respWord} ${appWord} 상환하여야 할 ${suffix}`;
}

export function formatStatementCaseNumbers(stages: Stage[]): string {
  return stages
    .flatMap(s => {
      const counterNumber = isNewAppealCounter(s)
        ? s.appealCounterFiling?.number?.trim() || s.counterNumber?.trim()
        : s.counterNumber?.trim();
      return [
        s.number?.trim() ? `${s.number.trim()}${s.counter ? '(본소)' : ''}` : '',
        s.counter && counterNumber ? `${counterNumber}(반소)` : '',
      ];
    })
    .filter(Boolean)
    .join(', ');
}

export function formatStatementApplicantLabel(
  stages: Stage[],
  parties: Party[],
  label: (p: Party) => string,
): string {
  const applicants = parties.filter(p => p.group === '신청인');
  if (!applicants.length) return '신청인';

  const plaintiffSide =
    stages.find(s => s.mainValueTarget)?.mainValueTarget ??
    (stages[0] ? inferFirstStagePlaintiffSide(stages[0], parties) : undefined);
  if (!plaintiffSide) return applicants.map(label).join(', ');

  const isMainPlaintiff = plaintiffSide === '신청인측';
  const baseRole = isMainPlaintiff ? '원고' : '피고';

  // Counterclaim participation can change on appeal. List it beside each stage.
  if (hasPartialCounter(stages)) return `${baseRole} ${applicants.map(label).join(', ')}`;
  const counterStage = stages.find(s => Boolean(s.counter));
  let counterRole: '반소원고' | '반소피고' | '' = '';
  if (counterStage) {
    const applicantIds = new Set(applicants.map(p => p.id));
    if (isNewAppealCounter(counterStage)) {
      const pIds = counterStage.appealCounterFiling?.plaintiffIds ?? [];
      const dIds = counterStage.appealCounterFiling?.defendantIds ?? [];
      if (pIds.some(id => applicantIds.has(id))) counterRole = '반소원고';
      else if (dIds.some(id => applicantIds.has(id))) counterRole = '반소피고';
      else counterRole = isMainPlaintiff ? '반소피고' : '반소원고';
    } else {
      counterRole = isMainPlaintiff ? '반소피고' : '반소원고';
    }
  }

  const plural = applicants.length > 1 ? '들' : '';
  return counterRole ? `${baseRole}(${counterRole})${plural}` : `${baseRole}${plural}`;
}
