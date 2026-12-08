const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-ts.cjs')();

const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
const { money } = load('src/app/litigation-costs/costReview.ts');
const { buildSettlementReport } = load('src/app/litigation-costs/settlementReport.ts');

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
const html = (type, f, extra = {}) => renderToStaticMarkup(React.createElement(type, { ...f, label: p => p.name, onClose() {}, ...extra }));
const text = markup => markup.replace(/<[^>]*>/g, '');
const expense = (id, payer, kind, paid, extra = {}) => ({ id, payer, kind, paid, refund: '0', ids: [payer], shared: false, method: '', ...extra });

test('1심→항소심→상고심 3심 복합 연쇄 일부상소·소송총비용·보수한도·환급·확정신청비용 통합 시나리오', () => {
  const parties = [
    { id: 'a1', name: '원고1', group: '신청인' },
    { id: 'a2', name: '원고2', group: '신청인' },
    { id: 'b1', name: '피고1', group: '피신청인' },
    { id: 'b2', name: '피고2', group: '피신청인' },
    { id: 'b3', name: '피고3', group: '피신청인' },
  ];
  const first = {
    id: 'first',
    level: '1심',
    number: '2023가합10001',
    value: '100000000',
    useIndividualValues: true,
    mainValueTarget: '신청인측',
    members: {
      a1: { value: '40000000' },
      a2: { value: '60000000' },
      b1: { value: '50000000' },
      b2: { value: '30000000' },
      b3: { value: '20000000' },
    },
    rules: [{
      id: 'r1',
      left: ['a1', 'a2'],
      right: ['b1', 'b2', 'b3'],
      mode: '2측 전부 부담',
      scope: '1심 비용',
      claim: '',
      leftMethod: '안분',
      rightMethod: '안분',
    }],
    costs: [
      expense('f-fee-a', 'a1', '변호사보수', '6000000', { shared: true, ids: ['a1', 'a2'], method: '안분' }),
      expense('f-stamp-a', 'a1', '인지대', '400000', { shared: true, ids: ['a1', 'a2'], method: '안분' }),
      expense('f-b1', 'b1', '변호사보수', '0'),
      expense('f-b2', 'b2', '변호사보수', '0'),
      expense('f-b3', 'b3', '변호사보수', '0'),
    ],
  };

  const appeal = {
    id: 'appeal',
    level: '항소심',
    number: '2024나20002',
    value: '80000000',
    useIndividualValues: true,
    mainValueTarget: '신청인측',
    appealValues: {
      main: {
        appellantSide: '피고',
        plaintiff: { partyIds: [], amount: '' },
        defendant: { partyIds: ['b1', 'b2'], amount: '80000000' },
      },
    },
    members: {
      a1: { value: '32000000' },
      a2: { value: '48000000' },
      b1: { value: '50000000' },
      b2: { value: '30000000' },
    },
    rules: [{
      id: 'r2',
      left: ['a1', 'a2'],
      right: ['b1', 'b2'],
      mode: '비율로 분담',
      n: '1',
      d: '4',
      scope: '항소심 비용',
      claim: '',
      leftMethod: '안분',
      rightMethod: '안분',
    }],
    costs: [
      expense('a-fee-a', 'a1', '변호사보수', '4000000', { shared: true, ids: ['a1', 'a2'], method: '안분' }),
      expense('a-fee-b', 'b1', '변호사보수', '3200000', { shared: true, ids: ['b1', 'b2'], method: '안분' }),
      expense('a-stamp-b', 'b1', '인지대', '560000', { refund: '40000', stampEntry: 'appeal-total', claim: '공통', shared: true, ids: ['b1', 'b2'], method: '안분' }),
    ],
  };

  const cassation = {
    id: 'cassation',
    level: '상고심',
    number: '2025다30003',
    value: '50000000',
    useIndividualValues: true,
    mainValueTarget: '신청인측',
    cassationValues: {
      main: {
        appellantSide: '피고',
        plaintiff: { partyIds: [], amount: '' },
        defendant: { partyIds: ['b1'], amount: '50000000' },
      },
    },
    members: {
      a1: { value: '20000000' },
      a2: { value: '30000000' },
      b1: { value: '50000000' },
    },
    rules: [{
      id: 'r3',
      left: ['a1', 'a2'],
      right: ['b1'],
      mode: '비율로 분담',
      n: '1',
      d: '2',
      scope: '소송총비용',
      claim: '',
      leftMethod: '안분',
      rightMethod: '균분',
    }],
    costs: [
      expense('c-fee-a', 'a1', '변호사보수', '5000000', { shared: true, ids: ['a1', 'a2'], method: '안분' }),
      expense('c-fee-b', 'b1', '변호사보수', '3000000'),
      expense('c-stamp-b', 'b1', '인지대', '460000', { stampEntry: 'cassation-total', claim: '공통' }),
    ],
  };

  const applicationCosts = [
    expense('app-stamp', 'a1', '인지대', '900'),
    expense('app-deliv', 'a1', '송달료', '19100'),
    expense('app-clerk', 'a1', '서기료', '100000'),
  ];

  const f = {
    applicationCaseNumber: '2026카확99001',
    parties,
    stages: [first, appeal, cassation],
    applicationCosts,
  };

  const result = calculateLitigationCosts(parties, f.stages, f.applicationCosts);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.mainTotals, { applicant: 14_800_000n, respondent: 7_180_000n });
  assert.equal(result.applicationTotal, 120_000n);
  assert.deepEqual(
    result.settlements.map(row => [row.a.id, row.b.id, money(row.forward), money(row.reverse), money(row.applicationAmount), money(row.payable)]),
    [
      ['a1', 'b1', '2,020,000원', '1,157,000원', '10,000원', '873,000원'],
      ['a1', 'b2', '1,218,000원', '139,500원', '15,000원', '1,093,500원'],
      ['a1', 'b3', '512,000원', '0원', '20,000원', '532,000원'],
      ['a2', 'b1', '3,030,000원', '1,735,500원', '10,000원', '1,304,500원'],
      ['a2', 'b2', '1,827,000원', '209,250원', '15,000원', '1,632,750원'],
      ['a2', 'b3', '768,000원', '0원', '20,000원', '788,000원'],
    ],
  );

  for (const type of [View, Statement]) {
    const content = text(html(type, f, { calculation: result }));
    for (const expected of [
      '873,000원', '1,093,500원', '532,000원',
      '1,304,500원', '1,632,750원', '788,000원',
    ]) {
      assert(content.includes(expected), `${type.name} missing ${expected}`);
    }
  }
  const statementText = text(html(Statement, f, { calculation: result }));
  for (const number of ['2023가합10001', '2024나20002', '2025다30003']) {
    assert(statementText.includes(number), `CostStatementModal missing ${number}`);
  }
});

test('항소심 피고 2명 본소 항소·신규 반소 동시 제기(단독 원고 공란) 및 동일 목적 반소 차액 인지대 수동 정산 검증', () => {
  const parties = [
    { id: 'a', name: '원고', group: '신청인' },
    { id: 'b1', name: '피고1', group: '피신청인' },
    { id: 'b2', name: '피고2', group: '피신청인' },
  ];
  const stage = {
    id: 'appeal',
    level: '항소심',
    number: '2025나55555',
    value: '60000000',
    counter: '반소',
    appealCounterMode: 'new',
    counterFeeMode: '합산',
    mainValueTarget: '신청인측',
    useIndividualValues: true,
    useCounterIndividualValues: true,
    appealValues: {
      main: {
        appellantSide: '피고',
        plaintiff: { partyIds: [], amount: '' },
        defendant: { partyIds: ['b1', 'b2'], amount: '60000000' },
      },
    },
    appealCounterFiling: {
      plaintiffIds: ['b1', 'b2'],
      defendantIds: ['a'],
      value: '40000000',
      number: '2025나55556',
    },
    members: {
      a: {},
      b1: { value: '40000000', counterValue: '10000000' },
      b2: { value: '20000000', counterValue: '30000000' },
    },
    rules: [
      { id: 'r-main', claim: '본소', left: ['a'], right: ['b1', 'b2'], mode: '2측 전부 부담', scope: '항소심 비용', leftMethod: '균분', rightMethod: '안분' },
      { id: 'r-counter', claim: '반소', left: ['a'], right: ['b1', 'b2'], mode: '비율로 분담', n: '1', d: '4', scope: '항소심 비용', leftMethod: '균분', rightMethod: '안분' },
    ],
    costs: [
      expense('fee-a', 'a', '변호사보수', '6000000', { claim: '공통', claimSplit: '소가 비율' }),
      expense('stamp-main', 'b1', '인지대', '360000', { stampEntry: 'appeal-total', claim: '공통', shared: true, ids: ['b1', 'b2'], method: '안분' }),
      expense('stamp-counter', 'b1', '인지대', '240000', { stampEntry: 'counter-filing', claim: '반소', shared: true, ids: ['b1', 'b2'], method: '안분' }),
      expense('fee-b', 'b1', '변호사보수', '4000000', { claim: '공통', claimSplit: '소가 비율', shared: true, ids: ['b1', 'b2'], method: '안분' }),
    ],
  };

  const f = { applicationCaseNumber: '2026카확99002', parties, stages: [stage], applicationCosts: [] };
  const result = calculateLitigationCosts(parties, [stage], []);
  assert.deepEqual(result.errors, []);
  assert.equal(result.stageResults[0].value, 100_000_000n);
  assert.deepEqual(
    result.settlements.map(row => [row.a.id, row.b.id, money(row.forward), money(row.reverse), money(row.payable)]),
    [
      ['a', 'b1', '2,850,000원', '115,000원', '2,735,000원'],
      ['a', 'b2', '2,550,000원', '345,000원', '2,205,000원'],
    ],
  );

  for (const type of [View, Statement]) {
    const content = text(html(type, f, { calculation: result }));
    for (const expected of ['2,735,000원', '2,205,000원', '신규 반소 제기 인지대', '본소 항소 인지대']) {
      assert(content.includes(expected), `${type.name} missing ${expected}`);
    }
  }

  // 동일 목적 반소 차액 인지대: 참고액(277,500원)이 아닌 실제 납부 차액(120,000원)으로 정확히 정산됨을 확인
  const reducedStampStage = structuredClone(stage);
  reducedStampStage.costs[2].paid = '120000';
  const diffResult = calculateLitigationCosts(parties, [reducedStampStage], []);
  assert.deepEqual(diffResult.errors, []);
  assert.deepEqual(
    diffResult.settlements.map(row => [row.a.id, row.b.id, money(row.forward), money(row.reverse), money(row.payable)]),
    [
      ['a', 'b1', '2,850,000원', '107,500원', '2,742,500원'],
      ['a', 'b2', '2,550,000원', '322,500원', '2,227,500원'],
    ],
  );
});

test('비대칭 확정신청비용(일부 신청인만 지출)과 본안 역방향 상계의 정방향 반전 경계 검증', () => {
  const parties = [
    { id: 'a1', name: '신청인1', group: '신청인' },
    { id: 'a2', name: '신청인2', group: '신청인' },
    { id: 'b1', name: '피신청인1', group: '피신청인' },
    { id: 'b2', name: '피신청인2', group: '피신청인' },
  ];
  const stage = {
    id: 'first',
    level: '1심',
    number: '2025가소70001',
    value: '10000000',
    members: { a1: {}, a2: {}, b1: {}, b2: {} },
    rules: [{
      id: 'r1',
      left: ['a1', 'a2'],
      right: ['b1', 'b2'],
      mode: '비율로 분담',
      n: '1',
      d: '2',
      scope: '1심 비용',
      claim: '',
      leftMethod: '균분',
      rightMethod: '균분',
    }],
    costs: [
      expense('deliv-a', 'a1', '송달료', '400000', { shared: true, ids: ['a1', 'a2'], method: '균분' }),
      expense('fee-b1', 'b1', '변호사보수', '520000'),
      expense('fee-b2', 'b2', '변호사보수', '0'),
    ],
  };
  const applicationCosts = [
    expense('app-a1', 'a1', '서기료', '400000', {
      method: '직접 비율',
      application: {
        useManualAllocation: true,
        ownerWeights: { a1: '1', a2: '0' },
        opponentIds: ['b1', 'b2'],
        opponentMethod: '균분',
        rates: {
          a1: { b1: { n: '1', d: '2' }, b2: { n: '1', d: '2' } },
          a2: { b1: { n: '1', d: '2' }, b2: { n: '1', d: '2' } },
        },
      },
    }),
  ];
  const f = {
    applicationCaseNumber: '2026카확99003',
    parties,
    stages: [stage],
    applicationCosts,
  };

  const result = calculateLitigationCosts(parties, [stage], applicationCosts);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.settlements.map(row => [row.a.id, row.b.id, money(row.forward), money(row.reverse), money(row.applicationAmount), money(row.payable), row.negative]),
    [
      ['a1', 'b1', '50,000원', '130,000원', '100,000원', '20,000원', false],
      ['a1', 'b2', '50,000원', '0원', '100,000원', '150,000원', false],
      ['a2', 'b1', '50,000원', '130,000원', '0원', '80,000원', true],
      ['a2', 'b2', '50,000원', '0원', '0원', '50,000원', false],
    ],
  );

  const report = buildSettlementReport(result);
  const byPair = Object.fromEntries(report.flatMap(g => g.rows.map(r => [`${r.a.id}-${r.b.id}`, r])));
  assert.equal(byPair['a1-b1'].payer.id, 'b1');
  assert.equal(byPair['a1-b1'].receiver.id, 'a1');
  assert.equal(money(byPair['a1-b1'].payable), '20,000원');

  assert.equal(byPair['a2-b1'].payer.id, 'a2');
  assert.equal(byPair['a2-b1'].receiver.id, 'b1');
  assert.equal(money(byPair['a2-b1'].payable), '80,000원');

  for (const type of [View, Statement]) {
    const content = text(html(type, f, { calculation: result }));
    for (const expected of ['20,000원', '150,000원', '80,000원', '50,000원']) {
      assert(content.includes(expected), `${type.name} missing ${expected}`);
    }
  }
});
