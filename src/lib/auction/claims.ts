import type { AuctionCaseV2, AuctionClaimV2 } from '../auction-distribution-v2';
import { linkedDerivatives } from './derivative';
import type { reviewTax } from '../tax-review';
import { reviewWage } from '../wage-review';
import { reviewGeneral, reviewProvisional, value, money, type ClaimSlice } from '../unsecured-review';
import { reviewMortgage } from '../mortgage-review';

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

function mortgageParts(review: ReturnType<typeof reviewMortgage>, c: AuctionClaimV2, data: AuctionCaseV2, creditorId: string) {
  const status = review.entry.status === 'candidate' && review.secured === undefined ? 'review' : review.entry.status;
  const hasSingleLinked =
    data.editor === 'unified' && value(c, 'partialTransfer') === 'yes' && linkedDerivatives(data, creditorId, c.id).length === 1;
  const parts: ClaimSlice[] = [
    {
      kind: 'secured',
      amount: review.secured,
      status,
      rankDate: review.priorityDate,
      reason: [review.entry.reason, ...review.issues].join(' · '),
      settlement: status === 'candidate' && (value(c, 'partialTransfer') === 'no' || hasSingleLinked) ? 'pay' : 'review',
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

const normalize = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase();

function distinctRegistration(a: AuctionClaimV2, b: AuctionClaimV2) {
  const dateA = value(a, 'registrationDate');
  const dateB = value(b, 'registrationDate');
  if (!dateA || !dateB) return false;
  if (dateA !== dateB) return true;
  const receiptA = value(a, 'registrationReceipt');
  const receiptB = value(b, 'registrationReceipt');
  return (
    /^\d+$/.test(receiptA) &&
    /^\d+$/.test(receiptB) &&
    BigInt(receiptA) > 0n &&
    BigInt(receiptB) > 0n &&
    BigInt(receiptA) !== BigInt(receiptB)
  );
}

// 통합 사건에서 임차권·조세 등은 사건 전체의 권리관계를 확인할 때 한 번만 산정한다.
type LegacyChecks = {
  tax: (claim: AuctionClaimV2) => ReturnType<typeof reviewTax> | undefined;
  other: (claim: AuctionClaimV2, key: string) => ClaimSlice[];
};
export function reviewClaimRows(data: AuctionCaseV2, extra?: LegacyChecks) {
  const rows = data.creditors.flatMap((creditor, i) =>
    creditor.claims.map((claim, j) => {
      const key = i + '-' + j;
      const tax = extra?.tax(claim);
      const mortgage = claim.kind === 'mortgage' ? reviewMortgage(data, claim) : undefined;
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
        (mortgage ? mortgageParts(mortgage, claim, data, creditor.id) : (extra?.other(claim, key) ?? []));
      const debt = normalize(claim.debtKey || '');
      const creditorKey = normalize(creditor.name) || 'unnamed:' + creditor.id;
      return {
        key,
        creditorId: creditor.id,
        mortgage,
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
      if (
        !extra &&
        ['nationalTax', 'localTax'].includes(row.claim.kind) &&
        ['nationalTax', 'localTax'].includes(other.claim.kind) &&
        !(row.debt && other.debt) &&
        (row.claim.kind !== other.claim.kind ||
          ['taxItem', 'statutoryDate', 'period'].some((k) => value(row.claim, k) !== value(other.claim, k)))
      )
        return false;
      if (
        !extra &&
        row.claim.kind === 'mortgage' &&
        other.claim.kind === 'mortgage' &&
        !(row.debt && other.debt)
      ) {
        if (row.creditorKey !== other.creditorKey) return false;
        if (!distinctRegistration(row.claim, other.claim)) return true;
        const secA = value(row.claim, 'securedPrincipal');
        const secB = value(other.claim, 'securedPrincipal');
        const sameSecured = !!secA && secA === secB;
        const sameClaimed = !!row.claim.claimedPrincipal && row.claim.claimedPrincipal === other.claim.claimedPrincipal;
        return sameSecured || sameClaimed;
      }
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
          [row.claim.kind, other.claim.kind].some(
            (k) =>
              k === 'mortgage' ||
              k === 'housingTenant' ||
              k === 'commercialTenant' ||
              k === 'jeonse' ||
              k === 'publicCharge',
          )) ||
        ([row.claim.kind, other.claim.kind].includes('jeonse') &&
          [row.claim.kind, other.claim.kind].some((k) => k === 'housingTenant' || k === 'commercialTenant'))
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
  return rows;
}
export type ClaimRow = ReturnType<typeof reviewClaimRows>[number];
