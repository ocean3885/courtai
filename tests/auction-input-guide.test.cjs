const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-ts.cjs')();
const { amountLabel, claimGuide, copyTaxFields, caseGuide, claimPosition, badClaimAmounts } = load(
  'src/app/auction-distribution/inputGuide.ts',
);
const { TaxRows } = load('src/app/auction-distribution/CaseBasis.tsx');
const { baseline } = load('src/lib/auction/standards.ts');
const { newIntake, intakeSave } = load('src/lib/auction/intake.ts');
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { prepareSave } = load('src/lib/auction/storage.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { emptyAuctionClaimV2 } = load('src/lib/auction-distribution-v2.ts');
const { parseWon } = load('src/lib/auction-intake.ts');
const fact = (value) => ({ value, status: 'verified', source: 'test' });
function claim(kind, fields, id = 'a') {
  return {
    ...emptyAuctionClaimV2(id, kind),
    facts: Object.fromEntries(Object.entries(fields).map(([key, v]) => [key, fact(v)])),
  };
}
function taxes() {
  const fields = {
    taxpayer: '홍길동',
    taxScope: 'current',
    securedTax: 'no',
    statutoryDate: '2023-01-01',
    seizureKind: 'none',
    collectionAmount: '500000',
    collectionRequestDate: '2024-02-02',
  };
  const creditor = {
    id: '1',
    name: '강남구',
    claims: [
      claim('localTax', { ...fields, taxItem: '취득세', taxPrincipal: '100000' }),
      claim('localTax', { ...fields, taxItem: '지방소득세', taxPrincipal: '15000' }, 'b'),
    ],
  };
  const data = {
    ...newIntake(),
    creditors: [creditor],
    salePrice: '10000000',
    coOwned: 'no',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    distributionDate: '2024-07-10',
  };
  Object.assign(data.rules, { date: data.distributionDate, source: '테스트' });
  return { data, creditor, second: creditor.claims[1] };
}
test('세목표의 잘못된 금액은 원문과 오류 표시를 유지하며 계산 및 저장이 보류된다', () => {
  const { data, creditor, second } = taxes();
  for (const raw of ['1.5만원', '-200000', '1234567890123456']) {
    assert.equal(parseWon(raw), null);
    second.facts.taxPrincipal = fact(raw);
    const html = renderToStaticMarkup(React.createElement(TaxRows, { data, catalog: baseline, creditor }));
    assert.ok(html.includes('value="' + raw + '"') && html.includes('aria-invalid="true"') && html.includes('금액 오류'));
    assert.deepEqual(badClaimAmounts(second, true), ['본세']);
    assert.equal(reviewDistribution(prepareCaseForReview(data)).draft, undefined);
    assert.equal(intakeSave(data, 1), undefined);
  }
  second.facts.taxPrincipal = fact(parseWon('15,000원'));
  const html = renderToStaticMarkup(React.createElement(TaxRows, { data, catalog: baseline, creditor }));
  assert.ok(html.includes('15,000') && html.includes('1만 5,000원'));
  assert.equal(prepareSave(intakeSave(data, 1)).snapshot.draft.distributed, '115000');
});
test('두 번째 세목의 검토 결과는 순서가 바뀌어도 같은 권리로 연결된다', () => {
  const { data, creditor, second } = taxes();
  delete second.facts.collectionRequestDate;
  const r = reviewDistribution(prepareCaseForReview(data)).reviews[1];
  assert.ok(r.issues.length);
  assert.deepEqual(claimGuide(second, data, baseline), ['교부청구일']);
  assert.equal(claimPosition(creditor, r.key), 1);
  creditor.claims.reverse();
  assert.equal(claimPosition(creditor, r.key), 0);
  second.facts.taxItem = fact('재산세');
  assert.ok(claimGuide(second, data, baseline).includes('해당 부동산에 부과된 세금'));
});
test('세목 공통값은 다른 권리와 기존 입력을 유지하고 빈칸에만 복사한다', () => {
  const { creditor, second } = taxes();
  const src = creditor.claims[0];
  src.facts.propertyTax = fact('yes');
  delete second.facts.taxpayer;
  second.facts.collectionRequestDate = fact('2024-03-02');
  creditor.claims.push(claim('general', {}, 'c'));
  const result = copyTaxFields(creditor.claims, src);
  assert.equal(result.copied, 1);
  assert.deepEqual(result.claims[1].facts.taxpayer, src.facts.taxpayer);
  assert.equal(result.claims[1].facts.collectionRequestDate.value, '2024-03-02');
  assert.equal(result.claims[1].facts.propertyTax, undefined);
  assert.equal(second.facts.taxpayer, undefined);
  assert.deepEqual(result.claims[2].facts, {});
});
test('목록 금액은 임금 원금 합계와 권리별 입력액을 표시하고 대위액은 중복 합산하지 않는다', () => {
  assert.equal(
    amountLabel(claim('wage', { lastThreeMonths: '1234000', otherWages: '2000', subrogatedAmount: '100000' })),
    '1236000',
  );
  assert.equal(amountLabel(claim('publicCharge', { chargePrincipal: '345000' })), '345000');
  assert.equal(amountLabel(claim('provisional', { faceAmount: '9000' })), '9000');
  assert.equal(amountLabel(claim('localTax', { taxPrincipal: '5000' })), '5000');
});
test('주택가액은 필요한 사건에 한해 안내하고 가압류 요구일은 등기 순서로 구분한다', () => {
  const { data } = taxes();
  data.buildingType = 'housing';
  assert.ok(!caseGuide(data, []).includes('주택가액 (대지 포함)'));
  assert.ok(caseGuide(data, ['대지 포함 주택가액을 입력하세요.']).includes('주택가액 (대지 포함)'));
  const c = claim('provisional', { registrationDate: '2024-01-10', registrationReceipt: '4', openingReceipt: '5' });
  assert.ok(!claimGuide(c, data, baseline).includes('가압류 배당요구일'));
  c.facts.registrationReceipt = fact('6');
  assert.ok(claimGuide(c, data, baseline).includes('가압류 배당요구일'));
});
