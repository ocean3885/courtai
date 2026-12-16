import { reviewTenant, tenantFact, compareTenant } from './tenant-review';
import type { AuctionCaseV2 } from './auction-distribution-v2';

export type HousingRule = {
  date: string;
  decree: number;
  region: string;
  description: string;
  deposit: string;
  limit: string;
  ratio: number;
};

// 일부 동만 과밀억제권역인 시·군은 주소로 추정하지 않는다.
export function suggestRegion(location: string) {
  const address = location.trim();
  if (/^서울(특별시|시)?(\s|$)/.test(address)) return '1';
  if (/^세종(특별자치시|시)?(\s|$)/.test(address)) return '2';
  if (/^(경기(도)?\s+)?(용인|화성|김포|고양|수원|성남|안양|부천|광명|과천|의왕|군포|의정부|구리|하남)시(\s|$)/.test(address))
    return '2';
  if (/^(경기(도)?\s+)?(안산|파주|이천|평택)시(\s|$)|^경기(도)?\s+광주시(\s|$)/.test(address)) return '3';
  if (/^(부산|대구|대전|광주|울산)(광역시)?\s+\S+구(\s|$)/.test(address)) return '3';
  return '';
}

export function housingTerms(data: AuctionCaseV2, rules: HousingRule[]) {
  const date = data.priorityDate;
  const region = data.priorityRegion || suggestRegion(data.location);
  if (region === 'manual') {
    if (!data.manualSource?.trim() || !Number(data.manualLimit) || !(Number(data.manualDeposit) >= Number(data.manualLimit)))
      return;
    return {
      deposit: BigInt(data.manualDeposit!),
      limit: BigInt(data.manualLimit!),
      ratio: 5000,
      label: '직접 입력 · ' + data.manualSource,
    };
  }
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const edition = rules
    .map((r) => r.date)
    .filter((d) => d <= date)
    .sort()
    .pop();
  const rule = rules.find((r) => r.date === edition && r.region === region);
  if (!rule) return;
  return {
    deposit: BigInt(rule.deposit),
    limit: BigInt(rule.limit),
    ratio: rule.ratio,
    label: rule.date + ' 시행 · 대통령령 제' + rule.decree + '호 · ' + rule.description,
  };
}

export function estimateHousing(data: AuctionCaseV2, rules: HousingRule[], autoOnly = false) {
  const terms = housingTerms(data, rules);
  const groups = new Map<string, { names: string[]; deposit: bigint; members: string[] }>();
  const pending: string[] = [];
  const excluded: string[] = [];
  data.creditors.forEach((creditor, i) =>
    creditor.claims.forEach((claim, j) => {
      if (claim.kind !== 'housingTenant') return;
      const name = (creditor.name || '채권자 ' + (i + 1)) + ' #' + (j + 1);
      const { depositAmount, priorityIncluded } = claim.facts;
      const manual = !autoOnly && priorityIncluded?.value;
      const status = manual ? (manual === 'yes' ? 'candidate' : 'excluded') : reviewTenant(data, claim).small.status;
      const household = tenantFact(claim, 'household');
      if (!autoOnly && priorityIncluded?.status === 'notApplicable') {
        pending.push(name);
        return;
      }
      if (status === 'excluded') {
        excluded.push(name);
        return;
      }
      if (status !== 'candidate' || !Number(depositAmount?.value) || depositAmount.status === 'notApplicable') {
        pending.push(name);
        return;
      }
      const key = household ? 'group:' + household : i + '-' + j;
      const group = groups.get(key) ?? { names: [], members: [], deposit: 0n };
      group.names.push(name);
      group.members.push(i + '-' + j);
      group.deposit += BigInt(depositAmount.value);
      groups.set(key, group);
    }),
  );
  const cap = terms && Number(data.housingValue) ? (BigInt(data.housingValue!) * BigInt(terms.ratio)) / 10000n : undefined;
  if (!terms || pending.length || !groups.size) return { terms, cap, pending, excluded };
  const amounts = Array.from(groups.values(), (group) => {
    const eligible = group.deposit <= terms.deposit;
    const base = !eligible ? 0n : group.deposit < terms.limit ? group.deposit : terms.limit;
    return { ...group, eligible, base };
  });
  const sum = amounts.reduce((n, a) => n + a.base, 0n);
  const rows = amounts.map((a) => ({
    ...a,
    amount: cap === undefined ? undefined : sum > cap ? (a.base * cap) / sum : a.base,
  }));
  const total = cap === undefined ? undefined : rows.reduce((n, a) => n + (a.amount ?? 0n), 0n);
  return { terms, cap, pending, excluded, rows, total, sum };
}

// Each comparison is a separate scenario. Amounts must never be summed across liens.
export function housingComparisons(data: AuctionCaseV2, rules: HousingRule[]) {
  const entries = data.creditors.flatMap((creditor, i) =>
    creditor.claims.map((claim, j) => ({
      claim,
      key: i + '-' + j,
      name: (creditor.name || '채권자 ' + (i + 1)) + ' #' + (j + 1),
    })),
  );
  const tenants = entries
    .filter((e) => e.claim.kind === 'housingTenant')
    .map((e) => ({ ...e, review: reviewTenant(data, e.claim) }));
  const liens = entries
    .filter((e) => ['mortgage', 'securityRegistration', 'jeonse'].includes(e.claim.kind))
    .map((e) => ({
      ...e,
      date: tenantFact(e.claim, 'registrationDate'),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const estimates = new Map<string, ReturnType<typeof estimateHousing>>();
  return liens.map((lien) => {
    const date = lien.date;
    const manual = data.priorityRegion === 'manual' && !!date && date === data.priorityDate;
    if (!estimates.has(date)) {
      const scenario = {
        ...data,
        priorityDate: date,
        priorityRegion: data.priorityRegion === 'manual' && !manual ? '' : data.priorityRegion,
      };
      estimates.set(date, estimateHousing(scenario, rules, true));
    }
    const result = estimates.get(date)!;
    const groups = new Map(result.rows?.flatMap((row) => row.members.map((key) => [key, row] as const)));
    const rows = tenants.map(({ claim, name, key, review }) => {
      const group = groups.get(key);
      const shared = !!group && group.members.length > 1;
      const amount = shared ? undefined : review.small.status === 'excluded' ? 0n : group?.base === 0n ? 0n : group?.amount;
      const deposit = tenantFact(claim, 'depositAmount');
      const balance = amount !== undefined && Number(deposit) > 0 ? BigInt(deposit) - amount : undefined;
      const priority = shared ? '개별 배분 검토' : balance === 0n ? '잔액 없음' : compareTenant(review, date);
      const reason = shared
        ? '가정 합산 · 개별 배분 검토'
        : review.small.status !== 'candidate'
          ? review.small.reason
          : !result.terms
            ? '법령·지역 기준 확인'
            : !Number(deposit)
              ? '보증금 확인'
              : result.pending.length
                ? '다른 임차인 확인'
                : !group?.eligible
                  ? '보증금 상한 초과'
                  : result.cap === undefined
                    ? '주택가액 확인'
                    : '한도 적용';
      return { name, key, review, amount, balance, priority, reason };
    });
    return { lien, rows, terms: result.terms, groups: result.rows };
  });
}
