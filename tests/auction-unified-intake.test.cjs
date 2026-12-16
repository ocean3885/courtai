const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { practice } = load('src/lib/auction/examples.ts');
const { prepareSave } = load('src/lib/auction/storage.ts');
const { emptyAuctionClaimV2 } = load('src/lib/auction-distribution-v2.ts');
const { intakeSave, readIntakeRecord, newIntake } = load('src/lib/auction/intake.ts');

test('8개 연습 사례를 동일한 입력 화면의 저장 경로로 왕복한다', () => {
  for (const id of [1, 2, 3, 4, 5, 6, '6b', 7]) {
    const data = practice(id);
    assert.equal(intakeSave(data), undefined);
    const payload = intakeSave(data, 1);
    assert.equal(payload.version, 3);
    const row = prepareSave(payload);
    const opened = readIntakeRecord(JSON.parse(JSON.stringify(row)));
    assert.equal(opened.data.rules.sample, id);
    assert.ok(opened.report.draft);
    assert.deepEqual(intakeSave(opened.data, 1), payload);
  }
});

test('기본 초안 자동저장 전후에 상가, 공과금, 전세권을 추가해도 같은 기준 항목을 제공한다', () => {
  const initial = newIntake();
  const saved = readIntakeRecord(prepareSave(intakeSave(initial, 1))).data;
  for (const kind of ['commercialTenant', 'publicCharge', 'jeonse', 'mortgage']) {
    const add = (data) => ({
      ...data,
      creditors: [{ id: '1', name: '갑', claims: [emptyAuctionClaimV2('1', kind)] }],
    });
    const payload = intakeSave(add(initial), 1);
    assert.equal(payload.version, 3);
    assert.deepEqual(payload, intakeSave(add(saved), 1));
    assert.ok(prepareSave(payload));
  }
});

test('권리 추가 시 기존 근저당의 전용 자료를 유실하지 않는다', () => {
  const claim = emptyAuctionClaimV2('a', 'mortgage');
  claim.facts.mortgageType = { value: 'maximum', status: 'verified', source: '등기' };
  const before = { ...newIntake(), creditors: [{ id: '1', name: '갑', claims: [claim] }] };
  const after = {
    ...before,
    creditors: [...before.creditors, { id: '2', name: '을', claims: [emptyAuctionClaimV2('b', 'jeonse')] }],
  };
  assert.deepEqual(readIntakeRecord(prepareSave(intakeSave(after, 1))).data.creditors, after.creditors);
});

test('불완전한 계산 저장본과 잘못된 금액은 입력을 교체하기 전에 차단한다', () => {
  const input = practice(1);
  assert.equal(readIntakeRecord({ version: 3, input }), undefined);
  assert.equal(
    readIntakeRecord({ version: 3, input, snapshot: { ruleVersion: 'v1', draft: { distributed: '오류' } } }),
    undefined,
  );
  assert.equal(readIntakeRecord({ version: 1 }), undefined);
});
