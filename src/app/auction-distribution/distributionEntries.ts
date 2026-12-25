import type { AuctionCaseV2, AuctionClaimV2 } from '@/lib/auction-distribution-v2';
import { derivativePayment } from '@/lib/auction/derivative';
import { allocateSurplus } from '@/lib/auction/surplus';
import { formatPercent } from '@/lib/auction-distribution';
import type { AuctionReview } from '@/lib/auction/review';
import { distributionReason, substitutionReason } from './distributionReason';
import type { Draft, Part } from '@/lib/auction/priority';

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
    principal = result.taxAllocation && p.claimKey === result.taxAllocation.key
      ? result.taxAllocation.principal : v(p.kind === 'charge' ? 'chargePrincipal' : 'taxPrincipal');
    interest = costs = 0n;
  }
  if (principal + interest + costs === total) return [principal, interest, costs];
  if (principal >= total && !interest && !costs) return [total, 0n, 0n];
}

type DisplayPart = { row: Part; original: Part; taxSource?: Part };

// Keep movement indices and the original claim details intact for the calculation breakdown.
function displayParts(draft: Draft): DisplayPart[] {
  const deductions = new Map<Part, bigint>();
  const transfers = new Map<Part, Part>();
  for (const move of draft.movements ?? []) {
    if (move.kind !== '대신 변제') continue;
    const tax = draft.rows[move.fromRow];
    const target = draft.rows[move.toRow];
    if (!tax || !target || tax.substitute !== move.amount || tax.beneficiaryKey !== target.claimKey)
      throw Error('당해세 대신 변제의 대상과 금액을 확인하세요.');
    transfers.set(tax, target);

    // The engine also includes unpaid small-deposit slices of this same right.
    let left = move.amount;
    for (const part of [target, ...draft.rows.filter(r => r.kind === 'small' && r.claimKey === target.claimKey)]) {
      const used = deductions.get(part) ?? 0n;
      const available = part.unpaid - used;
      const take = left < available ? left : available;
      if (take > 0n) deductions.set(part, used + take);
      left -= take;
      if (!left) break;
    }
    if (left) throw Error('당해세 대신 변제액이 미배당 보증금을 초과합니다.');
  }

  const parts: DisplayPart[] = [];
  for (const original of draft.rows) {
    const target = transfers.get(original);
    const amount = original.substitute ?? 0n;
    if (amount) {
      if (!target || amount > original.paid) throw Error('당해세 대신 변제 내역을 확인하세요.');
      parts.push({
        original: target, taxSource: original,
        row: {
          name: target.name, claimKey: target.claimKey, kind: target.kind, label: '당해세 대신 변제',
          priority: original.priority, date: original.date, receipt: '',
          claim: amount, paid: amount, unpaid: 0n,
        },
      });
    }
    const deduction = deductions.get(original) ?? 0n;
    const claim = original.claim - amount - deduction;
    if (!claim && (amount || deduction)) continue;
    const row = amount || deduction ? {
      ...original, claim, paid: original.paid - amount, unpaid: original.unpaid - deduction,
      substitute: undefined, beneficiary: undefined, beneficiaryKey: undefined,
    } : original;
    parts.push({ row, original });
  }
  return parts;
}

type SheetPart = DisplayPart & { pledgeRole?: 'holder' | 'parent'; displayMaximum?: bigint };

// Split only the share already awarded to a mortgage. Never rank the pledge
// against other claims or change the source rows used by the settlement audit.
function pledgeRows(parts: DisplayPart[], claims: Map<string, AuctionClaimV2>): SheetPart[] {
  const result: SheetPart[] = [];
  let offset = 0;
  for (const [index, part] of parts.entries()) {
    const { row, original } = part;
    const priority = row.priority + offset;
    const parent = claims.get(row.claimKey ?? '');
    if (row.derivativeKind !== 'pledge' || row.kind !== 'mortgage' || row.settlement === 'deposit' ||
        parent?.facts.mortgageType?.value !== 'maximum') {
      result.push(offset ? { ...part, row: { ...row, priority } } : part);
      continue;
    }

    const key = row.derivativeClaimKey;
    const pledge = key && claims.get(key);
    const cap = row.derivativeCap;
    const maximum = money(parent.facts.maximumAmount?.value);
    if (!pledge || pledge.kind !== 'pledgeSubrogation' || !row.derivativeName || !cap || !maximum) {
      throw Error('질권자와 원 근저당권의 연결 및 한도를 확인하세요.');
    }

    const paid = derivativePayment(row);
    const claim = cap < row.claim ? cap : row.claim;
    result.push({
      original, pledgeRole: 'holder', displayMaximum: maximum,
      row: {
        kind: 'mortgage', label: '근저당권부채권 질권자', priority, name: row.derivativeName, claimKey: key,
        date: pledge.facts.registrationDate.value, receipt: '',
        claim, paid, unpaid: claim - paid,
      },
    });

    // Only a separately paid remainder at a standalone rank adds a display rank.
    const tied = parts[index - 1]?.row.priority === row.priority || parts[index + 1]?.row.priority === row.priority;
    const rest = row.paid - paid;
    if (!tied && paid > 0n && rest > 0n) offset++;
    const residual = row.claim - claim;
    result.push({
      original, pledgeRole: 'parent', displayMaximum: maximum - paid,
      row: {
        ...row, priority: row.priority + offset, claim: residual, paid: rest, unpaid: residual - rest,
        derivativeKind: undefined, derivativeCap: undefined, derivativeName: undefined, derivativeClaimKey: undefined,
      },
    });
  }
  return result;
}

export type SurplusEntry = {
  name: string;
  reason: string;
  percent: string;
  priority: number;
  amount: bigint;
  balance: bigint;
};

export const surplusNotice = '잉여금은 소유자 귀속으로 표시했습니다. 실제 지급 전 최고액 초과분, 공유지분과 잉여금 반환청구권 압류 여부를 확인하세요.';

export function distributionEntries(data: AuctionCaseV2, result: AuctionReview, recipient?: { name: string; role: string }, sharedKeys?: ReadonlySet<string>) {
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
  const rows = pledgeRows(displayParts(draft), claims);
  const creditors = rows.map(({ row, original, taxSource, pledgeRole, displayMaximum }) => {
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
    const statement = statements.get(row.claimKey ?? '');
    let reported: bigint | undefined;
    if (row.jointAllocated) {
      reported = row.claim;
    } else if (pledgeRole === 'parent') {
      // Some applications only record the secured components. Preserve the unsplit debt.
      const facts = claim?.facts;
      const debt = money(facts?.securedPrincipal?.value) + money(facts?.contractInterest?.value)
        + money(facts?.delayInterest?.value) + money(facts?.penalty?.value);
      reported = statement || debt || original.claim;
    } else if (pledgeRole === 'holder') {
      reported = statement || row.claim;
    } else if (taxSource) {
      reported = row.claim;
    } else if (!split && !unreported && statement) {
      reported = statement - (original.claim - row.claim);
    }
    const parts = pledgeRole === 'holder' ? [reported ?? row.claim, 0n, 0n]
      : unreported || row.jointAllocated ? undefined : components(row, claim, result, reported ?? row.claim);
    const mortgageField = claim?.facts.mortgageType?.value === 'ordinary' ? 'registeredPrincipal' : 'maximumAmount';
    const maximum = displayMaximum ?? (row.kind === 'mortgage' ? money(claim?.facts[mortgageField]?.value)
      : row.kind === 'provisional' ? money(claim?.facts.faceAmount?.value) : 0n);
    balance -= row.paid;
    priority = Math.max(priority, row.priority);
    const reason = taxSource
      ? substitutionReason(original, taxSource)
      : distributionReason(row, claim) + (
        row.jointAllocated
          ? '\n공동저당 동시배당 할당분'
          : row.claimKey && sharedKeys?.has(row.claimKey)
            ? '\n공통 참가 물건별 배정분'
            : ''
      );
    return { row, original, reason, parts, maximum, balance, reported,
      percent: formatPercent(row.paid, row.claim) };
  });
  if (balance < 0n || balance !== draft.remainder || available - balance !== draft.distributed)
    throw Error('배당 후 잔액을 확인하세요.');
  const owner = recipient?.name || data.ownerName.trim();
  const surpluses: SurplusEntry[] =
    balance > 0n
      ? data.surplusRecipients?.length
        ? allocateSurplus(balance, data.surplusRecipients).map(({ recipient, amount, balance: left }) => {
            const role = recipient.role?.trim();
            const share = `${recipient.shareNumerator.trim()}/${recipient.shareDenominator.trim()}`;
            return {
              name: recipient.name.trim(),
              reason: role ? `${role}\n(지분 ${share})` : `소유자(잉여금)\n(지분 ${share})`,
              percent: formatPercent(amount, amount),
              priority: priority + 1,
              amount,
              balance: left,
            };
          })
        : [
            {
              name: owner || '소유자',
              reason: recipient?.role || (owner && owner === data.debtorName.trim() ? '채무자겸소유자(잉여금)' : '소유자(잉여금)'),
              percent: formatPercent(balance, balance),
              priority: priority + 1,
              amount: balance,
              balance: 0n,
            },
          ]
      : [];
  return { creditors, surplus: surpluses[0], surpluses };
}
