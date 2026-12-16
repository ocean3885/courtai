// Read-only comparison of the two implementations. These are observations,
// not expected legal outcomes. Run with node tests/auction-integration-audit.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const load = require('./load-ts.cjs')();
const model = load('src/lib/auction-distribution-v2.ts');
const { practice } = load('src/lib/auction/examples.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { analyzeDistribution } = load('src/lib/distribution-analysis.ts');
const { settle } = load('src/lib/auction/settle.ts');
const { allocateParts, calculateDistribution } = load('src/lib/distribution-engine.ts');
const { baseline } = load('src/lib/auction/standards.ts');
const migration = (name) => fs.readFileSync(__dirname + '/../supabase/migrations/' + name + '.sql', 'utf8');
const taxes = Array.from(
  migration('202612010001_auction_tax_items').matchAll(/\('(nationalTax|localTax)','([^']+)',(true|false),'T\d+'\)/g),
  ([, kind, key, flag]) => ({ kind, key, classification: flag === 'true' ? 'candidate' : 'ordinary' }),
);
const housingSql = migration('202611300001_housing_lease_priority');
const dates = new Map(Array.from(housingSql.matchAll(/DATE '([\d-]+)', (\d+),/g), ([, date, id]) => [id, date]));
const housing = Array.from(
  housingSql.matchAll(/\((\d{5}), (\d),\s+(\d+), (\d+)\)/g),
  ([, id, key, threshold, limit]) => ({ kind: 'housing', key, since: dates.get(id), threshold, limit }),
);
assert.equal(taxes.length, 23);
assert.equal(housing.length, 8);
assert.ok(housing.every((x) => x.since));
for (const group of [taxes, housing]) {
  const results = { same: [], missing: [], review: [] };
  for (const row of group) {
    const matches = baseline.entries.filter((e) => e.kind === row.kind && e.key === row.key);
    const status = !matches.length
      ? 'missing'
      : matches.some((e) => Object.keys(row).every((k) => e[k] === row[k]))
        ? 'same'
        : 'review';
    results[status].push([row.kind, row.key, row.since].filter(Boolean).join('/'));
  }
  console.log('기본값 비교', results);
}
for (const [key, label] of Object.entries(model.claimKinds)) {
  const a = model.claimFields[key].map((f) => f.key),
    b = model.guidedFields[key].map((f) => f.key);
  console.log(label, {
    liveOnly: a.filter((k) => !b.includes(k)),
    guidedOnly: b.filter((k) => !a.includes(k)),
    common: a.filter((k) => b.includes(k)).length,
  });
}
function housingCase(cost) {
  const guided = practice(3);
  guided.creditors = guided.creditors.filter((c) => ['mortgage', 'housingTenant'].includes(c.claims[0].kind));
  Object.assign(guided, {
    salePaymentDate: '2025-05-01',
    location: '서울 강남구',
    enforcementCost: String(cost),
    salePrice: '50000000',
    applicantName: '신청인',
  });
  const [bank, tenant] = guided.creditors.map((c) => c.claims[0]);
  const fact = (value) => ({ value, status: 'verified', source: '가상 사례' });
  bank.claimedPrincipal = '50000000';
  Object.assign(bank.facts, {
    maximumAmount: fact('50000000'),
    securedPrincipal: fact('50000000'),
    registrationDate: fact('2023-03-01'),
  });
  tenant.facts.fixedDate = fact('2023-08-06');
  const live = structuredClone(guided);
  delete live.rules;
  live.housingValue = live.salePrice;
  const [m, t] = live.creditors.map((c) => c.claims[0]);
  delete m.facts.securedInterest;
  m.laterStatementDate = '2024-12-10';
  Object.assign(m.facts, {
    mortgageType: fact('maximum'),
    extinguished: fact('yes'),
    contractInterest: fact('0'),
    delayInterest: fact('0'),
    penalty: fact('0'),
    statementFiled: fact('yes'),
  });
  for (const k of ['smallThreshold', 'smallLimit', 'uniformLimits']) delete t.facts[k];
  Object.assign(t.facts, { priorLease: fact('no'), corporate: fact('no') });
  assert.ok(model.validateLiveCase(live) && model.validateGuidedCase(guided));
  const rules = housing.map((r) => ({
    date: r.since,
    region: r.key,
    deposit: r.threshold,
    limit: r.limit,
    ratio: 5000,
  }));
  const a = reviewDistribution(guided),
    b = calculateDistribution(analyzeDistribution(live, rules));
  const unified = reviewDistribution({ ...live, editor: 'unified', rules: guided.rules });
  assert.ok(b.ok, JSON.stringify(b.errors));
  const available = 50000000n - BigInt(cost);
  for (const result of [a, unified]) {
    const issues = result.reviews.flatMap((r) => r.issues);
    if (cost === 2000000) {
      assert.equal(result.draft, undefined);
      assert.match(issues.join(), /주택가액과 배당 가능액/);
    } else {
      assert.ok(result.draft, JSON.stringify([result.issues, issues]));
      assert.equal(result.draft.distributed + result.draft.remainder, available);
    }
  }
  assert.equal(b.payout + b.deposit + b.surplus, available);
  console.log(
    '집행비용',
    cost,
    '통합',
    unified.draft?.rows.map((r) => [r.name, r.kind, r.paid]) ?? '한도 근거 확인 전 보류',
    '통합 전 참고값',
    b.rows.map((r) => [r.name, r.kind, r.paid]),
  );
}
housingCase(0);
housingCase(2000000);

// Pair the settlement functions after eligibility and amounts have been established.
const types = {
  A: ['provisional', 'attachment'],
  M: ['mortgage', 'secured'],
  G: ['general', 'ordinary'],
  W: ['wage', 'wageOther'],
  T: ['tax', 'tax'],
  F: ['fixed', 'lease'],
};
for (const order of ['MGT', 'AMG', 'AMT', 'AF', 'AMW']) {
  const available = 130000000n;
  const claims = [...order].map((symbol, i) => ({
    symbol,
    date: '2023-01-0' + (i + 1),
    amount: [100000000n, 60000000n, 100000000n][i],
  }));
  const issues = [];
  const guided = settle(
    claims.map(({ symbol, date, amount }) => ({
      name: symbol,
      claimKey: symbol,
      kind: types[symbol][0],
      date,
      claim: amount,
      label: symbol,
      receipt: '',
      priority: 0,
      paid: 0n,
      unpaid: 0n,
    })),
    available,
    issues,
    [],
    model.emptyGuidedCase(),
  );
  const live = allocateParts(
    available,
    claims.map(({ symbol, date, amount }) => ({
      name: symbol,
      id: symbol,
      source: symbol,
      kind: types[symbol][1],
      date,
      amount,
      settlement: symbol === 'A' ? 'deposit' : 'pay',
    })),
  );
  function summarize(rows, balance) {
    assert.equal(
      rows.reduce((sum, r) => sum + r.paid, balance),
      available,
    );
    return Object.fromEntries(rows.map((r) => [r.name, r.paid]));
  }
  console.log(order, {
    guided: guided ? summarize(guided.rows, guided.remainder) : issues,
    live: live.ok ? summarize(live.rows, live.surplus) : live.errors,
  });
}
