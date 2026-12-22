const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const render = require('react-dom/server').renderToStaticMarkup;
const load = require('./load-ts.cjs')();
const { practice } = load('src/lib/auction/examples.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { ClaimBasis } = load('src/app/auction-distribution/ClaimBasis.tsx');
const { supportedClaimKinds, guides } = load('src/lib/auction/guides.ts');
const { claimKinds } = load('src/lib/auction-distribution-v2.ts');
const { CalculationInfo } = load('src/app/auction-distribution/CalculationInfo.tsx');
const { baseline } = load('src/lib/auction/standards.ts');

function panel(result, name, invalid=false) {
  const review=result.reviews.find(r=>r.name===name);
  assert.ok(review);
  return render(React.createElement(ClaimBasis,{result,review,expanded:true,invalid}));
}

test('같은 권리의 분할 배당행만 합산하고 대신 변제 수령액을 따로 표시한다',()=>{
  const result=reviewDistribution(practice(4));
  const tenant=panel(result,'임차인 갑');
  assert.match(tenant,/예상 배당액 8,000,000원/);
  assert.match(tenant,/대신 변제 수령분 4,000,000원/);
  assert.match(tenant,/예상 총수령액 12,000,000원/);
  assert.match(tenant,/배당액 8,000,000원 \+ 대신 변제 수령분 4,000,000원/);
  assert.match(tenant,/소액임차보증금/);
  assert.match(tenant,/확정일자부 보증금/);
  assert.match(tenant,/다른 권리와 비교한 보호액/);
  assert.match(tenant,/인정 보증금 140,000,000원 − 최우선변제 대상액 48,000,000원 = 92,000,000원/);
  assert.doesNotMatch(tenant,/388,000,000원/);
  const tax=panel(result,'고양세무서');
  assert.match(tax,/예상 배당액 4,000,000원/);
  assert.match(tax,/임차인 갑에게 대신 변제/);
  assert.match(tax,/예상 총수령액 0원/);
  assert.doesNotMatch(tax,/초기 기준|수령분 별도/);
});

test('보류와 확정된 0원 배당을 구분하고 잘못된 금액 입력은 이전 결과를 숨긴다',()=>{
  const data=practice(2);
  const result=reviewDistribution(data);
  const zero=result.draft.rows.find(r=>!r.paid);
  const review=result.reviews.find(r=>r.key===zero.claimKey);
  const show=result=>render(React.createElement(ClaimBasis,{result,review:result.reviews.find(r=>r.key===review.key),expanded:true}));
  assert.match(show(result),/예상 배당액 0원/);
  data.rules.source='';
  const held=show(reviewDistribution(data));
  assert.match(held,/예상 배당액 보류/);
  assert.match(held,/적용 기준일/);
  assert.doesNotMatch(held,/예상 총수령액/);
  assert.doesNotMatch(held,/예상 배당액 0원/);
  const invalid=panel(result,'신한은행',true);
  assert.match(invalid,/금액 입력/);
  assert.doesNotMatch(invalid,/13,000,000원/);
});

test('계산 기준 모달은 채권 12종의 근거와 보호 기준표·개정 전후를 함께 표시한다',()=>{
  const { CalculationGuide } = load('src/app/auction-distribution/CalculationInfo.tsx');
  const guide=render(React.createElement(CalculationGuide,{rules:[]}));
  assert.equal(supportedClaimKinds.length,12);
  for(const kind of supportedClaimKinds) {
    assert.ok(guides[kind]);
    const input=render(React.createElement(CalculationInfo,{kind}));
    assert.ok(input.includes(guides[kind].entry));
    assert.ok(guide.includes(guides[kind].entry),claimKinds[kind]);
    const expanded=render(React.createElement(CalculationInfo,{kind,expanded:true}));
    assert.doesNotMatch(expanded,/<details|길라잡이|교재|대법원|[0-9]쪽/);
    assert.ok(expanded.includes(guides[kind].amount));
  }
  assert.ok(guide.includes('주택 보호 기준'));
  assert.ok(guide.includes('상가 보호 기준'));
  assert.ok(guide.includes('1억 6,500만 / 5,500만'));
  assert.ok(guide.includes('1억 5,000만 / 5,000만'));
  assert.ok(guide.includes('9억'));
  assert.ok(guide.includes('2,200만'));
  assert.ok(guide.includes('과밀억제권역'));
  assert.ok(guide.includes('경매배당 기준표 v'+baseline.revision));
  const withRevisions=render(React.createElement(CalculationGuide,{rules:[],defaultShowRevisions:true}));
  assert.match(withRevisions,/1억 5,000만 \/ 5,000만 → 1억 6,500만 \/ 5,500만/);
});

test('통합 입력에서 권리별 분석은 담보권을 한 번만 검토하고 다른 권리를 미지원으로 중복 판정하지 않는다',()=>{
  const loader=require('./load-ts.cjs');
  const mortgage=load('src/lib/mortgage-review.ts');
  let calls=0;
  const use=loader({'../mortgage-review':{...mortgage,reviewMortgage(...args){calls++;return mortgage.reviewMortgage(...args);}}});
  const {reviewClaimRows}=use('src/lib/auction/claims.ts');
  const data=practice(4);
  const rows=reviewClaimRows(data);
  assert.equal(calls,1);
  const bank=rows.find(row=>row.claim.kind==='mortgage');
  assert.ok(bank.mortgage);
  assert.equal(bank.parts[0].amount,bank.mortgage.secured);
  assert.ok(rows.filter(row=>row!==bank).every(row=>!row.parts.length));
});

test('공탁·공단·대위자 지급분은 제외하고 여러 대신 변제 수령분을 합산한다',()=>{
  const result=reviewDistribution(practice(4));
  const review=result.reviews.find(r=>r.name==='임차인 갑');
  const part=result.draft.rows.find(p=>p.claimKey===review.key);
  result.draft.rows=[
    {...part,claim:100n,paid:80n,agency:40n,agencyName:'공단'},
    {...part,paid:30n,settlement:'deposit'},
    {...part,paid:20n,recipient:'대위자'},
    ...[10n,15n].map(substitute=>({...part,claimKey:'tax',beneficiaryKey:review.key,substitute})),
  ];
  const html=panel(result,review.name);
  assert.match(html,/예상 총수령액 85원/);
  assert.match(html,/공탁 30원/);
  assert.match(html,/공단 지급 20원/);
  assert.match(html,/대위자 지급 20원/);
});

test('일부대위는 원 담보권자와 보증기관의 수령액이 지급 명세와 일치한다', () => {
  const result = reviewDistribution(practice(123));
  const bank = panel(result,'국민은행');
  assert.match(bank,/예상 배당액 80,000,000원/);
  assert.match(bank,/대위자 지급 20,000,000원/);
  assert.match(bank,/국민은행 예상 총수령액 60,000,000원/);
  const agency = panel(result,'보증기관');
  assert.match(agency,/보증기관 예상 총수령액 20,000,000원/);
  assert.doesNotMatch(agency,/예상 배당액 0원/);
  for (const payout of result.draft.payouts) {
    assert.ok(panel(result,payout.name).includes('예상 총수령액 '+payout.amount.toLocaleString('ko-KR')+'원'));
  }
});

test('근저당권 상세에서 신고액과 한도, 미산입액을 구분하고 선택적인 배당요구일 누락 안내를 생략한다', () => {
  const html = panel(reviewDistribution(practice(103)),'신한은행');
  assert.match(html,/신고액 130,000,000원/);
  assert.match(html,/채권최고액 120,000,000원/);
  assert.match(html,/제외된 금액 10,000,000원/);
  assert.doesNotMatch(html,/배당요구일 미입력/);
});
