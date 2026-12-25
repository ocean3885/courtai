import { isApplication } from './participation';
import type { AuctionCaseV2, AuctionClaimV2 } from '../auction-distribution-v2';

export const ruleVersion = '배당 길라잡이 2026 · 2.0';
export const exampleNames = {
  101: '근저당권 순위배당', 102: '일반채권 안분배당', 103: '채권최고액 제한',
  104: '집행비용과 잉여금', 105: '주택임차인의 우선변제',
  108: '복수 소액임차인과 1/2 한도', 109: '상가 환산보증금', 110: '전세권과 근저당권',
  111: '임금·퇴직급여의 우선순위', 112: '가압류채권의 공탁',
  119: '증액 보증금의 순위', 120: '동일자 등기와 산정 보류',
  121: '담보가등기와 근저당권', 122: '임차권등기명령의 당연배당', 123: '근저당권부 질권·일부대위',
  124: '일반 저당권 미등기 이자 제외', 125: '배당표 각주·잉여금 가압류 통지',
  126: '한정상속인 복수 잉여금 분배', 127: '동일 채권자 복수 근저당 개별 열',
  128: '개별매각 · 물건별 근저당과 당해세 안분',
  129: '형식적 경매 · 가압류 공탁과 신청인 잉여금',
  130: '일괄매각 · 물상보증인 공동저당 우선 충당',
  131: '일괄매각 · 복수 당해세와 공통 일반채권',
  1: '복합 채권의 배당순위', 2: '조세 간 압류선착 조정', 3: '소액임차인과 선행 가압류', 4: '당해세 대신 변제',
  5: '공과금과 순환배당', 6: '선행 가압류와 흡수배당', '6b': '선행·후행 가압류와 조세 안분', 7: '소유권 이전과 임금 대위',
};
export type Example = keyof typeof exampleNames;
export type LessonCategory = '기초' | '권리별' | '심화' | '배당표 실무' | '다물건 배당';
export const lessonCategories: readonly { key: LessonCategory; subtitle: string }[] = [
  { key: '기초', subtitle: '배당 원리' },
  { key: '권리별', subtitle: '주요 권리 배당' },
  { key: '심화', subtitle: '경합과 배당 조정' },
  { key: '배당표 실무', subtitle: '보류 · 각주 · 잉여금' },
  { key: '다물건 배당', subtitle: '매각물건별 · 공동저당' },
];
// Display order and category are independent of the IDs in saved cases.
export const lessonCatalog: readonly { id: Example; category: LessonCategory }[] = [
  { id: 101, category: '기초' },
  { id: 102, category: '기초' },
  { id: 103, category: '기초' },
  { id: 104, category: '기초' },
  { id: 105, category: '기초' },
  { id: 1, category: '권리별' },
  { id: 3, category: '권리별' },
  { id: 108, category: '권리별' },
  { id: 109, category: '권리별' },
  { id: 110, category: '권리별' },
  { id: 111, category: '권리별' },
  { id: 112, category: '권리별' },
  { id: 121, category: '권리별' },
  { id: 122, category: '권리별' },
  { id: 124, category: '권리별' },
  { id: 2, category: '심화' },
  { id: 6, category: '심화' },
  { id: '6b', category: '심화' },
  { id: 4, category: '심화' },
  { id: 5, category: '심화' },
  { id: 7, category: '심화' },
  { id: 119, category: '심화' },
  { id: 123, category: '심화' },
  { id: 120, category: '배당표 실무' },
  { id: 125, category: '배당표 실무' },
  { id: 126, category: '배당표 실무' },
  { id: 127, category: '배당표 실무' },
  { id: 128, category: '다물건 배당' },
  { id: 129, category: '다물건 배당' },
  { id: 130, category: '다물건 배당' },
  { id: 131, category: '다물건 배당' },
];
export const lessonOrder: Example[] = lessonCatalog.map((entry) => entry.id);
export function lessonNumber(id: Example) {
  return String(lessonOrder.indexOf(id) + 1).padStart(2, '0');
}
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
      dueDate:'납부기한',collectionRequestDate:'교부청구',reportDate:'채권신고',subrogatedDate:'대위변제',moveInDate:'전입신고',fixedDate:'확정일자',deliveryDate:'인도',businessApplicationDate:'사업자등록 신청',leaseRegistrationDate:'임차권등기'})) {
      const f = claim.facts[key];
      if (!f?.value) continue;
      let receiptSuffix = '';
      if (key === 'registrationDate') {
        const receipt = claim.facts.registrationReceipt;
        const val = receipt?.status === 'verified' ? receipt.value.trim() : '';
        if (val) receiptSuffix = /^\d+$/.test(val) ? ' (제' + val + '호)' : ' (' + val + ')';
      }
      entries.push([f.value, c.name + ' · ' + label + receiptSuffix + (f.status === 'verified' ? '' : ' (미확인)')]);
    }
    entries.push([claim.demandDate,c.name+' · 배당요구']);
    if (isApplication(claim)) entries.push([claim.auctionApplicationDate,c.name+' · 경매신청']);
    for (const e of claim.events) entries.push([e.date,c.name+' · '+e.note]);
  }
  return entries.filter((e): e is string[] => !!e[0]).sort((a,b) => a[0].localeCompare(b[0]));
}

// 국세기본법 시행령 제18조 제3항. Only verified dates may contribute.
export function previousTaxLimit(data: AuctionCaseV2) {
  const rules = data.rules;
  if (!rules?.previousAcquired || !data.ownershipTransferDate) return;
  const dates = data.creditors.flatMap(c => c.claims.flatMap(k =>
    ['mortgage','jeonse','securityRegistration'].includes(k.kind) ? [valueOf(k,'registrationDate')] : []))
    .filter(d => d && d < data.ownershipTransferDate).sort();
  const earliest = dates[0];
  if (!earliest || earliest < rules.previousAcquired) return {earliest,amount:0n};
  if (!rules.arrears?.length) return rules.previousLimit ? {earliest,amount:BigInt(rules.previousLimit)} : undefined;
  if (rules.arrears.some(r => !r.date || !r.amount || !r.source.trim())) return;
  return {earliest,amount:rules.arrears.reduce((sum,r) => sum + (r.date < earliest ? BigInt(r.amount) : 0n),0n)};
}
