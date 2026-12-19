const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { createDocumentSnapshot, readRenderedDocuments } = load('src/lib/document-snapshot.ts');
const { generateDocumentHTML } = load('src/lib/document-service.ts');
const { generateRepaymentPlanHTML } = load('src/lib/repayment-plan-service.ts');
const { validateCase } = load('src/lib/case-validation.ts');
const { buildRehabilitationHwpxFromHtml } = load('src/lib/rehabilitation-hwpx.ts');
function input(){return {debtorInfo:{name:'Test',birthDate:'19900101'},creditors:[{id:'a',number:'1',name:'Bank',principal:100,interest:0}],
  repaymentPlan:{repaymentPeriod:{months:2,startDate:'2026-01-01',endDate:'2026-02-01'},monthlyActualAvailableIncome:100,createDate:'2025-12-20'}};}
test('HTML escapes names, addresses, titles, income JSON and attribute-breaking characters', () => {
  const data=input();const attack='<img src=x onerror="alert(1)">';
  data.debtorInfo.name=attack;data.creditors[0].name=attack;data.creditors[0].address=attack;
  data.repaymentPlan.incomeType='wageAndBusiness';
  data.repaymentPlan.companyName='Employer, Business';
  data.repaymentPlan.monthlyIncomeDetails=JSON.stringify({wage:{name:attack,amount:100},business:{name:attack,amount:100}});
  for(const html of [generateDocumentHTML(attack,data),generateRepaymentPlanHTML(data)]){
    assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));assert.ok(html.includes('&quot;'));
  }
  assert.equal(data.creditors[0].name,attack);
});
test('frozen renderings retain exact dates and amounts after the case changes', () => {
  const data=input();const generated=createDocumentSnapshot('Case',data);
  const stored=JSON.stringify(generated.rendered);
  data.creditors[0].principal=999;
  const frozen=readRenderedDocuments(stored);
  assert.deepEqual(frozen,generated.rendered);
  assert.ok(frozen.creditorListHtml.includes('2025-12-20'));
  assert.ok(frozen.repaymentPlanHtml.includes('2025-12-20'));
  assert.equal(generated.snapshot.creditors[0].principal,100);
  assert.deepEqual(generated.snapshot.repaymentSchedule.map(r=>r.total),[100,0]);
  assert.equal(readRenderedDocuments('<script>old unsafe HTML</script>'),null);
});
test('case validation rejects impossible birth dates, negative money and incomplete generation', () => {
  validateCase('Case',input(),true);
  const invalid=input();invalid.debtorInfo.birthDate='19900230';assert.throws(()=>validateCase('Case',invalid));
  const negative=input();negative.creditors[0].principal=-1;assert.throws(()=>validateCase('Case',negative));
  const incomplete=input();incomplete.repaymentPlan.repaymentPeriod.startDate='';assert.throws(()=>validateCase('Case',incomplete,true));
});

test('otherEstateClaims renders 8-column income table and dynamic seized reserve reference', () => {
  const data = input();
  data.repaymentPlan = {
    ...data.repaymentPlan,
    repaymentPeriod: { months: 36, startDate: '2026-01-01', endDate: '2028-12-01' },
    monthlyAverageIncome: 3000000,
    monthlyAverageLivingCost: 1500000,
    monthlyAverageAvailableIncome: 1500000,
    monthlyTrusteeFee: 0,
    otherEstateClaims: 200000,
    monthlyActualAvailableIncome: 1300000,
    repaymentCount: 36,
    seizedReservesStatus: 'yes',
    seizedReservesAmount: 2000000,
  };
  data.creditors = [{ id: 'a', number: '1', name: 'Bank', principal: 100000000, interest: 0 }];
  const html = generateRepaymentPlanHTML(data);
  assert.ok(html.includes('기타<br>재단채권'));
  assert.ok(html.includes('(③ - ④ - ⑤)'));
  assert.ok(html.includes('( ⑧ - 압류적립금 )'));
  assert.ok(buildRehabilitationHwpxFromHtml(html, { title: '변제계획안' }).length > 0);

  const noOther = structuredClone(data);
  noOther.repaymentPlan.otherEstateClaims = 0;
  noOther.repaymentPlan.monthlyActualAvailableIncome = 1500000;
  const htmlNoOther = generateRepaymentPlanHTML(noOther);
  assert.ok(!htmlNoOther.includes('기타<br>재단채권'));
  assert.ok(htmlNoOther.includes('( ⑦ - 압류적립금 )'));
});

test('preferential creditor interest matches schedule, shows general rate, and updates section 8 citation', () => {
  const data = input();
  data.creditors = [
    { id: 'p1', number: '1', name: '세무서', reason: '조세', principal: 1000000, interest: 200000, isPreferential: true },
    { id: 'r1', number: '2', name: '은행', reason: '대출', principal: 10000000, interest: 500000, isPreferential: false },
  ];
  data.repaymentPlan = {
    ...data.repaymentPlan,
    repaymentPeriod: { months: 10, startDate: '2026-01-01', endDate: '2026-10-01' },
    monthlyAverageIncome: 2000000,
    monthlyAverageLivingCost: 1400000,
    monthlyAverageAvailableIncome: 600000,
    monthlyTrusteeFee: 0,
    otherEstateClaims: 0,
    monthlyActualAvailableIncome: 600000,
    repaymentCount: 10,
  };
  const html = generateRepaymentPlanHTML(data);
  // 1,200,000원(원금+이자) 모두 1~2회차에 완납되고 일반채권 변제율(48.00%)을 별도 표시
  assert.ok(html.includes('1,200,000'));
  assert.ok(html.includes('일반 개인회생채권 원금의 [ 48.00 ]%'));
  assert.ok(html.includes('위 [ 4, 6 ]항에 의하여'));
});

test('100% early payoff omits 0-won rounds and keeps exact vertical (E) sums', () => {
  const data = input();
  data.creditors = [
    { id: 'a', number: '1', name: 'A은행', principal: 1000, interest: 0 },
    { id: 'b', number: '2', name: 'B은행', principal: 2000, interest: 0 },
  ];
  data.repaymentPlan = {
    ...data.repaymentPlan,
    repaymentPeriod: { months: 36, startDate: '2026-01-01', endDate: '2028-12-01' },
    monthlyActualAvailableIncome: 800,
    repaymentCount: 36,
    liquidationValue: 99999999,
  };
  const html = generateRepaymentPlanHTML(data);
  assert.ok(html.includes('제 1 회차 ~ 제 3 회차 변제예정액'));
  assert.ok(html.includes('제 4 회차 변제예정액'));
  assert.ok(html.includes('제 4 회차에 채권 전액(100%) 변제가 완료'));
  assert.ok(html.includes('채권 전액(100%) 변제 한도 적용으로 실제 총 변제예정액은 3,000원입니다.'));
  assert.ok(html.includes('청산가치(99,999,999원)에 미달합니다'));
  assert.ok(!html.includes('제 5 회차'));
});
