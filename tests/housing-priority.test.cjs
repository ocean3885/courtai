const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { estimateHousing, suggestRegion } = load('src/lib/housing-priority.ts');
const { emptyAuctionCaseV2, emptyAuctionClaimV2, validateAuctionCaseV2 } = load('src/lib/auction-distribution-v2.ts');
const rules = [
  { date: '2023-02-21', region: '1', deposit: '165000000', limit: '55000000', ratio: 5000 },
  { date: '2021-05-11', region: '1', deposit: '150000000', limit: '50000000', ratio: 5000 },
];
const fact = value => ({ value, status: 'verified', source: '' });
function draft(...deposits) {
  return { ...emptyAuctionCaseV2(), priorityDate: '2023-02-21', location: '서울 강남구', housingValue: '300000000',
    creditors: deposits.map((amount, i) => ({ id: String(i), name: String(i), claims: [
      { ...emptyAuctionClaimV2('1', 'housingTenant'), facts: { depositAmount: fact(String(amount)), priorityIncluded: fact('yes') } },
    ] })) };
}
test('inclusive threshold, amendment day and earlier dates', () => {
  const data = draft(165000000, 165000001);
  assert.equal(estimateHousing(data, rules).total, 55000000n);
  data.priorityDate = '2023-02-20';
  assert.equal(estimateHousing(data, rules).total, 0n);
  data.priorityDate = '2021-05-10';
  assert.equal(estimateHousing(data, rules).terms, undefined);
  Object.assign(data, { priorityRegion: 'manual', manualDeposit: '170000000', manualLimit: '30000000', manualSource: 'test' });
  assert.equal(validateAuctionCaseV2(data), true);
  assert.equal(estimateHousing(data, rules).total, 60000000n);
  data.manualLimit = '-1';
  assert.equal(validateAuctionCaseV2(data), false);
});
test('fractional allocation, missing and excluded tenants', () => {
  const data = draft(20000000, 40000000);
  data.housingValue = '80000000';
  assert.deepEqual(estimateHousing(data, rules).rows.map(r => r.amount), [13333333n, 26666666n]);
  const facts = data.creditors[0].claims[0].facts;
  delete facts.priorityIncluded;
  assert.equal(estimateHousing(data, rules).total, undefined);
  facts.priorityIncluded = fact('no');
  assert.equal(estimateHousing(data, rules).total, 40000000n);
});
test('combine household before threshold and limit', () => {
  const data = draft(90000000, 80000000);
  data.creditors.forEach(c => { c.claims[0].facts.household = fact('A'); });
  assert.equal(validateAuctionCaseV2(data), true);
  assert.equal(estimateHousing(data, rules).total, 0n);
  data.creditors[0].claims[0].facts.depositAmount = fact('10000000');
  assert.equal(estimateHousing(data, rules).total, 55000000n);
});
test('ambiguous locations require review', () => {
  assert.equal(suggestRegion('경기도 김포시'), '2');
  assert.equal(suggestRegion('경기도 광주시'), '3');
  assert.equal(suggestRegion('인천광역시 서구'), '');
  assert.equal(suggestRegion('부산광역시 기장군'), '');
});
