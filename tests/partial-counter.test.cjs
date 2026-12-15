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
  assert.equal(summary.ready, false);
  const result = get('litigationCalculation').calculateLitigationCosts(parties, stages, applicationCosts);
  assert.equal(result.supported, false);
  assert.deepEqual(result.settlements, []);
  assert.match(result.errors.join(' '), /일부반소.*PDF/);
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
