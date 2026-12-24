import type { SurplusRecipient } from "@/lib/auction-distribution-v2";
import { evaluateSurplusShares } from "@/lib/auction/surplus";
import { invalidAmount } from './inputGuide';

// The four named amounts and total are persisted. The fifth amount is their difference.
export function sumFunds(details: string[], extra: string) {
  const fields = [...details, extra];
  if (fields.some(invalidAmount)) return '';
  return String(fields.reduce((sum, value) => sum + BigInt(value || 0), 0n));
}

export function initialExtraFund(otherProceeds: string | undefined, fundDetails: string[] | undefined): string {
  if (invalidAmount(otherProceeds) || (fundDetails ?? []).some(invalidAmount)) return '';
  const diff =
    BigInt(otherProceeds || '0') - (fundDetails ?? []).reduce((sum, v) => sum + BigInt(v || '0'), 0n);
  return diff > 0n ? String(diff) : '';
}

export function syncOtherProceeds(
  currentDetails: string[] | undefined,
  nextOtherProceeds: string,
): { fundDetails: string[] | undefined; extraFund: string } {
  const nextOther = invalidAmount(nextOtherProceeds) ? 0n : BigInt(nextOtherProceeds || '0');
  const detailsValid = !(currentDetails ?? []).some(invalidAmount);
  const detailSum = detailsValid
    ? (currentDetails ?? []).reduce((sum, v) => sum + BigInt(v || '0'), 0n)
    : 0n;
  if (nextOther > 0n && detailsValid && detailSum <= nextOther) {
    return {
      fundDetails: currentDetails,
      extraFund: nextOther > detailSum ? String(nextOther - detailSum) : '',
    };
  }
  return {
    fundDetails: undefined,
    extraFund: nextOther > 0n ? String(nextOther) : '',
  };
}

export function percentage(n: bigint, d: bigint) {
  const rounded = (n * 10000n + d / 2n) / d;
  if (!rounded && n) return '0.01% 미만';
  return (n * 10000n % d ? '약 ' : '') + Number(rounded) / 100 + '%';
}

export function shareGuide(rows: SurplusRecipient[]) {
  const check = evaluateSurplusShares(rows);
  const issues: string[] = [];
  const entries = rows.map((row, i) => {
    const prefix = '귀속자 ' + (i + 1);
    const { shareNumerator: n, shareDenominator: d } = row;
    const positive = /^[1-9]\d{0,9}$/;
    const field = !row.name.trim() ? '이름' : !positive.test(n) ? '분자' :
      !positive.test(d) ? '분모' : BigInt(n) > BigInt(d) ? '분자' : '';
    const error = !field ? '' : !row.name.trim() ? '이름을 입력하세요.' :
      !positive.test(n) || !positive.test(d) ? '분자와 분모에 0으로 시작하지 않는 양의 정수를 입력하세요.' :
      '분자가 분모보다 큽니다.';
    if (field) issues.push(prefix + ' ' + field);
    return { prefix, field, error, percent: field ? '' : percentage(BigInt(n), BigInt(d)) };
  });
  let summary = check.kind === 'valid' ? '지분 합계 100%' : '';
  if (check.kind === 'invalid' && check.totalNumerator && check.denominator) {
    const {totalNumerator: n, denominator: d} = check;
    summary = '지분 합계 ' + percentage(n,d) + ' · ' +
      (n < d ? percentage(d-n,d) + ' 남음' : percentage(n-d,d) + ' 초과');
    issues.push('잉여금 지분 합계');
  }
  return { entries, issues, summary };
}

export function equalShares(rows: SurplusRecipient[]) {
  return rows.map(row => ({ ...row, shareNumerator: '1', shareDenominator: String(rows.length) }));
}
