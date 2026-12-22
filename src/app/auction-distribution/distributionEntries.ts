import type { AuctionCaseV2, AuctionClaimV2 } from '@/lib/auction-distribution-v2';
import { formatPercent } from '@/lib/auction-distribution';
import type { AuctionReview } from '@/lib/auction/review';
import { distributionReason } from './distributionReason';
import type { Part } from '@/lib/auction/priority';

const money = (s?: string) => s && /^\d{1,16}$/.test(s) ? BigInt(s) : 0n;

function components(p: Part, c: AuctionClaimV2 | undefined, result: AuctionReview, total: bigint) {
  const v = (key: string) => money(c?.facts[key]?.value);
  const detail = result.detailed?.find(r => r.claim === c)?.unsecured;
  let principal = detail?.principal ?? money(c?.claimedPrincipal);
  let interest = detail?.interest ?? money(c?.claimedInterest);
  let costs = detail?.costs ?? money(c?.claimedCosts);
  if (c?.kind === 'mortgage') {
    principal = v('securedPrincipal');
    interest = v('contractInterest') + v('delayInterest');
    costs = 0n;
    if (v('penalty')) return;
  } else if (['small', 'fixed'].includes(p.kind) || c?.kind === 'jeonse' || c?.kind === 'securityRegistration') {
    return [total, 0n, 0n];
  } else if (['tax', 'propertyTax', 'charge'].includes(p.kind)) {
    principal = v(p.kind === 'charge' ? 'chargePrincipal' : 'taxPrincipal');
    interest = costs = 0n;
  }
  if (principal + interest + costs === total) return [principal, interest, costs];
  if (principal >= total && !interest && !costs) return [total, 0n, 0n];
}

export const surplusNotice = '잉여금은 소유자 귀속으로 표시했습니다. 실제 지급 전 최고액 초과분, 공유지분과 잉여금 반환청구권 압류 여부를 확인하세요.';

export function distributionEntries(data: AuctionCaseV2, result: AuctionReview) {
  const { draft, available } = result;
  if (!draft) throw Error('배당표 계산을 먼저 완료하세요.');
  const claims = new Map(data.creditors.flatMap(owner => owner.claims.map(c => [JSON.stringify([owner.id, c.id]), c] as const)));
  const statements = new Map(result.reviews.map(review => [review.key, review.reported]));
  const counts = new Map<string, number>();
  for (const { claimKey } of draft.rows) {
    if (claimKey) counts.set(claimKey, (counts.get(claimKey) ?? 0) + 1);
  }
  let balance = available;
  let priority = 0;
  const creditors = draft.rows.map(row => {
    const claim = claims.get(row.claimKey ?? '');
    const split = (counts.get(row.claimKey ?? '') ?? 0) > 1;
    // A split right has one statement. Only its allocated slices belong in the individual columns.
    const convertedWithClaimed = Boolean(
      claim?.kind === 'provisional' &&
        claim.facts.convertedToExecution?.value === 'yes' &&
        (claim.claimedPrincipal.trim() ||
          (claim.claimedInterest.trim() && claim.claimedInterest.trim() !== '0') ||
          (claim.claimedCosts.trim() && claim.claimedCosts.trim() !== '0')),
    );
    const unreported =
      claim?.kind === 'provisional' && claim.facts.reported?.value === 'no' && !convertedWithClaimed;
    const reported = split || unreported ? undefined : statements.get(row.claimKey ?? '') || undefined;
    const parts = unreported ? undefined : components(row, claim, result, reported ?? row.claim);
    const maximum = row.kind === 'mortgage' ? money(claim?.facts.maximumAmount?.value)
      : row.kind === 'provisional' ? money(claim?.facts.faceAmount?.value) : 0n;
    balance -= row.paid;
    priority = Math.max(priority, row.priority);
    return { row, reason: distributionReason(row, claim), parts, maximum, balance, reported,
      percent: formatPercent(row.paid, row.claim) };
  });
  if (balance < 0n || balance !== draft.remainder || available - balance !== draft.distributed)
    throw Error('배당 후 잔액을 확인하세요.');
  const surplus = balance > 0n ? {
    name: data.ownerName.trim() || '소유자', reason: '소유자(잉여금)',
    priority: priority + 1, amount: balance,
  } : undefined;
  return { creditors, surplus };
}
