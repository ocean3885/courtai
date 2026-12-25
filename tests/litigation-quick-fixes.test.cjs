const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();

const { buildCostStatementHwpx, costStatementHwpxFilename } = load('src/app/litigation-costs/costStatementHwpx.ts');
const { buildValueSummaryTable } = load('src/app/litigation-costs/statementPresentation.ts');
const { reviewAutomaticApplicationCosts } = load('src/app/litigation-costs/applicationCosts.ts');
const { resolveFeeLimit, reviewCosts } = load('src/app/litigation-costs/costReview.ts');
const { parseLitigationCostCaseData } = load('src/lib/litigation-cost-validation.ts');
const { loadAllFootnoteLibrary, clearFootnoteLibraryCache, getCachedFootnoteLibrary } = load('src/app/litigation-costs/footnoteLibraryRepository.ts');
const { readZipEntries } = load('src/lib/zip-writer.ts');

const makeParty = (id, group, name) => ({ id, group, name });
const makeMember = (number, role = '', value = '') => ({ number, role, value, counterRole: '' });
const makeCost = (id, kind, payer, paid, extra = {}) => ({
  id, kind, payer, ids: [payer], paid, refund: '0', shared: false, method: '균분', title: '', evidence: '', ...extra,
});
const makeStage = (id, level, extra = {}) => ({
  id, level, number: '', value: '', counter: '', counterValue: '',
  allocationByClaim: true, useIndividualValues: false,
  members: {}, costs: [], rules: [], orderInput: 'entered', ...extra,
});

test('HWPX 상계 수식에서 신청인 지출 없이 피신청인 복수 지출이면 reverse에 괄호를 붙인다', () => {
  const p1 = makeParty('a', '신청인', '가');
  const p2 = makeParty('b', '피신청인', '나');
  const s1 = makeStage('first', '1심', {
    number: '2025가합1',
    value: '10000000',
    members: { a: makeMember('1', '원고'), b: makeMember('1', '피고') },
    costs: [
      makeCost('c0', '송달료', 'a', '0'),
      makeCost('c1', '인지대', 'b', '50000'),
    ],
    rules: [{ id: 'r1', left: ['a'], right: ['b'], mode: '비율로 분담', n: '1', d: '2', scope: '1심 비용', claim: '본소', leftMethod: '균분', rightMethod: '균분' }],
  });
  const s2 = makeStage('appeal', '항소심', {
    number: '2025나1',
    value: '10000000',
    members: { a: makeMember('1', '피항소인'), b: makeMember('1', '항소인') },
    costs: [
      makeCost('c2', '송달료', 'b', '30000'),
    ],
    rules: [{ id: 'r2', left: ['a'], right: ['b'], mode: '비율로 분담', n: '1', d: '2', scope: '항소심 비용', claim: '본소', leftMethod: '균분', rightMethod: '균분' }],
  });
  const bytes = buildCostStatementHwpx({
    parties: [p1, p2],
    stages: [s1, s2],
    applicationCosts: [],
    caseNumber: '2025카확1',
    label: p => p.name,
  });
  const xml = new TextDecoder().decode(readZipEntries(bytes).find(e => e.name === 'Contents/section0.xml').data);
  assert.ok(xml.includes('<hp:t>= −(0 − (50,000 × 1/2 + 30,000 × 1/2))</hp:t>'));
});

test('유효 열이 없는 stages 소가표는 null을 반환하고 HWPX 생성·파일명 정리가 안전하다', () => {
  const p1 = makeParty('a', '신청인', '가');
  const p2 = makeParty('b', '피신청인', '나');
  const s1 = makeStage('appeal', '항소심', {
    value: '',
    members: { a: makeMember('1', '원고'), b: makeMember('1', '피고') },
    appealValues: {
      main: {
        plaintiff: { partyIds: ['a'], amount: '0' },
        defendant: { partyIds: [], amount: '' },
      },
    },
    costs: [],
    rules: [],
  });
  const table = buildValueSummaryTable(
    [s1],
    [{ stage: s1, level: '항소심', expenses: [], totals: { applicant: 0n, respondent: 0n }, mainValue: null, counterValue: null, value: null }],
    [p1, p2],
    p => p.name,
  );
  assert.equal(table, null);

  const bytes = buildCostStatementHwpx({
    parties: [p1, p2],
    stages: [s1],
    applicationCosts: [],
    caseNumber: '///...',
    label: p => p.name,
  });
  assert.ok(bytes.length > 0);
  assert.equal(costStatementHwpxFilename('///...', '가'), '소송비용계산서_가.hwpx');
  assert.equal(costStatementHwpxFilename('///...', '...'), '소송비용계산서_사건.hwpx');
  const longName = costStatementHwpxFilename('가'.repeat(100));
  assert.ok(longName.length <= '소송비용계산서_.hwpx'.length + 60);
});

test('신청비용 혼합 오류 시 result.lines가 비워져 부분 상환액이 누출되지 않는다', () => {
  const p1 = makeParty('a', '신청인', '가');
  const p2 = makeParty('b', '피신청인', '나');
  const s1 = makeStage('first', '1심', {
    value: '10000000',
    members: { a: makeMember('1', '원고'), b: makeMember('1', '피고') },
    costs: [],
    rules: [{ id: 'r1', left: ['a'], right: ['b'], mode: '2측 전부 부담', n: '0', d: '1', scope: '1심 비용', claim: '본소', leftMethod: '균분', rightMethod: '균분' }],
  });
  const goodApp = makeCost('app1', '인지대', 'a', '1000', { application: { useManualAllocation: false } });
  const badManual = makeCost('app2', '송달료', 'a', 'not-a-number', { application: { useManualAllocation: true } });
  const res = reviewAutomaticApplicationCosts([goodApp, badManual], [p1, p2], [s1]);
  assert.ok(res.errors.length > 0);
  assert.deepEqual(res.lines, []);
});

test('일반 사건에서 원고·피고 혼합 공동비용은 오류로 차단한다', () => {
  const p1 = makeParty('a', '신청인', '가');
  const p2 = makeParty('b', '피신청인', '나');
  const s1 = makeStage('first', '1심', {
    value: '10000000',
    members: { a: makeMember('1', '원고'), b: makeMember('1', '피고') },
    costs: [makeCost('c1', '송달료', 'a', '20000', { shared: true, ids: ['a', 'b'], method: '균분' })],
    rules: [{ id: 'r1', left: ['a'], right: ['b'], mode: '2측 전부 부담', n: '0', d: '1', scope: '1심 비용', claim: '본소', leftMethod: '균분', rightMethod: '균분' }],
  });
  const res = reviewCosts([s1], [p1, p2]);
  assert.ok(res.errors.some(msg => msg.includes('같은 측')));
});

test('청구 전액 감축(feeBasis 0원 + beforeValue) 시 30만원을 차감하지 않는다', () => {
  const c = makeCost('f1', '변호사보수', 'a', '5000000', { feeReduction: { beforeValue: '100000000' } });
  const detail = resolveFeeLimit(c, 0n);
  assert.equal(detail.afterLimit, 0n);
  assert.equal(detail.limit, detail.beforeLimit);
});

test('parseLitigationCostCaseData는 omittedRules를 정규화하고 프로토타입 키 ID를 거부한다', () => {
  const valid = {
    schemaVersion: 1,
    court: '',
    caseNumber: '',
    applicationDate: '',
    parties: [makeParty('a', '신청인', '가'), makeParty('b', '피신청인', '나')],
    stages: [{
      id: 'first',
      level: '1심',
      members: { a: makeMember('1', '원고'), b: makeMember('1', '피고') },
      costs: [],
      rules: [],
      omittedRules: [{ id: 'om1', left: ['a'], right: ['b'] }],
    }],
    applicationCosts: [],
  };
  const parsed = parseLitigationCostCaseData(valid);
  assert.ok(parsed);
  assert.equal(parsed.stages[0].omittedRules[0].mode, '');
  assert.equal(parsed.stages[0].omittedRules[0].scope, '');

  const proto = structuredClone(valid);
  proto.parties[0].id = 'toString';
  assert.equal(parseLitigationCostCaseData(proto), null);
});

test('footnoteLibraryRepository는 캐시 초기화 후 지연 응답이 캐시를 덮어쓰지 않도록 보호한다', async () => {
  clearFootnoteLibraryCache();
  let resolveReq;
  const fakeFetch = () => new Promise(resolve => { resolveReq = resolve; });
  const pending = loadAllFootnoteLibrary({ force: true }, fakeFetch);
  clearFootnoteLibraryCache();
  resolveReq({
    status: 200,
    ok: true,
    json: async () => ({ items: [], canManageShared: true, isAuthenticated: true }),
  });
  await pending;
  assert.equal(getCachedFootnoteLibrary(), null);
});

test('2차 HWPX: 소송비용계산서만 pageNum 포함, 예제 14 긴 표 분할 허용, 여러 줄 주석 들여쓰기 및 구분선 keepWithNext 적용', () => {
  const { examples } = load('src/app/litigation-costs/examples.ts');
  const ex14 = examples.find(e => e.id === 'partial-counter').create();
  const bytes = buildCostStatementHwpx({
    parties: ex14.parties,
    stages: ex14.stages,
    applicationCosts: ex14.applicationCosts,
    caseNumber: '2026카확14',
    label: p => p.name,
    statementNotes: {
      overrides: {},
      customFootnotes: [{ id: 'n1', text: '첫째 줄 주석\n둘째 줄 주석' }],
    },
  });
  const xml = new TextDecoder().decode(readZipEntries(bytes).find(e => e.name === 'Contents/section0.xml').data);
  assert.ok(xml.includes('<hp:pageNum pos="BOTTOM_CENTER" formatType="DIGIT" sideChar="-"/>'));
  assert.ok(xml.includes('treatAsChar="0"') && xml.includes('repeatHeader="1"'));
  assert.ok(xml.includes('paraPrIDRef="12"'), 'footnote separator should use FOOTNOTE_SEP (12)');
  assert.match(xml, /paraPrIDRef="11"[^>]*><hp:run[^>]*><hp:t>둘째 줄 주석<\/hp:t>/);

  // 경매배당 HWPX에는 소송비용용 pageNum이 추가되지 않아야 함
  const { practice } = load('src/lib/auction/examples.ts');
  const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
  const { reviewDistribution } = load('src/lib/auction/review.ts');
  const { distributionPages, distributionHwpx } = load('src/app/auction-distribution/distributionSheet.ts');
  const aucData = prepareCaseForReview(practice(101));
  const aucXml = new TextDecoder().decode(
    readZipEntries(distributionHwpx(distributionPages(aucData, reviewDistribution(aucData)))).find(e => e.name === 'Contents/section0.xml').data,
  );
  assert.ok(!aucXml.includes('<hp:pageNum '));
});

test('2차 미리보기·인쇄 CSS: overflow 해제·thead 반복·다크모드 흰 배경·이모지 제거 확인', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { CostStatementModal } = load('src/app/litigation-costs/CostStatementModal.tsx');
  const parties = [makeParty('a', '신청인', '가'), makeParty('b', '피신청인', '나')];
  const stages = [makeStage('s1', '1심', {
    number: '2026가단1',
    value: '10000000',
    members: { a: makeMember('1', '원고'), b: makeMember('1', '피고') },
    costs: [makeCost('c1', '송달료', 'a', '10000')],
    rules: [{ id: 'r1', left: ['a'], right: ['b'], mode: '2측 전부 부담', n: '0', d: '1', scope: '1심 비용', claim: '본소', leftMethod: '균분', rightMethod: '균분' }],
  })];
  const html = renderToStaticMarkup(React.createElement(CostStatementModal, {
    parties,
    stages,
    applicationCosts: [],
    applicationCaseNumber: '2026카확1',
    label: p => p.name,
    onClose() {},
  }));
  assert.ok(html.includes('background: white !important;'));
  assert.ok(html.includes('#cost-statement-printable .overflow-x-auto'));
  assert.ok(html.includes('display: table-header-group;'));
  assert.ok(!html.includes('📄') && !html.includes('📝') && !html.includes('🖨️'));
  assert.ok(html.includes('lc-settlement-item'));
});

test('3차: subjectParticle 영문·숫자 조사 자연화 및 신규 예제 3건 검증', () => {
  const { subjectParticle } = load('src/app/litigation-costs/statementPresentation.ts');
  assert.equal(subjectParticle('A'), '가');
  assert.equal(subjectParticle('B'), '가');
  assert.equal(subjectParticle('C'), '가');
  assert.equal(subjectParticle('L'), '이');
  assert.equal(subjectParticle('M'), '이');
  assert.equal(subjectParticle('피고1'), '이');
  assert.equal(subjectParticle('피고2'), '가');
  assert.equal(subjectParticle('김원고'), '가');
  assert.equal(subjectParticle('박철수'), '가');
  assert.equal(subjectParticle('홍길동'), '이');

  const { examples } = load('src/app/litigation-costs/examples.ts');
  assert.equal(examples.length, 25);
  const red = examples.find(e => e.id === 'fee-reduction').create();
  assert.ok(red.stages[0].costs[0].feeReduction);
  assert.ok(red.stages[0].costs[1].deliveryDetail);
  assert.equal(red.statementNotes.customFootnotes.length, 1);

  const exp = examples.find(e => e.id === 'claim-expansion').create();
  assert.equal(exp.stages[1].claimExpansions.length, 1);

  const each = examples.find(e => e.id === 'each-appeal-burden').create();
  assert.equal(each.stages[1].rules[0].mode, '각자의 항소로 인한 비용 부담');

  const newCounter = examples.find(e => e.id === 'new-counter').create();
  assert.equal(newCounter.stages[1].members.a.counterRole, '반소피고');
  assert.equal(newCounter.stages[1].members.A.counterRole, '반소원고');

  const afterAppeal = examples.find(e => e.id === 'after-appeal').create();
  assert.equal(afterAppeal.stages[0].rules[0].n, '');
  assert.equal(afterAppeal.stages[0].rules[0].d, '');
});

test('예시 난이도는 기초/실무/심화 3단계로 체감 난이도에 맞춰 개별 지정되고 검색 가능하다', () => {
  const { examples, searchExamples } = load('src/app/litigation-costs/examples.ts');
  const byId = Object.fromEntries(examples.map(row => [row.id, row.difficulty]));
  assert.ok(examples.every(row => ['기초', '실무', '심화'].includes(row.difficulty)));
  assert.equal(byId['basic-win'], '기초');
  assert.equal(byId['co-defendants'], '기초');
  assert.equal(byId['offset'], '실무');
  assert.equal(byId['single-appeal'], '실무');
  assert.equal(byId['matrix'], '심화');
  assert.equal(byId['partial-counter'], '심화');
  assert.deepEqual(
    examples.filter(row => row.difficulty === '심화').map(row => row.id),
    searchExamples('심화').map(row => row.id),
  );
  assert.equal(examples.filter(row => row.difficulty === '기초').length, 5);
  assert.equal(examples.filter(row => row.difficulty === '실무').length, 13);
  assert.equal(examples.filter(row => row.difficulty === '심화').length, 7);
  assert.deepEqual(
    searchExamples('', '다수당사자', '심화').map(row => row.id),
    ['matrix', 'multi-defendant-split'],
  );
});

test('신규 심화 사례 multi-defendant-split: 피고측 신청외(C)·3:2:1 안분·B·C 공동선임 상계·미리보기/HWPX 대조', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { examples } = load('src/app/litigation-costs/examples.ts');
  const { workspaceSummary } = load('src/app/litigation-costs/workspaceTools.ts');
  const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
  const { CostStatementModal } = load('src/app/litigation-costs/CostStatementModal.tsx');

  const row = examples.find(e => e.id === 'multi-defendant-split');
  assert.ok(row);
  assert.equal(row.difficulty, '심화');
  const data = row.create();
  const cParty = data.parties.find(p => p.id === 'C');
  assert.equal(cParty.group, '신청외');
  assert.equal(cParty.side, '피신청인측');

  const summary = workspaceSummary(data.parties, data.stages, data.applicationCosts);
  assert.deepEqual(summary.issues, []);
  assert.equal(summary.payableTotal, 2542770n);

  const calc = calculateLitigationCosts(data.parties, data.stages, data.applicationCosts);
  assert.equal(calc.settlements.length, 2);
  assert.deepEqual(
    calc.settlements.map(s => [s.payer.name, s.receiver.name, s.payable.n]),
    [
      ['A', '가', 2267200n],
      ['B', '가', 275570n],
    ],
  );

  const props = { ...data, calculation: calc, label: p => p.name, onClose() {} };
  const preview = renderToStaticMarkup(React.createElement(CostStatementModal, props));
  const xml = new TextDecoder().decode(
    readZipEntries(buildCostStatementHwpx(props)).find(e => e.name === 'Contents/section0.xml').data,
  );
  for (const expected of ['A가 가에게', 'B가 가에게', '2,267,200', '275,570']) {
    assert.ok(preview.includes(expected), `preview missing ${expected}`);
    assert.ok(xml.includes(expected), `hwpx missing ${expected}`);
  }
});

test('계산결과 탭 당사자별 소가 4열 구간 표: 일부반소(공통청구·미참여·다심급)와 비대칭 1심 렌더링 확인', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { examples } = load('src/app/litigation-costs/examples.ts');
  const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
  const { CostReview } = load('src/app/litigation-costs/CostReview.tsx');
  const strip = html => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

  const renderPartyValueTable = id => {
    const data = examples.find(e => e.id === id).create();
    const calculation = calculateLitigationCosts(data.parties, data.stages, data.applicationCosts);
    const html = renderToStaticMarkup(React.createElement(CostReview, {
      ...data,
      calculation,
      label: p => p.name,
      onGoToExpense() {},
      onGoToOrders() {},
      onGoToApplication() {},
      onGoToApplicationBasis() {},
    }));
    const table = html.match(/<table[^>]*aria-label="소송목적의 값"[^>]*>[\s\S]*?<\/table>/)?.[0];
    assert.ok(table, `${id} value table missing`);
    return { table, rows: [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(r => strip(r[1])) };
  };

  // 14 partial-counter: 4열 구간 소제목(colSpan=4) + 공통청구/미참여 보조 줄(colSpan=4) + 심급 전체 소가
  const ex14 = renderPartyValueTable('partial-counter');
  assert.equal(ex14.rows[0], '신청인 측소가피신청인 측소가');
  assert.ok(ex14.table.includes('colSpan="4"'));
  assert.ok(ex14.rows.some(r => r.includes('1심 · 본소') && r.includes('311,706,817')));
  assert.ok(ex14.rows.some(r => r.includes('1심 · 반소') && r.includes('24,257,250')));
  assert.ok(ex14.rows.some(r => r.includes('항소심 · 본소') && r.includes('311,706,817')));
  assert.ok(ex14.rows.some(r => r.includes('항소심 · 반소') && r.includes('24,257,250')));
  assert.ok(ex14.rows.some(r => r.includes('공통 청구') && r.includes('반소 미참여: 다, 라, B')));
  assert.ok(!ex14.table.includes('(공통 청구)'));
  assert.ok(ex14.rows.some(r => r.includes('1심 전체 소가') && r.includes('합산') && r.includes('335,964,067')));
  assert.ok(ex14.rows.some(r => r.includes('항소심 전체 소가') && r.includes('합산') && r.includes('335,964,067')));

  // 25 multi-defendant-split: 1심 단일 구간(소제목 행 생략) + 1/3 비대칭 인원 4열 배치 + 소계 하단 이동
  const ex25 = renderPartyValueTable('multi-defendant-split');
  assert.equal(ex25.rows[0], '신청인 측소가피신청인 측소가');
  assert.ok(!ex25.rows.some(r => r.includes('1심 · 본소')));
  assert.ok(ex25.rows.some(r => r.includes('가60,000,000A30,000,000')));
  assert.ok(ex25.rows.some(r => r.includes('B20,000,000')));
  assert.ok(ex25.rows.some(r => r.includes('C10,000,000')));
  const cRowIdx = ex25.rows.findIndex(r => r.includes('C10,000,000'));
  const subRowIdx = ex25.rows.findIndex(r => r.includes('소계') && r.includes('단독') && r.includes('합산') && r.includes('60,000,000'));
  assert.ok(subRowIdx > cRowIdx, '소계 행은 당사자 행 아래에 위치해야 함');
  assert.ok(ex25.rows.some(r => r.includes('심급 전체 소가(직접 입력)60,000,000')));
});
