const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const get = name => load('src/app/litigation-costs/' + name + '.ts');
const { createConfiguredCase, createExampleCase } = get('caseSetup');
const { examples } = get('examples');
const { readBackup, workspaceSummary } = get('workspaceTools');
const config = { applicants: 2, opponents: 1, plaintiff: '피신청인측', claim: '일부반소', selected: ['상고심', '1심', '항소심'] };
function roundTrip(data) {
  const result = readBackup(JSON.stringify({ data, savedAt: Date.now() })).data;
  workspaceSummary(result.parties, result.stages, result.applicationCosts);
  return result;
}

test('직접 구성은 심급 순서와 원고 측을 적용하고 반소 참여자와 상소 범위는 비워 둔다', () => {
  const data = roundTrip(createConfiguredCase(config));
  const [first, appeal, last] = data.stages;
  assert.deepEqual(data.stages.map(s => s.level), ['1심', '항소심', '상고심']);
  assert.equal(first.members.b.role, '원고');
  assert.equal(first.members.a.role, '피고');
  assert.deepEqual(first.partialCounter.counterPlaintiffIds, []);
  assert.equal(appeal.appealValues.counter.appellantSide, '미선택');
  assert.equal(last.cassationValues.main.appellantSide, '미선택');
  for (const invalid of [{ applicants: 1 }, { opponents: 499 }, { opponents: 0 }, { selected: [] }])
    assert.throws(() => createConfiguredCase({ ...config, ...invalid }));
  const single = roundTrip(createConfiguredCase({ ...config, selected: ['항소심'], claim: '본소만' }));
  assert.equal(single.stages[0].counter, '');
  assert.equal(single.stages[0].appealValues.counter, undefined);
});

test('모든 예시의 기본 서식에서 이름, 금액, 증빙, 주문을 제거하고 원본을 보존한다', () => {
  for (const example of examples) {
    const original = example.create();
    const data = roundTrip(createExampleCase(example));
    assert.ok(data.parties.every(p => !p.name));
    assert.ok(data.stages.every(s => !s.rules.length && !s.number && !s.counterNumber));
    assert.doesNotMatch(JSON.stringify(data), /"(value|counterValue|amount|paid|recognized|before|after|evidence|refund)":"[^"0]/);
    assert.deepEqual(example.create(), original);
  }
});

test('비용과 주문의 독립 선택 및 금액 포함 복원', () => {
  for (const example of examples) for (const costs of [true, false]) for (const orders of [true, false]) {
    const data = roundTrip(createExampleCase(example, { costs, orders, names: true, amounts: true }));
    const original = example.create();
    assert.deepEqual(data.parties, original.parties);
    data.stages.forEach((s, i) => {
      assert.equal(s.costs.length, costs ? original.stages[i].costs.length : 0);
      assert.equal(s.rules.length, orders ? original.stages[i].rules.length : 0);
    });
    if (costs && orders) assert.equal(workspaceSummary(data.parties, data.stages, data.applicationCosts).payableTotal, BigInt(example.original));
  }
});
