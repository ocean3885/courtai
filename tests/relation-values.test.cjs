const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { reviewCosts, money, resolveFeeBasisValue, claimFeeOwnerAllocation, fraction } = load('src/app/litigation-costs/costReview.ts');
const { claimRelationIssue, claimRelationParties, claimRelationAmounts } = load('src/app/litigation-costs/relationValues.ts');
const { usesClaimRelations } = load('src/app/litigation-costs/caseInput.ts');
const { reviewAutomaticApplicationCosts } = load('src/app/litigation-costs/applicationCosts.ts');
const parties = ['a', 'a2', 'b', 'c'].map((id, i) => ({ id, name: id, group: i < 2 ? '신청인' : '피신청인' }));
const expense = (payer, paid) => ({ id: payer, payer, ids: [payer], kind: '송달료', paid: String(paid), refund: '0', shared: false, opponentMethod: '안분' });
function fixture() {
  return { id: 'first', level: '1심', value: '6000', mainValueTarget: '신청인측', useClaimRelations: true,
    claimRelations: [
      { id: '1', plaintiffId: 'a', defendantIds: ['b'], amount: '3000' },
      { id: '2', plaintiffId: 'a', defendantIds: ['c'], amount: '1000' },
      { id: '3', plaintiffId: 'a2', defendantIds: ['b'], amount: '500' },
      { id: '4', plaintiffId: 'a2', defendantIds: ['c'], amount: '1500' },
    ],
    members: { a: {}, a2: {}, b: {}, c: {} },
    costs: [], rules: [{ id: 'r', left: ['a', 'a2'], right: ['b', 'c'], mode: '2측 전부 부담', n: '1', d: '2', scope: '1심 비용', claim: '', leftMethod: '균분', rightMethod: '균분' }],
  };
}
const amounts = r => r.lines.map(l => [l.owner, l.debtor, money(l.amount)]);

test('신청인별로 다른 관계별 소가를 사용하며 판결 부담비율은 배분 후 적용', () => {
  const s = fixture(); s.costs = [expense('a', 100000), expense('a2', 100000)];
  assert.deepEqual(reviewCosts([s], parties).errors, []);
  assert.deepEqual(amounts(reviewCosts([s], parties)), [['a', 'b', '75,000원'], ['a', 'c', '25,000원'], ['a2', 'b', '25,000원'], ['a2', 'c', '75,000원']]);
  s.rules[0].mode = '비율로 분담';
  assert.deepEqual(amounts(reviewCosts([s], parties)), [['a', 'b', '37,500원'], ['a', 'c', '12,500원'], ['a2', 'b', '12,500원'], ['a2', 'c', '37,500원']]);
});

test('피신청인에서 다수 신청인 방향으로도 해당 비용 귀속자의 관계별 금액을 사용', () => {
  const s = fixture(); s.rules[0].mode = '1측 전부 부담';
  s.costs = [expense('b', 70000), expense('c', 50000)];
  assert.deepEqual(amounts(reviewCosts([s], parties)), [['b', 'a', '60,000원'], ['b', 'a2', '10,000원'], ['c', 'a', '20,000원'], ['c', 'a2', '30,000원']]);
});

test('공동 지출을 귀속자에게 나눈 뒤 각 귀속자의 서로 다른 관계별 비율 적용', () => {
  const s = fixture();
  s.costs = [{ ...expense('a', 200000), shared: true, ids: ['a', 'a2'], method: '균분' }];
  assert.deepEqual(amounts(reviewCosts([s], parties)), [['a', 'b', '75,000원'], ['a', 'c', '25,000원'], ['a2', 'b', '25,000원'], ['a2', 'c', '75,000원']]);
});

test('일부 상소에서도 1심 관계별 소가의 분모를 유지하고 해당 상대방의 주문만 교체', () => {
  const first = fixture(); first.costs = [expense('a', 100000)];
  const appeal = { id: 'appeal', level: '항소심', value: '6000', mainValueTarget: '신청인측', members: { a: {}, c: {} },
    rules: [{ ...first.rules[0], id: 'r2', left: ['a'], right: ['c'], mode: '비율로 분담', scope: '소송총비용' }], costs: [] };
  const r = reviewCosts([first, appeal], parties);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(amounts(r), [['a', 'b', '75,000원'], ['a', 'c', '12,500원']]);
});

test('본소·반소 관계별 금액을 별도로 사용하고 입력한 심급 소가 기준 한도와 신청비용 균분은 유지', () => {
  const s = fixture(); s.counter = '1'; s.useCounterClaimRelations = true;
  s.counterClaimRelations = [
    { id: 'cr1', plaintiffId: 'b', defendantIds: ['a'], amount: '1000' },
    { id: 'cr2', plaintiffId: 'c', defendantIds: ['a'], amount: '3000' },
  ];
  s.rules[0].claim = '본소와 반소';
  s.costs = [{ ...expense('a', 100000), claim: '반소' }];
  assert.deepEqual(amounts(reviewCosts([s], parties)), [['a', 'b', '25,000원'], ['a', 'c', '75,000원']]);
  s.counter = '';
  assert.equal(resolveFeeBasisValue({ ...expense('a', 0), kind: '변호사보수' }, s, parties), 6000n);
  const app = reviewAutomaticApplicationCosts([{ ...expense('a', 1200), kind: '인지대' }], parties, [s]);
  assert.deepEqual(app.errors, []);
  assert(app.lines.every(l => money(l.amount) === '300원'));
});

test('미입력·빈 금액·새 상대방 누락은 차단하고 명시적 0원은 구분', () => {
  const s = fixture(); s.costs = [expense('a', 100000)];
  s.claimRelations[1].amount = '';
  assert.match(claimRelationIssue(s, parties, '본소'), /확인하세요/);
  assert.match(reviewCosts([s], parties).errors[0], /확인하세요/);
  s.claimRelations[1].amount = '0';
  assert.deepEqual(amounts(reviewCosts([s], parties)), [['a', 'b', '100,000원'], ['a', 'c', '0원']]);
  const extra = { id: 'd', group: '피신청인', name: 'd' }; s.members.d = {}; s.rules[0].right.push('d');
  assert.match(reviewCosts([s], [...parties, extra]).errors[0], /청구 관계와 소가를 입력/);
});

test('매트릭스 해제·균분 선택 시 기존 계산 유지하고 저장 형식 보존', () => {
  const s = fixture();
  s.useClaimRelations = false;
  assert.equal(usesClaimRelations(s, '본소'), false);
  s.useClaimRelations = true;
  assert.deepEqual(claimRelationAmounts(s, parties, 'a', ['b', 'c'], '본소'), [3000n, 1000n]);
  s.costs = [{ ...expense('a', 100000), opponentMethod: '균분' }];
  assert.deepEqual(amounts(reviewCosts([s], parties)), [['a', 'b', '50,000원'], ['a', 'c', '50,000원']]);
  const restored = JSON.parse(JSON.stringify(s));
  assert.deepEqual(amounts(reviewCosts([restored], parties)), amounts(reviewCosts([s], parties)));
  s.useClaimRelations = false;
  assert.equal(usesClaimRelations(s, '본소'), false);
  assert.deepEqual(claimRelationParties(s, parties, '본소').plaintiffs.map(p => p.id), ['a', 'a2']);
});

test('1심 본소 청구 관계를 한번 입력해 양쪽 안분에 사용하고 전체 소가를 독립적으로 유지', () => {
  const s = fixture();
  s.members = { a: {}, a2: {}, b: {}, c: {} };
  s.claimRelations = [
    { id: '1', plaintiffId: 'a', defendantIds: ['b'], amount: '3000' },
    { id: '2', plaintiffId: 'a', defendantIds: ['c'], amount: '1000' },
    { id: '3', plaintiffId: 'a2', defendantIds: ['b'], amount: '500' },
    { id: '4', plaintiffId: 'a2', defendantIds: ['c'], amount: '1500' },
  ];
  s.rules[0].mode = '비율로 분담';
  s.costs = [expense('a', 100000), expense('b', 42000)];
  const { parseLitigationCostCaseData } = load('src/lib/litigation-cost-validation.ts');
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages: [s], applicationCosts: [] };
  const restored = parseLitigationCostCaseData(JSON.parse(JSON.stringify(data)));
  assert(restored);
  assert.deepEqual(restored.stages[0].claimRelations, s.claimRelations);
  const result = reviewCosts(restored.stages, parties);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(amounts(result), [['a', 'b', '37,500원'], ['a', 'c', '12,500원'],
    ['b', 'a', '18,000원'], ['b', 'a2', '3,000원']]);
  assert.equal(resolveFeeBasisValue({ kind: '변호사보수' }, restored.stages[0]), 6000n);
  s.claimRelations[0].defendantIds = ['unknown'];
  assert.equal(parseLitigationCostCaseData(data), null);
});

test('공통 청구는 역방향에서 한 번만 읽고 여러 피고의 몫을 임의로 정하지 않는다', () => {
  const s = fixture();
  s.claimRelations = [
    { id: '1', plaintiffId: 'a', defendantIds: ['b', 'c'], amount: '3000' },
    { id: '2', plaintiffId: 'a2', defendantIds: ['b'], amount: '1000' },
  ];
  s.costs = [expense('a', 100000)];
  assert.match(reviewCosts([s], parties).errors[0], /공통 청구/);
  s.costs[0].opponentMethod = '균분';
  assert.deepEqual(amounts(reviewCosts([s], parties)), [['a', 'b', '50,000원'], ['a', 'c', '50,000원']]);
  s.rules[0].mode = '1측 전부 부담';
  s.costs = [expense('b', 40000)];
  assert.deepEqual(amounts(reviewCosts([s], parties)), [['b', 'a', '30,000원'], ['b', 'a2', '10,000원']]);
  s.costs = [expense('c', 40000)];
  assert.match(reviewCosts([s], parties).errors[0], /청구 관계와 소가를 입력/);
  s.rules[0].left = ['a'];
  assert.deepEqual(amounts(reviewCosts([s], parties)), [['c', 'a', '40,000원']]);
});

test('공동 지출의 직접 귀속 비율과 상대방 안분을 별도로 적용', () => {
  const s = fixture();
  s.claimRelations = [];
  s.costs = [{ ...expense('a', 40000), shared: true, ids: ['a', 'a2'],
    method: '직접 비율', ownerWeights: { a: '3', a2: '1' }, opponentMethod: '균분' }];
  const result = reviewCosts([s], parties);
  assert.deepEqual(result.errors, []);
  assert.equal(money(result.ownerTotals.get('a')), '30,000원');
  assert.equal(money(result.ownerTotals.get('a2')), '10,000원');
  assert.deepEqual(amounts(result), [['a', 'b', '15,000원'], ['a', 'c', '15,000원'],
    ['a2', 'b', '5,000원'], ['a2', 'c', '5,000원']]);
});

test('공동 변호사보수 원고별 소가는 공통 청구를 한 번 합산하고 미입력과 0원을 구별한다', () => {
  const s = fixture();
  s.mainValueTarget = '피신청인측';
  s.claimRelations = [
    { plaintiffId: 'b', defendantIds: ['a', 'a2'], amount: '3000' },
    { plaintiffId: 'b', defendantIds: ['a'], amount: '1000' },
    { plaintiffId: 'c', defendantIds: ['a2'], amount: '0' },
  ];
  const owners = ['c', 'b'];
  assert.deepEqual(claimFeeOwnerAllocation(s, parties, owners), { total: 4000n, rows: [
    { id: 'c', value: 0n, share: fraction(0n) }, { id: 'b', value: 4000n, share: fraction(1n) },
  ] });
  s.claimRelations.pop();
  assert.throws(() => claimFeeOwnerAllocation(s, parties, owners), /선택한 귀속자의 본소 청구 관계별 소가를 입력/);
  s.claimRelations.push({ plaintiffId: 'c', defendantIds: ['a2'], amount: '0' });
  s.claimRelations.forEach(row => { row.amount = '0'; });
  assert.throws(() => claimFeeOwnerAllocation(s, parties, owners), /소가 합계가 0원/);
});

test('공동 원고·공동 피고 청구와 지출자별 상대방 범위가 저장 후에도 유지된다', () => {
  const s = fixture();
  s.allocateToClaimOpponents = true;
  s.claimRelations = [
    { id: 'joint', plaintiffId: 'a', additionalPlaintiffIds: ['a2'], defendantIds: ['b'], amount: '3000' },
    { id: 'separate', plaintiffId: 'a2', defendantIds: ['c'], amount: '2000' },
  ];
  s.costs = [{ ...expense('a', 100000), ids: ['a', 'a2'], shared: true, method: '균분' }];
  const parse = load('src/lib/litigation-cost-validation.ts').parseLitigationCostCaseData;
  const saved = parse(JSON.parse(JSON.stringify({ court: '', caseNumber: '', applicationDate: '', parties, stages: [s], applicationCosts: [] })));
  assert(saved);
  const r = reviewCosts(saved.stages, parties);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(amounts(r), [['a', 'b', '50,000원'], ['a2', 'b', '30,000원'], ['a2', 'c', '20,000원']]);
  s.rules[0].mode = '1측 전부 부담';
  s.costs = [expense('b', 3000)];
  assert.match(reviewCosts([s], parties).errors[0], /공통 청구/);
  s.costs[0].opponentMethod = '균분';
  assert.deepEqual(amounts(reviewCosts([s], parties)), [['b', 'a', '1,500원'], ['b', 'a2', '1,500원']]);
});
