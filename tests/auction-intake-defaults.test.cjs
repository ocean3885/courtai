const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();

const {
  prepareCaseForReview,
  supportedClaimKinds,
} = load('src/app/auction-distribution/intakeDefaults.ts');
const { newIntake } = load('src/lib/auction/intake.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { practice } = load('src/lib/auction/examples.ts');
const {
  emptyAuctionClaimV2,
  validateGuidedCase,
} = load('src/lib/auction-distribution-v2.ts');

function fact(value) {
  return { value, status: 'unknown', source: '' };
}

function makeCreditor(id, name, kind, facts, patch = {}) {
  const claim = {
    ...emptyAuctionClaimV2(`claim-${id}`, kind),
    ...patch,
    facts: Object.fromEntries(
      Object.entries(facts).map(([k, v]) => [k, fact(v)]),
    ),
  };
  return { id, name, claims: [claim] };
}

test('supportedClaimKinds excludes unsupported kinds and keeps all 10 active kinds', () => {
  const expected = [
    'mortgage',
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
  for (const excluded of ['registeredLease', 'securityRegistration', 'pledgeSubrogation', 'other']) {
    assert.equal(supportedClaimKinds.includes(excluded), false);
  }
});

test('essential-only residential case passes validateGuidedCase and reviewDistribution without manual meta/defaults', () => {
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
    coOwned: '',
    otherProceeds: '',
    enforcementCost: '',
    rules: undefined,
    creditors: [
      makeCreditor('c1', '국민은행', 'mortgage', {
        registrationDate: '2020-05-01',
        maximumAmount: '120000000',
        securedPrincipal: '100000000',
      }, { claimedPrincipal: '100000000' }),
      makeCreditor('c2', '김임차', 'housingTenant', {
        depositAmount: '30000000',
        moveInDate: '2021-03-01',
        fixedDate: '2021-03-02',
        deliveryDate: '2021-03-01',
      }, { claimedPrincipal: '30000000', demandDate: '2024-03-01' }),
      makeCreditor('c3', '고양세무서', 'nationalTax', {
        taxItem: '부가가치세',
        taxPrincipal: '5000000',
        statutoryDate: '2022-06-01',
        seizureDate: '2022-09-01',
        collectionRequestDate: '2024-03-01',
      }, { claimedPrincipal: '5000000' }),
      makeCreditor('c4', '고양시청', 'localTax', {
        taxItem: '재산세',
        taxPrincipal: '2000000',
        statutoryDate: '2020-01-01',
        propertyTax: 'yes',
        collectionRequestDate: '2024-03-01',
      }, { claimedPrincipal: '2000000' }),
      makeCreditor('c6', '박일반', 'general', {
        titleType: '집행력 있는 정본',
      }, { claimedPrincipal: '10000000', demandDate: '2024-03-01' }),
      makeCreditor('c7', '이근로', 'wage', {
        lastThreeMonths: '8000000',
      }, { claimedPrincipal: '8000000', demandDate: '2024-03-01' }),
      makeCreditor('c8', '최전세', 'jeonse', {
        depositAmount: '90000000',
        registrationDate: '2021-08-01',
      }, { claimedPrincipal: '90000000', demandDate: '2024-03-01' }),
      makeCreditor('c9', '건강보험공단', 'publicCharge', {
        legalBasis: '건강보험료',
        chargePrincipal: '1500000',
        dueDate: '2023-02-01',
        collectionRequestDate: '2024-03-01',
      }, { claimedPrincipal: '1500000' }),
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

test('essential-only commercial case with commercialTenant passes validateGuidedCase and reviewDistribution', () => {
  const raw = {
    ...newIntake(),
    caseNumber: '2024타경2002',
    location: '서울특별시',
    buildingType: 'commercial',
    salePrice: '500000000',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    salePaymentDate: '2024-06-10',
    distributionDate: '2024-07-10',
    coOwned: '',
    otherProceeds: '',
    enforcementCost: '',
    creditors: [
      makeCreditor('c1', '상가임차인', 'commercialTenant', {
        depositAmount: '40000000',
        businessApplicationDate: '2022-04-01',
        fixedDate: '2022-04-02',
        deliveryDate: '2022-04-01',
      }, { claimedPrincipal: '40000000', demandDate: '2024-03-01' }),
      makeCreditor('c2', '서울보증', 'provisional', {
        registrationDate: '2022-05-01',
        faceAmount: '15000000',
      }, { claimedPrincipal: '15000000' }),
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

test('prepareCaseForReview auto-populates location from rules.zone and rules.date when only zone is selected', () => {
  const base = newIntake();
  const raw = {
    ...base,
    caseNumber: '2024타경3003',
    location: '',
    buildingType: 'housing',
    salePrice: '200000000',
    housingValue: '200000000',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    distributionDate: '2024-07-10',
    rules: { ...base.rules, zone: 'seoul', date: '' },
    creditors: [
      makeCreditor('c1', '서울임차인', 'housingTenant', {
        depositAmount: '30000000',
        moveInDate: '2021-03-01',
        fixedDate: '2021-03-02',
        deliveryDate: '2021-03-01',
      }, { claimedPrincipal: '30000000', demandDate: '2024-03-01' }),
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
