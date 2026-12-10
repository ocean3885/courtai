const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
const { money } = load('src/app/litigation-costs/costReview.ts');
const { changeAppealValues } = load('src/app/litigation-costs/caseCommands.ts');
const { syncTotalStampOwners } = load('src/app/litigation-costs/stampCosts.ts');
const { convertTotalStampCosts } = load('src/app/litigation-costs/totalStampConversion.ts');
const { validateLitigationCostCaseData } = load('src/lib/litigation-cost-validation.ts');
const { restoreLitigationCase } = load('src/app/litigation-costs/caseMigration.ts');
const parties = ['a', 'a2', 'b', 'b2'].map((id, i) => ({ id, name: id, group: i < 2 ? '신청인' : '피신청인' }));
const stamp = extra => ({ id: 'total', payer: 'a', ids: ['a', 'a2'], shared: true, side: '신청인측', kind: '인지대',
  claim: '공통', stampEntry: 'appeal-total', method: '안분', paid: '1000', refund: '0', title: '', evidence: '', ...extra });
function fixture() {
  return { id: 'appeal', level: '항소심', number: '', mainValueTarget: '신청인측', counter: '반소', value: '1600', counterValue: '3400',
    useIndividualValues: true, useCounterIndividualValues: true, counterFeeMode: '합산',
    members: { a: { value: '100', counterValue: '300' }, a2: { value: '300', counterValue: '100' },
      b: { value: '200', counterValue: '200' }, b2: { value: '200', counterValue: '200' } },
    appealValues: { main: { plaintiff: { partyIds: ['a', 'a2'], amount: '600' }, defendant: { partyIds: ['b'], amount: '1000' } },
      counter: { plaintiff: { partyIds: ['b'], amount: '3000' }, defendant: { partyIds: ['a'], amount: '400' } } },
    rules: ['본소', '반소'].map(claim => ({ id: claim, claim, left: ['a', 'a2'], right: ['b', 'b2'],
      mode: '2측 전부 부담', scope: '항소심 비용', leftMethod: '균분', rightMethod: '균분' })), costs: [stamp()] };
}
const calculate = s => calculateLitigationCosts(parties, Array.isArray(s) ? s : [s], []);
const owners = result => [...result.main.ownerTotals].map(([id, value]) => [id, money(value)]);
const settlements = result => result.settlements.map(row => [row.a.id, row.b.id, money(row.forward), money(row.reverse), money(row.payable)]);

test('합계 인지대는 해당 측 불복금액 비율로 배분하고 반소에 항소하지 않은 신청인에게 반소 비용을 귀속시키지 않는다', () => {
  const s = fixture(), r = calculate(s);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(owners(r), [['a', '550원'], ['a2', '450원']]);
  assert(r.main.lines.filter(line => line.kind.includes('반소')).every(line => line.owner === 'a'));
  assert.equal(r.totals.applicant, 1000n);
  const split = structuredClone(s);
  split.costs = [
    stamp({ id: 'main', claim: '본소', stampEntry: 'appeal', paid: '600' }),
    stamp({ id: 'counter', claim: '반소', stampEntry: 'appeal', appealPart: '피고', paid: '400', ids: ['a'], shared: false }),
  ];
  assert.deepEqual(calculate(split).errors, []);
  assert.deepEqual(settlements(r), settlements(calculate(split)));
  s.appealValues.counter.plaintiff.amount = '9000';
  assert.deepEqual(owners(calculate(s)), owners(r), '상대방 불복금액으로 자기 측 인지대를 배분하면 안 된다');
});

test('같은 당사자가 본소·반소 모두 항소해도 청구별 소가 비율과 서로 다른 부담 주문을 각각 적용한다', () => {
  const s = fixture();
  s.appealValues.counter.defendant = { partyIds: ['a', 'a2'], amount: '600' };
  s.rules[1] = { ...s.rules[1], mode: '1측 전부 부담', appealPart: '피고' };
  const r = calculate(s);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(owners(r), [['a', '500원'], ['a2', '500원']]);
  assert(r.main.lines.filter(line => line.kind.includes('반소')).every(line => line.amount.n === 0n));
  assert.deepEqual(r.main.lines.filter(line => line.kind.includes('본소')).map(line => money(line.amount)),
    ['125/2원', '125/2원', '375/2원', '375/2원']);
});

test('실지출 배분액을 직접 입력하면 환급·검토 인정액을 같은 비율로 배분하고 합계 불일치는 차단한다', () => {
  const s = fixture();
  s.costs[0] = stamp({ refund: '200', recognized: '400', stampAllocation: { amounts: { main: '600', counter: '200' } } });
  let r = calculate(s);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(owners(r), [['a', '175원'], ['a2', '225원']]);
  assert.equal(r.totals.applicant, 400n);
  s.costs[0].stampAllocation.amounts.main = '601';
  r = calculate(s);
  assert.match(r.errors.join(' '), /배분액 합계/);
  assert.deepEqual(r.main.lines, []);
  s.costs[0].stampAllocation.amounts = { main: '0', counter: '800' };
  s.appealValues.counter.defendant = { partyIds: [], amount: '' };
  Object.assign(s, changeAppealValues(s, s.appealValues, parties));
  assert.match(calculate(s).errors.join(' '), /항소하지 않은 청구/);
});

test('청구별 당사자 안분 소가는 직접 수정할 수 있고 누락된 값은 추정하지 않는다', () => {
  const s = fixture();
  s.useIndividualValues = false;
  assert.match(calculate(s).errors.join(' '), /본소.*안분 소가/);
  s.costs[0].stampAllocation = { partyValues: { main: { a: '300', a2: '100' } } };
  assert.deepEqual(calculate(s).errors, []);
  assert.deepEqual(owners(calculate(s)), [['a', '850원'], ['a2', '150원']]);
  s.costs[0].stampAllocation.partyValues.main.a = '';
  assert.match(calculate(s).errors.join(' '), /안분 소가/);
});

test('항소인 추가·제외는 합계 인지대 귀속만 동기화하고 실제 납부액과 다른 비목·기존 인지대는 보존한다', () => {
  const s = fixture();
  s.costs[0] = stamp({ ids: ['a'], shared: false });
  s.appealValues.main.plaintiff.partyIds = ['a'];
  const legacy = { ...stamp(), id: 'legacy', stampEntry: 'appeal', claim: '본소' };
  s.costs.push(legacy, { ...stamp(), id: 'delivery', kind: '송달료', stampEntry: undefined, claim: '공통' });
  const original = structuredClone(s.costs.slice(1));
  const changed = structuredClone(s.appealValues);
  changed.main.plaintiff.partyIds.push('a2'); changed.main.plaintiff.amount = '900';
  Object.assign(s, changeAppealValues(s, changed, parties));
  assert.deepEqual(s.costs[0].ids, ['a', 'a2']);
  assert.equal(s.costs[0].shared, true);
  assert.equal(s.costs[0].paid, '1000');
  assert.deepEqual(s.costs.slice(1), original);
  changed.main.plaintiff.partyIds = ['a2']; changed.counter.defendant = { partyIds: [], amount: '' };
  Object.assign(s, changeAppealValues(s, changed, parties));
  assert.deepEqual(s.costs[0].ids, ['a2']);
  assert.equal(s.costs[0].shared, false);
  changed.main.plaintiff = { partyIds: [], amount: '' };
  Object.assign(s, changeAppealValues(s, changed, parties));
  assert.deepEqual(s.costs[0].ids, []);
  assert.equal(s.costs[0].paid, '1000');
  assert.match(calculate(s).errors.join(' '), /항소범위|귀속 당사자/);
});

test('합계 인지대의 저장·복원과 상세입력 해제 후 수동 계산을 지원한다', () => {
  const s = fixture();
  s.costs[0].stampAllocation = { partyValues: { main: { a: '100', a2: '300' } }, amounts: { main: '600', counter: '400' } };
  const data = { schemaVersion: 1, court: '', caseNumber: '', applicationDate: '', parties, stages: [s], applicationCosts: [] };
  assert.equal(validateLitigationCostCaseData(data), true);
  const restored = restoreLitigationCase(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(calculate(restored.stages).main, calculate(s).main);
  const invalid = structuredClone(data);
  invalid.stages[0].costs[0].stampAllocation.partyValues.main.a = '-1';
  assert.equal(validateLitigationCostCaseData(invalid), false);
  delete s.appealValues;
  assert.deepEqual(calculate(s).errors, []);
  s.level = '1심';
  assert.match(calculate(s).errors.join(' '), /항소심에만/);
});

test('기존 청구별 인지대의 합계 전환은 금액·증빙·당사자별 결과가 정확히 보존될 때만 제공한다', () => {
  const s = fixture();
  s.costs = [stamp({ id: 'main', stampEntry: 'appeal', claim: '본소', paid: '600', evidence: '본소 영수증' }),
    stamp({ id: 'counter', stampEntry: 'appeal', claim: '반소', appealPart: '피고', paid: '400', shared: false, ids: ['a'], evidence: '반소 영수증' })];
  const original = structuredClone(s.costs), before = calculate(s);
  const conversion = convertTotalStampCosts(s.costs, s, [s], parties, '신청인측');
  assert(conversion.cost);
  assert.deepEqual(s.costs, original);
  s.costs = [conversion.cost];
  const after = calculate(s);
  assert.deepEqual(after.errors, []);
  assert.deepEqual(settlements(after), settlements(before));
  assert.deepEqual(owners(after), owners(before));
  assert.equal(after.totals.applicant, before.totals.applicant);
  assert.equal(conversion.cost.evidence, '본소 영수증 / 반소 영수증');
  s.costs = [...original, { ...original[0], id: 'extra' }];
  assert.equal(convertTotalStampCosts(s.costs, s, [s], parties, '신청인측').cost, undefined);
});

test('합계 인지대도 소송총비용 주문·관계별 소가·상계·최종 절사 계산을 유지한다', () => {
  const s = fixture();
  s.costs[0].paid = '1001';
  s.costs[0].opponentMethod = '안분';
  s.useClaimRelations = true;
  s.claimRelations = [
    { id: 'm1', plaintiffId: 'a', defendantIds: ['b'], amount: '25' },
    { id: 'm2', plaintiffId: 'a', defendantIds: ['b2'], amount: '75' },
    { id: 'm3', plaintiffId: 'a2', defendantIds: ['b'], amount: '225' },
    { id: 'm4', plaintiffId: 'a2', defendantIds: ['b2'], amount: '75' },
  ];
  s.useCounterClaimRelations = true;
  s.counterClaimRelations = [
    { id: 'c1', plaintiffId: 'b', defendantIds: ['a'], amount: '200' },
    { id: 'c2', plaintiffId: 'b2', defendantIds: ['a'], amount: '100' },
    { id: 'c3', plaintiffId: 'b', defendantIds: ['a2'], amount: '100' },
  ];
  const later = { ...structuredClone(s), id: 'supreme', level: '상고심', appealValues: undefined, costs: [],
    rules: s.rules.map(rule => ({ ...rule, id: 'later-' + rule.id, mode: '비율로 분담', n: '1', d: '3', scope: '소송총비용' })) };
  const total = calculate([s, later]);
  assert.deepEqual(total.errors, []);
  assert(total.main.lines.every(line => line.order.startsWith('상고심')));
  assert(total.settlements.every(row => row.payable.d === 1n));
  const split = structuredClone(s);
  split.costs = [stamp({ id: 'main', stampEntry: 'appeal', claim: '본소', paid: '600', opponentMethod: '안분' }),
    stamp({ id: 'counter', stampEntry: 'appeal', claim: '반소', appealPart: '피고', paid: '400', shared: false, ids: ['a'], opponentMethod: '안분' })];
  s.costs[0].paid = '1000';
  assert.deepEqual(settlements(calculate([s, later])), settlements(calculate([split, later])));
  assert.deepEqual(syncTotalStampOwners(stamp(), s, parties).ids, ['a', 'a2']);
});
