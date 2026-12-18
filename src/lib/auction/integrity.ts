import { apportionWon } from '../apportion-won';
import { derivativePayment } from './derivative';
import type { Draft, Part } from './priority';

type Admission = { key: string; name: string; admitted: bigint; excluded: boolean };
const sum = (amounts: bigint[]) => amounts.reduce((a, b) => a + b, 0n);
const title = (row: Part) => [row.name, row.label, row.date].filter(Boolean).join(' · ');

// Reconcile the final table against the pre-allocation slices, without changing
// the calculation or treating a substitution as additional distributable money.
export function verifyDistribution(
  draft: Draft,
  available: bigint,
  original: Part[],
  reviews: Admission[],
): string | undefined {
  const { rows, movements, payouts, distributed, remainder, deposit, payout } = draft;
  if (
    !movements ||
    !payouts ||
    deposit === undefined ||
    payout === undefined ||
    rows.length !== original.length ||
    !rows.length
  )
    return '배당 행 또는 지급 내역이 누락되거나 중복되었습니다.';
  const claims = new Map(reviews.map((r) => [r.key, { ...r, total: 0n, received: 0n }]));
  if (claims.size !== reviews.length) return '동일한 권리 식별번호가 중복되었습니다.';
  const signature = (p: Part) =>
    JSON.stringify([
      p.claimKey,
      p.kind,
      p.name,
      p.label,
      p.date,
      p.receipt,
      String(p.claim),
      p.settlement,
      p.recipient,
      p.agencyName,
      String(p.agency),
      p.eligibleDate,
      p.seizureKind,
      p.seizure,
      p.derivativeKind,
      p.derivativeName,
      String(p.derivativeCap),
      p.derivativeClaimKey,
    ]);
  const expected = original.map(signature).sort();
  const actual = rows.map(signature).sort();
  if (expected.some((s, i) => s !== actual[i]))
    return '인정한 권리와 배당 행이 다릅니다. 분할 채권의 중복 또는 누락을 확인하세요.';
  const groups = new Map<number, Part[]>();
  let previous = 0;
  for (const p of rows) {
    const claim = claims.get(p.claimKey!);
    if (!claim || claim.excluded || claim.name !== p.name) return p.name + ' · 제외되었거나 확인되지 않은 채권입니다.';
    if (p.claim < 0n || p.paid < 0n || p.unpaid < 0n || p.claim !== p.paid + p.unpaid)
      return p.name + ' · 배당액과 미배당액이 채권액에 맞지 않습니다.';
    claim.total += p.claim;
    claim.received += p.paid;
    if (!Number.isInteger(p.priority) || p.priority < 1 || p.priority < previous || p.priority > previous + 1)
      return '배당 순위가 누락되거나 순서가 잘못되었습니다.';
    previous = p.priority;
    if (!groups.has(p.priority)) groups.set(p.priority, []);
    groups.get(p.priority)!.push(p);
  }
  let left = available;
  for (const [rank, group] of groups) {
    const shares = apportionWon(
      left,
      group.map((p) => p.claim),
    );
    if (group.some((p, i) => p.initial !== shares[i])) return rank + '순위 최초 안분액과 원 단위 배분을 확인하세요.';
    left -= sum(shares);
  }
  if (left !== remainder || distributed !== available - left || sum(rows.map((p) => p.paid)) !== distributed)
    return '배당 가능액과 총배당액·잔여금이 일치하지 않습니다.';
  const absorbed = rows.map(() => 0n),
    given = [...absorbed],
    tax = [...absorbed],
    substitutes = [...absorbed];
  for (const { kind, fromRow: i, toRow: j, amount, from, to } of movements) {
    const a = rows[i],
      b = rows[j];
    if (!a || !b || i === j || amount <= 0n || from !== title(a) || to !== (kind === '대신 변제' ? b.name : title(b)))
      return '조정 금액이나 지급·수령 대상이 잘못되었습니다.';
    if (kind === '흡수') {
      given[i] += amount;
      absorbed[j] += amount;
      if (a.priority !== b.priority || given[i] > a.initial! || absorbed[j] > b.claim - b.initial!)
        return '흡수액이 최초 안분액 또는 미배당 한도를 초과했습니다.';
    } else if (kind === '압류선착') {
      if (
        !['tax', 'propertyTax'].includes(a.kind) ||
        a.kind !== b.kind ||
        a.seizureKind === 'first' ||
        b.seizureKind !== 'first'
      )
        return '압류선착 조정 대상이 일치하지 않습니다.';
      tax[i] -= amount;
      tax[j] += amount;
    } else if (kind === '대신 변제') {
      if (
        a.kind !== 'propertyTax' ||
        !b.eligibleDate ||
        b.eligibleDate >= a.date ||
        a.beneficiaryKey !== b.claimKey ||
        a.beneficiary !== b.name
      )
        return '당해세 대신 변제의 수령 권리를 확인하세요.';
      substitutes[i] += amount;
      claims.get(b.claimKey!)!.received += amount;
    } else return '알 수 없는 배당 조정입니다.';
  }
  const recipients = new Map<string, bigint>();
  const credit = (name: string, value: bigint) => recipients.set(name, (recipients.get(name) ?? 0n) + value);
  let held = 0n;
  for (const [i, p] of rows.entries()) {
    const after = p.initial! + absorbed[i] - given[i];
    if (p.afterAbsorption !== after || p.paid !== after + tax[i])
      return p.name + ' · 흡수 또는 압류선착 조정 내역과 배당액이 다릅니다.';
    const sub = substitutes[i],
      agency = p.agency ?? 0n;
    if (sub !== (p.substitute ?? 0n) || sub > p.paid || (sub > 0n && !p.beneficiary))
      return p.name + ' · 대신 변제액을 확인하세요.';
    if (agency < 0n || agency > p.claim || (agency && (!p.agencyName || p.kind !== 'firstWage')))
      return p.name + ' · 대위 지급 한도를 확인하세요.';
    if (p.derivativeKind) {
      if (p.kind !== 'mortgage' || !p.derivativeName || !p.derivativeClaimKey || p.settlement === 'deposit' || agency || sub)
        return p.name + ' · 질권·대위 재분배 대상을 확인하세요.';
      if (p.derivativeKind === 'pledge' && (p.derivativeCap === undefined || p.derivativeCap <= 0n))
        return p.name + ' · 질권 한도를 확인하세요.';
      if (p.derivativeKind === 'partialSubrogation' && (p.derivativeCap === undefined || p.derivativeCap <= 0n || p.derivativeCap >= p.claim))
        return p.name + ' · 일부대위 한도를 확인하세요.';
    }
    const derivPaid = derivativePayment(p);
    if (derivPaid < 0n || derivPaid > p.paid) return p.name + ' · 질권·대위 지급 한도를 확인하세요.';
    if (p.settlement === 'deposit') {
      if (sub || agency) return '공탁액과 별도 지급액이 중복되었습니다.';
      held += p.paid;
      continue;
    }
    const agencyPaid = agency > p.unpaid ? agency - p.unpaid : 0n;
    if (agencyPaid) credit(p.agencyName!, agencyPaid);
    if (derivPaid) credit(p.derivativeName!, derivPaid);
    if (sub) credit(p.beneficiary!, sub);
    const ownAmount = p.paid - agencyPaid - sub - derivPaid;
    if (!p.derivativeKind || p.derivativeKind !== 'fullSubrogation' || ownAmount > 0n) {
      credit(p.recipient || p.name, ownAmount);
    }
  }
  for (const c of claims.values()) {
    if (c.total !== c.admitted || c.received > c.admitted)
      return c.name + ' · 분할 채권 합계 또는 대신 변제를 포함한 수령액이 인정 한도와 맞지 않습니다.';
  }
  if (held !== deposit || payout !== distributed - held || sum(payouts.map((p) => p.amount)) !== payout)
    return '지급액과 공탁액을 배당액과 대조하세요.';
  for (const { name, amount } of payouts) {
    if (amount < 0n || recipients.get(name) !== amount) return name + ' · 수령인별 지급액이 일치하지 않습니다.';
    recipients.delete(name);
  }
  if (recipients.size) return '수령인별 지급 내역이 누락되었습니다.';
}
