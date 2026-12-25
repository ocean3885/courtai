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
