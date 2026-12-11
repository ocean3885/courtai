import { summarizeOrders } from './burdenOrders';
import { describeOrder, type LitigationCalculation } from './litigationCalculation';
import { relationKey } from './relationIndex';
import { claimAllocationParties, stageClaimRelations } from './relationValues';
import { claimPlaintiffs, sideValueRelation, stageLevel, usesClaimRelations, isApplicantSideParty, type Cost, type Party, type Stage } from './caseInput';
import { claimExpansionIncreaseTotal, expansionIncrease } from './claimExpansions';
import { ordinaryFeeFormula } from './ordinaryFee';
import { isReviewBurdenMode, reviewScopeValues } from './appealValues';
import { isNewAppealCounter } from './appealCounter';
import { burden, combinePartyValues, combineStageMemberValues, type Amount, stageMemberValue, type ReviewedExpense } from './costReview';
import type { buildSettlementReport } from './settlementReport';

const won = (amount: bigint) => `${amount.toLocaleString('ko-KR')}원`;
const num = (amount: bigint) => amount.toLocaleString('ko-KR');

function rateText({ n, d }: Amount) {
  return n * 100n % d === 0n ? `${n * 100n / d}%` : `${n}/${d}`;
}

export function appliedOrderSummary(stages: Stage[], parties: Party[], label: (p: Party) => string) {
  const { rows, issues } = summarizeOrders(stages, parties);
  if ((stages.length === 1 && !stages[0].allocateToClaimOpponents && !stages[0].allocateToCounterClaimOpponents) || issues.length || !rows.length || stages.some(s => s.rules.some(r => isReviewBurdenMode(r.mode))))
    return stages.flatMap((stage, i) => stage.rules.map(rule =>
      stageLevel(stage, i) + ' · ' + describeOrder(rule, parties, label, stage)));
  const summaries = new Map<string, { owner: Party; context: string; order: string; opponents: Set<string> }>();
  const position = new Map(parties.map((party, i) => [party.id, i]));
  rows.sort((a, b) => a.stage - b.stage || position.get(a.owner)! - position.get(b.owner)! ||
    position.get(a.opponent)! - position.get(b.opponent)!);
  for (const row of rows) {
    const owner = parties.find(p => p.id === row.owner)!;
    const rule = row.rule;
    const ownerOnLeft = rule.left.includes(row.owner);
    const rates = rule.mode === '비율로 분담' || rule.mode === '1측 전부 부담' || rule.mode === '2측 전부 부담'
      ? `신청인 측 ${rateText(burden(rule, !ownerOnLeft))} · 상대방 측 ${rateText(burden(rule, ownerOnLeft))}` : rule.mode;
    const key = JSON.stringify([owner.id, row.stage, row.source, rule.id, row.claim, row.appealPart, rates]);
    const group = summaries.get(key) ?? {
      owner, opponents: new Set<string>(), context: stageLevel(stages[row.stage], row.stage) + ' 비용',
      order: [stageLevel(stages[row.source], row.source) + ' 주문', rule.scope, row.claim,
        row.appealPart && row.appealPart + ' 불복분', rates].filter(Boolean).join(' · '),
    };
    group.opponents.add(row.opponent);
    summaries.set(key, group);
  }
  return Array.from(summaries.values(), group =>
    group.context + ' · ' + label(group.owner) + ' ↔ ' + parties.filter(p => group.opponents.has(p.id)).map(label).join(', ') +
    ' · ' + group.order);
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
  const { cost, feeBasis, feeLimit, net, recognized, refund } = expense;
  const parts: string[] = [];
  if (cost.kind === '변호사보수') {
    if (feeBasis !== null && feeLimit !== null) {
      parts.push(`변호사보수의 소송비용산입에 관한 규칙 제3조에 의거 산정하면 ${ordinaryFeeFormula(feeBasis)}=${won(feeLimit)}`);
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

type PartyValueRow = { partyId: string; partyName: string; cells: string[]; sideSummary?: true };

export type ValueSummaryTable =
  | {
      mode: 'parties';
      columns: { key: string; stageLabel: string; claimLabel: string }[];
      rows: PartyValueRow[];
      totals: { key: string; span: number; direct: boolean; amount: bigint | null }[];
      totalLabel: string;
      claimTotals?: (bigint | null)[];
      singlePartyValueNote?: string;
    }
  | {
      mode: 'stages';
      columns: { key: string; label: string }[];
      rows: { label: string; cells: (bigint | null)[] }[];
    };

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
  if (relation === '기타') return relation;
  if (entered.length !== values.size) return `${relation} · 미입력`;

  const savedRelation = applicant ? stage.applicantValueRelation : stage.opponentValueRelation;
  if (!counter && !savedRelation && ids.some(id => stage.members[id].valueType)) {
    const total = combineStageMemberValues(stage, ids, relation);
    return total === null ? `${relation} · 미입력` : `${relation} · ${num(total)}`;
  }
  const total = num(combinePartyValues(entered, relation));
  if (relation === '흡수') return `흡수 · 최댓값 ${total}`;
  return entered.length > 1 ? `합산 · ${entered.map(num).join(' + ')} = ${total}` : `합산 · ${total}`;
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
    let showsSinglePartyValue = false;
    const singlePartyValue = (col: typeof columns[number], id: string) => {
      if (!col.singlePartyIds.has(id) || col.amount === null) return null;
      showsSinglePartyValue = true;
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
      return { summary, rows: rows.slice(0, activeParties.length).filter(row => sideIds.has(row.partyId)) };
    });
    const hasSideSummary = sides.some(({ summary }) => summary.cells.some(cell => cell !== '—'));
    const groupedRows = hasSideSummary ? [
      ...sides.flatMap(side => side.rows.length ? [side.summary, ...side.rows] : []),
      ...rows.slice(activeParties.length),
    ] : rows;

    const totals = stageResults.map(({ stage, value }) => {
      const expCount = (['본소', '반소'] as const).filter(c => stage.claimExpansions?.some(e => e.claim === c)).length;
      return {
        key: stage.id,
        span: (stage.counter ? 2 : 1) + expCount,
        direct: !stage.counter && !reviewScopeValues(stage),
        amount: value,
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
      singlePartyValueNote: showsSinglePartyValue ? '개별 입력이 없는 단독 당사자에게는 해당 청구의 전체 소가를 표시합니다.' : undefined,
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
  const last = cleaned.charCodeAt(cleaned.length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) {
    return (last - 0xac00) % 28 !== 0 ? '이' : '가';
  }
  return '이(가)';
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

export function buildCourtFootnotes(stages: Stage[], parties: Party[], calculation: LitigationCalculation) {
  const notes: { id: string; text: string }[] = [];
  const allExpenses = [...calculation.main.expenses, ...calculation.application.expenses];
  if (allExpenses.some(e => e.cost.kind === '변호사보수')) {
    notes.push({ id: 'fee-limit', text: '변호사보수액은 대법원규칙에 의하여 산정된 금액과 실제 지급한(또는 지급할) 금액 중 적은 금액을 소송비용으로 인정한다(민사소송법 제109조 제1항, 변호사보수의 소송비용 산입에 관한 규칙 제3조 제1항).' });
  }
  if (stages.some(s => Boolean(s.counter))) {
    notes.push({ id: 'counterclaim', text: '변호사보수 산정의 기준이 되는 소송목적의 값은 본소와 반소의 목적이 다른 경우에는 본소 소가와 반소 소가를 합산한 금액으로, 그 목적이 동일한 경우에는 각 소송목적의 값 중 다액으로 한다(대법원 1993. 5. 15.자 1993마410 결정, 2022. 7. 18.자 2021마7326 결정 참조).' });
  }
  const multiApplicant = parties.filter(p => p.group === '신청인').length > 1;
  const multiRespondent = parties.filter(p => p.group === '피신청인').length > 1;
  if (multiApplicant || multiRespondent) {
    notes.push({ id: 'multiple-parties', text: '원고 또는 피고가 수인인 경우 소송목적의 값에 따라 정하여지는 부분(변호사보수·인지대 등)은 소송목적의 값의 비율에 따라 안분하고, 소송목적의 값과 관계없이 일정하게 정해지는 부분(송달료·감정료 등)은 당사자 수에 따라 균등하게 배분한다(대법원 1991. 8. 22.자 1991마420 결정, 2014. 2. 3.자 2013마1581 결정, 2001. 10. 16.자 2001마1774 결정 참조).' });
  }
  if (stages.some(s => s.rules.some(r => isReviewBurdenMode(r.mode)))) {
    notes.push({ id: 'review-costs', text: '항소·상고비용 중 각 당사자의 항소·상고로 인한 부분으로 구분된 경우 인지대는 각자가 부담하고, 변호사보수는 각 항소·상고 소가의 비율에 따라 안분하며, 송달료는 양측에 균분한다(서울고등법원 2022. 3. 30.자 2021라21026 결정 참조).' });
  }
  if (calculation.application.expenses.length > 0) {
    notes.push({ id: 'application-costs', text: '소송비용확정신청비용은 본안 주문에서 산정할 수 있는 부담률 또는 별도로 입력한 부담률을 적용한다.' });
  }
  return notes;
}
