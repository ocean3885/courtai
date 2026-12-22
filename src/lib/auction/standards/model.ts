// Data only. Priority, substitution and apportionment remain in the calculator.
export const categories = {
  housing: '주택 보호 기준',
  commercial: '상가 보호 기준',
  region: '지역 분류',
  nationalTax: '국세',
  localTax: '지방세',
};
export type Category = keyof typeof categories;
export type TaxKind = 'nationalTax' | 'localTax';
export type Entry = {
  kind: Category;
  key: string;
  since: string;
  until: string;
  law: string;
  threshold: string;
  limit: string;
  scope: string;
  housing: string;
  commercial: string;
  classification: 'candidate' | 'ordinary';
};
export type Catalog = { revision: number; entries: Entry[] };
export const laws = {
  housing: '주택임대차보호법 시행령 제10조·제11조',
  commercial: '상가건물 임대차보호법 시행령 제2조·제6조·제7조',
  region: '주택·상가건물 임대차보호법 시행령 지역 구분',
  nationalTax: '국세기본법 제35조',
  localTax: '지방세기본법 제71조',
};
export const firstDate = '0001-01-01'; // Baseline with no recorded commencement date
export function blankEntry(kind: Category): Entry {
  return {
    kind,
    key: '',
    since: '',
    until: '',
    law: laws[kind],
    threshold: '',
    limit: '',
    scope: '',
    housing: '',
    commercial: '',
    classification: 'ordinary',
  };
}

// 금액 단위는 만원. 계산과 저장에는 원 단위를 사용한다.
export function bands(
  kind: 'housing' | 'commercial',
  since: string,
  until: string,
  rows: [number, number, number?][],
): Entry[] {
  const won = (n: number) => String(n * 10000);
  return rows.map(([threshold, limit, scope], i) => ({
    ...blankEntry(kind),
    key: String(i + 1),
    since,
    until,
    threshold: won(threshold),
    limit: won(limit),
    scope: scope ? won(scope) : '',
  }));
}

// 법원실무제요 · 주택·상가 공통. 기타 재원을 더하고 집행비용을 뺀 단일 배당재원 기준.
export const smallTenantCap = (available: bigint) => available / 2n;
