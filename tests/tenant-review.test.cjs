const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { reviewTenant, compareTenant } = load('src/lib/tenant-review.ts');
const { housingComparisons, estimateHousing } = load('src/lib/housing-priority.ts');
const { emptyAuctionCaseV2, emptyAuctionClaimV2, validateAuctionCaseV2 } = load('src/lib/auction-distribution-v2.ts');
const rules = [
  ['2021-05-11', '150000000', '50000000'],
  ['2023-02-21', '165000000', '55000000'],
].map(([date, deposit, limit]) => ({ date, deposit, limit, ratio: 5000, region: '1' }));
const fact = (value) => ({ value, source: '', status: 'verified' });
function tenant(fields = {}, attrs = {}) {
  const values = {
    deliveryDate: '2023-05-01',
    moveInDate: '2023-04-29',
    fixedDate: '2023-05-03',
    depositAmount: '80000000',
    priorLease: 'no',
    corporate: 'no',
    registrationMaintained: 'yes',
    possessionMaintained: 'yes',
    ...fields,
  };
  return {
    ...emptyAuctionClaimV2('1', 'housingTenant'),
    facts: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, fact(v)])),
    demandDate: '2024-03-20',
    ...attrs,
  };
}
const lien = (date) => ({ ...emptyAuctionClaimV2('1', 'mortgage'), facts: { registrationDate: fact(date) } });
function draft(...claims) {
  const data = {
    ...emptyAuctionCaseV2(),
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-03-20',
    location: '서울',
    housingValue: '300000000',
    creditors: claims.map((claim, i) => ({ id: String(i), name: 'A', claims: [claim] })),
  };
  assert.ok(validateAuctionCaseV2(JSON.parse(JSON.stringify(data))));
  return data;
}
test('opposition begins the day after both prerequisites, with leap and year boundaries', () => {
  const r = reviewTenant(draft(), tenant());
  assert.equal(r.opposition, '2023-05-02');
  assert.equal(r.rankDate, '2023-05-03');
  for (const [moveInDate, next] of [
    ['2023-12-31', '2024-01-01'],
    ['2024-02-28', '2024-02-29'],
    ['2024-02-29', '2024-03-01'],
  ]) {
    assert.equal(reviewTenant(draft(), tenant({ moveInDate })).effective, next);
  }
});
test('midnight priority beats a next-day mortgage only when fixed date already held', () => {
  const d = draft();
  assert.equal(compareTenant(reviewTenant(d, tenant({ fixedDate: '2023-05-01' })), '2023-05-02'), '임차인 선순위');
  assert.match(compareTenant(reviewTenant(d, tenant()), '2023-05-03'), /같은 날/);
  assert.equal(reviewTenant(d, tenant({ fixedDate: '' })).small.status, 'candidate');
  assert.equal(reviewTenant(d, tenant({ fixedDate: '' })).residual.status, 'review');
});
test('one deposit compared against two different rules without summing', () => {
  const data = draft(tenant(), lien('2022-03-15'), lien('2023-06-01'));
  const [first, second] = housingComparisons(data, rules).map((x) => x.rows[0]);
  assert.deepEqual([first.amount, first.balance, first.priority], [50000000n, 30000000n, '담보권 선순위']);
  assert.deepEqual([second.amount, second.balance, second.priority], [55000000n, 25000000n, '임차인 선순위']);
});
test('late entry and prior lease do not eliminate residual review', () => {
  for (const fields of [{ moveInDate: '2024-02-01' }, { priorLease: 'yes' }]) {
    const [r] = housingComparisons(draft(tenant(fields), lien('2022-03-15')), rules);
    assert.equal(r.rows[0].amount, 0n);
    assert.equal(r.rows[0].balance, 80000000n);
    assert.equal(r.rows[0].review.residual.status, 'candidate');
  }
});
test('late demand cannot be overridden in automatic comparison', () => {
  const data = draft(tenant({ priorityIncluded: 'yes' }, { demandDate: '2024-03-21' }), lien('2023-06-01'));
  data.priorityDate = '2023-06-01';
  assert.equal(estimateHousing(data, rules).total, 55000000n);
  const row = housingComparisons(data, rules)[0].rows[0];
  assert.equal(row.amount, 0n);
  assert.equal(row.priority, '검토 필요');
});
test('pre-opening extinguished registration preserves priority with no demand', () => {
  const r = reviewTenant(
    draft(),
    tenant(
      {
        leaseRegistrationDate: '2023-10-01',
        leaseExtinguished: 'yes',
        preservedUntilRegistration: 'yes',
        registrationMaintained: 'no',
      },
      { demandDate: '' },
    ),
  );
  assert.equal(r.entry.status, 'candidate');
  assert.equal(r.rankDate, '2023-05-03');
  assert.equal(r.small.status, 'candidate');
});
test('unregistered edition and incomplete facts do not become zero payments', () => {
  const data = draft(tenant(), lien('2020-01-01'), lien('2023-05-01'));
  assert.equal(housingComparisons(data, rules)[0].rows[0].amount, undefined);
  Object.assign(data, {
    priorityRegion: 'manual',
    priorityDate: '2020-01-01',
    manualLimit: '30000000',
    manualDeposit: '100000000',
    manualSource: 'fixture',
  });
  assert.deepEqual(
    housingComparisons(data, rules).map((x) => x.rows[0].amount),
    [30000000n, 55000000n],
  );
  const pending = draft(tenant(), tenant({ registrationMaintained: '' }), lien('2023-05-01'));
  assert.equal(housingComparisons(pending, rules)[0].rows[0].amount, undefined);
});
test('automatic proration conserves the cap and never duplicates household awards', () => {
  const data = draft(tenant(), tenant(), lien('2023-06-01'));
  data.housingValue = '120000000';
  const [result] = housingComparisons(data, rules);
  assert.deepEqual(
    result.rows.map((x) => x.amount),
    [30000000n, 30000000n],
  );
  const grouped = draft(tenant({ household: 'A' }), tenant({ household: 'A' }), lien('2023-06-01'));
  const [shared] = housingComparisons(grouped, rules);
  assert.equal(shared.groups[0].amount, 55000000n);
  assert.equal(shared.rows[0].amount, undefined);
});
test('deposit increase requires separate priority review', () => {
  const r = reviewTenant(draft(), tenant({}, { events: [{ kind: 'depositIncrease' }] }));
  assert.equal(r.residual.status, 'review');
});
