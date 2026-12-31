const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-ts.cjs')();

const {
  isValidBirthDate,
  formatBirthDateDisplay,
  normalizeInterestRateInput,
  applyCreditorFieldUpdate,
  removeSubrogatedFromCreditor,
} = load('src/app/case-input/utils.ts');
const { DebtorInfoForm } = load('src/app/case-input/components/DebtorInfoForm.tsx');
const { CreditorInfoForm } = load('src/app/case-input/components/CreditorInfoForm.tsx');
const { WageBusinessModal } = load('src/app/case-input/components/WageBusinessModal.tsx');
const { PlanInfoForm } = load('src/app/case-input/components/PlanInfoForm.tsx');
const { DocumentViewer } = load('src/components/ui/DocumentViewer.tsx');

function makeCreditor(overrides = {}) {
  return {
    id: 'c1',
    number: '1',
    name: '테스트채권자',
    reason: '',
    address: '',
    phone: '',
    fax: '',
    principal: 1000000,
    interest: 250000,
    interestStartDate: '',
    interestRate: '약정',
    baseDate: '2026-01-01',
    isSubrogated: false,
    isSecured: false,
    isPreferential: false,
    ...overrides,
  };
}

function makeSubrogated(id, number, name = '대위변제자') {
  return {
    id,
    number,
    name,
    reason: '',
    address: '',
    phone: '',
    fax: '',
    principal: 100000,
    damages: 0,
    interest: 0,
    interestStartDate: '',
    interestRate: '약정',
    baseDate: '2026-01-01',
  };
}

test('isValidBirthDate & formatBirthDateDisplay: 유효 날짜·윤년·형식 오류 판별', () => {
  assert.equal(isValidBirthDate('19820105'), true);
  assert.equal(isValidBirthDate('20000229'), true);
  assert.equal(isValidBirthDate('19990229'), false);
  assert.equal(isValidBirthDate('19900230'), false);
  assert.equal(isValidBirthDate('1982010'), false);
  assert.equal(isValidBirthDate('19821301'), false);
  assert.equal(formatBirthDateDisplay('19820105'), '1982.01.05');
  assert.equal(formatBirthDateDisplay('19900230'), '');
});

test('normalizeInterestRateInput: 약정/연체 상태에서 숫자 즉시 전환 및 범위 제한', () => {
  assert.equal(normalizeInterestRateInput('약정', '약정5'), '5');
  assert.equal(normalizeInterestRateInput('약정', '5약정'), '5');
  assert.equal(normalizeInterestRateInput('연체', '연'), '');
  assert.equal(normalizeInterestRateInput('약정', '약정12.34'), '12.34');
  assert.equal(normalizeInterestRateInput('약정', '약정100'), null);
  assert.equal(normalizeInterestRateInput('12', '12.5'), '12.5');
  assert.equal(normalizeInterestRateInput('12', '123'), null);
  assert.equal(normalizeInterestRateInput('12', ''), '');
});

test('applyCreditorFieldUpdate: 별제권/우선권 상호배타·부속서류 1 자동추가·채권현재액 초기화', () => {
  const base = makeCreditor({ isPreferential: true, attachmentTypes: ['2'] });
  const secured = applyCreditorFieldUpdate(base, 'isSecured', true);
  assert.equal(secured.isSecured, true);
  assert.equal(secured.isPreferential, false);
  assert.deepEqual(secured.attachmentTypes, ['2', '1']);
  assert.ok(secured.securedData);
  assert.equal(secured.securedData.currentAmount, 1250000);
  assert.equal(secured.securedData.unrepayableAmount, 1250000);

  const preferential = applyCreditorFieldUpdate(secured, 'isPreferential', true);
  assert.equal(preferential.isPreferential, true);
  assert.equal(preferential.isSecured, false);
});

test('applyCreditorFieldUpdate: 원채권자 번호 변경 시 대위변제자 번호 동기화', () => {
  const base = makeCreditor({
    number: '1',
    isSubrogated: true,
    subrogatedList: [makeSubrogated('s1', '1-1'), makeSubrogated('s2', '1-2')],
  });
  const renamed = applyCreditorFieldUpdate(base, 'number', '5');
  assert.deepEqual(renamed.subrogatedList.map((s) => s.number), ['5-1', '5-2']);

  const legacy = makeCreditor({
    number: '2',
    isSubrogated: true,
    subrogationData: makeSubrogated('ls1', '2-1'),
  });
  const legacyRenamed = applyCreditorFieldUpdate(legacy, 'number', '7');
  assert.equal(legacyRenamed.subrogationData.number, '7-1');
});

test('removeSubrogatedFromCreditor: 중간 삭제 재정렬, 마지막 삭제 해제, 레거시 삭제', () => {
  const multi = makeCreditor({
    number: '3',
    isSubrogated: true,
    subrogatedList: [
      makeSubrogated('s1', '3-1'),
      makeSubrogated('s2', '3-2'),
      makeSubrogated('s3', '3-3'),
    ],
  });
  const afterMid = removeSubrogatedFromCreditor(multi, 's2');
  assert.equal(afterMid.isSubrogated, true);
  assert.deepEqual(afterMid.subrogatedList.map((s) => s.number), ['3-1', '3-2']);

  const afterOne = removeSubrogatedFromCreditor(afterMid, 's1');
  const afterAll = removeSubrogatedFromCreditor(afterOne, 's3');
  assert.equal(afterAll.isSubrogated, false);
  assert.deepEqual(afterAll.subrogatedList, []);

  const legacy = makeCreditor({
    number: '4',
    isSubrogated: true,
    subrogationData: makeSubrogated('ls1', '4-1'),
  });
  const afterLegacy = removeSubrogatedFromCreditor(legacy, 'ls1');
  assert.equal(afterLegacy.isSubrogated, false);
  assert.equal(afterLegacy.subrogationData, undefined);
  assert.deepEqual(afterLegacy.subrogatedList, []);
});

test('DebtorInfoForm: 잘못된 생년월일 경고·aria-invalid 및 관할법원 datalist 렌더링', () => {
  const html = renderToStaticMarkup(
    React.createElement(DebtorInfoForm, {
      debtorInfo: {
        name: '홍길동',
        birthDate: '19900230',
        address: '',
        phone: '',
        court: '서울회생법원',
      },
      onChange: () => {},
    })
  );
  assert.match(html, /날짜 확인 필요/);
  assert.match(html, /aria-invalid="true"/);
  assert.match(html, /id="debtor-court-list"/);
  assert.match(html, /서울회생법원/);
});

test('CreditorInfoForm: 상단 합계·전체 펼치기·추가 버튼·배지·팩스·원금+이자 반영 렌더링', () => {
  const creditors = [
    makeCreditor({
      id: 'c1',
      number: '1',
      name: '담보은행',
      principal: 50000000,
      interest: 1000000,
      isSecured: true,
      securedData: {
        currentAmount: 51000000,
        expectedRepaymentAmount: 30000000,
        unrepayableAmount: 20000000,
        securedRehabilitationAmount: 30000000,
        maxAmount: 50000000,
        collateralObject: '',
        securedRightDetails: '',
        expectedLiquidationValue: '',
      },
    }),
    makeCreditor({
      id: 'c2',
      number: '2',
      name: '국세청',
      principal: 3000000,
      interest: 0,
      isPreferential: true,
    }),
    makeCreditor({
      id: 'c3',
      number: '3',
      name: '',
      principal: 2000000,
      interest: 500000,
      isSubrogated: true,
      subrogatedList: [makeSubrogated('sub1', '3-1')],
    }),
    makeCreditor({
      id: 'c4',
      number: '4',
      name: '',
      principal: 4000000,
      interest: 100000,
      isSecured: true,
      securedData: {
        currentAmount: 0,
        expectedRepaymentAmount: 0,
        unrepayableAmount: 0,
        securedRehabilitationAmount: 0,
        maxAmount: 0,
        collateralObject: '',
        securedRightDetails: '',
        expectedLiquidationValue: '',
      },
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(CreditorInfoForm, {
      creditors,
      onAdd: () => 'new-id',
      onRemove: () => {},
      onUpdate: () => {},
      onUpdateSubrogation: () => {},
      onAddSubrogation: () => {},
      onRemoveSubrogation: () => {},
      onUpdateSecured: () => {},
    })
  );

  assert.match(html, /원금 합계 59,000,000원 · 이자 1,600,000원/);
  assert.match(html, /전체 펼치기/);
  assert.match(html, /\+ 채권자 추가/);
  assert.match(html, /별제권/);
  assert.match(html, /우선권/);
  assert.match(html, /대위변제 1명/);
  assert.match(html, /변제불능 20,000,000원/);
  assert.match(html, /CreditorInfoForm-sub1-fax/);
  assert.match(html, /원금\+이자 반영/);
});

test('WageBusinessModal: 모바일 키보드 환경용 다이얼로그 속성·최대 높이·내부 스크롤을 렌더링한다', () => {
  const html = renderToStaticMarkup(
    React.createElement(WageBusinessModal, {
      isOpen: true,
      onClose: () => {},
      onConfirm: () => {},
      initialData: { wageName: '삼성전자', wageAmount: 2500000, businessName: '카페', businessAmount: 1000000 },
    }),
  );
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /max-h-\[90dvh\]/);
  assert.match(html, /overflow-y-auto/);
  assert.match(html, /3,500,000원/);
});

test('PlanInfoForm: 모바일 md:sticky 해제 및 반응형 계산 결과 카드 그리드를 렌더링한다', () => {
  const html = renderToStaticMarkup(
    React.createElement(PlanInfoForm, {
      repaymentPlan: {
        repaymentPeriod: { startDate: '2026-01-01', endDate: '2028-12-31', months: 36 },
        incomeType: 'wage',
        companyName: '테스트회사',
        monthlyAverageIncome: 3000000,
        monthlyAverageLivingCost: 1500000,
        monthlyAverageAvailableIncome: 1500000,
        monthlyTrusteeFee: 0,
        otherEstateClaims: 0,
        monthlyActualAvailableIncome: 1500000,
        repaymentCount: 36,
        totalActualAvailableIncome: 54000000,
        liquidationValue: 10000000,
        seizedReservesStatus: 'no',
        seizedReservesAmount: 0,
        trusteeFee: { preConfirmation: 0, postConfirmationRate: 0 },
        dependentsCount: 1,
        standardMedianIncome: 2500000,
        adjustedLivingCost: 1500000,
        createDate: '2026-12-31',
      },
      onChange: () => {},
      onGenerate: () => {},
      isGenerating: false,
      onPrevStep: () => {},
    }),
  );
  assert.match(html, /md:sticky md:bottom-2 md:z-20/);
  assert.match(html, /min-\[380px\]:grid-cols-2/);
  assert.match(html, /54,000,000원/);
});

test('DocumentViewer: 모바일 뷰포트 패딩·확대/축소 컨트롤·스케일 컨테이너를 렌더링한다', () => {
  const html = renderToStaticMarkup(
    React.createElement(DocumentViewer, null, React.createElement('div', null, '문서 내용')),
  );
  assert.match(html, /document-scaled-space/);
  assert.match(html, /document-scaled-content/);
  assert.match(html, /p-2 sm:p-4/);
  assert.match(html, /aria-label="문서 축소"/);
  assert.match(html, /aria-label="문서 확대"/);
  assert.match(html, /100%/);
});
