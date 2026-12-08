const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-ts.cjs')();

const { ordinaryFeeLimit, ordinaryFeeFormula } = load('src/app/litigation-costs/ordinaryFee.ts');
const { stampFeeEstimate, expansionStampEstimate } = load('src/app/litigation-costs/stampCosts.ts');
const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
const { money } = load('src/app/litigation-costs/costReview.ts');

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

test('변호사보수 산정표 전 구간 경계값·연속성 및 1원 미만 절사 검증', () => {
  const cases = [
    [0n, 300_000n, '300,000'],
    [1_000_000n, 300_000n, '300,000'],
    [3_000_000n, 300_000n, '300,000'],
    [3_000_001n, 300_000n, '300,000＋(3,000,001－3,000,000)×0.1'],
    [3_000_010n, 300_001n, '300,000＋(3,000,010－3,000,000)×0.1'],
    [20_000_000n, 2_000_000n, '300,000＋(20,000,000－3,000,000)×0.1'],
    [20_000_012n, 2_000_000n, '2,000,000＋(20,000,012－20,000,000)×0.08'],
    [20_000_013n, 2_000_001n, '2,000,000＋(20,000,013－20,000,000)×0.08'],
    [50_000_000n, 4_400_000n, '2,000,000＋(50,000,000－20,000,000)×0.08'],
    [100_000_000n, 7_400_000n, '4,400,000＋(100,000,000－50,000,000)×0.06'],
    [150_000_000n, 9_400_000n, '7,400,000＋(150,000,000－100,000,000)×0.04'],
    [200_000_000n, 10_400_000n, '9,400,000＋(200,000,000－150,000,000)×0.02'],
    [500_000_000n, 13_400_000n, '10,400,000＋(500,000,000－200,000,000)×0.01'],
    [500_000_199n, 13_400_000n, '13,400,000＋(500,000,199－500,000,000)×0.005'],
    [500_000_200n, 13_400_001n, '13,400,000＋(500,000,200－500,000,000)×0.005'],
    [1_000_000_000n, 15_900_000n, '13,400,000＋(1,000,000,000－500,000,000)×0.005'],
    [2_500_000_000n, 23_400_000n, '13,400,000＋(2,500,000,000－500,000,000)×0.005'],
  ];
  for (const [value, expectedLimit, expectedFormula] of cases) {
    assert.equal(ordinaryFeeLimit(value), expectedLimit, `limit for ${value}`);
    assert.equal(ordinaryFeeFormula(value), expectedFormula, `formula for ${value}`);
  }
});

test('인지액 및 청구확장 인지 차액 전 구간 경계값·전자소송 10% 감액·100원 절사·최저액 검증', () => {
  const matrix = [
    [100_000n, '1심', 1_000n, 900n, false, '최저액 적용'],
    [100_000n, '항소심', 1_000n, 900n, false, '최저액 적용'],
    [100_000n, '상고심', 1_000n, 900n, false, ''],
    [9_999_999n, '1심', 49_900n, 44_900n, true, '100원 미만 버림'],
    [9_999_999n, '항소심', 74_900n, 67_400n, true, '100원 미만 버림'],
    [9_999_999n, '상고심', 99_900n, 89_900n, true, '100원 미만 버림'],
    [10_000_000n, '1심', 50_000n, 45_000n, false, ''],
    [10_000_000n, '항소심', 75_000n, 67_500n, false, ''],
    [10_000_000n, '상고심', 100_000n, 90_000n, false, ''],
    [99_999_999n, '1심', 454_900n, 409_400n, true, '100원 미만 버림'],
    [99_999_999n, '항소심', 682_400n, 614_100n, true, '100원 미만 버림'],
    [99_999_999n, '상고심', 909_900n, 818_900n, true, '100원 미만 버림'],
    [100_000_000n, '1심', 455_000n, 409_500n, false, ''],
    [100_000_000n, '항소심', 682_500n, 614_200n, true, ''],
    [100_000_000n, '상고심', 910_000n, 819_000n, false, ''],
    [999_999_999n, '1심', 4_054_900n, 3_649_400n, true, '100원 미만 버림'],
    [999_999_999n, '항소심', 6_082_400n, 5_474_100n, true, '100원 미만 버림'],
    [999_999_999n, '상고심', 8_109_900n, 7_298_900n, true, '100원 미만 버림'],
    [1_000_000_000n, '1심', 4_055_000n, 3_649_500n, false, ''],
    [1_000_000_000n, '항소심', 6_082_500n, 5_474_200n, true, ''],
    [1_000_000_000n, '상고심', 8_110_000n, 7_299_000n, false, ''],
    [1_500_000_000n, '1심', 5_805_000n, 5_224_500n, false, ''],
    [1_500_000_000n, '항소심', 8_707_500n, 7_836_700n, true, ''],
    [1_500_000_000n, '상고심', 11_610_000n, 10_449_000n, false, ''],
  ];
  for (const [value, level, amount, electronicAmount, electronicTruncated, adjustment] of matrix) {
    const r = stampFeeEstimate(value, level);
    assert.equal(r.amount, amount, `${value} ${level} paper`);
    assert.equal(r.electronicAmount, electronicAmount, `${value} ${level} electronic`);
    assert.equal(r.electronicTruncated, electronicTruncated, `${value} ${level} electronicTruncated`);
    assert.equal(r.adjustment, adjustment, `${value} ${level} adjustment`);
  }

  const crossBracket = expansionStampEstimate({ id: 'e1', claim: '본소', partyId: 'a', before: '50000000', after: '120000000' });
  assert(crossBracket);
  assert.equal(crossBracket.beforeFee.amount, 345_000n);
  assert.equal(crossBracket.afterFee.amount, 802_500n);
  assert.equal(crossBracket.paper, 457_500n);
  assert.equal(crossBracket.electronicAmount, 411_700n);
  assert.equal(crossBracket.electronicTruncated, true);

  const fromZero = expansionStampEstimate({ id: 'e2', claim: '본소', partyId: 'a', before: '0', after: '20000000' });
  assert(fromZero);
  assert.equal(fromZero.beforeFee, null);
  assert.equal(fromZero.afterFee.amount, 142_500n);
  assert.equal(fromZero.paper, 142_500n);
  assert.equal(fromZero.electronicAmount, 128_200n);
  assert.equal(fromZero.electronicTruncated, true);

  assert.equal(expansionStampEstimate({ id: 'e3', claim: '본소', partyId: 'a', before: '50000000', after: '50000000' }), null);
  assert.equal(expansionStampEstimate({ id: 'e4', claim: '본소', partyId: 'a', before: '60000000', after: '50000000' }), null);
  assert.equal(expansionStampEstimate({ id: 'e5', claim: '본소', partyId: 'a', before: '', after: '50000000' }), null);
});

test('무변론·소취하 1/2 감액 등 수동 검토 인정액 적용 시 다수 당사자 상계와 화면·계산서 일치 검증', () => {
  const parties = [
    { id: 'a', name: '원고갑', group: '신청인' },
    { id: 'b', name: '피고을', group: '피신청인' },
    { id: 'c', name: '피고병', group: '피신청인' },
  ];
  const stage = {
    id: 'first',
    level: '1심',
    number: '2025가합90001',
    value: '100000000',
    members: { a: {}, b: {}, c: {} },
    rules: [{
      id: 'r1',
      left: ['a'],
      right: ['b', 'c'],
      mode: '비율로 분담',
      n: '1',
      d: '3',
      scope: '1심 비용',
      claim: '',
      leftMethod: '균분',
      rightMethod: '균분',
    }],
    costs: [
      { id: 'fee-a', payer: 'a', kind: '변호사보수', paid: '8000000', refund: '0', recognized: '3700000', shared: false, ids: ['a'], method: '' },
      { id: 'fee-b', payer: 'b', kind: '변호사보수', paid: '5000000', refund: '0', recognized: '2200000', shared: false, ids: ['b'], method: '' },
      { id: 'fee-c', payer: 'c', kind: '변호사보수', paid: '0', refund: '0', shared: false, ids: ['c'], method: '' },
    ],
  };
  const f = {
    applicationCaseNumber: '2026카확88001',
    parties,
    stages: [stage],
    applicationCosts: [],
  };

  const result = calculateLitigationCosts(parties, [stage], []);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.mainTotals, { applicant: 3_700_000n, respondent: 2_200_000n });
  assert.deepEqual(
    result.settlements.map(row => [row.a.id, row.b.id, money(row.forward), money(row.reverse), money(row.payable)]),
    [
      ['a', 'b', '3,700,000/3원', '2,200,000/3원', '500,000원'],
      ['a', 'c', '3,700,000/3원', '0원', '1,233,333원'],
    ],
  );

  for (const type of [View, Statement]) {
    const content = text(html(type, f, { calculation: result }));
    for (const expected of ['3,700,000', '2,200,000', '500,000원', '1,233,333원']) {
      assert(content.includes(expected), `${type.name} missing ${expected}`);
    }
  }
});
