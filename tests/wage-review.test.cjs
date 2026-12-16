const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { emptyAuctionCaseV2, emptyAuctionClaimV2, validateAuctionCaseV2 } = load('src/lib/auction-distribution-v2.ts');
const { analyzeDistribution } = load('src/lib/distribution-analysis.ts');
const { buildDistributionStatement } = load('src/lib/distribution-statement.ts');
const { allocateParts } = load('src/lib/distribution-engine.ts');
const { missingFields } = load('src/lib/auction-intake.ts');
const { reviewWage } = load('src/lib/wage-review.ts');
const data = {
  ...emptyAuctionCaseV2(),
  firstRegistrationDate: '2024-01-01',
  demandDeadline: '2024-04-01',
  distributionDate: '2024-06-01',
  otherProceeds: '0',
  enforcementCost: '0',
};
function wage(fields = {}, changes = {}) {
  const values = {
    employerName: '회사',
    employerProperty: 'yes',
    workerProof: 'yes',
    lastThreeMonths: '100',
    lastThreeYearsRetirement: '0',
    injuryCompensation: '0',
    otherWages: '0',
    delayDamages: '0',
    subrogatedAmount: '0',
    ...fields,
  };
  return {
    ...emptyAuctionClaimV2('w', 'wage'),
    participationRoute: 'demand',
    demandDate: data.demandDeadline,
    evidenceType: '사업주 확인서 및 급여명세서',
    evidenceSubmittedDate: '2024-04-15',
    facts: Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value, status: 'verified', source: '' }])),
    ...changes,
  };
}
const agency = { subrogatedAmount: '40', agencyProof: 'yes', paymentDate: '2024-04-20', subrogatedBy: '근로복지공단' };
function analyze(budget, ...claims) {
  const d = {
    ...data,
    salePrice: String(budget),
    creditors: claims.map((c, i) => ({ name: '근로자' + i, id: String(i), claims: [c] })),
  };
  assert.ok(validateAuctionCaseV2(JSON.parse(JSON.stringify(d))));
  return analyzeDistribution(d, []);
}
function calculate(...args) {
  const s = buildDistributionStatement(analyze(...args));
  assert.ok(s.ok, s.errors?.join());
  assert.equal(s.total.paid + s.surplus, BigInt(args[0]));
  assert.equal(
    s.creditors.reduce((sum, g) => sum + g.paid, 0n),
    s.total.paid,
  );
  return s;
}
test('W01 최우선 세 항목 및 일반 근로관계채권, 지연손해금 분리', () => {
  const c = wage({
    lastThreeYearsRetirement: '20',
    injuryCompensation: '10',
    otherWages: '30',
    delayDamages: '10',
    delayTitle: 'yes',
  });
  assert.deepEqual(missingFields(c, data), []);
  const s = calculate(165, c);
  assert.deepEqual(
    s.rows.map((r) => [r.kind, r.paid]),
    [
      ['wageTop', 130n],
      ['wageOther', 30n],
      ['wageDelay', 5n],
    ],
  );
  const item = s.creditors[0].items[0];
  assert.deepEqual([item.principal, item.interest, item.unpaid], [160n, 10n, 5n]);
});
test('W02 소액임차인 동순위 안분, 담보권 뒤 근로채권, 지연손해금은 일반 안분', () => {
  const parts = ['ordinary', 'wageDelay', 'wageOther', 'secured', 'wageTop', 'small'].map((kind) => ({
    kind,
    amount: 100n,
    name: kind,
    id: kind,
    source: kind,
    settlement: 'pay',
    date: '2022-01-01',
  }));
  for (const [n, expected] of [
    [101n, [51n, 50n, 0n, 0n, 0n, 0n]],
    [350n, [100n, 100n, 100n, 50n, 0n, 0n]],
    [450n, [100n, 100n, 100n, 100n, 25n, 25n]],
  ]) {
    const s = allocateParts(n, parts);
    assert.deepEqual(
      s.rows.map((r) => r.paid),
      expected,
    );
  }
  assert.equal(allocateParts(400n, [...parts, { ...parts[0], kind: 'attachment', date: '2021-01-01', id: 'a' }]).ok, false);
});
test('W03 일자·증빙·근로관계·소유 확인 누락 보류, 종기 후 소명 허용', () => {
  assert.equal(calculate(100, wage()).payout, 100n);
  for (const c of [
    wage({ workerProof: 'no' }),
    wage({ employerProperty: 'no' }),
    wage({ hireDate: '2024-01-01', retirementDate: '2023-12-31' }),
    wage({ injuryCompensation: '' }),
    wage({}, { demandDate: '2024-04-02' }),
    wage({}, { evidenceSubmittedDate: '2024-06-02' }),
    wage({}, { evidenceType: '' }),
    wage({}, { claimedPrincipal: '90' }),
    wage({}, { laterStatementAmount: '99' }),
  ])
    assert.equal(buildDistributionStatement(analyze(100, c)).ok, false);
  assert.ok(reviewWage({ ...data, coOwned: 'yes' }, wage()).issues.length);
});
test('W04 지연손해금 참가 근거 미확인과 부존재 구분', () => {
  assert.equal(buildDistributionStatement(analyze(200, wage({ delayDamages: '10' }))).ok, false);
  const s = calculate(200, wage({ delayDamages: '10', delayTitle: 'no' }));
  assert.equal(s.total.amount, 100n);
  assert.equal(s.surplus, 100n);
});
test('W05 대지급 유무와 무관하게 타 근로자와 동순위, 본인 잔액 우선', () => {
  const s = calculate(150, wage(agency), wage());
  assert.deepEqual(
    s.creditors.map((g) => [g.amount, g.paid]),
    [
      [60n, 60n],
      [40n, 15n],
      [100n, 75n],
    ],
  );
  assert.equal(s.total.amount, 200n);
  assert.deepEqual(
    calculate(80, wage(agency), wage()).creditors.map((g) => g.paid),
    [40n, 0n, 40n],
  );
});
test('W06 공단 전액 대위와 복수 근로자별 일부 대위 소계', () => {
  const s = calculate(200, wage({ ...agency, subrogatedAmount: '100' }), wage(agency));
  assert.equal(s.creditors.length, 2);
  assert.equal(s.creditors[0].paid, 140n);
  assert.equal(s.creditors[1].paid, 60n);
  assert.equal(s.splits.size, 2);
});
test('W07 대지급금 미소명·초과·내역 불일치·중복 입력 보류', () => {
  for (const c of [
    wage({ ...agency, agencyProof: 'no' }),
    wage({ ...agency, subrogatedAmount: '101' }),
    wage({ ...agency, subrogatedBy: '개인' }),
    wage({ ...agency, paymentDate: '2024-06-02' }),
    wage(agency, { events: [{ id: 'e', kind: 'subrogation', amount: '20', date: '2024-04-20', source: '', note: '' }] }),
  ])
    assert.equal(buildDistributionStatement(analyze(200, c)).ok, false);
  const d = {
    ...data,
    salePrice: '200',
    creditors: [
      { id: '1', name: 'A', claims: [wage(agency)] },
      { id: '2', name: '근로복지공단', claims: [wage()] },
    ],
  };
  assert.equal(buildDistributionStatement(analyzeDistribution(d, [])).ok, false);
});
test('W08 선행 임금 가압류 소명과 지급·공탁, 한도 및 등기일 검토', () => {
  const c = (fields) =>
    wage(
      { registrationDate: '2023-12-31', faceAmount: '100', paymentProof: 'no', ...fields },
      { participationRoute: 'registration', demandDate: '' },
    );
  assert.equal(calculate(90, c()).deposit, 90n);
  assert.equal(calculate(90, c({ paymentProof: 'yes' })).payout, 90n);
  for (const f of [{ registrationDate: '2024-01-01' }, { faceAmount: '90' }, agency])
    assert.equal(buildDistributionStatement(analyze(200, c(f))).ok, false);
});
test('W09 임금 금액 내역은 원금에 중복 합산하지 않으며 배당표에 공단과 근로자 별도 표시', () => {
  const a = analyze(
    70,
    wage(agency, { events: [{ id: 'e', kind: 'wagePeriod', amount: '100', date: '2023-12-01', source: '', note: '' }] }),
  );
  assert.equal(a.total, 100n);
  const Panel = load('src/app/auction-distribution/DistributionAnalysis.tsx').default;
  const html = require('react-dom/server').renderToStaticMarkup(
    require('react').createElement(Panel, { analysis: a, jump: () => {} }),
  );
  assert.match(html, /근로자 잔여분 우선 60원 · 근로복지공단 대위 10원/);
  assert.match(html, /최우선분 대위/);
});
