const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { reviewMortgage } = load('src/lib/mortgage-review.ts');
const { visibleMortgageFields } = load('src/lib/mortgage-fields.ts');
const { emptyAuctionCaseV2, emptyAuctionClaimV2, validateAuctionCaseV2 } = load('src/lib/auction-distribution-v2.ts');
const fact = (value) => ({ value, status: 'verified', source: '' });
function sample(changes = {}, claim = {}, data = {}) {
  const facts = {
    mortgageType: 'maximum',
    extinguished: 'yes',
    ownAuction: 'no',
    registrationDate: '2022-01-01',
    securedPrincipal: '100000000',
    contractInterest: '10000000',
    delayInterest: '25000000',
    penalty: '0',
    maximumAmount: '120000000',
    statementFiled: 'yes',
    partialTransfer: 'no',
    ...changes,
  };
  const c = {
    ...emptyAuctionClaimV2('1', 'mortgage'),
    auctionApplicationDate: '2025-01-10',
    laterStatementDate: '2025-06-20',
    facts: Object.fromEntries(Object.entries(facts).map(([k, v]) => [k, fact(v)])),
    ...claim,
  };
  const d = {
    ...emptyAuctionCaseV2(),
    firstRegistrationDate: '2025-01-15',
    demandDeadline: '2025-04-01',
    salePaymentDate: '2025-06-10',
    creditors: [{ id: 'a', name: '은행', claims: [c] }],
    ...data,
  };
  assert.ok(validateAuctionCaseV2(JSON.parse(JSON.stringify(d))));
  return reviewMortgage(d, c);
}
test('first registration and third-party auction use sale payment, cap and split excess', () => {
  const r = sample();
  assert.equal(r.entry.status, 'candidate');
  assert.equal(r.fixedDate, '2025-06-10');
  assert.equal(r.actual, 135000000n);
  assert.equal(r.candidate, 120000000n);
  assert.equal(r.excess, 15000000n);
});
test('ordinary mortgage uses registered principal, registered interest check, and reviewed delay, never maximum', () => {
  const ordinary = {
    mortgageType: 'ordinary',
    registeredPrincipal: '95000000',
    interestRegistered: 'yes',
    annualDelay: '5000000',
  };
  assert.equal(sample(ordinary).candidate, 110000000n);
  assert.equal(sample({ ...ordinary, interestRegistered: 'no' }).candidate, 100000000n);
  assert.equal(sample({ ...ordinary, interestRegistered: '' }).candidate, undefined);
  assert.equal(sample({ ...ordinary, annualDelay: '26000000' }).candidate, undefined);
  assert.equal(sample({ ...ordinary, annualDelay: '' }).candidate, undefined);
  assert.equal(
    sample({
      ...ordinary,
      contractInterest: '0',
      penalty: '0',
      interestRegistered: '',
    }).candidate,
    100000000n,
  );
});
test('ordinary mortgage with unregistered interest excludes interest and penalty even on own auction', () => {
  const ownUnregistered = {
    mortgageType: 'ordinary',
    registeredPrincipal: '14500000',
    interestRegistered: 'no',
    securedPrincipal: '25120288',
    contractInterest: '4357189',
    delayInterest: '0',
    penalty: '500000',
    ownAuction: 'yes',
    scope: 'interest',
    requestedPrincipal: '25120288',
  };
  const r = sample(ownUnregistered);
  assert.equal(r.actual, 29977477n);
  assert.equal(r.collateral, 14500000n);
  assert.equal(r.candidate, 14500000n);
  assert.ok(r.issues.some((issue) => issue.includes('미등기 약정이자·위약금')));
  assert.equal(sample({ ...ownUnregistered, requestedPrincipal: '10000000' }).candidate, 10000000n);
  assert.equal(sample({ ...ownUnregistered, interestRegistered: '' }).candidate, undefined);
});
test('legacy fields round-trip but cannot imply mortgage type or double count interest', () => {
  const r = sample({}, { facts: { securedInterest: fact('500'), registrationDate: fact('2022-01-01') } });
  assert.equal(r.candidate, undefined);
  assert.equal(sample({ securedInterest: '35000000' }).actual, 135000000n);
  assert.equal(sample({ penalty: '' }).candidate, undefined);
});
test('same day receipt numbers compare numerically, unresolved ties wait', () => {
  const same = { registrationDate: '2025-01-15', registrationReceipt: '9', openingReceipt: '10' };
  assert.equal(sample(same).candidate, 120000000n);
  assert.equal(sample({ ...same, openingReceipt: '9' }).entry.status, 'review');
  assert.equal(sample({ ...same, openingReceipt: '8', demandFiled: 'no' }).entry.status, 'excluded');
});
test('later registration includes deadline day only with timely demand', () => {
  const later = { registrationDate: '2025-02-01' };
  assert.equal(sample(later).entry.status, 'review');
  assert.equal(sample(later, { demandDate: '2025-04-01' }).entry.status, 'candidate');
  assert.equal(sample(later, { demandDate: '2025-04-02' }).candidate, undefined);
  assert.equal(sample({ extinguished: 'no' }).candidate, undefined);
});
test('application scope restricts principal and accessory claims independently', () => {
  const own = { ownAuction: 'yes', requestedPrincipal: '70000000', scope: 'principal' };
  assert.equal(sample(own).candidate, 70000000n);
  assert.equal(sample({ ...own, scope: 'delay' }).candidate, undefined);
  assert.equal(sample({ ...own, scope: 'delay', requestedDelay: '12000000' }).candidate, 82000000n);
  assert.equal(sample({ ...own, scope: 'fixed' }, { initialRequestedAmount: '30000000' }).candidate, 30000000n);
  assert.equal(sample({ ...own, scope: 'review' }).candidate, undefined);
  assert.equal(sample(own).claimedExcess, 0n);
});
test('additional loans are contained in balance and excluded only after fixation', () => {
  const loan = { id: '1', kind: 'additionalLoan', amount: '30000000', date: '2025-03-10', note: '', source: '' };
  const base = { securedPrincipal: '130000000', delayInterest: '0', contractInterest: '0', maximumAmount: '150000000' };
  const own = { ...base, ownAuction: 'yes', scope: 'principal', requestedPrincipal: '100000000' };
  assert.equal(sample(own, { events: [loan] }).collateral, 100000000n);
  assert.equal(sample(base, { events: [loan] }).collateral, 130000000n);
  assert.equal(
    sample({ ...base, claimFixedDate: '2025-02-01', fixedReason: '별도 확정' }, { events: [loan] }).collateral,
    100000000n,
  );
  assert.equal(sample(own, { events: [{ ...loan, date: '2025-01-10' }] }).candidate, undefined);
});
test('excess routes distinguish owner, surplus and separate demand', () => {
  const facts = { sameDebtor: 'yes', thirdOwner: 'no', excessClaimed: 'yes', competing: 'no' };
  assert.match(sample(facts).excessReason, /잉여금 범위/);
  assert.match(sample({ ...facts, thirdOwner: 'yes' }).excessReason, /충당 제외/);
  assert.match(
    sample({ ...facts, competing: 'yes', extraBasis: 'yes', extraDemand: '2025-04-01' }).excessReason,
    /안분 후보/,
  );
  assert.match(sample({ ...facts, competing: 'yes', extraBasis: 'no' }).excessReason, /배당 제외/);
});
test('unsupported and not-applicable entries never become zero or an inferred cap', () => {
  assert.equal(sample({ statementFiled: 'no', securedPrincipal: '' }).candidate, undefined);
  assert.equal(
    sample({}, { facts: { mortgageType: { ...fact('maximum'), status: 'notApplicable' } } }).candidate,
    undefined,
  );
});
test('공동저당 여부 예 선택 시 별도 검토 보류 이슈를 남긴다', () => {
  const r = sample({ jointMortgage: 'yes' });
  assert.ok(r.issues.some((issue) => issue.includes('공동저당')));
  assert.equal(sample({ jointMortgage: 'no' }).issues.some((issue) => issue.includes('공동저당')), false);
});
test('경매신청 채권자의 배당요구 종기 후 채권계산서 청구범위 확장은 경고한다', () => {
  const r = sample(
    { ownAuction: 'yes', scope: 'principal', requestedPrincipal: '70000000' },
    { laterStatementDate: '2025-04-02', laterStatementAmount: '80000000' },
  );
  assert.ok(r.issues.some((issue) => issue.includes('확장할 수 없습니다')));
  const timely = sample(
    { ownAuction: 'yes', scope: 'principal', requestedPrincipal: '70000000' },
    { laterStatementDate: '2025-04-01', laterStatementAmount: '80000000' },
  );
  assert.equal(timely.issues.some((issue) => issue.includes('확장할 수 없습니다')), false);
});
test('visibleMortgageFields는 grantor를 숨기고 접수번호를 동일일자 충돌 시 노출한다', () => {
  const claim = {
    ...emptyAuctionClaimV2('m1', 'mortgage'),
    facts: {
      mortgageType: fact('maximum'),
      registrationDate: fact('2022-01-01'),
    },
  };
  const keysNoConflict = visibleMortgageFields(claim, '2025-01-15', 10000000n, false).map((f) => f.key);
  assert.equal(keysNoConflict.includes('grantor'), false);
  assert.equal(keysNoConflict.includes('registrationReceipt'), false);
  const keysConflict = visibleMortgageFields(claim, '2025-01-15', 10000000n, true).map((f) => f.key);
  assert.equal(keysConflict.includes('registrationReceipt'), true);
  assert.equal(keysConflict.includes('interestRegistered'), false);

  const ordinaryClaim = {
    ...emptyAuctionClaimV2('m2', 'mortgage'),
    facts: {
      mortgageType: fact('ordinary'),
      registrationDate: fact('2022-01-01'),
      ownAuction: fact('yes'),
      scope: fact('interest'),
      securedPrincipal: fact('20000000'),
      requestedPrincipal: fact('10000000'),
      penalty: fact('500000'),
      interestRegistered: fact('no'),
    },
  };
  const ordinaryNoKeys = visibleMortgageFields(ordinaryClaim, '2025-01-15').map((f) => f.key);
  assert.equal(ordinaryNoKeys.includes('interestRegistered'), true);
  assert.equal(ordinaryNoKeys.includes('requestedInterest'), false);
  assert.equal(ordinaryNoKeys.includes('penaltyClaimed'), false);

  ordinaryClaim.facts.interestRegistered = fact('yes');
  const ordinaryYesKeys = visibleMortgageFields(ordinaryClaim, '2025-01-15').map((f) => f.key);
  assert.equal(ordinaryYesKeys.includes('requestedInterest'), true);
  assert.equal(ordinaryYesKeys.includes('penaltyClaimed'), true);
});
