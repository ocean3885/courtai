export type Participation = 'included' | 'excluded' | 'review';
export type ParticipationBasis = 'demand' | 'registered' | 'other';
export type ClaimKind = 'mortgage' | 'tenant' | 'tax' | 'wage' | 'provisional' | 'general' | 'other';

export type AuctionCreditor = {
  id: string;
  name: string;
  kind: ClaimKind;
  principal: string;
  interest: string;
  costs: string;
  participation: Participation;
  participationBasis: ParticipationBasis;
  participationReason: string;
  demandDate: string;
  rightDate: string;
  priority: string;
  priorityReason: string;
  priorityConfirmed: boolean;
};

export type AuctionCaseData = {
  version: 1;
  court: string;
  caseNumber: string;
  propertyLabel: string;
  salePrice: string;
  otherProceeds: string;
  enforcementCost: string;
  firstRegistrationDate: string;
  demandDeadline: string;
  distributionDate: string;
  creditors: AuctionCreditor[];
};

export type DistributionRow = {
  id: string;
  name: string;
  kind: ClaimKind;
  principal: bigint;
  interest: bigint;
  costs: bigint;
  claim: bigint;
  priority: number;
  paid: bigint;
  unpaid: bigint;
  priorityReason: string;
};

export type DistributionResult = {
  errors: string[];
  warnings: string[];
  proceeds: bigint;
  enforcementCost: bigint;
  available: bigint;
  distributed: bigint;
  remainder: bigint;
  rows: DistributionRow[];
};

const amountPattern = /^(0|[1-9]\d{0,14})$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const kinds: ClaimKind[] = ['mortgage', 'tenant', 'tax', 'wage', 'provisional', 'general', 'other'];
const participationValues: Participation[] = ['included', 'excluded', 'review'];
const basisValues: ParticipationBasis[] = ['demand', 'registered', 'other'];

export function emptyAuctionCase(): AuctionCaseData {
  return {
    version: 1, court: '', caseNumber: '', propertyLabel: '',
    salePrice: '', otherProceeds: '0', enforcementCost: '0',
    firstRegistrationDate: '', demandDeadline: '', distributionDate: '', creditors: [],
  };
}

export function emptyAuctionCreditor(id: string): AuctionCreditor {
  return {
    id, name: '', kind: 'general', principal: '', interest: '0', costs: '0',
    participation: 'review', participationBasis: 'demand', participationReason: '',
    demandDate: '', rightDate: '', priority: '', priorityReason: '', priorityConfirmed: false,
  };
}

export function formatWon(amount: bigint): string {
  return `${amount.toLocaleString('ko-KR')}원`;
}

export function formatPercent(paid: bigint, claim: bigint): string {
  if (claim === 0n) return '0.00%';
  const hundredths = paid * 10000n / claim;
  return `${hundredths / 100n}.${(hundredths % 100n).toString().padStart(2, '0')}%`;
}

function validDate(value: string): boolean {
  if (value === '') return true;
  if (!datePattern.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

function stringField(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit;
}

function validAmountInput(value: unknown): value is string {
  return typeof value === 'string' && (value === '' || amountPattern.test(value));
}

export function validateAuctionCaseData(value: unknown): value is AuctionCaseData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  if (data.version !== 1 ||
    !stringField(data.court, 200) || !stringField(data.caseNumber, 200) ||
    !stringField(data.propertyLabel, 300) ||
    !validAmountInput(data.salePrice) || !validAmountInput(data.otherProceeds) ||
    !validAmountInput(data.enforcementCost) ||
    !stringField(data.firstRegistrationDate, 10) || !validDate(data.firstRegistrationDate) ||
    !stringField(data.demandDeadline, 10) || !validDate(data.demandDeadline) ||
    !stringField(data.distributionDate, 10) || !validDate(data.distributionDate) ||
    !Array.isArray(data.creditors) || data.creditors.length > 200) return false;

  const ids = new Set<string>();
  for (const item of data.creditors) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const creditor = item as Record<string, unknown>;
    if (!stringField(creditor.id, 100) || !creditor.id || ids.has(creditor.id) ||
      !stringField(creditor.name, 200) || !kinds.includes(creditor.kind as ClaimKind) ||
      !validAmountInput(creditor.principal) || !validAmountInput(creditor.interest) || !validAmountInput(creditor.costs) ||
      !participationValues.includes(creditor.participation as Participation) ||
      !basisValues.includes(creditor.participationBasis as ParticipationBasis) ||
      !stringField(creditor.participationReason, 1000) ||
      !stringField(creditor.demandDate, 10) || !validDate(creditor.demandDate) ||
      !stringField(creditor.rightDate, 10) || !validDate(creditor.rightDate) ||
      !stringField(creditor.priority, 2) || (creditor.priority !== '' && !/^[1-9]\d?$/.test(creditor.priority)) ||
      !stringField(creditor.priorityReason, 1000) || typeof creditor.priorityConfirmed !== 'boolean') return false;
    ids.add(creditor.id);
  }
  return new TextEncoder().encode(JSON.stringify(value)).length <= 1_000_000;
}

function parseAmount(value: string, label: string, errors: string[]): bigint {
  if (!amountPattern.test(value)) {
    errors.push(`${label}: 0 이상 15자리 이하의 원 단위 정수를 입력하세요.`);
    return 0n;
  }
  return BigInt(value);
}

export function calculateAuctionDistribution(data: AuctionCaseData): DistributionResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const salePrice = parseAmount(data.salePrice, '매각대금', errors);
  const otherProceeds = parseAmount(data.otherProceeds, '기타 배당재원', errors);
  const enforcementCost = parseAmount(data.enforcementCost, '집행비용', errors);
  const proceeds = salePrice + otherProceeds;
  const available = proceeds > enforcementCost ? proceeds - enforcementCost : 0n;
  if (salePrice === 0n) errors.push('매각대금은 0원보다 커야 합니다.');
  if (enforcementCost > proceeds) errors.push('집행비용이 전체 배당재원을 초과합니다.');
  if (!data.creditors.length) errors.push('채권자를 한 명 이상 입력하세요.');

  const rows: DistributionRow[] = [];
  for (const [index, creditor] of data.creditors.entries()) {
    const label = creditor.name.trim() || `${index + 1}번째 채권자`;
    if (creditor.participation === 'review') {
      errors.push(`${label}: 배당 참가 여부를 확인하세요.`);
      continue;
    }
    if (creditor.participation === 'excluded') {
      if (!creditor.participationReason.trim()) errors.push(`${label}: 제외 사유를 입력하세요.`);
      continue;
    }
    if (!creditor.name.trim()) errors.push(`${label}: 이름을 입력하세요.`);
    if (!creditor.participationReason.trim()) errors.push(`${label}: 배당 참가 근거를 입력하세요.`);
    if (creditor.participationBasis === 'demand') {
      if (!creditor.demandDate) errors.push(`${label}: 배당요구일을 입력하세요.`);
      if (!data.demandDeadline) errors.push('배당요구 종기를 입력하세요.');
      if (creditor.demandDate && data.demandDeadline && creditor.demandDate > data.demandDeadline) {
        errors.push(`${label}: 배당요구일이 배당요구 종기보다 늦습니다. 참가 여부를 재검토하세요.`);
      }
    }
    if (creditor.participationBasis === 'registered' && !creditor.rightDate) {
      warnings.push(`${label}: 등기·권리 기준일을 확인하세요.`);
    }
    if (!/^[1-9]\d?$/.test(creditor.priority)) errors.push(`${label}: 배당순위는 1~99 사이로 입력하세요.`);
    if (!creditor.priorityReason.trim()) errors.push(`${label}: 배당순위 근거를 입력하세요.`);
    if (!creditor.priorityConfirmed) errors.push(`${label}: 배당순위 확인이 필요합니다.`);
    const principal = parseAmount(creditor.principal, `${label} 원금`, errors);
    const interest = parseAmount(creditor.interest, `${label} 이자`, errors);
    const costs = parseAmount(creditor.costs, `${label} 비용`, errors);
    const claim = principal + interest + costs;
    if (claim === 0n) errors.push(`${label}: 청구액은 0원보다 커야 합니다.`);
    rows.push({
      id: creditor.id, name: label, kind: creditor.kind,
      principal, interest, costs, claim,
      priority: Number(creditor.priority), paid: 0n, unpaid: claim,
      priorityReason: creditor.priorityReason,
    });
  }

  if (errors.length) {
    return { errors: [...new Set(errors)], warnings, proceeds, enforcementCost, available, distributed: 0n, remainder: available, rows: [] };
  }

  // Only user-confirmed rank groups are calculated. The rank is not derived from claim type.
  const remaining = allocateRanks(rows, available);
  return {
    errors: [], warnings, proceeds, enforcementCost, available,
    distributed: available - remaining, remainder: remaining,
    rows: rows.sort((a, b) => a.priority - b.priority),
  };
}

/** Mutates fresh rows in input order. Unpaid amounts start at the full claim. */
export function allocateRanks<T extends Pick<DistributionRow, 'priority' | 'claim' | 'paid' | 'unpaid'>>(
  rows: T[], available: bigint,
): bigint {
  const groups = new Map<number, T[]>();
  for (const row of rows) groups.set(row.priority, [...(groups.get(row.priority) || []), row]);
  let remaining = available;
  for (const rank of [...groups.keys()].sort((a, b) => a - b)) {
    const group = groups.get(rank)!;
    const total = group.reduce((sum, row) => sum + row.claim, 0n);
    if (remaining >= total) {
      for (const row of group) { row.paid = row.claim; row.unpaid = 0n; }
      remaining -= total;
      continue;
    }
    if (remaining === 0n) continue;
    let allocated = 0n;
    for (const row of group) {
      row.paid = remaining * row.claim / total;
      allocated += row.paid;
    }
    // Distribute remaining whole won by largest fractional remainder, then input order.
    const byRemainder = group.map((row, index) => ({ row, index, fraction: remaining * row.claim % total }))
      .sort((a, b) => a.fraction === b.fraction ? a.index - b.index : a.fraction > b.fraction ? -1 : 1);
    for (let index = 0; index < Number(remaining - allocated); index++) byRemainder[index].row.paid += 1n;
    for (const row of group) row.unpaid = row.claim - row.paid;
    remaining = 0n;
  }
  return remaining;
}
