import type { analyzeDistribution } from './distribution-analysis';
import { calculateDistribution } from './distribution-engine';
import { money, value } from './unsecured-review';

type Analysis = ReturnType<typeof analyzeDistribution>;
type Source = Analysis['rows'][number];
type Part = Extract<ReturnType<typeof calculateDistribution>, { ok: true }>['rows'][number];

// Keep original amounts at claim level. A ceiling or a partial request does not
// establish which components of the underlying debt are being recovered.
function breakdown(row: Source) {
  const field = (key: string) => money(value(row.claim, key));
  if (row.tax) return { principal: row.tax.principal, interest: row.tax.surcharge, costs: undefined, penalty: undefined };
  if (row.wage) return { principal: row.wage.principal, interest: row.wage.delay, costs: undefined, penalty: undefined };
  if (row.claim.kind === 'housingTenant')
    return { principal: field('depositAmount'), interest: undefined, costs: undefined, penalty: undefined };
  if (row.claim.kind === 'mortgage') {
    const interest = field('contractInterest'),
      delay = field('delayInterest');
    return {
      principal: field('securedPrincipal'),
      interest: interest === undefined || delay === undefined ? undefined : interest + delay,
      costs: undefined,
      penalty: field('penalty'),
    };
  }
  return {
    principal: row.unsecured?.principal,
    interest: row.unsecured?.interest,
    costs: row.unsecured?.costs,
    penalty: undefined,
  };
}

export function distributionRatio(paid: bigint, amount: bigint) {
  if (!amount) return '—';
  const scaled = (paid * 10000n + amount / 2n) / amount;
  return scaled / 100n + '.' + String(scaled % 100n).padStart(2, '0') + '%';
}

function totals(parts: Part[]) {
  let amount = 0n,
    payout = 0n,
    deposit = 0n;
  for (const p of parts) {
    amount += p.amount;
    if (p.settlement === 'deposit') deposit += p.paid;
    else payout += p.paid;
  }
  const paid = payout + deposit;
  return { amount, paid, payout, deposit, unpaid: amount - paid, ratio: distributionRatio(paid, amount) };
}

export function buildDistributionStatement(analysis: Analysis) {
  const plan = calculateDistribution(analysis);
  if (!plan.ok) return plan;
  const sources = new Map(analysis.rows.map((row) => [row.key, row]));
  const byClaim = new Map<string, Part[]>();
  for (const p of plan.rows) {
    const parts = byClaim.get(p.source) ?? [];
    parts.push(p);
    byClaim.set(p.source, parts);
  }
  // Allocate once against other workers and tenants, then protect the
  // employee's remaining priority claim within that employee's allocation.
  const splits = new Map<string, { worker: bigint; agency: bigint; name: string }>();
  const claims = Array.from(byClaim, ([key, parts]) => {
    const row = sources.get(key)!;
    const item = { row, parts, agencyName: '', ...breakdown(row), ...totals(parts) };
    const agency = row.wage?.agency;
    const top = parts.find((p) => p.kind === 'wageTop');
    if (!agency || !top) return [item];
    const remaining = top.amount - agency;
    const workerPaid = top.paid < remaining ? top.paid : remaining;
    const agencyPaid = top.paid - workerPaid;
    const agencyName = row.wage!.agencyName;
    splits.set(top.id, { worker: workerPaid, agency: agencyPaid, name: agencyName });
    const workerParts = parts
      .map((p) => (p === top ? { ...p, amount: remaining, paid: workerPaid, unpaid: remaining - workerPaid } : p))
      .filter((p) => p.amount > 0n);
    const agencyParts = [{ ...top, amount: agency, paid: agencyPaid, unpaid: agency - agencyPaid, method: '최우선분 대위' }];
    const result = [];
    if (workerParts.length)
      result.push({ ...item, parts: workerParts, principal: item.principal! - agency, ...totals(workerParts) });
    result.push({ ...item, agencyName, parts: agencyParts, principal: agency, interest: undefined, ...totals(agencyParts) });
    return result;
  }).flat();
  const groups = new Map<string, typeof claims>();
  for (const claim of claims) {
    const id = claim.agencyName ? 'agency:근로복지공단' : 'creditor:' + claim.row.creditorId;
    const group = groups.get(id) ?? [];
    group.push(claim);
    groups.set(id, group);
  }
  const creditors = Array.from(groups, ([id, items]) => ({ id, items, ...totals(items.flatMap((c) => c.parts)) }));
  const total = totals(claims.flatMap((c) => c.parts));
  if (
    total.payout !== plan.payout ||
    total.deposit !== plan.deposit ||
    total.amount !== analysis.total ||
    total.paid + plan.surplus !== plan.available
  )
    return { ok: false as const, errors: ['참가액과 배당표 합계가 일치하지 않습니다. 입력 내역을 확인하세요.'] };
  return { ...plan, creditors, total, splits };
}
