import type { SurplusRecipient } from '../auction-distribution-v2';
import { apportionWon } from '../apportion-won';

const positiveInt = /^[1-9]\d{0,9}$/;

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1n;
}

function lcm(a: bigint, b: bigint): bigint {
  return (a / gcd(a, b)) * b;
}

export type SurplusShareCheck =
  | { kind: 'none' }
  | { kind: 'valid'; denominator: bigint; weights: bigint[]; recipients: SurplusRecipient[] }
  | { kind: 'invalid'; issue: string; totalNumerator?: bigint; denominator?: bigint };

export function evaluateSurplusShares(recipients?: readonly SurplusRecipient[]): SurplusShareCheck {
  if (!recipients || recipients.length === 0) return { kind: 'none' };
  const parsed: { numerator: bigint; denominator: bigint }[] = [];
  for (const r of recipients) {
    const name = r.name.trim();
    const num = r.shareNumerator.trim();
    const den = r.shareDenominator.trim();
    if (!name || !positiveInt.test(num) || !positiveInt.test(den)) {
      return {
        kind: 'invalid',
        issue: '잉여금 귀속자의 이름과 지분(양의 정수 분자·분모)을 모두 입력하세요.',
      };
    }
    const rawNum = BigInt(num);
    const rawDen = BigInt(den);
    if (rawNum > rawDen) {
      return {
        kind: 'invalid',
        issue: '잉여금 귀속자 개별 지분은 1(100%)을 초과할 수 없습니다.',
      };
    }
    const g = gcd(rawNum, rawDen);
    parsed.push({ numerator: rawNum / g, denominator: rawDen / g });
  }
  const common = parsed.reduce((acc, p) => lcm(acc, p.denominator), 1n);
  const weights = parsed.map((p) => p.numerator * (common / p.denominator));
  const total = weights.reduce((a, b) => a + b, 0n);
  const g = gcd(total, common);
  if (total !== common) {
    return {
      kind: 'invalid',
      issue: `잉여금 귀속자 지분 합계가 1(100%)이 아닙니다(현재 ${total / g}/${common / g}). 지분을 확인하세요.`,
      totalNumerator: total / g,
      denominator: common / g,
    };
  }
  return { kind: 'valid', denominator: common, weights, recipients: [...recipients] };
}

export type SurplusAllocation = {
  recipient: SurplusRecipient;
  amount: bigint;
  balance: bigint;
};

export function allocateSurplus(remainder: bigint, recipients: readonly SurplusRecipient[]): SurplusAllocation[] {
  if (remainder <= 0n || !recipients.length) return [];
  const check = evaluateSurplusShares(recipients);
  if (check.kind !== 'valid') throw new Error(check.kind === 'invalid' ? check.issue : '잉여금 귀속자를 확인하세요.');
  const shares = apportionWon(
    remainder,
    check.weights.map((w) => w * remainder),
  );
  let left = remainder;
  const result: SurplusAllocation[] = [];
  for (let i = 0; i < check.recipients.length; i++) {
    const amount = shares[i];
    if (amount <= 0n) continue;
    left -= amount;
    result.push({ recipient: check.recipients[i], amount, balance: left });
  }
  if (left !== 0n) throw new Error('잉여금 분배 잔액을 확인하세요.');
  return result;
}
