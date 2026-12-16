const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const load = require('./load-ts.cjs')();

const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
const { reviewCosts, money } = load('src/app/litigation-costs/costReview.ts');
const { claimOpponentIds } = load('src/app/litigation-costs/relationValues.ts');
const { parseLitigationCostCaseData } = load('src/lib/litigation-cost-validation.ts');
const { ClaimRelationInput } = load('src/app/litigation-costs/ClaimRelationInput.tsx');
const { CostEditor } = load('src/app/litigation-costs/CostEditor.tsx');

function component(file) {
  const source = ts.transpileModule(fs.readFileSync(`src/app/litigation-costs/${file}.tsx`, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  vm.runInThisContext('(function(require,module,exports){' + source + '\n})')(name => {
    if (name === './CostStatementModal') return { CostStatementModal: () => null };
    if (name.startsWith('./')) return load('src/app/litigation-costs/' + name.slice(2) + '.ts');
    return require(name);
  }, mod, mod.exports);
  return mod.exports[file];
}

const View = component('CostReview');
const Statement = component('CostStatementModal');

function nodes(node, predicate) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(n => nodes(n, predicate));
  if (typeof node.type === 'function') return nodes(node.type(node.props), predicate);
  return [...(predicate(node) ? [node] : []), ...nodes(node.props?.children, predicate)];
}
const text = markup => markup.replace(/<[^>]*>/g, '');

const fourParties = [
  { id: 'a1', name: '박경임', group: '신청인' },
  { id: 'a2', name: '박경순', group: '신청인' },
  { id: 'b1', name: '박관수', group: '피신청인' },
  { id: 'b2', name: '이보순', group: '피신청인' },
];

test('매트릭스는 1:N에서 세로 표, 2×2 이상에서 2차원 표로 전환하고 빈 칸 0원 채우기와 실시간 합계를 표시한다', () => {
  // 1명 × 3명 → 세로 표
  const oneByThree = [
    { id: 'p1', name: '원고', group: '신청인' },
    { id: 'd1', name: '피고1', group: '피신청인' },
    { id: 'd2', name: '피고2', group: '피신청인' },
    { id: 'd3', name: '피고3', group: '피신청인' },
  ];
  let stage = {
    id: 's1', level: '1심', number: '', value: '60000000', mainValueTarget: '신청인측',
    members: Object.fromEntries(oneByThree.map(p => [p.id, {}])),
    claimRelations: [{ id: 'c1', plaintiffId: 'p1', defendantIds: ['d1'], amount: '20000000' }],
    costs: [], rules: [],
  };
  const verticalMarkup = renderToStaticMarkup(React.createElement(ClaimRelationInput, {
    stage, parties: oneByThree, label: p => p.name,
    changeScope() {}, change() {},
  }));
  assert.match(verticalMarkup, /상대 피고/);
  assert.doesNotMatch(verticalMarkup, /원고 \\ 피고/);

  // 2명 × 2명 → 2차원 매트릭스 + 원고별/피고별/안분 소가 합계 + 빈 칸 0원 채우기
  stage = {
    id: 's1', level: '1심', number: '', value: '50000000', mainValueTarget: '신청인측',
    members: Object.fromEntries(fourParties.map(p => [p.id, {}])),
    claimRelations: [
      { id: 'r1', plaintiffId: 'a1', defendantIds: ['b1'], amount: '30000000' },
      { id: 'r2', plaintiffId: 'a2', defendantIds: ['b2'], amount: '10000000' },
    ],
    costs: [], rules: [],
  };
  const renderMatrix = () => ClaimRelationInput({
    stage, parties: fourParties, label: p => p.name,
    changeScope: allocateToClaimOpponents => { stage = { ...stage, allocateToClaimOpponents }; },
    change: claimRelations => { stage = { ...stage, claimRelations }; },
  });
  const matrixMarkup = renderToStaticMarkup(renderMatrix());
  assert.match(matrixMarkup, /원고 \\ 피고/);
  assert.match(matrixMarkup, /원고별 합계/);
  assert.match(matrixMarkup, /피고별 합계/);
  assert.match(matrixMarkup, /40,000,000원/);
  assert.match(matrixMarkup, /1심 본소 전체 소가\(50,000,000원\) 기준/);

  const fillButton = nodes(renderMatrix(), n => n.type === 'button' && n.props.children === '빈 칸 0원 채우기')[0];
  assert(fillButton);
  fillButton.props.onClick();
  assert.equal(stage.claimRelations.length, 4);
  assert.equal(stage.claimRelations.filter(r => r.amount === '0').length, 2);
});

test('청구 상대방 한정 옵션은 명시적 0원 칸을 청구 상대방으로 취급하지 않는다', () => {
  const stage = {
    id: 's1', level: '1심', number: '', value: '8000', mainValueTarget: '신청인측',
    allocateToClaimOpponents: true,
    members: Object.fromEntries(fourParties.map(p => [p.id, {}])),
    claimRelations: [
      { id: 'r1', plaintiffId: 'a1', defendantIds: ['b1'], amount: '3000' },
      { id: 'r2', plaintiffId: 'a1', defendantIds: ['b2'], amount: '0' },
      { id: 'r3', plaintiffId: 'a2', defendantIds: ['b1'], amount: '3000' },
      { id: 'r4', plaintiffId: 'a2', defendantIds: ['b2'], amount: '2000' },
    ],
    rules: [{ id: 'rule', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '2측 전부 부담', scope: '1심 비용', leftMethod: '균분', rightMethod: '균분' }],
    costs: [
      { id: 'f1', payer: 'a1', ids: ['a1'], kind: '변호사보수', paid: '50000', refund: '0', shared: false, method: '', title: '', evidence: '' },
      { id: 'f2', payer: 'a2', ids: ['a2'], kind: '변호사보수', paid: '50000', refund: '0', shared: false, method: '', title: '', evidence: '' },
    ],
  };

  assert.deepEqual([...claimOpponentIds(stage, 'a1', fourParties)], ['b1']);
  assert.deepEqual([...claimOpponentIds(stage, 'b2', fourParties)], ['a2']);

  const r = reviewCosts([stage], fourParties);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(
    r.lines.map(l => [l.owner, l.debtor, money(l.amount)]),
    [
      ['a1', 'b1', '50,000원'],
      ['a2', 'b1', '30,000원'],
      ['a2', 'b2', '20,000원'],
    ],
  );

  // 송달료(균분)에서도 명시적 0원 상대방(b2)으로는 배분되지 않음
  stage.costs = [{ id: 'd1', payer: 'a1', ids: ['a1'], kind: '송달료', paid: '50000', refund: '0', shared: false, method: '', title: '', evidence: '' }];
  assert.deepEqual(reviewCosts([stage], fourParties).lines.map(l => [l.owner, l.debtor, money(l.amount)]), [['a1', 'b1', '50,000원']]);
});

test('1단계 당사자별 안분 소가로 35081형 비대칭 흡수 소가를 별도 매트릭스 없이 계산·저장·출력한다', () => {
  // 원고 측: 박경임 52,680,899 / 박경순 52,680,899 (1:1)
  // 피고 측: 박관수 105,361,798 / 이보순 57,144,171 (비대칭)
  const stage = {
    id: 'first', level: '1심', number: '2024가단5215484', value: '105355798', mainValueTarget: '신청인측',
    useIndividualValues: true, allocationByClaim: true,
    members: {
      a1: { value: '52680899' },
      a2: { value: '52680899' },
      b1: { value: '105361798' },
      b2: { value: '57144171' },
    },
    rules: [{ id: 'r1', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '비율로 분담', n: '1', d: '3', scope: '1심 비용', claim: '', leftMethod: '균분', rightMethod: '균분' }],
    costs: [
      { id: 'fee-a', payer: 'a1', ids: ['a1', 'a2'], shared: true, kind: '변호사보수', paid: '6600000', refund: '0', method: '안분', opponentMethod: '균분', title: '', evidence: '' },
      { id: 'stamp-a', payer: 'a1', ids: ['a1', 'a2'], shared: true, kind: '인지대', paid: '260000', refund: '0', method: '안분', opponentMethod: '균분', title: '', evidence: '' },
      { id: 'fee-b', payer: 'b1', ids: ['b1', 'b2'], shared: true, kind: '변호사보수', paid: '7600000', refund: '0', method: '안분', title: '', evidence: '' },
    ],
  };

  // 저장·복원 검증
  const data = { court: '', caseNumber: '2026카확35081', applicationDate: '', parties: fourParties, stages: [stage], applicationCosts: [] };
  const parsed = parseLitigationCostCaseData(JSON.parse(JSON.stringify(data)));
  assert(parsed);

  // CostEditor에서 공동 인지대에 '안분' 기준과 각 당사자 소가 표시 확인
  const editorMarkup = renderToStaticMarkup(React.createElement(CostEditor, {
    cost: stage.costs[1], stage, parties: fourParties, stages: [stage], label: p => p.name, update() {},
  }));
  assert.match(editorMarkup, /소가 비율 안분/);
  assert.match(editorMarkup, /52,680,899원/);

  // 정밀 계산 검증: 원고들은 1:1 (각 50%), 피고들은 105,361,798 : 57,144,171 비율로 귀속
  const calc = calculateLitigationCosts(parsed.parties, parsed.stages, []);
  assert.deepEqual(calc.errors, []);
  assert.equal(money(calc.main.ownerTotals.get('a1')), '3,430,000원');
  assert.equal(money(calc.main.ownerTotals.get('a2')), '3,430,000원');
  const b1Sum = calc.main.ownerTotals.get('b1');
  const b2Sum = calc.main.ownerTotals.get('b2');
  assert.equal(b1Sum.n * 57144171n, b2Sum.n * 105361798n);

  // 화면·인쇄 소송목적의 값 표에 양측 비대칭 합계가 각각 표시됨을 확인
  for (const type of [View, Statement]) {
    const plain = text(renderToStaticMarkup(React.createElement(type, {
      ...parsed, applicationCaseNumber: '2026카확35081', label: p => p.name, onClose() {}, calculation: calc,
    })));
    assert(plain.includes('박경임52,680,899'));
    assert(plain.includes('박관수105,361,798'));
    assert(plain.includes('이보순57,144,171'));
  }
});

test('반소 매트릭스(counterClaimRelations)는 축 반전, 한정 배분 및 공동 비용 안분을 지원한다', () => {
  const stage = {
    id: 'first', level: '1심', number: '', value: '40000000', counter: '반소', counterValue: '50000000',
    mainValueTarget: '신청인측', counterFeeMode: '합산',
    useCounterClaimRelations: true, allocateToCounterClaimOpponents: true,
    members: Object.fromEntries(fourParties.map(p => [p.id, {}])),
    counterClaimRelations: [
      { id: 'c1', plaintiffId: 'b1', defendantIds: ['a1'], amount: '30000000' },
      { id: 'c2', plaintiffId: 'b1', defendantIds: ['a2'], amount: '0' },
      { id: 'c3', plaintiffId: 'b2', defendantIds: ['a2'], amount: '20000000' },
    ],
    rules: [
      { id: 'rm', claim: '본소', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '각자 부담', scope: '1심 비용', leftMethod: '균분', rightMethod: '균분' },
      { id: 'rc', claim: '반소', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '1측 전부 부담', scope: '1심 비용', leftMethod: '균분', rightMethod: '균분' },
    ],
    costs: [
      { id: 'c-fee-b', payer: 'b1', ids: ['b1', 'b2'], shared: true, claim: '반소', kind: '변호사보수', paid: '5000000', refund: '0', method: '안분', title: '', evidence: '' },
    ],
  };

  // 반소 매트릭스 UI: 반소원고(피신청인 측) -> 반소피고(신청인 측) 배지와 반소원고 \ 반소피고 헤더 확인
  const counterMatrixMarkup = renderToStaticMarkup(React.createElement(ClaimRelationInput, {
    stage, level: '1심', claim: '반소', parties: fourParties, label: p => p.name,
    changeScope() {}, change() {},
  }));
  assert.match(counterMatrixMarkup, /반소원고\(피신청인 측\) → 반소피고\(신청인 측\)/);
  assert.match(counterMatrixMarkup, /반소원고 \\ 반소피고/);

  // CostEditor 공동 변호사보수 귀속 내역 확인 (b1 30M : b2 20M)
  const editorMarkup = renderToStaticMarkup(React.createElement(CostEditor, {
    cost: stage.costs[0], stage, parties: fourParties, stages: [stage], label: p => p.name, update() {},
  }));
  assert.match(editorMarkup, /공동 변호사보수 귀속 내역/);
  assert.match(editorMarkup, /30,000,000원/);
  assert.match(editorMarkup, /20,000,000원/);

  // JSON 왕복 저장 및 계산 검증: 0원 칸 a2는 b1의 반소 청구 상대방에서 제외됨
  const parsed = parseLitigationCostCaseData(JSON.parse(JSON.stringify({
    court: '', caseNumber: '', applicationDate: '', parties: fourParties, stages: [stage], applicationCosts: [],
  })));
  assert(parsed);
  assert.equal(parsed.stages[0].useCounterClaimRelations, true);
  assert.equal(parsed.stages[0].allocateToCounterClaimOpponents, true);
  assert.equal(parsed.stages[0].counterClaimRelations.length, 3);
  assert.deepEqual([...claimOpponentIds(parsed.stages[0], 'b1', fourParties, '반소')], ['a1']);

  const calc = calculateLitigationCosts(parsed.parties, parsed.stages, []);
  assert.deepEqual(calc.errors, []);
  // 반소 50M 한도 = 4,400,000원 -> b1(3/5) 2,640,000원 -> a1 / b2(2/5) 1,760,000원 -> a2
  assert.deepEqual(
    calc.main.lines.map(l => [l.owner, l.debtor, money(l.amount)]),
    [['b1', 'a1', '2,640,000원'], ['b2', 'a2', '1,760,000원']],
  );
});

test('참여 해제된 당사자의 보관 청구 관계가 있으면 정리 배너를 표시하고 원클릭 정리한다', () => {
  const activeParties = fourParties.filter(p => p.id !== 'b2');
  let stage = {
    id: 's1', level: '1심', number: '', value: '50000000', mainValueTarget: '신청인측',
    members: { a1: {}, a2: {}, b1: {} },
    claimRelations: [
      { id: 'keep', plaintiffId: 'a1', defendantIds: ['b1'], amount: '30000000' },
      { id: 'orphan', plaintiffId: 'a1', defendantIds: ['b2'], amount: '20000000' },
    ],
    costs: [], rules: [],
  };
  const render = () => ClaimRelationInput({
    stage, parties: activeParties, label: p => p.name,
    changeScope() {}, change: claimRelations => { stage = { ...stage, claimRelations }; },
  });
  const markup = renderToStaticMarkup(render());
  assert.match(markup, /보관 청구 관계 1건/);
  const cleanup = nodes(render(), n => n.type === 'button' && n.props.children === '정리하기')[0];
  assert(cleanup);
  cleanup.props.onClick();
  assert.deepEqual(stage.claimRelations.map(r => r.id), ['keep']);
});

test('공통 청구에 포함된 칸은 청구 없음으로 표시하거나 0원으로 채우지 않는다', () => {
  const joint = { id: 'joint', plaintiffId: 'a1', defendantIds: ['b1', 'b2'], common: true, amount: '30000000' };
  const stage = {
    id: 's', level: '1심', mainValueTarget: '신청인측', value: '30000000',
    members: Object.fromEntries(fourParties.map(p => [p.id, {}])),
    claimRelations: [joint], costs: [], rules: [],
  };
  const render = () => ClaimRelationInput({
    stage, parties: fourParties, label: p => p.name, changeScope() {},
    change: rows => { stage.claimRelations = rows; },
  });
  const markup = renderToStaticMarkup(render());
  assert.equal(markup.match(/공통 청구 1번 포함/g).length, 2);
  assert.equal(markup.match(/placeholder="청구 없음"/g).length, 2);
  assert.match(markup, /본소 공통 청구 목록/);
  nodes(render(), n => n.type === 'button' && n.props.children === '빈 칸 0원 채우기')[0].props.onClick();
  assert.deepEqual(stage.claimRelations.map(row => row.plaintiffId), ['a1', 'a2', 'a2']);
  assert.equal(stage.claimRelations[0], joint);
  stage.claimRelations.push({ id: 'separate', plaintiffId: 'a1', defendantIds: ['b2'], amount: joint.amount });
  assert.match(renderToStaticMarkup(render()), /별도 청구인지 확인하세요/);
  stage.claimRelations.at(-1).amount = '5000000';
  const mixed = renderToStaticMarkup(render());
  assert.doesNotMatch(mixed, /별도 청구인지 확인하세요/);
  assert.match(mixed, /35,000,000원/);
});
