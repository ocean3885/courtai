const assert = require('node:assert/strict');
const { test } = require('node:test');
const load = require('./load-ts.cjs')();
const { right, scenario } = require('./auction-c1-audit.cjs');
const { planInput } = require('./fixtures/auction-plan-input.cjs');
const { resolvePoolFunds } = load('src/lib/auction/pool-funds.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { intakeSave, readIntakeRecord } = load('src/lib/auction/intake.ts');
const { prepareSave } = load('src/lib/auction/storage.ts');
const { baseline } = load('src/lib/auction/standards.ts');
const { distributionPages, distributionHwpx } = load('src/app/auction-distribution/distributionSheet.ts');
const { distributionEntries } = load('src/app/auction-distribution/distributionEntries.ts');
const { readZipEntries } = load('src/lib/zip-writer.ts');
const fact = value => ({ value, status: 'verified', source: '테스트' });
const pool = (id, patch = {}) => ({
  id, label: '목록 ' + id, salePrice: '', otherProceeds: '0', enforcementCost: '',
  ratio: '', recipient: '소유자 갑', recipientRole: '소유자', ...patch,
});
const review = input => reviewDistribution(prepareCaseForReview(input));
function requireDraft(result) {
  assert.ok(result.draft, [...result.issues, ...result.reviews.flatMap(row => row.issues)].join(' / '));
  return result.draft;
}

test('사례 14의 배정 재원이 확인됐다고 가정하고 가압류와 신청인 잉여금을 분리한다', () => {
  const plan = require('./fixtures/auction-plans.json').find(item => item.id === 14);
  const data = { ...planInput(plan), auctionType: 'formal' };
  // The PDF does not show cost or tax attribution by property. Test one stated allocation
  // with the entire property tax in A, without pretending these are the source inputs.
  data.distributionPools = { mode: 'manual', pools: [
    pool('A', { label:'목록 1', salePrice: '6478168', otherProceeds:'11506', enforcementCost: '1919578' }),
    pool('B', { label:'그 밖의 목록', salePrice: '6767832', enforcementCost: '0', recipient: '신청인 갑', recipientRole: '신청인' }),
  ] };
  for (const creditor of data.creditors) creditor.claims[0].poolLinks = [{ poolId: 'A' }];
  const result = review(data);
  const draft = requireDraft(result);
  assert.deepEqual(draft.rows.map(row => row.paid), [20210n, 4549886n]);
  assert.equal(draft.deposit, 4549886n);
  assert.equal(draft.remainder, 6767832n);
  const [a, b] = result.pools;
  assert.equal(distributionEntries(a.input, a.result).creditors[1].percent, '16.44 %');
  assert.deepEqual(distributionEntries(b.input, b.result, b.recipient).surpluses.map(row => [row.name,row.reason,row.amount]),
    [['신청인 갑', '신청인', 6767832n]]);
  const saved = prepareSave(intakeSave(data, baseline.revision));
  const reopened = readIntakeRecord(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(review(reopened.data).draft, draft);
  assert.equal(saved.snapshot.pools[1].result.draft.remainder, '6767832');
  const pages = distributionPages(data, result);
  assert.equal(pages.filter(page => page.table).length, 2);
  const xml = new TextDecoder().decode(readZipEntries(distributionHwpx(pages))
    .find(file => file.name === 'Contents/section0.xml').data);
  for (const value of ['청산을 위한 형식적 경매', '목록 1 · 배당표', '그 밖의 목록 · 배당표', '4,549,886', '6,767,832', '신청인 갑'])
    assert.ok(xml.includes(value), value);
  data.distributionPools.pools[1].recipient = '';
  assert.match(review(data).issues.join(' '), /귀속자/);
});

test('법원 확정 비율은 매각대금과 비용을 각각 안분하며 기타재원은 확인한 금액을 사용한다', () => {
  const data = scenario([], { salePrice: '101', otherProceeds: '5', enforcementCost: '11' });
  const pools = [
    pool('a', { ratio: '3', otherProceeds:'2' }),
    pool('b', { ratio: '2', otherProceeds:'3' }),
  ];
  data.distributionPools = { mode:'ratio', pools };
  const values = () => resolvePoolFunds(data).amounts.map(item => [item.pool.id, item.sale, item.cost, item.available]).sort();
  const expected = [['a',61n,7n,56n],['b',40n,4n,39n]];
  assert.deepEqual(values(), expected);
  data.distributionPools.pools = [...pools].reverse();
  assert.deepEqual(values(), expected);
  data.distributionPools.pools[1].otherProceeds = '3';
  assert.match(resolvePoolFunds(data).issue, /합계/);
});

test('공동저당은 선순위 공제 후 경매대가로 한 번만 분담하고 후순위에 잔액을 남긴다', () => {
  const data = scenario([
    right('mortgage', { registrationDate:'2020-01-01', securedPrincipal:'30000000' }),
    right('mortgage', { registrationDate:'2021-01-01', jointMortgage:'yes', securedPrincipal:'35000000' }),
    right('general'),
    right('general'),
  ], { salePrice:'100000000', otherProceeds:'0', enforcementCost:'0', ownerName:'갑', debtorName:'갑' });
  const pools = [pool('a', { ratio:'6' }), pool('b', { ratio:'4' })];
  data.distributionPools = { mode:'ratio', pools, jointConfirmed:true };
  const [senior, joint, lowerA, lowerB] = data.creditors.map(c => c.claims[0]);
  senior.poolLinks = lowerA.poolLinks = [{poolId:'a'}];
  lowerB.poolLinks = [{poolId:'b'}];
  joint.poolLinks = [
    {poolId:'a', registrationDate:'2021-01-01'},
    {poolId:'b', registrationDate:'2021-03-01'},
  ];
  const result = review(data);
  requireDraft(result);
  assert.deepEqual(result.pools.map(item => [item.joint.capacity, item.joint.allocation]), [[30000000n,15000000n],[40000000n,20000000n]]);
  assert.deepEqual(result.pools.map(item => item.result.draft.rows.map(row => row.paid)),
    [[30000000n,15000000n,15000000n],[20000000n,20000000n]]);
  data.distributionPools.pools = [...pools].reverse();
  assert.deepEqual(review(data).pools.map(item => item.joint.allocation), [20000000n,15000000n]);
  data.distributionPools.jointConfirmed = false;
  assert.equal(review(data).draft, undefined);
  data.distributionPools.jointConfirmed = true;
  joint.facts.jointMortgage = fact('no');
  assert.match(review(data).issues.join(' '), /공동저당/);
  joint.facts.jointMortgage = fact('yes');
  lowerA.poolLinks = [{poolId:'누락'}];
  assert.match(review(data).issues.join(' '), /연결/);
});

test('사례 10은 당해세 한 건을 안분하고 같은 농협의 별도 근저당 4건을 각 목록에서 배당한다', () => {
  const plan = require('./fixtures/auction-plans.json').find(item => item.id === 10);
  const mortgages = plan.rows.slice(1).sort((a, b) => a.label.localeCompare(b.label));
  const data = planInput(plan);
  const salePrices = [125790000, 144210000, 83200000, 70020000];
  const interests = [152660, 174595, 77764, 29736];
  // Only the cost for property 3 was independently confirmed.
  const costs = [2503520, 2583111, 2503519, 2431164];
  data.distributionPools = { mode: 'manual', pools: mortgages.map((row, index) => pool(row.label, {
    label: row.label,
    salePrice: String(salePrices[index]),
    otherProceeds: String(interests[index]),
    enforcementCost: String(costs[index]),
  })) };
  const tax = data.creditors[0].claims[0];
  tax.poolLinks = mortgages.map(row => ({ poolId: row.label }));
  tax.poolTaxMode = 'ratio';
  const receipts = { 목록1: '11440', 목록2: '11441', 목록3: '11442', 목록4: '11444' };
  for (const creditor of data.creditors.slice(1)) {
    const label = creditor.name;
    creditor.name = '전주농업협동조합';
    const [claim] = creditor.claims;
    claim.debtKey = '계약-' + label;
    claim.facts.registrationReceipt = fact(receipts[label]);
    claim.poolLinks = [{ poolId: label }];
  }
  const result = review(data);
  const draft = requireDraft(result);
  assert.equal(draft.distributed, BigInt(plan.net));
  assert.equal(draft.remainder, 0n);
  assert.equal(result.sharedTax.total, 6576100n);
  const allocations = [1962482n, 2254413n, 1284179n, 1075026n];
  assert.deepEqual(result.pools.map(item => item.result.taxAllocation.amount), allocations);
  assert.deepEqual(draft.rows.filter(row => row.kind === 'propertyTax').map(row => row.paid), allocations);
  assert.equal(result.reviews[0].reported, 6576100n);
  assert.equal(result.reviews[0].admitted, 6576100n);
  assert.deepEqual(result.pools.map(item => {
    assert.equal(item.joint, undefined);
    const entry = distributionEntries(item.input, item.result).creditors.find(e => e.row.kind === 'mortgage');
    assert.equal(entry.maximum, 216000000n);
    assert.equal(entry.reported, 213528375n);
    return [item.id, entry.row.paid, entry.percent];
  }), mortgages.map(row => [row.label, BigInt(row.paid), row.percent + ' %']));
  assert.equal(draft.payouts.find(row => row.name === '전주농업협동조합').amount, 407057341n);

  const pages = distributionPages(data, result);
  const xml = new TextDecoder().decode(readZipEntries(distributionHwpx(pages))
    .find(file => file.name === 'Contents/section0.xml').data);
  assert.equal(xml.split('6,576,100원').length - 1, 1);
  assert.ok(xml.includes('이 물건의 당해세 부담액 · 1,284,179원'));

  tax.poolTaxMode = 'manual';
  assert.match(review(data).issues.join(' '), /부담액을 모두 입력/);
  tax.poolLinks.forEach((link, i) => { link.taxShare = String(allocations[i]); });
  assert.deepEqual(requireDraft(review(data)), draft);
  const saved = prepareSave(intakeSave(data, baseline.revision));
  assert.equal(saved.snapshot.sharedTax.total, '6576100');
  assert.equal(saved.snapshot.pools[2].result.taxAllocation.amount, '1284179');
  const reopened = readIntakeRecord(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(requireDraft(review(reopened.data)), draft);
  tax.poolLinks[0].taxShare = String(allocations[0] + 1n);
  assert.match(review(data).issues.join(' '), /부담액 합계/);
  tax.poolLinks[1].taxShare = String(allocations[1] - 1n);
  const shifted = requireDraft(review(data)).rows.filter(row => row.kind === 'mortgage').map(row => row.paid);
  assert.deepEqual(shifted, mortgages.map((row, i) => BigInt(row.paid) + [-1n, 1n, 0n, 0n][i]));

  tax.poolTaxMode = 'ratio';
  tax.facts.collectionAmount = fact('6576099');
  const capped = review(data);
  assert.equal(capped.draft, undefined);
  assert.ok(capped.reviews.some(row => row.issues.some(issue => issue.includes('교부청구로 전액'))));
});

test('당해세 안분의 동률 단수는 재원 순서와 무관하며 0원 부담 재원에는 배당 행을 만들지 않는다', () => {
  const data = scenario([right('localTax', {
    propertyTax: 'yes', taxItem: '재산세', taxPrincipal: '1', collectionAmount: '1',
  }, { claimedPrincipal: '1' })], { salePrice: '200', otherProceeds: '0', enforcementCost: '0' });
  data.distributionPools = { mode: 'ratio', pools: [pool('b', { ratio: '1' }), pool('a', { ratio: '1' })] };
  const tax = data.creditors[0].claims[0];
  tax.poolLinks = [{ poolId: 'b' }, { poolId: 'a' }];
  assert.match(review(data).issues.join(' '), /배분 방식을 선택/);
  tax.poolTaxMode = 'ratio';
  const initial = review(data);
  assert.deepEqual(requireDraft(initial).rows.map(row => row.paid), [1n]);
  assert.deepEqual(initial.pools.map(item => [item.id, item.result.taxAllocation.amount]), [['b', 0n], ['a', 1n]]);
  data.distributionPools.pools.reverse();
  const reversed = review(data);
  assert.deepEqual(requireDraft(reversed), requireDraft(initial));
  assert.deepEqual(reversed.pools.map(item => [item.id, item.result.taxAllocation.amount]), [['a', 1n], ['b', 0n]]);
  assert.equal(reversed.reviews[0].excluded, false);
});
