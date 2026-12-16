const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { readBackup, workspaceSummary } = load('src/app/litigation-costs/workspaceTools.ts');
const { suggestedOrder } = load('src/app/litigation-costs/burdenOrders.ts');

function expense(id, payer, paid, refund = '0') {
  return { id, kind: '송달료', title: '', evidence: '', payer, ids: [payer], paid, refund, shared: false, method: '' };
}
function fixture() {
  const parties = [{ id: 'a', group: '신청인', name: '갑' }, { id: 'b', group: '피신청인', name: '을' }];
  const stage = { id: 'first', level: '1심', number: '', value: '10000000', counter: '',
    members: { a: { role: '원고' }, b: { role: '피고' } }, costs: [expense('c', 'a', '30000', '5000')], rules: [] };
  stage.rules = [suggestedOrder(stage, parties, 0, 'order')];
  return { court: '', caseNumber: '2026카확1', applicationDate: '', parties, stages: [stage], applicationCosts: [] };
}

test('업무 바는 환급을 제외하고 신청비용을 더하며 인정액과 실지출을 구분한다', () => {
  const { parties, stages } = fixture();
  stages[0].costs[0].recognized = '20000';
  stages[0].costs.push(expense('other', 'b', '7000'));
  const s = workspaceSummary(parties, stages, [expense('app', 'a', '5000')]);
  assert.deepEqual(s.totals, { applicant: 30000n, opponent: 7000n });
  assert.deepEqual(s.issues, []);
  assert.equal(s.ready, true);
});

test('잘못된 금액은 합계에서 제외하고 각각의 비용으로 안내한다', () => {
  const { parties, stages } = fixture();
  stages[0].costs.push(expense('bad', 'b', '5', '10'));
  const s = workspaceSummary(parties, stages, [expense('a1', 'a', '100'), expense('a2', 'a', '')]);
  assert.equal(s.partial, true);
  assert.equal(s.ready, false);
  assert.deepEqual(s.totals, { applicant: 25100n, opponent: 0n });
  assert.deepEqual(s.issues.map(i => i.costId), ['bad', 'a2']);
});

test('신청인 지출 없이 상대방 비용만 있으면 미완료 사유를 표시한다', () => {
  const { parties, stages } = fixture();
  stages[0].costs = [expense('other', 'b', '1000')];
  const s = workspaceSummary(parties, stages, []);
  assert.equal(s.ready, false);
  assert.match(s.issues[0].message, /신청인 지출 비용/);
});

test('복구 자료는 사건 구조를 검증하며 서버 사건 ID를 재사용하지 않는다', () => {
  const data = fixture();
  const saved = readBackup(JSON.stringify({ savedAt: 123456, data, recordId: 999 }));
  assert.equal(saved.data.caseNumber, data.caseNumber);
  assert.equal(saved.data.stages[0].costs[0].refund, '5000');
  assert.equal(saved.recordId, undefined);
  assert.throws(() => readBackup('bad'));
  assert.throws(() => readBackup(JSON.stringify({ savedAt: 123, data: { parties: false } })));
});
