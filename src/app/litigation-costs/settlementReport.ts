import { add, nothing, type Amount, type CalculationStep } from './costReview';
import { type LitigationCalculation } from './litigationCalculation';
import { indexRelationLines, relationKey } from './relationIndex';

type Calculation = Pick<LitigationCalculation, 'main' | 'application' | 'settlements'>;
type FormulaLine = { costId?: string; amount: Amount; steps: CalculationStep[]; stageId?: string; order?: string; basis?: string };
export type FormulaParts = { forward: string; reverse: string; application: string; negative: boolean };
const number = (value: bigint) => value.toLocaleString('ko-KR');
const exact = (value: Amount) => value.d === BigInt(1) ? number(value.n) : `${number(value.n)}/${number(value.d)}`;

// Recombine complementary 본소·반소 split lines from the same expense when their remaining
// allocation path is identical and their split weights sum to 1 (e.g. f1 + f2 = 1).
function recombineSplitClaims(lines: FormulaLine[]): FormulaLine[] {
  const candidates = new Map<string, { lines: FormulaLine[]; weightSum: Amount; input: Amount; rest: CalculationStep[] }>();
  const order: (string | FormulaLine)[] = [];

  for (const line of lines) {
    if (line.amount.n === BigInt(0)) continue;
    const splitIdx = line.costId ? line.steps.findIndex(step => step.label === '본소·반소 배분') : -1;
    if (splitIdx < 0) {
      order.push(line);
      continue;
    }
    const input = line.steps[0]?.input ?? line.amount;
    const rest = line.steps.filter((_, idx) => idx !== splitIdx);
    const key = JSON.stringify([
      line.costId, line.stageId, line.order, line.basis,
      String(input.n), String(input.d),
      rest.map(step => [step.label, String(step.factor.n), String(step.factor.d)]),
    ]);
    let entry = candidates.get(key);
    if (!entry) {
      entry = { lines: [], weightSum: nothing, input, rest };
      candidates.set(key, entry);
      order.push(key);
    }
    entry.lines.push(line);
    entry.weightSum = add(entry.weightSum, line.steps[splitIdx].factor);
  }

  const result: FormulaLine[] = [];
  for (const item of order) {
    if (typeof item !== 'string') {
      result.push(item);
      continue;
    }
    const entry = candidates.get(item)!;
    if (entry.lines.length > 1 && entry.weightSum.n === entry.weightSum.d && entry.weightSum.n > BigInt(0)) {
      const mergedAmount = entry.lines.reduce((sum, line) => add(sum, line.amount), nothing);
      const mergedSteps = entry.rest.length
        ? [{ ...entry.rest[0], input: entry.input }, ...entry.rest.slice(1)]
        : [];
      result.push({ ...entry.lines[0], amount: mergedAmount, steps: mergedSteps });
    } else {
      result.push(...entry.lines);
    }
  }
  return result;
}

// Combine original amounts only when the complete allocation path agrees.
// Keep exact fractions and leave truncation to the settlement engine.
function expression(lines: FormulaLine[]): string {
  const groups = new Map<string, { base: Amount; steps: CalculationStep[] }>();
  for (const line of recombineSplitClaims(lines)) {
    if (line.amount.n === BigInt(0)) continue;
    const key = JSON.stringify([line.stageId, line.order, line.basis,
      line.steps.map(step => [step.label, String(step.factor.n), String(step.factor.d)])]);
    const group = groups.get(key) || { base: nothing, steps: line.steps };
    group.base = add(group.base, line.steps[0]?.input ?? line.amount);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ base, steps }) => [
    base.d === BigInt(1) ? exact(base) : `(${exact(base)})`,
    ...steps.map(step => exact(step.factor)),
  ].join(' × ')).join(' + ');
}

function reportIndex(calculation: Calculation) {
  return { main: indexRelationLines(calculation.main.lines), application: indexRelationLines(calculation.application.lines) };
}

function formatFormula(parts: FormulaParts): string {
  let formula = parts.forward || '0';
  if (parts.reverse) formula += ` − ${parts.reverse.includes(' + ') ? `(${parts.reverse})` : parts.reverse}`;
  if (parts.application) formula += ` + ${parts.application}`;
  return parts.negative ? `−(${formula})` : formula;
}

export function settlementFormulaParts(
  row: Calculation['settlements'][number],
  calculation: Calculation,
  index = reportIndex(calculation),
): FormulaParts {
  if (row.offset) {
    return { forward: number(row.offset.forward.n), reverse: number(row.offset.reverse.n),
      application: '', negative: row.negative };
  }
  return {
    forward: expression(index.main.get(relationKey(row.a.id, row.b.id)) || []),
    reverse: expression(index.main.get(relationKey(row.b.id, row.a.id)) || []),
    application: expression(index.application.get(relationKey(row.a.id, row.b.id)) || []),
    negative: row.negative,
  };
}

export function settlementFormula(row: Calculation['settlements'][number], calculation: Calculation, index = reportIndex(calculation)): string {
  return formatFormula(settlementFormulaParts(row, calculation, index));
}

// Retain the actual factors of each expense. Recombining complementary
// weights here would erase the difference between main and counter claims.
type Direction = { title: string; terms: string[] };

function offsetDetails(row: Calculation['settlements'][number], index: ReturnType<typeof reportIndex>) {
  if (!row.offset || row.missing) return;
  const forward = relationKey(row.a.id, row.b.id);
  const reverse = relationKey(row.b.id, row.a.id);
  function terms(key: string, withApplication: boolean) {
    const items: { label: string; line: FormulaLine }[] = (index.main.get(key) ?? []).map(line => ({
      label: [line.stage, line.claim, line.expenseName].filter(Boolean).join(' '), line,
    }));
    if (withApplication) {
      for (const line of index.application.get(key) ?? [])
        items.push({ label: `신청비용 ${line.kind}`, line });
    }
    return items.filter(({ line }) => line.amount.n !== 0n).map(({ label, line }) =>
      `${label}  ${expression([line])}`);
  }
  return [
    { title: `① 신청인이 상환받을 금액  ${number(row.offset.forward.n)}원`, terms: terms(forward, true) },
    { title: `② 피신청인이 상환받을 금액  ${number(row.offset.reverse.n)}원`, terms: terms(reverse, false) },
  ];
}

export function buildSettlementReport(calculation: Calculation) {
  const groups: { rows: Calculation['settlements']; formula: string; formulaParts?: FormulaParts; directions?: Direction[] }[] = [];
  const keys = new Map<string, number>();
  const relations = reportIndex(calculation);
  for (const row of calculation.settlements) {
    const formulaParts = row.missing ? undefined : settlementFormulaParts(row, calculation, relations);
    const formula = formulaParts ? formatFormula(formulaParts) : '';
    const directions = offsetDetails(row, relations);
    const key = row.missing || row.applicationUnallocated || row.payable.n === BigInt(0)
      ? JSON.stringify([row.a.id, row.b.id])
      : JSON.stringify([row.payer.id, row.negative, String(row.payable.n), formula, directions,
        [row.forward, row.reverse, row.applicationAmount].map(value => [String(value.n), String(value.d)])]);
    const index = keys.get(key);
    if (index === undefined) {
      keys.set(key, groups.length);
      groups.push({ rows: [row], formula, formulaParts, directions });
    } else {
      groups[index].rows.push(row);
    }
  }
  if (groups.some(group => group.directions)) {
    const order = new Map<string, number>();
    for (const { rows } of groups) {
      const payer = rows[0].payer.id;
      if (!order.has(payer)) order.set(payer, order.size);
    }
    groups.sort((a, b) => order.get(a.rows[0].payer.id)! - order.get(b.rows[0].payer.id)!);
  }
  return groups;
}
