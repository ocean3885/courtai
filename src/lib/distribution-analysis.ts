import { isTax, reviewTax, manualTaxRules, type TaxRule } from './tax-review';
import type { AuctionCaseV2, AuctionClaimV2 } from './auction-distribution-v2';
import { value, money, type ClaimSlice } from './unsecured-review';
import { distributionFund, reviewClaimRows } from './auction/claims';
export { distributionFund };
import { estimateHousing, housingComparisons, type HousingRule } from './housing-priority';
import { reviewTenant } from './tenant-review';

function tenantParts(
  data: AuctionCaseV2,
  c: AuctionClaimV2,
  key: string,
  scenarios: ReturnType<typeof housingComparisons>,
  fallback: ReturnType<typeof estimateHousing>,
) {
  const r = reviewTenant(data, c);
  const deposit = money(value(c, 'depositAmount'));
  const amounts = scenarios.map((s) => s.rows.find((row) => row.key === key)?.amount);
  const group = fallback.rows?.find((row) => row.members.includes(key));
  const single = group?.members.length === 1 ? group.amount : undefined;
  // Different relative limits are alternatives, never additional debts.
  const amount =
    r.small.status === 'excluded'
      ? 0n
      : amounts.length
        ? amounts.every((a) => a === amounts[0])
          ? amounts[0]
          : undefined
        : single;
  const balance = deposit !== undefined && amount !== undefined ? deposit - amount : undefined;
  const split =
    amount === undefined
      ? '담보권별 한도·가정 합산·누락 자료 확인'
      : amount === 0n
        ? '최우선변제 적용액 없음'
        : '시행령 제10·11조 한도 적용';
  const parts: ClaimSlice[] = [
    {
      kind: 'small',
      amount,
      status: amount === undefined ? 'review' : amount === 0n ? 'excluded' : r.small.status,
      reason: r.small.reason + ' · ' + split,
      settlement: amount ? 'pay' : 'review',
    },
  ];
  if (balance !== 0n)
    parts.push({
      kind: 'lease',
      amount: balance,
      rankDate: r.rankDate,
      midnight: r.midnight,
      status: balance === undefined ? 'review' : r.residual.status,
      reason: r.residual.reason,
      settlement: balance && r.residual.status === 'candidate' ? 'pay' : 'review',
    });
  return parts;
}

export function analyzeDistribution(data: AuctionCaseV2, rules: HousingRule[], taxRules: TaxRule[] = manualTaxRules) {
  const hasTenant = data.creditors.some((c) => c.claims.some((q) => q.kind === 'housingTenant'));
  const scenarios = hasTenant ? housingComparisons(data, rules) : [];
  const fallback = hasTenant ? estimateHousing(data, rules, true) : undefined;
  const rows = reviewClaimRows(data, {
    tax: claim => isTax(claim.kind) ? reviewTax(data, claim, taxRules, hasTenant) : undefined,
    other: (claim,key) => claim.kind === 'housingTenant' && fallback
      ? tenantParts(data, claim, key, scenarios, fallback)
      : [{ kind: 'unsupported', status: 'review', reason: '후속 개발 대상 · 별도 검토', settlement: 'review' }],
  });
  const candidates = rows.flatMap((row) => row.parts.filter((p) => p.status === 'candidate' && p.amount !== undefined));
  const total = candidates.reduce((n, p) => n + p.amount!, 0n);
  const pending = rows.filter((r) =>
    r.parts.some((p) => p.status === 'review' || (p.status === 'candidate' && p.settlement === 'review')),
  ).length;
  return { fund: distributionFund(data), rows, total, pending, scenarios };
}
