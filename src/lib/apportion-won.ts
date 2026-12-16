// Integer largest remainders. Equal fractions follow the input order.
export function apportionWon(budget: bigint, weights: readonly bigint[]): bigint[] {
  if (budget < 0n || weights.some((w) => w < 0n)) throw new RangeError('음수 안분 금액');
  const total = weights.reduce((a, b) => a + b, 0n);
  if (budget >= total) return [...weights];
  const shares = weights.map((w) => (budget * w) / total);
  const left = budget - shares.reduce((a, b) => a + b, 0n);
  const order = weights
    .map((w, index) => ({ index, remainder: (budget * w) % total }))
    .sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
  for (let i = 0; i < Number(left); i++) shares[order[i].index] += 1n;
  return shares;
}
