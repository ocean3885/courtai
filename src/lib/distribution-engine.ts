import type { analyzeDistribution } from './distribution-analysis';
import { apportionWon } from './apportion-won';
import { minimum, receiptOrder, value, type ClaimSlice } from './unsecured-review';

type Analysis = ReturnType<typeof analyzeDistribution>;
export type InputPart = {
  id: string;
  source: string;
  name: string;
  kind: Exclude<ClaimSlice['kind'], 'unsupported'>;
  amount: bigint;
  settlement: 'pay' | 'deposit';
  date?: string;
  receipt?: string;
  midnight?: boolean;
  surplusOnly?: boolean;
  seizure?: string;
  firstSeizure?: boolean;
  authority?: string;
  exception?: boolean;
  fixedDate?: string;
};
type Ledger = InputPart & {
  poolBudget: bigint;
  poolTotal: bigint;
  initial: bigint;
  received: bigint;
  surrendered: bigint;
  paid: bigint;
  method: string;
};
type Transfer = { from: string; to: string; amount: bigint; reason?: '압류선착' | '당해세 변제분' };
const isTaxPart = (r: InputPart) => r.kind === 'tax' || r.kind === 'propertyTax';
const sum = (items: bigint[]) => items.reduce((a, b) => a + b, 0n);
const ranked = (r: InputPart) => r.kind === 'secured' || r.kind === 'lease';
const label = (r: InputPart) => r.name + ' (' + (r.date || '일자 미입력') + ')';

// Compare only rights for which registration chronology is relevant.
// Two attachments remain equal even when registered on different days.
function chronological(a: InputPart, b: InputPart) {
  if (a.date !== b.date) return a.date! < b.date! ? -1 : 1;
  if (Boolean(a.midnight) !== Boolean(b.midnight)) return a.midnight ? -1 : 1;
  if (a.kind === 'lease' && b.kind === 'lease') return 0;
  if (a.kind === 'lease' || b.kind === 'lease') return undefined;
  return receiptOrder(a.date!, a.receipt || '', b.date!, b.receipt || '');
}

function outranks(senior: Ledger, other: Ledger) {
  if (senior === other) return false;
  if (!ranked(other) && other.kind !== 'attachment') return true;
  return chronological(senior, other) === -1;
}
function blocked(errors: string[]) {
  return { ok: false as const, errors: [...new Set(errors)] };
}

// Move only amounts actually allocated, with a separate trace for each adjustment.
function reassign(source: Ledger[], tier: Ledger[], transfers: Transfer[], reason?: Transfer['reason']) {
  const need = tier.map((r) => r.amount - r.paid);
  const funds = source.map((r) => r.paid);
  const shift = minimum(sum(need), sum(funds));
  if (!shift) return false;
  const debits = apportionWon(shift, funds),
    credits = apportionWon(shift, need);
  let j = 0;
  source.forEach((donor, i) => {
    let debit = debits[i];
    donor.surrendered += debit;
    donor.paid -= debit;
    while (debit > 0n) {
      while (credits[j] === 0n) j++;
      const moved = minimum(debit, credits[j]);
      const target = tier[j];
      target.received += moved;
      target.paid += moved;
      transfers.push({ from: donor.id, to: target.id, amount: moved, ...(reason ? { reason } : {}) });
      credits[j] -= moved;
      debit -= moved;
    }
  });
  return true;
}

export function allocateParts(available: bigint, parts: InputPart[]) {
  const errors: string[] = [];
  if (available < 0n || parts.some((p) => p.amount < 0n)) return blocked(['음수 재원 또는 채권액이 있습니다.']);
  if (new Set(parts.map((p) => p.id)).size !== parts.length) return blocked(['동일한 배당 부분이 중복되었습니다.']);
  const rows: Ledger[] = parts
    .filter((p) => p.amount > 0n)
    .map((p) => ({
      ...p,
      poolBudget: 0n,
      poolTotal: 0n,
      initial: 0n,
      received: 0n,
      surrendered: 0n,
      paid: 0n,
      method: '재원 소진',
    }));
  const special = rows.filter((p) => p.surplusOnly);
  if (
    special.some(
      (p) =>
        p.kind !== 'excess' ||
        !rows.some((q) => q.kind === 'secured' && q.source === p.source) ||
        rows.some((q) => p.source !== q.source),
    )
  )
    return blocked(['잉여금 충당 조건과 다른 참가 채권의 존재가 충돌합니다. 최고액 초과분을 확인하세요.']);
  const active = rows.filter((p) => !p.surplusOnly);
  const top = active.filter((p) => p.kind === 'small' || p.kind === 'wageTop');
  const wages = active.filter((p) => p.kind === 'wageOther');
  const preferred = active.filter(ranked);
  const taxes = active.filter(isTaxPart);
  const property = taxes.filter((p) => p.kind === 'propertyTax');
  const ordinaryTaxes = taxes.filter((p) => p.kind === 'tax');
  const first = taxes.filter((p) => p.firstSeizure);
  if (first.length) {
    const head = first[0];
    if (
      !head.seizure ||
      first.some((t) => t.seizure !== head.seizure || t.authority !== head.authority) ||
      taxes.some((t) => !t.firstSeizure && t.seizure && t.seizure <= head.seizure!)
    )
      errors.push('최초 압류 기관·등기일과 참가압류 선후가 일치하지 않습니다.');
  }
  const common = active.filter(
    (p) => !isTaxPart(p) && !ranked(p) && p.kind !== 'small' && p.kind !== 'wageTop' && p.kind !== 'wageOther',
  );
  const attachments = common.filter((p) => p.kind === 'attachment');
  for (const row of [...preferred, ...attachments, ...taxes])
    if (!row.date) errors.push(row.name + '의 순위 기준일을 확인하세요.');
  if (errors.length) return blocked(errors);
  for (let i = 0; i < preferred.length; i++) {
    const a = preferred[i];
    for (const b of [...preferred.slice(i + 1), ...attachments]) {
      if (chronological(a, b) === undefined) errors.push(label(a) + ' · ' + label(b) + ' 같은 날 권리의 선후를 확인하세요.');
    }
  }
  if (errors.length) return blocked(errors);
  preferred.sort((a, b) => chronological(a, b)!);
  const tiers: Ledger[][] = [];
  for (const row of preferred) {
    const last = tiers.at(-1);
    if (last && chronological(last[0], row) === 0) last.push(row);
    else tiers.push([row]);
  }
  let balance = available;
  const transfers: Transfer[] = [];
  function distribute(group: Ledger[], method: string) {
    if (!group.length) return;
    const poolTotal = sum(group.map((x) => x.amount));
    const poolBudget = minimum(balance, poolTotal);
    const shares = apportionWon(
      balance,
      group.map((x) => x.amount),
    );
    group.forEach((row, i) => {
      row.method = method;
      row.poolTotal = poolTotal;
      row.poolBudget = poolBudget;
      row.initial = shares[i];
      row.paid = shares[i];
      balance -= shares[i];
    });
  }
  distribute(top, '최우선변제');
  // Pay each uncontested rank first. The first protected attachment creates a mixed pool.
  let firstMixed = tiers.findIndex((t) => attachments.some((a) => chronological(a, t[0])! < 0));
  if (firstMixed < 0) firstMixed = tiers.length;
  const mixed = tiers.slice(firstMixed);
  if (mixed.length && taxes.length)
    return blocked(['선행 가압류와 후행 담보권 등의 안분·흡수에 조세가 경합합니다. 상대적 순위 검토가 필요합니다.']);
  if (mixed.length && wages.length && balance > 0n)
    return blocked(['선행 가압류·후행 담보권 등과 일반 근로관계채권이 경합합니다. 상대적 우선순위를 별도 검토하세요.']);
  // A statutory date orders a tax against security rights only. Taxes in
  // the same interval share a rank irrespective of their statutory dates.
  const ordered: Ledger[] = [];
  function stage(group: Ledger[], method: string) {
    distribute(group, method);
    ordered.push(...group);
  }
  if (!tiers.length) stage(wages, '일반 근로관계채권 우선변제');
  stage(property, '당해세 우선변제');
  let remainingTaxes = ordinaryTaxes;
  tiers.slice(0, firstMixed).forEach((tier, i) => {
    const before = remainingTaxes.filter((t) => t.date! <= tier[0].date!);
    remainingTaxes = remainingTaxes.filter((t) => t.date! > tier[0].date!);
    stage(before, '법정기일 우선 · ' + tier[0].date + ' 이전·당일');
    stage(tier, '우선변제 ' + (i + 1) + (tier.length > 1 ? ' · 동순위 안분' : ''));
  });
  if (tiers.length) stage(wages, '일반 근로관계채권 우선변제');
  stage(remainingTaxes, '조세 우선변제');
  // The first attachment can displace other taxes, never a mortgage.
  for (const band of [property, ordinaryTaxes]) {
    const winners = band.filter((t) => t.firstSeizure);
    if (winners.length)
      reassign(
        band.filter((t) => !t.firstSeizure),
        winners,
        transfers,
        '압류선착',
      );
  }
  const substitutes = property.filter((t) => t.exception && t.paid > 0n);
  for (const tier of tiers) {
    if (!substitutes.length || tier[0].kind !== 'lease') continue;
    const unpaid = tier.filter((r) => r.amount > r.paid);
    if (!unpaid.length) continue;
    if (unpaid.some((r) => !r.fixedDate)) return blocked(['당해세 특례와 임차권등기가 경합합니다. 확정일자를 확인하세요.']);
    const donors = substitutes.filter((t) => t.paid && unpaid.some((r) => r.fixedDate! < t.date!));
    if (donors.some((t) => unpaid.some((r) => r.fixedDate! >= t.date!)) || new Set(donors.map((t) => t.date)).size > 1)
      return blocked(['복수 법정기일·확정일자에 따른 당해세 변제분의 귀속을 검토하세요.']);
    reassign(donors, unpaid, transfers, '당해세 변제분');
  }
  const pool = [...mixed.flat(), ...common];
  distribute(pool, mixed.length ? '안분 후 흡수' : '일반 안분');

  // Each junior group pays only from its initial allocation. More junior groups go first.
  // An attachment cannot donate to any lien registered after it.
  const depth = new Map<Ledger, number>();
  for (const row of pool) depth.set(row, mixed.filter((t) => outranks(t[0], row)).length);
  for (const tier of mixed) {
    const senior = tier[0];
    const donors = pool.filter((row) => row.paid > 0n && outranks(senior, row));
    const groups = new Map<number, Ledger[]>();
    for (const row of donors) {
      const key = depth.get(row)!;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(row);
    }
    for (const level of [...groups.keys()].sort((a, b) => b - a)) {
      if (!reassign(groups.get(level)!, tier, transfers)) break;
    }
  }
  distribute(special, '최고액 초과분 잉여금 충당');
  const payout = sum(rows.filter((r) => r.settlement === 'pay').map((r) => r.paid));
  const deposit = sum(rows.filter((r) => r.settlement === 'deposit').map((r) => r.paid));
  if (
    balance < 0n ||
    payout + deposit + balance !== available ||
    sum(rows.map((r) => r.received)) !== sum(rows.map((r) => r.surrendered)) ||
    rows.some(
      (r) =>
        r.paid < 0n ||
        r.paid > r.amount ||
        r.initial + r.received - r.surrendered !== r.paid ||
        r.surrendered > r.initial + r.received,
    )
  )
    return blocked(['재원·흡수액 또는 채권별 한도 검증에 실패했습니다.']);
  return {
    ok: true as const,
    available,
    payout,
    deposit,
    surplus: balance,
    transfers,
    rows: [...top, ...ordered, ...mixed.flat(), ...common, ...special].map((row) => ({
      ...row,
      unpaid: row.amount - row.paid,
    })),
  };
}

export function calculateDistribution(analysis: Analysis) {
  const errors: string[] = [],
    parts: InputPart[] = [];
  const { fund, rows } = analysis;
  if (fund.available === undefined) errors.push(fund.reason || '배당재원을 확인하세요.');
  if (!rows.length) errors.push('권리·채권을 추가하세요.');
  for (const row of rows) {
    const name = row.name + ' #' + (row.index + 1);
    if (row.duplicate) {
      errors.push(name + ' · 중복 채권 확인 필요');
      continue;
    }
    row.parts.forEach((part, i) => {
      if (part.status === 'excluded') return;
      if (
        part.status === 'review' ||
        part.settlement === 'review' ||
        part.amount === undefined ||
        part.kind === 'unsupported'
      ) {
        errors.push(name + ' · ' + part.reason);
        return;
      }
      // A timely extension of one ordinary debt must not receive an extra rounding opportunity.
      const previous = parts.at(-1);
      if (
        previous?.source === row.key &&
        part.kind === 'ordinary' &&
        previous.kind === 'ordinary' &&
        previous.settlement === part.settlement
      ) {
        previous.amount += part.amount;
        return;
      }
      parts.push({
        id: row.key + '-' + i,
        source: row.key,
        name,
        amount: part.amount,
        kind: part.kind,
        settlement: part.settlement,
        date: part.rankDate,
        receipt: value(row.claim, 'registrationReceipt'),
        midnight: part.midnight,
        surplusOnly: part.surplusOnly,
        seizure: row.tax?.seizure,
        firstSeizure: row.tax?.role === 'first',
        authority: row.creditorId,
        exception: row.tax?.exception,
        fixedDate: value(row.claim, 'fixedDate'),
      });
    });
  }
  if (errors.length || fund.available === undefined) return blocked(errors);
  return allocateParts(fund.available, parts);
}
