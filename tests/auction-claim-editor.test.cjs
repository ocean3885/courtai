const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { claimList, copyClaim, removeClaim, renameClaim } = load('src/app/auction-distribution/claimEditor.ts');
const { practice } = load('src/lib/auction/examples.ts');
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { findParentMortgage } = load('src/lib/auction/derivative.ts');
const { intakeSave, readIntakeRecord } = load('src/lib/auction/intake.ts');
const { prepareSave } = load('src/lib/auction/storage.ts');
const { distributionPages, distributionHwpx } = load('src/app/auction-distribution/distributionSheet.ts');
const { emptyAuctionClaimV2 } = load('src/lib/auction-distribution-v2.ts');

test('같은 이름의 독립 채권은 중복 확인 후 각각 계산하고 저장·출력한다', () => {
  const data = practice(102);
  const [first,second] = data.creditors;
  second.name = first.name;
  const held = reviewDistribution(prepareCaseForReview(data));
  assert.equal(held.draft,undefined);
  assert.ok(held.reviews.some(r => r.issues.some(s=>s.includes('중복'))));
  first.claims[0].debtKey = 'A';
  second.claims[0].debtKey = 'B';
  const opened = readIntakeRecord(JSON.parse(JSON.stringify(prepareSave(intakeSave(data,1)))));
  const prepared = prepareCaseForReview(opened.data);
  const result = reviewDistribution(prepared);
  assert.equal(result.draft.rows.length,2);
  assert.equal(new Set(result.draft.rows.map(r=>r.claimKey)).size,2);
  assert.ok(distributionHwpx(distributionPages(prepared,result)).length);
  assert.deepEqual(removeClaim(data.creditors,first,first.claims[0].id),[second]);
});

test('채권 복사는 금액과 날짜를 유지하고 원본·이벤트·대위 연결과 식별번호를 분리한다', () => {
  const [bank,agency] = practice(123).creditors;
  const source = bank.claims[0];
  source.debtKey = '원본';
  source.events = [{id:'a',amount:'100'}];
  const copy = copyClaim(source);
  assert.notEqual(copy.id,source.id);
  assert.equal(copy.debtKey,undefined);
  assert.equal(copy.facts.partialTransfer,undefined);
  assert.equal(copy.facts.registrationDate.value,source.facts.registrationDate.value);
  assert.equal(copy.facts.maximumAmount.value,source.facts.maximumAmount.value);
  copy.facts.maximumAmount.value = '1';
  assert.notEqual(source.facts.maximumAmount.value,'1');
  assert.notEqual(copy.events[0].id,source.events[0].id);
  assert.equal(copyClaim(agency.claims[0]).facts.parentClaimId,undefined);
});

test('기존 복수 권리는 입력 순서대로 표시하고 명칭 변경 시 원 담보권 연결과 다른 채권을 보존한다', () => {
  const data = practice(123);
  const [owner,agency] = data.creditors;
  owner.claims.push(emptyAuctionClaimV2('two','general'));
  const list = claimList(data.creditors);
  assert.deepEqual(list.map(r=>r.index),[0,1,0]);
  const renamed = renameClaim(data.creditors,owner,1,'다른 채권자');
  assert.deepEqual(renamed.creditors.map(o=>o.name),[owner.name,'다른 채권자',agency.name]);
  const parent = renamed.creditors[2].claims[0].facts.parentClaimId.value;
  assert.equal(findParentMortgage(renamed,parent).claim,owner.claims[0]);
  assert.equal(removeClaim(data.creditors,owner,'two')[0].claims[0],owner.claims[0]);
});

test('같은 기관의 세목은 하나씩 표시하고 기관명만 공유하며 각각 삭제한다', () => {
  const owner = {id:'city',name:'시청',claims:['a','b'].map(id=>emptyAuctionClaimV2(id,'localTax'))};
  const next = renameClaim([owner],owner,1,'구청');
  assert.equal(next.creditors.length,1);
  assert.equal(next.creditors[0].name,'구청');
  assert.equal(claimList(next.creditors).length,2);
  const left = removeClaim(next.creditors,next.creditors[0],'a');
  assert.deepEqual(left[0].claims.map(c=>c.id),['b']);
});
