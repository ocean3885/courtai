import { blankEntry, firstDate, type Entry, type TaxKind } from './model';

// 매각허가결정일 기준. 세목 자체의 시행일과 구분한다.
export const substitutionFrom = { nationalTax: '2023-04-01', localTax: '2023-05-04' };
export const taxGroups = {
  nationalTax: {
    candidates: ['상속세', '증여세', '종합부동산세'],
    ordinary: ['소득세', '종합소득세', '양도소득세', '근로소득세', '법인세', '부가가치세'],
    pending: [],
    general: '일반 국세',
  },
  localTax: {
    candidates: ['재산세', '지역자원시설세(소방분)', '지방교육세(재산세분)'],
    ordinary: ['취득세', '지방소득세', '주민세'],
    pending: [
      '등록면허세',
      '지방소비세',
      '지역자원시설세(특정자원분)',
      '지역자원시설세(특정시설분)',
      '지방교육세(취득세분)',
      '지방교육세(등록면허세분)',
      '지방교육세(자동차세분)',
      '지방교육세(기타분)',
    ],
    general: '일반 지방세',
  },
};
// 기존 T1/T2 자료의 추가 세목은 근거와 적용일 확인 전까지 제외한다.
export function taxEntries(kind: TaxKind): Entry[] {
  const { candidates, ordinary, general } = taxGroups[kind];
  return [...candidates, ...ordinary, general].map((key) => ({
    ...blankEntry(kind),
    key,
    since: firstDate,
    classification: candidates.includes(key) ? 'candidate' : 'ordinary',
  }));
}
