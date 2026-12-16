const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { appealAppellantSide, appealBurdenMode, appealClaimValue, appealValueIssues, cassationBurdenMode } = load('src/app/litigation-costs/appealValues.ts');
const { reviewCosts, stageEffectiveValue, counterEffectiveValue, resolveFeeBasisValue, inferredCostClaim, inferredCostAppealPart, money } = load('src/app/litigation-costs/costReview.ts');
const { calculateLitigationCosts, describeOrder } = load('src/app/litigation-costs/litigationCalculation.ts');
const { validateLitigationCostCaseData } = load('src/lib/litigation-cost-validation.ts');
const { conflictingOrderPairs, summarizeOrders } = load('src/app/litigation-costs/burdenOrders.ts');
const { reviewAutomaticApplicationCosts } = load('src/app/litigation-costs/applicationCosts.ts');

const parties = [{ id: 'a', group: '신청인', name: '본소 원고' }, { id: 'b', group: '피신청인', name: '본소 피고' }];
const cost = (id, payer, kind, paid, extra = {}) => ({ id, payer, kind, paid: String(paid), refund: '0', shared: false, ids: [payer], ...extra });
const rule = (id, claim, mode, extra = {}) => ({ id, claim, mode, left: ['a'], right: ['b'], scope: '항소심 비용', n: '1', d: '2', leftMethod: '균분', rightMethod: '균분', ...extra });
function appeal() {
  return {
    id: 'appeal', level: '항소심', number: '', value: '99999999', counter: '반소', counterValue: '88888888',
    mainValueTarget: '신청인측', counterFeeMode: '합산', members: { a: { role: '항소인 겸 피항소인' }, b: { role: '항소인 겸 피항소인' } },
    appealValues: {
      main: { plaintiff: { partyIds: ['a'], amount: '20000000' }, defendant: { partyIds: [], amount: '' } },
      counter: { plaintiff: { partyIds: ['b'], amount: '15000000' }, defendant: { partyIds: ['a'], amount: '10000000' } },
    },
    costs: [], rules: [],
  };
}

test('새 항소범위의 미선택·항소 없음·항소인 미선택을 구별하고 기존 저장값을 해석한다', () => {
  const blank = { plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: [], amount: '' } };
  assert.equal(appealClaimValue({ ...blank, appellantSide: '미선택' }), null);
  assert.equal(appealClaimValue({ ...blank, appellantSide: '없음' }), 0n);
  assert.equal(appealClaimValue({ ...blank, appellantSide: '원고' }), null);
  assert.equal(appealClaimValue({ ...blank, appellantSide: '양측' }), null);
  const claim = appeal().appealValues.main;
  assert.equal(appealAppellantSide(claim), '원고');
  assert.equal(appealClaimValue({ ...claim, appellantSide: '원고' }), 20000000n);
  assert.equal(appealClaimValue({ ...claim, appellantSide: '없음' }), null, '선택과 저장 항소인이 모순되면 계산하지 않음');
  assert.equal(appealClaimValue(blank), 0n, '기존 자료의 항소 없는 청구 유지');
});

function newCounterAppeal() {
  const s = appeal();
  s.appealCounterMode = 'new';
  s.appealCounterFiling = { plaintiffIds: ['b'], defendantIds: ['a'], value: '50000000', number: '2026나123' };
  s.appealValues.main.plaintiff.amount = '100000000';
  return s;
}

test('항소심에서 처음 제기한 반소는 항소인·불복금액·인지대와 분리해 저장하고 보수에 반영한다', () => {
  const { changeAppealValues, createStageCost } = load('src/app/litigation-costs/caseCommands.ts');
  const { reviewBurdenBasis, reviewScopeValues } = load('src/app/litigation-costs/appealValues.ts');
  const { stampScopes } = load('src/app/litigation-costs/stampCosts.ts');
  const { restoreLitigationCase } = load('src/app/litigation-costs/caseMigration.ts');
  const { CostStatementModal } = load('src/app/litigation-costs/CostStatementModal.tsx');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { createElement } = require('react');
  const s = newCounterAppeal();
  const priorDraft = structuredClone(s.appealValues.counter);
  Object.assign(s, changeAppealValues(s, reviewScopeValues(s), parties));
  assert.deepEqual(s.appealValues.counter, priorDraft);
  assert.equal(reviewScopeValues(s).counter, undefined);
  assert.equal(s.members.a.role, '항소인');
  assert.equal(s.members.b.role, '피항소인');
  assert.deepEqual(stampScopes(s, parties, '피신청인측'), []);
  assert.deepEqual(stampScopes(s, parties, '신청인측').map(scope => scope.claim), ['본소']);
  assert.equal(resolveFeeBasisValue(cost('fee', 'a', '변호사보수', 1), s), 150000000n);
  assert.equal(resolveFeeBasisValue(cost('fee', 'a', '변호사보수', 1), { ...s, counterFeeMode: '흡수' }), 100000000n);
  s.rules = [rule('main', '본소', appealBurdenMode), rule('filing', '반소', '1측 전부 부담')];
  assert.equal(reviewBurdenBasis(s, s.rules[0]).total, 100000000n);
  assert.equal(reviewBurdenBasis(s, s.rules[0]).respondent, 0n);
  const expandedMain = { ...s, claimExpansions: [{ id: 'main-expansion', claim: '본소', partyId: 'a', before: '100000000', after: '120000000' }] };
  assert.equal(calculateLitigationCosts(parties, [expandedMain], []).stageResults[0].value, 170000000n);
  assert.equal(reviewBurdenBasis(expandedMain, s.rules[0]).total, 100000000n);
  assert.throws(() => reviewBurdenBasis(s, { ...s.rules[0], claim: '본소와 반소' }), /신규 반소의 부담/);

  const firstFee = createStageCost(s, parties, 'opponent', '변호사보수', 'main-fee');
  assert.equal(firstFee.claim, '공통');
  assert.deepEqual(firstFee.ids, ['b']);
  assert.equal(resolveFeeBasisValue(firstFee, s), 150000000n);
  s.costs.push({ ...firstFee, claim: '본소', paid: '1000000' });
  const secondFee = createStageCost(s, parties, 'opponent', '변호사보수', 'counter-fee');
  assert.equal(secondFee.claim, '공통');
  assert.equal(secondFee.payer, '');
  assert.deepEqual(secondFee.ids, []);
  s.costs.push({ ...secondFee, claim: '반소', payer: 'b', ids: ['b'], paid: '1000000' });
  s.costs.push(cost('filing-stamp', 'b', '인지대', 250000, { stampEntry: 'counter-filing', claim: '반소', refund: '20000' }));
  s.costs.push(cost('appeal-stamp', 'a', '인지대', 400000, { stampEntry: 'appeal-total', claim: '공통' }));
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages: [s], applicationCosts: [] };
  const restored = restoreLitigationCase(JSON.parse(JSON.stringify(data)));
  assert(restored);
  assert.deepEqual(restored.stages[0].appealCounterFiling, s.appealCounterFiling);
  const result = calculateLitigationCosts(parties, restored.stages, []);
  assert.deepEqual(result.errors, []);
  assert.equal(result.stageResults[0].value, 150000000n);
  assert.deepEqual(result.main.expenses.filter(e => e.cost.kind === '변호사보수').map(e => [e.cost.claim, e.feeBasis]),
    [['본소', 100000000n], ['반소', 50000000n]]);
  assert.deepEqual(result.main.lines.filter(line => line.kind.includes('인지대')).map(line => [line.kind, money(line.amount)]),
    [['인지대 (신규반소)', '230,000원'], ['인지대 (본소항소) · 본소', '0원']]);
  const html = renderToStaticMarkup(createElement(CostStatementModal, { ...restored, label: p => p.name, onClose() {} }));
  assert.match(html, /제2심 소가\s*:\s*150,000,000원/);
  assert.match(html, /신규 반소 소가 50,000,000원 · 2026나123/);
  assert.doesNotMatch(html, /반소 원고 불복분 15,000,000원/);
  assert.match(html, /인지대 \(신규반소\)/);
  assert.match(reviewAutomaticApplicationCosts([cost('app', 'a', '인지대', 1000)], parties, restored.stages).errors[0], /부담률을 직접 입력/);
  const linkedApplication = reviewAutomaticApplicationCosts([cost('app', 'a', '인지대', 1000, {
    application: { opponentIds: [], orderReferences: { a: { b: { stageId: s.id, ruleId: 'filing' } } } },
  })], parties, restored.stages);
  assert.deepEqual(linkedApplication.errors, []);
  assert.match(linkedApplication.lines[0].basis, /반소.*판결 주문 지정/);
  assert.equal(money(linkedApplication.lines[0].amount), '0원');

  s.costs.push(cost('overlap', 'b', '변호사보수', 1000, { claim: '공통' }));
  assert.match(reviewCosts([s], parties).errors[0], /변호사보수가 중복/);
  s.appealCounterFiling.plaintiffIds = ['a'];
  assert.equal(validateLitigationCostCaseData(data), false);
});

test('신규 반소의 소송총비용은 별개인 1심 반소에 소급하지 않고 상고심 주문이 신규 반소에 연결된다', () => {
  const first = { ...appeal(), id: 'first', level: '1심', appealValues: undefined };
  first.rules = [rule('first-counter', '반소', '각자 부담', { scope: '1심 비용' })];
  first.costs = [cost('old-counter-fee', 'b', '변호사보수', 2000, { claim: '반소' })];
  const s = newCounterAppeal();
  s.rules = [rule('filing', '반소', '2측 전부 부담', { scope: '소송총비용' })];
  s.costs = [cost('filing-stamp', 'b', '인지대', 220000, { claim: '반소', stampEntry: 'counter-filing' })];
  const upper = { ...appeal(), id: 'cassation', level: '상고심', appealValues: undefined, cassationValues: {
    main: { appellantSide: '없음', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: [], amount: '' } },
    counter: { appellantSide: '원고', plaintiff: { partyIds: ['b'], amount: '12000000' }, defendant: { partyIds: [], amount: '' } },
  } };
  upper.rules = [rule('cassation-counter', '반소', '1측 전부 부담', { scope: '소송총비용' })];
  upper.costs = [cost('cassation-fee', 'b', '변호사보수', 1000, { claim: '반소' })];
  const result = calculateLitigationCosts(parties, [first, s, upper], []);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.main.lines.map(line => [line.costId, money(line.amount)]), [
    ['old-counter-fee', '0원'], ['filing-stamp', '220,000원'], ['cassation-fee', '1,000원'],
  ]);
  assert.equal(result.stageResults[2].counterValue, 12000000n);
});

test('공통 부담 주문도 신규 반소 몫은 실제 반소 당사자에게만 배분한다', () => {
  const s = newCounterAppeal();
  const people = [...parties, { id: 'c', group: '피신청인', name: '본소에만 참여한 피고' }];
  s.members.c = {};
  s.rules = [rule('joint', '본소와 반소', '2측 전부 부담', { right: ['b', 'c'] })];
  s.costs = [cost('joint-fee', 'a', '변호사보수', 30000, { claim: '공통' })];
  const result = calculateLitigationCosts(people, [s], []);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.main.lines.map(line => [line.debtor, money(line.amount)]), [
    ['b', '10,000원'], ['c', '10,000원'], ['b', '10,000원'],
  ]);
});

test('항소범위 보관 입력과 선택 상태를 저장·복원하며 잘못된 선택·참조는 거부한다', () => {
  const { restoreLitigationCase } = load('src/app/litigation-costs/caseMigration.ts');
  const s = appeal();
  s.appealValues.main.appellantSide = '원고';
  s.appealValues.counter.appellantSide = '양측';
  s.appealValuesDraft = structuredClone(s.appealValues);
  s.allocationByClaim = true;
  delete s.appealValues;
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages: [s], applicationCosts: [] };
  const restored = restoreLitigationCase(JSON.parse(JSON.stringify(data)));
  assert(restored);
  assert.deepEqual(restored.stages[0].appealValuesDraft, s.appealValuesDraft);
  assert.equal(restored.stages[0].allocationByClaim, true);
  s.appealValuesDraft.main.appellantSide = '잘못된 선택';
  assert.equal(validateLitigationCostCaseData(data), false);
  s.appealValuesDraft.main.appellantSide = '원고';
  s.appealValuesDraft.main.plaintiff.partyIds = ['삭제된 당사자'];
  assert.equal(validateLitigationCostCaseData(data), false);
});

test('본소 원고만, 반소 양측 항소: 항소심 소가·보수 한도 기준·저장 형식에 같은 합계 사용', () => {
  const s = appeal();
  assert.deepEqual(appealValueIssues(s, parties), []);
  assert.equal(stageEffectiveValue(s), 20000000n);
  assert.equal(counterEffectiveValue(s), 25000000n);
  assert.equal(resolveFeeBasisValue(cost('fee', 'a', '변호사보수', 10000000), s), 45000000n);
  assert.equal(resolveFeeBasisValue(cost('counter-fee', 'b', '변호사보수', 10000000, { claim: '반소' }), s), 25000000n);
  assert.equal(resolveFeeBasisValue(cost('counter-plaintiff-fee', 'b', '변호사보수', 10000000,
    { claim: '반소', appealPart: '원고' }), s), 15000000n);
  assert.equal(resolveFeeBasisValue(cost('main-and-counter-plaintiff-fee', 'a', '변호사보수', 10000000,
    { claim: '공통', appealPart: '원고' }), s), 35000000n);
  s.costs = [cost('fee', 'a', '변호사보수', 10000000)];
  s.rules = [rule('main', '본소', '2측 전부 부담'), rule('counter', '반소', '2측 전부 부담')];
  const result = calculateLitigationCosts(parties, [s], []);
  assert.deepEqual(result.errors, []);
  assert.equal(result.stageResults[0].mainValue, 20000000n);
  assert.equal(result.stageResults[0].counterValue, 25000000n);
  assert.equal(result.stageResults[0].value, 45000000n);
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages: [s], applicationCosts: [] };
  assert.equal(validateLitigationCostCaseData(JSON.parse(JSON.stringify(data))), true);
});

test('반소만 상고한 경우 상고심 인지대와 보수는 독립된 불복금액·부담 주문으로 계산하고 저장·출력한다', () => {
  const { restoreLitigationCase } = load('src/app/litigation-costs/caseMigration.ts');
  const { CostStatementModal } = load('src/app/litigation-costs/CostStatementModal.tsx');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { createElement } = require('react');
  const prior = appeal();
  prior.rules = [rule('appeal-order', '본소와 반소', '2측 전부 부담')];
  prior.costs = [cost('appeal-fee', 'a', '변호사보수', 1000000, { claim: '본소' })];
  const s = {
    ...prior, id: 'cassation', level: '상고심', appealValues: undefined, allocationByClaim: true,
    members: { a: { role: '피상고인' }, b: { role: '상고인' } },
    cassationValues: {
      main: { appellantSide: '없음', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: [], amount: '' } },
      counter: { appellantSide: '원고', plaintiff: { partyIds: ['b'], amount: '12000000' }, defendant: { partyIds: [], amount: '' } },
    },
    costs: [cost('cassation-stamp', 'b', '인지대', 108000, { side: '피신청인측', stampEntry: 'cassation-total', claim: '공통' }),
      cost('cassation-fee', 'b', '변호사보수', 9000000, { claim: '반소' }),
      cost('cassation-delivery', 'b', '송달료', 10000, { claim: '공통' })],
    rules: [rule('cassation-order', '반소', '1측 전부 부담', { scope: '상고심 비용', appealPart: '원고' })],
  };
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages: [prior, s], applicationCosts: [] };
  const restored = restoreLitigationCase(JSON.parse(JSON.stringify(data)));
  assert(restored);
  assert.deepEqual(restored.stages[1].cassationValues, s.cassationValues);
  assert.equal(restored.stages[1].appealValues, undefined);
  assert.equal(validateLitigationCostCaseData({ ...data, stages: [prior, { ...s, level: '항소심' }] }), false);
  assert.equal(validateLitigationCostCaseData({ ...data, stages: [prior, { ...s, claimExpansions: [] }] }), false);
  assert.deepEqual(summarizeOrders(restored.stages, parties).issues, []);

  const result = calculateLitigationCosts(parties, restored.stages, []);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.stageResults.map(row => [row.mainValue, row.counterValue]), [[20000000n, 25000000n], [0n, 12000000n]]);
  assert.equal(result.stageResults[1].expenses.find(entry => entry.cost.kind === '변호사보수').feeBasis, 12000000n);
  assert.deepEqual(result.main.lines.filter(line => line.stageId === s.id).map(line => [line.owner, line.debtor, money(line.amount)]),
    [['b', 'a', '108,000원'], ['b', 'a', '1,200,000원'], ['b', 'a', '10,000원']]);
  assert.deepEqual(result.stageResults[0].totals, calculateLitigationCosts(parties, [prior], []).stageResults[0].totals);
  const html = renderToStaticMarkup(createElement(CostStatementModal, { ...restored, label: p => p.name, onClose() {} }));
  assert.match(html, /제3심 소가\s*:\s*12,000,000원/);
  assert.match(html, /반소 원고 불복분 12,000,000원/);
  assert.match(html, /인지대 \(상고심\)/);
  s.costs[2].claim = '본소';
  assert.match(reviewCosts([s], parties).errors.join(' '), /상고하지 않은 청구/);
});

test('각자의 상고로 인한 비용은 인정 보수에 상대방 불복비율, 송달료에 1/2, 인지대에 0을 적용한다', () => {
  const { restoreLitigationCase } = load('src/app/litigation-costs/caseMigration.ts');
  const { CostStatementModal } = load('src/app/litigation-costs/CostStatementModal.tsx');
  const { CostReview } = load('src/app/litigation-costs/CostReview.tsx');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { createElement } = require('react');
  const part = (id, amount) => ({ partyIds: [id], amount: String(amount) });
  const s = { ...appeal(), id: 'cassation', level: '상고심', appealValues: undefined,
    cassationValues: {
      main: { plaintiff: part('a', 35_000_000), defendant: part('b', 15_000_000) },
      counter: { plaintiff: part('b', 25_000_000), defendant: part('a', 25_000_000) },
    },
    rules: [rule('cassation-order', '본소와 반소', cassationBurdenMode, { scope: '상고심 비용' })],
    costs: [cost('af', 'a', '변호사보수', 7_000_000, { recognized: '6000000' }), cost('bf', 'b', '변호사보수', 3_000_000),
      cost('ad', 'a', '송달료', 120_000), cost('bd', 'b', '송달료', 80_000),
      cost('as', 'a', '인지대', 300_000, { stampEntry: 'cassation-total', claim: '공통', side: '신청인측', refund: '10000' }),
      cost('bs', 'b', '인지대', 200_000, { stampEntry: 'cassation-total', claim: '공통', side: '피신청인측' })],
  };
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages: [s], applicationCosts: [] };
  const restored = restoreLitigationCase(JSON.parse(JSON.stringify(data)));
  assert.equal(restored.stages[0].rules[0].mode, cassationBurdenMode);
  const run = (...stages) => calculateLitigationCosts(parties, stages, []);
  const result = run(...restored.stages);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.main.lines.filter(line => ['af', 'bf', 'ad', 'bd'].includes(line.costId)).map(line =>
    [line.costId, line.amount.n, line.amount.d]), [['af', 2_400_000n, 1n], ['bf', 1_800_000n, 1n], ['ad', 60_000n, 1n], ['bd', 40_000n, 1n]]);
  assert(result.main.lines.filter(line => ['as', 'bs'].includes(line.costId)).every(line => line.amount.n === 0n));
  assert.equal(result.main.expenses.find(e => e.cost.id === 'as').recognized, 290_000n);
  assert.deepEqual([result.settlements[0].payer.id, result.settlements[0].payable.n], ['b', 620_000n]);
  const html = renderToStaticMarkup(createElement(CostStatementModal, { ...restored, label: p => p.id, onClose() {} }));
  assert.match(html, /620,000원/);
  assert.doesNotMatch(html, /aria-label="적용 부담주문"/);
  const resultsHtml = renderToStaticMarkup(createElement(CostReview, { ...restored, label: p => p.id }));
  assert.match(resultsHtml, /신청인 측 불복금액 60,000,000원 · 피신청인 측 불복금액 40,000,000원 · 전체 상고심 소가 100,000,000원/);
  assert.match(resultsHtml, /송달료 양측 균분/);
  assert.match(resultsHtml, /620,000원/);
  assert.doesNotMatch(resultsHtml, /배분·적용 주문 상세 조정/);

  const legacy = { ...s, costs: [...s.costs, cost('legacy', 'a', '인지대', 3000)] };
  const legacyResult = run(legacy);
  assert.deepEqual(legacyResult.errors, []);
  assert.equal(legacyResult.main.lines.find(line => line.costId === 'legacy').amount.n, 0n);

  const prior = appeal();
  prior.rules = [rule('prior', '본소와 반소', '2측 전부 부담')];
  prior.costs = [cost('prior-delivery', 'a', '송달료', 10_000)];
  assert.deepEqual(run(prior, s).main.lines.filter(line => line.stageId === prior.id), run(prior).main.lines);

  const reversedRoles = structuredClone(s);
  reversedRoles.mainValueTarget = '피신청인측';
  for (const claim of Object.values(reversedRoles.cassationValues))
    [claim.plaintiff, claim.defendant] = [claim.defendant, claim.plaintiff];
  assert.equal(run(reversedRoles).settlements[0].payable.n, 620_000n);

  const onePayer = { ...s, costs: s.costs.filter(c => c.id !== 'bd') };
  assert.equal(run(onePayer).settlements[0].payable.n, 660_000n);
  const reversePayment = { ...s, costs: s.costs.map(c => c.id === 'bf' ? { ...c, paid: '6000000' } : c) };
  const reversed = run(reversePayment).settlements[0];
  assert.deepEqual([reversed.payer.id, reversed.payable.n], ['a', 1_180_000n]);

  const oldOrder = { ...s, rules: [{ ...s.rules[0], mode: '각자 부담' }] };
  assert.equal(run(oldOrder).settlements[0].payable.n, 0n);
  for (const [stage, error] of [
    [{ ...s, cassationValues: undefined }, /상고범위 상세 입력/],
    [{ ...s, counterFeeMode: '흡수' }, /합산일 때/],
    [{ ...s, rules: [{ ...s.rules[0], scope: '소송총비용' }] }, /상고심 비용 전체에만/],
    [{ ...s, costs: [...s.costs, cost('other', 'a', '기타 비용', 100)] }, /기타 비용의 부담 기준/],
  ]) {
    const invalid = run(stage);
    assert.match(invalid.errors.join(' '), error);
    assert.deepEqual(invalid.main.lines, []);
  }
  const application = cost('app', 'a', '송달료', 20_000);
  for (const stage of [s, { ...s, level: '항소심', appealValues: s.cassationValues, cassationValues: undefined,
    costs: s.costs.filter(c => c.kind !== '인지대'), rules: [rule('appeal-order', '본소와 반소', appealBurdenMode)] }]) {
    const withApplication = calculateLitigationCosts(parties, [stage], [application]);
    assert.deepEqual(withApplication.errors, []);
    assert.equal(withApplication.applicationTotal, 20_000n);
    assert.deepEqual(withApplication.application.lines, []);
    assert.equal(withApplication.settlements[0].applicationUnallocated, true);
    assert.equal(withApplication.settlements[0].payable.n, 620_000n);
    assert.equal(withApplication.settlements[0].missing, '');
  }
  const pendingProps = { ...restored, applicationCosts: [application], label: p => p.id };
  for (const view of [CostReview, CostStatementModal]) {
    const html = renderToStaticMarkup(createElement(view, { ...pendingProps, onClose() {} }));
    assert.match(html, /미배분 신청비용 제외/);
    assert.match(html, /620,000원/);
    assert.doesNotMatch(html, /신청비용 입력 확인 필요/);
  }
  const manual = { ...application, application: { useManualAllocation: true, opponentIds: ['b'], rates: { a: { b: { n: '1', d: '2' } } } } };
  const separatelyReviewed = reviewAutomaticApplicationCosts([manual], parties, [s]);
  assert.deepEqual(separatelyReviewed.errors, []);
  assert.equal(separatelyReviewed.lines[0].amount.n, 10_000n);
  assert.equal(calculateLitigationCosts(parties, [s], [manual]).settlements[0].applicationUnallocated, false);
  assert.equal(calculateLitigationCosts(parties, [s], [{ ...application, recognized: '0' }]).settlements[0].applicationUnallocated, false);
});

test('각자의 항소로 인한 비용은 항소 불복금액을 적용하고 상고심 비용이나 청구확장 전용 주문에 섞이지 않는다', () => {
  const { restoreLitigationCase } = load('src/app/litigation-costs/caseMigration.ts');
  const s = appeal();
  s.rules = [rule('appeal-order', '본소와 반소', appealBurdenMode)];
  s.costs = [cost('af', 'a', '변호사보수', 3_000_000), cost('bf', 'b', '변호사보수', 1_000_000),
    cost('ad', 'a', '송달료', 90_000), cost('bd', 'b', '송달료', 50_000),
    cost('stamp', 'a', '인지대', 100_000, { claim: '공통', stampEntry: 'appeal-total' })];
  const other = { ...appeal(), id: 'cassation', level: '상고심', appealValues: undefined,
    cassationValues: { ...s.appealValues, main: { ...s.appealValues.main, plaintiff: { partyIds: ['a'], amount: '5000000' } } },
    rules: [rule('cassation-order', '본소와 반소', cassationBurdenMode, { scope: '상고심 비용' })],
    costs: [cost('cf', 'a', '변호사보수', 2_000_000)],
  };
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages: [s, other], applicationCosts: [] };
  const restored = restoreLitigationCase(JSON.parse(JSON.stringify(data)));
  assert.equal(restored.stages[0].rules[0].mode, appealBurdenMode);
  const result = calculateLitigationCosts(parties, restored.stages, []);
  assert.deepEqual(result.errors, []);
  assert.equal(result.settlements[0].payable.n, 1_353_333n);
  assert.equal(money(result.settlements[0].discarded), '1/3원');
  assert.deepEqual(result.main.lines.map(line => [line.costId, money(line.amount)]),
    [['af', '1,000,000원'], ['bf', '2,000,000/3원'], ['ad', '45,000원'], ['bd', '25,000원'], ['stamp', '0원'], ['stamp', '0원'], ['cf', '1,000,000원']]);
  assert.match(result.main.lines[0].formula, /15,000,000원 ÷ 전체 항소심 소가 45,000,000원/);
  assert.match(result.main.lines.at(-1).formula, /15,000,000원 ÷ 전체 상고심 소가 30,000,000원/);
  assert.match(describeOrder(s.rules[0], parties, p => p.id, s), /각자의 항소로 인한 비용 부담.*전체 항소심 소가 45,000,000원/);

  s.claimExpansions = [{ id: 'extension', claim: '반소', partyId: 'b', before: '25000000', after: '30000000' }];
  s.costs.push(cost('extension-stamp', 'b', '인지대', 30_000, { claim: '반소', stampEntry: 'expansion', expansionId: 'extension' }));
  s.rules.push(rule('extension-order', '반소', '1측 전부 부담', { scope: '선택 비용', targetStageIds: [s.id], targetCostIds: ['extension-stamp'] }));
  const withExpansion = calculateLitigationCosts(parties, [s], []);
  assert.deepEqual(withExpansion.errors, []);
  assert.equal(withExpansion.main.lines.find(line => line.costId === 'extension-stamp').amount.n, 30_000n);
  assert.match(withExpansion.main.lines[0].formula, /전체 항소심 불복금액 45,000,000원/);
});

test('쌍방 상고 소가는 양측 불복금액으로 계산하고 기존 상고심 직접 입력은 유지한다', () => {
  const { restoreLitigationCase } = load('src/app/litigation-costs/caseMigration.ts');
  const legacy = { ...appeal(), level: '상고심', appealValues: undefined, mainValueTarget: '신청인측', value: '33000000', counterValue: '88000000' };
  legacy.costs = [cost('legacy', 'a', '변호사보수', 2200000, { claim: '반소' })];
  legacy.rules = [rule('legacy-order', '본소와 반소', '2측 전부 부담', { scope: '상고심 비용' })];
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages: [legacy], applicationCosts: [] };
  const restored = restoreLitigationCase(JSON.parse(JSON.stringify(data)));
  assert(restored);
  assert.equal(restored.stages[0].cassationValues, undefined);
  const reviewed = reviewCosts(restored.stages, parties);
  assert.deepEqual(reviewed.errors, []);
  assert.equal(reviewed.expenses[0].feeBasis, 88000000n);
  assert.equal(stageEffectiveValue(legacy), 33000000n);
  assert.equal(counterEffectiveValue(legacy), 88000000n);
  const s = { ...legacy, counter: '', cassationValues: { main: { appellantSide: '양측',
    plaintiff: { partyIds: ['a'], amount: '6000000' }, defendant: { partyIds: ['b'], amount: '10000000' },
  } } };
  assert.deepEqual(appealValueIssues(s, parties), []);
  assert.equal(stageEffectiveValue(s), 16000000n);
  assert.equal(counterEffectiveValue(s), null);
});

test('반소 확장 인지대 전용 주문은 항소장 인지대와 확정신청비용에 섞이지 않고 저장·복원된다', () => {
  const { restoreLitigationCase } = load('src/app/litigation-costs/caseMigration.ts');
  const { expansionStampEstimate } = load('src/app/litigation-costs/stampCosts.ts');
  const { CostStatementModal } = load('src/app/litigation-costs/CostStatementModal.tsx');
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const s = appeal();
  s.appealValues.main = { appellantSide: '없음', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: [], amount: '' } };
  s.appealValues.counter = { appellantSide: '피고', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: ['a'], amount: '626196802' } };
  const expansion = { id: 'extension', claim: '반소', partyId: 'b', before: '626196802', after: '3519345199' };
  s.claimExpansions = [expansion];
  const estimate = expansionStampEstimate(expansion);
  assert.equal(estimate.beforeFee.amount, 3839600n);
  assert.equal(estimate.afterFee.amount, 19309000n);
  assert.equal(estimate.paper, 15469400n);
  assert.equal(estimate.electronicAmount, 13922400n);
  assert.deepEqual(expansionStampEstimate({ ...expansion, stampCredit: '0' }), estimate);
  assert.equal(expansionStampEstimate({ ...expansion, before: '0' }).paper, 19309000n);
  assert.equal(expansionStampEstimate({ ...expansion, after: expansion.before }), null);
  s.costs = [cost('appeal-stamp', 'a', '인지대', 100, { claim: '공통', stampEntry: 'appeal-total' }),
    cost('extension-stamp', 'b', '인지대', 13922000, { claim: '반소', stampEntry: 'expansion', expansionId: expansion.id })];
  s.rules = [rule('appeal-rule', '반소', '2측 전부 부담', { appealPart: '피고' })];
  const pending = reviewCosts([s], parties);
  assert.match(pending.errors.join(' '), /인지대 \(반소 청구확장\).*부담 관계/);
  assert.deepEqual(pending.expenses.map(expense => expense.cost.id), ['appeal-stamp']);
  const statement = () => renderToStaticMarkup(createElement(CostStatementModal, {
    parties, stages: [s], applicationCosts: [], label: party => party.name, onClose: () => {},
  }));
  assert.match(statement(), /title="비용과 부담 주문의 입력을 완료하세요\."/);

  s.rules.push(rule('extension-rule', '반소', '1측 전부 부담', { scope: '선택 비용', targetStageIds: [s.id], targetCostIds: ['extension-stamp'] }));
  assert.deepEqual(conflictingOrderPairs(s, s.rules[1]), []);
  const result = calculateLitigationCosts(parties, [s], [cost('application', 'a', '인지대', 30)]);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.main.lines.map(line => [line.costId, line.owner, line.debtor, money(line.amount)]), [
    ['appeal-stamp', 'a', 'b', '100원'], ['extension-stamp', 'b', 'a', '13,922,000원'],
  ]);
  assert.equal(money(result.application.lines[0].amount), '30원');
  assert.equal(result.stageResults[0].counterValue, 626196802n);
  const printed = statement();
  assert.match(printed, /인지대 \(반소 청구확장\)/);
  assert.match(printed, /제2심 소가/);
  assert.match(printed, /반소 청구확장/);
  assert.match(printed, /13,922,000/);
  assert.doesNotMatch(printed, /title="비용과 부담 주문의 입력을 완료하세요\."/);
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages: [s], applicationCosts: [] };
  const restored = restoreLitigationCase(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(restored.stages[0].claimExpansions, s.claimExpansions);
  assert.equal(restored.stages[0].costs[1].paid, '13922000');
  s.costs.push({ ...s.costs[1], id: 'duplicate-payment' });
  assert.equal(validateLitigationCostCaseData(data), false);
  s.costs.pop();
  expansion.partyId = 'a';
  assert.equal(validateLitigationCostCaseData(data), false);
});

test('본소·반소 확장 후 보수 한도와 공통보수 안분은 근거를 각각 확인한다', () => {
  const s = appeal();
  s.claimExpansions = [
    { id: 'main-extension', claim: '본소', partyId: 'a', before: '20000000', after: '70000000', stampCredit: '' },
    { id: 'counter-extension', claim: '반소', partyId: 'b', before: '25000000', after: '80000000', stampCredit: '' },
  ];
  s.rules = [rule('main', '본소', '2측 전부 부담'), rule('counter', '반소', '각자 부담')];
  const fee = cost('fee', 'a', '변호사보수', 6000);
  s.costs = [fee];
  assert.equal(resolveFeeBasisValue(fee, s), 150000000n);
  assert.equal(resolveFeeBasisValue({ ...fee, claim: '반소' }, s), 80000000n);
  assert.equal(resolveFeeBasisValue({ ...fee, claim: '반소', appealPart: '피고' }, s), 10000000n);
  assert.match(reviewCosts([s], parties).errors.join(' '), /공통비용의 본소·반소 소가 비율/);
  fee.expansionAllocationValues = { main: '1', counter: '2' };
  assert.deepEqual(reviewCosts([s], parties).lines.map(line => money(line.amount)), ['2,000원', '0원']);
  assert.equal(calculateLitigationCosts(parties, [s], []).main.expenses[0].feeBasis, 150000000n);
  s.counterFeeMode = '흡수';
  assert.equal(resolveFeeBasisValue(fee, s), 80000000n);
  fee.expansionFeeValues = { counter: '81000000' };
  assert.equal(resolveFeeBasisValue(fee, s), 81000000n, '기존 자료의 보수별 지정 금액은 보존');
  assert.equal(stageEffectiveValue(s), 20000000n);
  assert.equal(counterEffectiveValue(s), 25000000n);
});

test('반소 불복 부분마다 다른 주문을 적용하고 공통비용은 입력한 소가 비율로 배분', () => {
  const s = appeal();
  s.costs = [cost('delivery', 'a', '송달료', 100, { claim: '반소', appealSplit: '소가 비율' })];
  s.rules = [
    rule('main', '본소', '각자 부담'),
    rule('plaintiff', '반소', '2측 전부 부담', { appealPart: '원고' }),
    rule('defendant', '반소', '1측 전부 부담', { appealPart: '피고' }),
  ];
  assert.deepEqual(conflictingOrderPairs(s, s.rules[1]), []);
  assert.deepEqual(conflictingOrderPairs(s, s.rules[2]), []);
  const summary = summarizeOrders([s], parties);
  assert.deepEqual(summary.issues, []);
  assert.deepEqual(summary.rows.filter(row => row.claim === '반소').map(row => row.appealPart), ['원고', '피고']);
  assert.match(describeOrder(s.rules[1], parties, party => party.name), /반소 · 원고 불복분/);
  const result = reviewCosts([s], parties);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.lines.filter(line => line.amount.n > 0n).map(line => [line.kind, money(line.amount)]),
    [['송달료 · 반소 원고 불복분', '60원']]);
  delete s.costs[0].appealSplit;
  assert.match(reviewCosts([s], parties).errors.join(' '), /공통비용 배분 기준/);
  s.costs[0].appealPart = '피고';
  assert.equal(reviewCosts([s], parties).lines.every(line => line.amount.n === 0n), true);
});

test('불복분 누락·비참여자·잘못된 원고 측은 계산 결과와 인쇄를 위한 오류로 남긴다', () => {
  const s = appeal();
  s.appealValues.counter.plaintiff.amount = '';
  s.appealValues.main.plaintiff.partyIds = ['b'];
  s.costs = [cost('fee', 'a', '변호사보수', 10000000)];
  s.rules = [rule('all', '본소와 반소', '2측 전부 부담')];
  assert.match(appealValueIssues(s, parties).join(' '), /본소 원고 항소인의 참여·지위/);
  assert.match(appealValueIssues(s, parties).join(' '), /반소 원고 불복 금액/);
  assert(reviewCosts([s], parties).errors.length > 0);
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages: [s], applicationCosts: [] };
  assert.equal(validateLitigationCostCaseData(data), true, '작성 중 자료는 저장할 수 있다');
  s.appealValues.counter.defendant.amount = '10원';
  assert.equal(validateLitigationCostCaseData(data), false, '숫자가 아닌 금액은 저장하지 않는다');
  delete s.appealValues;
  s.rules[0].claim = '반소';
  s.rules[0].appealPart = '원고';
  assert.match(reviewCosts([s], parties).errors.join(' '), /불복 부분별 부담 주문/);
});

test('본소와 반소에 모두 항소한 당사자의 인지대는 청구를 직접 선택해야 한다', () => {
  const s = appeal();
  const stamp = cost('stamp', 'a', '인지대', 100);
  s.costs = [stamp];
  s.rules = [rule('all', '본소와 반소', '2측 전부 부담')];
  assert.equal(inferredCostClaim(stamp, s, parties), undefined);
  assert.match(reviewCosts([s], parties).errors.join(' '), /청구별 인지대 내역으로 지정/);
  stamp.claim = '반소';
  assert.equal(inferredCostClaim(stamp, s, parties), '반소');
  assert.deepEqual(reviewCosts([s], parties).errors, []);
  const counterPlaintiffStamp = cost('other', 'b', '인지대', 100);
  assert.equal(inferredCostClaim(counterPlaintiffStamp, s, parties), '반소');
});

test('항소심 반소 부분별 소송총비용 주문은 1심 비용에도 입력한 배분 기준으로 적용된다', () => {
  const first = { id: 'first', level: '1심', number: '', value: '100000000', counter: '반소', counterValue: '50000000',
    mainValueTarget: '신청인측', counterFeeMode: '합산', members: { a: {}, b: {} },
    costs: [cost('first-delivery', 'a', '송달료', 100, { claim: '반소', appealSplit: '소가 비율' })],
    rules: [rule('first-counter', '반소', '2측 전부 부담', { scope: '1심 비용' })] };
  const second = appeal();
  second.rules = [
    rule('counter-plaintiff', '반소', '2측 전부 부담', { appealPart: '원고', scope: '소송총비용' }),
    rule('counter-defendant', '반소', '1측 전부 부담', { appealPart: '피고', scope: '소송총비용' }),
  ];
  const result = reviewCosts([first, second], parties);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.lines.filter(line => line.amount.n > 0n).map(line => [line.order, money(line.amount)]),
    [['항소심 · 소송총비용 · 반소 원고 불복분', '60원']]);
});

test('반소 항소 인지대는 귀속 당사자의 불복 부분으로 자동 연결하고 해당 주문만 적용한다', () => {
  const s = appeal();
  s.costs = [cost('plaintiff-stamp', 'b', '인지대', 100), cost('defendant-stamp', 'a', '인지대', 200, { claim: '반소' })];
  s.rules = [
    rule('plaintiff', '반소', '1측 전부 부담', { appealPart: '원고' }),
    rule('defendant', '반소', '2측 전부 부담', { appealPart: '피고' }),
  ];
  assert.deepEqual(s.costs.map(c => inferredCostAppealPart(c, s)), ['원고', '피고']);
  const result = reviewCosts([s], parties);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.lines.map(line => [line.owner, line.kind, money(line.amount)]), [
    ['b', '인지대 · 반소 원고 불복분', '100원'],
    ['a', '인지대 · 반소 피고 불복분', '200원'],
  ]);
  assert(s.costs.every(c => c.appealPart === undefined), '자동 결과를 저장값에 고정하지 않는다');
});

test('인지대 불복분 직접 지정과 저장된 공통비용 배분은 자동 연결보다 우선한다', () => {
  const s = appeal();
  const stamp = cost('stamp', 'b', '인지대', 100, { claim: '반소' });
  s.costs = [stamp];
  s.rules = [
    rule('plaintiff', '반소', '1측 전부 부담', { appealPart: '원고' }),
    rule('defendant', '반소', '2측 전부 부담', { appealPart: '피고' }),
  ];
  stamp.appealPart = '피고';
  assert.equal(inferredCostAppealPart(stamp, s), '피고');
  assert.deepEqual(reviewCosts([s], parties).lines.map(line => money(line.amount)), ['0원']);
  stamp.appealPart = '공통';
  assert.equal(inferredCostAppealPart(stamp, s), '공통');
  assert.match(reviewCosts([s], parties).errors.join(' '), /공통비용 배분 기준/);
  stamp.appealSplit = '균분';
  delete stamp.appealPart;
  assert.equal(inferredCostAppealPart(stamp, s), undefined, '기존 공통비용 설정을 유지');
  const savedResult = reviewCosts([s], parties);
  assert.deepEqual(savedResult.errors, []);
  assert.deepEqual(savedResult.lines.map(line => money(line.amount)), ['50원', '0원']);
  delete stamp.appealSplit;
  assert.equal(inferredCostAppealPart(stamp, s), '원고', '설정 해제 시 자동 연결 복귀');
});

test('불복분 자동 연결은 당해 항소심 인지대에 한정하고 혼합·누락 당사자는 추정하지 않는다', () => {
  const s = appeal();
  const stamp = cost('stamp', 'b', '인지대', 100);
  assert.equal(inferredCostAppealPart({ ...stamp, kind: '변호사보수' }, s), undefined);
  assert.equal(inferredCostAppealPart({ ...stamp, kind: '송달료' }, s), undefined);
  assert.equal(inferredCostAppealPart(stamp, { ...s, level: '1심' }), undefined);
  assert.equal(inferredCostAppealPart(stamp, { ...s, level: '상고심' }), undefined);
  assert.equal(inferredCostAppealPart(stamp, { ...s, appealValues: undefined }), undefined);
  assert.equal(inferredCostAppealPart({ ...stamp, payer: '' }, s), undefined);
  assert.equal(inferredCostAppealPart({ ...stamp, payer: 'unknown' }, s), undefined);
  assert.equal(inferredCostAppealPart({ ...stamp, shared: true, ids: ['a', 'b'] }, s), undefined);
  s.appealValues.counter.plaintiff.partyIds.push('b2');
  assert.equal(inferredCostAppealPart({ ...stamp, shared: true, ids: ['b', 'b2'] }, s), '원고');
  s.appealValues.counter.defendant.partyIds.push('b');
  assert.equal(inferredCostAppealPart(stamp, s), undefined);
});

test('반소 불복 부분별 주문이 다르면 신청비용 자동 적용을 막고 직접 부담률을 계산한다', () => {
  const s = appeal();
  s.rules = [rule('main', '본소', '2측 전부 부담'),
    rule('plaintiff', '반소', '2측 전부 부담', { appealPart: '원고' }),
    rule('defendant', '반소', '1측 전부 부담', { appealPart: '피고' })];
  const application = cost('application', 'a', '송달료', 100, {
    application: { opponentIds: ['b'], rates: { a: { b: { n: '1', d: '2' } } } },
  });
  assert.match(reviewAutomaticApplicationCosts([application], parties, [s]).errors.join(' '), /부담률을 직접 입력/);
  application.application.useManualAllocation = true;
  const manual = reviewAutomaticApplicationCosts([application], parties, [s]);
  assert.deepEqual(manual.errors, []);
  assert.equal(money(manual.lines[0].amount), '50원');
  assert.equal(calculateLitigationCosts(parties, [s], [application]).applicationTotal, 100n);
  s.rules[2].mode = '2측 전부 부담';
  application.application.useManualAllocation = false;
  const sameRate = reviewAutomaticApplicationCosts([application], parties, [s]);
  assert.deepEqual(sameRate.errors, []);
  assert.equal(money(sameRate.lines[0].amount), '100원');
  application.application.useManualAllocation = true;
  const mixed = reviewAutomaticApplicationCosts([application, cost('automatic', 'a', '인지대', 100)], parties, [s]);
  assert.deepEqual(mixed.errors, []);
  assert.deepEqual(mixed.lines.map(line => money(line.amount)), ['100원', '50원']);
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages: [s], applicationCosts: [application] };
  assert.equal(validateLitigationCostCaseData(data), true);
  application.application.useManualAllocation = 'yes';
  assert.equal(validateLitigationCostCaseData(data), false);
});
