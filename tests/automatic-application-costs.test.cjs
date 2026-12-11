const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { applicationOrderOptions, reviewAutomaticApplicationCosts } = load('src/app/litigation-costs/applicationCosts.ts');
const { restoreLitigationCase } = load('src/app/litigation-costs/caseMigration.ts');
const { money } = load('src/app/litigation-costs/costReview.ts');
const parties = ['a', 'a2', 'b', 'c', 'd'].map((id, i) => ({ id, name: id, group: i < 2 ? '신청인' : '피신청인' }));
const cost = (paid = '1200') => ({ id: 'application', kind: '인지대', paid, refund: '0', payer: '', ids: [], shared: false, method: '' });
const rule = (id, right, extra = {}) => ({ id, left: ['a', 'a2'], right, mode: '2측 전부 부담', n: '1', d: '2', scope: '1심 비용', claim: '', leftMethod: '균분', rightMethod: '균분', ...extra });
const stage = (id, level, people, rules) => ({ id, level, members: Object.fromEntries(people.map(p => [p.id, {}])), costs: [], rules });
function fixture(scope = '소송총비용') {
  return [stage('first', '1심', parties, [rule('r1', ['b', 'c', 'd'])]),
    stage('appeal', '항소심', parties.filter(p => p.id !== 'b'), [rule('r2', ['c', 'd'], { scope, mode: '비율로 분담', n: '2', d: '5' })])];
}
const amounts = r => r.lines.map(l => [l.owner, l.debtor, money(l.amount)]);

test('별도 귀속·대상 선택 없이 신청인과 피신청인 균분 후 부분항소의 관계별 주문 적용', () => {
  const costs = [cost()];
  const before = structuredClone(costs);
  const result = reviewAutomaticApplicationCosts(costs, parties, fixture());
  assert.deepEqual(result.errors, []);
  assert.deepEqual(amounts(result), [['a', 'b', '200원'], ['a', 'c', '120원'], ['a', 'd', '120원'], ['a2', 'b', '200원'], ['a2', 'c', '120원'], ['a2', 'd', '120원']]);
  assert.match(result.lines[0].basis, /1심/);
  assert.match(result.lines[1].basis, /항소심 주문 1.*피신청인 60%/);
  assert.deepEqual(costs, before);
});

test('부분항소로 1심이 확정된 피신청인에게 보관된 1심 주문을 적용한다', () => {
  const people = parties.filter(p => p.id !== 'a2');
  const [first, appeal] = fixture().map(s => {
    delete s.members.a2;
    s.rules[0].left = ['a'];
    return s;
  });
  first.omittedRules = first.rules;
  first.rules = [];
  first.orderInput = 'inherit';
  first.costs = [{ ...cost('3000'), id: 'first-expense', payer: 'a', ids: ['a'] }];
  const data = restoreLitigationCase(JSON.parse(JSON.stringify({
    court: '', caseNumber: '', applicationDate: '', parties: people, stages: [first, appeal], applicationCosts: [cost('3000')],
  })));
  assert(data);
  const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
  const calculation = calculateLitigationCosts(data.parties, data.stages, data.applicationCosts);
  assert.deepEqual(calculation.errors, []);
  assert.deepEqual(amounts(calculation.application), [['a', 'b', '1,000원'], ['a', 'c', '600원'], ['a', 'd', '600원']]);
  assert.match(calculation.application.lines[0].basis, /1심 주문 1.*피신청인 100%/);
  assert(calculation.application.lines.slice(1).every(line => /항소심 주문 1.*피신청인 60%/.test(line.basis)));
  assert.deepEqual(applicationOrderOptions(data.stages, data.parties, 'a', 'b').map(option => option.ruleId), ['r1']);
  assert.deepEqual(data.stages[0].rules, []);

  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { ApplicationBurdenSection } = load('src/app/litigation-costs/ApplicationBurdenSection.tsx');
  const markup = renderToStaticMarkup(createElement(ApplicationBurdenSection, {
    costs: data.applicationCosts, stages: data.stages, parties: data.parties, label: p => p.id,
  }));
  assert.match(markup, /b → a[\s\S]*?1심 주문 1[^<]*피신청인 100%/);
  for (const id of ['c', 'd']) assert.match(markup, new RegExp(id + ' → a[\\s\\S]*?항소심 주문 1[^<]*피신청인 60%'));
});

test('신청비용별·당사자 관계별 주문 지정을 저장하고 자동·별도 부담률과 독립적으로 계산한다', () => {
  const stages = fixture();
  const first = { stageId: 'first', ruleId: 'r1' };
  const appeal = { stageId: 'appeal', ruleId: 'r2' };
  const references = { a: { b: first, c: first, d: appeal }, a2: { b: first, c: appeal, d: appeal } };
  const linked = { ...cost(), id: 'linked', application: { opponentIds: [], orderReferences: references } };
  const manual = { ...cost(), id: 'manual', application: { useManualAllocation: true, opponentIds: ['c'],
    rates: { a: { c: { n: '1', d: '2' } }, a2: { c: { n: '1', d: '2' } } } } };
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages, applicationCosts: [cost(), linked, manual] };
  const restored = restoreLitigationCase(JSON.parse(JSON.stringify(data)));
  assert(restored);
  assert.deepEqual(restored.applicationCosts[1].application.orderReferences, references);

  const result = reviewAutomaticApplicationCosts(restored.applicationCosts, restored.parties, restored.stages);
  assert.deepEqual(result.errors, []);
  const lines = result.lines.filter(line => line.owner === 'a' && line.debtor === 'c');
  assert.deepEqual(lines.map(line => [line.costId, money(line.amount)]), [['application', '120원'], ['linked', '200원'], ['manual', '300원']]);
  assert.match(lines[1].basis, /1심 주문 1.*판결 주문 지정.*100%/);
  assert.match(lines[2].basis, /별도 부담률 입력.*50%/);
  assert.deepEqual(applicationOrderOptions(stages, parties, 'a', 'b').map(option => option.ruleId), ['r1']);
  assert.deepEqual(applicationOrderOptions(stages, parties, 'a', 'c').map(option => option.ruleId), ['r1', 'r2']);

  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { CostStatementModal } = load('src/app/litigation-costs/CostStatementModal.tsx');
  const statement = renderToStaticMarkup(createElement(CostStatementModal, { ...restored, label: p => p.id }));
  const table = statement.match(/<table[^>]+aria-label="인정 비용 총액"[\s\S]*?<\/table>/)[0];
  assert.doesNotMatch(table, /판결 주문 (?:자동 적용|지정)|별도 부담률 입력/);
  const { allocationDetails } = load('src/app/litigation-costs/statementPresentation.ts');
  const details = [...allocationDetails({ main: { lines: [] }, application: result }, id => id).values()].flat();
  assert(details.some(detail => /a 지출 → c 부담.*1심 주문 1 · 1심 비용 · 판결 주문 지정 · 피신청인 100%/.test(detail)));
});

test('미선택·삭제·적용 대상 변경이 있는 지정 주문은 자동으로 대체하지 않는다', () => {
  const stages = fixture();
  const first = { stageId: 'first', ruleId: 'r1' };
  const appeal = { stageId: 'appeal', ruleId: 'r2' };
  const references = { a: { b: first, c: appeal, d: appeal }, a2: { b: first, c: appeal, d: appeal } };
  const linked = { ...cost(), application: { opponentIds: [], orderReferences: references } };
  const check = pattern => {
    const result = reviewAutomaticApplicationCosts([linked], parties, stages);
    assert.deepEqual(result.lines, []);
    assert.match(result.errors[0], pattern);
  };
  delete references.a.c;
  check(/연결할 판결 주문을 선택/);
  references.a.c = appeal;
  stages[1].rules[0].right = ['d'];
  check(/판결 주문을 다시 선택/);
  stages[1].rules = [];
  check(/판결 주문을 다시 선택/);
});

test('항소심 비용만 정한 경우에도 새 신청비용에는 해당 관계의 마지막 입력 주문을 사용', () => {
  const result = reviewAutomaticApplicationCosts([cost()], parties, fixture('항소심 비용'));
  assert.deepEqual(result.errors, []);
  assert.deepEqual(amounts(result).slice(0, 3), [['a', 'b', '200원'], ['a', 'c', '120원'], ['a', 'd', '120원']]);
});

test('1심 주문 생략 후 전체 관계의 항소심 주문만으로 자동 배분', () => {
  const stages = fixture();
  stages[0].rules = [];
  stages[1].members = stages[0].members;
  stages[1].rules[0].right = ['b', 'c', 'd'];
  const r = reviewAutomaticApplicationCosts([cost()], parties, stages);
  assert.deepEqual(r.errors, []);
  assert(r.lines.every(l => money(l.amount) === '120원' && l.basis.includes('항소심')));
});

test('판결 비율과 당사자 변경은 모든 신청비용에 즉시 반영되며 과거 수동 배분값은 사용하지 않음', () => {
  const stages = fixture();
  const input = { ...cost(), payer: 'a', ids: ['a'], application: { useCommon: false, opponentIds: ['b'], rates: { a: { b: { n: '0', d: '1' } } } } };
  let r = reviewAutomaticApplicationCosts([input, { ...cost('600'), id: 'second' }], parties, stages);
  assert.equal(r.lines.length, 12);
  assert.equal(money(r.lines[0].amount), '200원');
  stages[1].rules[0].n = '1'; stages[1].rules[0].d = '2';
  r = reviewAutomaticApplicationCosts([input], parties, stages);
  assert.equal(money(r.lines[1].amount), '100원');
  const p = parties.filter(p => p.id !== 'a2');
  r = reviewAutomaticApplicationCosts([input], p, stages.map(s => ({ ...s, rules: s.rules.map(r => ({ ...r, left: ['a'] })) })));
  assert.deepEqual(amounts(r), [['a', 'b', '400원'], ['a', 'c', '200원'], ['a', 'd', '200원']]);
});

test('누락 관계와 잘못된 최신 주문은 종전 비율로 추정하지 않고 판결 주문 보완 안내', () => {
  const stages = fixture();
  stages[0].rules = [];
  let r = reviewAutomaticApplicationCosts([cost()], parties, stages);
  assert.deepEqual(r.lines, []);
  assert.match(r.errors[0], /신청인 1.*피신청인 1.*판결 주문 입력/);
  stages[0].rules = [rule('r1', ['b', 'c', 'd'])];
  stages[1].rules[0].d = '0';
  r = reviewAutomaticApplicationCosts([cost()], parties, stages);
  assert.deepEqual(r.lines, []);
  assert.match(r.errors[0], /항소심 판결 주문/);
});

test('중복 주문 및 본소·반소의 다른 부담비율은 자동 추정하지 않음', () => {
  const stages = fixture();
  stages[1].rules.push({ ...stages[1].rules[0], id: 'duplicate' });
  assert.match(reviewAutomaticApplicationCosts([cost()], parties, stages).errors[0], /중복/);
  stages[1].counter = '1';
  stages[1].rules[0].claim = '본소';
  stages[1].rules[1].claim = '반소';
  stages[1].rules[1].n = '1';
  assert.match(reviewAutomaticApplicationCosts([cost()], parties, stages).errors[0], /부담비율이 달라/);
  Object.assign(stages[1].rules[1], { n: '4', d: '10' });
  const result = reviewAutomaticApplicationCosts([cost()], parties, stages);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(amounts(result), amounts(reviewAutomaticApplicationCosts([cost()], parties, fixture())));
});

test('항소심에 소송총비용 주문이 있고 상고심이 각자 부담(상고심 비용)이면 소송총비용 주문을 자동 적용한다', () => {
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { ApplicationBurdenSection } = load('src/app/litigation-costs/ApplicationBurdenSection.tsx');
  const twoParties = parties.filter(p => p.id === 'a' || p.id === 'b');
  const stages = [
    stage('first', '1심', twoParties, [rule('r1', ['b'], { left: ['a'], mode: '2측 전부 부담', scope: '1심 비용' })]),
    stage('appeal', '항소심', twoParties, [rule('r2', ['b'], { left: ['a'], mode: '비율로 분담', n: '2', d: '5', scope: '소송총비용' })]),
    stage('cassation', '상고심', twoParties, [rule('r3', ['b'], { left: ['a'], mode: '각자 부담', scope: '상고심 비용' })]),
  ];
  const result = reviewAutomaticApplicationCosts([cost('1000')], twoParties, stages);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(amounts(result), [['a', 'b', '600원']]);
  assert.match(result.lines[0].basis, /항소심 주문 1 · 소송총비용 · 판결 주문 자동 적용 · 피신청인 60%/);

  const markup = renderToStaticMarkup(createElement(ApplicationBurdenSection, {
    costs: [cost('1000')],
    stages,
    parties: twoParties,
    label: p => p.name,
    onUpdateBasis() {},
  })).replace(/<[^>]*>/g, '');
  assert.match(markup, /항소심 주문 1 · 소송총비용 · 판결 주문 자동 적용 · 피신청인 60%/);
  assert.match(markup, /600원/);
});

test('항소심에 소송총비용 주문이 있고 상고심이 각자의 상고로 인한 비용 부담이어도 소송총비용 주문을 자동 적용한다', () => {
  const { cassationBurdenMode } = load('src/app/litigation-costs/appealValues.ts');
  const twoParties = parties.filter(p => p.id === 'a' || p.id === 'b');
  const stages = [
    stage('first', '1심', twoParties, [rule('r1', ['b'], { left: ['a'], mode: '2측 전부 부담', scope: '1심 비용' })]),
    stage('appeal', '항소심', twoParties, [rule('r2', ['b'], { left: ['a'], mode: '비율로 분담', n: '1', d: '4', scope: '소송총비용' })]),
    {
      ...stage('cassation', '상고심', twoParties, [rule('r3', ['b'], { left: ['a'], mode: cassationBurdenMode, scope: '상고심 비용' })]),
      mainValueTarget: '신청인측',
      cassationValues: {
        main: {
          appellantSide: '양측',
          plaintiff: { partyIds: ['a'], amount: '30000000' },
          defendant: { partyIds: ['b'], amount: '20000000' },
        },
      },
    },
  ];
  const result = reviewAutomaticApplicationCosts([cost('1000')], twoParties, stages);
  assert.deepEqual(result.errors, []);
  assert.equal(result.unallocatedRelations?.size ?? 0, 0);
  assert.deepEqual(amounts(result), [['a', 'b', '750원']]);
  assert.match(result.lines[0].basis, /항소심 주문 1 · 소송총비용 · 판결 주문 자동 적용 · 피신청인 75%/);
});

test('부분 상고에서 당사자별로 상고심 소송총비용·항소심 소송총비용·1심 주문을 각각 우선 적용한다', () => {
  const stages = [
    ...fixture('소송총비용'),
    stage('cassation', '상고심', parties.filter(p => p.id === 'a' || p.id === 'a2' || p.id === 'c' || p.id === 'd'), [
      rule('r3-c', ['c'], { mode: '각자 부담', scope: '상고심 비용' }),
      rule('r3-d', ['d'], { mode: '비율로 분담', n: '1', d: '2', scope: '소송총비용' }),
    ]),
  ];
  const result = reviewAutomaticApplicationCosts([cost('1200')], parties, stages);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(amounts(result), [
    ['a', 'b', '200원'],
    ['a', 'c', '120원'],
    ['a', 'd', '100원'],
    ['a2', 'b', '200원'],
    ['a2', 'c', '120원'],
    ['a2', 'd', '100원'],
  ]);
  const aLines = Object.fromEntries(result.lines.filter(l => l.owner === 'a').map(l => [l.debtor, l.basis]));
  assert.match(aLines.b, /1심 주문 1/);
  assert.match(aLines.c, /항소심 주문 1 · 소송총비용/);
  assert.match(aLines.d, /상고심 주문 2 · 소송총비용/);
});
