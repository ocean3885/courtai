const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { emptyAuctionCaseV2, emptyAuctionClaimV2, validateAuctionCaseV2, claimKinds } = load(
  'src/lib/auction-distribution-v2.ts',
);
const { analyzeDistribution } = load('src/lib/distribution-analysis.ts');
const { buildDistributionStatement } = load('src/lib/distribution-statement.ts');
const { manualTaxRules } = load('src/lib/tax-review.ts');
const { allocateParts } = load('src/lib/distribution-engine.ts');
const data = {
  ...emptyAuctionCaseV2(),
  firstRegistrationDate: '2024-10-05',
  demandDeadline: '2025-01-05',
  salePaymentDate: '2025-01-15',
  distributionDate: '2025-02-01',
  otherProceeds: '0',
  enforcementCost: '0',
  location: '서울',
  housingValue: '300000000',
  priorityDate: '2023-02-21',
};
const rules = [{ date: '2023-02-21', region: '1', deposit: '165000000', limit: '55000000', ratio: 5000 }];
const claim = (kind, values, extra = {}) => ({
  ...emptyAuctionClaimV2('c', kind),
  facts: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value, status: 'verified', source: '' }])),
  ...extra,
});
const tax = (values = {}, kind = 'nationalTax') =>
  claim(kind, {
    taxItem: kind === 'nationalTax' ? '부가가치세' : '지방소득세',
    propertyTax: 'no',
    taxpayer: 'A',
    taxScope: 'current',
    statutoryDate: '2020-10-05',
    taxPrincipal: '5000000',
    surcharge: '0',
    collectionAmount: '5000000',
    collectionRequestDate: data.demandDeadline,
    seizureRole: 'none',
    securedTax: 'no',
    ...values,
  });
const property = (values = {}) =>
  tax({ taxItem: '재산세', propertyTax: 'yes', statutoryDate: '2024-04-01', tenantException: 'yes', ...values }, 'localTax');
const mortgage = claim(
  'mortgage',
  {
    mortgageType: 'maximum',
    registrationDate: '2020-09-05',
    maximumAmount: '13000000',
    securedPrincipal: '13000000',
    extinguished: 'yes',
    ownAuction: 'no',
    contractInterest: '0',
    delayInterest: '0',
    penalty: '0',
    partialTransfer: 'no',
    statementFiled: 'yes',
  },
  { laterStatementDate: '2025-01-20' },
);
const attachment = claim('provisional', {
  registrationDate: '2020-11-05',
  faceAmount: '6000000',
  reported: 'no',
  ordinaryRight: 'yes',
  underlyingRight: '대여금',
  convertedToExecution: 'no',
});
const tenant = claim(
  'housingTenant',
  {
    depositAmount: '80000000',
    deliveryDate: '2023-01-01',
    moveInDate: '2023-01-01',
    priorLease: 'no',
    corporate: 'no',
    fixedDate: '2023-02-02',
    registrationMaintained: 'yes',
    possessionMaintained: 'yes',
  },
  { demandDate: data.demandDeadline },
);
function analyze(budget, ...claims) {
  const draft = {
    ...data,
    salePrice: String(budget),
    creditors: claims.map((c, i) => ({ id: String(i), name: 'C' + i, claims: [c] })),
  };
  assert.ok(validateAuctionCaseV2(JSON.parse(JSON.stringify(draft))));
  return analyzeDistribution(draft, rules);
}
function run(budget, ...claims) {
  const s = buildDistributionStatement(analyze(budget, ...claims));
  assert.ok(s.ok, s.errors?.join());
  assert.equal(s.total.paid + s.surplus, BigInt(budget));
  assert.equal(
    s.rows.reduce((n, r) => n + r.received - r.surrendered, 0n),
    0n,
  );
  return s;
}
test('조세 01 매뉴얼 40쪽 2천만 원 · 파주시, 신한은행, 고양세무서, 서울보증보험', () => {
  const s = run(
    20000000,
    attachment,
    tax({ seizureRole: 'first', seizureDate: '2020-12-05' }),
    tax(
      {
        statutoryDate: '2020-08-05',
        seizureRole: 'later',
        seizureDate: '2021-02-05',
        taxPrincipal: '3000000',
        collectionAmount: '3000000',
      },
      'localTax',
    ),
    mortgage,
  );
  assert.deepEqual(
    s.rows.map((r) => [r.source, r.initial, r.paid]),
    [
      ['2-0', 3000000n, 2000000n],
      ['3-0', 13000000n, 13000000n],
      ['1-0', 4000000n, 5000000n],
      ['0-0', 0n, 0n],
    ],
  );
  assert.equal(s.transfers[0].reason, '압류선착');
});
test('조세 02 같은 날 조세 우선, 늦은 법정기일은 담보권 다음, 당해세 우선', () => {
  assert.equal(run(5000000, mortgage, tax({ statutoryDate: '2020-09-05' })).rows[0].kind, 'tax');
  assert.equal(run(5000000, mortgage, tax()).rows[0].kind, 'secured');
  assert.equal(run(5000000, mortgage, property()).rows[0].kind, 'propertyTax');
});
test('조세 03 압류 당시 포함된 세액과 종기 이후 새로운 교부청구를 구별', () => {
  const prior = { seizureDate: '2021-01-01', seizureRole: 'first', covered: 'yes' };
  assert.equal(run(5000000, tax({ ...prior, collectionRequestDate: '' })).payout, 5000000n);
  assert.equal(run(5000000, tax({ ...prior, statutoryDate: '2022-02-02', collectionRequestDate: '2025-01-06' })).payout, 0n);
  assert.equal(run(5000000, tax({ collectionRequestDate: '2025-01-06' })).payout, 0n);
});
test('조세 04 가산금 청구 범위와 교부청구 상한', () => {
  const p = { surcharge: '500000', collectionAmount: '5200000' };
  assert.equal(run(6000000, tax({ ...p, surchargeClaimed: 'yes' })).payout, 5200000n);
  assert.equal(run(6000000, tax({ ...p, surchargeClaimed: 'no' })).payout, 5000000n);
  assert.equal(analyze(1, tax(p)).pending, 1);
});
test('조세 05 최초 압류 외 참가압류끼리는 동순위', () => {
  const claims = ['2021-01-01', '2021-01-02', '2021-01-03'].map((seizureDate, i) =>
    tax({ seizureDate, seizureRole: i ? 'later' : 'first' }),
  );
  assert.deepEqual(
    run(7000000, ...claims).rows.map((r) => r.paid),
    [5000000n, 1000000n, 1000000n],
  );
  assert.equal(buildDistributionStatement(analyze(100, claims[0], claims[0])).ok, false);
});
test('조세 06 확정일자보다 늦은 당해세 중 임차보증금 부족액만 이전', () => {
  const p = run(83000000, tenant, property());
  assert.deepEqual(
    p.rows.map((r) => [r.kind, r.initial, r.paid]),
    [
      ['small', 55000000n, 55000000n],
      ['propertyTax', 5000000n, 3000000n],
      ['lease', 23000000n, 25000000n],
    ],
  );
  assert.equal(p.transfers[0].reason, '당해세 변제분');
  assert.equal(run(83000000, tenant, property({ statutoryDate: '2023-02-02' })).transfers.length, 0);
  assert.equal(run(83000000, tenant, property({ tenantException: 'no' })).transfers.length, 0);
});
test('조세 07 미등록 세목·소유자 변동·담보부 조세·세목 분류 충돌 등은 보류', () => {
  for (const v of [
    { taxScope: 'changed' },
    { taxScope: 'previous' },
    { taxItem: '임의세' },
    { securedTax: 'yes' },
    { propertyTax: 'yes' },
    { collectionRequestDate: '' },
    { statutoryDate: '' },
  ])
    assert.equal(buildDistributionStatement(analyze(100, tax(v))).ok, false);
  assert.equal(analyze(100, tenant, property({ tenantException: '' })).pending, 1);
});
test('조세 08 최우선 임금·담보권·일반 근로관계채권·조세의 상대적 우선순위', () => {
  const parts = ['tax', 'wageTop', 'wageOther', 'secured', 'ordinary'].map((kind) => ({
    id: kind,
    kind,
    amount: 10n,
    date: kind === 'tax' ? '2024-01-01' : '2023-01-01',
    settlement: 'pay',
    source: kind,
    name: kind,
  }));
  assert.deepEqual(
    allocateParts(25n, parts).rows.map((r) => r.kind),
    ['wageTop', 'secured', 'wageOther', 'tax', 'ordinary'],
  );
  parts[0].date = '2022-01-01';
  assert.deepEqual(
    allocateParts(25n, parts).rows.map((r) => r.kind),
    ['wageTop', 'tax', 'secured', 'wageOther', 'ordinary'],
  );
});
test('조세 09 DB 초기값과 내장 세목 규칙 일치, DB 적용 버전으로 판정', () => {
  const sql = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '../supabase/migrations/202612010001_auction_tax_items.sql'),
    'utf8',
  );
  for (const r of manualTaxRules)
    assert.ok(sql.includes("('" + r.kind + "','" + r.item + "'," + r.property + ",'" + r.revision + "')"));
  const draft = { ...data, salePrice: '500', creditors: [{ id: '1', name: '세무서', claims: [tax()] }] };
  assert.equal(analyzeDistribution(draft, [], []).pending, 1);
  const a = analyzeDistribution(draft, [], [{ kind: 'nationalTax', item: '부가가치세', property: false, revision: 'T2' }]);
  assert.equal(a.rows[0].tax.rule.revision, 'T2');
});
test('계산 기준은 모든 채권을 포함하고 실제 적용 판단·조정액을 보여 준다', () => {
  const render = (component, props) =>
    require('react-dom/server').renderToStaticMarkup(require('react').createElement(component, props));
  const guide = render(load('src/app/auction-distribution/CalculationInfo.tsx').CalculationGuide, {
    rules: manualTaxRules,
    db: true,
  });
  for (const label of Object.values(claimKinds)) assert.ok(guide.includes(label));
  assert.match(guide, /자동 계산 미지원/);
  assert.doesNotMatch(guide, /<details|<summary|길라잡이|출처|교재|대법원/);
  assert.equal((guide.match(/<article/g) || []).length, 12);
  assert.match(guide, /배당재원 = 매각대금/);
  assert.match(guide, /당해세 가능 세목/);
  const html = render(load('src/app/auction-distribution/DistributionAnalysis.tsx').default, {
    analysis: analyze(83000000, tenant, property()),
    jump: () => {},
  });
  assert.match(html, /당해세 변제분/);
  assert.match(html, /세목 기준 T1/);
  assert.match(html, /현재 입력에 적용한 판단/);
});

test('지방세 세부 항목과 매각 물건 관련성을 함께 판단한다', () => {
  for (const item of ['지역자원시설세', '지방교육세']) {
    assert.equal(analyze(100, property({ taxItem: item })).pending, 1);
  }
  const items = manualTaxRules.filter((r) => r.kind === 'localTax' && r.item.includes('('));
  assert.equal(items.length, 8);
  for (const r of items) {
    const eligible = ['지역자원시설세(소방분)', '지방교육세(재산세분)'].includes(r.item);
    assert.equal(run(100, property({ taxItem: r.item })).rows[0].kind, eligible ? 'propertyTax' : 'tax');
    assert.equal(run(100, property({ taxItem: r.item, propertyTax: 'no' })).rows[0].kind, 'tax');
  }
});
