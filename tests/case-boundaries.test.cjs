const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { validateLitigationCostCaseData, parseLitigationCostCaseData } = load('src/lib/litigation-cost-validation.ts');
const { restoreLitigationCase } = load('src/app/litigation-costs/caseMigration.ts');
const { loadLitigationCase, saveLitigationCase } = load('src/app/litigation-costs/caseRepository.ts');
const { patchCaseStage, changeAppealValues } = load('src/app/litigation-costs/caseCommands.ts');
const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
const { reviewCosts } = load('src/app/litigation-costs/costReview.ts');
const { reviewAutomaticApplicationCosts } = load('src/app/litigation-costs/applicationCosts.ts');

function fixture() {
  return { court: '', caseNumber: '', applicationDate: '', parties: [
    { id: 'a', name: '', group: '신청인' }, { id: 'b', name: '', group: '피신청인' },
  ], stages: [{ id: 'first', level: '1심', value: '1000', counter: '반소', counterValue: '500', mainValueTarget: '신청인측',
    members: { a: {}, b: {} }, costs: [{ id: 'stamp', payer: 'a', kind: '인지대', paid: '100', refund: '0', shared: false, ids: ['a'] }],
    rules: [{ id: 'r', left: ['a'], right: ['b'], claim: '본소와 반소', scope: '1심 비용', mode: '2측 전부 부담' }],
  }], applicationCosts: [] };
}

test('구조가 손상된 저장 자료와 미래 버전은 거부하고 미완성 값은 허용한다', () => {
  const valid = fixture();
  for (const mutate of [
    data => { data.stages = [null]; }, data => { data.stages = [{}]; },
    data => { data.parties = [null]; }, data => { data.parties[0].name = 123; },
    data => { data.stages[0].costs = [null]; }, data => { data.stages[0].members.a = null; },
    data => { data.stages[0].rules[0].left = 'a'; }, data => { data.stages[0].costs[0].paid = '100원'; },
    data => { data.parties.push(data.parties[0]); }, data => { data.schemaVersion = 2; },
    data => { data.stages[0].costs[0].ids = ['missing-party']; },
  ]) {
    const bad = structuredClone(valid); mutate(bad);
    assert.equal(validateLitigationCostCaseData(bad), false);
    assert.equal(parseLitigationCostCaseData(bad), null);
  }
  valid.stages[0].costs[0].paid = '';
  assert.equal(validateLitigationCostCaseData(valid), true);
  assert.doesNotThrow(() => calculateLitigationCosts(valid.parties, restoreLitigationCase(valid).stages, []));
});

test('기존 자료는 읽을 때만 정규화하며 금액·귀속·계산 결과와 원본을 보존한다', () => {
  const old = fixture(), original = structuredClone(old);
  const before = calculateLitigationCosts(old.parties, old.stages, []);
  const restored = restoreLitigationCase(old);
  assert.equal(restored.schemaVersion, 1);
  assert.equal(restored.stages[0].costs[0].claim, '본소');
  assert.equal(restored.stages[0].costs[0].paid, '100');
  assert.deepEqual(calculateLitigationCosts(restored.parties, restored.stages, []).settlements, before.settlements);
  assert.deepEqual(old, original);
  assert.deepEqual(restoreLitigationCase(restored), restored);
  const changed = patchCaseStage(restored.stages, 'first', { number: '2026가단1' });
  assert.equal(changed[0].costs, restored.stages[0].costs, '일반 필드 변경은 비용을 변환하지 않음');
  assert.equal(restored.stages[0].number, '');
});

test('잘못된 불러오기·저장은 상태 반영 전 실패하고 정상 요청만 수행한다', async () => {
  const draft = fixture(), original = structuredClone(draft);
  const corruptFetch = async () => new Response(JSON.stringify({ id: 14, data: { ...draft, stages: [null] } }));
  await assert.rejects(() => loadLitigationCase('14', corruptFetch), /기존 입력은 유지/);
  assert.deepEqual(draft, original);
  let called = false;
  await assert.rejects(() => saveLitigationCase(null, { ...draft, stages: [null] }, async () => { called = true; }), /구조/);
  assert.equal(called, false);
  const result = await saveLitigationCase(14, draft, async (url, options) => {
    assert.equal(url, '/api/litigation-costs/14');
    assert.equal(options.method, 'PATCH');
    assert.equal(JSON.parse(options.body).schemaVersion, 1);
    return new Response(JSON.stringify({ id: 14 }));
  });
  assert.equal(result.id, 14);
});

test('모든 당사자를 일부반소로 지정하면 계산 함수를 직접 호출해도 본안·신청비용·정산 결과를 반환하지 않는다', () => {
  const data = restoreLitigationCase(fixture());
  data.stages[0].partialCounter = { counterPlaintiffIds: ['b'], counterDefendantIds: ['a'] };
  const result = calculateLitigationCosts(data.parties, data.stages, []);
  assert.equal(result.supported, false);
  assert.match(result.errors.join(' '), /일부반소/);
  assert.deepEqual(result.main.lines, []);
  assert.deepEqual(result.application.lines, []);
  assert.deepEqual(result.settlements, []);
  assert.deepEqual(result.main.expenses, []);
  assert(reviewCosts(data.stages, data.parties).errors.length);
  assert(reviewAutomaticApplicationCosts([], data.parties, data.stages).errors.length);
});

test('항소 변경 명령은 입력을 변형하지 않고 청구별 소가·당사자 지위를 함께 갱신한다', () => {
  const data = restoreLitigationCase(fixture());
  const stage = data.stages[0], original = structuredClone(stage);
  const appeal = { main: { plaintiff: { partyIds: ['a'], amount: '100' }, defendant: { partyIds: [], amount: '' } },
    counter: { plaintiff: { partyIds: ['b'], amount: '200' }, defendant: { partyIds: [], amount: '' } } };
  const patch = changeAppealValues(stage, appeal, data.parties);
  assert.equal(patch.value, '100'); assert.equal(patch.counterValue, '200');
  assert.equal(patch.members.a.role, '항소인 겸 피항소인');
  assert.equal(patch.members.b.role, '항소인 겸 피항소인');
  assert.deepEqual(stage, original);
});

test('분리한 입력 컴포넌트와 초안 훅은 실제 React 렌더러에서 함께 렌더링된다', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const Form = load('src/app/litigation-costs/PartyForm.tsx').default;
  const html = renderToStaticMarkup(React.createElement(Form));
  assert(html.includes('사건·당사자'));
  assert(html.includes('소송비용액확정신청'));
  assert(html.includes('신청인측 인지대'));
  const Statement = load('src/app/litigation-costs/CostStatementModal.tsx').CostStatementModal;
  const data = restoreLitigationCase(fixture());
  data.stages[0].partialCounter = { counterPlaintiffIds: ['b'], counterDefendantIds: ['a'] };
  const blocked = renderToStaticMarkup(React.createElement(Statement, {
    ...data, label: party => party.id, onClose() {},
  }));
  assert(blocked.includes('일부반소'));
  assert(!blocked.includes('cost-statement-printable'));
});
