import type { LitigationCostCaseData } from '@/lib/litigation-cost-validation';
import { advanced, appeal, basic, counter, multiple } from './exampleCases';
import { partialCounterCase } from './partialCounterExample';

export const categories = ['단독 1심', '다수당사자', '본소·반소', '상소심'] as const;
type Category = typeof categories[number];
export type ExampleDifficulty = '기초' | '실무' | '심화';
export const difficulties: readonly ExampleDifficulty[] = ['기초', '실무', '심화'];
export type CaseExample = {
  id: string;
  no: string;
  category: Category;
  title: string;
  order: string;
  tip: string;
  level: string;
  sides: string;
  difficulty: ExampleDifficulty;
  original: number;
  create: () => LitigationCostCaseData;
};

function item(id: string, category: Category, title: string, order: string, tip: string,
  original: number, create: CaseExample['create'], difficulty: ExampleDifficulty, sides = '1 / 1', level = '1심') {
  return { id, category, title, order, tip, original, create, sides, level, difficulty };
}

const [base, multi, claims, upper] = categories;
const defendantPays = '소송비용은 피고가 부담한다.';
const ratio = '소송비용 중 30%는 원고가, 나머지는 피고가 부담한다.';

// The original totals are fixed reference values, independent of edits in the practice tab.
export const examples: CaseExample[] = [
  item('basic-win', base, '원고 전부승소', defendantPays,
    '원고 가가 신청인입니다. 송달료에서 환급액을 뺀 뒤 변호사보수와 신청비용을 더합니다.', 1841000, () => basic('win'), '기초'),
  item('basic-loss', base, '원고 전부패소 · 피고 신청', '소송비용은 원고가 부담한다.',
    '승소한 피고 가가 신청인입니다. 당사자 탭에서 신청인과 원고의 지위가 다른 점을 확인하세요.', 1841000, () => basic('loss'), '기초'),
  item('basic-ratio', base, '원고 일부승소 · 비율 분담', ratio,
    '원고의 부담 비율은 3/10입니다. 원고가 지출한 인정 비용 중 피고가 부담할 70%를 확인하세요.', 1288700, () => basic('ratio'), '기초'),
  item('small-claim', base, '소액사건 · 변호사보수 한도', defendantPays,
    '소가 200만 원 사건입니다. 지급한 보수 180만 원 중 계산서에 산입되는 금액을 확인하세요.', 341000, () => basic('small'), '기초'),
  item('offset', base, '쌍방 변호사 선임 · 상계', ratio,
    '원고와 피고가 모두 보수를 지출했습니다. 양방향 부담액을 계산하고 상계한 뒤 신청비용을 반영합니다.', 988700, () => basic('offset'), '실무'),
  item('co-defendants', multi, '공동피고 균등 부담', '소송비용은 피고들이 균등하게 부담한다.',
    '원고 한 명의 변호사보수 180만 원을 피고 세 명에게 균등 배분합니다. 각 피고의 지급액을 비교하세요.', 1800000, () => multiple('equal'), '기초', '1 / 3'),
  item('proportional', multi, '공동원고 · 소가 비율 안분', defendantPays,
    '가와 나가 함께 보수를 지급했습니다. 각 소가 1천만 원과 2천만 원에 따라 1대 2로 나눕니다.', 1800000, () => multiple('ratio'), '실무', '2 / 1'),
  item('matrix', multi, '다수 원고·피고 · 청구 관계별 배분', '소송비용은 각 청구의 상대 피고가 부담한다.',
    '가는 A에게만, 나는 A와 B에게 각각 청구했습니다. 상세표에서 가와 B 사이의 빈칸과 실제 지급 관계를 비교하세요.', 1800000, () => multiple('matrix'), '심화', '2 / 2'),
  item('non-applicant', multi, '공동원고 중 일부만 신청', defendantPays,
    '공동원고 나를 신청외 당사자로 둡니다. 공동보수를 안분한 후 신청인 가에게 귀속되는 부분만 확인하세요.', 600000, () => multiple('outside'), '실무', '2 / 1'),
  item('counter-sum', claims, '본소·반소 소가 합산', '본소와 반소의 소송비용은 피고가 부담한다.',
    '본소 3천만 원과 반소 1천만 원을 합산하는 사례입니다. 적용 소가 4천만 원의 보수 한도를 확인하세요.', 3600000, () => counter('sum'), '실무'),
  item('counter-absorb', claims, '본소·반소 소가 흡수', '본소와 반소의 소송비용은 피고가 부담한다.',
    '본소와 반소의 경제적 이익이 겹친다고 가정합니다. 큰 소가 3천만 원으로 계산해 합산 사례와 비교하세요.', 2800000, () => counter('absorb'), '실무'),
  item('counter-separate', claims, '본소는 원고, 반소는 피고 부담', '소송비용 중 본소에 대한 부분은 원고가, 반소에 대한 부분은 피고가 부담한다.',
    '원고가 지출한 공통 보수는 본소와 반소의 소가 비율로 나눕니다. 반소분과 피고가 낸 본소 송달료의 상계 내역을 확인하세요.', 460000, () => counter('separate'), '심화'),
  item('counter-ratio', claims, '본소·반소 부담비율 상이', '본소 비용의 30%와 반소 비용의 60%는 원고가, 나머지는 피고가 부담한다.',
    '원고와 피고의 지위는 본소 기준입니다. 두 주문을 분리해 각각 3/10과 6/10을 적용합니다.', 1238000, () => counter('ratio'), '심화'),
  item('partial-counter', claims, '일부반소 및 공동청구', '소송총비용 중 가·나 관련 부분의 30%는 가·나가, 나머지는 피고들이 부담하고 다·라 관련 부분은 피고들이 부담한다.',
    '가·나·다·라가 A·B에게 공동으로 지급할 것을 청구하고 A만 가·나에게 반소를 제기했습니다. 항소심의 세 주문과 당사자별 상환액(다·라 묶음 6항목, 총 8건 관계)을 확인하세요.', 15245400, partialCounterCase, '심화', '4 / 2', '1~2심'),
  item('single-appeal', upper, '원고만 항소', '제1심 소송비용은 원고와 피고가 절반씩, 항소비용은 피고가 부담한다.',
    '원고가 1,500만 원 부분에 불복했습니다. 항소심의 불복금액과 원고 측 인지대 납부액을 확인하세요.', 2508700, () => appeal('single'), '실무', '1 / 1', '1~2심'),
  item('both-appeal', upper, '쌍방 항소', '제1심 소송비용과 항소비용은 원고와 피고가 절반씩 부담한다.',
    '원고와 피고가 각각 1,500만 원 부분에 불복했습니다. 양측의 인지대는 별도로 입력합니다.', 1800000, () => appeal('both'), '실무', '1 / 1', '1~2심'),
  item('partial-appeal', upper, '일부 항소 및 분리확정', '제1심 소송비용은 피고들이 균분하고 항소비용은 피고 A가 부담한다.',
    '피고 A만 항소했습니다. 피고 B는 1심에만 참여하며 항소심 비용을 부담하지 않습니다.', 3300000, () => appeal('partial'), '심화', '1 / 2', '1~2심'),
  item('new-counter', upper, '항소심 신규 반소', '제1심 소송비용과 항소심의 본소·반소 비용은 피고가 부담한다.',
    '피고가 항소심에서 처음 반소를 제기했습니다. 본소 불복금액과 신규 반소 소가, 두 인지대를 구분하세요.', 3600000, () => appeal('new'), '심화', '1 / 1', '1~2심'),
  item('total-appeal', upper, '항소심 소송총비용', '소송총비용 중 20%는 원고가, 나머지는 피고가 부담한다.',
    '항소심 주문을 1심 비용에도 적용합니다. 1심에 중복 주문을 입력하지 않고 계산 결과에서 적용 범위를 확인하세요.', 2618260, () => appeal('total'), '실무', '1 / 1', '1~2심'),
  item('cassation', upper, '상고심까지 진행된 사건', '소송총비용 중 40%는 원고가, 나머지는 피고가 부담한다.',
    '피고가 항소와 상고를 했습니다. 상고심 소송총비용 주문이 세 심급의 비용에 모두 적용됩니다.', 2778520, () => appeal('final'), '실무', '1 / 1', '1~3심'),
  item('after-appeal', upper, '1심 각자 부담 · 항소 이후 총비용', '제1심 비용은 각자 부담하고 항소 이후 총비용 중 40%는 원고가, 나머지는 피고가 부담한다.',
    '상고심 주문의 적용 범위가 항소심과 상고심으로 한정됩니다. 1심 각자 부담 주문이 유지되는지 확인하세요.', 1698520, () => appeal('later'), '실무', '1 / 1', '1~3심'),
  item('fee-reduction', base, '청구감축·변호사보수 재량감액', defendantPays,
    '소가 1억 원에서 5천만 원으로 감축된 뒤 보수 한도에 재량감액 1/2을 적용했습니다. 송달료 세부내역과 사용자 주석을 함께 확인하세요.', 1552900, () => advanced('reduction'), '실무'),
  item('claim-expansion', upper, '항소심 청구취지 확장', '제1심 소송비용과 항소비용은 피고가 부담한다.',
    '원고가 항소심에서 청구액을 3천만 원에서 5천만 원으로 확장했습니다. 확장분 인지대와 보수 한도 반영 내역을 확인하세요.', 4421500, () => advanced('expansion'), '실무', '1 / 1', '1~2심'),
  item('each-appeal-burden', upper, '각자의 항소로 인한 비용 부담', '항소비용 중 원고의 항소로 인한 부분은 원고가, 피고의 항소로 인한 부분은 피고가 각 부담한다.',
    '쌍방 항소 특칙으로 인지대는 본인 부담, 변호사보수는 상대방 불복비율, 송달료는 1/2씩 나누어 계산합니다.', 2080000, () => advanced('each-appeal'), '실무', '1 / 1', '1~2심'),
  item('multi-defendant-split', multi, '공동피고 소가 상이 · 분리 주문 · 일부 공동선임 상계',
    '소송비용 중 원고와 피고 A 사이에 생긴 부분은 피고 A가, 피고 B 사이에 생긴 부분은 원고 40%·피고 B 60%로 분담하고, 피고 C 사이에 생긴 부분은 원고가 부담한다.',
    '피고별 청구액(3:2:1)에 따라 원고 비용을 안분하고, 전부승소한 피고 C는 피신청인측 신청외로 제외합니다. 피고 B·C 공동보수 중 B 몫과 원고 비용의 상계 및 A·B별 신청비용 차등 배분을 확인하세요.',
    2542770, () => multiple('split'), '심화', '1 / 3'),
].map((row, index) => ({ ...row, no: String(index + 1).padStart(2, '0') }));

const normalize = (text: string) => text.toLowerCase().replace(/[\s·,.]/g, '');
export function searchExamples(query: string, category = '전체', difficulty: ExampleDifficulty | '전체' = '전체') {
  const keyword = normalize(query);
  return examples.filter(row => (category === '전체' || row.category === category) &&
    (difficulty === '전체' || row.difficulty === difficulty) &&
    normalize([row.no, row.title, row.order, row.tip, row.level, row.category, row.difficulty].join(' ')).includes(keyword));
}
