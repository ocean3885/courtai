const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const load = require('./load-ts.cjs')({ react: new Proxy({}, { get: (_, key) => react[key] }) });
const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
const source = ts.transpileModule(fs.readFileSync('src/app/litigation-costs/PartyForm.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
let states, cursor;
const react = {
  useEffect() {},
  useRef(initial) { const i = cursor++; return states[i] ||= { current: initial }; },
  useCallback(callback) { return callback; },
  useMemo(create) { return create(); },
  useState(initial) {
    const i = cursor++;
    if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial;
    return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }];
  },
};
const loaded = { exports: {} };
const localRequire = name => {
  if (name === 'react') return react;
  for (const component of ['BurdenOrderSection', 'ApplicationCostAllocation']) {
    if (name === './' + component) return { [component]: () => null };
  }
  if (name.startsWith('./')) return load('src/app/litigation-costs/' + name.slice(2) + '.ts');
  return require(name);
};
vm.runInThisContext('(function(require,module,exports,crypto){' + source + '\n})')(localRequire, loaded, loaded.exports, require('node:crypto').webcrypto);
function expand(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(expand);
  if (typeof node.type === 'function') return expand(node.type.name === 'Section' ? node.props.children : node.type(node.props));
  return { ...node, props: { ...node.props, children: expand(node.props.children) } };
}

test('1심 원고 측을 선택하면 양측 지위가 연동되고 번호는 유지된다', () => {
  for (const counter of [false, true]) {
    const f = setup(counter);
    for (const [index, id] of ['a', 'a2', 'b', 'b2'].entries()) {
      f.current().members[id].role = '';
      f.current().members[id].number = String(index + 1);
    }
    const choosePlaintiffSide = target => {
      const select = nodes(f.render(), n => n.type === 'select' && n.props['aria-label'] === '1심 원고 선택')[0];
      assert(select);
      select.props.onChange({ target: { value: target } });
    };
    assert.equal(nodes(f.render(), n => n.type === 'select' && n.props['aria-label']?.endsWith(' 지위')).length, 0);
    choosePlaintiffSide('신청인측');
    assert.deepEqual(['a', 'a2', 'b', 'b2'].map(id => f.current().members[id].role), ['원고', '원고', '피고', '피고']);
    assert.deepEqual(['a', 'a2', 'b', 'b2'].map(id => f.current().members[id].number), ['1', '2', '3', '4']);
    choosePlaintiffSide('피신청인측');
    assert.deepEqual(['a', 'a2', 'b', 'b2'].map(id => f.current().members[id].role), ['피고', '피고', '원고', '원고']);
    assert.equal(f.current().mainValueTarget, '피신청인측');

    const addApplicant = nodes(f.render(), n => n.type === 'button' && text(n) === '+ 신청인 추가')[0];
    addApplicant.props.onClick();
    const added = states[3].find(p => !['a', 'a2', 'b', 'b2'].includes(p.id));
    assert.equal(states[3].indexOf(added), 2);
    assert.equal(f.current().members[added.id].role, '피고');
    assert.equal(f.current().members[added.id].number, '3');
    const numberInput = nodes(f.render(), n => n.type === 'input' && n.props['aria-label'] === '신청인 3 1심 번호')[0];
    assert(numberInput);
    numberInput.props.onChange({ target: { value: '7' } });
    assert.equal(f.current().members[added.id].number, '7');
    assert.equal(f.current().members[added.id].role, '피고');
    if (!counter) {
      const counterCheckbox = nodes(f.render(), n => n.type === 'label' && text(n) === '반소')[0];
      nodes(counterCheckbox, n => n.type === 'input')[0].props.onChange({ target: { checked: true } });
      assert.equal(f.current().mainValueTarget, '피신청인측');
    }
  }
});
test('항소인 측 또는 양측 선택은 참여 당사자 지위의 기본값이며 개별 수정과 독립적이다', () => {
  const f = setup();
  const first = f.current();
  const appeal = {
    ...first, id: 'appeal', level: '항소심', counter: '', mainValueTarget: undefined,
    appellantSelection: undefined, value: '', costs: [], rules: [],
    members: {
      a: { ...first.members.a, role: '', number: '1' },
      b: { ...first.members.b, role: '', number: '1' },
    },
  };
  states[4] = [first, appeal];
  selectTab(f, '항소심');
  const current = () => states[4][1];
  const select = (label, value) => {
    const field = nodes(f.render(), n => n.type === 'select' && n.props['aria-label'] === label)[0];
    assert(field, label);
    field.props.onChange({ target: { value } });
  };

  select('항소인 선택', '양측');
  assert.equal(current().appellantSelection, '양측');
  assert.equal(current().members.a.role, '항소인 겸 피항소인');
  assert.equal(current().members.b.role, '항소인 겸 피항소인');
  assert.equal(current().members.a.number, '1');
  const applicantTable = nodes(f.render(), n => n.type === 'div' && n.props.className === 'min-w-0 space-y-2.5' && text(n).startsWith('신청인 측 당사자'))[0];
  assert.equal(nodes(applicantTable, n => n.type === 'select' && n.props['aria-label']?.endsWith(' 지위')).length, 0);

  const participants = nodes(f.render(), n => n.type === 'fieldset' && text(n).includes('항소심 참여 당사자'))[0];
  const addedApplicant = nodes(participants, n => n.type === 'label' && text(n).trim() === '신청인 2 a2')[0];
  assert(addedApplicant);
  nodes(addedApplicant, n => n.type === 'input')[0].props.onChange({ target: { checked: true } });
  assert.equal(current().members.a2.role, '항소인 겸 피항소인');
  assert.equal(current().members.a2.number, '2');
  const details = nodes(f.render(), n => n.type === 'details' && text(n).includes('당사자별 항소심 지위 상세 설정'))[0];
  assert(details);
  assert.deepEqual(nodes(details, n => n.type === 'h4').map(text), ['신청인 측', '피신청인 측']);
  assert.equal(nodes(details, n => n.type === 'input').length, 0);
  const sideCards = nodes(details, n => n.type === 'div' && n.props.className?.includes('min-w-0 space-y-2 rounded-lg border p-3'));
  assert.deepEqual(sideCards.map(card => nodes(card, n => n.type === 'select').map(n => n.props['aria-label'])), [
    ['신청인 1 a 지위', '신청인 2 a2 지위'], ['피신청인 1 b 지위'],
  ]);

  select('신청인 2 a2 지위', '피항소인');
  assert.equal(current().members.a2.role, '피항소인');
  assert(text(f.render()).includes('개별 지위 적용 중'));
  select('항소인 선택', '신청인측');
  assert.deepEqual(['a', 'a2', 'b'].map(id => current().members[id].role), ['항소인', '항소인', '피항소인']);
  assert.equal(current().members.a2.number, '2');
  assert.equal(first.members.a.role, '원고');

  current().counter = '반소';
  current().mainValueTarget = '피신청인측';
  select('본소 원고 측', '신청인측');
  assert.equal(current().mainValueTarget, '신청인측');
  assert.equal(current().appellantSelection, '신청인측');
  assert.deepEqual(['a', 'a2', 'b'].map(id => current().members[id].role), ['항소인', '항소인', '피항소인']);
});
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
function setup(counter = false) {
  const parties = ['a', 'a2', 'b', 'b2'].map((id, i) => ({ id, name: id, group: i < 2 ? '신청인' : '피신청인' }));
  const s = { id: 'first', level: '1심', value: '50000000', number: '', mainValueTarget: '신청인측', useIndividualValues: true,
    counter: counter ? '반소' : '', counterValue: '30000000', useCounterIndividualValues: counter, counterFeeMode: counter ? '합산' : undefined,
    members: Object.fromEntries(parties.map((p, i) => [p.id, { role: i < 2 ? '원고' : '피고', number: '', value: String((i + 1) * 10000000), counterValue: '15000000', counterRole: '' }])),
    costs: parties.filter(p => p.id === 'a' || p.id === 'b').map(p => ({ id: p.id, payer: p.id, kind: '변호사보수', paid: '20000000', refund: '0', ids: [p.id], method: '', shared: false, title: '', evidence: '' })),
    rules: [{ id: 'r', left: ['a', 'a2'], right: ['b', 'b2'], mode: '2측 전부 부담', n: '1', d: '3', scope: '1심 비용', claim: counter ? '본소와 반소' : '', leftMethod: '균분', rightMethod: '균분' }],
  };
  states = { 3: parties, 4: [s] };
  const render = () => { cursor = 0; return expand(loaded.exports.default()); };
  const side = title => nodes(render(), n => n.type === 'div' && n.props.className === 'min-w-0 space-y-2.5' && text(n).startsWith(title))[0];
  const click = (title, label) => {
    const button = nodes(side(title), n => n.type === 'button' && text(n) === label)[0];
    assert(button, label); button.props.onClick();
    assert.equal(nodes(side(title), n => n.type === 'button' && text(n) === label)[0].props['aria-pressed'], true);
  };
  return { parties, render, click, current: () => states[4][0] };
}

test('비고 연속 자동 저장은 첫 사건을 한 번만 만들고 같은 자료에 최신 변경을 저장한다', async t => {
  const f = setup();
  clickText(f.render(), '다음 · ② 부담주문 입력 →');
  clickText(f.render(), '③ 계산 결과 확인 →');
  cursor = 0;
  const review = nodes(loaded.exports.default({ account: 'user-1' }), n => n.type?.name === 'CostReview')[0];
  assert(review);
  const requests = [];
  let finishCreate;
  const created = new Promise(resolve => { finishCreate = resolve; });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!options) return Response.json([]);
    requests.push({ url, method: options.method, notes: JSON.parse(options.body).statementNotes });
    if (options.method === 'POST') await created;
    return Response.json({ id: 42 });
  });
  const notes = text => ({ overrides: {}, customFootnotes: [{ id: 'note', text }] });
  review.props.onStatementNotesChange(notes('첫 비고'));
  review.props.onStatementNotesChange(notes('최신 비고'));
  await new Promise(setImmediate);
  assert.deepEqual(requests, [{ url: '/api/litigation-costs', method: 'POST', notes: notes('첫 비고') }]);
  finishCreate();
  await new Promise(setImmediate);
  assert.deepEqual(requests[1], { url: '/api/litigation-costs/42', method: 'PATCH', notes: notes('최신 비고') });
  assert.equal(requests.length, 2);
});

test('상대방 배분 기준 누락 시 ③ 결과의 이동 링크로 ① 비용 카드 상세 배분 설정에서 수정하고 재계산한다', () => {
  const f = setup();
  const stage = f.current();
  stage.claimRelations = [];
  stage.costs = [stage.costs[0]];
  stage.rules[0].rightMethod = '';
  const step = id => nodes(f.render(), n => n.type === 'section' && n.props.id === id)[0];

  const inputDetails = nodes(step('cost-inputs'), n => n.type === 'details' && text(n).startsWith('상세 배분 설정 (선택)'))[0];
  assert.equal(inputDetails.props.open, true);
  assert.equal(step('cost-orders').props.hidden, true);
  assert.equal(step('cost-results'), undefined);
  clickText(step('cost-inputs'), '다음 · ② 부담주문 입력 →');
  assert.equal(step('cost-inputs').props.hidden, true);
  assert.equal(step('cost-orders').props.hidden, false);
  assert.doesNotMatch(text(step('cost-orders')), /당사자 관계별 최종 적용 주문/);
  clickText(step('cost-orders'), '③ 계산 결과 확인 →');

  const results = () => step('cost-results');
  assert.equal(step('cost-inputs').props.hidden, true);
  assert.equal(step('cost-orders').props.hidden, true);
  assert.doesNotMatch(text(results()), /배분·적용 주문 상세 조정|적용 주문·배분 수정/);
  const issueLink = nodes(results(), n => n.type === 'a' && text(n) === '① 해당 비용 확인')[0];
  assert.equal(issueLink.props.href, '#cost-expense-first:a');
  assert.match(text(results()), /당사자 관계별 최종 적용 주문/);
  issueLink.props.onClick({ preventDefault() {} });
  assert.equal(step('cost-inputs').props.hidden, false);
  assert.equal(results(), undefined);
  assert(nodes(step('cost-inputs'), n => n.props.id === issueLink.props.href.slice(1)).length);

  const select = nodes(step('cost-inputs'), n => n.type === 'select' && n.props['aria-label'] === '상대방 전체 비용 배분 기준')[0];
  select.props.onChange({ target: { value: '균분' } });
  assert.equal(f.current().costs[0].opponentMethod, '균분');
  clickText(f.render(), '③ 계산 결과');
  assert.doesNotMatch(text(results()), /입력 확인 필요|계산 미완료/);
  assert.match(text(results()), /최종 상환액 및 계산 내역/);
});

test('③ 계산 결과 화면에는 배분·적용 주문 상세 조정 영역을 표시하지 않는다', () => {
  const f = setup();
  delete f.current().members.a2;
  delete f.current().members.b2;
  Object.assign(f.current().rules[0], { left: ['a'], right: ['b'] });
  const results = () => nodes(f.render(), n => n.type === 'section' && n.props.id === 'cost-results')[0];
  clickText(f.render(), '③ 계산 결과');
  assert.match(text(results()), /최종 상환액 및 계산 내역/);
  assert.doesNotMatch(text(results()), /배분·적용 주문 상세 조정|적용 주문·배분 수정/);
});

test('②에서 신청비용 전체에 공통 기준을 적용하고 새 비용도 같은 기준을 사용한다', () => {
  const f = setup();
  delete f.current().members.a2;
  delete f.current().members.b2;
  Object.assign(f.current().rules[0], { left: ['a'], right: ['b'], mode: '비율로 분담', n: '2', d: '5' });
  states[3] = f.parties.filter(party => ['a', 'b'].includes(party.id));
  states[7] = [
    { id: 'fee', kind: '인지대', paid: '4000', refund: '1000', recognized: '3000', ids: [], method: '' },
    { id: 'fee-supplement', kind: '인지대', paid: '2000', refund: '0', ids: [], method: '' },
    { id: 'delivery', kind: '송달료', paid: '20000', refund: '0', ids: [], method: '' },
  ];
  clickText(f.render(), '② 부담주문 입력');
  const field = caption => nodes(f.render(), n => n.type === 'select' && n.props['aria-label']?.endsWith(caption))[0];
  const toggleSeparate = checked => nodes(f.render(), n => n.type === 'input' && n.props['aria-controls'] === 'application-separate-basis')[0]
    .props.onChange({ currentTarget: { checked } });
  const section = () => nodes(f.render(), n => n.props.id === 'application-burden')[0];
  assert.match(text(section()), /소송비용확정신청비용 부담 기준/);
  assert.equal(field('소송비용확정신청비용 부담 기준'), undefined);
  assert.match(text(section()), /인지대 5,000원, 송달료 20,000원, 합계 25,000원/);
  assert.match(text(section()), /1심 주문 1.*판결 주문 자동 적용.*60%.*25,000원 × 3\/5 = 15,000원/);
  toggleSeparate(true);
  assert.equal(field('소송비용확정신청비용 부담 기준').props.value, 'automatic');
  assert.equal(nodes(section(), n => n.type === 'select').length, 1, '항목 선택 없이 공통 기준만 표시');
  const references = { a: { b: { stageId: 'first', ruleId: 'r' } } };
  states[7][0].application = { opponentIds: [], orderReferences: references };
  assert.equal(field('소송비용확정신청비용 부담 기준').props.value, 'mixed');
  assert.match(text(section()), /인지대 2,000원, 송달료 20,000원, 합계 22,000원.*기존 항목별 기준 유지 중/);
  assert.equal(states[7][1].application, undefined, '공통 기준을 선택하기 전에는 기존 값을 바꾸지 않음');
  field('소송비용확정신청비용 부담 기준').props.onChange({ currentTarget: { value: 'order' } });
  assert.match(text(f.render()), /연결할 판결 주문을 선택하세요/);
  field('연결 주문').props.onChange({ currentTarget: { value: JSON.stringify(['first', 'r']) } });
  for (const cost of states[7]) assert.deepEqual(cost.application.orderReferences, references);
  assert.equal(states[7][0].recognized, '3000');
  toggleSeparate(false);
  assert.equal(field('소송비용확정신청비용 부담 기준'), undefined);
  assert.match(text(section()), /공통 판결 주문 설정됨/);
  clickText(f.render(), '③ 계산 결과');
  assert.doesNotMatch(text(f.render()), /배분·적용 주문 상세 조정|소송비용확정신청비용 적용 근거/);
  assert.match(text(f.render()), /최종 상환액 및 계산 내역.*15,000원/);

  clickText(f.render(), '① 사건·비용 입력');
  clickText(f.render(), '+ 서기료');
  assert.deepEqual(states[7].at(-1).application.orderReferences, references);
  clickText(f.render(), '② 부담주문 입력');
  toggleSeparate(true);
  field('소송비용확정신청비용 부담 기준').props.onChange({ currentTarget: { value: 'manual' } });
  for (const cost of states[7]) {
    assert.equal(cost.application.useManualAllocation, true);
    assert.deepEqual(cost.application.opponentIds, ['b']);
  }
  assert.equal(states[7][0].recognized, '3000');
});

test('반소 없는 1심은 소가 대상 선택 없이 개별소가를 입력하고 반소 때만 대상을 선택', () => {
  const f = setup();
  delete f.current().mainValueTarget;
  f.current().useIndividualValues = false;
  for (const id of Object.keys(f.current().members)) f.current().members[id].value = '';
  let root = f.render();
  assert(!text(root).includes('본소 원고 측'));
  assert(!text(root).includes('보수 산정에 적용할 소가'));
  assert(text(root).includes('1심 원고 선택'));
  assert.equal(nodes(root, n => n.type === 'input' && n.props.placeholder === '안분 기준 소가 입력').length, 0);

  const mainAlloc = nodes(root, n => n.type === 'section' && n.props.id === 'allocation-first-본소')[0];
  const individualLabel = nodes(mainAlloc, n => n.type === 'label' && text(n) === '당사자별 소가')[0];
  const radio = nodes(individualLabel, n => n.type === 'input' && n.props.type === 'radio')[0];
  assert(!radio.props.disabled);
  radio.props.onChange();
  root = f.render();
  assert.equal(nodes(root, n => n.type === 'input' && n.props.placeholder === '안분 기준 소가 입력').length, 4);
  assert(text(root).includes('1심 원고 선택'));

  f.current().counter = '반소';
  const counterView = text(f.render());
  assert(counterView.includes('1심 원고 선택'));
  assert(counterView.includes('본소 전체 소가 (원)'));
});

test('1심과 상고심의 보수 산정 소가는 각각 해당 심급의 본소·반소 금액을 사용한다', () => {
  const f = setup(true);
  const first = f.current();
  const final = { ...first, id: 'final', level: '상고심', value: '6000000', counterValue: '9000000' };
  states[4] = [first, { ...first, id: 'appeal', level: '항소심', value: '2000000', counterValue: '3000000' }, final];
  selectTab(f, '1심');
  const summary = () => nodes(f.render(), n => n.props.role === 'status' && text(n).includes('보수 산정에 적용할 소가'));
  assert.equal(summary().length, 1);
  assert.match(text(summary()[0]), /보수 산정에 적용할 소가80,000,000원/);

  selectTab(f, '상고심');
  assert.equal(summary().length, 1);
  assert.match(text(summary()[0]), /보수 산정에 적용할 소가15,000,000원/);
  const absorb = nodes(f.render(), n => n.type === 'input' && n.props.name === 'counter-fee-mode-final' && n.props.value === '흡수')[0];
  absorb.props.onChange();
  assert.match(text(summary()[0]), /보수 산정에 적용할 소가9,000,000원/);
  assert(!text(f.render()).includes('전체 항소심 소가'));
});

test('상급심은 1심 본소 원고 측을 재선택하지 않고 저장된 다른 값과 상고인 지위를 보존한다', () => {
  const f = setup();
  const checkbox = label => nodes(nodes(f.render(), n => n.type === 'label' && text(n) === label)[0], n => n.type === 'input')[0];
  const sideSelect = () => nodes(f.render(), n => n.type === 'select' && n.props['aria-label'] === '본소 원고 측')[0];

  checkbox('항소심').props.onChange({ target: { checked: true } });
  assert.equal(states[4].find(s => s.level === '항소심').mainValueTarget, '신청인측');
  assert.match(text(f.render()), /본소 원고 측: 신청인 측 \(1심 기준\)/);
  assert.equal(sideSelect(), undefined);

  checkbox('상고심').props.onChange({ target: { checked: true } });
  selectTab(f, '상고심');
  const last = () => states[4].find(s => s.level === '상고심');
  assert.equal(last().mainValueTarget, '신청인측');
  setAppealMode(f, false);
  last().members = { a: { role: '피상고인', number: '1' }, b: { role: '상고인', number: '1' } };
  const participants = structuredClone(last().members);
  checkbox('반소').props.onChange({ target: { checked: true } });
  assert.equal(last().mainValueTarget, '신청인측');
  assert.equal(sideSelect(), undefined);
  assert.deepEqual(last().members, participants);

  last().mainValueTarget = '피신청인측';
  assert.equal(sideSelect().props.value, '피신청인측');
  sideSelect().props.onChange({ target: { value: '신청인측' } });
  assert.equal(sideSelect(), undefined);
  assert.equal(last().members.a.role, '피상고인');
  assert.equal(last().members.b.role, '상고인');
});

test('상고심의 청구별 불복금액, 합계 인지대와 직접 입력 초안은 항소심과 독립적이다', () => {
  const f = detailedStampFixture();
  const appeal = f.current();
  const beforeAppeal = structuredClone(appeal);
  const checkbox = label => nodes(nodes(f.render(), n => n.type === 'label' && text(n) === label)[0], n => n.type === 'input')[0];
  checkbox('상고심').props.onChange({ target: { checked: true } });
  selectTab(f, '상고심');
  const current = () => states[4].find(s => s.level === '상고심');
  current().mainValueTarget = appeal.mainValueTarget;
  for (const name of ['신청인 1 a', '신청인 2 a2', '피신청인 1 b']) {
    const participants = nodes(f.render(), n => n.type === 'fieldset' && text(n).startsWith('상고심 참여 당사자'))[0];
    const participant = nodes(participants, n => n.type === 'label' && text(n).trim() === name)[0];
    nodes(participant, n => n.type === 'input')[0].props.onChange({ target: { checked: true } });
  }
  checkbox('반소').props.onChange({ target: { checked: true } });
  assert.equal(current().appealValues, undefined);
  assert.equal(current().cassationValues.main.appellantSide, '미선택');
  assert(!text(f.render()).includes('청구확장 추가'));
  chooseClaimSide(f, '본소', '원고');
  chooseClaimSide(f, '반소', '상고 없음');
  const appellantList = nodes(f.render(), n => n.type === 'fieldset' && text(n).startsWith('본소 원고 상고인'))[0];
  const appellant = nodes(appellantList, n => n.type === 'label' && text(n) === '신청인 1 a')[0];
  nodes(appellant, n => n.type === 'input')[0].props.onChange({ target: { checked: true } });
  enterAmount(f.render(), '본소 원고 불복금액 (원)', '10000000');
  assert.deepEqual(current().cassationValues.main.plaintiff.partyIds, ['a']);
  assert.equal(current().members.a.role, '상고인');
  assert.equal(current().members.a2.role, '');
  assert.equal(current().members.b.role, '피상고인');
  assert.match(text(stampSection(f)), /\(10,000,000원 × 0\.45% \+ 5,000원\) × 2 = 100,000원/);
  assert(!text(stampSection(f, '피신청인측')).includes('소가 기준 인지액'));
  assert.equal(current().costs.length, 0);

  setAppealMode(f, false);
  assert.equal(current().cassationValues, undefined);
  enterAmount(f.render(), '본소 상고심 소가 (원)', '11000000');
  setAppealMode(f, true);
  assert.equal(current().cassationValues.main.plaintiff.amount, '10000000');
  assert.equal(current().cassationManualValues.value, '11000000');
  enterAmount(stampSection(f), '납부액 (원)', '90000');
  assert.equal(current().costs[0].stampEntry, 'cassation-total');
  setAppealMode(f, false);
  assert(current().cassationValues, '상고범위에 연결된 인지대를 보존');
  assert.deepEqual(states[4].find(s => s.level === '항소심'), beforeAppeal);
});

test('새 1심 본소에서 매트릭스 입력과 복수 피고 공통 청구 추가·삭제가 동작한다', () => {
  const f = setup();
  f.current().claimRelations = [];
  const get = (type, label) => nodes(f.render(), n => n.type === type && n.props['aria-label'] === label)[0];
  get('select', '1심 원고 선택').props.onChange({ target: { value: '피신청인측' } });

  const mainAlloc = nodes(f.render(), n => n.type === 'section' && n.props.id === 'allocation-first-본소')[0];
  const matrixLabel = nodes(mainAlloc, n => n.type === 'label' && text(n).startsWith('청구 관계별 소가표'))[0];
  nodes(matrixLabel, n => n.type === 'input' && n.props.type === 'radio')[0].props.onChange();
  assert.equal(f.current().useClaimRelations, true);
  assert.equal(nodes(f.render(), n => n.type === 'input' && n.props.placeholder === '안분 기준 소가 입력').length, 0);

  // 2×2 매트릭스 셀 직접 입력 및 비우기
  enterAmount(f.render(), '피신청인 1 b → 신청인 1 a 안분 기준 소가 (원)', '30000000');
  assert.equal(f.current().claimRelations.length, 1);
  assert.equal(f.current().claimRelations[0].plaintiffId, 'b');
  assert.deepEqual(f.current().claimRelations[0].defendantIds, ['a']);
  assert.equal(f.current().claimRelations[0].amount, '30000000');
  enterAmount(f.render(), '피신청인 1 b → 신청인 1 a 안분 기준 소가 (원)', '');
  assert.equal(f.current().claimRelations.length, 0);

  // 복수 피고 공통 청구 추가·선택·삭제
  nodes(f.render(), n => n.type === 'button' && text(n) === '+ 공통 청구 추가')[0].props.onClick();
  for (const name of ['피신청인 1 b', '신청인 1 a', '신청인 2 a2']) {
    const checkbox = nodes(f.render(), n => n.type === 'label' && text(n) === name)
      .flatMap(n => nodes(n, field => field.type === 'input' && field.props.type === 'checkbox')).at(-1);
    checkbox.props.onChange({ currentTarget: { checked: true } });
  }
  enterAmount(f.render(), '안분 기준 소가 (원)', '50000000');
  assert.equal(f.current().claimRelations.length, 1);
  assert.equal(f.current().claimRelations[0].plaintiffId, 'b');
  assert.deepEqual(f.current().claimRelations[0].defendantIds, ['a', 'a2']);
  assert.equal(f.current().claimRelations[0].amount, '50000000');
  get('button', '공통 청구 1 삭제').props.onClick();
  assert.equal(f.current().claimRelations.length, 0);
});

test('반소 지위는 1대1·공동소송 모두 별도 입력하지 않음', () => {
  const f = setup(true);
  delete f.current().members.a2;
  delete f.current().members.b2;
  let root = f.render();
  assert.equal(nodes(root, n => n.type === 'select' && n.props['aria-label']?.endsWith('반소 지위')).length, 0);

  f.current().members.a2 = { role: '원고', number: '', value: '20000000', counterValue: '15000000', counterRole: '' };
  root = f.render();
  assert.equal(nodes(root, n => n.type === 'select' && n.props['aria-label']?.endsWith('반소 지위')).length, 0);
});

test('1대1 사건의 숨겨진 옛 반소 지위는 반소 해제를 막지 않음', () => {
  const f = setup(true);
  delete f.current().members.a2;
  delete f.current().members.b2;
  f.current().members.a.counterRole = '반소피고';
  f.current().members.b.counterRole = '반소원고';
  f.current().members.a.counterValue = '';
  f.current().members.b.counterValue = '';
  f.current().counterValue = '';
  f.current().rules[0].claim = '';
  const counterLabel = nodes(f.render(), n => n.type === 'label' && text(n) === '반소')[0];
  nodes(counterLabel, n => n.type === 'input')[0].props.onChange({ target: { checked: false } });
  assert.equal(f.current().counter, '');
  assert.equal(f.current().members.a.counterRole, '');
  assert.equal(f.current().members.b.counterRole, '');
});

test('일부반소를 켰을 때만 반소원고·반소피고 대상을 선택하고 저장', () => {
  const f = setup(true);
  let root = f.render();
  const partialLabel = nodes(root, n => n.type === 'label' && text(n) === '일부반소')[0];
  assert(partialLabel);
  const counterAlloc = nodes(root, n => n.type === 'section' && n.props.id === 'allocation-first-반소')[0];
  assert(counterAlloc);
  assert(text(counterAlloc).includes('미사용 (균분)'));
  assert(text(counterAlloc).includes('당사자별 소가'));
  assert(text(counterAlloc).includes('청구 관계별 소가표'));
  assert(!text(root).includes('반소원고(본소 피고 중 선택)'));
  nodes(partialLabel, n => n.type === 'input')[0].props.onChange({ currentTarget: { checked: true } });
  assert.deepEqual(f.current().partialCounter, { counterPlaintiffIds: [], counterDefendantIds: [] });

  root = f.render();
  assert(text(root).includes('반소원고(본소 피고 중 선택)'));
  assert(text(root).includes('반소피고(본소 원고 중 선택)'));
  assert(text(root).includes('화면에서 상환액을 확인할 수 있습니다'));
  assert.equal(nodes(root, n => n.type === 'select' && n.props['aria-label']?.endsWith('반소 지위')).length, 0);
  const counterPlaintiffs = nodes(root, n => n.type === 'fieldset' && text(n).startsWith('반소원고(본소 피고 중 선택)'))[0];
  nodes(counterPlaintiffs, n => n.type === 'input' && n.props.type === 'checkbox')[0].props.onChange({ target: { checked: true } });
  root = f.render();
  const counterDefendants = nodes(root, n => n.type === 'fieldset' && text(n).startsWith('반소피고(본소 원고 중 선택)'))[0];
  nodes(counterDefendants, n => n.type === 'input' && n.props.type === 'checkbox')[0].props.onChange({ target: { checked: true } });
  assert.deepEqual(f.current().partialCounter, { counterPlaintiffIds: ['b'], counterDefendantIds: ['a'] });
  assert.match(text(f.render()), /반소 선택 당사자 기준 관계 1개/);
});

test('양측 관계 버튼은 설명만 저장하며 1심 소가·양측 보수 한도 유지, 기타도 저장 복원', () => {
  const f = setup();
  const before = calculateLitigationCosts(f.parties, [f.current()], []);
  assert.deepEqual(before.errors, []);
  const amountInput = () => nodes(f.render(), n => n.type === 'input' && n.props['aria-label'] === '1심 소가 (원)')[0];
  assert.equal(amountInput().props.value, '50,000,000');
  assert.equal(amountInput().props.readOnly, false);
  for (const [label, relation] of [['합산', '합산'], ['흡수', '흡수'], ['기타', '기타']]) {
    f.click('신청인 측 당사자', label);
    f.click('피신청인 측 당사자', label);
    assert.equal(amountInput().props.value, '50,000,000');
    assert.equal(f.current().applicantValueRelation, relation);
    assert.equal(f.current().opponentValueRelation, relation);
    const restored = JSON.parse(JSON.stringify(f.current()));
    assert.deepEqual(calculateLitigationCosts(f.parties, [restored], []).main, before.main);
  }
  amountInput().props.onChange({ currentTarget: { value: '60000000', selectionStart: 8, setSelectionRange() {} } });
  const after = calculateLitigationCosts(f.parties, [f.current()], []);
  assert(after.main.expenses.every(e => e.feeBasis === 60000000n && e.feeLimit === 5000000n));
});

test('반소 측 관계 표시도 입력한 본소·반소 전체 소가와 독립적으로 저장', () => {
  const f = setup(true);
  const before = calculateLitigationCosts(f.parties, [f.current()], []);
  assert.deepEqual(before.errors, []);
  const counterAlloc = nodes(f.render(), n => n.type === 'section' && n.props.id === 'allocation-first-반소')[0];
  const oppSide = nodes(counterAlloc, n => n.type === 'div' && n.props.className === 'min-w-0 space-y-2.5' && text(n).startsWith('피신청인 측 당사자'))[0];
  nodes(oppSide, n => n.type === 'button' && text(n) === '기타')[0].props.onClick();
  assert.equal(f.current().counterValueRelation, '기타');
  assert.equal(f.current().counterValue, '30000000');
  assert.equal(f.current().value, '50000000');
  assert.deepEqual(calculateLitigationCosts(f.parties, [f.current()], []).main, before.main);
});

test('항소심 본소 원고만·반소 양측 불복분을 입력하면 청구별 소가와 지위가 연동된다', () => {
  const f = setup(true);
  const first = f.current();
  const appeal = { ...first, id: 'appeal', level: '항소심', value: '', counterValue: '', costs: [], rules: [],
    members: { a: { role: '', number: '1', value: '', counterRole: '' }, b: { role: '', number: '1', value: '', counterRole: '' } } };
  states[4] = [first, appeal];
  selectTab(f, '항소심');
  const current = () => states[4][1];
  const find = (type, label) => nodes(f.render(), n => n.type === type && n.props['aria-label'] === label)[0];
  setAppealMode(f, true);
  assert(current().appealValues);
  const fieldset = title => nodes(f.render(), n => n.type === 'fieldset' &&
    text(nodes(n, child => child.type === 'legend')[0]) === title)[0];
  const legends = nodes(f.render(), n => n.type === 'legend').map(text);
  assert(legends.indexOf('항소심 참여 당사자') < legends.indexOf('본소'));
  assert(legends.indexOf('항소심 참여 당사자') < legends.indexOf('반소'));
  assert(text(f.render()).includes('본소·반소 항소 범위에는 여기서 선택한 당사자만 표시됩니다.'));
  assert.equal(nodes(fieldset('항소심 참여 당사자'), n => n.type === 'input').length, 4);
  assert.equal(find('input', '본소 원고 불복금액 (원)'), undefined, '선택 전 금액 입력은 숨김');
  assert.deepEqual(nodes(fieldset('본소 항소한 측'), n => n.type === 'label').map(text), ['원고', '피고', '쌍방', '항소 없음']);
  chooseClaimSide(f, '본소', '원고');
  const counterSideLabels = nodes(fieldset('반소 항소한 측'), n => n.type === 'label');
  assert.deepEqual(counterSideLabels.map(text), ['반소원고', '반소피고', '쌍방', '항소 없음']);
  assert(counterSideLabels.every(label => nodes(label, n => n.type === 'input')[0].props.type === 'radio'));
  chooseClaimSide(f, '반소', '항소 없음');
  assert.equal(current().appealValues.counter.appellantSide, '없음');
  assert.match(text(find('div', '반소 항소심 소가')), /0원/);
  chooseClaimSide(f, '반소', '쌍방');
  assert.equal(current().appealValues.counter.appellantSide, '양측');
  assert.deepEqual(current().appealValues.main.plaintiff.partyIds, ['a'], '단독 당사자는 자동 선택');
  for (const who of ['신청인 2 a2', '피신청인 2 b2']) {
    const participant = nodes(fieldset('항소심 참여 당사자'), n => n.type === 'label' && text(n).trim() === who)[0];
    nodes(participant, n => n.type === 'input')[0].props.onChange({ target: { checked: true } });
  }
  for (const title of ['본소 원고 항소인', '반소 원고 항소인', '반소 피고 항소인']) {
    assert.equal(nodes(fieldset(title), n => n.type === 'input').length, 2, title);
  }
  assert(text(fieldset('본소 원고 항소인')).includes('신청인 2 a2'));
  assert(text(fieldset('반소 피고 항소인')).includes('신청인 2 a2'));
  assert.equal(fieldset('본소 피고 항소인'), undefined, '항소하지 않은 측의 선택은 숨김');
  assert(text(fieldset('반소 원고 항소인')).includes('피신청인 2 b2'));
  assert(text(f.render()).includes('당사자별 소가는 비용 안분에만 사용하며'));
  assert.equal(find('input', '본소 원고 불복금액 (원)').props.disabled, false);
  assert.equal(find('input', '반소 원고 불복금액 (원)').props.disabled, false);
  assert.doesNotMatch(text(find('div', '본소 항소심 소가')), /원$/);
  assert(text(f.render()).includes('항소인·불복금액 입력 필요'));
  assert(text(f.render()).includes('청구별 항소 범위와 불복 금액을 완료하면 보수 한도를 계산합니다.'));
  const selectAppellant = (title, id) => {
    const fieldset = nodes(f.render(), n => n.type === 'fieldset' &&
      text(nodes(n, child => child.type === 'legend')[0]) === title)[0];
    assert(fieldset, title);
    const person = nodes(fieldset, n => n.type === 'label' && text(n).includes(id))[0];
    assert(person, `${title}: ${id}`);
    nodes(person, n => n.type === 'input')[0].props.onChange({ target: { checked: true } });
  };
  const enter = (label, value) => {
    const input = find('input', label);
    assert(input, label);
    input.props.onChange({ currentTarget: { value, selectionStart: value.length, setSelectionRange() {} } });
  };
  selectAppellant('본소 원고 항소인', 'a2');
  assert.equal(find('input', '본소 원고 불복금액 (원)').props.disabled, false);
  enter('본소 원고 불복금액 (원)', '20000000');
  enter('반소 원고 불복금액 (원)', '15000000');
  enter('반소 피고 불복금액 (원)', '10000000');
  assert.deepEqual(current().appealValues.main.plaintiff.partyIds, ['a', 'a2']);
  assert.deepEqual(current().appealValues.counter.defendant.partyIds, ['a']);
  assert.equal(current().value, '20000000');
  assert.equal(current().counterValue, '25000000');
  assert.deepEqual(['a', 'b'].map(id => current().members[id].role), ['항소인 겸 피항소인', '항소인 겸 피항소인']);
  assert.equal(find('input', '본소 항소심 소가 (원)'), undefined);
  assert.equal(find('input', '반소 항소심 소가 (원)'), undefined);
  assert.match(text(find('div', '본소 항소심 소가')), /20,000,000원/);
  assert.match(text(find('div', '반소 항소심 소가')), /25,000,000원/);
  current().rules = [{ id: 'counter-part', claim: '반소', appealPart: '원고', left: ['a'], right: ['b'], mode: '2측 전부 부담', scope: '항소심 비용' }];
  setAppealMode(f, false);
  assert(current().appealValues, '불복 부분별 주문이 남아 있으면 상세 입력을 해제하지 않는다');
});

test('본안·신청비용·송달료 금액은 오른쪽 정렬·콤마 표시하고 저장값은 숫자만 유지', () => {
  const f = setup(true);
  f.current().mainValues = [{ id: 'shared', side: '신청인측', ids: ['a', 'a2'], amount: '2000000' }];
  f.current().costs.push({ id: 'stamp', payer: 'a', kind: '인지대', paid: '1234567', refund: '12345', ids: ['a'], shared: false, method: '' });
  states[7] = [{ id: 'delivery', kind: '송달료', paid: '17642', refund: '1000', payer: 'a', ids: ['a'], shared: false, method: '', deliveryDetail: { incurred: '12000', decision: '5640', mobile: '2' } }];
  const root = f.render();
  const amounts = nodes(root, n => n.type === 'input' && n.props['aria-label']?.endsWith('(원)'));
  const labels = amounts.map(input => input.props['aria-label']);
  for (const label of [
    '본소 전체 소가 (원)', '반소 전체 소가 (원)', '변호사보수액 (원)', '납부액 (원)', '환급액 (원)',
    '기발생 송달료 (원)', '결정정본 송달료 (원)',
  ]) {
    assert(labels.includes(label), label);
  }
  assert(labels.some(label => label.includes('모바일')), '모바일 송달료 금액도 검사');
  assert(labels.some(label => label.endsWith('공통 소가 (원)')), '공통소가 금액도 검사');
  for (const input of amounts) {
    assert(input.props.className.includes('text-right'), input.props['aria-label']);
    const digits = input.props.value.replaceAll(',', '');
    assert.equal(input.props.value, /^\d+$/.test(digits) ? BigInt(digits).toLocaleString('ko-KR') : digits, input.props['aria-label']);
  }
  const fields = nodes(root, n => n.type === 'label' && n.props.className?.startsWith('block min-w-0 font-medium text-slate-800'));
  for (const field of fields) {
    const input = nodes(field, n => n.type === 'input')[0];
    if (input?.props['aria-label']?.endsWith('(원)')) assert.equal(text(field), input.props['aria-label'], '입력칸 위 중복 금액 없음');
  }
  const feeInput = amounts.find(n => n.props['aria-label'] === '변호사보수액 (원)');
  const element = { value: '1,234,567', selectionStart: 9, setSelectionRange() {} };
  feeInput.props.onChange({ currentTarget: element });
  assert.equal(f.current().costs[0].paid, '1234567');
  assert.equal(nodes(f.render(), n => n.type === 'input' && n.props['aria-label'] === '변호사보수액 (원)')[0].props.value, '1,234,567');
  clickText(f.render(), '③ 계산 결과');
  clickText(f.render(), '② 부담주문 입력');
  const toggleSeparate = checked => nodes(f.render(), n => n.type === 'input' && n.props['aria-controls'] === 'application-separate-basis')[0]
    .props.onChange({ currentTarget: { checked } });
  toggleSeparate(true);
  nodes(f.render(), n => n.type === 'select' && n.props['aria-label'] === '소송비용확정신청비용 부담 기준')[0]
    .props.onChange({ currentTarget: { value: 'manual' } });
  assert.equal(states[7][0].application.useManualAllocation, true);
  toggleSeparate(false);
  clickText(f.render(), '① 사건·비용 입력');
  assert(!text(f.render()).includes('검토 인정액 조정 (선택)'));
});

test('저장된 기본 부담 주문만 연결된 당사자는 삭제할 수 있고 편집 주문은 보호', () => {
  for (const edited of [false, true]) {
    const f = setup();
    const button = name => nodes(f.render(), n => n.type === 'button' && text(n).trim() === name)[0];
    button('새 사건').props.onClick();
    button('+ 신청인 추가').props.onClick();

    const stage = f.current();
    assert.deepEqual(stage.rules, [], '새 사건은 부담주문을 미리 확정하지 않음');
    const defaultOrder = { id: stage.id + '-default-order', left: ['a'], right: ['b'], mode: '2측 전부 부담',
      n: '1', d: '1', scope: '1심 비용', claim: '', leftMethod: '균분', rightMethod: '균분' };
    stage.rules = [Object.fromEntries(Object.entries(defaultOrder).reverse())];
    if (edited) stage.rules[0].mode = '각자 부담';
    states[12] = 14;

    const row = nodes(f.render(), n => n.type === 'button' && n.props['aria-label'] === '신청인 1 선택')[0];
    assert.equal(row.props['aria-pressed'], false);
    row.props.onClick();
    const remove = nodes(f.render(), n => n.type === 'button' && n.props['aria-label'] === '신청인 1 삭제')[0];
    remove.props.onClick();
    assert.equal(states[3].some(p => p.id === 'a'), edited);
    assert.equal(Object.hasOwn(f.current().members, 'a'), edited);
    assert.equal(f.current().rules.length, edited ? 1 : 0);
    if (edited) assert.match(states[8].message, /1심 부담 주문 1/);
  }
});

function detailedStampFixture() {
  const f = setup(true);
  f.current().level = '항소심';
  selectTab(f, '항소심');
  f.current().costs = [];
  f.current().appealValues = {
    main: { plaintiff: { partyIds: ['a'], amount: '20000000' }, defendant: { partyIds: [], amount: '' } },
    counter: { plaintiff: { partyIds: ['b'], amount: '15000000' }, defendant: { partyIds: ['a'], amount: '10000000' } },
  };
  f.current().rules = ['본소', '반소'].map(claim => ({ id: claim, claim, left: ['a', 'a2'], right: ['b', 'b2'],
    mode: '2측 전부 부담', scope: '항소심 비용', leftMethod: '균분', rightMethod: '균분' }));
  return f;
}
function stampSection(f, side = '신청인측') {
  return nodes(f.render(), n => n.type === 'section' && n.props['aria-label'] === side + ' 인지대')[0];
}

test('반소를 체크하면 신규 제기와 기존 반소를 분기하고 신규 인지대와 소가를 별도로 저장한다', () => {
  const f = detailedStampFixture();
  const s = f.current();
  s.counter = '';
  s.counterValue = '';
  s.rules = [];
  delete s.appealValues.counter;
  delete s.members.a2;
  delete s.members.b2;
  const chooseType = title => {
    const label = nodes(f.render(), n => n.type === 'label' && text(n) === title)[0];
    nodes(label, n => n.type === 'input' && n.props.type === 'radio')[0].props.onChange();
  };
  const counter = nodes(f.render(), n => n.type === 'label' && text(n) === '반소')[0];
  nodes(counter, n => n.type === 'input')[0].props.onChange({ target: { checked: true } });
  assert.match(text(f.render()), /항소심 반소 유형을 선택하세요/);
  assert.doesNotMatch(text(f.render()), /반소 항소한 측/);

  chooseType('항소심에서 처음 제기한 반소');
  const counterSection = () => nodes(f.render(), n => n.type === 'fieldset' && n.props['data-claim'] === '반소')[0];
  enterAmount(counterSection(), '소가 (원)', '50000000');
  enterAmount(f.render(), '본소 원고 불복금액 (원)', '100000000');
  assert.equal(f.current().members.b.role, '피항소인');
  assert.deepEqual(f.current().appealCounterFiling, { plaintiffIds: ['b'], defendantIds: ['a'], value: '50000000', number: '' });
  assert.doesNotMatch(text(counterSection()), /불복금액|청구확장 추가/);
  assert.match(text(appealValueTotal(f)), /150,000,000원/);

  chooseType('1심에서 제기한 반소');
  assert.match(text(counterSection()), /반소 항소한 측/);
  chooseClaimSide(f, '반소', '항소 없음');
  assert.equal(f.current().counterValue, '0');
  chooseType('항소심에서 처음 제기한 반소');
  assert.equal(f.current().appealCounterFiling.value, '50000000');
  setAppealMode(f, false);
  assert.equal(f.current().appealCounterFiling.value, '50000000');
  setAppealMode(f, true);
  assert.match(text(appealValueTotal(f)), /150,000,000원/);

  const stamp = () => stampSection(f, '피신청인측');
  assert.deepEqual(nodes(stamp(), n => n.type === 'strong').map(text), ['인지대 (신규반소)', '345,000원', '310,500원']);
  assert.match(text(stamp()), /인지대 \(신규반소\)/);
  assert.match(text(stamp()), /소가 기준 인지액 \(참고\)/);
  assert.match(text(stamp()), /본소와 목적이 같은 반소장의 차액은 반영하지 않습니다\./);
  enterAmount(stamp(), '납부액 (원)', '250000');
  enterAmount(stamp(), '환급액 (원)', '20000');
  assert.deepEqual(f.current().costs.map(c => [c.stampEntry, c.payer, c.paid, c.refund]), [['counter-filing', 'b', '250000', '20000']]);
  chooseType('1심에서 제기한 반소');
  assert.equal(f.current().appealCounterMode, 'new');
  assert.match(text(f.render()), /연결된 반소 비용·부담 주문/);
  assert.equal(f.current().costs[0].paid, '250000');
});

test('반소 없는 1심의 소가 기준 인지액은 원고 측에만 표시한다', () => {
  const f = setup();
  f.current().claimRelations = [];
  f.current().costs.push({ id: 'saved-stamp', kind: '인지대', payer: 'b', ids: ['b'], side: '피신청인측',
    claim: '본소', stampEntry: 'claim', shared: false, paid: '4200', refund: '0', title: '', evidence: '' });
  const referenceShown = side => text(stampSection(f, side)).includes('소가 기준 인지액 (참고)');

  assert.equal(referenceShown('신청인측'), true);
  assert.equal(referenceShown('피신청인측'), false);
  const savedAmount = nodes(stampSection(f, '피신청인측'), n => n.type === 'input' && n.props['aria-label'] === '납부액 (원)')[0];
  assert.equal(savedAmount.props.value, '4,200');

  delete f.current().mainValueTarget;
  assert.equal(referenceShown('신청인측'), true);
  assert.equal(referenceShown('피신청인측'), false);

  const plaintiff = nodes(f.render(), n => n.type === 'select' && n.props['aria-label'] === '1심 원고 선택')[0];
  plaintiff.props.onChange({ target: { value: '피신청인측' } });
  assert.equal(referenceShown('신청인측'), false);
  assert.equal(referenceShown('피신청인측'), true);

  const counter = nodes(f.render(), n => n.type === 'label' && text(n) === '반소')[0];
  nodes(counter, n => n.type === 'input')[0].props.onChange({ target: { checked: true } });
  assert.equal(referenceShown('신청인측'), true);
  assert.equal(referenceShown('피신청인측'), true);
});

function clickText(root, title) {
  const button = nodes(root, n => n.type === 'button' && text(n) === title)[0];
  assert(button, title); button.props.onClick();
}
function enterAmount(root, label, value) {
  const field = nodes(root, n => n.type === 'input' && n.props['aria-label'] === label)[0];
  assert(field, label);
  field.props.onChange({ currentTarget: { value, selectionStart: value.length, setSelectionRange() {} } });
}
function setAppealMode(f, detailed) {
  const labels = detailed ? ['불복금액으로 계산', '항소범위 상세 입력'] : ['소가 직접 입력'];
  const mode = nodes(f.render(), n => n.type === 'label' && labels.includes(text(n)))[0];
  assert(mode);
  nodes(mode, n => n.type === 'input')[0].props.onChange();
}
function chooseClaimSide(f, claim, side) {
  const fieldset = nodes(f.render(), n => n.type === 'fieldset' && n.props['data-claim'] === claim)[0];
  const choice = nodes(fieldset, n => n.type === 'label' && text(n) === side)[0];
  assert(choice, claim + ' ' + side);
  nodes(choice, n => n.type === 'input')[0].props.onChange();
}

test('항소범위와 안분 기준은 청구별 통합 영역에 모으고 비용·주문보다 먼저 배치한다', () => {
  const f = detailedStampFixture();
  const root = f.render();
  const integrated = nodes(root, n => n.type === 'section' && n.props['aria-label'] === '항소범위·소가·비용 안분')[0];
  assert(integrated);
  assert.deepEqual(nodes(integrated, n => n.type === 'fieldset' && n.props['data-claim']).map(n => n.props['data-claim']), ['본소', '반소']);
  assert.equal(nodes(integrated, n => n.type === 'section' && n.props.id?.startsWith('allocation-')).length, 2);
  const counterSettings = integrated.props.children.find(n => n?.props?.['aria-label'] === '반소 설정');
  assert(counterSettings);
  const feeSettingsRow = integrated.props.children[integrated.props.children.indexOf(counterSettings) + 1];
  const feeSettings = feeSettingsRow?.type === 'fieldset' ? feeSettingsRow : feeSettingsRow?.props?.children?.[0];
  assert.equal(feeSettings.type, 'fieldset');
  assert.equal(text(feeSettings.props.children[0]), '보수 산정 시 본소·반소 소가 적용');
  assert(text(root).indexOf('항소범위·소가·비용 안분') < text(root).indexOf('② 소송비용부담 주문'));
  assert(text(root).indexOf('소송비용 부담 주문') < text(root).indexOf('신청인 측 지출 비용'));
  assert.equal(nodes(root, n => n.type === 'input' && n.props['aria-label'] === '반소 사건번호').length, 1);
  assert.equal(nodes(root, n => n.type === 'div' && n.props['aria-label'] === '본소 항소심 소가').length, 1);
  assert.equal(nodes(root, n => n.type === 'label' && text(n) === '당사자별 소가 · 비용 안분용').length, 0);
});

test('소가 직접 입력으로 전환 후 돌아와도 불복금액·선택·수동 소가를 보존한다', () => {
  const f = detailedStampFixture();
  const original = structuredClone(f.current().appealValues);
  const allocation = structuredClone(f.current().members);
  setAppealMode(f, false);
  assert.equal(f.current().appealValues, undefined);
  assert.deepEqual(f.current().appealValuesDraft, original);
  f.current().claimExpansions = [{ id: 'main-expansion', claim: '본소', partyId: 'a', before: '5000000', after: '7000000' }];
  enterAmount(f.render(), '본소 항소심 소가 (원)', '7000000');
  enterAmount(f.render(), '반소 항소심 소가 (원)', '8000000');
  assert(text(appealValueTotal(f)).includes('15,000,000원'));
  setAppealMode(f, true);
  assert.deepEqual(f.current().appealValues, original);
  assert.equal(f.current().value, '20000000');
  assert.equal(f.current().counterValue, '25000000');
  assert.equal(f.current().members.a.value, allocation.a.value);
  setAppealMode(f, false);
  assert.equal(f.current().value, '7000000');
  assert.equal(f.current().counterValue, '8000000');
});

test('항소한 측 변경은 삭제될 입력을 먼저 확인하고 안분용 금액은 보존한다', () => {
  const f = detailedStampFixture();
  const original = structuredClone(f.current().appealValues.main);
  const members = structuredClone(f.current().members);
  const claimRoot = () => nodes(f.render(), n => n.type === 'fieldset' && n.props['data-claim'] === '본소')[0];
  chooseClaimSide(f, '본소', '항소 없음');
  assert.deepEqual(f.current().appealValues.main, original);
  assert(text(claimRoot()).includes('비용 안분용 소가는 유지됩니다.'));
  clickText(claimRoot(), '취소');
  assert.deepEqual(f.current().appealValues.main, original);
  chooseClaimSide(f, '본소', '항소 없음');
  clickText(claimRoot(), '항소한 측 변경');
  assert.equal(f.current().appealValues.main.appellantSide, '없음');
  assert.equal(f.current().value, '0');
  assert.equal(f.current().counterValue, '25000000');
  assert.equal(f.current().members.a.value, members.a.value);
  assert.equal(f.current().members.a.counterValue, members.a.counterValue);
});

test('동일 당사자의 본소·반소 안분용 금액을 독립적으로 수정하고 불복금액을 유지한다', () => {
  const f = detailedStampFixture();
  const original = structuredClone(f.current().appealValues);
  enterAmount(f.render(), '신청인 1 a 본소 당사자별 소가 · 비용 안분용 (원)', '300');
  enterAmount(f.render(), '신청인 1 a 반소 당사자별 소가 · 비용 안분용 (원)', '700');
  enterAmount(f.render(), '피신청인 1 b 본소 당사자별 소가 · 비용 안분용 (원)', '900');
  assert.equal(f.current().members.a.value, '300');
  assert.equal(f.current().members.a.counterValue, '700');
  assert.equal(f.current().members.b.value, '900');
  assert.equal(f.current().allocationByClaim, true);
  assert.deepEqual(f.current().appealValues, original);
  const counterAlloc = nodes(f.render(), n => n.type === 'section' && n.props.id === `allocation-${f.current().id}-반소`)[0];
  const mainAlloc = nodes(f.render(), n => n.type === 'section' && n.props.id === `allocation-${f.current().id}-본소`)[0];
  const counterRadios = nodes(counterAlloc, n => n.type === 'input' && n.props.type === 'radio');
  const mainRadios = nodes(mainAlloc, n => n.type === 'input' && n.props.type === 'radio');
  assert.notEqual(counterRadios[0].props.name, mainRadios[0].props.name);
  const equalLabel = nodes(counterAlloc, n => n.type === 'label' && text(n) === '미사용 (균분)')[0];
  nodes(equalLabel, n => n.type === 'input' && n.props.type === 'radio')[0].props.onChange();
  assert.equal(f.current().useCounterIndividualValues, false);
  assert.equal(f.current().useCounterClaimRelations, false);
  assert.equal(f.current().useIndividualValues, true);
  assert.equal(f.current().members.a.counterValue, '700');
  assert.deepEqual(f.current().appealValues, original);
});

test('새 항소심은 불복금액 입력으로 시작하고 미작성 심급은 다시 해제할 수 있다', () => {
  const f = setup();
  const toggle = () => {
    const checkbox = nodes(nodes(f.render(), n => n.type === 'label' && text(n) === '항소심')[0], n => n.type === 'input')[0];
    return checkbox;
  };
  toggle().props.onChange({ target: { checked: true } });
  const appeal = states[4].find(s => s.level === '항소심');
  assert.equal(appeal.mainValueTarget, '신청인측');
  assert.equal(appeal.appealValues.main.appellantSide, '미선택');
  assert.equal(appeal.allocationByClaim, true);
  assert(text(f.render()).includes('항소범위 선택 전'));
  toggle().props.onChange({ target: { checked: false } });
  assert.equal(states[4].some(s => s.level === '항소심'), false);
});

test('본소 원고 측 변경은 항소범위 초기화를 확인하고 취소 시 작성값을 보존한다', () => {
  const f = detailedStampFixture();
  const original = structuredClone(f.current().appealValues);
  const choose = () => nodes(f.render(), n => n.type === 'select' && n.props['aria-label'] === '본소 원고 측')[0]
    .props.onChange({ target: { value: '피신청인측' } });
  choose();
  assert.deepEqual(f.current().appealValues, original);
  assert.equal(f.current().mainValueTarget, '신청인측');
  clickText(f.render(), '취소');
  assert.deepEqual(f.current().appealValues, original);
  choose();
  clickText(f.render(), '본소 원고 측 변경');
  assert.equal(f.current().mainValueTarget, '피신청인측');
  assert.equal(f.current().appealValues.main.appellantSide, '미선택');
  assert.equal(f.current().appealValues.counter.appellantSide, '미선택');
  assert.equal(f.current().members.a.value, '10000000');
});

test('항소심 인지대는 측별 합계 입력칸 하나를 표시하고 입력 전에는 비용을 생성하지 않는다', () => {
  const f = detailedStampFixture();
  const root = f.render();
  assert.equal(f.current().costs.length, 0);
  assert(text(root).includes('인지대 (항소심)'));
  assert.equal(nodes(root, n => n.type === 'select' && n.props['aria-label'] === '비용 발생 범위').length, 0);
  assert.equal(nodes(root, n => n.type === 'button' && text(n) === '자동 연결로 돌아가기').length, 0);
  assert.match(text(stampSection(f)), /본소·반소 인지대는 합산해/);
  assert.doesNotMatch(text(stampSection(f, '피신청인측')), /본소·반소 인지대는 합산해/);
  const applicantStampText = text(stampSection(f));
  assert.match(applicantStampText, /합산 소가 · 본소 20,000,000원 \+ 반소 10,000,000원 = 30,000,000원/);
  assert.match(applicantStampText, /서면 제출 · \(30,000,000원 × 0\.45% \+ 5,000원\) × 1\.5 = 210,000원/);
  assert.match(applicantStampText, /전자소송 · 210,000원 × 0\.9 = 189,000원/);
  assert.equal((applicantStampText.match(/서면 제출 ·/g) || []).length, 1);
  assert.doesNotMatch(text(stampSection(f, '피신청인측')), /합산 소가/);
  for (const side of ['신청인측', '피신청인측']) {
    assert.equal(nodes(stampSection(f, side), n => n.type === 'button' && text(n).startsWith('+ ')).length, 0);
  }
  assert.equal(nodes(stampSection(f), n => n.type === 'input' && n.props['aria-label'] === '납부액 (원)').length, 1);
  enterAmount(stampSection(f), '납부액 (원)', '100');
  enterAmount(stampSection(f, '피신청인측'), '납부액 (원)', '300');
  assert.deepEqual(f.current().costs.map(c => [c.claim, c.appealPart, c.payer, c.paid, c.stampEntry]), [
    ['공통', undefined, 'a', '100', 'appeal-total'], ['공통', undefined, 'b', '300', 'appeal-total'],
  ]);
  enterAmount(f.render(), '본소 원고 불복금액 (원)', '30000000');
  assert.match(text(stampSection(f)), /합산 소가 · 본소 30,000,000원 \+ 반소 10,000,000원 = 40,000,000원/);
  assert.match(text(stampSection(f)), /전자소송 · 277,500원 × 0\.9 → 249,700원 \(100원 미만 버림\)/);
  assert.deepEqual(f.current().costs.map(c => c.paid), ['100', '300']);
  assert.equal(nodes(f.render(), n => n.type === 'select' && n.props['aria-label'] === '반소 비용 적용 불복 부분').length, 0);
});

function appealValueTotal(f) {
  return nodes(f.render(), n => n.type === 'section' && n.props['aria-label'] === '전체 항소심 소가')[0];
}

test('본소와 반소의 청구확장은 항소인과 별개로 입력하고 실제 납부액을 보존한다', () => {
  const f = detailedStampFixture();
  f.current().appealValues.counter = {
    appellantSide: '피고', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: ['a'], amount: '626196802' },
  };
  const claim = name => nodes(f.render(), n => n.props['data-claim'] === name)[0];
  const displayedSoga = name => {
    const box = nodes(claim(name), n => n.type === 'div' && n.props['aria-label'] === `${name} 항소심 소가`)[0];
    const m = text(box).match(new RegExp(`${name} 항소심 소가\\s*([\\d,]+)원`));
    return m ? m[1] : '';
  };
  const knownAppeal = structuredClone(f.current().appealValues);
  assert.equal(nodes(stampSection(f, '피신청인측'), n => n.type === 'input').length, 0);
  clickText(claim('반소'), '+ 청구확장 추가');
  assert.equal(displayedSoga('반소'), '');
  assert.match(text(claim('반소')), /확장한 당사자를 선택하면 해당 측 지출 비용에 인지대 계산 내역이 표시됩니다/);
  assert.match(text(claim('반소')), /청구확장의 변경 전·후 청구액 입력 필요/);
  assert.match(text(appealValueTotal(f)), /청구확장의 변경 전·후 청구액을 확인하세요/);
  const party = nodes(claim('반소'), n => n.type === 'select' && n.props['aria-label'] === '반소 확장한 당사자')[0];
  party.props.onChange({ target: { value: 'b' } });
  const respondentStamp = () => stampSection(f, '피신청인측');
  assert.doesNotMatch(text(claim('반소')), /청구확장 인지대 계산 보기/);
  const feePanel = () => nodes(respondentStamp(), n => n.type === 'div' && n.props['aria-live'] === 'polite' &&
    text(n).startsWith('반소 청구확장 인지대 차액 계산 (참고)'))[0];
  assert.equal(feePanel().type, 'div', '항소하지 않은 측에도 접히지 않은 계산 내역을 표시');
  assert.match(text(feePanel()), /청구확장의 변경 전·후 청구액을 확인하세요/);
  enterAmount(claim('반소'), '반소 변경 전 청구액 (원)', '626196802');
  enterAmount(claim('반소'), '반소 변경 후 청구액 (원)', '3519345199');
  assert.match(text(claim('반소')), /확장액 · 2,893,148,397원/);
  assert.equal(displayedSoga('반소'), '3,519,345,199');
  assert.equal(displayedSoga('본소'), '20,000,000');
  assert.match(text(claim('반소')), /불복 소가 626,196,802원 \+ 청구확장 소가 2,893,148,397원/);
  assert.deepEqual(f.current().appealValues, knownAppeal);
  assert.match(text(feePanel()), /변경 전 기준 · \(626,196,802원 × 0\.4% \+ 55,000원\) × 1\.5 → 3,839,600원/);
  assert.match(text(feePanel()), /변경 후 기준 · \(3,519,345,199원 × 0\.35% \+ 555,000원\) × 1\.5 → 19,309,000원/);
  assert.match(text(feePanel()), /서면 제출 · 19,309,000원 − 3,839,600원 = 15,469,400원/);
  assert.match(text(feePanel()), /전자소송 · 15,469,400원 × 0\.9 → 13,922,400원/);
  assert.equal(nodes(feePanel(), n => n.type === 'input').length, 0);
  assert.equal(f.current().costs.length, 0, '참고액은 실제 납부액으로 저장하지 않음');
  assert.doesNotMatch(text(respondentStamp()), /소가 기준 인지액 \(참고\)/);
  enterAmount(respondentStamp(), '납부액 (원)', '13922400');
  assert.deepEqual(f.current().costs.map(c => [c.stampEntry, c.claim, c.payer, c.paid]), [['expansion', '반소', 'b', '13922400']]);
  assert.equal(nodes(claim('반소'), n => n.type === 'button' && text(n) === '청구확장 삭제').length, 0);
  enterAmount(claim('반소'), '반소 변경 후 청구액 (원)', '3600000000');
  assert.equal(displayedSoga('반소'), '3,600,000,000');
  assert.equal(f.current().costs[0].paid, '13922400');
  assert.equal(calculateLitigationCosts(f.parties, [f.current()], []).stageResults[0].counterValue, 626196802n);
  clickText(claim('본소'), '+ 청구확장 추가');
  assert.deepEqual(f.current().claimExpansions.map(row => row.claim), ['반소', '본소']);
  enterAmount(claim('본소'), '본소 변경 전 청구액 (원)', '20000000');
  enterAmount(claim('본소'), '본소 변경 후 청구액 (원)', '30000000');
  assert.match(text(appealValueTotal(f)), /3,630,000,000원합산 · 본소 30,000,000원 \+ 반소 3,600,000,000원/);
  const absorb = nodes(f.render(), n => n.type === 'input' && n.props.name === `counter-fee-mode-${f.current().id}` && n.props.value === '흡수')[0];
  absorb.props.onChange();
  assert.match(text(appealValueTotal(f)), /3,600,000,000원흡수 · 본소 30,000,000원과 반소 3,600,000,000원 중 큰 금액/);
  for (const name of ['본소', '반소']) {
    const content = text(claim(name));
    assert(content.indexOf(`${name} 청구확장`) < content.indexOf(`${name} 항소심 소가`));
    assert.equal(nodes(claim(name), n => n.type === 'div' && n.props['aria-label'] === `${name} 항소심 소가`).length, 1);
    if (content.includes(`${name} 비용 안분 기준`)) {
      assert(content.indexOf(`${name} 항소심 소가`) < content.indexOf(`${name} 비용 안분 기준`));
    }
  }
});

test('다수 항소인은 기본 공동지출 한 건으로 소가 비율 안분하고 균분으로 변경할 수 있다', () => {
  const f = detailedStampFixture();
  f.current().appealValues.main.plaintiff.partyIds.push('a2');
  enterAmount(stampSection(f), '납부액 (원)', '100');
  assert.equal(f.current().costs.length, 1);
  assert.equal(f.current().costs[0].shared, true);
  assert.deepEqual(f.current().costs[0].ids, ['a', 'a2']);
  assert.equal(f.current().costs[0].method, '안분');
  clickText(stampSection(f), '균분(1/n)');
  assert.equal(f.current().costs[0].method, '균분');
});

test('합계 인지대의 배분액·안분 기준 요약을 확인하고 항소인 변경과 상세입력 해제를 안전하게 처리한다', () => {
  const f = detailedStampFixture();
  f.current().appealValues.main.plaintiff.partyIds.push('a2');
  enterAmount(stampSection(f), '납부액 (원)', '1000');
  const select = (label, value) => {
    const field = nodes(stampSection(f), n => n.type === 'select' && n.props['aria-label'] === label)[0];
    assert(field, label);
    field.props.onChange({ target: { value } });
  };
  assert.doesNotMatch(text(stampSection(f)), /두 배분액의 합계/);
  select('본소·반소 인지대 배분 방식', '직접 입력');
  assert.match(text(stampSection(f)), /두 배분액의 합계는 실지출액/);
  enterAmount(stampSection(f), '본소 인지대 실지출 배분액 (원)', '600');
  enterAmount(stampSection(f), '반소 인지대 실지출 배분액 (원)', '400');
  assert.equal(
    nodes(stampSection(f), n => n.type === 'input' && n.props['aria-label']?.includes('안분 소가')).length,
    0,
    '인지대 섹션에 중복 안분 소가 입력칸을 표시하지 않음'
  );
  assert.match(text(stampSection(f)), /안분 기준 소가 · 신청인 1 a 10,000,000원 \/ 신청인 2 a2 20,000,000원/);
  assert.deepEqual(f.current().costs[0].stampAllocation, {
    amounts: { main: '600', counter: '400' },
  });
  // 기존 저장 자료의 인지대 전용 안분 소가가 남아 있을 때는 전환 버튼으로 정리할 수 있다.
  f.current().costs[0].stampAllocation.partyValues = { main: { a: '100', a2: '300' } };
  assert.match(text(stampSection(f)), /안분 기준 소가 · 신청인 1 a 100원 \/ 신청인 2 a2 300원/);
  clickText(stampSection(f), '위 비용 안분 기준 소가 사용으로 전환');
  assert.deepEqual(f.current().costs[0].stampAllocation, {
    amounts: { main: '600', counter: '400' },
  });
  const main = nodes(f.render(), n => n.type === 'fieldset' && text(nodes(n, c => c.type === 'legend')[0]) === '본소 원고 항소인')[0];
  const person = nodes(main, n => n.type === 'label' && text(n).includes('신청인 2 a2'))[0];
  nodes(person, n => n.type === 'input')[0].props.onChange({ target: { checked: false } });
  assert.deepEqual(f.current().costs[0].ids, ['a']);
  assert.equal(f.current().costs[0].paid, '1000');
  const original = structuredClone(f.current().costs);
  setAppealMode(f, false);
  assert(f.current().appealValues);
  assert.deepEqual(f.current().costs, original);
  assert(text(f.render()).includes('항소범위에 연결된 인지대 또는 불복 부분별 부담 주문이 있습니다.'));
});

test('항소범위 변경은 기존 금액·귀속을 보존하고 명시적으로 다른 청구로 옮길 때만 재연결', () => {
  const f = detailedStampFixture();
  f.current().costs = [{ id: 'old-stamp', kind: '인지대', payer: 'a', ids: ['a'], shared: false,
    paid: '', refund: '0', method: '안분', title: '', evidence: '', claim: '본소', stampEntry: 'appeal' }];
  enterAmount(stampSection(f), '납부액 (원)', '1234');
  const fieldset = nodes(f.render(), n => n.type === 'fieldset' &&
    n.props['data-claim'] === '본소')[0];
  const selected = nodes(fieldset, n => n.type === 'label' && text(n).includes('신청인 1 a'))[0];
  nodes(selected, n => n.type === 'input')[0].props.onChange({ target: { checked: false } });
  assert.equal(f.current().costs[0].paid, '1234');
  assert.equal(f.current().costs[0].payer, 'a');
  assert.equal(f.current().costs[0].claim, '본소');
  assert(text(stampSection(f)).includes('항소범위 변경으로 확인이 필요한 인지대'));
  clickText(stampSection(f), '기존 금액을 이 구역으로 이동 · 인지대 (반소항소 · 피고 불복분)');
  assert.equal(f.current().costs[0].paid, '1234');
  assert.equal(f.current().costs[0].claim, '반소');
  assert.equal(f.current().costs[0].appealPart, '피고');
});

test('기존 공동 인지대는 불러온 상태로 보존하고 합계 검증 후에만 청구별로 분리', () => {
  const f = detailedStampFixture();
  f.current().costs = [{ id: 'legacy', payer: 'a', kind: '인지대', paid: '500', refund: '100', recognized: '320',
    claim: '공통', claimSplit: '균분', shared: true, ids: ['a', 'a2'], method: '안분', title: '', evidence: '영수증' }];
  f.current().appealValues.main.plaintiff.partyIds.push('a2');
  f.current().appealValues.counter.defendant.partyIds.push('a2');
  const before = structuredClone(f.current().costs);
  f.render();
  assert.deepEqual(f.current().costs, before);
  for (const title of ['인지대 (본소항소)', '인지대 (반소항소 · 피고 불복분)']) {
    enterAmount(stampSection(f), title + ' 납부액 (원)', '200');
    enterAmount(stampSection(f), title + ' 환급액 (원)', '50');
    enterAmount(stampSection(f), title + ' 인정액 (원)', '150');
  }
  clickText(stampSection(f), '합계 확인 후 나누기');
  assert.deepEqual(f.current().costs, before, '합계 불일치 시 원본 보존');
  assert(text(stampSection(f)).includes('납부액 합계가 기존 내역과 같아야 합니다.'));
  for (const title of ['인지대 (본소항소)', '인지대 (반소항소 · 피고 불복분)']) {
    enterAmount(stampSection(f), title + ' 납부액 (원)', '250');
    enterAmount(stampSection(f), title + ' 인정액 (원)', '160');
  }
  clickText(stampSection(f), '합계 확인 후 나누기');
  assert.equal(f.current().costs.length, 2);
  assert.deepEqual(f.current().costs.map(c => [c.claim, c.paid, c.refund, c.recognized]),
    [['본소', '250', '50', '160'], ['반소', '250', '50', '160']]);
  assert(f.current().costs.every(c => c.shared && c.method === '안분' && c.ids.join(',') === 'a,a2' && c.evidence === '영수증'));
});

test('체크된 항소인이 없는 측에는 인지대 추가를 제공하지 않으며 다른 비목은 유지', () => {
  const f = detailedStampFixture();
  f.current().appealValues.counter.plaintiff = { partyIds: [], amount: '' };
  assert.equal(nodes(stampSection(f, '피신청인측'), n => n.type === 'button').length, 0);
  assert(text(stampSection(f, '피신청인측')).includes('항소인을 먼저 선택하세요.'));
  assert(nodes(f.render(), n => n.type === 'button' && text(n) === '+ 송달료').length > 0);
});

function singleApplicantAppealFixture() {
  const f = setup();
  const parties = [
    { id: 'a', name: 'a', group: '신청인' },
    { id: 'b', name: 'b', group: '피신청인' },
    { id: 'b2', name: 'b2', group: '피신청인' },
  ];
  const appeal = {
    id: 'appeal',
    level: '항소심',
    number: '2026나1',
    value: '50000000',
    mainValueTarget: '신청인측',
    useIndividualValues: true,
    allocationByClaim: true,
    appealValues: {
      main: {
        appellantSide: '피고',
        plaintiff: { partyIds: [], amount: '' },
        defendant: { partyIds: ['b', 'b2'], amount: '50000000' },
      },
    },
    counter: '반소',
    appealCounterMode: 'new',
    appealCounterFiling: { plaintiffIds: ['b', 'b2'], defendantIds: ['a'], value: '40000000', number: '2026나2' },
    useCounterIndividualValues: true,
    counterValue: '',
    counterFeeMode: '합산',
    members: {
      a: { role: '피항소인', number: '1', value: '', counterRole: '반소피고', counterValue: '' },
      b: { role: '항소인', number: '1', value: '', counterRole: '반소원고', counterValue: '' },
      b2: { role: '항소인', number: '2', value: '', counterRole: '반소원고', counterValue: '' },
    },
    costs: [
      {
        id: 'fee-a', side: '신청인측', payer: 'a', ids: ['a'], shared: false, kind: '변호사보수',
        paid: '4400000', refund: '0', method: '', opponentMethod: '안분', claim: '본소', title: '', evidence: '',
      },
      {
        id: 'fee-b-main', side: '피신청인측', payer: 'b', ids: ['b', 'b2'], shared: true, kind: '변호사보수',
        paid: '4400000', refund: '0', method: '안분', claim: '본소', title: '', evidence: '',
      },
      {
        id: 'fee-b-counter', side: '피신청인측', payer: 'b', ids: ['b', 'b2'], shared: true, kind: '변호사보수',
        paid: '3600000', refund: '0', method: '안분', claim: '반소', title: '', evidence: '',
      },
    ],
    rules: [
      {
        id: 'r-main', left: ['a'], right: ['b', 'b2'], mode: '비율로 분담', n: '1', d: '2',
        scope: '항소심 비용', claim: '본소', leftMethod: '균분', rightMethod: '안분',
      },
      {
        id: 'r-counter', left: ['a'], right: ['b', 'b2'], mode: '1측 전부 부담', n: '1', d: '1',
        scope: '항소심 비용', claim: '반소', leftMethod: '균분', rightMethod: '안분',
      },
    ],
  };
  states = { 3: parties, 4: [appeal], 5: appeal.id };
  const alloc = claim => nodes(f.render(), n => n.type === 'section' && n.props.id === `allocation-appeal-${claim}`)[0];
  const sideBox = (claim, title) => nodes(alloc(claim), n => n.type === 'div' && n.props.className === 'min-w-0 space-y-2.5' && text(n).startsWith(title))[0];
  const summaryOf = claim => text(nodes(alloc(claim), n => n.type === 'h4')[0]);
  return { f, alloc, sideBox, summaryOf };
}

test('항소심에서 단독 당사자 측은 비용 안분용 소가 입력 대신 안내를 표시하고 다수 측 입력만으로 계산한다', () => {
  const { f, alloc, sideBox, summaryOf } = singleApplicantAppealFixture();

  for (const claim of ['본소', '반소']) {
    assert.match(summaryOf(claim), /확인 필요/);
    const appSide = sideBox(claim, '신청인 측 당사자');
    assert.match(text(appSide), /단독 당사자\(안분 불필요\)/);
    assert.equal(nodes(appSide, n => n.type === 'input').length, 0);
    const oppSide = sideBox(claim, '피신청인 측 당사자');
    assert.equal(nodes(oppSide, n => n.type === 'input' && n.props.placeholder === '안분 기준 소가 입력').length, 2);
  }

  enterAmount(alloc('본소'), '피신청인 1 b 본소 당사자별 소가 · 비용 안분용 (원)', '30000000');
  enterAmount(alloc('본소'), '피신청인 2 b2 본소 당사자별 소가 · 비용 안분용 (원)', '20000000');
  enterAmount(alloc('반소'), '피신청인 1 b 반소 당사자별 소가 · 비용 안분용 (원)', '30000000');
  enterAmount(alloc('반소'), '피신청인 2 b2 반소 당사자별 소가 · 비용 안분용 (원)', '10000000');

  assert.match(summaryOf('본소'), /설정됨/);
  assert.doesNotMatch(summaryOf('본소'), /확인 필요/);
  assert.match(summaryOf('반소'), /설정됨/);
  assert.doesNotMatch(summaryOf('반소'), /확인 필요/);

  const calc = calculateLitigationCosts(states[3], states[4], []);
  assert.deepEqual(calc.main.errors, []);

  const { buildValueSummaryTable } = load('src/app/litigation-costs/statementPresentation.ts');
  const table = buildValueSummaryTable(states[4], calc.stageResults, states[3], p => p.name);
  assert.deepEqual(['a', 'b', 'b2'].map(id => table.rows.find(row => row.partyId === id).cells),
    [['50,000,000', '40,000,000'], ['30,000,000', '30,000,000'], ['20,000,000', '10,000,000']]);

  // 피신청인 2명 본소 항소 + 피신청인 2명 신규 반소 제기 인지대 모두 위 비용 안분 기준 소가만 사용하고 중복 입력칸을 띄우지 않는다.
  const oppStamp = () => stampSection(f, '피신청인측');
  assert.equal(
    nodes(oppStamp(), n => n.type === 'input' && n.props['aria-label']?.includes('안분 소가')).length,
    0
  );
  assert.equal(nodes(oppStamp(), n => n.type === 'button' && text(n) === '균분(1/n)').length, 2);
  assert.equal(nodes(oppStamp(), n => n.type === 'button' && text(n) === '소가 비율 안분').length, 2);
  assert.match(text(oppStamp()), /안분 기준 소가 · 피신청인 1 b 30,000,000원 \/ 피신청인 2 b2 20,000,000원/);
  assert.match(text(oppStamp()), /345,000원/);
  assert.match(text(oppStamp()), /277,500원/);
  const paidInputs = nodes(oppStamp(), n => n.type === 'input' && n.props['aria-label'] === '납부액 (원)');
  assert.equal(paidInputs.length, 2);
  paidInputs[0].props.onChange({ currentTarget: { value: '100000', selectionStart: 6, setSelectionRange() {} } });
  nodes(oppStamp(), n => n.type === 'input' && n.props['aria-label'] === '납부액 (원)')[1]
    .props.onChange({ currentTarget: { value: '200000', selectionStart: 6, setSelectionRange() {} } });
  const stampCalc = calculateLitigationCosts(states[3], states[4], []);
  assert.deepEqual(stampCalc.main.errors, []);
  const counterFilingLines = stampCalc.main.lines.filter(l => l.kind === '인지대 (신규반소)');
  assert.deepEqual(counterFilingLines.map(l => [l.owner, l.amount.n]), [['b', 150000n], ['b2', 50000n]]);
});

test('단독 당사자 측에 보관된 소가·공통소가 묶음은 입력 비우기로 함께 정리한다', () => {
  const { sideBox } = singleApplicantAppealFixture();
  const current = () => states[4][0];
  current().mainValues = [{ id: 'mb', side: '신청인측', ids: ['a'], amount: '50000000' }];
  current().counterValues = [{ id: 'cb', side: '신청인측', ids: ['a'], amount: '40000000' }];
  current().members.a = {
    role: '피항소인',
    number: '1',
    value: '50000000',
    counterRole: '반소피고',
    counterValue: '40000000',
  };

  assert.match(text(sideBox('본소', '신청인 측 당사자')), /보관된 입력: 50,000,000원 · 공통소가 묶음 \(50,000,000원\)/);
  clickText(sideBox('본소', '신청인 측 당사자'), '입력 비우기');
  assert.equal(current().members.a.value, '');
  assert.equal(current().mainValues.length, 0);
  assert.equal(current().members.a.counterValue, '40000000');
  assert.equal(current().counterValues.length, 1);

  assert.match(text(sideBox('반소', '신청인 측 당사자')), /보관된 입력: 40,000,000원 · 공통소가 묶음 \(40,000,000원\)/);
  clickText(sideBox('반소', '신청인 측 당사자'), '입력 비우기');
  assert.equal(current().members.a.counterValue, '');
  assert.equal(current().counterValues.length, 0);
});

test('지출비용과 소송비용액확정신청 추가 시 새 입력 항목이 버튼 바로 아래(최상단)에 표시된다', () => {
  const f = setup();
  f.current().costs = [];
  states[7] = [];

  const appCol = () => nodes(f.render(), n => n.type === 'div' && text(n).startsWith('신청인 측 지출 비용 ('))[0];
  const oppCol = () => nodes(f.render(), n => n.type === 'div' && text(n).startsWith('피신청인 측 지출 비용 ('))[0];
  const cardKinds = box => nodes(box, n => n.type === 'div' && typeof n.props.id === 'string' && n.props.id.startsWith('cost-expense-'))
    .map(card => text(nodes(card, n => n.type === 'strong')[0]));

  clickText(appCol(), '+ 변호사보수');
  clickText(appCol(), '+ 송달료');
  clickText(appCol(), '+ 기타 비용');
  assert.deepEqual(cardKinds(appCol()), ['기타 비용', '송달료', '변호사보수']);
  assert.deepEqual(f.current().costs.filter(c => c.side !== '피신청인측').map(c => c.kind), ['변호사보수', '송달료', '기타 비용']);

  clickText(oppCol(), '+ 송달료');
  clickText(oppCol(), '+ 기타 비용');
  assert.deepEqual(cardKinds(oppCol()), ['기타 비용', '송달료']);

  const firstStamp = () => stampSection(f, '신청인측');
  clickText(firstStamp(), '+ 인지대');
  f.current().costs.at(-1).paid = '10000';
  clickText(firstStamp(), '+ 인지대');
  const stampPaidValues = nodes(firstStamp(), n => n.type === 'input' && n.props['aria-label'] === '납부액 (원)')
    .map(input => input.props.value);
  assert.deepEqual(stampPaidValues, ['', '10,000']);

  const appSection = () => nodes(f.render(), n => n.type === 'div' && text(n).startsWith('소송비용액확정신청에 지출한 비용을 입력하세요.'))[0];
  clickText(appSection(), '+ 인지대');
  clickText(appSection(), '+ 서기료');
  clickText(appSection(), '+ 기타 비용');
  const appCards = nodes(appSection(), n => n.type === 'div' && n.props.className?.includes('grid gap-2.5 lg:grid-cols-2'))[0];
  assert.deepEqual(nodes(appCards, n => n.type === 'strong').map(text), ['기타 비용', '서기료', '인지대']);
  assert.deepEqual(states[7].map(c => c.kind), ['인지대', '서기료', '기타 비용']);
});

test('일부반소 예제는 새 탭으로 열고 바로 수정·저장하거나 금액·이름 비우기 및 초기화를 할 수 있다', () => {
  const main = setup();
  clickText(main.render(), '예시');
  const link = nodes(main.render(), n => n.type === 'a' &&
    n.props.href === '/litigation-costs?example=partial-counter')[0];
  assert.ok(link);
  assert.equal(link.props.target, undefined);
  assert.equal(link.props.rel, undefined);
  states = {};
  const guestDemo = (() => { cursor = 0; return expand(loaded.exports.default({ example: load('src/app/litigation-costs/examples.ts').examples.find(row => row.id === 'partial-counter') })); })();
  assert.equal(nodes(guestDemo, n => n.type === 'button' && text(n) === '불러오기').length, 0);
  assert.equal(nodes(guestDemo, n => n.props.id === 'lc-save').length, 0);
  states = {};
  const render = () => { cursor = 0; return expand(loaded.exports.default({ account: '1', example: load('src/app/litigation-costs/examples.ts').examples.find(row => row.id === 'partial-counter') })); };
  const demo = render();
  assert.match(text(demo), /15,245,400원/);
  assert.doesNotMatch(text(demo), /연습용 · 저장 안 됨|사건 구성|이 유형으로 새 사건 작성/);
  assert.ok(nodes(demo, n => n.props.id === 'lc-save').length > 0);
  assert.ok(nodes(demo, n => n.type === 'button' && text(n) === '불러오기').length > 0);
  assert.ok(nodes(demo, n => n.type === 'button' && text(n) === '새 사건').length > 0);
  assert.equal(states[3].length, 6);
  const initialParties = states[3];
  const initialStages = states[4];
  clickText(demo, '금액·이름 비우기');
  assert.ok(states[3].every(p => !p.name));
  assert.equal(states[4].length, initialStages.length);
  assert.ok(states[4].every((s, i) => s.rules.length === initialStages[i].rules.length && !s.value));
  clickText(render(), '예시 초기화');
  assert.deepEqual(states[3], initialParties);
  assert.deepEqual(states[4], initialStages);
  clickText(render(), '③ 계산 결과');
  assert.match(text(render()), /4,764,820원/);

  clickText(render(), '예시');
  const switchedLink = nodes(render(), n => n.type === 'a' && n.props.href === '/litigation-costs?example=basic-win')[0];
  assert.ok(switchedLink);
  assert.equal(switchedLink.props.target, undefined);
  let prevented = false;
  let closed = false;
  switchedLink.props.onClick({
    button: 0,
    preventDefault() { prevented = true; },
    currentTarget: { closest: () => ({ close() { closed = true; } }) },
  });
  assert.equal(prevented, true);
  assert.equal(closed, true);
  const switched = render();
  assert.equal(states[3].length, 2);
  assert.match(text(switched), /1,841,000원/);
});

function selectTab(f, name) {
  const tab = nodes(f.render(), n => n.type === 'button' && n.props['aria-pressed'] !== undefined &&
    text(n).startsWith(name))[0];
  assert(tab, name);
  tab.props.onClick();
}

test('기본사항에서 선택한 심급만 순차 이동하고 주문에서 복귀하면 하위 탭을 유지한다', () => {
  const f = setup();
  selectTab(f, '기본사항');
  for (const name of ['당사자', '1심', '신청비용']) clickText(f.render(), '다음 · ' + name + ' 입력 →');
  clickText(f.render(), '← 이전 · 1심');
  clickText(f.render(), '② 부담주문 입력');
  clickText(f.render(), '← ① 사건·비용 입력');
  assert.equal(states[5], 'first');
  selectTab(f, '전체');
  assert.equal(states[5], 'all');
});

test('상급심 참여자 보충은 기존 번호를 보존하고 전체 해제는 마지막 참여자의 주문까지 확인한다', () => {
  const f = setup();
  const first = f.current();
  delete first.members.a2;
  const appeal = { ...first, id: 'appeal', level: '항소심', costs: [], rules: [],
    members: { a2: { role: '', number: '17', value: '', counterRole: '', numberIsDefault: false } } };
  states[4] = [first, appeal];
  const current = () => states[4][1];
  selectTab(f, '항소심');
  clickText(f.render(), '1심 참여자 가져오기');
  assert.deepEqual(Object.keys(current().members).sort(), ['a', 'a2', 'b', 'b2']);
  assert.equal(current().members.a2.number, '17');
  assert.equal(current().members.b.value, '');
  clickText(f.render(), '전체 해제');
  assert.equal(Object.keys(current().members).length, 4);
  current().members.a2.numberIsDefault = true;
  current().rules = [{ ...first.rules[0], left: [], right: ['b2'] }];
  clickText(f.render(), '전체 해제');
  assert.equal(Object.keys(current().members).length, 4);
  current().rules = [];
  clickText(f.render(), '전체 해제');
  assert.deepEqual(current().members, {});
  clickText(f.render(), '1심 참여자 가져오기');
  assert.deepEqual(Object.keys(current().members).sort(), ['a', 'b', 'b2']);
  clickText(f.render(), '전체 선택');
  assert.equal(current().members.a2.number, '2');
});

test('일부반소 전체 소가는 반소 참여자만 포함한 공통 청구 한 건에 입력한다', () => {
  const f = setup(true);
  const s = f.current();
  s.partialCounter = { counterPlaintiffIds: ['b'], counterDefendantIds: ['a', 'a2'] };
  s.useCounterClaimRelations = true;
  s.counterClaimRelations = [];
  const panel = () => nodes(f.render(), n => n.props.id === 'allocation-first-반소')[0];
  clickText(panel(), '전체 소가로 공통 청구 1건 입력');
  const [row] = f.current().counterClaimRelations;
  assert.equal(row.plaintiffId, 'b');
  assert.deepEqual(row.defendantIds, ['a','a2']);
  assert.equal(row.amount, s.counterValue);
  assert.equal(row.common, true);
  assert.equal(f.current().value, s.value);
  assert.ok(!text(panel()).includes('전체 소가로 공통 청구 1건 입력'));
  clickText(panel(), '상대방 복사');
  const copy = f.current().counterClaimRelations[1];
  assert.notEqual(copy.id, row.id);
  assert.equal(copy.amount, '');
  assert.deepEqual(copy.defendantIds, row.defendantIds);
});
