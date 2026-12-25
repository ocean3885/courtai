const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const load = require('./load-ts.cjs')();
const { suggestedOrder } = load('src/app/litigation-costs/burdenOrders.ts');
const compiled = ts.transpileModule(fs.readFileSync('src/app/litigation-costs/BurdenOrderSection.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const loaded = { exports: {} };
let orderRef;
const localRequire = name => name.startsWith('./')
  ? load('src/app/litigation-costs/' + name.slice(2) + '.ts')
  : name === 'react' ? { useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}], useRef: initial => orderRef ||= { current: initial } } : require(name);
vm.runInThisContext('(function(require,module,exports){' + compiled + '\n})')(localRequire, loaded, loaded.exports);
const { BurdenOrderSection } = loaded.exports;
const parties = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, name: id, group: i ? '피신청인' : '신청인' }));
const label = p => p.id;
function expand(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(expand);
  if (typeof node.type === 'function') return expand(node.type(node.props));
  return { ...node, props: { ...node.props, children: expand(node.props.children) } };
}
function nodes(root, predicate) {
  if (!root || typeof root !== 'object') return [];
  if (Array.isArray(root)) return root.flatMap(n => nodes(n, predicate));
  return [...(predicate(root) ? [root] : []), ...nodes(root.props.children, predicate)];
}
function text(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(text).join('');
  return typeof node === 'object' ? text(node.props.children) : String(node);
}
function setup() {
  orderRef = undefined;
  const first = { id: 'first', level: '1심', members: { a: {}, b: {}, c: {}, d: {} }, costs: [], rules: [], counter: '', orderInput: 'entered', omittedRules: [] };
  first.rules = [suggestedOrder(first, parties, 0, 'r1')];
  const appeal = { id: 'appeal', level: '항소심', members: { a: {}, c: {}, d: {} }, costs: [], rules: [], counter: '' };
  const stages = [first, appeal];
  const render = () => expand(BurdenOrderSection({ stages, parties, label,
    onUpdateStageRules: (id, rules, status, omittedRules) => {
      const stage = stages.find(s => s.id === id);
      stage.rules = rules;
      if (status) stage.orderInput = status;
      if (omittedRules !== undefined) stage.omittedRules = omittedRules;
    } }));
  const editor = () => nodes(render(), n => n.type === 'h3' && text(n).startsWith('항소심'));
  const appealSection = () => nodes(render(), n => n.type === 'div' && n.props.className === 'space-y-4 rounded-lg border border-slate-200 bg-slate-50/50 p-4')[1];
  return { stages, render, appealSection, editor };
}

test('심급 내 주문 편집은 전체 심급의 순서·생략 가능 여부를 유지하고 요약은 별도 표시한다', () => {
  const { stages } = setup();
  const render = options => expand(BurdenOrderSection({ stages, parties, label,
    onUpdateStageRules() {}, ...options }));
  const embedded = render({ stageId: 'first' });
  assert(text(embedded).includes('1심 주문 입력 생략'));
  assert(!text(embedded).includes('항소심 판결 주문'));
  assert(!text(embedded).includes('당사자 관계별 최종 적용 주문'));
  const summary = render({ summaryOnly: true });
  assert(text(summary).includes('당사자 관계별 최종 적용 주문'));
  assert(!text(summary).includes('주문 1 삭제'));
  assert.equal(nodes(summary, n => n.type === 'section')[0].props.id, 'cost-burden-orders');
});

test('1심 주문 반영 후 삭제 버튼 옆에 요약이 표시되며 원문·메모는 선택 입력이다', () => {
  const { stages, render } = setup();
  stages[0].rules = [];
  stages[0].members = { a: { role: '원고' }, b: { role: '피고' }, c: { role: '피고' }, d: { role: '피고' } };
  const choose = nodes(render(), n => n.type === 'button' && text(n) === '피고 전부 부담 (100%)')[0];
  assert.equal(nodes(render(), n => n.type === 'button' && text(n) === '주문 1 삭제').length, 0);
  choose.props.onClick();

  const header = () => nodes(render(), n => n.type === 'div' && Array.isArray(n.props.children) &&
    n.props.children.some(child => child?.type === 'button' && text(child) === '주문 1 삭제'))[0];
  assert.match(text(header()), /피신청인\(피고\) 전부 부담.*1심 비용 · a ↔ b, c, d.*주문 1 삭제/);
  for (const id of ['b', 'c', 'd']) stages[0].members[id].role = '원고';
  stages[0].members.a.role = '피고';
  assert.match(text(header()), /피신청인\(원고\) 전부 부담/);
  stages[0].members.b.role = '';
  assert.match(text(header()), /피신청인 전부 부담/);
  const memo = () => nodes(render(), n => n.type === 'details' && text(n).startsWith('판결문 부담주문 원문·메모'))[0];
  assert(!memo().props.open);
  assert.match(text(memo()), /원문·메모 \(선택\)/);
  const note = '판결문 원문 참고';
  nodes(memo(), n => n.type === 'textarea')[0].props.onChange({ target: { value: note } });
  assert.equal(stages[0].rules[0].text, note);
  assert.match(text(memo()), /원문·메모 \(기록 있음\)/);
  assert.doesNotMatch(text(header()), /판결문 원문 참고/);
});

test('화면에서 항소심 총비용 선택 → 비율 변경 시 관계별 최종 적용과 1심 참여자 보존', () => {
  const { stages, render, appealSection } = setup();
  stages[1].members = { a: { role: '피항소인' }, c: { role: '항소인' }, d: { role: '항소인' } };
  const click = title => {
    const button = nodes(appealSection(), n => n.type === 'button' && text(n) === title)[0];
    assert(button, title); button.props.onClick();
  };
  const scope = nodes(appealSection(), n => n.type === 'select')[0];
  scope.props.onChange({ target: { value: '소송총비용' } });
  assert.deepEqual(stages[1].rules[0].right, ['c', 'd']);
  assert.equal(stages[1].rules[0].mode, '');
  assert.match(text(appealSection()), /입력 상태: 입력 중/);
  click('비율로 분담');
  const fractionInputs = nodes(appealSection(), n => n.type === 'input' && n.props.inputMode === 'numeric');
  fractionInputs[0].props.onChange({ target: { value: '2' } });
  // Re-render between controlled input changes, just as React does.
  nodes(appealSection(), n => n.type === 'input' && n.props.inputMode === 'numeric')[1].props.onChange({ target: { value: '5' } });
  assert.match(text(appealSection()), /신청인\(피항소인\) 2\/5 · 피신청인\(항소인\) 3\/5/);
  const rows = nodes(render(), n => n.type === 'tbody')[0].props.children;
  assert.deepEqual(rows.slice(0, 3).map(row => nodes(row, n => n.type === 'strong').map(text)),
    [['0', '전부'], ['2/5', '3/5'], ['2/5', '3/5']]);
  assert.deepEqual(rows.slice(0, 3).map(row => text(nodes(row, n => n.type === 'td').at(-1))),
    ['적용 주문1심 · 1심 비용', '적용 주문항소심 · 소송총비용', '적용 주문항소심 · 소송총비용']);
  assert.deepEqual(Object.keys(stages[0].members), ['a', 'b', 'c', 'd']);
  assert.deepEqual(stages[0].rules[0].right, ['b', 'c', 'd']);
});

test('주문 대상 체크박스는 참여자 목록과 독립적이며 부담 방식 변경 때 선택 유지', () => {
  const { stages, appealSection } = setup();
  const buttons = title => nodes(appealSection(), n => n.type === 'button' && text(n) === title);
  assert.equal(buttons('신청인 전부 부담 (100%)').length, 0);
  assert.equal(buttons('원문으로 기록').length, 0);
  buttons('상대방 전부 부담 (100%)')[0].props.onClick();
  Object.assign(stages[1].rules[0], { n: '50', d: '100' });
  const labels = nodes(appealSection(), n => n.type === 'label' && text(n) === 'd');
  nodes(labels[0], n => n.type === 'input')[0].props.onChange({ target: { checked: false } });
  buttons('비율로 분담')[0].props.onClick();
  nodes(appealSection(), n => n.type === 'input' && n.props.type === 'number')[0].props.onChange({ target: { value: '100' } });
  assert.equal(stages[1].rules[0].mode, '비율로 분담');
  assert.equal(stages[1].rules[0].n, '100');
  assert.equal(stages[1].rules[0].d, '100');
  assert.match(text(appealSection()), /신청인 측 100\/100 · 피신청인 측 0\/100/);
  assert.deepEqual(stages[1].rules[0].right, ['c']);
  buttons('각자 부담')[0].props.onClick();
  assert.deepEqual(stages[1].rules[0].right, ['c']);
  assert.deepEqual(Object.keys(stages[1].members), ['a', 'c', 'd']);
  assert.match(text(appealSection()), /이 주문에 포함되지 않은 참여자: d/);
});

test('저장된 신청인 전부 부담과 원문 기록은 상태를 표시하고 원문을 보존한 채 부담 방식을 바꿀 수 있다', () => {
  const { stages, render, appealSection } = setup();
  stages[0].rules[0].mode = '1측 전부 부담';
  const appeal = stages[1];
  const originalText = '항소비용은 피고가 부담한다.';
  appeal.rules = [{ ...suggestedOrder(appeal, parties, 1, 'appeal'), mode: '원문만 기록', text: originalText }];
  assert.match(text(render()), /신청인 전부 부담.*1심 비용/);
  assert.match(text(appealSection()), /주문 1원문만 기록/);
  const memo = nodes(appealSection(), n => n.type === 'details' && text(n).startsWith('판결문 부담주문 원문·메모'))[0];
  assert.equal(memo.props.open, true);
  assert.equal(nodes(appealSection(), n => n.type === 'textarea')[0].props.value, originalText);
  assert.equal(appeal.rules[0].mode, '원문만 기록');

  nodes(appealSection(), n => n.type === 'button' && text(n) === '상대방 전부 부담 (100%)')[0].props.onClick();
  assert.equal(appeal.rules[0].mode, '2측 전부 부담');
  assert.equal(appeal.rules[0].text, originalText);
  assert.doesNotMatch(text(appealSection()), /주문 1원문만 기록/);
  const firstRow = nodes(render(), n => n.type === 'tbody')[0].props.children[0];
  assert.deepEqual(nodes(firstRow, n => n.type === 'strong').map(text), ['전부', '0']);
});

test('상고로 인한 비용 부담 유형은 상고심에만 표시되고 종전 심급에 적용되지 않는다', () => {
  const { stages, render } = setup();
  const title = '각자의 상고로 인한 비용 부담';
  const buttons = () => nodes(render(), n => n.type === 'button' && text(n) === title);
  assert.equal(buttons().length, 0);
  const s = stages[1];
  s.mainValueTarget = '피신청인측';
  const values = { main: { plaintiff: { partyIds: ['c'], amount: '40000000' }, defendant: { partyIds: ['a'], amount: '60000000' } } };
  s.appealValues = values;
  s.rules = [{ ...suggestedOrder(s, parties, 1, 'appeal'), scope: '소송총비용' }];
  const appealMode = () => nodes(render(), n => n.type === 'button' && text(n) === '각자의 항소로 인한 비용 부담');
  assert.equal(appealMode().length, 1);
  appealMode()[0].props.onClick();
  assert.equal(appealMode()[0].props['aria-pressed'], true);
  assert.equal(s.rules[0].scope, '항소심 비용');
  assert.match(text(render()), /전체 항소심 소가 100,000,000원/);

  s.level = '상고심';
  delete s.appealValues;
  s.cassationValues = values;
  s.rules = [{ ...suggestedOrder(s, parties, 1, 'cassation'), scope: '소송총비용' }];
  assert.equal(appealMode().length, 0);
  buttons()[0].props.onClick();
  assert.equal(buttons()[0].props['aria-pressed'], true);
  assert.equal(s.rules[0].scope, '상고심 비용');
  assert.match(text(render()), /인지대 각자 부담 · 변호사보수는 불복금액 비율 · 송달료는 양측 균분/);
  assert.match(text(render()), /신청인 측 불복금액 60,000,000원/);
  assert.match(text(render()), /비목별 부담/);
  assert.doesNotMatch(text(render()), /부담 비율 확인 필요/);
});

test('1심 주문 입력 생략은 편집기를 숨기고 비용·참여자를 보존하며 해제 시 원래 주문 복원', () => {
  const { stages, render } = setup();
  stages[0].costs = [{ id: 'expense', payer: 'a', paid: '120000' }];
  stages[0].rules[0].mode = '비율로 분담';
  stages[0].rules[0].n = '1';
  stages[0].rules[0].d = '3';
  const before = structuredClone(stages[0]);
  stages[1].members = structuredClone(stages[0].members);
  stages[1].rules = [{ ...suggestedOrder(stages[1], parties, 1, 'total'), scope: '소송총비용' }];
  const skip = () => nodes(render(), n => n.type === 'label' && text(n).includes('1심 주문 입력 생략'))[0];
  nodes(skip(), n => n.type === 'input')[0].props.onChange({ target: { checked: true } });
  assert.deepEqual(stages[0].rules, []);
  assert.deepEqual(stages[0].costs, before.costs);
  assert.deepEqual(stages[0].members, before.members);
  const firstSection = nodes(render(), n => n.type === 'div' && n.props.className === 'space-y-4 rounded-lg border border-slate-200 bg-slate-50/50 p-4')[0];
  assert.equal(nodes(firstSection, n => n.type === 'fieldset').length, 0);
  assert.equal(nodes(render(), n => n.props.role === 'alert').length, 0);
  assert(nodes(render(), n => n.type === 'tbody')[0].props.children.every(r => text(r).includes('항소심 · 소송총비용')));
  nodes(render(), n => n.type === 'button' && text(n) === '각자 부담')[0].props.onClick();
  assert.deepEqual(stages[0].rules, []);
  nodes(skip(), n => n.type === 'input')[0].props.onChange({ target: { checked: false } });
  assert.deepEqual(stages[0], before);
});

test('주문 추가 후 체크 순서와 관계없이 중복 관계를 비활성화하고 전체 선택으로도 우회 불가', () => {
  const { stages, render } = setup();
  const first = stages[0];
  first.rules[0].right = ['b'];
  first.rules.push({ ...first.rules[0], id: 'new-order', left: [], right: [] });
  const editors = () => nodes(render(), n => n.type === 'div' && n.props.className === 'space-y-3 border-t border-slate-200 pt-3');
  const check = (id, checked) => {
    const label = nodes(editors()[1], n => n.type === 'label' && text(n) === id)[0];
    const input = nodes(label, n => n.type === 'input')[0];
    if (checked !== undefined) input.props.onChange({ target: { checked } });
    return input;
  };
  check('a', true);
  assert.equal(check('b').props.disabled, true);
  check('b', true); // Guard a synthetic event as well as native disabled clicks.
  assert.deepEqual(first.rules[1].right, []);
  assert.equal(check('c').props.disabled, false);
  check('c', true);
  assert.deepEqual(first.rules[1].left, ['a']);
  assert.deepEqual(first.rules[1].right, ['c']);
  const all = nodes(editors()[1], n => n.type === 'button' && text(n) === '해당 심급 참여자 전체 선택')[0];
  assert.equal(all.props.disabled, true);
  all.props.onClick();
  assert.deepEqual(first.rules[1].right, ['c']);
  check('c', false); check('a', false); check('b', true);
  assert.equal(check('a').props.disabled, true);
  // Removing the original relationship immediately makes it available again.
  first.rules[0].right = [];
  assert.equal(check('a').props.disabled, false);
});

test('다수 당사자의 최종 주문은 심급·신청인별로 묶고 부담비율·각자 부담을 분리 표시', () => {
  const people = ['a', 'a2', 'b', 'c', 'd'].map((id, i) => ({ id, name: id, group: i < 2 ? '신청인' : '피신청인' }));
  const first = { id: 'first', level: '1심', members: Object.fromEntries(people.map(p => [p.id, {}])), costs: [], rules: [], counter: '' };
  first.rules = [{ ...suggestedOrder(first, people, 0, 'r1'), mode: '비율로 분담', n: '1', d: '3' }];
  const appeal = { ...first, id: 'appeal', level: '항소심', members: { a: {}, a2: {}, b: {} }, rules: [{ ...first.rules[0], id: 'r2', right: ['b'], scope: '소송총비용', mode: '각자 부담' }] };
  const root = expand(BurdenOrderSection({ stages: [first, appeal], parties: people, label, onUpdateStageRules() {} }));
  const tables = nodes(root, n => n.type === 'table');
  assert.equal(tables.length, 2);
  assert.deepEqual(tables.map(t => t.props['aria-label']), [
    '1심 비용 최종 적용 주문', '항소심 비용 최종 적용 주문',
  ]);
  assert.deepEqual(nodes(tables[0], n => n.type === 'th' && n.props.scope === 'col').map(text),
    ['신청인 측', '부담 비율', '피신청인 측', '부담 비율', '적용 주문']);
  const groups = nodes(tables[0], n => n.type === 'tbody');
  assert.equal(groups.length, 2);
  for (const [index, group] of groups.entries()) {
    const rows = group.props.children;
    assert.equal(rows.length, 3);
    for (const [relation, row] of rows.entries()) {
      const cells = nodes(row, n => n.type === 'td' || n.type === 'th');
      assert.equal(cells.length, 5);
      assert.equal(nodes(cells[0], n => n.props.title !== undefined).map(text).join(''), index === 0 ? 'a' : 'a2');
      assert.equal(nodes(cells[2], n => n.props.title !== undefined).map(text).join(''), ['b', 'c', 'd'][relation]);
      if (relation === 0) {
        assert(text(cells[1]).endsWith('각자 부담'));
        assert(text(cells[3]).endsWith('각자 부담'));
        assert(text(cells[4]).endsWith('항소심 · 소송총비용'));
      } else {
        assert.deepEqual(nodes(row, n => n.type === 'strong').map(text), ['1/3', '2/3']);
        assert(text(cells[4]).endsWith('1심 · 1심 비용'));
      }
    }
  }
  assert(!text(root).includes('변경 표시'));
});

for (const level of ['항소심', '상고심']) {
  test(level + ' 본소·반소 구분은 1심 지위를 사용하고 비용 범위와 당사자를 유지한다', () => {
    const { stages: [first, stage], appealSection } = setup();
    const reversed = level === '상고심';
    first.members.a.role = reversed ? '피고' : '원고';
    first.members.c.role = reversed ? '원고' : '피고';
    Object.assign(stage, { level, counter: '반소' });
    const click = title => nodes(appealSection(), n => n.type === 'button' && text(n) === title)[0].props.onClick();
    click('원고 전부 부담 (100%)');
    stage.rules[0].scope = '소송총비용';
    click('본소·반소 구분');
    const select = () => nodes(appealSection(), n => n.type === 'select' && n.props['aria-label'] === '반소 부담 방식')[0];
    const choose = title => {
      const option = nodes(select(), n => n.type === 'option' && text(n).startsWith(title))[0];
      select().props.onChange({ target: { value: option.props.value } });
    };
    choose('피고 전부 부담');
    assert.deepEqual(stage.rules.map(r => r.claim), ['본소', '반소']);
    assert.deepEqual(stage.rules.map(r => r.mode), reversed ? ['2측 전부 부담', '1측 전부 부담'] : ['1측 전부 부담', '2측 전부 부담']);
    assert(stage.rules.every(r => r.scope === '소송총비용' && r.right.join() === 'c,d'));
    assert.match(text(appealSection()), /본소에 관한 부분은 원고가, 반소에 관한 부분은 피고가 각 부담한다/);
    choose('비율로 분담');
    assert.equal(nodes(appealSection(), n => n.type === 'input' && n.props.inputMode === 'numeric').length, 2);
    choose('원고 전부 부담');
    click('본소·반소 동일');
    assert.equal(stage.rules.length, 1);
    assert.equal(stage.rules[0].claim, '본소와 반소');
  });
}

test('신규 반소는 참여자만 지정하고 대상이 다른 두 주문의 병합을 막는다', () => {
  const { stages: [, stage], appealSection } = setup();
  Object.assign(stage, { counter: '반소', appealCounterMode: 'new',
    appealCounterFiling: { plaintiffIds: ['c'], defendantIds: ['a'] } });
  const button = title => nodes(appealSection(), n => n.type === 'button' && text(n) === title)[0];
  button('본소·반소 구분').props.onClick();
  assert.deepEqual(stage.rules.map(r => r.right), [['c', 'd'], ['c']]);
  assert.equal(button('본소·반소 동일').props.disabled, true);
});

for (const level of ['1심', '항소심', '상고심']) {
  test(level + ' 미선택 주문은 메모만으로 확정되지 않고 부담 방식과 비율을 입력하면 자동 반영된다', () => {
    const { stages, render } = setup();
    const stage = stages[level === '1심' ? 0 : 1];
    Object.assign(stage, { level, rules: [], orderInput: 'pending' });
    const section = () => nodes(render(), n => n.props.id === 'lc-orders-' + stage.id)[0];
    const click = title => nodes(section(), n => n.type === 'button' && text(n) === title)[0].props.onClick();
    assert.match(text(section()), /입력 상태: 미입력/);
    assert.doesNotMatch(text(section()), /이 주문 확인·반영/);
    assert.equal(nodes(section(), n => n.type === 'button' && n.props['aria-pressed'] === true).length, 0);
    nodes(section(), n => n.type === 'textarea')[0].props.onChange({ target: { value: '판결문 확인 중' } });
    assert.equal(stage.rules[0].mode, '');
    assert.match(text(section()), /입력 상태: 입력 중/);
    const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
    assert.match(calculateLitigationCosts(parties, stages, []).errors.join(' '), /부담 방식을 선택하세요/);
    click('비율로 분담');
    assert.match(text(section()), /입력 상태: 입력 중/);
    const ratio = () => nodes(section(), n => n.type === 'input' && n.props.inputMode === 'numeric');
    ratio()[0].props.onChange({ target: { value: '1' } });
    ratio()[1].props.onChange({ target: { value: '3' } });
    assert.match(text(section()), /입력 상태: 입력 완료/);
    assert.equal(stage.rules[0].text, '판결문 확인 중');
    click('각자 부담');
    assert.equal(stage.rules[0].mode, '각자 부담');
    assert.equal(stage.rules.length, 1);
    click('주문 1 삭제');
    assert.match(text(section()), /입력 상태: 미입력/);
  });
}

test('기존 주문 없이 상급심 적용을 해제하면 임의의 부담 방식을 생성하지 않는다', () => {
  const { stages, render } = setup();
  Object.assign(stages[0], { rules: [], orderInput: 'inherit' });
  const skip = nodes(render(), n => n.type === 'label' && text(n).includes('1심 주문 입력 생략'))[0];
  nodes(skip, n => n.type === 'input')[0].props.onChange({ target: { checked: false } });
  assert.deepEqual(stages[0].rules, []);
  assert.equal(stages[0].orderInput, 'pending');
});
