const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { reviewCosts, money, stageEffectiveValue, counterEffectiveValue } = load('src/app/litigation-costs/costReview.ts');

const parties = ['a1', 'a2', 'b1', 'b2'].map((id, i) => ({ id, name: id, group: i < 2 ? '신청인' : '피신청인' }));
function fixture(claim) {
  return { id: 'appeal', level: '항소심', number: '', value: '10000000', counterValue: '20000000', counter: '반소',
    mainValueTarget: '신청인측', useIndividualValues: true, useCounterIndividualValues: true, allocationByClaim: true,
    members: {
      a1: { value: '300', counterValue: '100' }, a2: { value: '100', counterValue: '300' },
      b1: { value: '100', counterValue: '300' }, b2: { value: '300', counterValue: '100' },
    },
    costs: [{ id: 'delivery', kind: '송달료', payer: 'b1', ids: ['b1', 'b2'], shared: true,
      paid: '1600', refund: '0', method: '안분', opponentMethod: '안분', claim, claimSplit: '균분' }],
    rules: ['본소', '반소'].map(claim => ({ id: claim, claim, scope: '항소심 비용',
      left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '1측 전부 부담', leftMethod: '안분', rightMethod: '안분' })),
  };
}
const lines = result => result.lines.map(line => [line.owner, line.debtor, money(line.amount)]);

test('청구별 안분은 양측 모두 해당 청구의 금액을 사용하고 심급 소가는 유지한다', () => {
  const s = fixture('본소');
  const main = reviewCosts([s], parties);
  assert.deepEqual(main.errors, []);
  assert.deepEqual(lines(main), [['b1', 'a1', '300원'], ['b1', 'a2', '100원'], ['b2', 'a1', '900원'], ['b2', 'a2', '300원']]);
  assert.deepEqual([...main.ownerTotals].map(([id, value]) => [id, money(value)]), [['b1', '400원'], ['b2', '1,200원']]);
  s.costs[0].claim = '반소';
  const counter = reviewCosts([s], parties);
  assert.deepEqual(counter.errors, []);
  assert.deepEqual(lines(counter), [['b1', 'a1', '300원'], ['b1', 'a2', '900원'], ['b2', 'a1', '100원'], ['b2', 'a2', '300원']]);
  assert.equal(stageEffectiveValue(s), 10000000n);
  assert.equal(counterEffectiveValue(s), 20000000n);
});

test('공통비용은 청구별 배분 후 각 청구의 귀속자·상대방 비율을 적용한다', () => {
  const s = fixture('공통');
  const result = reviewCosts([s], parties);
  assert.deepEqual(result.errors, []);
  const byOwner = id => result.lines.filter(line => line.owner === id).map(line => money(line.amount));
  assert.deepEqual(byOwner('b1'), ['150원', '50원', '150원', '450원']);
  assert.deepEqual(byOwner('b2'), ['450원', '150원', '50원', '150원']);
  assert.deepEqual([...result.ownerTotals].map(([id, value]) => [id, money(value)]), [['b1', '800원'], ['b2', '800원']]);
});

test('기존 저장 사건은 종전 안분 방식을 유지하고 청구별 전환 후에는 누락 금액을 추정하지 않는다', () => {
  const s = fixture('본소');
  delete s.allocationByClaim;
  const legacy = reviewCosts([s], parties);
  assert.deepEqual(legacy.errors, []);
  assert.deepEqual(lines(legacy), [['b1', 'a1', '900원'], ['b1', 'a2', '300원'], ['b2', 'a1', '300원'], ['b2', 'a2', '100원']]);
  assert.deepEqual(lines(reviewCosts([JSON.parse(JSON.stringify(s))], parties)), lines(legacy));
  s.allocationByClaim = true;
  s.members.b2.value = '';
  assert.match(reviewCosts([s], parties).errors.join(' '), /당사자별 소가/);
});
