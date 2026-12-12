const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-ts.cjs')();
const uiLoad = require('./load-ts.cjs')({ react: {
  useState: initial => [initial, () => {}], useRef: value => ({ current: value }),
} });
const { restoreLitigationCase } = load('src/app/litigation-costs/caseMigration.ts');
const { validateLitigationCostCaseData } = load('src/lib/litigation-cost-validation.ts');
const { saveLitigationCase, loadLitigationCase } = load('src/app/litigation-costs/caseRepository.ts');
const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
const { fraction } = load('src/app/litigation-costs/costReview.ts');
const { percentageFraction, patchOrder, suggestedOrder } = load('src/app/litigation-costs/burdenOrders.ts');
const { orderReferenceLinks } = load('src/app/litigation-costs/orderReferences.ts');
const { BurdenOrderSection } = uiLoad('src/app/litigation-costs/BurdenOrderSection.tsx');
const { CostEditor } = uiLoad('src/app/litigation-costs/CostEditor.tsx');

function fixture() {
  const parties = ['a', 'b', 'c'].map((id, i) => ({ id, name: id, group: i ? '피신청인' : '신청인' }));
  const first = { id: 'first', level: '1심', value: '1000000', counter: '', members: { a: {}, b: {}, c: {} },
    orderInput: 'entered', costs: [{ id: 'expense', kind: '송달료', payer: 'a', paid: '12000', refund: '0',
      ids: ['a'], shared: false, method: '균분', title: '', evidence: '' }], rules: [] };
  first.rules = [suggestedOrder(first, parties, 0, 'r1')];
  return restoreLitigationCase({ schemaVersion: 1, court: '', caseNumber: '', applicationDate: '', parties,
    stages: [first], applicationCosts: [] });
}
function expand(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(expand);
  if (typeof node.type === 'function') return expand(node.type(node.props));
  return { ...node, props: { ...node.props, children: expand(node.props.children) } };
}
function nodes(node, predicate) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(n => nodes(n, predicate));
  return [...(predicate(node) ? [node] : []), ...nodes(node.props.children, predicate)];
}
function text(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(text).join('');
  return typeof node === 'object' ? text(node.props.children) : String(node);
}

test('첫 화면에는 사건·비용 입력만 보이며 결과는 아직 계산하지 않는다', () => {
  const Form = load('src/app/litigation-costs/PartyForm.tsx').default;
  const html = renderToStaticMarkup(React.createElement(Form));
  const start = html.indexOf('id="cost-inputs"');
  const orders = html.indexOf('id="cost-orders"');
  assert(start >= 0 && orders > start);
  assert.match(html, /<section id="cost-inputs" tabindex="-1"/);
  assert.match(html, /<section id="cost-orders" hidden=""/);
  const expenseSection = html.slice(start, orders);
  assert(!expenseSection.includes('이 주문 확인·반영'));
  assert(!expenseSection.includes('role="alert"'));
  assert(!html.includes('id="cost-results"'));
  assert(!html.includes('id="cost-review"'), '계산은 사용자가 결과를 요청한 뒤 표시');
  const nav = html.match(/<nav aria-label="소송비용 입력 흐름"[\s\S]*?<\/nav>/)[0];
  assert.equal((nav.match(/<button /g) || []).length, 3);
  assert.match(nav, /aria-current="step"[^>]*>① 사건·비용 입력/);
  assert(!html.includes('입력한 모든 주문의 부담 방식 한 번에 변경'));
});

test('주문이 없어도 비용 발생 범위를 입력하고 배분·부담률 설정은 주문 섹션으로 분리한다', () => {
  const data = fixture(), s = data.stages[0];
  s.counter = '반소'; s.counterValue = '500000';
  s.rules = []; s.orderInput = 'pending';
  const c = { ...s.costs[0], claim: '공통' };
  const render = section => expand(CostEditor({ section, cost: c, stage: s, parties: data.parties, stages: data.stages,
    label: p => p.id, update: patch => Object.assign(c, patch) }));
  const expense = render('expense');
  assert(text(expense).includes('비용 발생 범위'));
  assert(!text(expense).includes('공통비용의 본소·반소 배분 기준'));
  const range = nodes(expense, n => n.type === 'select')[0];
  range.props.onChange({ target: { value: '본소' } });
  assert.equal(c.claim, '본소');
  c.claim = '공통';
  s.rules = ['본소', '반소'].map((claim, i) => ({ ...suggestedOrder(s, data.parties, 0, 'r' + i), claim }));
  const allocation = render('allocation');
  assert(text(allocation).includes('공통비용의 본소·반소 배분 기준'));
  assert(!text(allocation).includes('납부액 (원)'));
  assert(!text(allocation).includes('비용 발생 범위'));
});

test('변호사보수는 대리 범위만 선택하고 기존 불복분과 별도 부담 주문 설정은 유지한다', () => {
  const data = fixture(), s = data.stages[0];
  s.level = '항소심'; s.counter = '반소';
  s.appealValues = { counter: {
    plaintiff: { partyIds: ['b'], amount: '3000000' }, defendant: { partyIds: ['a'], amount: '2000000' },
  } };
  const c = { ...s.costs[0], kind: '변호사보수', claim: '반소' };
  const render = section => expand(CostEditor({ section, cost: c, stage: s, parties: data.parties, stages: [s],
    label: p => p.id, update: patch => Object.assign(c, patch) }));
  const select = (root, label) => nodes(root, n => n.type === 'select' && n.props['aria-label'] === label)[0];

  let expense = render('expense');
  assert.equal(select(expense, '보수 대리 범위').props.value, '반소');
  assert.equal(select(expense, '반소 비용 적용 불복 부분'), undefined);
  assert.match(text(expense), /적용 소가 5,000,000원/);

  c.appealPart = '원고';
  expense = render('expense');
  assert.equal(select(expense, '반소 비용 적용 불복 부분'), undefined);
  assert.match(text(expense), /기존 대리 범위: 반소 원고 불복분/);
  assert.match(text(expense), /적용 소가 3,000,000원/);
  nodes(expense, n => n.type === 'button' && text(n) === '불복 부분별 비용 설정 해제')[0].props.onClick();
  assert.equal(c.appealPart, undefined);
  assert.match(text(render('expense')), /적용 소가 5,000,000원/);

  s.rules = [{ ...suggestedOrder(s, data.parties, 0, 'r1'), claim: '반소', appealPart: '원고' }];
  assert.equal(select(render('expense'), '반소 공통비용의 불복 부분별 배분 기준'), undefined);
  assert.ok(select(render('allocation'), '반소 공통비용의 불복 부분별 배분 기준'));
});

test('청구확장 후 변호사보수 한도는 별도 소가 입력 없이 기존 입력값으로 계산한다', () => {
  const data = fixture(), s = data.stages[0];
  s.level = '항소심';
  s.appealValues = { main: {
    plaintiff: { partyIds: ['a'], amount: '20000000' }, defendant: { partyIds: [], amount: '' },
  } };
  s.claimExpansions = [{ id: 'expansion', claim: '본소', partyId: 'a', before: '20000000', after: '70000000' }];
  const c = { ...s.costs[0], kind: '변호사보수', paid: '9000000' };
  const render = () => expand(CostEditor({ section: 'expense', cost: c, stage: s, parties: data.parties, stages: [s],
    label: p => p.id, update: patch => Object.assign(c, patch) }));

  const expense = render();
  assert.match(text(expense), /적용 소가 70,000,000원.*한도 계산식:.*소송비용 산입액/);
  assert.doesNotMatch(text(expense), /확장 반영 보수 산정 소가|참고 소가.*적용/);
  assert.equal(c.expansionFeeValues, undefined);

  delete s.appealValues;
  s.value = '60000000';
  assert.match(text(render()), /적용 소가 60,000,000원.*한도 계산식:/, '직접 입력한 항소심 소가에 확장액을 중복 가산하지 않음');
  s.claimExpansions[0].after = '';
  assert.doesNotMatch(text(render()), /한도 계산식:/, '미완료 확장 금액으로는 계산하지 않음');
});

test('1심 공동 변호사보수의 소가 안분은 선택한 귀속자 기준으로 미리보기와 실제 계산에 적용된다', () => {
  const original = fixture(), first = original.stages[0];
  original.parties.push({ id: 'd', name: 'd', group: '피신청인' });
  first.members.d = {};
  first.mainValueTarget = '신청인측';
  first.value = '414120026';
  first.claimRelations = [
    { id: 'ab', plaintiffId: 'a', defendantIds: ['b'], amount: '207060013' },
    { id: 'ac', plaintiffId: 'a', defendantIds: ['c'], amount: '207060013' },
    { id: 'ad', plaintiffId: 'a', defendantIds: ['d'], amount: '186800000' },
  ];
  Object.assign(first.rules[0], { right: ['b', 'c', 'd'], mode: '1측 전부 부담' });
  first.costs = [{ ...first.costs[0], kind: '변호사보수', side: '피신청인측', payer: 'b',
    ids: ['b', 'c', 'd'], shared: true, method: '직접 비율', ownerWeights: { b: '3', c: '2', d: '1' }, paid: '20000000' }];
  const data = restoreLitigationCase(JSON.parse(JSON.stringify(original)));
  const s = data.stages[0], c = s.costs[0];
  const render = () => expand(CostEditor({ section: 'expense', cost: c, stage: s, parties: data.parties, stages: [s],
    label: p => p.id, update: patch => Object.assign(c, patch) }));
  const calculate = () => calculateLitigationCosts(data.parties, [s], []).main;
  const click = title => {
    const button = nodes(render(), n => n.type === 'button' && text(n) === title)[0];
    assert(button, title);
    button.props.onClick();
  };
  const previewRows = () => {
    const table = nodes(render(), n => n.type === 'table' && n.props['aria-label'] === '공동 변호사보수 귀속 내역')[0];
    return nodes(table, n => n.type === 'tbody').flatMap(body => nodes(body, n => n.type === 'tr')
      .map(row => nodes(row, n => n.type === 'th' || n.type === 'td').map(text)));
  };

  assert.match(text(render()), /공동 지출 귀속 비율/);
  assert.deepEqual(calculate().ownerTotals.get('b'), fraction(6270600n));
  click('소가 비율 안분');
  assert.equal(c.method, '안분');
  assert.match(text(render()), /안분 기준 소가 합계 600,920,026원/);
  assert.match(text(render()), /적용 소가 414,120,026원.*소송비용 산입액 12,541,200원/);
  assert.deepEqual(previewRows(), [
    ['b', '207,060,013원', '34.4572%', '약 4,321,342.15원'],
    ['c', '207,060,013원', '34.4572%', '약 4,321,342.15원'],
    ['d', '186,800,000원', '31.0857%', '약 3,898,515.71원'],
  ]);
  let result = calculate();
  assert.deepEqual(result.errors, []);
  assert.equal(result.expenses[0].feeBasis, 414120026n);
  for (const [id, weight] of [['b', 207060013n], ['c', 207060013n], ['d', 186800000n]]) {
    assert.deepEqual(result.ownerTotals.get(id), fraction(12541200n * weight, 600920026n));
  }
  assert.equal(restoreLitigationCase(JSON.parse(JSON.stringify(data))).stages[0].costs[0].method, '안분');

  click('✓ d');
  s.claimRelations[2].amount = '';
  assert.match(text(render()), /안분 기준 소가 합계 414,120,026원/);
  assert.deepEqual(previewRows(), [
    ['b', '207,060,013원', '50%', '6,270,600원'], ['c', '207,060,013원', '50%', '6,270,600원'],
  ]);
  result = calculate();
  assert.deepEqual(result.errors, []);
  assert.equal(result.expenses[0].feeBasis, 414120026n);
  assert.deepEqual([...result.ownerTotals.values()], [fraction(6270600n), fraction(6270600n)]);

  c.recognized = '8000000';
  assert.match(text(render()), /소송비용 산입액 8,000,000원/);
  assert.equal(previewRows()[0][3], '4,000,000원');
  assert.deepEqual(calculate().ownerTotals.get('b'), fraction(4000000n));

  s.claimRelations[1].defendantIds.push('d');
  assert.deepEqual(previewRows(), []);
  assert.match(text(render()), /공통 청구의 피고별 소가를 확정할 수 없습니다/);
  assert.match(calculate().errors[0], /공통 청구의 피고별 소가를 확정할 수 없습니다/);
  click('균분(1/n)');
  assert.deepEqual(calculate().errors, []);
  click('직접 비율');
  assert.deepEqual(c.ownerWeights, { b: '3', c: '2' });
  assert.deepEqual(calculate().ownerTotals.get('b'), fraction(4800000n));
});

test('항소심 양측 송달료는 범위 선택을 기본 접고 금액과 귀속자 입력은 유지한다', () => {
  const data = fixture(), s = data.stages[0];
  s.level = '항소심'; s.counter = '반소'; s.counterValue = '500000';
  s.appealValues = { counter: {
    plaintiff: { partyIds: ['b'], amount: '300000' }, defendant: { partyIds: ['a'], amount: '200000' },
  } };
  for (const payer of ['a', 'b']) {
    const c = { ...s.costs[0], payer, ids: [payer] };
    const original = structuredClone(c);
    const render = () => expand(CostEditor({ section: 'expense', cost: c, stage: s, parties: data.parties,
      stages: [s], label: p => p.id, update: patch => Object.assign(c, patch) }));
    let root = render();
    const details = nodes(root, n => n.type === 'details' && text(n).includes('청구별·불복분별 비용 구분 (선택)'))[0];
    assert.equal(details.props.open, false);
    assert(text(details).includes('청구별·불복분별 비용 구분 (선택)'));
    assert.equal(nodes(root, n => n.type === 'input' && n.props['aria-label'] === '납부액 (원)').length, 1);
    assert.equal(nodes(root, n => n.type === 'input' && n.props['aria-label'] === '환급액 (원)').length, 1);
    assert(text(root).includes('실지출'));
    assert.equal(nodes(details, n => n.type === 'select').length, 2);
    assert.deepEqual(c, original, '렌더링만으로 기존 비용을 변경하지 않는다');
    nodes(details, n => n.type === 'select' && n.props['aria-label'] === '비용 발생 범위')[0]
      .props.onChange({ target: { value: '본소' } });
    root = render();
    assert.equal(nodes(root, n => n.type === 'details' && text(n).includes('청구별·불복분별 비용 구분 (선택)'))[0].props.open, true);
    assert.equal(nodes(root, n => n.type === 'select' && n.props['aria-label'] === '반소 비용 적용 불복 부분').length, 0);
    assert.equal(c.paid, original.paid);
    assert.equal(c.refund, original.refund);
    c.claim = '반소'; c.appealPart = '원고'; c.appealSplit = '균분';
    root = render();
    assert.equal(nodes(root, n => n.type === 'details' && text(n).includes('청구별·불복분별 비용 구분 (선택)'))[0].props.open, true);
    assert.equal(nodes(root, n => n.type === 'select' && n.props['aria-label'] === '반소 비용 적용 불복 부분')[0].props.value, '원고');
    nodes(root, n => n.type === 'button' && text(n) === '불복 부분별 비용 설정 해제')[0].props.onClick();
    assert.equal(c.appealPart, undefined);
    assert.equal(c.appealSplit, undefined);
  }
});

test('항소심 송달료의 공통비용 배분은 주문 단계에 남기고 반소 없으면 선택 설정을 표시하지 않는다', () => {
  const data = fixture(), s = data.stages[0], c = s.costs[0];
  s.level = '항소심'; s.counter = '반소'; s.counterValue = '500000';
  s.rules = ['본소', '반소'].map((claim, i) => ({ ...suggestedOrder(s, data.parties, 0, 'r' + i), claim }));
  const render = section => expand(CostEditor({ section, cost: c, stage: s, parties: data.parties,
    stages: [s], label: p => p.id, update: () => {} }));
  assert(!text(render('expense')).includes('공통비용의 본소·반소 배분 기준'));
  const allocation = render('allocation');
  assert(text(allocation).includes('공통비용의 본소·반소 배분 기준'));
  assert(text(allocation).includes('특정 청구'));
  assert.equal(nodes(allocation, n => n.type === 'details').length, 0);
  s.counter = ''; s.rules = [];
  assert.equal(nodes(render('expense'), n => n.type === 'details' && text(n).includes('청구별·불복분별')).length, 0);
});

test('확장 주문은 API 저장·조회 경계를 통과하며 원문·범위·당사자별 분담을 보존한다', async () => {
  const data = fixture(), rule = data.stages[0].rules[0];
  Object.assign(rule, { text: '소송비용은 피고들이 연대하여 부담한다.\n특정 비용은 별도 분담한다.',
    scope: '선택 비용', targetStageIds: ['first'], targetCostIds: ['expense'],
    rightLiability: '직접 비율', rightWeights: { b: '2', c: '1' } });
  let stored;
  await saveLitigationCase(14, data, async (_url, options) => {
    stored = JSON.parse(options.body);
    return new Response(JSON.stringify({ id: 14 }));
  });
  const loaded = await loadLitigationCase('14', async () => new Response(JSON.stringify({ id: 14, data: stored })));
  assert.deepEqual(loaded.data.stages[0].rules[0], rule);
  assert.equal(validateLitigationCostCaseData(loaded.data), true);
  const result = calculateLitigationCosts(loaded.data.parties, loaded.data.stages, []);
  assert.equal(result.supported, false);
  assert.deepEqual(result.main.lines, []);
  assert.deepEqual(result.settlements, []);
  for (const mutate of [
    bad => { bad.stages[0].rules[0].targetStageIds = ['missing']; },
    bad => { bad.stages[0].rules[0].targetCostIds = ['missing']; },
    bad => { bad.stages[0].rules[0].rightWeights = { missing: '1' }; },
    bad => { bad.stages[0].rules[0].rightLiability = 'unknown'; },
  ]) {
    const bad = structuredClone(data); mutate(bad);
    assert.equal(validateLitigationCostCaseData(bad), false);
  }
});

test('하급심 주문 생략·저장·재접속 후 보관한 원래 주문을 복구한다', () => {
  let data = fixture();
  const original = structuredClone(data.stages[0].rules);
  data.stages.push({ ...structuredClone(data.stages[0]), id: 'appeal', level: '항소심', costs: [],
    rules: [{ ...original[0], id: 'total', scope: '소송총비용' }] });
  const render = () => expand(BurdenOrderSection({ stages: data.stages, parties: data.parties, label: p => p.id,
    showSummary: false,
    onUpdateStageRules(id, rules, orderInput, omittedRules) {
      Object.assign(data.stages.find(s => s.id === id), { rules, orderInput,
        ...(omittedRules !== undefined ? { omittedRules } : {}) });
    } }));
  const skip = () => nodes(render(), n => n.type === 'label' && text(n).includes('1심 주문 입력 생략'))[0];
  nodes(skip(), n => n.type === 'input')[0].props.onChange({ target: { checked: true } });
  assert.deepEqual(data.stages[0].omittedRules, original);
  assert.deepEqual(data.stages[0].rules, []);
  data = restoreLitigationCase(JSON.parse(JSON.stringify(data)));
  assert.equal(data.stages[0].orderInput, 'inherit');
  nodes(skip(), n => n.type === 'input')[0].props.onChange({ target: { checked: false } });
  assert.deepEqual(data.stages[0].rules, original);
  assert.equal(data.stages[0].orderInput, 'entered');
  assert.deepEqual(data.stages[0].omittedRules, []);
});

test('확장 주문 편집에서 범위·분담 입력을 유지하고 당사자 해제 시 그 비율만 제거한다', () => {
  const data = fixture(), s = data.stages[0];
  Object.assign(s.rules[0], { rightLiability: '직접 비율', rightWeights: { b: '2', c: '1' } });
  const render = () => expand(BurdenOrderSection({ stages: data.stages, parties: data.parties, label: p => p.id,
    showSummary: false, onUpdateStageRules(_id, rules) { s.rules = rules; } }));
  const originalText = nodes(render(), n => n.type === 'textarea')[0];
  originalText.props.onChange({ target: { value: '피고 B와 C는 2:1로 분담한다.' } });
  const scope = nodes(render(), n => n.type === 'select' && n.props.value === '1심 비용')[0];
  scope.props.onChange({ target: { value: '선택 비용' } });
  assert.deepEqual(s.rules[0].targetStageIds, ['first']);
  assert.equal(s.rules[0].text, '피고 B와 C는 2:1로 분담한다.');
  s.rules = patchOrder(s, s.rules[0], { right: ['b'] });
  assert.deepEqual(s.rules[0].rightWeights, { b: '2' });
  assert.equal(s.rules[0].rightLiability, '직접 비율');
  s.omittedRules = [{ ...s.rules[0], targetCostIds: ['expense'] }];
  assert.equal(orderReferenceLinks(data.stages, 'cost', 'expense').length, 1);
});

test('소수 백분율은 정확한 분수로 저장하며 미입력과 상급심 적용을 구분한다', () => {
  assert.deepEqual(percentageFraction('12.5'), { n: '125', d: '1000' });
  assert.deepEqual(percentageFraction('33.333333'), { n: '33333333', d: '100000000' });
  assert.equal(percentageFraction('100.1'), null);
  const data = fixture(), s = data.stages[0];
  const total = { ...structuredClone(s), id: 'appeal', level: '항소심', costs: [],
    rules: [{ ...s.rules[0], scope: '소송총비용' }] };
  s.rules = []; s.orderInput = 'pending';
  data.stages.push(total);
  assert(calculateLitigationCosts(data.parties, data.stages, []).errors.some(error => error.includes('미입력')));
  s.orderInput = 'inherit';
  assert.deepEqual(calculateLitigationCosts(data.parties, data.stages, []).errors, []);
});
