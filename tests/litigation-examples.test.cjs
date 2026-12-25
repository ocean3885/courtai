const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-ts.cjs')();
const { examples, categories, searchExamples } = load('src/app/litigation-costs/examples.ts');
const { restoreLitigationCase } = load('src/app/litigation-costs/caseMigration.ts');
const { workspaceSummary } = load('src/app/litigation-costs/workspaceTools.ts');
const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
const { CostStatementModal } = load('src/app/litigation-costs/CostStatementModal.tsx');
const { buildCostStatementHwpx } = load('src/app/litigation-costs/costStatementHwpx.ts');
const { readZipEntries } = load('src/lib/zip-writer.ts');

test('사례 선택 목록은 고유 주소와 판결 주문, 분류, 검색어를 지원한다', () => {
  assert.equal(new Set(examples.map(row => row.id)).size, examples.length);
  assert.ok(examples.length >= 21);
  for (const category of categories) assert.ok(searchExamples('', category).length);
  assert.deepEqual(searchExamples('본소에대한부분', '본소·반소').map(row => row.id), ['counter-separate']);
  assert.deepEqual(searchExamples('각자 부담').map(row => row.id), ['after-appeal']);
  assert.deepEqual(searchExamples('공동으로').map(row => row.id), ['partial-counter']);
  assert.equal(searchExamples('상고심', '단독 1심').length, 0);
});

for (const row of examples) {
  test(`연습용 ${row.title} · 초기화, 상환액 및 계산서 대조`, () => {
    const draft = row.create();
    const saved = JSON.parse(JSON.stringify(draft));
    draft.parties[0].name = '수정';
    draft.stages[0].costs[0].paid = '1';
    assert.deepEqual(JSON.parse(JSON.stringify(row.create())), saved);
    const data = restoreLitigationCase(saved);
    assert.ok(data);
    const { parties, stages, applicationCosts } = data;
    assert.equal(data.caseNumber, '');
    assert.ok(stages.every(s => !s.number && !s.counterNumber));
    const summary = workspaceSummary(parties, stages, applicationCosts);
    assert.deepEqual(summary.issues, []);
    assert.equal(summary.payableTotal, BigInt(row.original));
    const calculation = calculateLitigationCosts(parties, stages, applicationCosts);
    const props = { ...data, calculation, label: p => p.name, onClose() {} };
    const print = renderToStaticMarkup(React.createElement(CostStatementModal, props));
    const body = readZipEntries(buildCostStatementHwpx(props)).find(e => e.name === 'Contents/section0.xml');
    const xml = new TextDecoder().decode(body.data);
    for (const { payable } of calculation.settlements) {
      assert.equal(payable.d, 1n);
      const amount = payable.n.toLocaleString('ko-KR');
      assert.ok(print.includes(amount), amount);
      assert.ok(xml.includes(amount), amount);
    }
  });
}
