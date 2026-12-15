const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const get = name => load('src/app/litigation-costs/' + name + '.ts');
const { createExampleCase, findExamplePlaceholderWarnings } = get('caseSetup');
const { examples } = get('examples');
const { readBackup, workspaceSummary } = get('workspaceTools');

function roundTrip(data) {
  const result = readBackup(JSON.stringify({ data, savedAt: Date.now() })).data;
  workspaceSummary(result.parties, result.stages, result.applicationCosts);
  return result;
}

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

test('비용과 주문의 독립 선택 및 금액·이름 비우기/복원', () => {
  for (const example of examples) for (const costs of [true, false]) for (const orders of [true, false]) {
    const data = roundTrip(createExampleCase(example, { costs, orders, names: true, amounts: true }));
    const original = example.create();
    assert.deepEqual(data.parties, original.parties);
    data.stages.forEach((s, i) => {
      assert.equal(s.costs.length, costs ? original.stages[i].costs.length : 0);
      assert.equal(s.rules.length, orders ? original.stages[i].rules.length : 0);
    });
    if (costs && orders) assert.equal(workspaceSummary(data.parties, data.stages, data.applicationCosts).payableTotal, BigInt(example.original));

    if (costs && orders) {
      const cleared = roundTrip(createExampleCase(example, { costs: true, orders: true, names: false, amounts: false }));
      assert.ok(cleared.parties.every(p => !p.name));
      assert.equal(cleared.stages.length, original.stages.length);
      cleared.stages.forEach((s, i) => {
        assert.equal(s.costs.length, original.stages[i].costs.length);
        assert.equal(s.rules.length, original.stages[i].rules.length);
      });
    }
  }
});

test('findExamplePlaceholderWarnings는 예시 원본 당사자명·금액 잔존 여부를 감지한다', () => {
  const example = examples.find(row => row.id === 'basic-win');
  const data = example.create();
  const initialWarnings = findExamplePlaceholderWarnings(example, data);
  assert.equal(initialWarnings.length, 2);
  assert.match(initialWarnings[0], /당사자명/);
  assert.match(initialWarnings[1], /소가·비용 금액/);

  data.parties.forEach((p, idx) => { p.name = `실제당사자${idx + 1}`; });
  const amountOnlyWarnings = findExamplePlaceholderWarnings(example, data);
  assert.equal(amountOnlyWarnings.length, 1);
  assert.match(amountOnlyWarnings[0], /소가·비용 금액/);

  data.stages[0].value = '40000000';
  assert.deepEqual(findExamplePlaceholderWarnings(example, data), []);
});
