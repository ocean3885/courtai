const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { parseWon, readWon, newClaim, missingFields, tenantChecks } = load('src/lib/auction-intake.ts');
const { emptyAuctionCaseV2, validateAuctionCaseV2 } = load('src/lib/auction-distribution-v2.ts');
const fact = (value) => ({ value, status: 'verified', source: '' });

test('won values preserve units and reject ambiguous or truncated input', () => {
  assert.equal(parseWon(' 135,000,000원\n'), '135000000');
  assert.equal(readWon('135000000'), '1억 3,500만원');
  assert.equal(readWon('123456789012345'), '123조 4,567억 8,901만 2,345원');
  assert.equal(parseWon(''), '');
  assert.equal(parseWon('000'), '0');
  for (const invalid of ['1억원', '100만원', '1.5', '-100', '1,00', '1234567890123456', '100\t200'])
    assert.equal(parseWon(invalid), null);
});

test('defaults belong to the new claim and preserve earlier input', () => {
  const data = { ...emptyAuctionCaseV2(), debtorName: '채무자', distributionDate: '2025-03-20' };
  const claim = newClaim(data, 'housingTenant');
  assert.equal(claim.debtorName, data.debtorName);
  assert.equal(claim.amountAsOf, data.distributionDate);
  data.debtorName = '변경';
  assert.equal(claim.debtorName, '채무자');
  assert.equal(missingFields(claim).length, 2);
  claim.facts.priorityIncluded = fact('yes');
  assert.deepEqual(missingFields(claim), ['보증금']);
  claim.facts.depositAmount = fact('30000000');
  assert.deepEqual(missingFields(claim), []);
  data.creditors.push({ id: '1', name: '임차인', claims: [claim] });
  assert.ok(validateAuctionCaseV2(data));
});

test('tenant card compares dates and separates unverified statements', () => {
  const data = { ...emptyAuctionCaseV2(), demandDeadline: '2024-01-01', firstRegistrationDate: '2023-11-01' };
  const claim = newClaim(data, 'housingTenant');
  claim.demandDate = data.demandDeadline;
  claim.facts = {
    possessionMaintained: fact('yes'),
    registrationMaintained: { ...fact('yes'), status: 'unknown' },
    deliveryDate: fact('2023-10-31'),
    moveInDate: fact('2023-11-01'),
  };
  const summary = Object.fromEntries(tenantChecks(data, claim));
  assert.equal(summary['배당요구'], '종기 이내');
  assert.equal(summary['점유·전입 유지'], '확인 필요');
  assert.equal(summary['인도·전입'], '등기일과 선후 검토');
});
