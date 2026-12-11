import type { Party, Stage, StatementNotes } from './caseInput';
import type { ReviewedExpense } from './costReview';
import type { LitigationCalculation } from './litigationCalculation';
import {
  buildCourtFootnotes, buildStageExpenseRows, formatExpenseRemarkLines, formatSubtotalRemarks,
  hasRespondentColumn,
} from './statementPresentation';

export type StatementText = {
  id: string;
  automatic: string;
  text: string;
  basis: string;
  edited: boolean;
  needsReview: boolean;
};

function basisSignature(text: string): string {
  // A compact fingerprint lets us spot a changed basis without saving another copy of the remarks.
  let hash = 14695981039346656037n;
  for (let i = 0; i < text.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(text.charCodeAt(i))) * 1099511628211n);
  }
  return hash.toString(16).padStart(16, '0');
}

function expenseBasis(expense: ReviewedExpense | undefined) {
  if (!expense) return null;
  return [
    expense.cost.kind, [...expense.owners].sort(), expense.paid.toString(), expense.refund.toString(),
    expense.recognized.toString(), expense.feeBasis?.toString(), expense.feeLimit?.toString(),
  ];
}

export function buildStatementNotes(
  stages: Stage[], parties: Party[], calculation: LitigationCalculation,
  label: (party: Party) => string, notes?: StatementNotes,
) {
  const names = new Map(parties.map(party => [party.id, label(party)]));
  const name = (id: string) => names.get(id) ?? '당사자 확인 필요';
  function resolve(id: string, automatic: string, context: unknown[] = []): StatementText {
    const override = notes?.overrides[id];
    const basis = basisSignature(JSON.stringify([automatic, ...context]));
    const changed = Boolean(override && override.basis !== basis);
    return { id, automatic, text: override?.text ?? automatic, basis, edited: Boolean(override), needsReview: changed };
  }

  const remark = (key: (string | null)[], lines: string[], context: unknown[]) =>
    resolve('remark:' + JSON.stringify(key), lines.join('\n'), context);
  const twoColumns = hasRespondentColumn(calculation, parties);
  const stageRows = calculation.stageResults.map(result => {
    const rows = buildStageExpenseRows(result.expenses, parties, twoColumns).map(row => ({
      ...row,
      remark: remark(['expense', result.stage.id, row.applicant?.cost.id ?? null, row.respondent?.cost.id ?? null],
        formatExpenseRemarkLines(row, parties, name), [row.label, expenseBasis(row.applicant), expenseBasis(row.respondent)]),
    }));
    return {
      ...result,
      rows,
      subtotal: remark(['stage-total', result.stage.id], [],
        [result.level, result.totals.applicant.toString(), result.totals.respondent.toString()]),
    };
  }).filter(result => result.rows.length > 0);

  const applicationBasisByCost = new Map<string, string[]>();
  for (const line of calculation.application.lines) {
    const lines = applicationBasisByCost.get(line.costId) ?? [];
    lines.push(`${name(line.owner)} ↔ ${name(line.debtor)}: ${line.basis}`);
    applicationBasisByCost.set(line.costId, lines);
  }
  const applicationRows = calculation.application.expenses.map(expense => ({
    expense,
    remark: remark(['application', expense.cost.id], [
      ...formatExpenseRemarkLines({ applicant: expense }, parties, name, true),
      ...(applicationBasisByCost.get(expense.cost.id) ?? []),
    ], [expense.cost.title, expenseBasis(expense)]),
  }));
  const { mainSubtotalLines, grandTotalLines } = formatSubtotalRemarks(calculation, twoColumns);
  const mainSubtotal = remark(['main-total'], mainSubtotalLines,
    [calculation.mainTotals.applicant.toString(), calculation.mainTotals.respondent.toString()]);
  const applicationSubtotal = remark(['application-total'], [], [calculation.applicationTotal.toString()]);
  const grandTotal = remark(['grand-total'], grandTotalLines,
    [calculation.totals.applicant.toString(), calculation.totals.respondent.toString()]);
  const footnotes = buildCourtFootnotes(stages, parties, calculation)
    .map(note => resolve('footnote:' + note.id, note.text));
  const needsReview = footnotes.some(note => note.needsReview) ||
    (stageRows.length > 0 && (mainSubtotal.needsReview || stageRows.some(result =>
      result.subtotal.needsReview || result.rows.some(row => row.remark.needsReview)))) ||
    (applicationRows.length > 0 && (applicationSubtotal.needsReview || applicationRows.some(row => row.remark.needsReview))) ||
    ((stageRows.length > 0 || applicationRows.length > 0) && grandTotal.needsReview);
  return {
    twoColumns, stageRows, applicationRows, mainSubtotal, applicationSubtotal, grandTotal, footnotes,
    customFootnotes: notes?.customFootnotes ?? [], needsReview,
  };
}
