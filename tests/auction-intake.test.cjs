const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-ts.cjs')();
const { parseWon, readWon, newClaim, missingFields, tenantChecks } = load('src/lib/auction-intake.ts');
const { reviewMortgage } = load('src/lib/mortgage-review.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { emptyAuctionCaseV2, intakeFields, validateAuctionCaseV2 } = load('src/lib/auction-distribution-v2.ts');
const { splitEssentialAndAdvanced } = load('src/app/auction-distribution/claimGroups.ts');
const { CaseFacts } = load('src/app/auction-distribution/CaseBasis.tsx');
const { baseline } = load('src/lib/auction/standards.ts');
const { newIntake } = load('src/lib/auction/intake.ts');
const { distributionReason } = load('src/app/auction-distribution/distributionReason.ts');
const { distributionEntries } = load('src/app/auction-distribution/distributionEntries.ts');
const {
  collectDistributionDateOptions,
  filterAndSortSavedCases,
  UNSET_DISTRIBUTION_DATE,
} = load('src/app/auction-distribution/savedCasesFilter.ts');
const MortgageReview = load('src/app/auction-distribution/MortgageReview.tsx').default;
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
  assert.equal(claim.facts.possessionMaintained.value, 'yes');
  assert.equal(claim.facts.registrationMaintained.value, 'yes');
  assert.equal(claim.facts.priorLease.value, 'no');
  assert.equal(claim.facts.corporate.value, 'no');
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

test('신규 근저당권 기본값 프리셋과 검증 호환성을 확인한다', () => {
  const data = { ...emptyAuctionCaseV2(), debtorName: '채무자', distributionDate: '2025-03-20' };
  const claim = newClaim(data, 'mortgage');
  assert.equal(claim.amountAsOf, '');
  assert.equal(claim.facts.mortgageType.value, 'maximum');
  assert.equal(claim.facts.extinguished.value, 'yes');
  assert.equal(claim.facts.ownAuction.value, 'no');
  assert.equal(claim.facts.partialTransfer.value, 'no');
  assert.equal(claim.facts.statementFiled.value, 'yes');
  assert.equal(claim.facts.jointMortgage.value, 'no');
  data.creditors.push({ id: 'c1', name: '은행', claims: [claim] });
  assert.ok(validateAuctionCaseV2(data));
});

test('MortgageReview SSR: 기본·경매신청·초과분 블록 및 예외 details 렌더링 확인', () => {
  const baseData = {
    ...emptyAuctionCaseV2(),
    firstRegistrationDate: '2025-01-15',
    demandDeadline: '2025-04-01',
    salePaymentDate: '2025-06-10',
  };
  const baseClaim = newClaim(baseData, 'mortgage');
  baseClaim.facts.registrationDate = fact('2022-01-01');
  baseClaim.facts.maximumAmount = fact('120000000');
  baseClaim.facts.securedPrincipal = fact('100000000');
  baseClaim.facts.contractInterest = fact('0');
  baseClaim.facts.delayInterest = fact('0');
  baseClaim.facts.penalty = fact('0');
  baseClaim.laterStatementDate = '2025-06-20';
  baseData.creditors = [{ id: 'c1', name: '은행', claims: [baseClaim] }];

  const baseHtml = renderToStaticMarkup(
    React.createElement(MortgageReview, {
      data: baseData,
      claim: baseClaim,
      assessment: reviewMortgage(baseData, baseClaim),
      update: () => {},
      updateClaim: () => {},
    }),
  );
  assert.match(baseHtml, /유형·확정일·위약금·공동저당·기타 예외 설정/);
  assert.match(baseHtml, /공동저당 여부/);
  assert.doesNotMatch(baseHtml, /<details/);
  assert.doesNotMatch(baseHtml, /경매신청 청구 범위/);
  assert.doesNotMatch(baseHtml, /채권최고액 초과분 처리/);

  const auctionClaim = {
    ...baseClaim,
    auctionApplicationDate: '2025-01-10',
    facts: {
      ...baseClaim.facts,
      ownAuction: fact('yes'),
      scope: fact('principal'),
      requestedPrincipal: fact('100000000'),
      contractInterest: fact('30000000'),
    },
  };
  const auctionData = { ...baseData, creditors: [{ id: 'c1', name: '은행', claims: [auctionClaim] }] };
  const auctionHtml = renderToStaticMarkup(
    React.createElement(MortgageReview, {
      data: auctionData,
      claim: auctionClaim,
      assessment: reviewMortgage(auctionData, auctionClaim),
      update: () => {},
      updateClaim: () => {},
    }),
  );
  assert.match(auctionHtml, /경매신청 청구 범위/);
  assert.match(auctionHtml, /채권최고액 초과분 처리/);
  assert.doesNotMatch(auctionHtml, /<details/);
});

test('주택임차 핵심 우선 배치·접힘 없음 및 CaseFacts SSR 렌더링 확인', () => {
  const { essential, advanced } = splitEssentialAndAdvanced('housingTenant', intakeFields.housingTenant);
  assert.deepEqual(advanced, []);
  assert.deepEqual(
    essential.slice(0, 5).map((f) => f.key),
    ['depositAmount', 'deliveryDate', 'moveInDate', 'fixedDate', 'rentArrears'],
  );
  assert.ok(essential.some((f) => f.key === 'leaseRegistrationDate'));
  assert.ok(essential.some((f) => f.key === 'corporate'));

  const data = newIntake();
  const claim = newClaim(data, 'housingTenant');
  const creditor = { id: 't1', name: '김임차', claims: [claim] };
  data.creditors = [creditor];
  const catalog = baseline;

  const normalHtml = renderToStaticMarkup(
    React.createElement(CaseFacts, {
      data,
      catalog,
      creditor,
      claim,
      updateFact: () => {},
    }),
  );
  assert.match(normalHtml, /확정일자 없음 \(소액임차인 등\)/);
  assert.match(normalHtml, /연체 차임 \(선택\)/);
  assert.doesNotMatch(normalHtml, /<details/);
  assert.match(normalHtml, /LH·SH·중소기업 법인 특례는 별도 검토 대상입니다\./);
  assert.doesNotMatch(normalHtml, /임차권등기일 해당 없음/);
  assert.match(normalHtml, /점유 유지 여부/);
  assert.match(normalHtml, /전입 유지 여부/);

  const regClaim = {
    ...claim,
    facts: { ...claim.facts, leaseRegistrationDate: fact('2024-03-01') },
  };
  const regCreditor = { ...creditor, claims: [regClaim] };
  const regData = { ...data, creditors: [regCreditor] };
  const regHtml = renderToStaticMarkup(
    React.createElement(CaseFacts, {
      data: regData,
      catalog,
      creditor: regCreditor,
      claim: regClaim,
      updateFact: () => {},
    }),
  );
  assert.match(regHtml, /점유 유지 여부 \(선택\)/);
  assert.match(regHtml, /전입 유지 여부 \(선택\)/);
  assert.match(regHtml, /본인 임차권등기의 매각 소멸/);
  assert.doesNotMatch(regHtml, /<details/);
});

test('신규 국세 기본값·자동 보완(교부청구액·가산금)·접힘 없음·압류일 체크박스 제거 확인', () => {
  const baseData = {
    ...newIntake(),
    salePrice: '100000000',
    coOwned: 'no',
    ownerName: '김소유',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    distributionDate: '2024-07-10',
  };
  const taxClaim = newClaim(baseData, 'nationalTax');
  assert.equal(taxClaim.facts.taxpayer.value, '김소유');
  assert.equal(taxClaim.facts.taxScope.value, 'current');
  assert.equal(taxClaim.facts.securedTax.value, 'no');
  assert.equal(taxClaim.facts.seizureKind.value, 'none');

  const changedData = { ...baseData, ownershipTransferDate: '2023-05-01' };
  assert.equal(newClaim(changedData, 'nationalTax').facts.taxScope.value, 'changed');

  taxClaim.facts.taxItem = fact('종합소득세');
  taxClaim.facts.statutoryDate = fact('2023-06-01');
  taxClaim.facts.taxPrincipal = fact('5000000');
  taxClaim.facts.surcharge = fact('500000');
  taxClaim.facts.collectionRequestDate = fact('2024-03-01');
  baseData.creditors = [{ id: 't1', name: '세무서', claims: [taxClaim] }];

  const prepared = prepareCaseForReview(baseData);
  const preparedClaim = prepared.creditors[0].claims[0];
  assert.equal(preparedClaim.facts.surchargeClaimed.value, 'yes');
  assert.equal(preparedClaim.facts.collectionAmount.value, '5500000');
  const reviewed = reviewDistribution(prepared);
  assert.deepEqual(reviewed.issues, []);
  assert.equal(reviewed.draft?.distributed, 5500000n);

  const { essential, advanced } = splitEssentialAndAdvanced('nationalTax', intakeFields.nationalTax);
  assert.deepEqual(advanced, []);
  assert.deepEqual(
    essential.slice(0, 6).map((f) => f.key),
    ['taxItem', 'statutoryDate', 'taxPrincipal', 'surcharge', 'collectionRequestDate', 'seizureKind'],
  );

  const seizedClaim = {
    ...taxClaim,
    facts: { ...taxClaim.facts, seizureKind: fact('first') },
  };
  const html = renderToStaticMarkup(
    React.createElement(CaseFacts, {
      data: { ...baseData, creditors: [{ id: 't1', name: '세무서', claims: [seizedClaim] }] },
      catalog: baseline,
      creditor: { id: 't1', name: '세무서', claims: [seizedClaim] },
      claim: seizedClaim,
      updateFact: () => {},
    }),
  );
  assert.match(html, /압류·참가압류 등기일/);
  assert.doesNotMatch(html, /압류·참가압류 등기일 해당 없음/);
  assert.doesNotMatch(html, /추가 자료 및 예외 요건/);
});

test('불러오기 모달 배당기일 옵션 집계·복합 필터링·정렬 동작 확인', () => {
  const cases = [
    { id: 1, title: '2025타경1001', court: '서울중앙지방법원', version: '3', distribution_date: '2026-05-14', updated_at: '2026-05-01T10:00:00Z' },
    { id: 2, title: '2025타경1002', court: '수원지방법원', version: '3', distribution_date: '2026-05-21', updated_at: '2026-05-02T10:00:00Z' },
    { id: 3, title: '2025타경1003', court: '서울중앙지방법원', version: '3', distribution_date: '2026-05-14', updated_at: '2026-05-03T10:00:00Z' },
    { id: 4, title: '2025타경1004', court: '인천지방법원', version: '3', distribution_date: null, updated_at: '2026-05-04T10:00:00Z' },
    { id: 5, title: '2025타경1005', court: '부산지방법원', version: '3', distribution_date: '', updated_at: '2026-05-05T10:00:00Z' },
  ];

  const options = collectDistributionDateOptions(cases);
  assert.deepEqual(options.dates, [
    { value: '2026-05-21', count: 1 },
    { value: '2026-05-14', count: 2 },
  ]);
  assert.equal(options.unsetCount, 2);

  assert.deepEqual(
    filterAndSortSavedCases(cases, { distributionDate: '2026-05-14' }).map((c) => c.id),
    [1, 3],
  );
  assert.deepEqual(
    filterAndSortSavedCases(cases, { distributionDate: UNSET_DISTRIBUTION_DATE }).map((c) => c.id),
    [4, 5],
  );
  assert.deepEqual(
    filterAndSortSavedCases(cases, { distributionDate: '2026-05-14', search: '1003' }).map((c) => c.id),
    [3],
  );
  assert.deepEqual(
    filterAndSortSavedCases(cases, { search: '2026-05-21' }).map((c) => c.id),
    [2],
  );
  assert.deepEqual(
    filterAndSortSavedCases(cases, { sort: 'dateDesc' }).map((c) => c.id),
    [2, 1, 3, 4, 5],
  );
  assert.deepEqual(
    filterAndSortSavedCases(cases, { sort: 'dateAsc' }).map((c) => c.id),
    [1, 3, 2, 4, 5],
  );
});

test('신규 가압류 기본값 프리셋·피보전채권 선택화·접힘 없음 및 즉시 공탁 배당 확인', () => {
  const data = {
    ...newIntake(),
    salePrice: '100000000',
    coOwned: 'no',
    firstRegistrationDate: '2024-03-01',
    demandDeadline: '2024-05-01',
    distributionDate: '2024-08-01',
  };
  const claim = newClaim(data, 'provisional');
  assert.equal(claim.facts.ordinaryRight.value, 'yes');
  assert.equal(claim.facts.convertedToExecution.value, 'no');
  assert.equal(claim.facts.reported.value, 'no');

  // 선행 가압류는 등기일과 청구금액만 입력해도(피보전채권 종류 미입력) 즉시 공탁 배당 계산 가능
  claim.facts.registrationDate = fact('2024-01-15');
  claim.facts.faceAmount = fact('30000000');
  data.creditors = [{ id: 'p1', name: '가압류권자', claims: [claim] }];

  const reviewed = reviewDistribution(prepareCaseForReview(data));
  assert.deepEqual(reviewed.issues, []);
  assert.equal(reviewed.draft?.distributed, 30000000n);
  assert.equal(reviewed.draft?.deposit, 30000000n);

  const { essential, advanced } = splitEssentialAndAdvanced('provisional', intakeFields.provisional);
  assert.deepEqual(advanced, []);
  assert.deepEqual(
    essential.slice(0, 3).map((f) => f.key),
    ['registrationDate', 'faceAmount', 'reported'],
  );
});

test('신규 가압류 본압류 이전 전환 시 직접 지급·초과분 분리·배당이유 표기 확인', () => {
  const data = {
    ...newIntake(),
    salePrice: '100000000',
    coOwned: 'no',
    firstRegistrationDate: '2024-03-01',
    demandDeadline: '2024-05-01',
    distributionDate: '2024-08-01',
  };
  const claim = newClaim(data, 'provisional');
  claim.facts.registrationDate = fact('2024-01-15');
  claim.facts.faceAmount = fact('30000000');
  claim.facts.convertedToExecution = fact('yes');
  claim.auctionApplicationDate = '2024-04-01';
  data.creditors = [{ id: 'p1', name: '가압류권자', claims: [claim] }];

  const baseReviewed = reviewDistribution(prepareCaseForReview(data));
  assert.deepEqual(baseReviewed.issues, []);
  assert.equal(baseReviewed.draft?.distributed, 30000000n);
  assert.equal(baseReviewed.draft?.deposit, 0n);
  assert.equal(baseReviewed.draft?.payout, 30000000n);
  assert.match(distributionReason(baseReviewed.draft.rows[0], claim), /가압류채권\(본압류 이전\)/);

  claim.claimedPrincipal = '40000000';
  const excessReviewed = reviewDistribution(prepareCaseForReview(data));
  assert.deepEqual(excessReviewed.issues, []);
  assert.equal(excessReviewed.draft?.distributed, 40000000n);
  assert.equal(excessReviewed.draft?.deposit, 0n);
  assert.equal(excessReviewed.draft?.payout, 40000000n);
  const provisionalRow = excessReviewed.draft.rows.find((r) => r.kind === 'provisional');
  const generalRow = excessReviewed.draft.rows.find((r) => r.kind === 'general');
  assert.equal(excessReviewed.draft.rows.length, 2);
  assert.equal(provisionalRow?.claim, 30000000n);
  assert.equal(generalRow?.claim, 10000000n);
  assert.match(distributionReason(provisionalRow, claim), /가압류채권\(본압류 이전\)/);
  assert.match(distributionReason(generalRow, claim), /본압류 이전 초과분/);

  const { creditors } = distributionEntries(prepareCaseForReview(data), excessReviewed);
  const provEntry = creditors.find((entry) => entry.row.kind === 'provisional');
  assert.ok(provEntry?.parts);
  assert.equal(provEntry.parts[0], 30000000n);
});

test('신규 일반채권 기본값 프리셋·최소 4칸 입력 계산·이자/비용 자동 보완·접힘 없음 확인', () => {
  const data = {
    ...newIntake(),
    salePrice: '100000000',
    coOwned: 'no',
    firstRegistrationDate: '2024-03-01',
    demandDeadline: '2024-05-01',
    distributionDate: '2024-08-01',
  };
  const claim = newClaim(data, 'general');
  assert.equal(claim.participationRoute, 'demand');
  assert.equal(claim.facts.executoryCopy.value, 'yes');
  assert.equal(claim.facts.ordinaryRight.value, 'yes');
  assert.equal(claim.facts.principalOnly.value, 'no');
  assert.equal(claim.facts.limited.value, 'no');
  assert.equal(claim.facts.calculateInterest.value, 'no');

  // 4칸(배당요구일·신고 원금·집행권원 종류·집행력 취득일)만 입력해도 즉시 배당 계산 완료
  claim.demandDate = '2024-04-01';
  claim.claimedPrincipal = '30000000';
  claim.facts.titleType = fact('확정판결');
  claim.facts.titleObtainedDate = fact('2024-02-01');
  data.creditors = [{ id: 'g1', name: '일반채권자', claims: [claim] }];

  const baseReviewed = reviewDistribution(prepareCaseForReview(data));
  assert.deepEqual(baseReviewed.issues, []);
  assert.equal(baseReviewed.draft?.distributed, 30000000n);

  // 이자·비용 입력 시 interestAllowed/costAllowed 자동 보완('yes')
  claim.claimedInterest = '2000000';
  claim.claimedCosts = '500000';
  const prepared = prepareCaseForReview(data);
  const preparedClaim = prepared.creditors[0].claims[0];
  assert.equal(preparedClaim.facts.interestAllowed.value, 'yes');
  assert.equal(preparedClaim.facts.costAllowed.value, 'yes');
  const autoReviewed = reviewDistribution(prepared);
  assert.deepEqual(autoReviewed.issues, []);
  assert.equal(autoReviewed.draft?.distributed, 32500000n);

  // 명시적으로 'no' 선택 시 자동 보완하지 않고 제외
  claim.facts.interestAllowed = fact('no');
  const excludedReviewed = reviewDistribution(prepareCaseForReview(data));
  assert.deepEqual(excludedReviewed.issues, []);
  assert.equal(excludedReviewed.draft?.distributed, 30500000n);

  const { essential, advanced } = splitEssentialAndAdvanced('general', intakeFields.general);
  assert.deepEqual(advanced, []);
  assert.equal(essential[0].key, 'titleType');
});
