const test = require('node:test');
const assert = require('node:assert/strict');
const example = require('./fixtures/partial-counter.cjs');
const load = require('./load-ts.cjs')();
const { priorAllocation, sumPatch, allocationSums, relationSummary, individualPatch } =
  load('src/app/litigation-costs/allocationReuse.ts');

test('일부반소 합계는 공동 지급액을 한 번만 포함하고 기본 전환은 당사자별로 계산한다', () => {
  const { stages: [first], parties } = example();
  first.claimRelations[0].amount = '102385184';
  const { total, totals } = relationSummary(first, parties, '본소');
  assert.equal(total, 311706818n);
  assert.equal(totals.get('A'), total);
  assert.equal(totals.get('B'), total);
  assert.equal(totals.get('a'), 102385184n);
  assert.deepEqual(sumPatch(first, '본소', total), { value: '311706818' });
  assert.equal(relationSummary(first, parties, '반소').total, 24257250n);
  const basic = { ...first, ...individualPatch(first, '본소', new Map([...totals].map(([id, n]) => [id, String(n)]))) };
  assert.equal(first.members.a.value, '102385183');
  assert.equal(basic.members.a.value, '102385184');
  assert.deepEqual(allocationSums(basic, parties, '본소').map(x => x.total), [total]);
  assert.equal(basic.counterClaimRelations, first.counterClaimRelations);
  first.claimRelations[0].amount = '';
  assert.equal(relationSummary(first, parties, '본소'), undefined);
});

test('상소 불복금액과 신규 반소 소가, 직접 입력을 서로 덮어쓰지 않는다', () => {
  const { stages: [, appeal] } = example();
  assert.equal(sumPatch(appeal, '본소', 500n), undefined);
  const cassation = { ...appeal, level: '상고심', cassationValues: appeal.appealValues, appealValues: undefined };
  assert.equal(sumPatch(cassation, '반소', 500n), undefined);
  delete cassation.cassationValues;
  assert.deepEqual(sumPatch(cassation, '반소', 500n), { counterValue: '500' });
  assert.equal(sumPatch(cassation, '본소', 10n ** 16n), undefined);
  appeal.appealCounterMode = 'new';
  appeal.appealCounterFiling = { number: '123', value: '300' };
  assert.deepEqual(sumPatch(appeal, '반소', 500n), { appealCounterFiling: { number: '123', value: '500' } });
});

test('불참 당사자의 청구는 제외하고 공동 청구를 임의로 분할하지 않는다', () => {
  const { stages: [first, appeal], parties } = example();
  delete appeal.members.d;
  assert.equal(priorAllocation(first, appeal, parties, '본소', false).available.length, 3);
  delete appeal.members.B;
  assert.equal(priorAllocation(first, appeal, parties, '본소', false).available.length, 0);
  assert.equal(first.claimRelations.length, 4);
  appeal.partialCounter.counterDefendantIds = ['a'];
  assert.equal(priorAllocation(first, appeal, parties, '반소', false).available.length, 0);
  assert.equal(priorAllocation(first, appeal, parties, '반소', true).available.length, 1);
  assert.deepEqual(appeal.partialCounter.counterDefendantIds, ['a']);
  appeal.appealCounterMode = 'new';
  assert.equal(priorAllocation(first, appeal, parties, '반소', true), undefined);
});

test('기본 입력 재사용 시 선택한 금액만 바꾸고 보관된 상세표와 타 심급 자료를 유지한다', () => {
  const { stages: [first, appeal], parties } = example();
  first.useClaimRelations = false;
  first.members.a.value = '1234';
  const { values, rows } = priorAllocation(first, appeal, parties, '본소', false);
  assert.equal(rows.length, 0);
  const next = { ...appeal, ...individualPatch(appeal, '본소', new Map([['a', values.get('a')]])) };
  assert.equal(next.members.a.value, '1234');
  assert.equal(next.members.b, appeal.members.b);
  assert.equal(next.claimRelations, appeal.claimRelations);
  assert.equal(next.appealValues, appeal.appealValues);
  assert.equal(next.costs, appeal.costs);
  assert.equal(next.rules, appeal.rules);
});
