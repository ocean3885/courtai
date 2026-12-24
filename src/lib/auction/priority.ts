import { allocateRanks } from '../auction-distribution';

export type PartKind = 'firstWage' | 'wage' | 'small' | 'propertyTax' | 'tax' | 'charge' | 'mortgage' | 'fixed' | 'provisional' | 'general';
export type Part = {
  name: string; kind: PartKind; label: string; date: string; claim: bigint; receipt: string;
  seizure?: string; seizureKind?: string; national?: boolean; reviewSubstitution?: boolean; comprehensive?: boolean; previousLimit?: boolean;
  jeonse?: boolean; eligibleDate?: string; against?: Record<string, boolean>; initial?: bigint; afterAbsorption?: bigint;
  settlement?: "deposit"|"pay"; agency?:bigint; agencyName?:string;
  beneficiary?: string; beneficiaryKey?: string; substitute?: bigint; recipient?: string; claimKey?: string;
  derivativeKind?: 'pledge' | 'fullSubrogation' | 'partialSubrogation'; derivativeCap?: bigint; derivativeName?: string; derivativeClaimKey?: string;
  jointAllocated?: true;
  priority: number; paid: bigint; unpaid: bigint;
};
export type Comparison = { left: string; right: string; order: number; reason: string };

const secured = (p: Part) => p.kind === 'mortgage' || p.kind === 'fixed';
const before = (a: Part, b: Part) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0;

// Negative means the left claim takes priority. null requires individual review.
export function compare(a: Part, b: Part): [number | null, string] {
  if (a.kind === 'small' || b.kind === 'small') {
    return [a.kind === b.kind ? 0 : a.kind === 'small' ? -1 : 1, '소액보증금 최우선변제'];
  }
  if (a.kind === 'propertyTax' || b.kind === 'propertyTax') {
    return [a.kind === b.kind ? 0 : a.kind === 'propertyTax' ? -1 : 1, '해당 재산에 부과된 당해세'];
  }
  if (secured(a) && secured(b)) {
    if (a.date !== b.date) return [before(a,b), '담보권 설정일과 우선변제권 발생일 비교'];
    const registered = (part: Part) => part.kind === 'mortgage' || part.jeonse;
    if (registered(a) && registered(b)) {
      if (/^\d+$/.test(a.receipt) && /^\d+$/.test(b.receipt)) {
        const left = BigInt(a.receipt), right = BigInt(b.receipt);
        if (left > 0n && right > 0n && left !== right)
          return [left < right ? -1 : 1, '같은 날 설정된 등기 권리의 접수번호 비교'];
      }
      return [null, '같은 날 설정된 권리의 등기 접수번호 확인 필요'];
    }
    if (!registered(a) && !registered(b)) return [0, '동일한 임차권 우선변제 기준일'];
    return [null, '같은 날의 권리 발생 시각·접수번호 확인 필요'];
  }
  if (secured(b)) {
    const [order, reason] = compare(b,a);
    return [order === null ? null : -order, reason];
  }
  if (secured(a)) {
    if (b.kind === 'tax') return [a.date < b.date ? -1 : 1, '법정기일 전에 성립한 담보권·임차권 우선'];
    if (b.kind === 'charge') return [before(a,b) || null, '공과금 납부기한과 권리 기준일 비교'];
    if (b.kind === 'provisional') {
      if (a.date === b.date || a.kind === 'fixed' && b.date < a.date) return [null, '가압류와의 대항관계 확인 필요'];
      return b.date < a.date ? [0, '선행 가압류와 후행 담보권 안분'] : [-1, '가압류보다 먼저 설정된 권리'];
    }
    return [-1, '일반채권보다 우선하는 권리'];
  }
  if (a.kind === 'tax' || b.kind === 'tax') return [a.kind === b.kind ? 0 : a.kind === 'tax' ? -1 : 1, '조세와 공과금·일반채권의 관계'];
  if (a.kind === 'charge' || b.kind === 'charge') return [a.kind === b.kind ? 0 : a.kind === 'charge' ? -1 : 1, '우선권 있는 공과금'];
  return [0, '일반채권 간 안분'];
}

export type Movement = { fromRow: number; toRow: number; kind: '흡수'|'압류선착'|'대신 변제'; from: string; to: string; amount: bigint; reason: string };
export type Draft = {
  rows: Part[]; distributed: bigint; remainder: bigint;
  deposit?:bigint; payout?:bigint;
  movements?: Movement[]; payouts?: { name: string; amount: bigint }[];
};
export function rankAndAllocate(parts: Part[], available: bigint, issues: string[], comparisons: Comparison[]): Draft | undefined {
  const incoming = parts.map(() => 0);
  const pairs: [number, number, number][] = [];
  const description = (p: Part) => [p.name, p.label, p.date].filter(Boolean).join(' · ');
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const [order, reason] = compare(parts[i], parts[j]);
      const left = description(parts[i]), right = description(parts[j]);
      if (order === null) {
        issues.push(left + ' / ' + right + ' — ' + reason);
        return;
      }
      if (order !== 0) incoming[order < 0 ? j : i]++;
      pairs.push([i,j,order]);
      comparisons.push({ left, right, order, reason });
    }
  }
  // A total preorder has one predecessor count per rank. Check EVERY edge,
  // including ties, so a cycle or a non-transitive tie never gets linearized.
  if (pairs.some(([i,j,order]) => Math.sign(incoming[i] - incoming[j]) !== order)) {
    issues.push('순환관계 또는 상대적인 동순위가 있습니다. 안분 후 흡수 검토가 필요합니다.');
    return;
  }
  const counts = [...new Set(incoming)].sort((a,b) => a-b);
  parts.forEach((p,i) => { p.priority = counts.indexOf(incoming[i]) + 1; });
  const remainder = allocateRanks(parts, available);
  const distributed = parts.reduce((sum, p) => sum + p.paid, 0n);
  if (parts.some(p => p.paid < 0n || p.unpaid < 0n || p.paid + p.unpaid !== p.claim)
      || remainder < 0n || distributed + remainder !== available) {
    issues.push('금액 검산에 실패했습니다.');
    return;
  }
  return { rows: parts.sort((a,b) => a.priority - b.priority), distributed, remainder };
}
