const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { emptyAuctionCaseV2, emptyGuidedCase, validateGuidedCase, validateLiveCase, validateAuctionCaseV2 } =
  load('src/lib/auction-distribution-v2.ts');
const { prepareSave } = load('src/lib/auction/storage.ts');
const { exampleCase, practice } = load('src/lib/auction/examples.ts');

test('실시간 입력의 미확인 금액과 단계별 계산의 초기 0원을 구별한다', () => {
  for (const key of ['otherProceeds','enforcementCost']) {
    assert.equal(emptyAuctionCaseV2()[key], '');
    assert.equal(emptyGuidedCase()[key], '0');
  }
});

test('이전 V2 사건과 새 편집기별 저장본을 원래 형식으로 유지한다', () => {
  for (const editor of [undefined, 'live']) {
    const data = {...emptyAuctionCaseV2(), editor, priorityDate:'2023-02-21', housingValue:'50000000'};
    assert.ok(validateLiveCase(data));
    assert.ok(!validateGuidedCase(data));
    assert.deepEqual(prepareSave(data), data);
  }
  for (const editor of [undefined, 'guided']) {
    const data = {...exampleCase(1), editor};
    assert.ok(validateGuidedCase(data));
    assert.ok(!validateLiveCase(data));
    assert.deepEqual(prepareSave(data), data);
  }
  assert.ok(!validateGuidedCase({...emptyAuctionCaseV2(), editor:'live'}));
  assert.ok(!validateLiveCase({...emptyGuidedCase(), editor:'guided'}));
});

test('서로 다른 편집기의 항목이 섞인 입력은 V2와 V3 모두 거부한다', () => {
  const data = practice(3);
  assert.ok(prepareSave({version:3, input:data}).snapshot.draft);
  const legacy = exampleCase(3);
  legacy.creditors[0].claims[0].debtKey = '별도 채무';
  assert.ok(!validateAuctionCaseV2(legacy));
  assert.equal(prepareSave({version:3,input:legacy}), undefined);
  assert.ok(!validateAuctionCaseV2({...emptyAuctionCaseV2(),editor:'unknown'}));
});
