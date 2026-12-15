const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
const { money } = load('src/app/litigation-costs/costReview.ts');
const { bindStampScope, splitStampCost, stampScopes, stampScopeIssue, stampFeeEstimate } = load('src/app/litigation-costs/stampCosts.ts');
const { validateLitigationCostCaseData } = load('src/lib/litigation-cost-validation.ts');

const parties = ['a', 'a2', 'b', 'b2'].map((id, i) => ({ id, name: id, group: i < 2 ? '신청인' : '피신청인' }));
function fixture() {
  const stamp = { id: 'stamp', kind: '인지대', paid: '400', refund: '0', payer: 'a', shared: true,
    ids: ['a', 'a2'], method: '안분', claim: '반소', evidence: '영수증', title: '' };
  return { id: 'first', level: '1심', value: '1000', counter: '반소', counterValue: '1000', mainValueTarget: '신청인측',
    useIndividualValues: true, useCounterIndividualValues: true,
    members: { a: { value: '100', counterValue: '300' }, a2: { value: '300', counterValue: '100' },
      b: { value: '200', counterValue: '200' }, b2: { value: '200', counterValue: '200' } },
    rules: ['본소', '반소'].map(claim => ({ id: claim, claim, left: ['a', 'a2'], right: ['b', 'b2'],
      mode: '2측 전부 부담', scope: '1심 비용', leftMethod: '균분', rightMethod: '균분' })), costs: [stamp] };
}
const calculate = s => calculateLitigationCosts(parties, [s], []);
const snapshot = r => ({
  totals: r.totals,
  owners: [...r.main.ownerTotals].map(([id, amount]) => [id, money(amount)]).sort(),
  pairs: r.settlements.map(row => [row.a.id, row.b.id, money(row.forward), money(row.reverse),
    money(row.applicationAmount), money(row.payable), row.missing]),
});

test('서면 인지액 참고값은 소가 구간, 심급 배율, 최저액과 절사를 적용한다', () => {
  assert.equal(stampFeeEstimate(9_999_999n, '1심').amount, 49_900n);
  assert.equal(stampFeeEstimate(10_000_000n, '1심').amount, 50_000n);
  assert.equal(stampFeeEstimate(100_000_000n, '1심').amount, 455_000n);
  assert.equal(stampFeeEstimate(1_000_000_000n, '1심').amount, 4_055_000n);
  assert.equal(stampFeeEstimate(15_000_000n, '항소심').amount, 108_700n);
  assert.equal(stampFeeEstimate(15_000_000n, '항소심').electronicAmount, 97_800n);
  assert.equal(stampFeeEstimate(15_000_000n, '상고심').amount, 145_000n);
  assert.equal(stampFeeEstimate(150_000n, '항소심').amount, 1_100n);
  const minimum = stampFeeEstimate(100_000n, '항소심');
  assert.equal(minimum.amount, 1_000n);
  assert.equal(minimum.electronicAmount, 900n);
  assert.equal(minimum.adjustment, '최저액 적용');
});

test('다수 당사자 공동 인지대의 청구별 안분·전체 상대방 배분을 기준 결과로 고정', () => {
  const r = calculate(fixture());
  assert.deepEqual(r.errors, []);
  assert.deepEqual([...r.main.ownerTotals].map(([id, amount]) => [id, money(amount)]), [['a', '300원'], ['a2', '100원']]);
  assert.deepEqual(r.main.lines.map(line => [line.owner, line.debtor, money(line.amount)]), [
    ['a', 'b', '150원'], ['a', 'b2', '150원'], ['a2', 'b', '50원'], ['a2', 'b2', '50원'],
  ]);
});

function appealStage() {
  const s = fixture();
  s.level = '항소심';
  s.appealValues = {
    main: { plaintiff: { partyIds: ['a', 'a2'], amount: '1000' }, defendant: { partyIds: [], amount: '' } },
    counter: { plaintiff: { partyIds: ['b'], amount: '2000' }, defendant: { partyIds: ['a', 'a2'], amount: '1000' } },
  };
  s.rules = s.rules.map(rule => ({ ...rule, scope: '항소심 비용' }));
  return s;
}

test('항소·상고 인지액은 같은 측 본소·반소 불복금액을 합산한 소가에 요율과 절사를 한 번 적용한다', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { StampCostSection } = load('src/app/litigation-costs/StampCostSection.tsx');
  const render = (stage, side = '신청인측') => renderToStaticMarkup(React.createElement(StampCostSection, {
    stage, stages: [stage], parties, side, label: p => p.id, onCostsChange() {},
  }));

  for (const [level, key, paper, electronic] of [
    ['항소심', 'appealValues', '108,700원', '97,800원'],
    ['상고심', 'cassationValues', '145,000원', '130,500원'],
  ]) {
    const { appealValues, ...base } = appealStage();
    const s = { ...base, level, counterFeeMode: '합산', costs: [], [key]: appealValues };
    appealValues.main.plaintiff.amount = '8000000';
    appealValues.counter.defendant.amount = '7000000';
    appealValues.counter.plaintiff.amount = '20000000';

    const assertCombined = html => {
      assert.match(html, /합산 소가 · 본소 8,000,000원 \+ 반소 7,000,000원 = <strong>15,000,000원<\/strong>/);
      assert.equal((html.match(/서면 제출 ·/g) || []).length, 1);
      assert.equal((html.match(/전자소송 ·/g) || []).length, 1);
      assert(html.includes(`<strong>${paper}</strong>`));
      assert(html.includes(`<strong>${electronic}</strong>`));
    };
    assertCombined(render(s));
    const opponent = render(s, '피신청인측');
    assert.match(opponent, /반소 원고 불복분/);
    assert.doesNotMatch(opponent, /합산 소가/);

    const absorbed = render({ ...s, counterFeeMode: '흡수' });
    assert.doesNotMatch(absorbed, /합산 소가/);
    assert.equal((absorbed.match(/서면 제출 ·/g) || []).length, 2);

    const manual = { ...s, [key]: undefined };
    assertCombined(render({ ...manual, value: '8000000', counterValue: '7000000' }));
    const mainOnly = render({ ...manual, value: '8000000', counterValue: '0' });
    assert.doesNotMatch(mainOnly, /합산 소가/);
    assert.equal((mainOnly.match(/서면 제출 ·/g) || []).length, 1);
  }
});

test('청구별 입력은 공동귀속·관계별 소가·주문 제한 및 최종 정산 결과를 보존', () => {
  for (const method of ['균분', '안분']) {
    const s = appealStage();
    s.costs[0].method = method;
    s.costs[0].opponentMethod = '안분';
    s.useCounterClaimRelations = true;
    s.counterClaimRelations = [
      { id: 'c1', plaintiffId: 'b', defendantIds: ['a'], amount: '100' },
      { id: 'c2', plaintiffId: 'b2', defendantIds: ['a'], amount: '200' },
      { id: 'c3', plaintiffId: 'b', defendantIds: ['a2'], amount: '25' },
      { id: 'c4', plaintiffId: 'b2', defendantIds: ['a2'], amount: '75' },
    ];
    s.costs[0].counterRuleId = '반소';
    const before = calculate(s);
    const scope = stampScopes(s, parties, '신청인측').find(scope => scope.claim === '반소');
    s.costs = [bindStampScope(s.costs[0], scope)];
    const after = calculate(s);
    assert.deepEqual(before.errors, []);
    assert.deepEqual(after.errors, []);
    assert.deepEqual(snapshot(after), snapshot(before));
    assert.equal(after.main.expenses[0].displayName, '인지대 (반소항소 · 피고 불복분)');
    assert.equal(s.costs[0].counterRuleId, '반소');
  }
});

test('항소인 후보는 해당 심급·측·청구로 제한하고 복수 항소인을 비용으로 복제하지 않는다', () => {
  const s = appealStage();
  const scopes = stampScopes(s, parties, '신청인측');
  assert.deepEqual(scopes.map(scope => [scope.claim, scope.appealPart, scope.ownerIds]),
    [['본소', undefined, ['a', 'a2']], ['반소', '피고', ['a', 'a2']]]);
  assert.deepEqual(stampScopes(s, parties, '피신청인측').map(scope => scope.ownerIds), [['b']]);
  delete s.members.a2;
  assert.deepEqual(stampScopes(s, parties, '신청인측').map(scope => scope.ownerIds), [['a'], ['a']]);
  assert.equal(s.costs.length, 1);
});

test('새 인지대는 항소범위 변경 시 원본을 유지하며 계산·최종 출력용 결과를 차단', () => {
  const s = appealStage();
  s.costs = [bindStampScope({ ...s.costs[0], shared: false, ids: ['a'], payer: 'a' },
    stampScopes(s, parties, '신청인측')[0])];
  const original = structuredClone(s.costs);
  s.appealValues.main.plaintiff = { partyIds: ['a2'], amount: '1000' };
  const result = calculate(s);
  assert.match(result.errors.join(' '), /항소범위 변경/);
  assert.deepEqual(result.main.lines, []);
  assert.deepEqual(s.costs, original);
  s.appealValues = undefined;
  assert.match(stampScopeIssue(s.costs[0], s), /항소범위 변경/);
  const first = fixture();
  first.costs = [bindStampScope({ ...first.costs[0], side: '신청인측' }, stampScopes(first, parties, '신청인측')[0])];
  assert.equal(stampScopeIssue(first.costs[0], first), '');
  first.mainValueTarget = '피신청인측';
  assert.match(stampScopeIssue(first.costs[0], first), /청구 당사자 범위 변경/);
});

test('기존 인지대 분리는 납부·환급·인정액 합계와 공동귀속·증빙·주문 설정을 보존', () => {
  const s = appealStage();
  const original = { ...s.costs[0], claim: '공통', claimSplit: '균분', paid: '500', refund: '100', recognized: '320',
    mainRuleId: '본소', counterRuleId: '반소', opponentMethod: '안분' };
  const scopes = stampScopes(s, parties, '신청인측');
  const entries = scopes.map((scope, i) => ({ id: 'split-' + i, scope, paid: '250', refund: '50', recognized: '160' }));
  const split = splitStampCost(original, entries);
  for (const cost of split) {
    assert.deepEqual(cost.ids, original.ids);
    for (const key of ['shared', 'method', 'evidence', 'mainRuleId', 'counterRuleId', 'opponentMethod'])
      assert.equal(cost[key], original[key], key);
  }
  assert.equal(original.claim, '공통');
  assert.throws(() => splitStampCost(original, [{ ...entries[0], paid: '249' }, entries[1]]), /납부액 합계/);
  assert.throws(() => splitStampCost(original, [{ ...entries[0], refund: '49' }, entries[1]]), /환급액 합계/);
  assert.throws(() => splitStampCost(original, [{ ...entries[0], recognized: '159' }, entries[1]]), /인정액 합계/);
  assert.throws(() => splitStampCost(original, [{ ...entries[0], refund: '251' }, entries[1]]), /환급액이 납부액/);
  assert.throws(() => splitStampCost(original, [{ ...entries[0], recognized: '201' }, entries[1]]), /인정액이 실지출액/);
  assert.throws(() => splitStampCost(original, [{ ...entries[0], scope: { ...scopes[0], ownerIds: ['a'] } }, entries[1]]), /공동지출 당사자/);
  assert.doesNotThrow(() => splitStampCost({ ...original, recognized: '' }, entries));
  assert.doesNotThrow(() => splitStampCost({ ...original, recognized: '0' }, entries.map(entry => ({ ...entry, recognized: '0' }))));
});

test('새 청구별 인지대와 기존 자료는 저장·복원되고 잘못된 범위 표시는 거부', () => {
  const s = appealStage();
  s.costs = [bindStampScope(s.costs[0], stampScopes(s, parties, '신청인측').find(scope => scope.claim === '반소'))];
  const data = { court: '', caseNumber: '', applicationDate: '', parties, stages: [s], applicationCosts: [] };
  assert.equal(validateLitigationCostCaseData(data), true);
  const restored = JSON.parse(JSON.stringify(data));
  assert.deepEqual(snapshot(calculate(restored.stages[0])), snapshot(calculate(s)));
  restored.stages[0].costs[0].stampEntry = 'invalid';
  assert.equal(validateLitigationCostCaseData(restored), false);
  restored.stages[0].costs[0].stampEntry = 'appeal';
  restored.stages[0].costs[0].claim = '공통';
  assert.equal(validateLitigationCostCaseData(restored), false);
  delete restored.stages[0].costs[0].stampEntry;
  assert.equal(validateLitigationCostCaseData(restored), true);
});

test('공동 인지대의 납부·환급·인정액을 같은 귀속으로 나누면 최종 관계별 결과 보존', () => {
  const s = fixture();
  Object.assign(s.costs[0], { claim: '공통', claimSplit: '균분', paid: '500', refund: '100', recognized: '320' });
  const before = calculate(s);
  const original = s.costs[0];
  s.costs = ['본소', '반소'].map(claim => ({ ...original, id: claim, claim, paid: '250', refund: '50', recognized: '160' }));
  const after = calculate(s);
  assert.deepEqual(before.errors, []);
  assert.deepEqual(after.errors, []);
  assert.deepEqual(snapshot(after), snapshot(before));
  assert(s.costs.every(c => c.shared && c.method === '안분' && c.ids.join(',') === 'a,a2'));
});

test('동일 총액이라도 공동 안분을 임의 균분으로 바꾸면 관계별 결과가 달라짐을 검출', () => {
  const s = fixture();
  const before = calculate(s);
  s.costs[0].method = '균분';
  const after = calculate(s);
  assert.deepEqual(after.totals, before.totals);
  assert.notDeepEqual(snapshot(after), snapshot(before));
});

test('항소 인지대는 추가 버튼 없이 빈 입력칸을 표시하고 첫 입력부터 공동 안분 내역으로 저장한다', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { StampCostSection } = load('src/app/litigation-costs/StampCostSection.tsx');
  const { CostEditor } = load('src/app/litigation-costs/CostEditor.tsx');
  const { AppealStampSection } = load('src/app/litigation-costs/AppealStampSection.tsx');
  const s = appealStage();
  s.costs = [];
  let updates = 0;
  const props = { stage: s, stages: [s], parties, side: '신청인측', label: p => p.id,
    onCostsChange(costs) { updates++; s.costs = costs; } };
  const editors = node => {
    if (Array.isArray(node)) return node.flatMap(editors);
    if (!React.isValidElement(node)) return [];
    return node.type === CostEditor ? [node] : node.type === AppealStampSection ? editors(AppealStampSection(node.props)) : editors(node.props.children);
  };
  const html = renderToStaticMarkup(React.createElement(StampCostSection, props));
  assert(!html.includes('+ 본소 항소 인지대'));
  assert(!html.includes('+ 반소 항소 인지대'));
  assert.equal((html.match(/aria-label="납부액 \(원\)"/g) || []).length, 1);
  assert.equal(updates, 0);
  assert.deepEqual(s.costs, []);
  const initial = editors(StampCostSection(props));
  initial[0].props.update({ paid: '400' });
  assert.equal(s.costs.length, 1);
  assert.deepEqual(s.costs[0].ids, ['a', 'a2']);
  assert.equal(s.costs[0].shared, true);
  assert.equal(s.costs[0].method, '안분');
  const saved = editors(StampCostSection(props));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].key, initial[0].key);
  saved[0].props.update({ paid: '450' });
  assert.equal(s.costs.length, 1);
  assert.equal(s.costs[0].paid, '450');
  assert.equal(s.costs[0].claim, '공통');
  assert.equal(s.costs[0].stampEntry, 'appeal-total');
  assert.deepEqual(calculate(s).errors, []);
});

test('기존 복수 항소 인지대는 추가 버튼을 없애도 금액과 귀속 설정을 보존한다', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { StampCostSection } = load('src/app/litigation-costs/StampCostSection.tsx');
  const s = appealStage();
  s.costs = [s.costs[0], { ...s.costs[0], id: 'additional', paid: '200' }];
  const original = structuredClone(s.costs);
  const html = renderToStaticMarkup(React.createElement(StampCostSection, {
    stage: s, stages: [s], parties, side: '신청인측', label: p => p.id,
    onCostsChange() { assert.fail('렌더링 중 기존 내역을 변경하면 안 됩니다.'); },
  }));
  assert(!html.includes('+ 반소 항소 인지대'));
  assert(html.includes('400'));
  assert(html.includes('200'));
  assert.deepEqual(s.costs, original);
});
