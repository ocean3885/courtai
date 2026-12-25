const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-ts.cjs')();

const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
const { cassationBurdenMode } = load('src/app/litigation-costs/appealValues.ts');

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
const renderMarkup = (type, f, extra = {}) => renderToStaticMarkup(React.createElement(type, { ...f, label: p => p.name, onClose() {}, ...extra }));
const text = markup => markup.replace(/<[^>]*>/g, '');
const expense = (id, payer, kind, paid, extra = {}) => ({ id, payer, kind, paid, refund: '0', ids: [payer], shared: false, method: '', ...extra });

function dualSideFixture() {
  const parties = [
    { id: 'a1', name: '박경임', group: '신청인' },
    { id: 'a2', name: '박경순', group: '신청인' },
    { id: 'b1', name: '박관수', group: '피신청인' },
    { id: 'b2', name: '이보순', group: '피신청인' },
  ];
  const shared = { shared: true, ids: ['a1', 'a2'], method: '균분' };
  const stage = {
    id: 'first',
    level: '1심',
    number: '2024가단5215484',
    value: '105361798',
    useIndividualValues: true,
    mainValueTarget: '신청인측',
    members: {
      a1: { value: '52680899' },
      a2: { value: '52680899' },
      b1: { value: '105361798' },
      b2: { value: '57144171' },
    },
    rules: [{
      id: 'r1',
      left: ['a1', 'a2'],
      right: ['b1', 'b2'],
      mode: '비율로 분담',
      n: '1',
      d: '3',
      scope: '1심 비용',
      claim: '',
      leftMethod: '균분',
      rightMethod: '균분',
    }],
    costs: [
      expense('fee-a', 'a1', '변호사보수', '6600000', shared),
      expense('fee-b', 'b1', '변호사보수', '7600000', { shared: true, ids: ['b1', 'b2'], method: '안분' }),
      expense('deliv-a', 'a1', '송달료', '156000', { ...shared, refund: '140867' }),
      expense('deliv-b', 'b1', '송달료', '80000', { shared: true, ids: ['b1', 'b2'], method: '균분', refund: '20000' }),
      expense('stamp-a', 'a1', '인지대', '259000', shared),
    ],
  };
  return {
    applicationCaseNumber: '2026카확35081',
    parties,
    stages: [stage],
    applicationCosts: [
      expense('app-stamp', 'a1', '인지대', '900'),
      expense('app-deliv', 'a1', '송달료', '12327', {
        deliveryDetail: { incurred: '12273', decision: '0', mobile: '54' },
      }),
    ],
  };
}

test('결과에서 비고와 주석을 편집하고 저장한 뒤 화면과 인쇄에 같은 문구를 표시한다', async () => {
  const f = dualSideFixture();
  const calc = calculateLitigationCosts(f.parties, f.stages, f.applicationCosts);
  let scope, slot, statementNotes;
  const state = new Map();
  const uiLoad = require('./load-ts.cjs')({ react: {
    useMemo: compute => compute(),
    useState(initial) {
      const index = slot++, current = scope;
      if (!(index in current)) current[index] = initial;
      return [current[index], value => { current[index] = typeof value === 'function' ? value(current[index]) : value; }];
    },
  } });
  const { CostReview } = uiLoad('src/app/litigation-costs/CostReview.tsx');
  const render = (key, component, props) => {
    if (!state.has(key)) state.set(key, []);
    scope = state.get(key);
    slot = 0;
    return component(props);
  };
  function find(node, predicate) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) {
        const result = find(child, predicate);
        if (result) return result;
      }
    } else {
      if (predicate(node)) return node;
      return find(node.props?.children, predicate);
    }
  }
  const page = () => render('review', CostReview, {
    ...f, label: p => p.name, statementNotes,
    onStatementNotesChange(notes) { statementNotes = notes; },
  });
  const click = (tree, title) => {
    const button = find(tree, node => node.type === 'button' &&
      (node.props['aria-label'] === title || node.props.children === title));
    assert(button, title);
    assert(!button.props.disabled, title);
    button.props.onClick();
  };
  function edit(title, value, action) {
    const editor = find(page(), node => typeof node.type === 'function' && node.props.title === title);
    assert(editor, title);
    const result = () => render(title, editor.type, editor.props);
    if (value !== undefined) {
      const field = find(result(), node => node.type === 'textarea');
      field.props.onChange({ target: { value } });
    }
    if (action) click(result(), action);
    else result().props.onBlur({ currentTarget: { contains: () => false }, relatedTarget: null });
    state.delete(title);
  }

  assert.equal(find(page(), node => node.type === 'button' && node.props['aria-label'] === '자동 주석 1 편집'), undefined);
  for (const type of [View, Statement]) {
    const initialMarkup = renderMarkup(type, f, { calculation: calc });
    assert.doesNotMatch(initialMarkup, /변호사보수액은 대법원규칙에 의하여|1993마410|1991마420|2021라21026/);
  }

  click(page(), '1심 인지대 비고 편집');
  edit('1심 인지대 비고', '영수증 확인\n두 번째 줄');
  click(page(), '주석 추가');
  edit('새 주석', '사건 전용 <주석>');
  click(page(), '직접 작성한 주석 1 편집');
  edit('직접 작성한 주석 1', '공동비용에 관한 수정 주석\n사건 전용 <주석>');

  const { saveLitigationCase, loadLitigationCase } = load('src/app/litigation-costs/caseRepository.ts');
  let stored;
  await saveLitigationCase(8, { ...f, court: '', caseNumber: '', applicationDate: '', statementNotes }, async (_url, options) => {
    stored = JSON.parse(options.body);
    return new Response(JSON.stringify({ id: 8 }));
  });
  const { data } = await loadLitigationCase('8', async () => new Response(JSON.stringify({ id: 8, data: stored })));
  assert.deepEqual(data.statementNotes, statementNotes);

  for (const type of [View, Statement]) {
    const markup = renderMarkup(type, f, { statementNotes: data.statementNotes, calculation: calc });
    assert.match(markup, /영수증 확인\n두 번째 줄/);
    assert.match(markup, /공동비용에 관한 수정 주석/);
    const costTable = markup.match(/<table[^>]*aria-label="(?:심급·비목별 인정 비용|인정 비용 총액)"[^>]*>[\s\S]*?<\/table>/)?.[0];
    assert(costTable);
    assert.doesNotMatch(costTable, /판결 주문 자동 적용/);
    assert.match(costTable, /기발생 12,273/);
    if (type === Statement) {
      assert.match(costTable, /class="[^"]*w-px whitespace-nowrap[^"]*">심급<\/th>/);
      assert.match(costTable, /class="[^"]*w-px whitespace-nowrap[^"]*">비목<\/th>/);
      assert.match(costTable, /class="[^"]*w-px whitespace-nowrap[^"]*">비용액<\/th>/);
      assert.match(costTable, /class="[^"]*\[overflow-wrap:anywhere\]"/);
    }
    assert.match(markup, /사건 전용 &lt;주석&gt;/);
    assert.doesNotMatch(markup, /변호사보수액은 대법원규칙에 의하여/);
    assert.doesNotMatch(markup, /문구 확인 필요/);
  }

  f.stages[0].costs.reverse();
  const reordered = renderMarkup(View, f, { statementNotes });
  assert.match(reordered, /영수증 확인/);
  assert.doesNotMatch(reordered, /문구 확인 필요/);
  f.stages[0].costs.find(cost => cost.id === 'stamp-a').paid = '260000';
  const changed = renderMarkup(View, f, { statementNotes });
  assert.match(changed, /영수증 확인/);
  assert.match(changed, /산출 근거 변경 · 문구 확인 필요/);
  const print = renderMarkup(Statement, f, { statementNotes });
  assert.match(print, /산출 근거가 바뀐 편집 문구가 있습니다/);
  assert.doesNotMatch(print.slice(print.indexOf('id="cost-statement-printable"')), /산출 근거가 바뀐 편집 문구가 있습니다/);

  click(page(), '1심 인지대 비고 편집');
  edit('1심 인지대 비고', '영수증 재확인');
  assert.doesNotMatch(renderMarkup(View, f, { statementNotes }), /문구 확인 필요/);
  click(page(), '1심 인지대 비고 편집');
  edit('1심 인지대 비고', undefined, '자동 문구로 되돌리기');
  click(page(), '직접 작성한 주석 1 편집');
  edit('직접 작성한 주석 1', undefined, '삭제');
  const reset = renderMarkup(View, f, { statementNotes });
  assert.doesNotMatch(reset, /영수증 재확인|사건 전용|공동비용에 관한 수정 주석|문구 확인 필요|변호사보수액은 대법원규칙에 의하여/);
  assert.deepEqual(calculateLitigationCosts(f.parties, f.stages, f.applicationCosts).totals,
    { applicant: calc.totals.applicant + 1000n, respondent: calc.totals.respondent });
});

test('소가 표는 단독 당사자의 청구 소가와 신규 반소 참여자의 개별 입력액을 표시한다', () => {
  const f = dualSideFixture();
  f.parties = [f.parties[0], ...f.parties.slice(2),
    { id: 'b3', group: '피신청인', name: '1심 확정 피신청인' },
    { id: 'b4', group: '피신청인', name: '본소 항소 피신청인' }];
  const first = f.stages[0];
  first.value = '414141226';
  first.members = { a1: {}, b1: { value: '207070613' }, b2: { value: '207070613' }, b3: { value: '186800000' } };
  first.costs = [expense('first-stamp', 'a1', '인지대', '259000')];
  first.rules = [{ ...first.rules[0], left: ['a1'], right: ['b1', 'b2', 'b3'], mode: '2측 전부 부담' }];
  f.applicationCosts = [];
  const appeal = {
    id: 'appeal', level: '항소심', counter: '반소', appealCounterMode: 'new', counterFeeMode: '합산', mainValueTarget: '신청인측',
    useIndividualValues: false, useCounterIndividualValues: true, costs: [], rules: [],
    appealValues: { main: { appellantSide: '피고', plaintiff: { partyIds: [], amount: '' },
      defendant: { partyIds: ['b1', 'b2', 'b4'], amount: '414141226' } } },
    appealCounterFiling: { plaintiffIds: ['b1', 'b2'], defendantIds: ['a1'], value: '482420000', number: '' },
    members: { a1: {}, b1: { counterValue: '180000000' }, b2: { counterValue: '302420000' }, b4: { counterValue: '999' } },
  };
  f.stages.push(appeal);
  const calculation = calculateLitigationCosts(f.parties, f.stages, []);
  assert.deepEqual(calculation.errors, []);
  for (const type of [View, Statement]) {
    const markup = renderMarkup(type, f, { calculation });
    const table = markup.match(/<table[^>]*aria-label="소송목적의 값"[^>]*>[\s\S]*?<\/table>/)?.[0];
    assert(table);
    const rows = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(row => text(row[1]));
    assert.match(markup, /\(단위: 원\)/);
    if (type === View) {
      assert.equal(rows[0], '신청인 측소가피신청인 측소가');
      assert(rows.some(r => r.includes('1심') && r.includes('청구별 사건 소가') && r.includes('414,141,226')));
      assert(rows.some(r => r.includes('항소심 · 본소') && r.includes('청구별 사건 소가') && r.includes('414,141,226')));
      assert(rows.some(r => r.includes('항소심 · 신규 반소') && r.includes('청구별 사건 소가') && r.includes('482,420,000')));
      assert(rows.includes('박경임414,141,226박관수207,070,613'));
      assert(rows.includes('이보순207,070,613'));
      assert(rows.includes('박경임414,141,226박관수균분 적용'));
      assert(rows.includes('박경임482,420,000박관수180,000,000'));
      assert(rows.includes('이보순302,420,000'));
      assert(rows.some(r => r.includes('1심 미참여: 본소 항소 피신청인')));
      assert(rows.some(r => r.includes('항소 미참여: 1심 확정 피신청인')));
      assert(rows.some(r => r.includes('반소 미참여: 본소 항소 피신청인')));
      assert(rows.some(r => r.includes('항소심 전체 소가') && r.includes('합산') && r.includes('896,561,226')));
      assert.doesNotMatch(table, /개별 입력이 없는 단독 당사자에게는 해당 청구의 전체 소가를 표시합니다/);
    } else {
      assert.match(table, /rowSpan="2"[^>]*>구분<\/th>/i);
      assert.match(table, /colSpan="2"[^>]*>항소심<\/th>/i);
      assert.match(table, />본소<\/th>/);
      assert.match(table, />신규 반소<\/th>/);
      assert.match(table, /colSpan="2"[^>]*text-center[^>]*>[\s\S]*?896,561,226/i);
      assert.doesNotMatch(table, /개별 입력이 없는 단독 당사자에게는 해당 청구의 전체 소가를 표시합니다/);
      assert(rows.includes('신청인 측단독단독단독'));
      assert(rows.includes('박경임414,141,226414,141,226482,420,000'));
      assert(rows.includes('박관수207,070,613균분 적용180,000,000'));
      assert(rows.includes('이보순207,070,613균분 적용302,420,000'));
      assert(rows.includes('1심 확정 피신청인186,800,000항소 미참여항소 미참여'));
      assert(rows.includes('본소 항소 피신청인1심 미참여균분 적용반소 미참여'));
      assert(rows.includes('청구별 사건 소가414,141,226414,141,226482,420,000'));
    }
  }
  assert.deepEqual(appeal.members.a1, {});

  const { buildValueSummaryTable } = load('src/app/litigation-costs/statementPresentation.ts');
  appeal.useCounterClaimRelations = true;
  appeal.counterClaimRelations = [
    { id: 'claim-1', plaintiffId: 'b1', defendantIds: ['a1'], amount: '172000000' },
    { id: 'claim-2', plaintiffId: 'b2', defendantIds: ['a1'], amount: '0' },
  ];
  const matrix = buildValueSummaryTable(f.stages, calculation.stageResults, f.parties, p => p.name);
  assert.deepEqual(['a1', 'b1', 'b2', 'b4'].map(id => matrix.rows.find(row => row.partyId === id).cells[2]),
    ['482,420,000', '172,000,000', '0', '반소 미참여']);
  appeal.counterClaimRelations = appeal.counterClaimRelations.slice(1);
  const singleRelation = buildValueSummaryTable(f.stages, calculation.stageResults, f.parties, p => p.name);
  assert.deepEqual(['a1', 'b1', 'b2'].map(id => singleRelation.rows.find(row => row.partyId === id).cells[2]),
    ['0', '청구 관계 없음', '0']);
  appeal.useCounterClaimRelations = false;
  appeal.members.b2.counterValue = '';
  const incomplete = buildValueSummaryTable(f.stages, calculation.stageResults, f.parties, p => p.name);
  assert.equal(incomplete.rows.find(row => row.partyId === 'b2').cells[2], '미입력');
});

test('화면과 인쇄의 소가 표에 양측의 합산·흡수 결과와 당사자별 입력액을 표시한다', () => {
  const f = dualSideFixture();
  const stage = f.stages[0];
  const before = calculateLitigationCosts(f.parties, f.stages, f.applicationCosts);
  stage.opponentValueRelation = '흡수';
  const calculation = calculateLitigationCosts(f.parties, f.stages, f.applicationCosts);
  assert.deepEqual(calculation, before);

  for (const type of [View, Statement]) {
    const markup = renderMarkup(type, f, { calculation });
    const table = markup.match(/<table[^>]*aria-label="소송목적의 값"[^>]*>([\s\S]*?)<\/table>/)?.[1];
    assert(table);
    const rows = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(row => text(row[1]));
    if (type === View) {
      assert.deepEqual(rows, [
        '신청인 측소가피신청인 측소가',
        '박경임52,680,899박관수105,361,798',
        '박경순52,680,899이보순57,144,171',
        '소계합산 · 105,361,798소계흡수 · 최댓값 105,361,798',
        '심급 전체 소가(직접 입력)105,361,798',
      ]);
    } else {
      assert.deepEqual(rows.slice(1), [
        '신청인 측합산 · 105,361,798',
        '박경임52,680,899',
        '박경순52,680,899',
        '피신청인 측흡수 · 최댓값 105,361,798',
        '박관수105,361,798',
        '이보순57,144,171',
        '심급 전체 소가(직접 입력)105,361,798',
      ]);
    }
  }

  const { buildValueSummaryTable } = load('src/app/litigation-costs/statementPresentation.ts');
  stage.mainValues = [{ id: 'common', ids: ['a1', 'a2'], amount: '52680899' }];
  stage.opponentValueRelation = '기타';
  const table = buildValueSummaryTable(f.stages, calculation.stageResults, f.parties, p => p.name);
  assert.deepEqual(table.rows.filter(row => row.sideSummary).map(row => row.cells), [['합산 · 52,680,899'], ['기타 · 별도 산정']]);
});

test('동일 심급·비목의 신청인/피신청인 비용을 1행으로 병합하고 심급 셀을 rowSpan 병합하며 실무형 비고를 표시한다', () => {
  const f = dualSideFixture();
  Object.assign(f.stages[0].costs.find(cost => cost.id === 'stamp-a'), { shared: false, ids: ['a1'] });
  f.stages[0].costs.find(cost => cost.id === 'fee-b').evidence = '보수계약서';
  const calc = calculateLitigationCosts(f.parties, f.stages, f.applicationCosts);
  assert.deepEqual(calc.errors, []);

  for (const type of [View, Statement]) {
    const markup = renderMarkup(type, f, { calculation: calc });
    const tableAria = type === View ? '심급·비목별 인정 비용' : '인정 비용 총액';
    const table = markup.match(new RegExp(`<table[^>]*aria-label="${tableAria}"[^>]*>([\\s\\S]*?)<\\/table>`))?.[1];
    assert(table, `${type.name} table not found`);

    // 2단 비용액(신청인 | 피신청인) 헤더 확인
    assert.match(table, /비용액/);
    assert.match(table, />신청인<\/th>/);
    assert.match(table, />피신청인<\/th>/);

    // 1심 셀 rowSpan=3 (변호사보수, 송달료, 인지대) + 확정신청 rowSpan=2 확인
    assert.match(table, /rowSpan="3"[^>]*>1심</i);
    assert.match(table, /rowSpan="2"[^>]*>소송비용<br\s*\/>확정신청</i);

    // 양측의 공통 산식은 한 번만 표시하고 개별 증빙과 환급액은 해당 측에 표시한다.
    const trs = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(m => text(m[1]));
    const feeRow = trs.find(r => r.includes('변호사보수'));
    assert(feeRow, 'merged 변호사보수 row missing');
    assert.match(feeRow, /\[양측 공통\] 변호사보수의 소송비용산입에 관한 규칙 제3조에 의거 산정하면/);
    assert.equal(feeRow.match(/규칙 제3조/g)?.length, 1);
    assert.equal(feeRow.match(/실제 지급한 변호사보수를 소송비용으로 산입함/g)?.length, 1);
    assert.match(feeRow, /\[피신청인\] 보수계약서/);
    assert.doesNotMatch(feeRow, /박경임|박경순|박관수|이보순/);

    const delivRow = trs.find(r => r.includes('송달료') && r.includes('140,867'));
    assert(delivRow, 'merged 송달료 row missing');
    assert(delivRow.includes('[신청인] 환급액 140,867 제외') && delivRow.includes('[피신청인] 환급액 20,000 제외'));
    assert(trs.some(row => row.includes('인지대259,000') && row.includes('[박경임]')));

    // 확정신청 송달료 세부내역 + 잔액 환급 안내
    const appDelivRow = trs.find(r => r.includes('기발생 12,273 + 모바일단문메시지 54'));
    assert(appDelivRow && appDelivRow.includes('자동 환급됨'));
  }
});

test('피신청인 지출 0건 사건에서는 단일 비용액 열만 표시하고, 피신청인 지출이 있으면 2단 열을 표시한다', () => {
  const f = dualSideFixture();
  f.stages[0].costs = [
    expense('fee-a', 'a1', '변호사보수', '6600000', { shared: true, ids: ['a1', 'a2'], method: '균분' }),
    expense('stamp-a', 'a1', '인지대', '259000', { shared: true, ids: ['a1', 'a2'], method: '균분' }),
  ];
  f.stages[0].rules[0].mode = '2측 전부 부담';
  const singleCalc = calculateLitigationCosts(f.parties, f.stages, f.applicationCosts);
  assert.deepEqual(singleCalc.errors, []);

  for (const type of [View, Statement]) {
    const markup = renderMarkup(type, f, { calculation: singleCalc });
    const tableAria = type === View ? '심급·비목별 인정 비용' : '인정 비용 총액';
    const thead = markup.match(new RegExp(`<table[^>]*aria-label="${tableAria}"[\\s\\S]*?<thead[^>]*>([\\s\\S]*?)<\\/thead>`))?.[1];
    assert(thead);
    assert.doesNotMatch(thead, /colSpan="2"/i);
    assert.doesNotMatch(thead, />피신청인<\/th>/);
    assert.match(thead, />비용액<\/th>/);
  }
});

test('화면 섹션 순서(사건 요약 → 1. 총 소송비용 → 2. 상환액+기본 산식 → 각주) 및 PDF 거대 분수 미노출을 검증한다', () => {
  const f = dualSideFixture();
  const calc = calculateLitigationCosts(f.parties, f.stages, f.applicationCosts);
  const plainViewMarkup = renderMarkup(View, f, { calculation: calc });
  assert.doesNotMatch(plainViewMarkup, /변호사보수액은 대법원규칙에 의하여/);

  const statementNotes = { overrides: {}, customFootnotes: [{ id: 'c1', text: '사용자 추가 주석' }] };
  const viewMarkup = renderMarkup(View, f, { calculation: calc, statementNotes });

  const idxSummary = viewMarkup.indexOf('사건 및 부담주문 요약');
  const idxTable = viewMarkup.indexOf('1. 총 소송비용');
  const idxSettlement = viewMarkup.indexOf('최종 상환액 및 계산 내역');
  const idxFormula = viewMarkup.indexOf('상환액 산식 =');
  const idxDetails = viewMarkup.indexOf('>계산 상세</summary>');
  const idxFootnote = viewMarkup.indexOf('사용자 추가 주석');

  assert(idxSummary !== -1 && idxTable !== -1 && idxSettlement !== -1 && idxFormula !== -1 && idxDetails !== -1 && idxFootnote !== -1);
  assert(idxSummary < idxTable);
  assert(idxTable < idxSettlement);
  assert(idxSettlement < idxFormula);
  assert(idxFormula < idxDetails, '산식이 계산 상세(접힘) 바깥에 기본 노출되어야 함');
  assert(idxDetails < idxFootnote);
  assert(!viewMarkup.includes('배분·적용 주문 상세 조정'));
  assert(!/<details[^>]*\bopen\b/.test(viewMarkup), '접히는 세부 항목은 기본 접힘 유지');

  // PDF 모달도 동일 산식으로 묶어 출력하고 날것의 거대 기약분수를 노출하지 않음
  const statementMarkup = renderMarkup(Statement, f, { calculation: calc });
  const statementPlain = text(statementMarkup);
  assert(statementPlain.includes('2. 피신청인들이 신청인들에게 상환하여야 할 소송비용액'));
  assert(statementPlain.includes('박관수가 박경임, 박경순에게 각 상환하여야 할 소송비용액 금'));
  assert(statementPlain.includes('= 6,874,133 × 1/2 × 2/3 × 1/2'));
  assert(!statementPlain.includes('배분·절사 산출 근거'));
  assert(!statementPlain.includes('/162,505,969원'));
  assert(!statementPlain.includes('/487,517,907원'));
  assert(!statementPlain.includes('변호사보수액은 대법원규칙에 의하여'));
});

test('다수 당사자·본소·반소·각자의 상고 사건에서 소송목적의 값 표를 출력하고 자동 각주는 제외하며 사용자 추가 각주만 표시한다', () => {
  const parties = [
    { id: 'a1', name: '원고1', group: '신청인' },
    { id: 'a2', name: '원고2', group: '신청인' },
    { id: 'b1', name: '피고1', group: '피신청인' },
    { id: 'b2', name: '피고2', group: '피신청인' },
  ];
  const stage1 = {
    id: 's1',
    level: '1심',
    number: '2024가합100',
    value: '100000000',
    counter: '반소',
    counterNumber: '2024가합101',
    counterValue: '50000000',
    counterFeeMode: '합산',
    mainValueTarget: '신청인측',
    useIndividualValues: true,
    useCounterIndividualValues: true,
    members: {
      a1: { value: '60000000' },
      a2: { value: '40000000' },
      b1: { counterValue: '30000000' },
      b2: { counterValue: '20000000' },
    },
    rules: [
      { id: 'r1', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '2측 전부 부담', scope: '1심 비용', claim: '본소와 반소', leftMethod: '안분', rightMethod: '안분' },
    ],
    costs: [
      expense('fee1', 'a1', '변호사보수', '5000000', { claim: '공통', shared: true, ids: ['a1', 'a2'], method: '안분' }),
      expense('fee2', 'b1', '변호사보수', '3000000', { claim: '공통', shared: true, ids: ['b1', 'b2'], method: '안분' }),
    ],
  };
  const stage3 = {
    id: 's3',
    level: '상고심',
    number: '2025다200',
    value: '100000000',
    counter: '반소',
    counterNumber: '2025다201',
    counterValue: '50000000',
    counterFeeMode: '합산',
    mainValueTarget: '신청인측',
    cassationValues: {
      main: { appellantSide: '원고', plaintiff: { partyIds: ['a1', 'a2'], amount: '60000000' }, defendant: { partyIds: [], amount: '' } },
      counter: { appellantSide: '원고', plaintiff: { partyIds: ['b1', 'b2'], amount: '40000000' }, defendant: { partyIds: [], amount: '' } },
    },
    members: { a1: {}, a2: {}, b1: {}, b2: {} },
    rules: [
      { id: 'r3', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: cassationBurdenMode, scope: '상고심 비용', claim: '본소와 반소', leftMethod: '균분', rightMethod: '균분' },
    ],
    costs: [
      expense('deliv3', 'a1', '송달료', '20000', { claim: '공통', shared: true, ids: ['a1', 'a2'], method: '균분' }),
      expense('deliv4', 'b1', '송달료', '10000', { claim: '공통', shared: true, ids: ['b1', 'b2'], method: '균분' }),
    ],
  };
  const f = {
    applicationCaseNumber: '2026카확77777',
    parties,
    stages: [stage1, stage3],
    applicationCosts: [expense('app', 'a1', '인지대', '900')],
  };
  const calc = calculateLitigationCosts(parties, f.stages, f.applicationCosts);
  assert.deepEqual(calc.errors, []);

  const customNotes = { overrides: {}, customFootnotes: [{ id: 'u1', text: '직접 추가한 사건 주석' }] };
  for (const type of [View, Statement]) {
    const defaultPlain = text(renderMarkup(type, f, { calculation: calc }));
    assert.match(renderMarkup(type, f, { calculation: calc }), /aria-label="소송목적의 값"/);
    assert(defaultPlain.includes('60,000,000') && defaultPlain.includes('30,000,000'));
    assert(!defaultPlain.includes('1993마410'));
    assert(!defaultPlain.includes('2013마1581'));
    assert(!defaultPlain.includes('2021라21026'));
    assert(!defaultPlain.includes('소송비용확정신청비용은 본안 주문에서'));

    const customPlain = text(renderMarkup(type, f, { calculation: calc, statementNotes: customNotes }));
    assert(customPlain.includes('직접 추가한 사건 주석'));
  }
});

test('저장된 1심 청구 관계의 소가와 직접 입력한 심급 소가를 화면과 인쇄에 표시한다', () => {
  const f = dualSideFixture();
  const s = f.stages[0];
  const applicant = f.parties[0].id;
  const defendants = f.parties.filter(p => p.group === '피신청인');
  const d3 = { id: 'd3', name: '피고3', group: '피신청인' };
  f.parties = [f.parties[0], ...defendants, d3];
  const ids = [...defendants.map(p => p.id), d3.id];
  s.members = Object.fromEntries(f.parties.map(p => [p.id, {}]));
  s.value = '414141226';
  s.rules = [{ ...s.rules[0], left: [applicant], right: ids, mode: '2측 전부 부담' }];
  s.costs = [expense('stamp', applicant, '인지대', '120000')];
  s.claimRelations = ids.map((id, i) => ({ id, plaintiffId: applicant, defendantIds: [id],
    amount: ['207070613', '207070613', '123456789'][i] }));
  f.applicationCosts = [];
  const parse = load('src/lib/litigation-cost-validation.ts').parseLitigationCostCaseData;
  for (const third of ['123456789', '500000000']) {
    s.claimRelations[2].amount = third;
    s.value = third === '500000000' ? third : '414141226';
    const saved = parse(JSON.parse(JSON.stringify({ ...f, court: '', caseNumber: '', applicationDate: '' })));
    assert(saved);
    const calc = calculateLitigationCosts(saved.parties, saved.stages, []);
    assert.deepEqual(calc.errors, []);
    for (const type of [View, Statement]) {
      const plain = text(renderMarkup(type, saved, { calculation: calc }));
      assert(plain.includes('피고3' + Number(third).toLocaleString('ko-KR')));
      assert(plain.includes('심급 전체 소가(직접 입력)'));
    }
  }
});

test('일부 항소인의 총비용 주문과 비항소인의 1심 배분 근거가 화면·인쇄에서 일치한다', () => {
  const f = dualSideFixture();
  const first = f.stages[0], d3 = { id: 'b3', group: '피신청인', name: '피고3' };
  f.parties = [f.parties[0], ...f.parties.slice(2), d3];
  first.members = Object.fromEntries(f.parties.map(p => [p.id, {}]));
  first.claimRelations = ['b1', 'b2', 'b3'].map((id, i) => ({ id, plaintiffId: 'a1', defendantIds: [id],
    amount: ['50000000', '30000000', '20000000'][i] }));
  first.rules[0] = { ...first.rules[0], left: ['a1'], right: ['b3', 'b2', 'b1'], mode: '2측 전부 부담' };
  first.costs = ['인지대', '변호사보수', '송달료'].map(kind => expense(kind, 'a1', kind, '120000'));
  first.value = '80000000';
  f.stages.push({ id: 'appeal', level: '항소심', value: '80000000', members: { a1: {}, b1: {}, b2: {} }, costs: [],
    rules: [{ ...first.rules[0], id: 'appeal-order', right: ['b2', 'b1'], scope: '소송총비용', mode: '비율로 분담', n: '2', d: '5' }] });
  f.applicationCosts = [expense('app', 'a1', '인지대', '30000')];
  const calc = calculateLitigationCosts(f.parties, f.stages, f.applicationCosts);
  assert.deepEqual(calc.errors, []);
  assert.equal(calc.settlements.find(row => row.b.id === 'b3').payable.n, 98000n);
  const viewPlain = text(renderMarkup(View, f, { calculation: calc }));
  for (const value of ['항소 미참여', '소가 안분 20,000,000원 ÷ 100,000,000원', '상대방 3명 · 1/3',
    '피신청인 3명 · 1/3', '부담률 100%', '피신청인 측 60%', '98,000원']) assert(viewPlain.includes(value), value);
  const statementPlain = text(renderMarkup(Statement, f, { calculation: calc }));
  for (const value of ['항소 미참여', '98,000원']) assert(statementPlain.includes(value), value);
});

test('소송목적의 값 요약표에서 본소 원고와 반소 피고, 본소 피고와 반소 원고의 불복금액을 같은 측 열로 매핑한다', () => {
  const { buildValueSummaryTable } = load('src/app/litigation-costs/statementPresentation.ts');
  const parties = [
    { id: 'a1', name: '원고', group: '신청인' },
    { id: 'b1', name: '피고', group: '피신청인' },
  ];
  const baseStage = (appealValues, counterFeeMode = '합산') => ({
    id: 'appeal',
    level: '항소심',
    number: '2026나100',
    value: '20000000',
    counter: '반소',
    counterNumber: '2026나101',
    counterValue: '10000000',
    appealCounterMode: 'prior',
    counterFeeMode,
    mainValueTarget: '신청인측',
    members: { a1: {}, b1: {} },
    appealValues,
    rules: [
      { id: 'r1', left: ['a1'], right: ['b1'], mode: '2측 전부 부담', scope: '항소심 비용', claim: '본소와 반소', leftMethod: '균분', rightMethod: '균분' },
    ],
    costs: [expense('deliv', 'a1', '송달료', '20000', { claim: '공통' })],
  });

  // 1) 본소 원고 불복(20M) + 반소 피고(본소 원고) 불복(10M) → 원고(반소피고) 열 1개만 생성
  const stageSameSide = baseStage({
    main: { appellantSide: '원고', plaintiff: { partyIds: ['a1'], amount: '20000000' }, defendant: { partyIds: [], amount: '' } },
    counter: { appellantSide: '피고', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: ['a1'], amount: '10000000' } },
  });
  const calcSame = calculateLitigationCosts(parties, [stageSameSide], []);
  assert.deepEqual(calcSame.errors, []);
  const tableSame = buildValueSummaryTable([stageSameSide], calcSame.stageResults, parties, p => p.name);
  assert.deepEqual(tableSame, {
    mode: 'stages',
    columns: [{ key: 'appeal:p', label: '항소심 원고(반소피고) 불복' }],
    rows: [
      { label: '본소', cells: [20000000n] },
      { label: '반소', cells: [10000000n] },
      { label: '합계(전체 소가)', cells: [30000000n] },
    ],
  });
  for (const type of [View, Statement]) {
    const plain = text(renderMarkup(type, { applicationCaseNumber: '', parties, stages: [stageSameSide], applicationCosts: [] }, { calculation: calcSame }));
    assert(plain.includes('항소심 원고(반소피고) 불복'));
    assert(!plain.includes('항소심 피고(반소원고) 불복'));
  }

  // 2) 본소 원고 불복(20M) + 반소 원고(본소 피고) 불복(15M) → 양측 열에 각각 정확히 배치
  const stageCross = baseStage({
    main: { appellantSide: '원고', plaintiff: { partyIds: ['a1'], amount: '20000000' }, defendant: { partyIds: [], amount: '' } },
    counter: { appellantSide: '원고', plaintiff: { partyIds: ['b1'], amount: '15000000' }, defendant: { partyIds: [], amount: '' } },
  });
  stageCross.counterValue = '15000000';
  const calcCross = calculateLitigationCosts(parties, [stageCross], []);
  assert.deepEqual(calcCross.errors, []);
  const tableCross = buildValueSummaryTable([stageCross], calcCross.stageResults, parties, p => p.name);
  assert.deepEqual(tableCross, {
    mode: 'stages',
    columns: [
      { key: 'appeal:p', label: '항소심 원고(반소피고) 불복' },
      { key: 'appeal:d', label: '항소심 피고(반소원고) 불복' },
    ],
    rows: [
      { label: '본소', cells: [20000000n, 0n] },
      { label: '반소', cells: [0n, 15000000n] },
      { label: '합계(전체 소가)', cells: [20000000n, 15000000n] },
    ],
  });

  // 3) 흡수 모드에서 동일 측 본소(20M) + 반소(10M) 불복 시 열 합계는 다액(20M)
  const stageAbsorb = baseStage(stageSameSide.appealValues, '흡수');
  const calcAbsorb = calculateLitigationCosts(parties, [stageAbsorb], []);
  const tableAbsorb = buildValueSummaryTable([stageAbsorb], calcAbsorb.stageResults, parties, p => p.name);
  assert.deepEqual(tableAbsorb.rows, [
    { label: '본소', cells: [20000000n] },
    { label: '반소', cells: [10000000n] },
    { label: '합계(전체 소가)', cells: [20000000n] },
  ]);
});

test('항소심 청구확장(반소원고·본소원고) 증액분이 소송목적의 값 표(stages·parties 모드)와 화면·인쇄 요약에 반영된다', () => {
  const { buildValueSummaryTable } = load('src/app/litigation-costs/statementPresentation.ts');

  // 1) mode: 'stages' — 항소심 본소 원고 불복 + 반소 피고(본소 원고) 불복 + 반소원고 청구확장
  const twoParties = [
    { id: 'a1', name: '원고', group: '신청인' },
    { id: 'b1', name: '피고', group: '피신청인' },
  ];
  const stageStages = {
    id: 'appeal',
    level: '항소심',
    number: '2026나100',
    value: '20000000',
    counter: '반소',
    counterNumber: '2026나101',
    counterValue: '10000000',
    appealCounterMode: 'prior',
    counterFeeMode: '합산',
    mainValueTarget: '신청인측',
    members: { a1: {}, b1: {} },
    appealValues: {
      main: { appellantSide: '원고', plaintiff: { partyIds: ['a1'], amount: '20000000' }, defendant: { partyIds: [], amount: '' } },
      counter: { appellantSide: '피고', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: ['a1'], amount: '10000000' } },
    },
    claimExpansions: [
      { id: 'exp-c', claim: '반소', partyId: 'b1', before: '10000000', after: '25000000' },
    ],
    rules: [
      { id: 'r1', left: ['a1'], right: ['b1'], mode: '2측 전부 부담', scope: '항소심 비용', claim: '본소와 반소', leftMethod: '균분', rightMethod: '균분' },
    ],
    costs: [expense('deliv', 'a1', '송달료', '20000', { claim: '공통' })],
  };
  const calcStages = calculateLitigationCosts(twoParties, [stageStages], []);
  assert.deepEqual(calcStages.errors, []);
  const tableStages = buildValueSummaryTable([stageStages], calcStages.stageResults, twoParties, p => p.name);
  assert.deepEqual(tableStages, {
    mode: 'stages',
    columns: [
      { key: 'appeal:p', label: '항소심 원고(반소피고) 불복' },
      { key: 'appeal:exp', label: '항소심 반소원고 청구확장' },
    ],
    rows: [
      { label: '본소', cells: [20000000n, null] },
      { label: '반소', cells: [10000000n, 15000000n] },
      { label: '합계(전체 소가)', cells: [30000000n, 15000000n] },
    ],
  });
  for (const type of [View, Statement]) {
    const plain = text(renderMarkup(type, { applicationCaseNumber: '', parties: twoParties, stages: [stageStages], applicationCosts: [] }, { calculation: calcStages }));
    assert(plain.includes('항소심 반소원고 청구확장'));
    assert(plain.includes('15,000,000'));
    assert(plain.includes('[반소 청구확장 10,000,000원 → 25,000,000원]'));
  }

  // 2) mode: 'parties' — 다수당사자 안분 소가 + 항소심 반소원고 청구확장
  const fourParties = [
    { id: 'a1', name: '원고1', group: '신청인' },
    { id: 'a2', name: '원고2', group: '신청인' },
    { id: 'b1', name: '피고1', group: '피신청인' },
    { id: 'b2', name: '피고2', group: '피신청인' },
  ];
  const stageParties = {
    ...stageStages,
    useIndividualValues: true,
    useCounterIndividualValues: true,
    members: {
      a1: { value: '10000000', counterValue: '5000000' },
      a2: { value: '10000000', counterValue: '5000000' },
      b1: { value: '10000000', counterValue: '5000000' },
      b2: { value: '10000000', counterValue: '5000000' },
    },
    appealValues: {
      main: { appellantSide: '원고', plaintiff: { partyIds: ['a1', 'a2'], amount: '20000000' }, defendant: { partyIds: [], amount: '' } },
      counter: { appellantSide: '피고', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: ['a1', 'a2'], amount: '10000000' } },
    },
    rules: [
      { id: 'r1', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '2측 전부 부담', scope: '항소심 비용', claim: '본소와 반소', leftMethod: '균분', rightMethod: '균분' },
    ],
  };
  const calcParties = calculateLitigationCosts(fourParties, [stageParties], []);
  assert.deepEqual(calcParties.errors, []);
  const tableParties = buildValueSummaryTable([stageParties], calcParties.stageResults, fourParties, p => p.name);
  assert.equal(tableParties.mode, 'parties');
  assert.deepEqual(tableParties.columns.map(c => c.claimLabel), ['본소', '반소', '반소 청구확장']);
  assert.equal(tableParties.totals[0].span, 3);
  assert.deepEqual(tableParties.claimTotals, [20000000n, 10000000n, 15000000n]);
  assert.deepEqual(tableParties.rows.find(r => r.partyId === 'b1').cells, ['10,000,000', '5,000,000', '15,000,000']);
  assert.deepEqual(tableParties.rows.find(r => r.partyId === 'a1').cells, ['10,000,000', '5,000,000', '—']);
});

test('적용 부담주문 요약은 동일 주문의 심급·본소·반소를 통합해 표로 표시한다', () => {
  const { buildAppliedOrderSummary } = load('src/app/litigation-costs/statementPresentation.ts');
  const f = dualSideFixture();
  f.parties = [
    { id: 'a1', group: '신청인', name: '김원고' },
    { id: 'b1', group: '피신청인', name: '이종현' },
    { id: 'b2', group: '피신청인', name: '이종민' },
    { id: 'b3', group: '피신청인', name: '수원새마을금고' },
  ];
  const first = f.stages[0];
  first.value = '414141226';
  first.members = { a1: {}, b1: { value: '207070613' }, b2: { value: '207070613' }, b3: { value: '186800000' } };
  first.costs = [expense('first-stamp', 'a1', '인지대', '259000')];
  first.rules = [{ id: 'r1', left: ['a1'], right: ['b1', 'b2', 'b3'], scope: '1심 비용', mode: '2측 전부 부담', leftMethod: '균분', rightMethod: '균분' }];
  f.applicationCosts = [];
  f.stages.push({
    id: 'appeal', level: '항소심', counter: '반소', appealCounterMode: 'new', counterFeeMode: '합산', mainValueTarget: '신청인측',
    useIndividualValues: true, useCounterIndividualValues: true, costs: [],
    appealValues: { main: { appellantSide: '피고', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: ['b1', 'b2'], amount: '414141226' } } },
    appealCounterFiling: { plaintiffIds: ['b1', 'b2'], defendantIds: ['a1'], value: '482420000', number: '2026나20675' },
    members: { a1: {}, b1: { value: '207070613', counterValue: '241210000' }, b2: { value: '207070613', counterValue: '241210000' } },
    rules: [{ id: 'r2', left: ['a1'], right: ['b1', 'b2'], scope: '소송총비용', claim: '본소와 반소', mode: '비율로 분담', n: '2', d: '5', leftMethod: '균분', rightMethod: '균분' }],
  });
  const calc = calculateLitigationCosts(f.parties, f.stages, []);
  assert.deepEqual(calc.errors, []);
  const rows = buildAppliedOrderSummary(f.stages, f.parties, p => p.name);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(({ target, leftParties, rightParties, orderSource, orderScope, burdenText }) => ({
    target, leftParties, rightParties, orderSource, orderScope, burdenText,
  })), [
    {
      target: '1심 · 항소심 (본소·반소)',
      leftParties: '김원고',
      rightParties: '이종현, 이종민',
      orderSource: '항소심 주문',
      orderScope: '소송총비용',
      burdenText: '신청인 측 40% · 피신청인 측 60%',
    },
    {
      target: '1심',
      leftParties: '김원고',
      rightParties: '수원새마을금고',
      orderSource: '1심 주문',
      orderScope: undefined,
      burdenText: '신청인 측 0% · 피신청인 측 100%',
    },
  ]);

  const viewMarkup = renderMarkup(View, f, { calculation: calc });
  const orderTable = viewMarkup.match(/<table[^>]*aria-label="적용 부담주문"[^>]*>[\s\S]*?<\/table>/)?.[0];
  assert(orderTable, 'CostReview order table missing');
  const bodyRows = [...orderTable.matchAll(/<tbody[^>]*>([\s\S]*?)<\/tbody>/g)][0][1].match(/<tr[^>]*>/g);
  assert.equal(bodyRows.length, 2);
  assert.match(orderTable, /1심 · 항소심 \(본소·반소\)/);
  assert.match(orderTable, /항소심 주문/);
  assert.match(orderTable, /소송총비용/);
  assert.match(orderTable, /1심 주문/);

  const statementMarkup = renderMarkup(Statement, f, { calculation: calc });
  assert.doesNotMatch(statementMarkup, /aria-label="적용 부담주문"/);
});

test('상환액 산식은 합이 1인 본소·반소 배분 항을 축약하고 계산 상세는 A·B·C 그룹 표와 산출액을 표시한다', () => {
  const { buildSettlementReport } = load('src/app/litigation-costs/settlementReport.ts');
  const { buildSettlementDetailGroups } = load('src/app/litigation-costs/statementPresentation.ts');
  const f = dualSideFixture();
  f.parties = [
    { id: 'a1', group: '신청인', name: '김원고' },
    { id: 'b1', group: '피신청인', name: '이종현' },
    { id: 'b2', group: '피신청인', name: '이종민' },
    { id: 'b3', group: '피신청인', name: '수원새마을금고' },
  ];
  const first = f.stages[0];
  first.value = '414141226';
  first.members = { a1: {}, b1: { value: '207070613' }, b2: { value: '207070613' }, b3: { value: '186800000' } };
  first.costs = [
    expense('f-fee-a', 'a1', '변호사보수', '12541412', { method: '안분' }),
    expense('f-stamp-a', 'a1', '인지대', '1540300', { method: '안분' }),
    expense('f-deliv-a', 'a1', '송달료', '96340', { method: '균분' }),
    expense('f-fee-b', 'b1', '변호사보수', '5500000', { shared: true, ids: ['b1', 'b2'], method: '균분', opponentMethod: '균분' }),
  ];
  first.rules = [{ id: 'r1', left: ['a1'], right: ['b1', 'b2', 'b3'], scope: '1심 비용', mode: '2측 전부 부담', leftMethod: '균분', rightMethod: '균분' }];
  f.stages.push({
    id: 'appeal', level: '항소심', counter: '반소', appealCounterMode: 'new', counterFeeMode: '합산', mainValueTarget: '신청인측',
    useIndividualValues: true, useCounterIndividualValues: true,
    appealValues: { main: { appellantSide: '피고', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: ['b1', 'b2'], amount: '414141226' } } },
    appealCounterFiling: { plaintiffIds: ['b1', 'b2'], defendantIds: ['a1'], value: '482420000', number: '2026나20675' },
    members: { a1: {}, b1: { value: '207070613', counterValue: '241210000' }, b2: { value: '207070613', counterValue: '241210000' } },
    costs: [
      expense('a-fee-a', 'a1', '변호사보수', '20000000', { claim: '공통', commonMethod: '소가 비율', method: '균분' }),
      expense('a-fee-b', 'b1', '변호사보수', '20000000', { claim: '공통', commonMethod: '소가 비율', shared: true, ids: ['b1', 'b2'], method: '균분', opponentMethod: '균분' }),
      expense('a-deliv-b', 'b1', '송달료', '11630', { claim: '공통', commonMethod: '균분', shared: true, ids: ['b1', 'b2'], method: '균분', opponentMethod: '균분' }),
    ],
    rules: [{ id: 'r2', left: ['a1'], right: ['b1', 'b2'], scope: '소송총비용', claim: '본소와 반소', mode: '비율로 분담', n: '2', d: '5', leftMethod: '균분', rightMethod: '균분' }],
  });
  f.applicationCosts = [
    expense('app-stamp', 'a1', '인지대', '900'),
    expense('app-deliv', 'a1', '송달료', '16742'),
  ];

  const calc = calculateLitigationCosts(f.parties, f.stages, f.applicationCosts);
  assert.deepEqual(calc.errors, []);
  const report = buildSettlementReport(calc);
  const b1Group = report.find(g => g.rows.some(r => r.b.id === 'b1'));
  assert(b1Group);
  // 본소·반소 배분 합이 1인 동일 비용은 산식에서 불필요한 분수 반복 없이 축약된다
  assert(!b1Group.formula.includes('448,280,613'));
  assert(!b1Group.formula.includes('23,260'));
  assert(b1Group.formula.includes('15,382,806 × 3/5 × 1/2'));
  assert(b1Group.formulaParts.forward && b1Group.formulaParts.reverse && b1Group.formulaParts.application);

  const detailGroups = buildSettlementDetailGroups(calc, b1Group.rows, p => p.name);
  assert.deepEqual(detailGroups.map(g => g.code), ['A', 'B', 'C']);
  // 천 단위 쉼표 적용, 1/1 생략, 확정신청 중복 60% 제거 검증
  const aParts = detailGroups[0].items.flatMap(item => item.allocationParts);
  assert(aParts.some(p => p.includes('207,070,613/448,280,613')));
  assert(!aParts.some(p => p.includes('207070613/448280613')));
  const bParts = detailGroups[1].items.flatMap(item => item.allocationParts);
  assert(!bParts.some(p => p.includes('상대방 1명 · 1/1')));
  const cBases = detailGroups[2].items.map(item => item.orderBasis);
  assert(cBases.every(basis => !basis.endsWith('피신청인 60%')));

  const viewPlain = text(renderMarkup(View, f, { calculation: calc }));
  assert(viewPlain.includes('A 소계') && viewPlain.includes('B 소계') && viewPlain.includes('C 소계'));
  assert(viewPlain.indexOf('A 소계') < viewPlain.indexOf('B 소계') && viewPlain.indexOf('B 소계') < viewPlain.indexOf('C 소계'));

  const statementMarkup = renderMarkup(Statement, f, { calculation: calc });
  const statementPlain = text(statementMarkup);
  assert(statementPlain.includes('15,382,806 × 3/5 × 1/2'));
  assert(!statementPlain.includes('A 소계') && !statementPlain.includes('B 소계') && !statementPlain.includes('C 소계'));
});
