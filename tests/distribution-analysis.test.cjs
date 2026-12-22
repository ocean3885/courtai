const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { emptyAuctionClaimV2, emptyAuctionCaseV2, validateAuctionCaseV2 } = load('src/lib/auction-distribution-v2.ts');
const { analyzeDistribution, distributionFund } = load('src/lib/distribution-analysis.ts');
const { reviewGeneral, reviewProvisional, simpleInterest } = load('src/lib/unsecured-review.ts');
const data = {
  ...emptyAuctionCaseV2(),
  salePrice: '500000000',
  otherProceeds: '2000000',
  enforcementCost: '5000000',
  firstRegistrationDate: '2024-01-10',
  demandDeadline: '2024-04-30',
  distributionDate: '2024-06-01',
  salePaymentDate: '2024-05-03',
};
function claim(kind, fields = {}, changes = {}) {
  const facts = Object.fromEntries(
    Object.entries(fields).map(([k, value]) => [k, { value, status: 'verified', source: '' }]),
  );
  return {
    ...emptyAuctionClaimV2('1', kind),
    claimedPrincipal: '100000000',
    claimedInterest: '10000000',
    claimedCosts: '0',
    facts,
    ...changes,
  };
}
const general = (fields = {}, changes = {}) =>
  claim(
    'general',
    {
      titleType: '확정판결',
      titleObtainedDate: '2023-12-01',
      executoryCopy: 'yes',
      ordinaryRight: 'yes',
      principalOnly: 'no',
      interestAllowed: 'yes',
      limited: 'no',
      ...fields,
    },
    { participationRoute: 'demand', demandDate: data.demandDeadline, ...changes },
  );
const provisional = (fields = {}, changes = {}) =>
  claim(
    'provisional',
    {
      registrationDate: '2023-12-01',
      faceAmount: '80000000',
      reported: 'yes',
      ordinaryRight: 'yes',
      underlyingRight: '대여금',
      convertedToExecution: 'no',
      ...fields,
    },
    changes,
  );
const lien = claim(
  'mortgage',
  {
    mortgageType: 'maximum',
    registrationDate: '2023-12-03',
    extinguished: 'yes',
    ownAuction: 'no',
    maximumAmount: '90000000',
    securedPrincipal: '100000000',
    contractInterest: '10000000',
    delayInterest: '0',
    penalty: '0',
    partialTransfer: 'no',
    statementFiled: 'yes',
  },
  { laterStatementDate: '2024-04-10' },
);
function analyze(...claims) {
  const draft = { ...data, creditors: claims.map((c, i) => ({ id: String(i), name: 'C' + i, claims: [c] })) };
  assert.ok(validateAuctionCaseV2(JSON.parse(JSON.stringify(draft))));
  return analyzeDistribution(draft, []);
}
test('fund calculation distinguishes missing and zero, rejects negative resources', () => {
  assert.equal(distributionFund(data).available, 497000000n);
  assert.equal(distributionFund({ ...data, otherProceeds: '' }).available, undefined);
  assert.equal(distributionFund({ ...data, salePrice: '1' }).available, undefined);
  assert.equal(distributionFund({ ...data, otherProceeds: '0' }).available, 495000000n);
});
test('general: enforcement, late demand, supplemental proof and privileged claim', () => {
  const result = (c) => reviewGeneral(data, c).parts[0].status;
  assert.equal(result(general()), 'candidate');
  assert.equal(result(general({ executoryCopy: 'no' })), 'review');
  assert.equal(result(general({ ordinaryRight: 'no' })), 'review');
  assert.equal(result(general({}, { demandDate: '2024-05-01' })), 'excluded');
  assert.equal(
    result(general({ titleObtainedDate: '2024-04-01' }, { demandDate: '2024-03-01', evidenceSubmittedDate: '2024-04-30' })),
    'candidate',
  );
});
test('general: claim limits and timely extension do not duplicate principal', () => {
  const args = {
    participationRoute: 'auction',
    auctionApplicationDate: '2024-01-05',
    initialRequestedAmount: '60000000',
    laterStatementDate: data.demandDeadline,
    laterStatementAmount: '105000000',
  };
  const fields = { limited: 'yes', extension: 'yes' };
  const r = analyze(general(fields, args));
  assert.deepEqual(
    r.rows[0].parts.map((p) => p.amount),
    [60000000n, 45000000n],
  );
  assert.equal(r.total, 105000000n);
  assert.equal(analyze(general(fields, { ...args, laterStatementDate: '2024-05-01' })).total, 60000000n);
});
test('general: authorized costs, excluded interest and principal-only limits', () => {
  assert.equal(analyze(general({ interestAllowed: 'no', costAllowed: 'yes' }, { claimedCosts: '100' })).total, 100000100n);
  assert.equal(analyze(general({ principalOnly: 'yes' }, { claimedCosts: '100' })).total, 100000000n);
  assert.equal(analyze(general({}, { claimedCosts: '' })).total, 0n);
});
test('simple interest counts both endpoints with integer rounding and no double addition', () => {
  assert.equal(simpleInterest(3650000n, '4.75', '2024-02-28', '2024-03-01').amount, 1425n);
  assert.equal(simpleInterest(3650000n, '5', '2024-03-01', '2024-02-28'), undefined);
  const c = general(
    { calculateInterest: 'yes', interestStart: '2024-06-01', interestRate: '5' },
    { claimedPrincipal: '3650000', claimedInterest: '500' },
  );
  assert.equal(analyze(c).total, 3650500n);
});
test('pre-opening attachment capped and deposited, non-report is explicit', () => {
  const result = analyze(provisional());
  assert.equal(result.total, 80000000n);
  assert.equal(result.rows[0].parts[0].settlement, 'deposit');
  assert.equal(
    analyze(provisional({ reported: 'no' }, { claimedPrincipal: '', claimedCosts: '', claimedInterest: '' })).total,
    80000000n,
  );
  assert.equal(analyze(provisional({ reported: '' })).total, 0n);
});
test('later attachment requires timely demand; filing before execution can be cured', () => {
  const later = { registrationDate: '2024-04-30' };
  assert.equal(analyze(provisional(later, { demandDate: '2024-02-01' })).total, 80000000n);
  assert.equal(analyze(provisional(later, { demandDate: '2024-05-01' })).rows[0].parts[0].status, 'excluded');
  assert.equal(analyze(provisional(later)).pending, 1);
});
test('same day compares numeric receipts, not text', () => {
  const f = { registrationDate: data.firstRegistrationDate, openingReceipt: '10', registrationReceipt: '9' };
  assert.equal(analyze(provisional(f)).total, 80000000n);
  assert.equal(analyze(provisional({ ...f, registrationReceipt: '11' })).total, 0n);
});
test('timely title splits excess, later title changes settlement only', () => {
  const f = {
    titleObtainedDate: '2024-03-01',
    titleSubmittedDate: data.demandDeadline,
    titleAttached: 'yes',
    paymentProof: 'yes',
  };
  const r = analyze(provisional(f));
  assert.equal(r.total, 110000000n);
  assert.deepEqual(
    r.rows[0].parts.map((p) => p.kind),
    ['attachment', 'ordinary'],
  );
  const late = analyze(provisional({ ...f, titleSubmittedDate: '2024-05-01' }));
  assert.equal(late.total, 80000000n);
  assert.equal(late.rows[0].parts[0].settlement, 'pay');
});
test('conversion, ownership and special rights require review', () => {
  assert.equal(analyze(provisional({ convertedToExecution: 'yes' })).pending, 1);
  assert.equal(analyze(provisional({ ordinaryRight: 'no' })).pending, 1);
  assert.equal(reviewProvisional({ ...data, ownershipTransferDate: '2024-01-01' }, provisional()).parts[0].status, 'review');
});
test('converted provisional pays directly and splits excess within deadline', () => {
  const timely = analyze(
    provisional({ convertedToExecution: 'yes' }, { auctionApplicationDate: data.demandDeadline }),
  );
  assert.equal(timely.pending, 0);
  assert.equal(timely.total, 110000000n);
  assert.deepEqual(
    timely.rows[0].parts.map((p) => [p.kind, p.amount, p.settlement]),
    [
      ['attachment', 80000000n, 'pay'],
      ['ordinary', 30000000n, 'pay'],
    ],
  );

  const late = analyze(
    provisional({ convertedToExecution: 'yes' }, { auctionApplicationDate: '2024-05-01' }),
  );
  assert.equal(late.pending, 0);
  assert.equal(late.total, 80000000n);
  assert.deepEqual(
    late.rows[0].parts.map((p) => [p.kind, p.amount, p.settlement]),
    [['attachment', 80000000n, 'pay']],
  );

  const laterTimely = analyze(
    provisional(
      { registrationDate: '2024-02-01', convertedToExecution: 'yes' },
      { auctionApplicationDate: data.demandDeadline },
    ),
  );
  assert.equal(laterTimely.pending, 0);
  assert.equal(laterTimely.total, 110000000n);
  assert.ok(laterTimely.rows[0].parts.every((p) => p.settlement === 'pay'));

  const unreported = analyze(
    provisional(
      { convertedToExecution: 'yes', reported: 'no' },
      { auctionApplicationDate: '2024-03-01', claimedPrincipal: '', claimedInterest: '', claimedCosts: '' },
    ),
  );
  assert.equal(unreported.pending, 0);
  assert.equal(unreported.total, 80000000n);
  assert.equal(unreported.rows[0].parts[0].settlement, 'pay');

  const withCosts = analyze(
    provisional(
      { convertedToExecution: 'yes' },
      { auctionApplicationDate: '2024-03-01', claimedCosts: '500000' },
    ),
  );
  assert.equal(withCosts.rows[0].parts[0].status, 'candidate');
  assert.equal(withCosts.rows[0].parts[1].status, 'review');

  const lateLower = analyze(
    provisional(
      { convertedToExecution: 'yes', reported: 'no' },
      { auctionApplicationDate: '2024-05-01', claimedPrincipal: '50000000', claimedInterest: '0', claimedCosts: '0' },
    ),
  );
  assert.equal(lateLower.pending, 0);
  assert.equal(lateLower.total, 50000000n);
  assert.doesNotMatch(lateLower.rows[0].parts[0].reason, /미신고/);

  const lateHigher = analyze(
    provisional(
      { convertedToExecution: 'yes', reported: 'no' },
      { auctionApplicationDate: '2024-05-01', claimedPrincipal: '110000000', claimedInterest: '0', claimedCosts: '0' },
    ),
  );
  assert.equal(lateHigher.pending, 0);
  assert.equal(lateHigher.total, 80000000n);
  assert.doesNotMatch(lateHigher.rows[0].parts[0].reason, /미신고/);
  assert.match(lateHigher.rows[0].parts[0].reason, /종기 후 본압류 이전 · 가압류 한도 유지/);
});
test('relative mortgage order and separate secured excess', () => {
  const r = analyze(provisional(), lien);
  assert.match(r.rows[0].unsecured.relations[0].relation, /동순위/);
  assert.equal(r.rows[1].parts[1].amount, 20000000n);
  assert.equal(r.total, 170000000n);
  assert.match(
    analyze(provisional({ registrationDate: '2024-01-01' }), lien).rows[0].unsecured.relations[0].relation,
    /담보권 선순위/,
  );
});
test('same source across creditors and likely duplicates are held until resolved', () => {
  assert.equal(analyze(general({}, { debtKey: ' A1 ' }), provisional({}, { debtKey: 'a1' })).total, 0n);
  const draft = { ...data, creditors: [{ id: 'c', name: '은행', claims: [general(), provisional({}, { id: '2' })] }] };
  assert.equal(analyzeDistribution(draft, []).pending, 2);
  draft.creditors[0].claims.forEach((c, i) => (c.debtKey = String(i)));
  assert.equal(analyzeDistribution(draft, []).total, 190000000n);
  draft.creditors[0].claims[0].debtKey = 123;
  assert.equal(validateAuctionCaseV2(draft), false);
});
test('tenant and mortgage join the same model without adding alternative scenarios', () => {
  const t = claim(
    'housingTenant',
    {
      depositAmount: '80000000',
      deliveryDate: '2023-02-01',
      moveInDate: '2023-02-01',
      priorLease: 'no',
      corporate: 'no',
      fixedDate: '2023-02-02',
      registrationMaintained: 'yes',
      possessionMaintained: 'yes',
    },
    { demandDate: data.demandDeadline },
  );
  const d = {
    ...data,
    location: '서울',
    housingValue: '300000000',
    creditors: [
      { id: 'a', name: 'A', claims: [t] },
      { id: 'b', name: 'B', claims: [lien] },
    ],
  };
  const rules = [
    { date: '2023-02-21', region: '1', deposit: '165000000', limit: '55000000', ratio: 5000 },
    { date: '2021-05-11', region: '1', deposit: '150000000', limit: '50000000', ratio: 5000 },
  ];
  const r = analyzeDistribution(d, rules);
  assert.deepEqual(
    r.rows[0].parts.map((p) => p.amount),
    [55000000n, 25000000n],
  );
  assert.equal(r.total, 170000000n);
  const draft = structuredClone(d);
  draft.creditors[1].claims[0] = withExcess({ excessClaimed: 'no' });
  draft.salePrice = '103000000';
  const p = calculateDistribution(analyzeDistribution(draft, rules));
  assert.ok(p.ok, p.errors?.join());
  assert.deepEqual(
    p.rows.map((r) => [r.kind, r.paid]),
    [
      ['small', 55000000n],
      ['lease', 25000000n],
      ['secured', 20000000n],
    ],
  );
  d.creditors.push({ id: 'c', name: 'C', claims: [claim('mortgage', { registrationDate: '2022-10-01' })] });
  assert.equal(analyzeDistribution(d, rules).rows[0].parts[0].status, 'review');
});

const { calculateDistribution } = load('src/lib/distribution-engine.ts');
function withExcess(fields = {}) {
  return {
    ...lien,
    facts: {
      ...lien.facts,
      ...claim('mortgage', { sameDebtor: 'yes', thirdOwner: 'no', excessClaimed: 'yes', competing: 'no', ...fields }).facts,
    },
  };
}
test('sole maximum mortgage receives only its requested excess from surplus', () => {
  const p = calculateDistribution(analyze(withExcess()));
  assert.ok(p.ok, p.errors?.join());
  assert.equal(p.payout, 110000000n);
  assert.equal(p.surplus, 387000000n);
  assert.equal(calculateDistribution(analyze(withExcess(), general())).ok, false);
  assert.equal(calculateDistribution(analyze(lien)).ok, false);
});
test('competing excess needs a separate timely basis', () => {
  const run = (extraDemand) =>
    calculateDistribution(analyze(withExcess({ competing: 'yes', extraBasis: 'yes', extraDemand }), general()));
  assert.equal(run('2024-04-30').payout, 220000000n);
  assert.equal(run('2024-05-01').payout, 200000000n);
  assert.equal(run('').ok, false);
});
test('duplicate claims block calculation, independent claims separate payment and deposit', () => {
  const g = general({}, { debtKey: 'D' });
  assert.equal(calculateDistribution(analyze(g, provisional({}, { debtKey: 'D' }))).ok, false);
  const p = calculateDistribution(analyze(g, provisional({}, { debtKey: 'P' })));
  assert.ok(p.ok, p.errors?.join());
  assert.equal(p.deposit, 80000000n);
  assert.equal(p.payout, 110000000n);
});

const { buildDistributionStatement } = load('src/lib/distribution-statement.ts');
function statement(available, ...claims) {
  const a = analyze(...claims);
  const s = buildDistributionStatement({ ...a, fund: { ...a.fund, available } });
  assert.ok(s.ok, s.errors?.join());
  assert.equal(s.total.paid + s.surplus, available);
  assert.equal(s.total.unpaid + s.total.paid, a.total);
  assert.equal(
    s.creditors.reduce((n, g) => n + g.paid, 0n),
    s.total.paid,
  );
  return s;
}
const capped = () => withExcess({ excessClaimed: 'no' });
test('T-01 일반채권 원금·이자·인정비용 및 잉여금', () => {
  const s = statement(120000000n, general({ costAllowed: 'yes' }, { claimedCosts: '500000' }));
  const c = s.creditors[0].items[0];
  assert.deepEqual(
    [c.principal, c.interest, c.costs, c.ratio, s.surplus],
    [100000000n, 10000000n, 500000n, '100.00%', 9500000n],
  );
});
test('T-02 일반채권 동순위 원 단위 안분과 총 배당비율', () => {
  const s = statement(110000001n, general(), general());
  assert.deepEqual(
    s.creditors.map((c) => c.paid),
    [55000001n, 55000000n],
  );
  assert.equal(s.total.ratio, '50.00%');
});
test('T-03 근저당권 최고액과 후순위 재원 소진', () => {
  const s = statement(90000000n, general(), capped());
  assert.deepEqual(
    s.rows.map((r) => [r.method, r.paid]),
    [
      ['우선변제 1', 90000000n],
      ['일반 안분', 0n],
    ],
  );
  assert.equal(s.creditors[0].items[0].principal, 100000000n);
  assert.equal(s.creditors[1].ratio, '0.00%');
});
test('T-04 선행 가압류 보전과 일반채권에서의 흡수', () => {
  const s = statement(140000000n, provisional(), capped(), general());
  assert.deepEqual([s.deposit, s.payout], [40000000n, 100000000n]);
  assert.deepEqual(s.transfers, [{ from: '2-0-0', to: '1-0-0', amount: 45000000n }]);
  assert.deepEqual(
    s.rows.map((r) => r.paid),
    [90000000n, 40000000n, 10000000n],
  );
  assert.equal(s.rows[0].poolTotal, 280000000n);
  assert.equal(s.rows[0].poolBudget, 140000000n);
});
test('T-05 후행 가압류는 담보권 변제 후 잔액만 공탁', () => {
  const s = statement(100000000n, provisional({ registrationDate: '2023-12-05' }), capped());
  assert.equal(s.deposit, 10000000n);
  assert.equal(s.transfers.length, 0);
});
test('T-06 가압류와 집행권원 초과분은 한 채권으로 집계', () => {
  const s = statement(
    100000000n,
    provisional({
      titleObtainedDate: '2024-03-01',
      titleSubmittedDate: data.demandDeadline,
      titleAttached: 'yes',
      paymentProof: 'yes',
    }),
  );
  const [c] = s.creditors[0].items;
  assert.equal(c.parts.length, 2);
  assert.deepEqual(
    [c.principal, c.amount, c.ratio, c.payout, c.deposit],
    [100000000n, 110000000n, '90.91%', 100000000n, 0n],
  );
});
test('T-07 단독 근저당권의 최고액 초과분은 잉여금 한도 내 충당', () => {
  const s = statement(95000000n, withExcess());
  assert.deepEqual(
    s.rows.map((r) => r.paid),
    [90000000n, 5000000n],
  );
  assert.equal(s.creditors[0].items.length, 1);
  assert.equal(s.total.unpaid, 15000000n);
});
test('T-08 소액임차인과 잔여 보증금은 보증금을 한 번만 합산', () => {
  const t = claim(
    'housingTenant',
    {
      depositAmount: '80000000',
      deliveryDate: '2023-02-01',
      moveInDate: '2023-02-01',
      priorLease: 'no',
      corporate: 'no',
      fixedDate: '2023-12-10',
      registrationMaintained: 'yes',
      possessionMaintained: 'yes',
    },
    { demandDate: data.demandDeadline },
  );
  const s = buildDistributionStatement(
    analyzeDistribution(
      {
        ...data,
        salePrice: '103000000',
        location: '서울',
        housingValue: '300000000',
        creditors: [
          { id: 'a', name: 'A', claims: [t] },
          { id: 'b', name: 'B', claims: [capped()] },
        ],
      },
      [{ date: '2023-02-21', region: '1', deposit: '165000000', limit: '55000000', ratio: 5000 }],
    ),
  );
  assert.ok(s.ok, s.errors?.join());
  assert.deepEqual(
    s.rows.map((r) => r.paid),
    [55000000n, 45000000n, 0n],
  );
  const c = s.creditors[0].items[0];
  assert.deepEqual(
    [c.amount, c.principal, c.paid, c.unpaid, c.ratio],
    [80000000n, 80000000n, 55000000n, 25000000n, '68.75%'],
  );
});
test('T-09 동일인 복수 채권의 지급·공탁 소계와 동명이인 구분', () => {
  const s = buildDistributionStatement(
    analyzeDistribution(
      {
        ...data,
        creditors: [
          { id: '1', name: 'A', claims: [general({}, { debtKey: 'a' }), provisional({}, { id: '2', debtKey: 'b' })] },
          { id: '2', name: 'A', claims: [general({}, { debtKey: 'c' })] },
        ],
      },
      [],
    ),
  );
  assert.ok(s.ok, s.errors?.join());
  assert.equal(s.creditors.length, 2);
  const g = s.creditors[0];
  assert.deepEqual([g.items.length, g.payout, g.deposit, g.paid], [2, 110000000n, 80000000n, 190000000n]);
});
test('T-10 종기 후 배당요구 제외 및 참가액 0원', () => {
  const s = statement(123n, general({}, { demandDate: '2024-05-01' }));
  assert.deepEqual([s.creditors.length, s.surplus, s.total.ratio], [0, 123n, '—']);
});
test('T-11 중복·동일자 선후 미상·미지원 권리는 배당표 보류', () => {
  for (const a of [
    analyze(general({}, { debtKey: 'A' }), provisional({}, { debtKey: 'A' })),
    analyze(capped(), provisional({ registrationDate: '2023-12-03' })),
    analyze(claim('nationalTax')),
  ]) {
    const s = buildDistributionStatement(a);
    assert.equal(s.ok, false);
    assert.ok(s.errors.length && !s.creditors);
  }
});
test('T-12 배당재원 0원과 참가액 검증 실패 구분', () => {
  const s = statement(0n, general());
  assert.deepEqual([s.total.ratio, s.total.unpaid], ['0.00%', 110000000n]);
  assert.equal(buildDistributionStatement({ ...analyze(general()), total: 1n }).ok, false);
});

test('배당표 화면에서 흡수 근거와 합계를 표시하고 중복 시 표를 숨긴다', () => {
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const Panel = load('src/app/auction-distribution/DistributionAnalysis.tsx').default;
  const render = (analysis) => renderToStaticMarkup(createElement(Panel, { analysis, jump: () => {} }));
  const a = analyze(provisional(), capped(), general());
  const html = render({ ...a, fund: { ...a.fund, available: 140000000n } });
  assert.match(html, /<table/);
  assert.match(html, /C2 \(3-1\) · 일반채권 → C1 \(2-1\) · 담보권 우선변제 · 45,000,000원/);
  assert.match(html, /140,000,000원/);
  assert.match(html, /50.00%/);
  const blocked = render(analyze(general({}, { debtKey: 'D' }), provisional({}, { debtKey: 'D' })));
  assert.doesNotMatch(blocked, /<table/);
  assert.match(blocked, /계산 보류/);
});
