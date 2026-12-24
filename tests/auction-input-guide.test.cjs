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
test('주택가액을 요구하지 않고 가압류 요구일은 등기 순서로 구분한다', () => {
  const { data } = taxes();
  data.buildingType = 'housing';
  assert.ok(!caseGuide(data, []).includes('주택가액 (대지 포함)'));
  assert.ok(!caseGuide(data, ['대지 포함 주택가액을 입력하세요.']).includes('주택가액 (대지 포함)'));
  const c = claim('provisional', { registrationDate: '2024-01-10', registrationReceipt: '4', openingReceipt: '5' });
  assert.ok(!claimGuide(c, data, baseline).includes('가압류 배당요구일'));
  c.facts.registrationReceipt = fact('6');
  assert.ok(claimGuide(c, data, baseline).includes('가압류 배당요구일'));
});

const { sumFunds, initialExtraFund, syncOtherProceeds, shareGuide, equalShares } = load('src/app/auction-distribution/caseForm.ts');
const { fundDifference } = load('src/app/auction-distribution/distributionSheet.ts');

test('기타 배당재원은 기존 총액을 더하지 않고 명세와 미분류만 합산한다', () => {
  const fundDetails = ['100000', '', '250000', '0'];
  const otherProceeds = sumFunds(fundDetails, '300');
  assert.equal(otherProceeds, '350300');
  assert.equal(fundDifference({ otherProceeds, fundDetails }), 300n);
  assert.equal(fundDifference({ otherProceeds: '340000', fundDetails }), -10000n);
  assert.equal(sumFunds(['', '', '', ''], ''), '0');
  assert.equal(sumFunds(['wrong'], ''), '');
  assert.equal(sumFunds(['999999999999999'], '1'), '1000000000000000');
});

test('기타 배당재원 초기 미분류값 계산과 배당재원 합계 동기화가 명세를 보존한다', () => {
  assert.equal(initialExtraFund('50000', undefined), '50000');
  assert.equal(initialExtraFund('11506', ['0', '0', '11506', '0']), '');
  assert.equal(initialExtraFund('1000', ['2000', '', '', '']), '');
  assert.deepEqual(syncOtherProceeds(['0', '0', '11506', '0'], '11506'), {
    fundDetails: ['0', '0', '11506', '0'],
    extraFund: '',
  });
  assert.deepEqual(syncOtherProceeds(['0', '0', '11506', '0'], '16506'), {
    fundDetails: ['0', '0', '11506', '0'],
    extraFund: '5000',
  });
  assert.deepEqual(syncOtherProceeds(['0', '0', '11506', '0'], '5000'), {
    fundDetails: undefined,
    extraFund: '5000',
  });
  assert.deepEqual(syncOtherProceeds(['0', '0', '11506', '0'], '0'), {
    fundDetails: undefined,
    extraFund: '',
  });
});

test('잉여금 지분 안내는 잔여·초과 비율과 오류 위치를 구분하고 균등분할은 수령인 정보를 보존한다', () => {
  const rows = ['가', '나', '다'].map((name,i) => ({
    id: String(i), name, role: '신청인', shareNumerator: '1', shareDenominator: '5',
  }));
  const guide = shareGuide(rows);
  assert.equal(guide.summary, '지분 합계 60% · 40% 남음');
  assert.deepEqual(guide.issues, ['잉여금 지분 합계']);
  const equal = equalShares(rows);
  assert.equal(shareGuide(equal).summary, '지분 합계 100%');
  assert.equal(shareGuide(equal).entries[0].percent, '약 33.33%');
  assert.equal(equal[0].role, '신청인');
  assert.equal(rows[0].shareDenominator, '5');
  rows[1].shareNumerator = '5';
  assert.match(shareGuide(rows).summary, /40% 초과/);
  rows[1].shareDenominator = '0';
  rows[2].name = '';
  assert.deepEqual(shareGuide(rows).issues, ['귀속자 2 분모', '귀속자 3 이름']);
  assert.deepEqual(shareGuide([]).issues, []);
});

test('임금채권 원금은 네 항목 중 하나만 양수여도 되고 지연손해금과 대지급금은 제외한다', () => {
  const guide = fields => {
    const data = newIntake();
    data.creditors = [{ id: 'worker', name: '근로자', claims: [claim('wage', fields)] }];
    const prepared = prepareCaseForReview(data);
    return claimGuide(prepared.creditors[0].claims[0], prepared, baseline);
  };
  assert.ok(guide({}).includes('임금채권 원금'));
  const missing = guide({ lastThreeMonths: '0', delayDamages: '500', subrogatedAmount: '200' });
  assert.ok(missing.includes('임금채권 원금'));
  assert.ok(missing.includes('대지급금 지급일'));
  assert.ok(missing.includes('지연손해금 집행권원 및 종기 내 배당요구 확인'));
  for (const key of ['lastThreeMonths','lastThreeYearsRetirement','injuryCompensation','otherWages']) {
    const labels = guide({ [key]: '10' });
    assert.ok(!labels.includes('임금채권 원금'));
    assert.ok(!labels.includes('대지급금 지급일'));
  }
});

test('동일 사업주 근로자 추가 시 개인별 증빙·금액·가압류·대위변제는 복사하지 않는다', () => {
  const { nextWorker } = load('src/app/auction-distribution/claimEditor.ts');
  const previous = {
    ...claim('wage', { employerName:'대한건설', employerProperty:'yes', lastThreeMonths:'1000',
      workerProof:'yes', subrogatedAmount:'200', paymentDate:'2025-02-03', faceAmount:'1000' }),
    evidenceType:'확정판결', evidenceDate:'2025-01-01', demandDate:'2025-02-01', participationRoute:'registration',
    notes:'개인 메모', events:[{kind:'subrogation', amount:'200'}],
  };
  const worker = nextWorker(emptyAuctionClaimV2('fresh','wage'),previous);
  assert.deepEqual(Object.keys(worker.facts), ['employerName','employerProperty']);
  assert.equal(worker.facts.employerName.value, '대한건설');
  assert.notEqual(worker.facts.employerProperty, previous.facts.employerProperty);
  assert.equal(worker.participationRoute, 'demand');
  assert.equal(worker.id, 'fresh');
  assert.equal(worker.events.length, 0);
  for (const key of ['notes','demandDate','evidenceType','evidenceDate']) assert.equal(worker[key], '');
});

test('임금채권 입력폼 UI는 개시 전 요구·선행 가압류 초과·대지급금 배당기일·레거시 신고액·접근성 속성을 정확히 표시한다', () => {
  const { WageFields } = load('src/app/auction-distribution/WageFields.tsx');
  const { newClaim } = load('src/lib/auction-intake.ts');
  const data = {
    ...newIntake(),
    ownerName: '홍소유',
    firstRegistrationDate: '2025-02-01',
    demandDeadline: '2025-04-01',
    distributionDate: '2025-06-01',
  };
  const fresh = newClaim(data, 'wage');
  assert.equal(fresh.participationRoute, 'demand');

  const renderWage = (wageClaim, caseData = data) => {
    const c = { ...caseData, creditors: [{ id: 'w1', name: '김근로', claims: [wageClaim] }] };
    const prepared = prepareCaseForReview(c);
    return renderToStaticMarkup(
      React.createElement(WageFields, {
        data: prepared,
        claim: wageClaim,
        prepared: prepared.creditors[0].claims[0],
        optionalDemand: false,
        update: () => {},
        change: () => {},
        addWorker: () => {},
      }),
    );
  };

  // 1. 초기 상태: 원금 미입력 안내, 소유자명 사용 버튼, 세그먼트 aria-labelledby, 라벨 일치
  const initialHtml = renderWage(fresh);
  assert.ok(initialHtml.includes('임금·퇴직급여·재해보상금 등 원금 항목을 하나 이상 입력하세요.'));
  assert.ok(initialHtml.includes('소유자명 사용'));
  assert.ok(initialHtml.includes('role="group" aria-labelledby='));
  assert.ok(!initialHtml.includes('id="') || !initialHtml.includes('role="group" aria-label='));
  const guideLabels = claimGuide(prepareCaseForReview({ ...data, creditors: [{ id: 'w1', name: '김근로', claims: [fresh] }] }).creditors[0].claims[0], data, baseline);
  assert.ok(guideLabels.includes('사업주명'));
  assert.ok(guideLabels.includes('사업주 소유 재산 확인'));

  // 2. 개시결정 등기 전 배당요구 시 종기 내 요구로 오표시하지 않음
  const earlyHtml = renderWage({ ...fresh, demandDate: '2025-01-15' });
  assert.ok(earlyHtml.includes('개시결정 등기 전 요구'));
  assert.ok(!earlyHtml.includes('종기 내 요구'));

  // 3. 선행 가압류 등기일 이후 및 청구액 초과 경고, 레거시 신고액 정리 배너
  const regClaim = {
    ...claim('wage', {
      employerName: '홍소유',
      registrationDate: '2025-02-05',
      faceAmount: '1000000',
      lastThreeMonths: '2000000',
      subrogatedAmount: '500000',
      subrogatedBy: '근로복지공단',
      paymentDate: '2025-06-15',
    }),
    participationRoute: 'registration',
    claimedPrincipal: '1500000',
  };
  const regHtml = renderWage(regClaim);
  assert.ok(regHtml.includes('선행 가압류로 인정되지 않습니다.'));
  assert.ok(regHtml.includes('가압류 청구액(1,000,000원)을 1,000,000원 초과합니다.'));
  assert.ok(regHtml.includes('배당기일 이후 지급'));
  assert.ok(regHtml.includes('이전 신고액 비우기'));

  // 4. 금액 오류 시 합계 바 오류 색상 적용
  const errClaim = claim('wage', { lastThreeMonths: '잘못된금액' });
  const errHtml = renderWage(errClaim);
  assert.ok(errHtml.includes('border-red-200 bg-red-50 text-red-700'));
  assert.ok(errHtml.includes('원금 합계 금액 확인 필요'));
});
