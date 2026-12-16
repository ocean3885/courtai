import type { AuctionCaseV2, AuctionClaimV2, ClaimKindV2, FieldDefinition } from './auction-distribution-v2';
import { minimum, money, value, type ClaimSlice } from './unsecured-review';

export const isTax = (kind: ClaimKindV2) => kind === 'nationalTax' || kind === 'localTax';
export type TaxRule = { kind: 'nationalTax' | 'localTax'; item: string; property: boolean; revision: string };
export const manualTaxRules: TaxRule[] = [];
for (const kind of ['nationalTax', 'localTax'] as const) {
  const national = kind === 'nationalTax';
  const property = national
    ? ['상속세', '증여세', '종합부동산세']
    : ['재산세', '지역자원시설세(소방분)', '지방교육세(재산세분)'];
  const ordinary = national
    ? ['소득세', '종합소득세', '양도소득세', '법인세', '부가가치세', '근로소득세']
    : [
        '취득세',
        '등록면허세',
        '지방소득세',
        '주민세',
        '지방소비세',
        '지역자원시설세(특정자원분)',
        '지역자원시설세(특정시설분)',
        '지방교육세(취득세분)',
        '지방교육세(등록면허세분)',
        '지방교육세(자동차세분)',
        '지방교육세(기타분)',
      ];
  for (const item of [...property, ...ordinary])
    manualTaxRules.push({ kind, item, property: property.includes(item), revision: item.includes('(') ? 'T2' : 'T1' });
}

const choice = (
  key: string,
  label: string,
  entries: Record<string, string> = { yes: '예', no: '아니오' },
): FieldDefinition => ({
  key,
  label,
  type: 'choice',
  options: [{ value: '', label: '미확인' }, ...Object.entries(entries).map(([value, label]) => ({ value, label }))],
});
export function taxFields(label: string): FieldDefinition[] {
  return [
    {
      key: 'taxItem',
      label: label + ' 세목',
      type: 'text',
      hint:
        label === '지방세'
          ? '지역자원시설세와 지방교육세는 고지서의 세부 항목까지 선택하세요. 기타분은 미확인 항목이 아닙니다.'
          : '세목과 법정기일별로 권리를 나눠 입력하세요.',
    },
    choice('propertyTax', '해당 부동산에 부과된 세금'),
    { key: 'taxpayer', label: '납세자', type: 'text' },
    choice('taxScope', '납세자·재산 관계', {
      current: '현 소유자 · 소유권 변동 없음',
      changed: '현 소유자 · 소유권 변동 있음',
      previous: '전 소유자',
    }),
    {
      key: 'statutoryDate',
      label: '법정기일',
      type: 'date',
      hint: '교부청구서의 법정기일을 입력하세요. 압류일과 구분합니다.',
    },
    { key: 'taxPrincipal', label: '본세', type: 'money' },
    { key: 'surcharge', label: '가산금', type: 'money' },
    choice('surchargeClaimed', '가산금이 적법한 청구 범위에 포함됨'),
    choice('seizureRole', '유효한 조세 압류 구분', { none: '압류 없음', first: '최초 압류', later: '참가압류' }),
    { key: 'seizureDate', label: '압류·참가압류 등기일', type: 'date' },
    choice('covered', '선행 압류 당시 이 세액이 포함됨'),
    { key: 'collectionRequestDate', label: '교부청구일', type: 'date' },
    {
      key: 'collectionAmount',
      label: '교부청구액',
      type: 'money',
      hint: '이 건에 해당하는 금액만 입력하세요. 선행 압류만 있으면 당시 확인된 금액을 입력합니다.',
    },
    choice('tenantException', '주택 임차보증금 당해세 특례 적용 대상 사건'),
    choice('securedTax', '납세담보가 설정된 조세'),
  ];
}
export function showTaxField(c: AuctionClaimV2, key: string, hasTenant: boolean) {
  const v = (k: string) => value(c, k);
  if (key === 'surchargeClaimed') return !!money(v('surcharge'));
  if (key === 'seizureDate') return v('seizureRole') !== 'none' || !!v('seizureDate');
  if (key === 'covered') return v('seizureRole') !== 'none';
  if (key === 'tenantException') return hasTenant && v('propertyTax') === 'yes';
  return true;
}

export function reviewTax(data: AuctionCaseV2, c: AuctionClaimV2, rules: TaxRule[], hasTenant: boolean) {
  const v = (key: string) => value(c, key);
  const item = v('taxItem').replace(/\s/g, '');
  const needsDetail = c.kind === 'localTax' && ['지역자원시설세', '지방교육세'].includes(item);
  const rule = needsDetail ? undefined : rules.find((r) => r.kind === c.kind && r.item === item);
  const date = v('statutoryDate'),
    seizure = v('seizureDate'),
    role = v('seizureRole'),
    request = v('collectionRequestDate');
  const deadline = data.demandDeadline,
    opening = data.firstRegistrationDate;
  const principal = money(v('taxPrincipal')),
    surcharge = money(v('surcharge')),
    limit = money(v('collectionAmount'));
  const property = !!rule?.property && v('propertyTax') === 'yes';
  const scope = v('taxScope');
  const issues: string[] = [];
  if (needsDetail) issues.push('세부 과세 항목을 확인해 지방세 세목을 다시 선택하세요.');
  else if (!rule) issues.push('등록된 세목과 일치하지 않습니다. 세목별 기준을 확인하세요.');
  const detailed = c.kind === 'localTax' && /^(지역자원시설세|지방교육세)\(/.test(item);
  if (!v('propertyTax') || (!detailed && !rule?.property && v('propertyTax') === 'yes'))
    issues.push('세목과 해당 부동산에 부과된 세금 여부를 대조하세요.');
  if (!v('taxpayer') || !scope || scope === 'previous' || data.coOwned === 'yes')
    issues.push('납세자·소유자와 공유 지분 또는 전 소유자 압류를 검토하세요.');
  if ((data.ownershipTransferDate || data.previousOwnerName) && scope === 'current')
    issues.push('사건의 소유권 변동 내역과 납세자 관계가 일치하지 않습니다.');
  if (scope === 'changed' && !(property && item === '종합부동산세' && data.ownershipTransferDate >= '2023-04-01'))
    issues.push('소유권 변동 전의 권리와 직전 보유자의 체납액 한도를 별도 검토하세요.');
  if (v('securedTax') !== 'no') issues.push('납세담보 설정 여부를 확인하세요. 담보부 조세는 별도 검토합니다.');
  if (!date || !deadline || !opening || opening > deadline || (data.distributionDate && deadline > data.distributionDate))
    issues.push('법정기일·개시결정 등기일·배당요구 종기를 확인하세요.');
  if (!role || (role !== 'none' && !seizure) || (role === 'none' && seizure))
    issues.push('압류 구분과 유효한 압류 등기일을 확인하세요.');
  if (seizure && data.distributionDate && seizure > data.distributionDate) issues.push('배당기일 이후의 압류입니다.');
  const prior = role !== 'none' && !!seizure && seizure < opening && v('covered') === 'yes' && !!date && date <= seizure;
  const timely = !!request && request <= deadline;
  if (request && (request < opening || request < date))
    issues.push('교부청구일이 개시결정 등기일 또는 법정기일보다 이릅니다.');
  if (!timely && !prior && (!request || seizure === opening || (seizure && seizure < opening && !v('covered'))))
    issues.push('종기 내 교부청구 또는 개시 전 압류에 포함된 세액인지 확인하세요.');
  if (c.demandDate && c.demandDate !== request) issues.push('기존 배당요구일과 교부청구일을 대조하세요.');
  if (c.participationRoute && c.participationRoute !== 'demand' && !(c.participationRoute === 'registration' && prior))
    issues.push('기존 배당 참가 경로와 세액별 참가 근거를 확인하세요.');
  if (!principal || surcharge === undefined || !limit)
    issues.push('본세·가산금·교부청구액을 확인하세요. 가산금이 없으면 0원입니다.');
  if (surcharge && !v('surchargeClaimed')) issues.push('가산금 청구 범위를 확인하세요.');
  if (property && hasTenant && !v('tenantException')) issues.push('주택 임차보증금 특례의 적용 여부를 확인하세요.');
  if (c.events.length) issues.push('시점별 내역은 자동 합산하지 않습니다. 세목·법정기일별 권리로 분리하세요.');
  if (
    (c.claimedPrincipal && money(c.claimedPrincipal) !== principal) ||
    money(c.claimedInterest) ||
    money(c.claimedCosts) ||
    c.initialRequestedAmount ||
    c.laterStatementAmount
  )
    issues.push('공통 신고액·별도 비용과 세액 입력이 중복되거나 다릅니다. 세액 항목을 기준으로 정리하세요.');
  const total =
    principal !== undefined && surcharge !== undefined
      ? principal + (v('surchargeClaimed') === 'yes' ? surcharge : 0n)
      : undefined;
  const amount = total !== undefined && limit !== undefined ? minimum(total, limit) : undefined;
  const excluded = !prior && !timely && !!request && request > deadline;
  const status = issues.length ? 'review' : excluded ? 'excluded' : 'candidate';
  const reason = issues.length
    ? issues.join(' · ')
    : excluded
      ? '종기 후 교부청구 · 유효한 선행 압류 범위 밖'
      : [
          item,
          property ? '당해세' : '비당해세',
          prior ? '개시 전 압류에 포함' : '종기 내 교부청구',
          role === 'first' ? '최초 압류' : role === 'later' ? '참가압류' : '교부청구만 있음',
          surcharge && v('surchargeClaimed') === 'no' ? '가산금 제외' : '',
          total && limit && total > limit ? '청구액 한도 적용' : '',
          property && hasTenant ? (v('tenantException') === 'yes' ? '주택 특례 적용 검토' : '주택 특례 미적용') : '',
        ]
          .filter(Boolean)
          .join(' · ');
  const parts: ClaimSlice[] = [
    {
      kind: property ? 'propertyTax' : 'tax',
      rankDate: date,
      status,
      settlement: status === 'candidate' ? 'pay' : 'review',
      reason,
      amount,
    },
  ];
  return {
    item,
    rule,
    principal,
    surcharge,
    limit,
    total,
    parts,
    issues,
    role,
    seizure,
    exception: v('tenantException') === 'yes',
  };
}
