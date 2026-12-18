import type { AuctionCaseV2, AuctionClaimV2, AuctionCreditorV2 } from '../auction-distribution-v2';
import type { PartKind } from './priority';

export type DerivativeKind = 'pledge' | 'fullSubrogation' | 'partialSubrogation';

export function derivativeKindLabel(kind: DerivativeKind): string {
  if (kind === 'pledge') return '근저당권부 질권';
  if (kind === 'fullSubrogation') return '전부대위';
  return '일부대위';
}

export function makeParentRef(creditorId: string, claimId: string): string {
  return `${creditorId}:${claimId}`;
}

export function findParentMortgage(
  data: AuctionCaseV2,
  ref: string,
):
  | {
      creditor: AuctionCreditorV2;
      claim: AuctionClaimV2;
      creditorIndex: number;
      claimIndex: number;
      claimKey: string;
    }
  | undefined {
  if (!ref) return undefined;
  for (let i = 0; i < data.creditors.length; i++) {
    const creditor = data.creditors[i];
    for (let j = 0; j < creditor.claims.length; j++) {
      const claim = creditor.claims[j];
      if (claim.kind === 'mortgage' && makeParentRef(creditor.id, claim.id) === ref) {
        return {
          creditor,
          claim,
          creditorIndex: i,
          claimIndex: j,
          claimKey: JSON.stringify([creditor.id, claim.id]),
        };
      }
    }
  }
  return undefined;
}

export function linkedDerivatives(
  data: AuctionCaseV2,
  creditorId: string,
  claimId: string,
): { creditor: AuctionCreditorV2; claim: AuctionClaimV2 }[] {
  const ref = makeParentRef(creditorId, claimId);
  const out: { creditor: AuctionCreditorV2; claim: AuctionClaimV2 }[] = [];
  for (const creditor of data.creditors) {
    for (const claim of creditor.claims) {
      if (claim.kind === 'pledgeSubrogation' && claim.facts.parentClaimId?.value === ref) {
        out.push({ creditor, claim });
      }
    }
  }
  return out;
}

export function derivativePayment(part: {
  kind: PartKind;
  paid: bigint;
  unpaid: bigint;
  claim: bigint;
  derivativeKind?: DerivativeKind;
  derivativeCap?: bigint;
}): bigint {
  if (!part.derivativeKind || part.kind !== 'mortgage') return 0n;
  if (part.derivativeKind === 'fullSubrogation') return part.paid;
  if (part.derivativeCap === undefined) return 0n;
  if (part.derivativeKind === 'pledge') {
    return part.paid < part.derivativeCap ? part.paid : part.derivativeCap;
  }
  // 일부대위 (민법 제483조 채권자 우선 원칙): 원 채권자의 잔존 채권(unpaid)을 먼저 충당한 뒤 남는 금액을 대위자에게 지급
  return part.derivativeCap > part.unpaid ? part.derivativeCap - part.unpaid : 0n;
}
