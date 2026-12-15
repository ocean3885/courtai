const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const example = require('./fixtures/partial-counter.cjs');
const { CostEditor } = load('src/app/litigation-costs/CostEditor.tsx');
const { openStageAllocation, ClaimAllocationSection } = load('src/app/litigation-costs/ClaimAllocationSection.tsx');
const { InputFold } = load('src/app/litigation-costs/InputFold.tsx');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

test('입력 중인 금액이 유효해져도 강제로 닫지 않고 오류가 생기면 다시 펼친다', () => {
  const node = { open: false, closest: () => null };
  function mount(props) {
    const fold = InputFold(props);
    fold.props.ref?.(node);
  }
  mount({ incomplete: true });
  assert.equal(node.open, true);
  mount({ incomplete: false });
  assert.equal(node.open, true);
  node.open = false;
  mount({ incomplete: false });
  assert.equal(node.open, false);
  mount({ warning: true });
  assert.equal(node.open, true);
});

test('일부반소 예제에서 안분 소가와 환급 후 금액을 요약하며 확인이 필요한 비용을 구별한다', () => {
  const { parties, stages } = example();
  const stage = stages[0];
  const label = p => p.name;
  const allocation = renderToStaticMarkup(React.createElement(ClaimAllocationSection, {
    stage, parties, level: '1심', claim: '본소', label, patchStage() {}, renderPartyValues() {},
  }));
  assert.match(allocation.split('</summary>')[0], /청구 4건.*311,706,817원/);
  const cost = stage.costs.find(c => c.kind === '송달료');
  const render = issues => renderToStaticMarkup(React.createElement(CostEditor, {
    cost, stage, parties, stages, label, issues, update() {},
  })).split('</summary>')[0];
  assert.match(render([]), /송달료.*가 외 3명.*30,956원/);
  assert.doesNotMatch(render([]), /data-warning/);
  assert.match(render([{ stageId: stage.id, costId: cost.id, message: '비용 확인' }]), /data-warning="true".*확인 필요/);
});

test('안분 기준 이동 시 요청한 청구만 펼친 뒤 해당 영역으로 스크롤한다', () => {
  const panels = { 'allocation-s0-본소': { open: false }, 'allocation-s0-반소': { open: false } };
  const previous = global.document;
  let scrolled;
  try {
    global.document = { getElementById: id => ({
      querySelector: () => panels[id], scrollIntoView() { assert.equal(panels[id].open, true); scrolled = id; },
    }) };
    openStageAllocation(example().stages[0], '반소');
    assert.equal(scrolled, 'allocation-s0-반소');
    assert.equal(panels['allocation-s0-본소'].open, false);
  } finally {
    if (previous === undefined) delete global.document;
    else global.document = previous;
  }
});

test('공동 청구와 같은 금액을 개별 입력한 경우 복구 후에도 요약에 중복 확인을 표시한다', () => {
  const { parties, stages: [stage] } = example();
  const render = () => renderToStaticMarkup(React.createElement(ClaimAllocationSection, {
    stage, parties, level: '1심', claim: '본소', label: p => p.name, patchStage() {}, renderPartyValues() {},
  })).split('</summary>')[0];
  // 다와 라의 동일 금액은 원고가 달라 겹치지 않는다.
  assert.doesNotMatch(render(), /중복 청구 확인/);
  stage.claimRelations.push({ id: 'dup', plaintiffId: 'a', defendantIds: ['A'], amount: '102385183' });
  assert.match(render(), /data-warning="true".*중복 청구 확인/);
  stage.claimRelations.at(-1).amount = '500000';
  assert.doesNotMatch(render(), /중복 청구 확인/);
});
