import { apportionWon } from '../apportion-won';
import type { AuctionCaseV2, DistributionPool, PoolOwnerType } from '../auction-distribution-v2';
import type { Part } from './priority';

export type JointAllocationBasis = 'proportional' | 'debtorFirst' | 'guarantorRemainder';
export type JointOwnerInput = { id: string; ownerType: PoolOwnerType; capacity: bigint };
export type JointOwnerResult = {
  id: string;
  ownerType: PoolOwnerType;
  capacity: bigint;
  allocation: bigint;
  basis: JointAllocationBasis;
};

export function resolvePoolOwnerType(
  pool: DistributionPool,
  data: Pick<AuctionCaseV2, 'debtorName' | 'ownerName'>,
): PoolOwnerType | undefined {
  if (pool.ownerType === 'debtor' || pool.ownerType === 'guarantor') return pool.ownerType;
  if (pool.recipientRole.trim() === '물상보증인') return 'guarantor';
  const debtor = data.debtorName.trim();
  if (debtor && pool.recipient.trim() === debtor) return 'debtor';
  if (
    debtor &&
    data.ownerName.trim() === debtor &&
    (!pool.recipientRole.trim() || pool.recipientRole.trim() === '소유자')
  ) {
    return 'debtor';
  }
  return undefined;
}

// Civil Code §368(1) simultaneous distribution with Supreme Court 93다25417 / 2008다57746:
// - All debtor-owned or all guarantor-owned: proportional across capacities.
// - Mixed debtor + guarantor: satisfy from debtor-owned pools first, then shortfall from guarantor pools.
export function allocateJointByOwner(
  claimAmount: bigint,
  items: readonly JointOwnerInput[],
): JointOwnerResult[] {
  const debtorIndices: number[] = [];
  const guarantorIndices: number[] = [];
  items.forEach((item, index) => {
    if (item.ownerType === 'debtor') debtorIndices.push(index);
    else guarantorIndices.push(index);
  });

  if (debtorIndices.length === 0 || guarantorIndices.length === 0) {
    const caps = items.map((item) => item.capacity);
    const allocs = apportionCapped(claimAmount, caps, caps);
    return items.map((item, i) => ({
      ...item,
      allocation: allocs[i],
      basis: 'proportional' as const,
    }));
  }

  const debtorCaps = debtorIndices.map((i) => items[i].capacity);
  const debtorAllocs = apportionCapped(claimAmount, debtorCaps, debtorCaps);
  const debtorPaid = debtorAllocs.reduce((sum, v) => sum + v, 0n);
  const shortfall = claimAmount > debtorPaid ? claimAmount - debtorPaid : 0n;

  const guarantorCaps = guarantorIndices.map((i) => items[i].capacity);
  const guarantorAllocs = apportionCapped(shortfall, guarantorCaps, guarantorCaps);

  const results: JointOwnerResult[] = new Array(items.length);
  debtorIndices.forEach((origIndex, k) => {
    results[origIndex] = {
      ...items[origIndex],
      allocation: debtorAllocs[k],
      basis: 'debtorFirst',
    };
  });
  guarantorIndices.forEach((origIndex, k) => {
    results[origIndex] = {
      ...items[origIndex],
      allocation: guarantorAllocs[k],
      basis: 'guarantorRemainder',
    };
  });
  return results;
}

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
