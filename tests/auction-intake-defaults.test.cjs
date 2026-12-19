const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();

const { prepareCaseForReview, resolveRuleDate, supportedClaimKinds } = load('src/app/auction-distribution/intakeDefaults.ts');
const { newIntake } = load('src/lib/auction/intake.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { practice } = load('src/lib/auction/examples.ts');
const { emptyAuctionClaimV2, validateGuidedCase } = load('src/lib/auction-distribution-v2.ts');

function fact(value) {
  return { value, status: 'verified', source: '' };
}

function makeCreditor(id, name, kind, facts, patch = {}) {
  const claim = {
    ...emptyAuctionClaimV2(`claim-${id}`, kind),
    ...patch,
    facts: Object.fromEntries(Object.entries(facts).map(([k, v]) => [k, fact(v)])),
  };
  return { id, name, claims: [claim] };
}

test('supportedClaimKinds excludes unsupported kinds and keeps all 12 active kinds', () => {
  const expected = [
    'mortgage',
    'securityRegistration',
    'pledgeSubrogation',
    'housingTenant',
    'commercialTenant',
    'nationalTax',
    'localTax',
    'provisional',
    'general',
    'wage',
    'jeonse',
    'publicCharge',
  ];
  assert.deepEqual([...supportedClaimKinds], expected);
  for (const excluded of ['registeredLease', 'other']) {
    assert.equal(supportedClaimKinds.includes(excluded), false);
  }
});

test('확인된 주택 복합 사건은 선택 금액을 비워도 배당액 유지', () => {
  const raw = {
    ...newIntake(),
    caseNumber: '2024타경1001',
    location: '경기도 고양시',
    buildingType: 'housing',
    ownerName: '김소유',
    salePrice: '300000000',
    housingValue: '300000000',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    salePaymentDate: '2024-06-10',
    distributionDate: '2024-07-10',
    coOwned: 'no',
    otherProceeds: '',
    enforcementCost: '',
    rules: { ...newIntake().rules, date: '2024-07-10', source: '확인 자료' },
    creditors: [
      makeCreditor(
        'c1',
        '국민은행',
        'mortgage',
        {
          registrationDate: '2020-05-01',
          maximumAmount: '120000000',
          mortgageType: 'maximum',
          ownAuction: 'no',
          partialTransfer: 'no',
          extinguished: 'yes',
          statementFiled: 'yes',
          securedPrincipal: '100000000',
        },
        { claimedPrincipal: '100000000', laterStatementDate: '2024-03-01' },
      ),
      makeCreditor(
        'c2',
        '김임차',
        'housingTenant',
        {
          depositAmount: '30000000',
          priorLease: 'no',
          corporate: 'no',
          possessionMaintained: 'yes',
          registrationMaintained: 'yes',
          moveInDate: '2021-03-01',
          fixedDate: '2021-03-02',
          deliveryDate: '2021-03-01',
        },
        { claimedPrincipal: '30000000', demandDate: '2024-03-01' },
      ),
      makeCreditor(
        'c3',
        '고양세무서',
        'nationalTax',
        {
          taxItem: '부가가치세',
          taxpayer: '김소유',
          taxScope: 'current',
          securedTax: 'no',
          seizureKind: 'first',
          collectionAmount: '5000000',
          taxPrincipal: '5000000',
          statutoryDate: '2022-06-01',
          seizureDate: '2022-09-01',
          collectionRequestDate: '2024-03-01',
        },
        { claimedPrincipal: '5000000' },
      ),
      makeCreditor(
        'c4',
        '고양시청',
        'localTax',
        {
          taxItem: '재산세',
          taxpayer: '김소유',
          taxScope: 'current',
          securedTax: 'no',
          seizureKind: 'none',
          collectionAmount: '2000000',
          taxPrincipal: '2000000',
          statutoryDate: '2020-01-01',
          propertyTax: 'yes',
          collectionRequestDate: '2024-03-01',
        },
        { claimedPrincipal: '2000000' },
      ),
      makeCreditor(
        'c6',
        '박일반',
        'general',
        {
          titleObtainedDate: '2024-02-10',
          executoryCopy: 'yes',
          ordinaryRight: 'yes',
          principalOnly: 'yes',
          limited: 'no',
          titleType: '집행력 있는 정본',
        },
        { claimedPrincipal: '10000000', demandDate: '2024-03-01' },
      ),
      makeCreditor(
        'c7',
        '이근로',
        'wage',
        {
          employerName: '김소유',
          employerProperty: 'yes',
          workerProof: 'yes',
          lastThreeMonths: '8000000',
        },
        {
          evidenceType: '확인서',
          evidenceSubmittedDate: '2024-02-15',
          claimedPrincipal: '8000000',
          demandDate: '2024-03-01',
        },
      ),
      makeCreditor(
        'c8',
        '최전세',
        'jeonse',
        {
          residential: 'yes',
          propertyScope: '건물 전체',
          survivesSale: 'no',
          alsoTenant: 'no',
          depositAmount: '90000000',
          registrationDate: '2021-08-01',
        },
        { claimedPrincipal: '90000000', demandDate: '2024-03-01' },
      ),
      makeCreditor(
        'c9',
        '건강보험공단',
        'publicCharge',
        {
          agency: '건강보험공단',
          hasPreference: 'yes',
          legalBasis: '건강보험료',
          chargePrincipal: '1500000',
          dueDate: '2023-02-01',
          collectionRequestDate: '2024-03-01',
        },
        { claimedPrincipal: '1500000' },
      ),
    ],
  };

  const prepared = prepareCaseForReview(raw);
  assert.equal(validateGuidedCase(prepared), true);
  assert.equal(prepared.coOwned, 'no');
  assert.equal(prepared.otherProceeds, '0');
  assert.equal(prepared.enforcementCost, '0');
  assert.equal(prepared.rules.date, '2024-07-10');
  assert.ok(prepared.rules.source.length > 0);

  const reviewed = reviewDistribution(prepared);
  assert.deepEqual(reviewed.issues, []);
  assert.deepEqual(
    reviewed.reviews.filter((r) => r.issues.length > 0).map((r) => ({ name: r.name, issues: r.issues })),
    [],
  );
  assert.ok(reviewed.draft);
  assert.equal(reviewed.draft.distributed, 246500000n);
  assert.ok(reviewed.draft.payouts.length > 0);
});

test('상가 확정일자 부여기관과 가압류 신고 내역을 반영한다', () => {
  const raw = {
    ...newIntake(),
    rules: { ...newIntake().rules, date: '2024-07-10', source: '확인 자료' },
    caseNumber: '2024타경2002',
    location: '서울특별시',
    buildingType: 'commercial',
    salePrice: '500000000',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    salePaymentDate: '2024-06-10',
    distributionDate: '2024-07-10',
    coOwned: 'no',
    otherProceeds: '',
    enforcementCost: '',
    creditors: [
      makeCreditor(
        'c1',
        '상가임차인',
        'commercialTenant',
        {
          depositAmount: '40000000',
          priorLease: 'no',
          fixedDateIssuer: '세무서',
          possessionMaintained: 'yes',
          registrationMaintained: 'yes',
          businessApplicationDate: '2022-04-01',
          fixedDate: '2022-04-02',
          deliveryDate: '2022-04-01',
        },
        { claimedPrincipal: '40000000', demandDate: '2024-03-01' },
      ),
      makeCreditor(
        'c2',
        '서울보증',
        'provisional',
        {
          registrationDate: '2022-05-01',
          ordinaryRight: 'yes',
          underlyingRight: '금전채권',
          convertedToExecution: 'no',
          reported: 'yes',
          paymentProof: 'no',
          faceAmount: '15000000',
        },
        { claimedPrincipal: '15000000' },
      ),
    ],
  };

  const prepared = prepareCaseForReview(raw);
  assert.equal(validateGuidedCase(prepared), true);
  const reviewed = reviewDistribution(prepared);
  assert.deepEqual(reviewed.issues, []);
  assert.deepEqual(
    reviewed.reviews.filter((r) => r.issues.length > 0).map((r) => ({ name: r.name, issues: r.issues })),
    [],
  );
  assert.equal(reviewed.draft.distributed, 55000000n);
});

test('prepareCaseForReview preserves exact distributed and payouts across all 8 practice examples', () => {
  for (const num of [1, 2, 3, 4, 5, 6, '6b', 7]) {
    const raw = practice(num);
    const before = reviewDistribution(raw);
    const after = reviewDistribution(prepareCaseForReview(raw));
    assert.deepEqual(after.issues, before.issues, `issues mismatch for practice(${num})`);
    assert.equal(after.draft.distributed, before.draft.distributed, `distributed mismatch for practice(${num})`);
    assert.deepEqual(after.draft.payouts, before.draft.payouts, `payouts mismatch for practice(${num})`);
  }
});

test('prepareCaseForReview uses the selected zone for location', () => {
  const base = newIntake();
  const raw = {
    ...base,
    caseNumber: '2024타경3003',
    location: '',
    buildingType: 'housing',
    salePrice: '200000000',
    coOwned: 'no',
    housingValue: '200000000',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    distributionDate: '2024-07-10',
    rules: { ...base.rules, zone: 'seoul', date: '2024-07-10', source: '확인 자료' },
    creditors: [
      makeCreditor(
        'c1',
        '서울임차인',
        'housingTenant',
        {
          depositAmount: '30000000',
          priorLease: 'no',
          corporate: 'no',
          possessionMaintained: 'yes',
          registrationMaintained: 'yes',
          moveInDate: '2021-03-01',
          fixedDate: '2021-03-02',
          deliveryDate: '2021-03-01',
        },
        { claimedPrincipal: '30000000', demandDate: '2024-03-01' },
      ),
    ],
  };

  const prepared = prepareCaseForReview(raw);
  assert.equal(prepared.location, '서울');
  assert.equal(prepared.rules.date, '2024-07-10');
  assert.equal(validateGuidedCase(prepared), true);
  const reviewed = reviewDistribution(prepared);
  assert.deepEqual(reviewed.issues, []);
  assert.deepEqual(
    reviewed.reviews.filter((r) => r.issues.length > 0).map((r) => ({ name: r.name, issues: r.issues })),
    [],
  );
  assert.equal(reviewed.draft.distributed, 30000000n);
});

const { prepareSave } = load('src/lib/auction/storage.ts');
function single(kind, fields, patch = {}) {
  const data = {
    ...newIntake(),
    salePrice: '100000000',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    salePaymentDate: '2024-06-10',
    distributionDate: '2024-07-10',
    coOwned: 'no',
    ownerName: '소유자',
    creditors: [makeCreditor('1', '신청인', kind, fields, patch)],
  };
  Object.assign(data.rules, { date: data.distributionDate, source: '검토 자료' });
  return data;
}
function check(data, expected) {
  const result = reviewDistribution(prepareCaseForReview(data));
  const stored = prepareSave({ version: 3, input: data, catalogRevision: 1 });
  const reasons = [...result.issues, ...result.reviews.flatMap((r) => r.issues)].join();
  if (typeof expected === 'bigint') {
    assert.equal(result.draft?.distributed, expected, reasons);
    assert.equal(stored.snapshot.draft.distributed, String(expected));
  } else {
    assert.match(reasons, expected);
    assert.equal(result.draft, undefined);
    assert.equal(stored.snapshot.draft, null);
  }
  return stored;
}

test('후행 가압류 요구일과 실제 신고액, 지급 증빙의 취득일과 제출일을 구분한다', () => {
  const data = single(
    'provisional',
    {
      registrationDate: '2024-02-01',
      faceAmount: '5000000',
      demandFiled: 'yes',
      reported: 'yes',
      ordinaryRight: 'yes',
      underlyingRight: '대여금',
      convertedToExecution: 'no',
      paymentProof: 'no',
    },
    { claimedPrincipal: '3000000' },
  );
  const c = data.creditors[0].claims[0];
  check(data, /배당요구일/);
  c.demandDate = '2024-03-10';
  assert.equal(check(data, 3000000n).snapshot.draft.deposit, '3000000');
  c.facts.paymentProof = fact('yes');
  check(data, /지급 증빙/);
  Object.assign(c.facts, {
    titleObtainedDate: fact('2024-03-01'),
    titleSubmittedDate: fact('2024-03-10'),
    titleAttached: fact('yes'),
  });
  assert.equal(check(data, 3000000n).snapshot.draft.deposit, '0');
});
test('근저당권 특정 총액 한정과 실제 채권계산서 제출일', () => {
  const data = single(
    'mortgage',
    {
      registrationDate: '2023-01-10',
      maximumAmount: '50000000',
      securedPrincipal: '30000000',
      ownAuction: 'yes',
      scope: 'fixed',
      mortgageType: 'maximum',
      extinguished: 'yes',
      partialTransfer: 'no',
      statementFiled: 'yes',
    },
    { auctionApplicationDate: '2024-01-08' },
  );
  const c = data.creditors[0].claims[0];
  check(data, /제출일/);
  c.laterStatementDate = '2024-04-01';
  check(data, /최초 신청액/);
  c.initialRequestedAmount = '10000000';
  check(data, 10000000n);
});
test('일반채권 보완일과 자동이자 계산 시 빈 신고액과 명시적 0원을 구분한다', () => {
  const data = single(
    'general',
    {
      titleType: '판결',
      titleObtainedDate: '2024-02-10',
      ordinaryRight: 'yes',
      executoryCopy: 'yes',
      principalOnly: 'no',
      limited: 'no',
      interestAllowed: 'yes',
      calculateInterest: 'yes',
      interestRate: '5',
      interestStart: '2024-01-01',
      interestEnd: '2024-07-10',
    },
    { demandDate: '2024-02-01', claimedPrincipal: '10000000' },
  );
  const c = data.creditors[0].claims[0];
  check(data, /보완/);
  c.evidenceSubmittedDate = '2024-02-15';
  assert.equal(check(data, 10263013n).input.creditors[0].claims[0].claimedInterest, '');
  c.claimedInterest = '0';
  check(data, /신고 이자/);
});
test('당해세 후보는 물건 귀속을 확인하고 증빙되지 않은 상태를 저장해도 미확인으로 유지한다', () => {
  const data = single('localTax', {
    taxItem: '재산세',
    taxPrincipal: '500000',
    statutoryDate: '2023-01-01',
    collectionRequestDate: '2024-02-01',
    taxpayer: '소유자',
    taxScope: 'current',
    securedTax: 'no',
    seizureKind: 'none',
    collectionAmount: '500000',
  });
  const f = data.creditors[0].claims[0].facts;
  check(data, /해당 부동산/);
  f.propertyTax = { value: 'yes', status: 'unknown', source: '' };
  assert.equal(check(data, /미확인/).input.creditors[0].claims[0].facts.propertyTax.status, 'unknown');
  f.propertyTax = fact('yes');
  check(data, 500000n);
  data.coOwned = '';
  check(data, /공유지분/);
  data.coOwned = 'no';
  data.rules.date = data.rules.source = '';
  check(data, 500000n);
  data.distributionDate = data.salePaymentDate = data.rules.approval = data.demandDeadline = data.firstRegistrationDate = '';
  check(data, /적용 기준일/);
});

test('resolveRuleDate는 경매 일정 우선순위로 기준일을 자동 산출하고 수동 지정을 우선한다', () => {
  const base = {
    ...newIntake(),
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    salePaymentDate: '2024-06-10',
    distributionDate: '2024-07-10',
    salePrice: '100000000',
    coOwned: 'no',
    ownerName: '소유자',
    creditors: [
      makeCreditor(
        'c1',
        '세무서',
        'localTax',
        {
          taxItem: '재산세',
          propertyTax: 'yes',
          taxPrincipal: '500000',
          statutoryDate: '2023-01-01',
          collectionRequestDate: '2024-02-01',
          taxpayer: '소유자',
          taxScope: 'current',
          securedTax: 'no',
          seizureKind: 'none',
          collectionAmount: '500000',
        },
      ),
    ],
  };
  base.rules.approval = '2024-05-10';
  base.rules.date = '';
  base.rules.source = '';

  assert.deepEqual(resolveRuleDate(base), { date: '2024-07-10', source: 'distributionDate', label: '배당기일 자동' });
  const prepared = prepareCaseForReview(base);
  assert.equal(prepared.rules.date, '2024-07-10');
  assert.equal(prepared.rules.source, '자동 기준일 적용');
  const reviewed = reviewDistribution(prepared);
  assert.deepEqual(reviewed.issues, []);

  const manual = { ...base, rules: { ...base.rules, date: '2023-12-31' } };
  assert.deepEqual(resolveRuleDate(manual), { date: '2023-12-31', source: 'manual', label: '직접 지정' });

  const noDist = { ...base, distributionDate: '' };
  assert.deepEqual(resolveRuleDate(noDist), { date: '2024-06-10', source: 'salePaymentDate', label: '매각대금 지급일 자동' });

  const noPay = { ...noDist, salePaymentDate: '' };
  assert.deepEqual(resolveRuleDate(noPay), { date: '2024-05-10', source: 'approval', label: '매각허가결정일 자동' });

  const noApproval = { ...noPay, rules: { ...noPay.rules, approval: '' } };
  assert.deepEqual(resolveRuleDate(noApproval), { date: '2024-04-10', source: 'demandDeadline', label: '배당요구 종기 자동' });

  const noDemand = { ...noApproval, demandDeadline: '' };
  assert.deepEqual(resolveRuleDate(noDemand), { date: '2024-01-10', source: 'firstRegistrationDate', label: '개시결정 등기일 자동' });

  const noDates = { ...noDemand, firstRegistrationDate: '' };
  assert.deepEqual(resolveRuleDate(noDates), { date: '', source: 'none', label: '미입력' });
});
test('임금 증빙과 공과금 우선권은 추정하지 않는다', () => {
  const wage = single('wage', { lastThreeMonths: '2000000' }, { demandDate: '2024-02-01' });
  const c = wage.creditors[0].claims[0];
  assert.equal(check(wage, /증빙/).input.creditors[0].claims[0].evidenceType, '');
  Object.assign(c.facts, { employerName: fact('소유자'), employerProperty: fact('yes'), workerProof: fact('yes') });
  c.evidenceType = '체불 확인서';
  c.evidenceSubmittedDate = '2024-02-01';
  check(wage, 2000000n);
  const charge = single('publicCharge', {
    chargePrincipal: '200000',
    dueDate: '2023-12-01',
    collectionRequestDate: '2024-02-01',
  });
  check(charge, /우선권/);
  Object.assign(charge.creditors[0].claims[0].facts, {
    hasPreference: fact('yes'),
    agency: fact('공단'),
    legalBasis: fact('건강보험법'),
  });
  check(charge, 200000n);
});
