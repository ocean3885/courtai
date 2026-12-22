const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { newIntake, intakeSave, readIntakeRecord } = load('src/lib/auction/intake.ts');
const { prepareSave } = load('src/lib/auction/storage.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { emptyAuctionClaimV2 } = load('src/lib/auction-distribution-v2.ts');
const { compareLegacy, confirmImport } = load('src/lib/auction/legacy-standards.ts');
const { baseline } = load('src/lib/auction/standards.ts');
function mixed() {
  const data = {
    ...newIntake(),
    salePrice: '50000000',
    otherProceeds: '0',
    enforcementCost: '2000000',
    housingValue: '50000000',
    location: '서울 강남구',
    buildingType: 'housing',
    coOwned: 'no',
    firstRegistrationDate: '2024-10-05',
    demandDeadline: '2025-01-05',
    salePaymentDate: '2025-05-01',
    distributionDate: '2025-06-10',
  };
  Object.assign(data.rules, { date: '2025-06-10', source: '검증', approval: '2025-04-10' });
  function add(kind, name, fields, more) {
    const facts = Object.fromEntries(
      Object.entries(fields).map(([k, value]) => [k, { value, status: 'verified', source: '검증' }]),
    );
    data.creditors.push({ id: kind, name, claims: [{ ...emptyAuctionClaimV2(kind, kind), facts, ...more }] });
  }
  add(
    'mortgage',
    '은행',
    {
      registrationDate: '2023-03-01',
      maximumAmount: '50000000',
      securedPrincipal: '50000000',
      mortgageType: 'maximum',
      extinguished: 'yes',
      ownAuction: 'no',
      contractInterest: '0',
      delayInterest: '0',
      penalty: '0',
      partialTransfer: 'no',
      statementFiled: 'yes',
    },
    { laterStatementDate: '2024-12-10', claimedPrincipal: '50000000' },
  );
  add(
    'housingTenant',
    '임차인',
    {
      depositAmount: '30000000',
      rentArrears: '0',
      deliveryDate: '2023-08-05',
      moveInDate: '2023-08-05',
      fixedDate: '2023-08-06',
      possessionMaintained: 'yes',
      registrationMaintained: 'yes',
      priorLease: 'no',
      corporate: 'no',
    },
    { demandDate: '2024-12-20', claimedPrincipal: '30000000' },
  );
  return data;
}
test('주택가액 입력 없이 배당재원 절반을 적용하고 저장 시에도 같은 한도를 사용한다', () => {
  const data = mixed();
  delete data.housingValue;
  const result = reviewDistribution(data);
  assert.equal(result.draft.rows.find(r => r.kind === 'small').claim, 24000000n);
  const saved = prepareSave(intakeSave(data, 1));
  assert.equal(saved.snapshot.draft.rows.find(r => r.kind === 'small').paid, '24000000');
});
test('과거 주택가액은 무시하고 입력 순서와 무관하게 배당한다', () => {
  for (const [value, deposit, paid] of [
    ['10000000', '30000000', 24000000n],
    ['50000000', '20000000', 20000000n],
  ]) {
    const data = mixed();
    data.housingValue = value;
    const claim = data.creditors[1].claims[0];
    claim.claimedPrincipal = claim.facts.depositAmount.value = deposit;
    for (let i = 0; i < 2; i++) {
      data.creditors.reverse();
      const result = reviewDistribution(data);
      assert.ok(result.draft, [...result.issues, ...result.reviews.flatMap((r) => r.issues)].join());
      assert.equal(result.draft.payouts.find((p) => p.name === '임차인').amount, paid);
      assert.equal(result.draft.distributed, 48000000n);
      assert.equal(readIntakeRecord(prepareSave(intakeSave(data, 1))).report.draft.distributed, '48000000');
    }
  }
});
test('기존 세목의 시행일은 추정하지 않으며 중복·충돌 및 변경된 원본은 추가할 수 없다', () => {
  const tax = { kind: 'nationalTax', key: '검증세', property: false, revision: 'T2' };
  const [row] = compareLegacy(baseline, [], [tax]);
  assert.equal(row.state, 'missing');
  assert.equal(row.entry.since, '');
  const entry = { ...row.entry, since: '2024-05-01', law: '법령 확인' };
  const change = { entry, legacySource: row.source, mode: 'add' };
  confirmImport(change, { rows: [row] });
  for (const classification of ['ordinary', 'candidate']) {
    const rows = compareLegacy({ revision: 2, entries: [{ ...entry, classification }] }, [], [tax]);
    assert.equal(rows[0].state, classification === 'ordinary' ? 'same' : 'review');
    assert.throws(() => confirmImport(change, { rows }));
  }
  assert.throws(() => confirmImport(change, { rows: compareLegacy(baseline, [], [{ ...tax, property: true }]) }));
  assert.ok(compareLegacy(baseline, [], [tax, tax]).every((r) => r.state === 'review'));
});

test('연습 사례에서 비용을 바꾸면 순재원과 최우선 한도를 다시 계산한다', () => {
  const data = load('src/lib/auction/examples.ts').practice(3);
  data.enforcementCost = '2000000';
  const result = reviewDistribution(data);
  assert.equal(result.available, 48000000n);
  assert.equal(result.draft.rows.find(r => r.kind === 'small').paid, 24000000n);
  assert.match(result.reviews.flatMap(r => r.reasons).join(), /법원실무제요.*48,000,000원.*24,000,000원/);
});

test('신규 사건의 세목은 관리자 기준표에 등록된 적용 기간에만 배당한다', () => {
  const data = mixed();
  const tax = load('src/lib/auction/examples.ts').practice(1).creditors[1];
  data.creditors = [tax];
  data.ownerName = '소유자';
  const claim = tax.claims[0];
  for (const [key, value] of Object.entries({
    taxpayer: '소유자',
    taxScope: 'current',
    securedTax: 'no',
    taxItem: '검증세',
  })) {
    claim.facts[key] = { value, status: 'verified', source: '테스트' };
  }
  assert.equal(reviewDistribution(data).draft, undefined);
  const entry = {
    ...compareLegacy(baseline, [], [{ kind: 'nationalTax', key: '검증세', property: false, revision: 'T1' }])[0].entry,
    since: data.rules.date,
    law: '근거 확인',
  };
  const catalog = { revision: 2, entries: [...baseline.entries, entry] };
  const result = reviewDistribution(data, catalog);
  assert.ok(result.draft, [...result.issues, ...result.reviews.flatMap((r) => r.issues)].join());
  assert.equal(prepareSave(intakeSave(data, 2), catalog).snapshot.draft.distributed, '5000000');
  data.rules.date = '2025-06-09';
  assert.equal(reviewDistribution(data, catalog).draft, undefined);
});
