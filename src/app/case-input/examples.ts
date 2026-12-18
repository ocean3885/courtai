import { calculateRepayment } from '@/lib/repayment-calculator';
import type { Creditor, DebtorInfo, RepaymentPlan } from './types';
import {
  SAMPLE_CREDITORS,
  SAMPLE_DEBTOR_INFO,
  SAMPLE_REPAYMENT_PLAN,
} from './sample-data';

export const caseExampleCategories = [
  '기본사건',
  '특수채권',
  '변제계획 특례',
  '종합사건',
] as const;

export type CaseExampleCategory = (typeof caseExampleCategories)[number];

export interface CaseInputSnapshot {
  title: string;
  debtorInfo: DebtorInfo;
  creditors: Creditor[];
  repaymentPlan: RepaymentPlan;
}

export interface CaseInputExample {
  id: string;
  no: string;
  category: CaseExampleCategory;
  title: string;
  summary: string;
  tip: string;
  incomeLabel: string;
  creditorSummary: string;
  difficulty: '기본' | '일반' | '복잡';
  create: () => CaseInputSnapshot;
}

export interface CaseMetricsSummary {
  totalDebt: number;
  totalPayment: number;
  monthlyActual: number;
  averageRate: number;
  creditorCount: number;
  error?: string;
}

function todaySeoul(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
}

function buildPlan(params: {
  startDate: string;
  endDate: string;
  months: number;
  incomeType: RepaymentPlan['incomeType'];
  companyName: string;
  monthlyAverageIncome: number;
  monthlyIncomeDetails?: string;
  monthlyAverageLivingCost: number;
  otherEstateClaims?: number;
  liquidationValue: number;
  seizedReservesStatus?: 'yes' | 'no';
  seizedReservesAmount?: number;
  preConfirmationFee?: number;
  postConfirmationRate: number;
  dependentsCount: number;
  standardMedianIncome: number;
  adjustedLivingCost: number;
}): RepaymentPlan {
  const monthlyAverageAvailableIncome = Math.max(
    0,
    params.monthlyAverageIncome - params.monthlyAverageLivingCost,
  );
  const monthlyTrusteeFee = Math.floor(
    monthlyAverageAvailableIncome * (params.postConfirmationRate / 100),
  );
  const otherEstateClaims = params.otherEstateClaims ?? 0;
  const monthlyActualAvailableIncome = Math.max(
    0,
    monthlyAverageAvailableIncome - monthlyTrusteeFee - otherEstateClaims,
  );
  const totalActualAvailableIncome = monthlyActualAvailableIncome * params.months;

  return {
    repaymentPeriod: {
      startDate: params.startDate,
      endDate: params.endDate,
      months: params.months,
    },
    incomeType: params.incomeType,
    companyName: params.companyName,
    ...(params.monthlyIncomeDetails ? { monthlyIncomeDetails: params.monthlyIncomeDetails } : {}),
    monthlyAverageIncome: params.monthlyAverageIncome,
    monthlyAverageLivingCost: params.monthlyAverageLivingCost,
    monthlyAverageAvailableIncome,
    monthlyTrusteeFee,
    otherEstateClaims,
    monthlyActualAvailableIncome,
    repaymentCount: params.months,
    totalActualAvailableIncome,
    liquidationValue: params.liquidationValue,
    seizedReservesStatus: params.seizedReservesStatus ?? 'no',
    seizedReservesAmount: params.seizedReservesAmount ?? 0,
    trusteeFee: {
      preConfirmation: params.preConfirmationFee ?? 150000,
      postConfirmationRate: params.postConfirmationRate,
    },
    dependentsCount: params.dependentsCount,
    standardMedianIncome: params.standardMedianIncome,
    adjustedLivingCost: params.adjustedLivingCost,
    createDate: todaySeoul(),
  };
}

function creditor(
  id: string,
  number: string,
  name: string,
  reason: string,
  principal: number,
  interest: number,
  overrides: Partial<Creditor> = {},
): Creditor {
  return {
    id,
    number,
    name,
    reason,
    address: '서울 중구 세종대로 1',
    phone: '1588-0000',
    fax: '',
    principal,
    interest,
    interestStartDate: interest > 0 ? '2025-01-01' : '',
    interestRate: interest > 0 ? '12' : '0',
    baseDate: '2024-12-31',
    isSubrogated: false,
    isPreferential: false,
    isSecured: false,
    ...overrides,
  };
}

function createWageBasic(): CaseInputSnapshot {
  return {
    title: '급여소득자 기본 (36개월)',
    debtorInfo: {
      name: '김민수',
      birthDate: '19850412',
      address: '서울 관악구 관악로 145',
      phone: '010-2345-6789',
      court: '서울회생법원',
    },
    creditors: [
      creditor('ex1-1', '1', '신한은행', '신용대출', 35000000, 820000, {
        address: '서울 중구 세종대로9길 20',
        phone: '1599-8000',
        interestRate: '7.5',
      }),
      creditor('ex1-2', '2', 'KB국민카드', '신용카드 대금', 18000000, 540000, {
        address: '서울 종로구 새문안로3길 30',
        phone: '1588-1688',
        interestRate: '16.5',
      }),
      creditor('ex1-3', '3', '카카오뱅크', '비상금·신용대출', 22000000, 410000, {
        address: '경기 성남시 분당구 분당내곡로 131',
        phone: '1599-3333',
        interestRate: '8.9',
      }),
      creditor('ex1-4', '4', '현대캐피탈', '신용대출', 15000000, 480000, {
        address: '서울 영등포구 의사당대로 3',
        phone: '1588-2114',
        interestRate: '14.2',
      }),
    ],
    repaymentPlan: buildPlan({
      startDate: '2025-03-01',
      endDate: '2028-02-01',
      months: 36,
      incomeType: 'wage',
      companyName: '(주)한빛물류',
      monthlyAverageIncome: 2800000,
      monthlyAverageLivingCost: 1435208,
      liquidationValue: 8000000,
      preConfirmationFee: 0,
      postConfirmationRate: 0,
      dependentsCount: 1,
      standardMedianIncome: 2392013,
      adjustedLivingCost: 1435208,
    }),
  };
}

function createBusinessPriority(): CaseInputSnapshot {
  return {
    title: '영업소득자 · 우선변제 포함',
    debtorInfo: {
      name: '박서연',
      birthDate: '19790925',
      address: '경기 수원시 영통구 광교중앙로 140',
      phone: '010-3456-7890',
      court: '수원회생법원',
    },
    creditors: [
      creditor('ex2-1', '1', '수원세무서장', '종합소득세·부가가치세', 4800000, 0, {
        address: '경기 수원시 팔달구 매산로 60',
        phone: '031-250-0200',
        isPreferential: true,
      }),
      creditor('ex2-2', '2', '국민건강보험공단', '지역건강보험료', 1500000, 60000, {
        address: '강원 원주시 건강로 32',
        phone: '1577-1000',
        interestRate: '5',
        isPreferential: true,
      }),
      creditor('ex2-3', '3', '중소기업은행', '사업자운전자금대출', 45000000, 1150000, {
        address: '서울 중구 을지로 79',
        phone: '1566-2566',
        interestRate: '6.8',
      }),
      creditor('ex2-4', '4', '삼성카드', '사업자카드 대금', 16000000, 490000, {
        address: '서울 중구 세종대로 67',
        phone: '1588-8700',
        interestRate: '15.8',
      }),
      creditor('ex2-5', '5', '우리금융캐피탈', '운영자금대출', 14000000, 380000, {
        address: '서울 강남구 테헤란로 301',
        phone: '1544-8600',
        interestRate: '13.5',
      }),
    ],
    repaymentPlan: buildPlan({
      startDate: '2025-04-01',
      endDate: '2028-03-01',
      months: 36,
      incomeType: 'business',
      companyName: '서연베이커리',
      monthlyAverageIncome: 3600000,
      monthlyAverageLivingCost: 2359595,
      liquidationValue: 12000000,
      preConfirmationFee: 150000,
      postConfirmationRate: 1.0,
      dependentsCount: 2,
      standardMedianIncome: 3932658,
      adjustedLivingCost: 2359595,
    }),
  };
}

function createWageAndBusiness(): CaseInputSnapshot {
  const details = JSON.stringify({
    wage: { name: '(주)서해물류', amount: 2600000 },
    business: { name: '도현스마트스토어', amount: 1100000 },
  });
  return {
    title: '급여·영업 겸업 소득자',
    debtorInfo: {
      name: '이도현',
      birthDate: '19881103',
      address: '인천 연수구 송도과학로 32',
      phone: '010-4567-8901',
      court: '인천지방법원',
    },
    creditors: [
      creditor('ex3-1', '1', '하나은행', '직장인 신용대출', 32000000, 740000, {
        address: '서울 중구 을지로 35',
        phone: '1599-1111',
        interestRate: '7.2',
      }),
      creditor('ex3-2', '2', '토스뱅크', '신용대출', 21000000, 510000, {
        address: '서울 강남구 테헤란로 131',
        phone: '1661-7654',
        interestRate: '9.4',
      }),
      creditor('ex3-3', '3', '롯데카드', '신용카드 대금', 14500000, 430000, {
        address: '서울 종로구 새문안로 76',
        phone: '1588-8100',
        interestRate: '16.9',
      }),
      creditor('ex3-4', '4', '신협중앙회', '사업자 자금대출', 18500000, 460000, {
        address: '대전 서구 한밭대로 745',
        phone: '1566-6000',
        interestRate: '8.5',
      }),
    ],
    repaymentPlan: buildPlan({
      startDate: '2025-03-01',
      endDate: '2028-02-01',
      months: 36,
      incomeType: 'wageAndBusiness',
      companyName: '(주)서해물류, 도현스마트스토어',
      monthlyIncomeDetails: details,
      monthlyAverageIncome: 3700000,
      monthlyAverageLivingCost: 2359595,
      liquidationValue: 9000000,
      preConfirmationFee: 150000,
      postConfirmationRate: 1.0,
      dependentsCount: 2,
      standardMedianIncome: 3932658,
      adjustedLivingCost: 2359595,
    }),
  };
}

function createSecuredClaims(): CaseInputSnapshot {
  return {
    title: '별제권부 채권 (주담대·차량할부)',
    debtorInfo: {
      name: '최지훈',
      birthDate: '19820718',
      address: '서울 송파구 올림픽로 300',
      phone: '010-5678-9012',
      court: '서울회생법원',
    },
    creditors: [
      creditor('ex4-1', '1', 'KB국민은행', '주택담보대출', 150000000, 2000000, {
        address: '서울 영등포구 국제금융로8길 26',
        phone: '1588-9999',
        interestRate: '4.5',
        isSecured: true,
        securedData: {
          currentAmount: 152000000,
          expectedRepaymentAmount: 140000000,
          unrepayableAmount: 40000000,
          securedRehabilitationAmount: 140000000,
          maxAmount: 180000000,
          collateralObject: '서울 송파구 올림픽로 300 아파트 102동 803호',
          securedRightDetails: '근저당권설정 등기 접수 2021. 3. 15. 제4821호',
          expectedLiquidationValue: '200000000 * 0.7',
        },
      }),
      creditor('ex4-2', '2', '현대캐피탈', '차량할부금', 22000000, 400000, {
        address: '서울 영등포구 의사당대로 3',
        phone: '1588-2114',
        interestRate: '5.2',
        isSecured: true,
        securedData: {
          currentAmount: 22400000,
          expectedRepaymentAmount: 15000000,
          unrepayableAmount: 7400000,
          securedRehabilitationAmount: 15000000,
          maxAmount: 0,
          collateralObject: '2022년식 쏘렌토 (34나 5678)',
          securedRightDetails: '자동차 저당권 설정 (채권가액 2,200만 원)',
          expectedLiquidationValue: '18000000',
        },
      }),
      creditor('ex4-3', '3', '우리은행', '신용대출', 34000000, 780000, {
        address: '서울 중구 소공로 51',
        phone: '1599-5000',
        interestRate: '7.9',
      }),
      creditor('ex4-4', '4', '신한카드', '신용카드 대금', 18000000, 520000, {
        address: '서울 중구 을지로 100',
        phone: '1544-7000',
        interestRate: '15.9',
      }),
    ],
    repaymentPlan: buildPlan({
      startDate: '2025-03-01',
      endDate: '2028-02-01',
      months: 36,
      incomeType: 'wage',
      companyName: '(주)청명건설',
      monthlyAverageIncome: 4300000,
      monthlyAverageLivingCost: 3015212,
      liquidationValue: 15000000,
      preConfirmationFee: 150000,
      postConfirmationRate: 1.0,
      dependentsCount: 3,
      standardMedianIncome: 5025353,
      adjustedLivingCost: 3015212,
    }),
  };
}

function createSubrogatedMulti(): CaseInputSnapshot {
  return {
    title: '대위변제 (단독·다수 대위변제자)',
    debtorInfo: {
      name: '정유진',
      birthDate: '19860309',
      address: '부산 해운대구 센텀중앙로 78',
      phone: '010-6789-0123',
      court: '부산회생법원',
    },
    creditors: [
      creditor('ex5-1', '1', '우리은행', '보증부 대출금', 12000000, 320000, {
        address: '서울 중구 소공로 51',
        phone: '1599-5000',
        interestRate: '6.5',
        isSubrogated: true,
        subrogatedList: [
          {
            id: 'ex5-1-sub-1',
            number: '1-1',
            name: '서울보증보험',
            reason: '구상금 (일부 대위변제)',
            address: '서울 종로구 김상옥로 29',
            phone: '1670-7000',
            fax: '',
            principal: 18000000,
            damages: 450000,
            interest: 620000,
            interestStartDate: '2025-01-01',
            interestRate: '12',
            baseDate: '2024-12-31',
          },
          {
            id: 'ex5-1-sub-2',
            number: '1-2',
            name: '부산신용보증재단',
            reason: '구상금 (일부 대위변제)',
            address: '부산 연제구 중앙대로 1090',
            phone: '051-860-6600',
            fax: '',
            principal: 10000000,
            damages: 180000,
            interest: 290000,
            interestStartDate: '2025-01-01',
            interestRate: '10',
            baseDate: '2024-12-31',
          },
        ],
      }),
      creditor('ex5-2', '2', '중소기업은행', '창업자금대출', 8000000, 210000, {
        address: '서울 중구 을지로 79',
        phone: '1566-2566',
        interestRate: '5.8',
        isSubrogated: true,
        subrogatedList: [
          {
            id: 'ex5-2-sub-1',
            number: '2-1',
            name: '기술보증기금',
            reason: '구상금',
            address: '부산 남구 문현금융로 33',
            phone: '1544-1120',
            fax: '',
            principal: 15000000,
            damages: 0,
            interest: 380000,
            interestStartDate: '2025-01-01',
            interestRate: '10',
            baseDate: '2024-12-31',
          },
        ],
      }),
      creditor('ex5-3', '3', '삼성카드', '신용카드 대금', 14000000, 420000, {
        address: '서울 중구 세종대로 67',
        phone: '1588-8700',
        interestRate: '15.5',
      }),
      creditor('ex5-4', '4', 'KB국민카드', '카드론', 11000000, 310000, {
        address: '서울 종로구 새문안로3길 30',
        phone: '1588-1688',
        interestRate: '14.8',
      }),
    ],
    repaymentPlan: buildPlan({
      startDate: '2025-03-01',
      endDate: '2028-02-01',
      months: 36,
      incomeType: 'wage',
      companyName: '(주)동백유통',
      monthlyAverageIncome: 3100000,
      monthlyAverageLivingCost: 1435208,
      liquidationValue: 5000000,
      preConfirmationFee: 150000,
      postConfirmationRate: 1.0,
      dependentsCount: 1,
      standardMedianIncome: 2392013,
      adjustedLivingCost: 1435208,
    }),
  };
}

function createSeizedReserves(): CaseInputSnapshot {
  return {
    title: '압류적립금 포함 (1회차 반영)',
    debtorInfo: {
      name: '강태호',
      birthDate: '19811220',
      address: '대구 수성구 달구벌대로 2450',
      phone: '010-7890-1234',
      court: '대구지방법원',
    },
    creditors: [
      creditor('ex6-1', '1', '수성세무서장', '종합소득세', 2500000, 0, {
        address: '대구 수성구 달구벌대로 2345',
        phone: '053-760-0200',
        isPreferential: true,
      }),
      creditor('ex6-2', '2', 'NH농협은행', '신용대출', 38000000, 960000, {
        address: '서울 중구 통일로 120',
        phone: '1661-3000',
        interestRate: '7.6',
      }),
      creditor('ex6-3', '3', '신한은행', '마이너스통장', 24000000, 610000, {
        address: '서울 중구 세종대로9길 20',
        phone: '1599-8000',
        interestRate: '8.2',
      }),
      creditor('ex6-4', '4', '현대카드', '신용카드 대금', 15000000, 440000, {
        address: '서울 영등포구 의사당대로 3',
        phone: '1577-6000',
        interestRate: '16.2',
      }),
      creditor('ex6-5', '5', 'OK저축은행', '신용대출', 12000000, 520000, {
        address: '서울 중구 세종대로 39',
        phone: '1599-7777',
        interestRate: '18.5',
      }),
    ],
    repaymentPlan: buildPlan({
      startDate: '2025-03-01',
      endDate: '2028-02-01',
      months: 36,
      incomeType: 'wage',
      companyName: '(주)영남정밀',
      monthlyAverageIncome: 3200000,
      monthlyAverageLivingCost: 1435208,
      liquidationValue: 10000000,
      seizedReservesStatus: 'yes',
      seizedReservesAmount: 6000000,
      preConfirmationFee: 150000,
      postConfirmationRate: 1.0,
      dependentsCount: 1,
      standardMedianIncome: 2392013,
      adjustedLivingCost: 1435208,
    }),
  };
}

function createComprehensive(): CaseInputSnapshot {
  const creditors: Creditor[] = structuredClone(SAMPLE_CREDITORS).map(c => {
    if (c.isSubrogated && c.subrogationData && (!c.subrogatedList || c.subrogatedList.length === 0)) {
      const { subrogationData, ...rest } = c;
      return {
        ...rest,
        subrogatedList: [subrogationData],
      };
    }
    return c;
  });

  return {
    title: '종합 실무 사례 (우선·대위·별제권 혼합)',
    debtorInfo: structuredClone(SAMPLE_DEBTOR_INFO),
    creditors,
    repaymentPlan: {
      ...structuredClone(SAMPLE_REPAYMENT_PLAN),
      createDate: todaySeoul(),
    },
  };
}

function item(
  id: string,
  category: CaseExampleCategory,
  title: string,
  summary: string,
  tip: string,
  incomeLabel: string,
  creditorSummary: string,
  difficulty: CaseInputExample['difficulty'],
  create: () => CaseInputSnapshot,
): Omit<CaseInputExample, 'no'> {
  return { id, category, title, summary, tip, incomeLabel, creditorSummary, difficulty, create };
}

export const caseExamples: CaseInputExample[] = [
  item(
    'wage-basic',
    '기본사건',
    '급여소득자 기본 (36개월)',
    '일반 무담보 채권자 4명 · 1인 가구 생계비 · 회생위원 보수 없음',
    '가장 표준적인 급여소득자 사례입니다. 채무자·채권자·변제계획 3단계를 순서대로 살펴본 뒤 문서 미리보기를 눌러보세요.',
    '급여소득',
    '4명',
    '기본',
    createWageBasic,
  ),
  item(
    'business-priority',
    '기본사건',
    '영업소득자 · 우선변제 포함',
    '종합소득세·건강보험료 우선변제 2건 선배분 + 일반채권 3건 안분',
    '채권자 탭에서 1·2번의 [우선변제] 체크를 확인하세요. 초반 회차에 우선변제 채권이 전액 변제된 뒤 일반 채권자 안분이 시작됩니다.',
    '영업소득',
    '5명 (우선 2)',
    '기본',
    createBusinessPriority,
  ),
  item(
    'wage-and-business',
    '기본사건',
    '급여·영업 겸업 소득자',
    '급여소득(260만) + 영업소득(110만) 합산 · 겸업 상세 입력 모달',
    '변제계획 탭에서 수입형태가 [급여및운영]으로 설정되어 있습니다. 근무(운영)업체명이나 월평균수입을 클릭하면 상세 소득 모달이 열립니다.',
    '급여·영업',
    '4명',
    '일반',
    createWageAndBusiness,
  ),
  item(
    'secured-claims',
    '특수채권',
    '별제권부 채권 (주담대·차량할부)',
    '근저당권(채권최고액 1.8억)·차량저당권 별제권 2건 + 일반채권 2건',
    '채권자 1·2번의 [별제권부] 펼침 영역을 확인하세요. 채권최고액·변제예상액을 바꾸면 담보부회생채권액과 변제불능액이 자동 계산됩니다.',
    '급여소득',
    '4명 (별제 2)',
    '일반',
    createSecuredClaims,
  ),
  item(
    'subrogated-multi',
    '특수채권',
    '대위변제 (단독·다수 대위변제자)',
    '원채권자 1명에 복수 보증기관(1-1, 1-2) + 단독 대위변제(2-1)',
    '채권자 1번에 2명(1-1, 1-2), 2번에 1명(2-1)의 대위변제자가 연결되어 있습니다. 대위변제 추가·삭제 시 번호가 자동 재정렬됩니다.',
    '급여소득',
    '4명 (대위 3)',
    '일반',
    createSubrogatedMulti,
  ),
  item(
    'seized-reserves',
    '변제계획 특례',
    '압류적립금 포함 (1회차 반영)',
    '압류적립금 600만 원을 1회차에 일시 변제 후 잔여 35회차 배분',
    '변제계획 탭의 [압류적립금: 있음 / 6,000,000원] 설정을 확인하세요. 미리보기 변제계획안에서 1회차와 2~36회차 배분액 차이를 비교할 수 있습니다.',
    '급여소득',
    '5명 (우선 1)',
    '일반',
    createSeizedReserves,
  ),
  item(
    'comprehensive',
    '종합사건',
    '종합 실무 사례 (우선·대위·별제권 혼합)',
    '채권자 14명 · 우선변제 2 · 대위변제 1 · 별제권 2 · 일반 9 혼합',
    '실제 개인회생 사건처럼 우선변제·대위변제·별제권부 채권이 모두 섞인 종합 사례입니다. 문서 미리보기에서 채권자목록과 변제계획안 구성을 확인하세요.',
    '급여소득',
    '14명 (복합)',
    '복잡',
    createComprehensive,
  ),
].map((entry, index) => ({
  ...entry,
  no: String(index + 1).padStart(2, '0'),
}));

const normalize = (value: string) => value.toLowerCase().replace(/[\s·,.()]/g, '');

export function searchCaseExamples(query: string, category = '전체'): CaseInputExample[] {
  const keyword = normalize(query);
  return caseExamples.filter(
    row =>
      (category === '전체' || row.category === category) &&
      normalize([row.no, row.category, row.title, row.summary, row.tip, row.incomeLabel, row.creditorSummary].join(' ')).includes(keyword),
  );
}

export function summarizeCaseMetrics(
  creditors: Creditor[],
  repaymentPlan: RepaymentPlan,
): CaseMetricsSummary {
  try {
    const { creditorTotals } = calculateRepayment(creditors, repaymentPlan);
    const totalDebt = creditorTotals.reduce((sum, row) => sum + row.totalDebt, 0);
    const totalPayment = creditorTotals.reduce((sum, row) => sum + row.totalPayment, 0);
    const averageRate = totalDebt > 0 ? (totalPayment / totalDebt) * 100 : 0;
    return {
      totalDebt,
      totalPayment,
      monthlyActual: repaymentPlan.monthlyActualAvailableIncome,
      averageRate,
      creditorCount: creditorTotals.length,
    };
  } catch (error) {
    return {
      totalDebt: 0,
      totalPayment: 0,
      monthlyActual: repaymentPlan.monthlyActualAvailableIncome,
      averageRate: 0,
      creditorCount: creditors.length,
      error: error instanceof Error ? error.message : '변제계획 입력값을 확인하세요.',
    };
  }
}

export function findCaseExamplePlaceholderWarnings(
  example: CaseInputExample,
  current: { title: string; debtorInfo: DebtorInfo; creditors: Creditor[] },
): string[] {
  const sample = example.create();
  const warnings: string[] = [];

  if (
    current.debtorInfo.name.trim() === sample.debtorInfo.name.trim() &&
    current.debtorInfo.birthDate.trim() === sample.debtorInfo.birthDate.trim()
  ) {
    warnings.push(`채무자 정보(${sample.debtorInfo.name})`);
  }

  const sampleCreditorKeys = sample.creditors.map(c => `${c.name.trim()}:${c.principal}`);
  const currentCreditorKeys = current.creditors.map(c => `${c.name.trim()}:${c.principal}`);
  if (
    sampleCreditorKeys.length > 0 &&
    sampleCreditorKeys.length === currentCreditorKeys.length &&
    sampleCreditorKeys.every((key, idx) => key === currentCreditorKeys[idx])
  ) {
    warnings.push('채권자 목록(예시 원본과 동일)');
  }

  return warnings;
}
