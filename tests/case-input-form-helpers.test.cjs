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
