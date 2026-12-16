import { isTax, reviewTax, manualTaxRules, type TaxRule } from './tax-review';
import { reviewWage } from './wage-review';
import type { AuctionCaseV2, AuctionClaimV2 } from './auction-distribution-v2';
import { reviewGeneral, reviewProvisional, value, money, type ClaimSlice } from './unsecured-review';
import { reviewMortgage } from './mortgage-review';
import { estimateHousing, housingComparisons, type HousingRule } from './housing-priority';
import { reviewTenant } from './tenant-review';

export function distributionFund(data: AuctionCaseV2) {
  const sale = money(data.salePrice),
    other = money(data.otherProceeds),
    cost = money(data.enforcementCost);
  if (sale === undefined || other === undefined || cost === undefined)
    return { reason: '매각대금·기타 배당재원·집행비용을 입력하세요. 해당 없는 항목은 0원을 입력하세요.' };
  const gross = sale + other;
  if (gross < cost) return { reason: '집행비용이 총재원을 초과합니다.' };
  return { gross, cost, available: gross - cost };
}

function mortgageParts(data: AuctionCaseV2, c: AuctionClaimV2) {
  const review = reviewMortgage(data, c);
  const status = review.entry.status === 'candidate' && review.secured === undefined ? 'review' : review.entry.status;
  const parts: ClaimSlice[] = [
    {
      kind: 'secured',
      amount: review.secured,
      status,
      rankDate: review.priorityDate,
      reason: [review.entry.reason, ...review.issues].join(' · '),
      settlement: status === 'candidate' && value(c, 'partialTransfer') === 'no' ? 'pay' : 'review',
    },
  ];
  if (review.excess) {
    const surplusOnly = review.excessRoute === 'surplus';
    const excluded = review.excessRoute === 'excluded';
    const eligible = status === 'candidate' && (surplusOnly || review.excessRoute === 'ordinary');
    parts.push({
      kind: 'excess',
      amount: review.excess,
      surplusOnly,
      status: excluded ? 'excluded' : eligible ? 'candidate' : 'review',
      reason: review.excessReason,
      settlement: eligible ? parts[0].settlement : 'review',
    });
  }
  return parts;
}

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

const normalize = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase();
export function analyzeDistribution(data: AuctionCaseV2, rules: HousingRule[], taxRules: TaxRule[] = manualTaxRules, claimReviewOnly = false) {
  const hasTenant = !claimReviewOnly && data.creditors.some((c) => c.claims.some((q) => q.kind === 'housingTenant'));
  const scenarios = hasTenant ? housingComparisons(data, rules) : [];
  const fallback = hasTenant ? estimateHousing(data, rules, true) : undefined;
  const rows = data.creditors.flatMap((creditor, i) =>
    creditor.claims.map((claim, j) => {
      const key = i + '-' + j;
      const tax = !claimReviewOnly && isTax(claim.kind) ? reviewTax(data, claim, taxRules, hasTenant) : undefined;
      const wage = claim.kind === 'wage' ? reviewWage(data, claim) : undefined;
      const unsecured =
        claim.kind === 'general'
          ? reviewGeneral(data, claim)
          : claim.kind === 'provisional'
            ? reviewProvisional(data, claim)
            : undefined;
      const parts: ClaimSlice[] =
        tax?.parts ??
        wage?.parts ??
        unsecured?.parts ??
        (claim.kind === 'mortgage'
          ? mortgageParts(data, claim)
          : claim.kind === 'housingTenant' && fallback
            ? tenantParts(data, claim, key, scenarios, fallback)
            : [{ kind: 'unsupported', status: 'review', reason: '후속 개발 대상 · 별도 검토', settlement: 'review' }]);
      const debt = normalize(claim.debtKey || '');
      const creditorKey = normalize(creditor.name) || 'unnamed:' + creditor.id;
      return {
        key,
        creditorId: creditor.id,
        claimId: claim.id,
        index: j,
        claim,
        name: creditor.name.trim() || '채권자 ' + (i + 1),
        debt,
        creditorKey,
        parts,
        unsecured,
        wage,
        tax,
        duplicate: false,
      };
    }),
  );
  // Block ambiguous repeats until the operator merges them or assigns distinct debt identifiers.
  for (const row of rows) {
    row.duplicate = rows.some((other) => {
      if (row === other) return false;
      if (claimReviewOnly && ['nationalTax','localTax'].includes(row.claim.kind) && ['nationalTax','localTax'].includes(other.claim.kind) &&
        !(row.debt && other.debt) && (row.claim.kind!==other.claim.kind || ['taxItem','statutoryDate','period'].some(k=>value(row.claim,k)!==value(other.claim,k))))return false;
      if (row.wage?.agency && normalize(row.wage.agencyName) === other.creditorKey) return true;
      if (other.wage?.agency && normalize(other.wage.agencyName) === row.creditorKey) return true;
      if (
        row.tax &&
        other.tax &&
        row.creditorKey === other.creditorKey &&
        row.tax.item &&
        other.tax.item &&
        (row.tax.item !== other.tax.item || row.parts[0].rankDate !== other.parts[0].rankDate) &&
        !(row.debt && other.debt)
      )
        return false;
      if (row.debt && other.debt) return row.debt === other.debt;
      if (row.creditorKey !== other.creditorKey) return false;
      const bothUnsecured = !!row.unsecured && !!other.unsecured;
      const sameAmount = !!row.claim.claimedPrincipal && row.claim.claimedPrincipal === other.claim.claimedPrincipal;
      return (
        bothUnsecured ||
        (!!(row.wage || other.wage) && !!(row.unsecured || other.unsecured)) ||
        sameAmount ||
        row.claim.kind === other.claim.kind ||
        (!!(row.unsecured || other.unsecured) &&
          [row.claim.kind, other.claim.kind].some((k) => k === 'mortgage' || k === 'housingTenant'))
      );
    });
    if (row.duplicate)
      row.parts = row.parts.map((p) => ({
        ...p,
        status: 'review',
        settlement: 'review',
        reason: '동일 채권 가능성 · 중복 합산 보류. ' + p.reason,
      }));
  }
  const candidates = rows.flatMap((row) => row.parts.filter((p) => p.status === 'candidate' && p.amount !== undefined));
  const total = candidates.reduce((n, p) => n + p.amount!, 0n);
  const pending = rows.filter((r) =>
    r.parts.some((p) => p.status === 'review' || (p.status === 'candidate' && p.settlement === 'review')),
  ).length;
  return { fund: distributionFund(data), rows, total, pending, scenarios };
}
