const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const get = name => load('src/app/litigation-costs/' + name + '.ts');
const example = require('./fixtures/partial-counter.cjs');
const { stageClaimStructure, claimOpponentIds } = get('relationValues');
const { resolveCostContext, resolveRuleRoutes } = get('costReview');
const { orderIssues, splitClaimOrders } = get('burdenOrders');
const { stampScopes } = get('stampCosts');
const { appealValueIssues } = get('appealValues');
const { restoreLitigationCase } = get('caseMigration');
const links = structure => structure.pairs.map(pair => pair.plaintiffId + pair.defendantId).sort();

test('사례 저장·복원 후 심급별 본소 8관계, 일부반소 2관계와 공동청구 소가 보존', () => {
  const { parties, stages, applicationCosts } = restoreLitigationCase(JSON.parse(JSON.stringify(example())));
  for (const stage of stages) {
    const main = stageClaimStructure(stage, parties, '본소');
    const counter = stageClaimStructure(stage, parties, '반소');
    assert.deepEqual(links(main), ['aA','aB','bA','bB','cA','cB','dA','dB']);
    assert.deepEqual(links(counter), ['Aa','Ab']);
    assert.equal(main.groups.reduce((sum, g) => sum + Number(g.amount), 0), 311706817);
    assert.equal(counter.groups.length, 1);
    assert.equal(counter.groups[0].common, true);
    assert.equal(counter.groups[0].amount, '24257250');
    assert.deepEqual(stage.rules.flatMap(rule => orderIssues(stage, rule, parties)), []);
    assert.deepEqual(appealValueIssues(stage, parties), []);
  }
  const summary = get('workspaceTools').workspaceSummary(parties, stages, applicationCosts);
  assert.deepEqual(summary.totals, { applicant: 26400329n, opponent: 12667663n });
  assert.equal(summary.ready, true);
  const result = get('litigationCalculation').calculateLitigationCosts(parties, stages, applicationCosts);
  assert.equal(result.supported, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.settlements.length, 8);
  assert.equal(result.applicationTotal, 27293n);
});

test('공통비용 중 반소 부분과 인지대·부담 주문은 가·나와 A 사이에만 연결', () => {
  const { parties, stages } = example();
  stages.forEach((stage, index) => {
    const contexts = stage.costs.slice(0, 2).flatMap(cost => resolveCostContext(cost, stages, index, parties));
    const routes = claim => contexts.flatMap(({ owner, portions }) => portions
      .filter(p => p.portion.claim === claim).flatMap(p => p.routes.map(r => owner + r.debtor))).sort();
    assert.deepEqual(routes('반소'), ['Aa', 'Ab', 'aA', 'bA']);
    assert.equal(routes('본소').length, 16);
    assert.throws(() => resolveRuleRoutes(stages, index, 'B', undefined, '반소'), /일부반소/);
    const stamps = stampScopes(stage, parties, '피신청인측').filter(s => s.claim === '반소');
    assert.deepEqual(stamps.map(s => s.ownerIds), [['A']]);
    const combined = { ...stages[1].rules[0], left: ['a','b','c','d'], right: ['A','B'] };
    const [main, counter] = splitClaimOrders(stage, combined, 'split');
    assert.equal(main.left.length, 4);
    assert.deepEqual(counter.left, ['a','b']);
    assert.deepEqual(counter.right, ['A']);
    assert.match(orderIssues(stage, { ...combined, claim: '반소' }, parties).join(' '), /일부반소/);
  });
});

test('청구표 없이도 심급별 일부반소와 신규 반소의 범위를 구분하고 빈 선택은 확대하지 않음', () => {
  const { parties, stages: [first, appeal] } = example();
  delete appeal.counterClaimRelations;
  appeal.partialCounter = { counterPlaintiffIds: ['B'], counterDefendantIds: ['d'] };
  assert.deepEqual(links(stageClaimStructure(appeal, parties, '반소')), ['Bd']);
  assert.deepEqual(links(stageClaimStructure(first, parties, '반소')), ['Aa','Ab']);
  assert.match(appealValueIssues(appeal, parties).join(' '), /반소 원고/);
  assert.deepEqual([...claimOpponentIds(appeal, 'A', parties, '반소')], []);
  assert.deepEqual([...claimOpponentIds(appeal, 'B', parties, '반소')], ['d']);
  appeal.partialCounter.counterPlaintiffIds = [];
  assert.deepEqual(links(stageClaimStructure(appeal, parties, '반소')), []);
  delete appeal.partialCounter;
  appeal.appealCounterMode = 'new';
  appeal.appealCounterFiling = { plaintiffIds: ['A'], defendantIds: ['c'], value: '5000', number: '' };
  assert.deepEqual(links(stageClaimStructure(appeal, parties, '반소')), ['Ac']);
  delete appeal.members.c;
  assert.deepEqual(links(stageClaimStructure(appeal, parties, '반소')), []);
});

test('같은 당사자 사이의 개별 청구는 별도 보존하고 참여 범위를 벗어난 청구는 경고', () => {
  const { parties, stages: [stage] } = example();
  stage.counterClaimRelations = ['100','200'].map(amount => ({
    id: amount, plaintiffId: 'A', defendantIds: ['a'], amount,
  }));
  const structure = stageClaimStructure(stage, parties, '반소');
  assert.deepEqual(links(structure), ['Aa']);
  assert.deepEqual(structure.groups.map(row => row.common), [false,false]);
  stage.partialCounter.counterDefendantIds = ['b'];
  assert.match(stageClaimStructure(stage, parties, '반소').issue, /청구 관계/);
});

test('상급심 총비용 주문은 상세 청구표 없이도 각 귀속자의 상대방 전체를 포함해야 함', () => {
  const { stages, parties } = example();
  for (const stage of stages) {
    delete stage.claimRelations;
    delete stage.counterClaimRelations;
  }
  const summary = () => get('burdenOrders').summarizeOrders(stages, parties);
  assert.deepEqual(summary().issues, []);
  assert.equal(summary().rows.filter(r => r.claim === '반소').length, 4);
  stages[1].rules.splice(1, 1);
  assert.match(summary().issues.join(' '), /종전 심급/);
});

const { partialCostAllocation, fraction, add, nothing } = get('costReview');
const sumAmounts = rows => rows.reduce((sum, row) => add(sum, row.amount), nothing);

test('사례 13개 비용의 인정액과 청구별·당사자별·상대방별 배분액이 절사 없이 일치', () => {
  const { parties, stages } = example();
  const expected = [[11759640,7150000,1171600,102600,30956,32331,1200000],
    [11759640,4050000,451200,530050,102682,700000]];
  stages.forEach((stage, index) => stage.costs.forEach((cost, j) => {
    const { expense, rows, pairs, orderIssue } = partialCostAllocation(cost, stages, index, parties);
    assert.equal(orderIssue, '');
    assert.equal(expense.recognized, BigInt(expected[index][j]));
    assert.deepEqual(sumAmounts(rows), fraction(expense.recognized));
    assert.deepEqual(sumAmounts(pairs), fraction(expense.recognized));
    for (const row of rows) {
      const related = pairs.filter(p => p.owner === row.owner && p.claim === row.claim);
      assert.deepEqual(sumAmounts(related), row.amount);
      if (row.claim === '반소') assert.ok(related.every(p => ['Aa','Ab','aA','bA'].includes(p.owner + p.debtor)));
    }
  }));
});

test('사례 9~10쪽 보수 한도·실지급액 적용 후 본소는 청구액 비율, 공동 반소는 가·나 균분', () => {
  const { parties, stages } = example();
  stages.forEach((stage, i) => {
    const [applicant, opponent] = stage.costs;
    applicant.paid = '20000000';
    for (const cost of [applicant, opponent]) {
      const { expense, pairs } = partialCostAllocation(cost, stages, i, parties);
      assert.equal(expense.feeBasis, 335964067n);
      assert.equal(expense.feeLimit, 11759640n);
      const fee = cost === applicant ? 11759640n : BigInt(opponent.paid);
      assert.equal(expense.recognized, fee);
      for (const pair of pairs) {
        const id = cost === applicant ? pair.owner : pair.debtor;
        const basis = pair.claim === '반소' ? 24257250n : BigInt(stage.members[id].value);
        assert.deepEqual(pair.amount, fraction(fee * basis, 335964067n * 2n));
      }
    }
  });
});

test('피신청인 항소 인지대는 그 측 불복금액, 송달료는 균분 후 반소 전액을 A에게 귀속', () => {
  const { parties, stages } = example();
  const stamp = partialCostAllocation(stages[1].costs[3], stages, 1, parties);
  const delivery = partialCostAllocation(stages[1].costs[4], stages, 1, parties);
  const counter = result => result.rows.filter(r => r.claim === '반소');
  assert.deepEqual(counter(stamp).map(r => r.owner), ['A']);
  assert.deepEqual(sumAmounts(counter(stamp)), fraction(530050n * 24257250n, 182579375n));
  assert.deepEqual(stamp.pairs.find(p => p.owner === 'A' && p.debtor === 'a' && p.claim === '본소').amount,
    fraction(530050n * 158322125n * 102385183n, 182579375n * 311706817n * 2n));
  assert.deepEqual(sumAmounts(counter(delivery)), fraction(51341n));
  assert.deepEqual(delivery.rows.find(r => r.owner === 'B').amount, fraction(51341n, 2n));
});

test('직접 비율은 청구별로 다시 정규화하고 주문 미입력 시 귀속액만 표시', () => {
  const { parties, stages } = example();
  const stage = stages[1];
  stage.rules = [];
  const cost = { ...stage.costs[4], method: '직접 비율', ownerWeights: { A: '1', B: '3' } };
  const result = partialCostAllocation(cost, stages, 1, parties);
  assert.ok(result.orderIssue);
  assert.deepEqual(result.pairs, []);
  assert.deepEqual(result.rows.map(r => r.amount), [fraction(51341n,4n), fraction(51341n), fraction(154023n,4n)]);
  stage.partialCounter.counterPlaintiffIds = [];
  assert.throws(() => partialCostAllocation(cost, stages, 1, parties), /반소원고/);
});

test('일부반소 비용 편집기에서 주문 적용 전 귀속액과 상대방별 내역을 확인', () => {
  const { parties, stages } = example();
  const { renderToStaticMarkup } = require('react-dom/server');
  const { createElement } = require('react');
  const html = renderToStaticMarkup(createElement(get('CostEditor').CostEditor, {
    cost: stages[1].costs[4], stage: stages[1], stages, parties, label: p => p.name, update() {},
  }));
  assert.match(html, /부담비율 적용 전 귀속액/);
  assert.match(html, /반소 51,341원/);
  assert.match(html, /반소 · 귀속자 A · 상대방 가/);
  assert.doesNotMatch(html, /반소 · 귀속자 B/);
});

test('반소 불복 당사자가 달라지거나 공통·개별 청구가 혼재해 가중치를 확정할 수 없으면 안내', () => {
  const { parties, stages } = example();
  stages[1].appealValues.counter.plaintiff.partyIds = ['B'];
  assert.throws(() => partialCostAllocation(stages[1].costs[0], stages, 1, parties), /반소 원고/);
  stages[0].counterClaimRelations.push({ id: 'extra', plaintiffId: 'A', defendantIds: ['a'], amount: '1000' });
  assert.throws(() => partialCostAllocation(stages[0].costs[0], stages, 0, parties), /균분 또는 직접 비율/);
});

const calculate = ({ parties, stages, applicationCosts }) =>
  get('litigationCalculation').calculateLitigationCosts(parties, stages, applicationCosts);

test('사례 9~13쪽 신청비용 포함 양방향 10원 미만 절사 후 8개 관계별 상환액', () => {
  const result = calculate(example());
  const expected = {
    Aa: [3399630n, 722600n, 2677030n], Ab: [6004040n, 1239220n, 4764820n],
    Ac: [307700n, 0n, 307700n], Ad: [307700n, 0n, 307700n],
    Ba: [2805280n, 562800n, 2242480n], Bb: [5409690n, 1079420n, 4330270n],
    Bc: [307700n, 0n, 307700n], Bd: [307700n, 0n, 307700n],
  };
  for (const row of result.settlements) {
    const key = row.payer.id + row.receiver.id;
    assert.equal(row.missing, '');
    assert.deepEqual([row.offset.forward.n, row.offset.reverse.n, row.payable.n], expected[key]);
    assert.deepEqual(row.applicationAmount, ['a','b'].includes(row.a.id)
      ? fraction(27293n * 7n, 80n) : fraction(27293n, 8n));
    delete expected[key];
  }
  assert.deepEqual(expected, {});
  assert.equal(result.settlements.reduce((sum, row) => sum + row.payable.n, 0n), 15245400n);
  assert.equal(get('settlementReport').settlementFormula(result.settlements.find(r =>
    r.a.id === 'b' && r.b.id === 'A'), result), '6,004,040 − 1,239,220');
});

test('상계 전 절사로 0원 또는 신청인 지급이 되고 일반 사건은 최종 1원 미만만 절사', () => {
  const { parties, stages } = example();
  const { settleCosts } = get('settlements');
  const amounts = (forward, reverse, app, inputStages) => {
    const line = (owner, debtor, n) => ({ owner, debtor, amount: fraction(n, 10n) });
    const main = { errors: [], ownerTotals: new Map([['a', nothing], ['A', nothing]]),
      lines: [line('a','A',forward), line('A','a',reverse)] };
    const application = { errors: [], lines: [line('a','A',app)] };
    return settleCosts(parties, main, application, inputStages)[0];
  };
  assert.equal(amounts(109n, 199n, 90n, stages).payable.n, 0n);
  assert.equal(amounts(109n, 199n, 91n, stages).payable.n, 10n);
  const reversed = amounts(109n, 201n, 90n, stages);
  assert.equal(reversed.payer.id, 'a');
  assert.equal(reversed.receiver.id, 'A');
  assert.equal(reversed.payable.n, 10n);
  assert.equal(amounts(109n, 201n, 90n, []).payable.n, 0n);
});

test('일부반소 주문 누락·범위 오류·구형 공통 인지대는 상환액 확정을 차단', () => {
  for (const change of [
    stages => stages[1].rules.splice(1, 1),
    stages => stages[1].partialCounter.counterPlaintiffIds.push('a'),
    stages => { delete stages[1].costs[3].stampEntry; },
    stages => { stages[1].rules[0].left = ['a']; },
  ]) {
    const data = example();
    change(data.stages);
    const result = calculate(data);
    assert.ok(result.errors.length);
    assert.deepEqual(result.settlements, []);
  }
});

test('일부반소 상환액과 절사 기준을 화면에 표시하고 입력 오류가 있으면 출력 차단', () => {
  const { renderToStaticMarkup } = require('react-dom/server');
  const { createElement } = require('react');
  const props = { ...example(), label: p => p.name, onClose() {} };
  const html = renderToStaticMarkup(createElement(get('CostReview').CostReview, props));
  assert.match(html, /4,764,820원/);
  assert.match(html, /10원 미만을 버린 뒤 상계/);
  assert.doesNotMatch(html, /최종 지급액에서만/);
  assert.match(html, /📄 소송비용계산서 미리보기/);
  props.stages[1].partialCounter.counterPlaintiffIds = [];
  const blocked = renderToStaticMarkup(createElement(get('CostStatementModal').CostStatementModal, props));
  assert.match(blocked, /일부반소/);
  assert.doesNotMatch(blocked, /cost-statement-printable/);
  assert.throws(() => get('costStatementHwpx').buildCostStatementHwpx(props), /일부반소/);
});

test('지급액과 방향별 합계가 같아도 비용별 산식이 다르면 수령인을 묶지 않는다', () => {
  const result = calculate(example());
  const { buildSettlementReport } = get('settlementReport');
  assert.equal(buildSettlementReport(result).length, 6);
  const line = result.main.lines.find(l => l.owner === 'd' && l.debtor === 'A' && l.expenseName === '송달료');
  // Split 1/4 into two 1/2 factors without changing the amount.
  const first = line.steps[0];
  assert.deepEqual(first.factor, fraction(1n, 4n));
  line.steps.splice(0, 1, { ...first, label: '본소·반소 배분', factor: fraction(1n, 2n) },
    { ...first, factor: fraction(1n, 2n) });
  assert.equal(buildSettlementReport(result).length, 7);
});

test('신청인이 지급할 때 계산서에서 큰 금액인 ②를 먼저 표시한다', () => {
  const data = example();
  data.stages[1].rules[0].mode = '1측 전부 부담';
  const result = calculate(data);
  assert.deepEqual(result.errors, []);
  const row = result.settlements.find(r => r.a.id === 'a' && r.b.id === 'A');
  assert.equal(row.payer.id, 'a');
  const summary = get('statementPresentation').offsetSummary(row);
  assert.ok(summary.startsWith('상계 후 ② − ①'));
  assert.ok(summary.endsWith('= ' + row.payable.n.toLocaleString('ko-KR') + '원'));
});

test('1심 일부반소에서 본소 전부 부담과 반소 절반 부담을 분리하고 불참자는 본소분만 받는다', () => {
  const data = example();
  data.parties = data.parties.filter(p => ['a','b','A'].includes(p.id));
  const stage = data.stages[0];
  stage.members = Object.fromEntries(data.parties.map(p => [p.id, stage.members[p.id]]));
  stage.partialCounter.counterDefendantIds = ['a'];
  stage.useClaimRelations = stage.useCounterClaimRelations = false;
  stage.orderInput = 'entered';
  const rule = data.stages[1].rules[0];
  stage.rules = [
    { ...rule, claim: '본소', scope: '1심 비용', mode: '2측 전부 부담' },
    { ...rule, claim: '반소', scope: '1심 비용', id: 'other', left: ['a'], n: '1', d: '2' },
  ];
  const cost = stage.costs[4];
  stage.costs = [
    { ...cost, ids: ['a','b'], paid: '120', refund: '0', claim: '공통', claimSplit: '균분' },
    { ...cost, id: 'otherCost', payer: 'A', ids: ['A'], shared: false, paid: '40', refund: '0', claim: '반소' },
  ];
  data.stages = [stage];
  data.applicationCosts = [];
  const result = calculate(data);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.settlements.map(row => [row.a.id, row.offset.forward.n, row.offset.reverse.n, row.payable.n]),
    [['a', 60n, 20n, 40n], ['b', 30n, 0n, 30n]]);
  const html = require('react-dom/server').renderToStaticMarkup(require('react').createElement(
    get('CostStatementModal').CostStatementModal, { ...data, label: p => p.name, onClose() {} }));
  assert.match(html, /60원 − 20원 = 40원/);
  assert.match(html, /30원 − 0원 = 30원/);
});

test('일부반소 신청비용의 자동 부담률이 서로 다르면 별도 주문 지정 전까지 정산을 보류한다', () => {
  const data = example();
  const rules = data.stages[1].rules;
  rules[0].claim = '본소';
  rules.push({ ...rules[0], id: 'counterRule', claim: '반소', n: '4' });
  const result = calculate(data);
  assert.match(result.errors.join(' '), /부담비율이 달라/);
  assert.deepEqual(result.settlements, []);
  const references = Object.fromEntries(['a','b','c','d'].map(owner => [owner,
    Object.fromEntries(['A','B'].map(id => [id, { stageId: 's1', ruleId: ['c','d'].includes(owner) ? 'r3' : id === 'A' ? 'r1' : 'r2' }]))]));
  for (const cost of data.applicationCosts) cost.application = { opponentIds: ['A','B'], orderReferences: references };
  const linked = calculate(data);
  assert.deepEqual(linked.errors, []);
  assert.equal(linked.settlements.length, 8);
});

test('청구 관계 한 칸의 오류를 비용별로 중복 안내하지 않고 해당 행을 식별한다', () => {
  const { parties, stages, applicationCosts } = example();
  const summary = () => get('workspaceTools').workspaceSummary(parties, stages, applicationCosts);
  const row = stages[0].claimRelations[0];
  const original = row.amount;
  row.amount = '';
  const { issues, ready } = summary();
  assert.equal(ready, false);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].stageId, stages[0].id);
  assert.deepEqual(issues[0].relation, { claim: '본소', id: row.id, field: 'amount',
    costIds: ['c1', 'c2', 'c3', 'c5', 'c7'] });
  row.amount = original;
  assert.equal(summary().ready, true);
});
