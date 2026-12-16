import type { AuctionCaseV2, AuctionClaimV2 } from '../auction-distribution-v2';

export const ruleVersion = '배당 길라잡이 2026 · 2.0';
export const exampleNames = {
  1: '기본 순위', 2: '압류선착', 3: '소액임차인', 4: '당해세 대신 변제',
  5: '공과금 순환', 6: '선행 가압류', '6b': '복수 가압류', 7: '소유권 이전',
};
export type Example = keyof typeof exampleNames;
export type Rules = {
  date: string; approval: string; zone: string; source: string;
  previousAcquired: string; previousLimit: string;
  arrears?: {date:string; amount:string; source:string}[];
  sample?: Example;
};
export function newRules(): Rules {
  return { date: '', approval: '', zone: '', source: '', previousAcquired: '', previousLimit: '' };
}
export {zones,region,limits,classifyTax} from './standards';
export const valueOf = (claim: AuctionClaimV2, key: string) => claim.facts[key]?.status === 'verified' ? claim.facts[key].value : '';

export function timeline(data: AuctionCaseV2) {
  const entries = [
    [data.rules?.previousAcquired,'직전 보유자 취득'], [data.ownershipTransferDate,'현재 소유자 취득'],
    [data.firstRegistrationDate,'첫 경매개시결정 등기'], [data.demandDeadline,'배당요구 종기'],
    [data.rules?.approval,'매각허가결정'], [data.salePaymentDate,'대금 납부'], [data.distributionDate,'배당기일'],
  ];
  for (const entry of data.rules?.arrears || []) entries.push([entry.date,'직전 보유자 체납국세 법정기일']);
  for (const c of data.creditors) for (const claim of c.claims) {
    for (const [key,label] of Object.entries({registrationDate:'등기',seizureDate:'압류·참가압류',statutoryDate:'법정기일',
      dueDate:'납부기한',collectionRequestDate:'교부청구',moveInDate:'전입신고',fixedDate:'확정일자',deliveryDate:'인도',businessApplicationDate:'사업자등록 신청'})) {
      const f = claim.facts[key];
      if (f?.value) entries.push([f.value,c.name + ' · ' + label + (f.status === 'verified' ? '' : ' (미확인)')]);
    }
    entries.push([claim.demandDate,c.name+' · 배당요구'],[claim.auctionApplicationDate,c.name+' · 경매신청']);
    for (const e of claim.events) entries.push([e.date,c.name+' · '+e.note]);
  }
  return entries.filter((e): e is string[] => !!e[0]).sort((a,b) => a[0].localeCompare(b[0]));
}

// 국세기본법 시행령 제18조 제3항. Only verified dates may contribute.
export function previousTaxLimit(data: AuctionCaseV2) {
  const rules = data.rules;
  if (!rules?.previousAcquired || !data.ownershipTransferDate) return;
  const dates = data.creditors.flatMap(c => c.claims.flatMap(k =>
    ['mortgage','jeonse'].includes(k.kind) ? [valueOf(k,'registrationDate')] : []))
    .filter(d => d && d < data.ownershipTransferDate).sort();
  const earliest = dates[0];
  if (!earliest || earliest < rules.previousAcquired) return {earliest,amount:0n};
  if (!rules.arrears?.length) return rules.previousLimit ? {earliest,amount:BigInt(rules.previousLimit)} : undefined;
  if (rules.arrears.some(r => !r.date || !r.amount || !r.source.trim())) return;
  return {earliest,amount:rules.arrears.reduce((sum,r) => sum + (r.date < earliest ? BigInt(r.amount) : 0n),0n)};
}
