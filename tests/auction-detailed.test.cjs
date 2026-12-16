const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { exampleCase } = load('src/lib/auction/examples.ts');
const { emptyAuctionClaimV2, validateAuctionCaseV2 } = load('src/lib/auction-distribution-v2.ts');
const { allocateRanks } = load('src/lib/auction-distribution.ts');
const fact = value => ({ value, status: 'verified', source: 'test' });

function calculate(data) {
  assert.ok(validateAuctionCaseV2(data));
  const result = reviewDistribution(JSON.parse(JSON.stringify(data)));
  assert.ok(result.draft, JSON.stringify([result.issues, result.reviews.map(r => r.issues)]));
  const { rows, distributed, remainder } = result.draft;
  assert.equal(distributed + remainder + result.cost, result.proceeds);
  assert.ok(rows.every(r => r.paid >= 0n && r.unpaid >= 0n && r.paid + r.unpaid === r.claim));
  return result;
}

test('Ⅴ-1: timely periods only, ordered by property tax, collateral, tax, insurance, general debt', () => {
  const data = exampleCase(1);
  const { draft, reviews } = calculate(data);
  assert.deepEqual(draft.rows.map(r => r.name), ['파주시','신한은행','고양세무서','국민건강보험공단','국민카드']);
  assert.equal(reviews.filter(r => r.excluded).length, 1);
  assert.equal(draft.rows.at(-1).paid, 20000000n);
  data.creditors.reverse();
  assert.deepEqual(calculate(data).draft.rows, draft.rows);
});

test('Ⅴ-3: tax wins equal date, early attachment shares with bank; apply §Ⅱ half-value cap', () => {
  const { draft, reviews } = calculate(exampleCase(3));
  assert.deepEqual(draft.rows.map(r => [r.priority,r.name,r.paid]), [
    [1,'임차인 갑',25000000n], [2,'고양세무서',5000000n],
    [3,'신한은행',13333333n], [3,'서울보증보험',6666667n],
  ]);
  assert.match(reviews.at(-1).reasons.join(' '), /1\/2/);
  // Independently replay the printed table's assumption without bypassing the cap in production.
  const reference = draft.rows.map((row,i) => {
    const claim = i ? row.claim : 30000000n;
    return { ...row, claim, unpaid: claim, paid: 0n };
  });
  assert.equal(allocateRanks(reference, 50000000n),0n);
  assert.deepEqual(reference.map(r => r.paid),[30000000n,5000000n,10000000n,5000000n]);
});

test('timely filing inclusive; a report alone cannot replace demand, late claim excluded', () => {
  const data = exampleCase(1);
  const claim = data.creditors.at(-1).claims[0];
  claim.demandDate = data.demandDeadline;
  assert.equal(calculate(data).draft.rows.length,5);
  claim.rightReportDate = claim.demandDate;
  claim.demandDate = '';
  assert.equal(reviewDistribution(data).draft,undefined);
  claim.demandDate = '2025-01-06';
  assert.equal(calculate(data).draft.rows.length,4);
  claim.facts.registrationDate.value = '2024-09-01';
  assert.equal(calculate(data).draft.rows.length,5);
});

test('mortgage and provisional caps, remainder retained and unverified amounts blocked', () => {
  const data = exampleCase(1);
  const bank = data.creditors[0].claims[0];
  bank.facts.maximumAmount.value = '50000000';
  data.creditors.at(-1).claims[0].facts.faceAmount.value = '4000000';
  data.enforcementCost = '2000000';
  data.otherProceeds = '1000000';
  const { draft } = calculate(data);
  assert.equal(draft.rows[1].claim,50000000n);
  assert.equal(draft.rows.at(-1).claim,4000000n);
  assert.equal(draft.remainder,35000000n);
  bank.facts.maximumAmount.status = 'unknown';
  assert.equal(reviewDistribution(data).draft,undefined);
});

test('general creditor needs enforceable title and application scope, including interest', () => {
  const data = exampleCase(1);
  const claim = { ...emptyAuctionClaimV2('general'), claimedPrincipal: '111', claimedInterest: '22', claimedCosts: '5',
    demandDate: data.demandDeadline, facts: { executoryCopy: fact('yes'), requestLimit: fact('130') } };
  data.creditors = [{ id:'x',name:'채권자',claims:[claim] }];
  assert.equal(calculate(data).draft.rows[0].paid,130n);
  claim.facts.executoryCopy.value = 'no';
  assert.equal(reviewDistribution(data).draft,undefined);
});

test('fixed-date balance is separate and not counted twice; arrears reduce principal', () => {
  const data = exampleCase(3);
  data.creditors = [data.creditors.at(-1)];
  const tenant = data.creditors[0].claims[0];
  tenant.facts.fixedDate = fact('2023-08-03');
  tenant.facts.rentArrears.value = '1000000';
  tenant.claimedPrincipal = '';
  const { draft } = calculate(data);
  assert.deepEqual(draft.rows.map(r => [r.kind,r.claim]),[['small',25000000n],['fixed',4000000n]]);
  assert.equal(draft.rows[1].date,'2023-08-06');
  tenant.facts.registrationMaintained.status = 'unknown';
  assert.equal(reviewDistribution(data).draft,undefined);
});

test('two tenants share the statutory pool; leftover won by input order', () => {
  const data = exampleCase(3);
  data.salePrice = '50000002';
  const tenant = data.creditors.at(-1);
  data.creditors = [tenant, { ...tenant, id: 'second', name: '임차인 을' }];
  assert.deepEqual(calculate(data).draft.rows.map(r => r.paid), [12500001n,12500000n]);
});

test('commercial tenant uses converted deposit, not housing test', () => {
  const data = exampleCase(3);
  data.buildingType = 'commercial';
  data.creditors = [data.creditors.at(-1)];
  const tenant = data.creditors[0].claims[0];
  tenant.kind = 'commercialTenant';
  const f = tenant.facts;
  f.businessApplicationDate = f.moveInDate;
  delete f.moveInDate;
  f.monthlyRent = fact('1000000');
  f.commercialLimit = fact('500000000');
  f.fixedDate = fact('2023-10-02');
  f.fixedDateIssuer = fact('관할 세무서');
  assert.deepEqual(calculate(data).draft.rows.map(r => r.kind),['fixed']);
});

test('Ⅴ-5 cycle, Ⅴ-6 inconsistent tie and same-day priority ambiguity block draft', () => {
  const data = exampleCase(1);
  data.creditors[3].claims[0].facts.dueDate.value = '2020-10-01';
  assert.match(reviewDistribution(data).issues.join(' '), /순환관계/);
  const attachment = exampleCase(3);
  attachment.creditors[1].claims[0].facts.statutoryDate.value = '2020-10-06';
  assert.match(reviewDistribution(attachment).issues.join(' '), /순환관계/);
  attachment.creditors[2].claims[0].facts.registrationDate.value = '2020-10-05';
  assert.match(reviewDistribution(attachment).issues.join(' '), /대항관계/);
});

test('complex or incomplete facts never produce a partial table', () => {
  for (const change of [
    d => { d.coOwned = 'yes'; },
    d => { d.ownershipTransferDate = '2024-09-01'; },
    d => { d.enforcementCost = '60000000'; },
    d => { d.firstRegistrationDate = '2024-02-30'; },
    d => { d.creditors[0].claims.push(emptyAuctionClaimV2('w', 'wage')); },
    d => { d.creditors[1].claims[0].facts.propertyTax.value = 'yes'; d.creditors.at(-1).claims[0].facts.fixedDate = fact('2023-09-02'); },
    d => { d.creditors.at(-1).claims[0].facts.uniformLimits.value = 'no'; },
  ]) {
    const data = exampleCase(3);
    change(data);
    assert.equal(reviewDistribution(data).draft,undefined);
  }
});

test('late collection with unknown seizure status is held, not silently excluded', () => {
  const data = exampleCase(1);
  const later = data.creditors[2].claims[1];
  delete later.facts.seizureDate;
  const result = reviewDistribution(data);
  assert.equal(result.draft, undefined);
  assert.match(result.reviews.find(r => r.issues.length).issues.join(' '), /선행 압류/);
  later.facts.seizureDate = fact('2024-08-10');
  assert.equal(reviewDistribution(data).draft, undefined);
});

test('increased application scope needs evidence; malformed example metadata is rejected', () => {
  const data = exampleCase(1);
  const bank = data.creditors[0].claims[0];
  bank.initialRequestedAmount = '1000000';
  bank.facts.requestLimit.source = '';
  assert.equal(reviewDistribution(data).draft,undefined);
  bank.facts.requestLimit.source = '경매신청서상 이자 포함';
  calculate(data);
  assert.equal(validateAuctionCaseV2({...data, exampleNumber: 4}),false);
});
