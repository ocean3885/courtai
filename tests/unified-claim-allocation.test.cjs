const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-ts.cjs')();

const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
const { reviewCosts, money } = load('src/app/litigation-costs/costReview.ts');
const { summarizeOrders } = load('src/app/litigation-costs/burdenOrders.ts');
const { parseLitigationCostCaseData } = load('src/lib/litigation-cost-validation.ts');
const { buildValueSummaryTable } = load('src/app/litigation-costs/statementPresentation.ts');
const { ClaimAllocationSection } = load('src/app/litigation-costs/ClaimAllocationSection.tsx');

const fourParties = [
  { id: 'a1', name: '원고1', group: '신청인' },
  { id: 'a2', name: '원고2', group: '신청인' },
  { id: 'b1', name: '피고1', group: '피신청인' },
  { id: 'b2', name: '피고2', group: '피신청인' },
];
const twoParties = [
  { id: 'a1', name: '원고', group: '신청인' },
  { id: 'b1', name: '피고', group: '피신청인' },
];

test('1심 본소+반소(원고2×피고2) 1단계 1D: 양측의 본소·반소 안분 소가 독립 적용 및 공통보수 2단 안분', () => {
  const stage = {
    id: 'first', level: '1심', number: '2026가합100', value: '100000000',
    counter: '반소', counterNumber: '2026가합101', counterValue: '100000000',
    mainValueTarget: '신청인측', counterFeeMode: '합산',
    useIndividualValues: true, useCounterIndividualValues: true,
    members: {
      // 본소 원고 3:1, 피고 4:1 / 반소 피고(원고) 1:4, 반소 원고(피고) 1:3
      a1: { value: '75000000', counterValue: '20000000' },
      a2: { value: '25000000', counterValue: '80000000' },
      b1: { value: '80000000', counterValue: '25000000' },
      b2: { value: '20000000', counterValue: '75000000' },
    },
    rules: [
      { id: 'rm', claim: '본소', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '2측 전부 부담', scope: '1심 비용', leftMethod: '균분', rightMethod: '균분' },
      { id: 'rc', claim: '반소', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '2측 전부 부담', scope: '1심 비용', leftMethod: '균분', rightMethod: '균분' },
    ],
    costs: [
      // 본소·반소 공통 공동 변호사보수 (본소 1억:반소 1억 = 1:1 -> 1,000만원을 각 500만원씩 배분)
      {
        id: 'common-fee', payer: 'a1', ids: ['a1', 'a2'], shared: true,
        kind: '변호사보수', claim: '공통', claimSplit: '소가 비율',
        paid: '20000000', recognized: '10000000', refund: '0',
        method: '안분', opponentMethod: '안분', title: '', evidence: '',
      },
    ],
  };

  const r = reviewCosts([stage], fourParties);
  assert.deepEqual(r.errors, []);

  // 본소 몫(5M): a1(3/4)=3.75M -> b1(4/5)=3M, b2(1/5)=0.75M / a2(1/4)=1.25M -> b1(4/5)=1M, b2(1/5)=0.25M
  // 반소 몫(5M): a1(1/5)=1M -> b1(1/4)=0.25M, b2(3/4)=0.75M / a2(4/5)=4M -> b1(1/4)=1M, b2(3/4)=3M
  const pairs = r.lines.map(l => [l.kind, l.owner, l.debtor, money(l.amount)]);
  assert.deepEqual(pairs, [
    ['변호사보수 · 본소 · 공통비용 소가 비율', 'a1', 'b1', '3,000,000원'],
    ['변호사보수 · 본소 · 공통비용 소가 비율', 'a1', 'b2', '750,000원'],
    ['변호사보수 · 반소 · 공통비용 소가 비율', 'a1', 'b1', '250,000원'],
    ['변호사보수 · 반소 · 공통비용 소가 비율', 'a1', 'b2', '750,000원'],
    ['변호사보수 · 본소 · 공통비용 소가 비율', 'a2', 'b1', '1,000,000원'],
    ['변호사보수 · 본소 · 공통비용 소가 비율', 'a2', 'b2', '250,000원'],
    ['변호사보수 · 반소 · 공통비용 소가 비율', 'a2', 'b1', '1,000,000원'],
    ['변호사보수 · 반소 · 공통비용 소가 비율', 'a2', 'b2', '3,000,000원'],
  ]);
});

test('1심 본소+반소 혼합 모드: 1D + 2D 매트릭스 조합 및 청구 상대방 한정 필터링 독립 작동', () => {
  // 케이스 A: 본소 1D + 반소 2D 매트릭스 (allocateToCounterClaimOpponents: true)
  const caseA = {
    id: 'first', level: '1심', number: '', value: '100000000',
    counter: '반소', counterValue: '50000000',
    mainValueTarget: '신청인측', counterFeeMode: '합산',
    useIndividualValues: true,
    useCounterClaimRelations: true,
    allocateToCounterClaimOpponents: true,
    members: {
      a1: { value: '50000000' }, a2: { value: '50000000' },
      b1: { value: '80000000' }, b2: { value: '20000000' },
    },
    counterClaimRelations: [
      { id: 'c1', plaintiffId: 'b1', defendantIds: ['a1'], amount: '30000000' },
      { id: 'c2', plaintiffId: 'b1', defendantIds: ['a2'], amount: '0' },
      { id: 'c3', plaintiffId: 'b2', defendantIds: ['a2'], amount: '20000000' },
    ],
    rules: [
      { id: 'rm', claim: '본소', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '2측 전부 부담', scope: '1심 비용', leftMethod: '균분', rightMethod: '균분' },
      { id: 'rc', claim: '반소', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '1측 전부 부담', scope: '1심 비용', leftMethod: '균분', rightMethod: '균분' },
    ],
    costs: [
      { id: 'm-a1', payer: 'a1', ids: ['a1'], shared: false, claim: '본소', kind: '송달료', paid: '100000', refund: '0', method: '', opponentMethod: '안분', title: '', evidence: '' },
      { id: 'c-b1', payer: 'b1', ids: ['b1'], shared: false, claim: '반소', kind: '송달료', paid: '60000', refund: '0', method: '', title: '', evidence: '' },
    ],
  };

  // burdenOrders 요약에서도 본소는 양 피고(b1, b2) 모두, 반소는 a1-b1 및 a2-b2만 남아야 함
  const orderSummaryA = summarizeOrders([caseA], fourParties);
  assert.deepEqual(orderSummaryA.issues, []);
  assert.deepEqual(
    orderSummaryA.rows.map(row => [row.claim, row.owner, row.opponent]),
    [
      ['본소', 'a1', 'b1'],
      ['본소', 'a1', 'b2'],
      ['반소', 'a1', 'b1'],
      ['본소', 'a2', 'b1'],
      ['본소', 'a2', 'b2'],
      ['반소', 'a2', 'b2'],
    ],
  );

  const resA = reviewCosts([caseA], fourParties);
  assert.deepEqual(resA.errors, []);
  assert.deepEqual(
    resA.lines.map(l => [l.owner, l.debtor, money(l.amount)]),
    [
      ['a1', 'b1', '80,000원'],
      ['a1', 'b2', '20,000원'],
      ['b1', 'a1', '60,000원'],
    ],
  );

  // 케이스 B: 본소 2D 매트릭스 (allocateToClaimOpponents: true) + 반소 1D
  const caseB = {
    id: 'first', level: '1심', number: '', value: '50000000',
    counter: '반소', counterValue: '100000000',
    mainValueTarget: '신청인측', counterFeeMode: '합산',
    useClaimRelations: true, allocateToClaimOpponents: true,
    allocateToClaimOpponents: true,
    useCounterIndividualValues: true,
    members: {
      a1: { counterValue: '25000000' }, a2: { counterValue: '75000000' },
      b1: { counterValue: '50000000' }, b2: { counterValue: '50000000' },
    },
    claimRelations: [
      { id: 'm1', plaintiffId: 'a1', defendantIds: ['b1'], amount: '30000000' },
      { id: 'm2', plaintiffId: 'a1', defendantIds: ['b2'], amount: '0' },
      { id: 'm3', plaintiffId: 'a2', defendantIds: ['b2'], amount: '20000000' },
    ],
    rules: caseA.rules,
    costs: [
      { id: 'm-a1', payer: 'a1', ids: ['a1'], shared: false, claim: '본소', kind: '송달료', paid: '100000', refund: '0', method: '', title: '', evidence: '' },
      { id: 'c-b1', payer: 'b1', ids: ['b1'], shared: false, claim: '반소', kind: '송달료', paid: '100000', refund: '0', method: '', opponentMethod: '안분', title: '', evidence: '' },
    ],
  };

  const resB = reviewCosts([caseB], fourParties);
  assert.deepEqual(resB.errors, []);
  assert.deepEqual(
    resB.lines.map(l => [l.owner, l.debtor, money(l.amount)]),
    [
      ['a1', 'b1', '100,000원'],
      ['b1', 'a1', '25,000원'],
      ['b1', 'a2', '75,000원'],
    ],
  );
});

test('항소심(본소+기존 반소/신규 반소)과 상고심에서도 2단계 매트릭스, JSON 왕복 및 소가 요약표가 동작한다', () => {
  // 1) 항소심: 본소 + 기존 반소 합계 인지대 및 매트릭스 계산
  const appealPrior = {
    id: 'appeal', level: '항소심', number: '2026나100', value: '40000000',
    counter: '반소', counterNumber: '2026나101', counterValue: '60000000',
    appealCounterMode: 'prior', mainValueTarget: '신청인측', counterFeeMode: '합산',
    useClaimRelations: true, allocateToClaimOpponents: true, useCounterClaimRelations: true,
    allocateToClaimOpponents: true, allocateToCounterClaimOpponents: true,
    members: { a1: {}, a2: {}, b1: {}, b2: {} },
    appealValues: {
      main: { appellantSide: '원고', plaintiff: { partyIds: ['a1', 'a2'], amount: '40000000' }, defendant: { partyIds: [], amount: '' } },
      counter: { appellantSide: '피고', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: ['a1', 'a2'], amount: '60000000' } },
    },
    claimRelations: [
      { id: 'am1', plaintiffId: 'a1', defendantIds: ['b1'], amount: '30000000' },
      { id: 'am2', plaintiffId: 'a2', defendantIds: ['b2'], amount: '10000000' },
    ],
    counterClaimRelations: [
      { id: 'ac1', plaintiffId: 'b1', defendantIds: ['a1'], amount: '20000000' },
      { id: 'ac2', plaintiffId: 'b2', defendantIds: ['a1'], amount: '20000000' },
      { id: 'ac3', plaintiffId: 'b2', defendantIds: ['a2'], amount: '20000000' },
    ],
    rules: [
      { id: 'rm', claim: '본소', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '2측 전부 부담', scope: '항소심 비용', leftMethod: '균분', rightMethod: '균분' },
      { id: 'rc', claim: '반소', appealPart: '피고', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '2측 전부 부담', scope: '항소심 비용', leftMethod: '균분', rightMethod: '균분' },
    ],
    costs: [
      {
        id: 'appeal-stamp', side: '신청인측', kind: '인지대', claim: '공통', stampEntry: 'appeal-total',
        payer: 'a1', ids: ['a1', 'a2'], shared: true, method: '안분', opponentMethod: '안분',
        paid: '100000', refund: '0', title: '', evidence: '',
      },
    ],
  };

  const parsedAppeal = parseLitigationCostCaseData(JSON.parse(JSON.stringify({
    court: '', caseNumber: '', applicationDate: '', parties: fourParties, stages: [appealPrior], applicationCosts: [],
  })));
  assert(parsedAppeal);
  const calcAppeal = calculateLitigationCosts(parsedAppeal.parties, parsedAppeal.stages, []);
  assert.deepEqual(calcAppeal.errors, []);
  // 본소 불복 40M(40%) = 40,000 -> a1(3/4)=30,000 -> b1, a2(1/4)=10,000 -> b2
  // 반소 불복 60M(60%) = 60,000 -> a1(2/3)=40,000 (b1 20k, b2 20k), a2(1/3)=20,000 (b2 20k)
  assert.deepEqual(
    calcAppeal.main.lines.map(l => [l.kind, l.owner, l.debtor, money(l.amount)]),
    [
      ['인지대 (항소심) · 본소', 'a1', 'b1', '30,000원'],
      ['인지대 (항소심) · 반소 피고 불복분', 'a1', 'b1', '20,000원'],
      ['인지대 (항소심) · 반소 피고 불복분', 'a1', 'b2', '20,000원'],
      ['인지대 (항소심) · 본소', 'a2', 'b2', '10,000원'],
      ['인지대 (항소심) · 반소 피고 불복분', 'a2', 'b2', '20,000원'],
    ],
  );
  const summaryTable = buildValueSummaryTable(parsedAppeal.stages, calcAppeal.stageResults, parsedAppeal.parties, p => p.name);
  assert.equal(summaryTable.mode, 'parties');
  assert.deepEqual(summaryTable.rows.find(r => r.partyId === 'a1').cells, ['30,000,000', '40,000,000']);

  // 2) 항소심 신규 반소: 신규 반소 매트릭스 + 신규 반소 제기 인지대
  const appealNewCounter = {
    id: 'appeal-new', level: '항소심', number: '2026나200', value: '50000000',
    counter: '반소', appealCounterMode: 'new', mainValueTarget: '신청인측', counterFeeMode: '합산',
    appealCounterFiling: { plaintiffIds: ['b1', 'b2'], defendantIds: ['a1', 'a2'], value: '50000000', number: '2026나201' },
    useCounterClaimRelations: true, allocateToCounterClaimOpponents: true,
    counterClaimRelations: [
      { id: 'nc1', plaintiffId: 'b1', defendantIds: ['a1'], amount: '30000000' },
      { id: 'nc2', plaintiffId: 'b2', defendantIds: ['a2'], amount: '20000000' },
    ],
    members: { a1: {}, a2: {}, b1: {}, b2: {} },
    appealValues: {
      main: { appellantSide: '원고', plaintiff: { partyIds: ['a1', 'a2'], amount: '50000000' }, defendant: { partyIds: [], amount: '' } },
    },
    rules: [
      { id: 'rc-new', claim: '반소', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '1측 전부 부담', scope: '항소심 비용', leftMethod: '균분', rightMethod: '균분' },
    ],
    costs: [
      {
        id: 'filing-stamp', side: '피신청인측', kind: '인지대', claim: '반소', stampEntry: 'counter-filing',
        payer: 'b1', ids: ['b1', 'b2'], shared: true, method: '안분', opponentMethod: '안분',
        paid: '50000', refund: '0', title: '', evidence: '',
      },
    ],
  };
  const parsedNewCounter = parseLitigationCostCaseData(JSON.parse(JSON.stringify({
    court: '', caseNumber: '', applicationDate: '', parties: fourParties, stages: [appealNewCounter], applicationCosts: [],
  })));
  assert(parsedNewCounter);
  const calcNew = calculateLitigationCosts(parsedNewCounter.parties, parsedNewCounter.stages, []);
  assert.deepEqual(calcNew.errors, []);
  assert.deepEqual(
    calcNew.main.lines.map(l => [l.owner, l.debtor, money(l.amount)]),
    [['b1', 'a1', '30,000원'], ['b2', 'a2', '20,000원']],
  );

  // 3) 상고심: cassation-total 인지대 + 상고심 매트릭스 계산
  const cassation = {
    id: 'cassation', level: '상고심', number: '2026다300', value: '50000000',
    mainValueTarget: '신청인측', counter: '', counterValue: '',
    useClaimRelations: true, allocateToClaimOpponents: true,
    members: { a1: {}, a2: {}, b1: {}, b2: {} },
    cassationValues: {
      main: { appellantSide: '원고', plaintiff: { partyIds: ['a1', 'a2'], amount: '50000000' }, defendant: { partyIds: [], amount: '' } },
    },
    claimRelations: [
      { id: 'cm1', plaintiffId: 'a1', defendantIds: ['b1'], amount: '40000000' },
      { id: 'cm2', plaintiffId: 'a2', defendantIds: ['b2'], amount: '10000000' },
    ],
    rules: [
      { id: 'rcas', claim: '본소', left: ['a1', 'a2'], right: ['b1', 'b2'], mode: '2측 전부 부담', scope: '상고심 비용', leftMethod: '균분', rightMethod: '균분' },
    ],
    costs: [
      {
        id: 'cas-stamp', side: '신청인측', kind: '인지대', claim: '공통', stampEntry: 'cassation-total',
        payer: 'a1', ids: ['a1', 'a2'], shared: true, method: '안분', opponentMethod: '안분',
        paid: '100000', refund: '0', title: '', evidence: '',
      },
    ],
  };
  const parsedCas = parseLitigationCostCaseData(JSON.parse(JSON.stringify({
    court: '', caseNumber: '', applicationDate: '', parties: fourParties, stages: [cassation], applicationCosts: [],
  })));
  assert(parsedCas);
  const calcCas = calculateLitigationCosts(parsedCas.parties, parsedCas.stages, []);
  assert.deepEqual(calcCas.errors, []);
  assert.deepEqual(
    calcCas.main.lines.map(l => [l.owner, l.debtor, money(l.amount)]),
    [['a1', 'b1', '80,000원'], ['a2', 'b2', '20,000원']],
  );
});

test('전 심급 1:1 단독 당사자 사건에서는 저장 입력이 없을 때 안분 기준 패널을 자동으로 숨기고 다수당사자에서는 안분 기준 요약과 입력을 함께 제공한다', () => {
  const firstOneToOne = {
    id: 'first', level: '1심', number: '', value: '30000000',
    mainValueTarget: '신청인측', counter: '', counterValue: '',
    members: { a1: {}, b1: {} }, costs: [], rules: [],
  };
  for (const level of ['1심', '항소심', '상고심']) {
    const hidden = ClaimAllocationSection({
      stage: { ...firstOneToOne, id: level, level }, level, claim: '본소',
      parties: twoParties, label: p => p.name,
      patchStage() {}, renderPartyValues: () => null,
    });
    assert.equal(hidden, null);
  }

  // 미입력 상태에서는 편집 영역을 펼치고 안분 기준으로 바로 이동할 수 있다
  const appealMarkup = renderToStaticMarkup(React.createElement(ClaimAllocationSection, {
    stage: { ...firstOneToOne, id: 'appeal', level: '항소심', members: { a1: {}, a2: {}, b1: {}, b2: {} } },
    level: '항소심', claim: '본소',
    parties: fourParties, label: p => p.name,
    patchStage() {}, renderPartyValues: () => null,
  }));
  assert.match(appealMarkup, /^<section /);
  assert.match(appealMarkup, /<details class="lc-fold" data-incomplete="true"><summary>/);
  assert.match(appealMarkup, /본소 비용 안분 기준/);
});
