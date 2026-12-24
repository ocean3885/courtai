import { apportionWon } from '../apportion-won';
import type { Part } from './priority';

// Largest-remainder apportionment strictly proportional to weights (never caps at weights).
export function apportionByWeights(amount: bigint, weights: readonly bigint[]): bigint[] {
  if (amount < 0n || weights.some((w) => w < 0n)) throw new RangeError('음수 안분 금액');
  if (amount === 0n || weights.length === 0) return weights.map(() => 0n);
  const total = weights.reduce((sum, w) => sum + w, 0n);
  if (total === 0n) return weights.map(() => 0n);
  const shares = weights.map((w) => (amount * w) / total);
  const left = amount - shares.reduce((sum, s) => sum + s, 0n);
  const order = weights
    .map((w, index) => ({ index, remainder: (amount * w) % total }))
    .sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
  for (let i = 0; i < Number(left); i++) shares[order[i].index] += 1n;
  return shares;
}

// Iterative water-filling apportionment respecting per-pool caps.
export function apportionCapped(
  amount: bigint,
  weights: readonly bigint[],
  caps: readonly bigint[],
): bigint[] {
  if (amount < 0n || weights.some((w) => w < 0n) || caps.some((c) => c < 0n)) {
    throw new RangeError('음수 안분 금액');
  }
  const n = weights.length;
  if (n !== caps.length) throw new RangeError('안분 가중치와 상한 길이가 다릅니다.');
  const alloc = weights.map(() => 0n);
  const totalCap = caps.reduce((sum, c) => sum + c, 0n);
  if (amount === 0n || totalCap === 0n) return alloc;
  if (amount >= totalCap) return [...caps];

  let remaining = amount;
  while (remaining > 0n) {
    const active: number[] = [];
    const activeWeights: bigint[] = [];
    for (let i = 0; i < n; i++) {
      if (alloc[i] < caps[i] && weights[i] > 0n) {
        active.push(i);
        activeWeights.push(weights[i]);
      }
    }
    if (active.length === 0) break;
    const shares = apportionByWeights(remaining, activeWeights);
    let overflow = false;
    for (let k = 0; k < active.length; k++) {
      const idx = active[k];
      const room = caps[idx] - alloc[idx];
      if (shares[k] > room) {
        alloc[idx] = caps[idx];
        remaining -= room;
        overflow = true;
      }
    }
    if (!overflow) {
      for (let k = 0; k < active.length; k++) {
        alloc[active[k]] += shares[k];
      }
      remaining = 0n;
    }
  }
  return alloc;
}

// Kahn's topological sort with lexicographical tie-breaking; returns null on cycle.
export function orderJointMortgages(
  keys: readonly string[],
  edges: readonly [string, string][],
): string[] | null {
  const uniqueKeys = [...new Set(keys)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const keySet = new Set(uniqueKeys);
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, Set<string>>();
  for (const key of uniqueKeys) {
    inDegree.set(key, 0);
    adjacency.set(key, new Set());
  }
  for (const [from, to] of edges) {
    if (!keySet.has(from) || !keySet.has(to) || from === to) continue;
    const neighbors = adjacency.get(from)!;
    if (!neighbors.has(to)) {
      neighbors.add(to);
      inDegree.set(to, inDegree.get(to)! + 1);
    }
  }
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const ready = uniqueKeys.filter((k) => inDegree.get(k) === 0).sort(compare);
  const ordered: string[] = [];
  while (ready.length > 0) {
    const current = ready.shift()!;
    ordered.push(current);
    for (const next of adjacency.get(current)!) {
      const deg = inDegree.get(next)! - 1;
      inDegree.set(next, deg);
      if (deg === 0) {
        ready.push(next);
        ready.sort(compare);
      }
    }
  }
  return ordered.length === uniqueKeys.length ? ordered : null;
}

export function scalePartsToAmount(parts: Part[], target: bigint): bigint[] {
  const claims = parts.map((p) => p.claim);
  const total = claims.reduce((sum, c) => sum + c, 0n);
  if (target >= total) return [...claims];
  return apportionWon(target, claims);
}
