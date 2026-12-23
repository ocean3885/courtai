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
const { amountLabel, caseGuide, claimGuide } = load('src/app/auction-distribution/inputGuide.ts');
const { participation } = load('src/lib/auction/participation.ts');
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

test('상가건물임차인 프리셋·필드 배치·실시간 환산보증금·건물유형·레거시 신고액·종기 후 임차권등기 없음 SSR 확인', () => {
  const { essential, advanced } = splitEssentialAndAdvanced('commercialTenant', intakeFields.commercialTenant);
  assert.deepEqual(
    essential.map((f) => f.key),
    [
      'depositAmount',
      'monthlyRent',
      'rentArrears',
      'deliveryDate',
      'businessApplicationDate',
      'fixedDate',
      'fixedDateIssuer',
      'possessionMaintained',
      'registrationMaintained',
      'leaseRegistrationDate',
      'leaseExtinguished',
      'preservedUntilRegistration',
      'priorLease',
    ],
  );
  assert.deepEqual(
    advanced.map((f) => f.key),
    ['contractDate', 'smallThreshold', 'smallLimit', 'uniformLimits', 'commercialLimit'],
  );

  const baseData = {
    ...newIntake(),
    salePrice: '300000000',
    coOwned: 'no',
    location: '서울특별시',
    buildingType: 'commercial',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    distributionDate: '2024-07-10',
  };
  baseData.rules.zone = 'seoul';
  baseData.rules.date = '2024-07-10';

  // 1. 신규 프리셋 확인
  const fresh = newClaim(baseData, 'commercialTenant');
  assert.equal(fresh.facts.possessionMaintained.value, 'yes');
  assert.equal(fresh.facts.registrationMaintained.value, 'yes');
  assert.equal(fresh.facts.priorLease.value, 'no');

  const renderCommercial = (claim, dataPatch = {}, props = {}) => {
    const creditor = { id: 'c1', name: '상가임차인', claims: [claim] };
    const data = { ...baseData, ...dataPatch, creditors: dataPatch.creditors ?? [creditor] };
    return renderToStaticMarkup(
      React.createElement(CaseFacts, {
        data,
        catalog: baseline,
        creditor,
        claim,
        updateFact: () => {},
        onChangeBuildingType: () => {},
        onClearLegacyClaimed: () => {},
        ...props,
      }),
    );
  };

  // 2. 소액임차인 범위 이내 실시간 환산보증금 요약·라벨·힌트 확인
  const smallClaim = {
    ...fresh,
    demandDate: '2024-03-01',
    facts: {
      ...fresh.facts,
      depositAmount: fact('30000000'),
      monthlyRent: fact('300000'),
      rentArrears: fact('2000000'),
      fixedDate: fact('2022-05-01'),
    },
  };
  const smallHtml = renderCommercial(smallClaim);
  assert.match(smallHtml, /월 차임 \(선택\)/);
  assert.match(smallHtml, /연체 차임 \(선택\)/);
  assert.match(smallHtml, /사업자등록 유지 여부/);
  assert.match(smallHtml, /선행 임차권등기 후 임차/);
  assert.match(smallHtml, /관할 세무서장/);
  assert.match(smallHtml, /환산보증금 60,000,000원/);
  assert.match(smallHtml, /소액임차인 범위 이내/);
  assert.match(smallHtml, /배당 대상 보증금 28,000,000원/);
  assert.doesNotMatch(smallHtml, /임차권등기 없음 \(종기 후 배당요구/);
  assert.doesNotMatch(smallHtml, /이전 신고액 비우기/);

  // 3. 환산보증금 적용 상한 초과 경고
  const overClaim = {
    ...fresh,
    facts: {
      ...fresh.facts,
      depositAmount: fact('500000000'),
      monthlyRent: fact('5000000'),
    },
  };
  const overHtml = renderCommercial(overClaim);
  assert.match(overHtml, /환산보증금 1,000,000,000원/);
  assert.match(overHtml, /적용 범위 초과/);
  assert.match(overHtml, /매수인 인수 여부 또는 집행권원 기반 일반채권 참가/);

  // 4. 건물 유형 불일치 원클릭 전환 배너 + caseGuide 감지
  const mismatchHtml = renderCommercial(smallClaim, { buildingType: 'housing' });
  assert.match(mismatchHtml, /건물 유형을 &#x27;상가건물&#x27;로 변경/);
  assert.ok(
    caseGuide({ ...baseData, buildingType: 'housing', creditors: [{ id: 'c1', name: '상가임차인', claims: [smallClaim] }] }, []).includes(
      '건물 유형',
    ),
  );

  // 5. 레거시 claimedPrincipal 불일치 배너 표시
  const legacyClaim = {
    ...smallClaim,
    claimedPrincipal: '30000000',
  };
  const legacyHtml = renderCommercial(legacyClaim);
  assert.match(legacyHtml, /이전 신고액 비우기/);

  // 6. 종기 후 배당요구 시 '임차권등기 없음' 체크박스 노출 및 notApplicable 설정 시 배당 제외 확인
  const lateClaim = {
    ...fresh,
    demandDate: '2024-05-01',
    facts: {
      ...fresh.facts,
      depositAmount: fact('40000000'),
      deliveryDate: fact('2022-03-01'),
      businessApplicationDate: fact('2022-03-01'),
      fixedDate: fact('2022-03-02'),
      fixedDateIssuer: fact('관할 세무서'),
    },
  };
  const lateHtml = renderCommercial(lateClaim);
  assert.match(lateHtml, /임차권등기 없음 \(종기 후 배당요구 · 배당 제외 확인\)/);
  const lateExcluded = {
    ...lateClaim,
    facts: {
      ...lateClaim.facts,
      leaseRegistrationDate: { value: '', status: 'notApplicable', source: '' },
    },
  };
  const reviewedExcluded = reviewDistribution(
    prepareCaseForReview({
      ...baseData,
      creditors: [{ id: 'c1', name: '종기후상가', claims: [lateExcluded] }],
    }),
  );
  assert.equal(reviewedExcluded.reviews[0].issues.length, 0);
  assert.equal(reviewedExcluded.reviews[0].excluded, true);

  // 7. 임차권등기일만 입력 시 '본인 등기까지 기존 대항요건 유지' 숨김 + 대항요건 날짜 '(선택)' 표시
  const leaseRegOnly = {
    ...fresh,
    facts: {
      ...fresh.facts,
      leaseRegistrationDate: fact('2023-06-01'),
    },
  };
  const leaseRegOnlyHtml = renderCommercial(leaseRegOnly);
  assert.match(leaseRegOnlyHtml, /본인 임차권등기의 매각 소멸/);
  assert.doesNotMatch(leaseRegOnlyHtml, /본인 등기까지 기존 대항요건 유지/);
  assert.match(leaseRegOnlyHtml, /건물 인도·점유 시작일 \(선택\)/);
  assert.match(leaseRegOnlyHtml, /사업자등록 신청일 \(선택\)/);
  assert.match(leaseRegOnlyHtml, /확정일자 \(선택\)/);

  const leaseRegWithPrior = {
    ...leaseRegOnly,
    facts: {
      ...leaseRegOnly.facts,
      deliveryDate: fact('2021-03-01'),
    },
  };
  const leaseRegWithPriorHtml = renderCommercial(leaseRegWithPrior);
  assert.match(leaseRegWithPriorHtml, /본인 등기까지 기존 대항요건 유지/);

  // 8. amountLabel은 보증금 증액·연체차임 공제 후 순보증금을 반영
  assert.equal(amountLabel(smallClaim), '28000000');
  assert.equal(
    amountLabel({
      ...smallClaim,
      events: [{ id: 'e1', kind: 'depositIncrease', amount: '10000000', date: '2023-05-01', note: '', source: '계약서' }],
    }),
    '38000000',
  );
});

test('동일 채권자의 상가건물임차인과 일반채권은 중복 채권으로 감지하고 식별번호로 구분한다', () => {
  const data = {
    ...newIntake(),
    salePrice: '200000000',
    coOwned: 'no',
    location: '서울특별시',
    buildingType: 'commercial',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    distributionDate: '2024-07-10',
  };
  data.rules.zone = 'seoul';
  data.rules.date = '2024-07-10';

  const shop = {
    ...newClaim(data, 'commercialTenant'),
    demandDate: '2024-03-01',
    facts: {
      ...newClaim(data, 'commercialTenant').facts,
      depositAmount: fact('50000000'),
      deliveryDate: fact('2022-03-01'),
      businessApplicationDate: fact('2022-03-01'),
      fixedDate: fact('2022-03-02'),
      fixedDateIssuer: fact('관할 세무서'),
    },
  };
  const general = {
    ...newClaim(data, 'general'),
    demandDate: '2024-03-01',
    claimedPrincipal: '50000000',
    facts: {
      ...newClaim(data, 'general').facts,
      titleType: fact('확정판결'),
      titleObtainedDate: fact('2024-02-01'),
      principalOnly: fact('yes'),
    },
  };
  data.creditors = [
    { id: 'c1', name: '김상가', claims: [shop] },
    { id: 'c2', name: '김상가', claims: [general] },
  ];

  const duplicateReviewed = reviewDistribution(prepareCaseForReview(data));
  assert.equal(duplicateReviewed.draft, undefined);
  assert.ok(duplicateReviewed.reviews.every((r) => r.issues.some((m) => m.includes('중복 채권 가능성'))));

  shop.debtKey = 'lease-deposit';
  general.debtKey = 'other-loan';
  const distinctReviewed = reviewDistribution(prepareCaseForReview(data));
  assert.deepEqual(distinctReviewed.issues, []);
  assert.equal(distinctReviewed.draft?.distributed, 100000000n);
});

test('후순위 주거용 전세권 당연배당(근저당·동일자 접수번호·조세압류) 및 최선순위/임차권 경계 확인', () => {
  const makeBase = (creditors) => {
    const data = {
      ...newIntake(),
      salePrice: '100000000',
      coOwned: 'no',
      location: '서울특별시',
      buildingType: 'housing',
      ownerName: '김소유',
      firstRegistrationDate: '2024-01-10',
      demandDeadline: '2024-04-10',
      salePaymentDate: '2024-06-10',
      distributionDate: '2024-07-10',
      creditors,
    };
    data.rules.zone = 'seoul';
    data.rules.date = '2024-07-10';
    return data;
  };
  const makeMortgage = (id, name, regDate, amount, receipt = '') => {
    const c = {
      ...newClaim(newIntake(), 'mortgage'),
      laterStatementDate: '2024-03-01',
      facts: {
        ...newClaim(newIntake(), 'mortgage').facts,
        registrationDate: fact(regDate),
        ...(receipt ? { registrationReceipt: fact(receipt) } : {}),
        maximumAmount: fact(amount),
        securedPrincipal: fact(amount),
      },
    };
    return { id, name, claims: [c] };
  };
  const makeJeonse = (id, name, regDate, deposit, extraFacts = {}, patch = {}) => {
    const base = newClaim({ ...newIntake(), buildingType: 'housing' }, 'jeonse');
    const c = {
      ...base,
      ...patch,
      facts: {
        ...base.facts,
        registrationDate: fact(regDate),
        depositAmount: fact(deposit),
        ...Object.fromEntries(Object.entries(extraFacts).map(([k, v]) => [k, fact(v)])),
      },
    };
    return { id, name, claims: [c] };
  };

  // 1. 선순위 근저당권 이후 설정된 후순위 전세권 -> 배당요구일 없이 당연배당
  const juniorCase = makeBase([
    makeMortgage('m1', '국민은행', '2020-05-01', '60000000'),
    makeJeonse('j1', '김전세', '2021-06-01', '50000000'),
  ]);
  const juniorClaim = juniorCase.creditors[1].claims[0];
  const entry = participation(juniorCase, juniorClaim);
  assert.equal(entry.juniorJeonse, true);
  assert.equal(entry.optional, true);
  assert.equal(entry.registered, true);
  assert.equal(entry.basis, '후순위 전세권 (매각 소멸)');
  assert.deepEqual(claimGuide(juniorClaim, juniorCase, baseline), []);

  const juniorReviewed = reviewDistribution(prepareCaseForReview(juniorCase));
  assert.deepEqual(juniorReviewed.issues, []);
  assert.deepEqual(juniorReviewed.reviews.flatMap((r) => r.issues), []);
  assert.equal(juniorReviewed.draft?.payouts.find((p) => p.name === '국민은행')?.amount, 60000000n);
  assert.equal(juniorReviewed.draft?.payouts.find((p) => p.name === '김전세')?.amount, 40000000n);
  const jeonseRow = juniorReviewed.draft.rows.find((r) => r.name === '김전세');
  assert.equal(distributionReason(jeonseRow, juniorClaim), '주거용 전세권\n2021.06.01.');

  // 2. 동일자 근저당(101호) + 전세권(102호) -> 후순위 당연배당
  const sameDayJunior = makeBase([
    makeMortgage('m1', '국민은행', '2021-05-01', '60000000', '101'),
    makeJeonse('j1', '김전세', '2021-05-01', '50000000', { registrationReceipt: '102' }),
  ]);
  assert.equal(participation(sameDayJunior, sameDayJunior.creditors[1].claims[0]).juniorJeonse, true);
  const sameDayJuniorRes = reviewDistribution(prepareCaseForReview(sameDayJunior));
  assert.deepEqual(sameDayJuniorRes.issues, []);
  assert.equal(sameDayJuniorRes.draft?.payouts.find((p) => p.name === '김전세')?.amount, 40000000n);

  // 3. 동일자 전세권(101호) + 근저당(102호) -> 최선순위 전세권이므로 배당요구일 필수
  const sameDaySenior = makeBase([
    makeMortgage('m1', '국민은행', '2021-05-01', '60000000', '102'),
    makeJeonse('j1', '김전세', '2021-05-01', '50000000', { registrationReceipt: '101' }),
  ]);
  assert.equal(participation(sameDaySenior, sameDaySenior.creditors[1].claims[0]).juniorJeonse, false);
  assert.ok(claimGuide(sameDaySenior.creditors[1].claims[0], sameDaySenior, baseline).includes('배당요구일'));
  const sameDaySeniorRes = reviewDistribution(prepareCaseForReview(sameDaySenior));
  assert.equal(sameDaySeniorRes.draft, undefined);
  assert.match(sameDaySeniorRes.reviews[1].issues.join(' '), /선순위 전세권은 배당요구 종기 내 배당요구일이 필요합니다/);

  // 4. 선순위 주택임차인은 말소기준권리가 아니므로 전세권 배당요구 필수
  const tenantBase = newClaim(newIntake(), 'housingTenant');
  const withPriorTenant = makeBase([
    {
      id: 'h1',
      name: '이임차',
      claims: [
        {
          ...tenantBase,
          demandDate: '2024-03-01',
          facts: {
            ...tenantBase.facts,
            depositAmount: fact('30000000'),
            deliveryDate: fact('2020-01-01'),
            moveInDate: fact('2020-01-01'),
            fixedDate: fact('2020-01-02'),
          },
        },
      ],
    },
    makeJeonse('j1', '김전세', '2021-06-01', '50000000'),
  ]);
  assert.equal(participation(withPriorTenant, withPriorTenant.creditors[1].claims[0]).juniorJeonse, false);

  // 5. 선순위 국세 압류 이후 설정된 후순위 전세권 -> 당연배당
  const taxClaim = newClaim({ ...newIntake(), ownerName: '김소유' }, 'nationalTax');
  const withPriorTaxSeizure = makeBase([
    {
      id: 't1',
      name: '강남세무서',
      claims: [
        {
          ...taxClaim,
          facts: {
            ...taxClaim.facts,
            taxItem: fact('소득세'),
            statutoryDate: fact('2020-03-01'),
            seizureKind: fact('first'),
            seizureDate: fact('2020-06-01'),
            taxPrincipal: fact('10000000'),
            collectionRequestDate: fact('2024-03-01'),
            collectionAmount: fact('10000000'),
          },
        },
      ],
    },
    makeJeonse('j1', '김전세', '2021-06-01', '50000000'),
  ]);
  assert.equal(participation(withPriorTaxSeizure, withPriorTaxSeizure.creditors[1].claims[0]).juniorJeonse, true);
  const taxSeizureRes = reviewDistribution(prepareCaseForReview(withPriorTaxSeizure));
  assert.deepEqual(taxSeizureRes.issues, []);
  assert.equal(taxSeizureRes.draft?.payouts.find((p) => p.name === '김전세')?.amount, 50000000n);

  // 6. 후순위 전세권에 매수인 인수('yes') 입력 시 모순 보류
  const contradiction = makeBase([
    makeMortgage('m1', '국민은행', '2020-05-01', '60000000'),
    makeJeonse('j1', '김전세', '2021-06-01', '50000000', { survivesSale: 'yes' }),
  ]);
  const contradictionRes = reviewDistribution(prepareCaseForReview(contradiction));
  assert.equal(contradictionRes.draft, undefined);
  assert.match(contradictionRes.reviews[1].issues.join(' '), /후순위 전세권은 매각으로 당연 소멸합니다/);
});

test('전세권 프리셋·접수번호 접힘·amountLabel·CaseFacts SSR·세분화 오류 및 중복 채권 감지 확인', () => {
  const { essential, advanced } = splitEssentialAndAdvanced('jeonse', intakeFields.jeonse);
  assert.deepEqual(
    essential.map((f) => f.key),
    ['registrationDate', 'depositAmount', 'residential', 'survivesSale', 'alsoTenant', 'propertyScope'],
  );
  assert.deepEqual(
    advanced.map((f) => f.key),
    ['registrationReceipt'],
  );

  const baseData = {
    ...newIntake(),
    salePrice: '150000000',
    coOwned: 'no',
    location: '서울특별시',
    buildingType: 'housing',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    distributionDate: '2024-07-10',
  };
  baseData.rules.zone = 'seoul';
  baseData.rules.date = '2024-07-10';

  const fresh = newClaim(baseData, 'jeonse');
  assert.equal(fresh.facts.residential.value, 'yes');
  assert.equal(fresh.facts.survivesSale.value, 'no');
  assert.equal(fresh.facts.alsoTenant.value, 'no');
  assert.equal(fresh.facts.propertyScope.value, '건물 전체');

  // amountLabel은 min(전세금, 실제 신고액) 반영
  const capped = {
    ...fresh,
    claimedPrincipal: '35000000',
    facts: { ...fresh.facts, registrationDate: fact('2021-06-01'), depositAmount: fact('50000000') },
  };
  assert.equal(amountLabel(capped), '35000000');
  assert.equal(amountLabel({ ...capped, claimedPrincipal: '60000000' }), '50000000');

  // CaseFacts SSR: 최선순위 배너, 전세금 초과 신고 안내, 건물 유형 불일치 배너, 레거시 이자·비용 배너
  const overClaim = {
    ...capped,
    claimedPrincipal: '60000000',
    claimedInterest: '2000000',
    demandDate: '2024-03-01',
  };
  const creditor = { id: 'j1', name: '김전세', claims: [overClaim] };
  const seniorHtml = renderToStaticMarkup(
    React.createElement(CaseFacts, {
      data: { ...baseData, buildingType: 'commercial', creditors: [creditor] },
      catalog: baseline,
      creditor,
      claim: overClaim,
      updateFact: () => {},
      onChangeBuildingType: () => {},
      onClearLegacyClaimed: () => {},
    }),
  );
  assert.match(seniorHtml, /최선순위 전세권 · 종기 내 배당요구 시 소멸/);
  assert.match(seniorHtml, /배당요구 필수/);
  assert.match(seniorHtml, /건물 유형을 &#x27;주택&#x27;으로 변경/);
  assert.match(seniorHtml, /이자·비용 비우기/);
  assert.match(seniorHtml, /실제 신고액이 전세금을 12,000,000원 초과해/);

  // 후순위 전세권 SSR 배너
  const priorMortgage = {
    ...newClaim(baseData, 'mortgage'),
    laterStatementDate: '2024-03-01',
    facts: {
      ...newClaim(baseData, 'mortgage').facts,
      registrationDate: fact('2020-05-01'),
      maximumAmount: fact('60000000'),
      securedPrincipal: fact('60000000'),
    },
  };
  const juniorHtml = renderToStaticMarkup(
    React.createElement(CaseFacts, {
      data: {
        ...baseData,
        creditors: [
          { id: 'm1', name: '국민은행', claims: [priorMortgage] },
          { id: 'j1', name: '김전세', claims: [capped] },
        ],
      },
      catalog: baseline,
      creditor: { id: 'j1', name: '김전세', claims: [capped] },
      claim: capped,
      updateFact: () => {},
    }),
  );
  assert.match(juniorHtml, /후순위 전세권 · 매각 소멸\(당연배당\)/);
  assert.match(juniorHtml, /당연배당 · 배당요구 선택/);

  // 세분화된 오류 메시지 확인 (비주거용 / 임차인 중첩)
  const nonRes = {
    ...capped,
    demandDate: '2024-03-01',
    facts: { ...capped.facts, residential: fact('no') },
  };
  const nonResReview = reviewDistribution(
    prepareCaseForReview({ ...baseData, creditors: [{ id: 'j1', name: '김전세', claims: [nonRes] }] }),
  );
  assert.match(nonResReview.reviews[0].issues.join(' '), /비주거용 전세권은 자동 배당 계산을 지원하지 않으므로/);

  const alsoTenantClaim = {
    ...capped,
    demandDate: '2024-03-01',
    facts: { ...capped.facts, alsoTenant: fact('yes') },
  };
  const alsoReview = reviewDistribution(
    prepareCaseForReview({ ...baseData, creditors: [{ id: 'j1', name: '김전세', claims: [alsoTenantClaim] }] }),
  );
  assert.match(alsoReview.reviews[0].issues.join(' '), /임차인 지위와 중첩된 전세권/);

  // 동일 채권자 전세권 + 일반채권 중복 감지 및 debtKey 구분
  const jeonseNoClaimed = {
    ...fresh,
    demandDate: '2024-03-01',
    facts: { ...fresh.facts, registrationDate: fact('2021-06-01'), depositAmount: fact('50000000') },
  };
  const general = {
    ...newClaim(baseData, 'general'),
    demandDate: '2024-03-01',
    claimedPrincipal: '20000000',
    facts: {
      ...newClaim(baseData, 'general').facts,
      titleType: fact('확정판결'),
      titleObtainedDate: fact('2024-02-01'),
      principalOnly: fact('yes'),
    },
  };
  const dupData = {
    ...baseData,
    creditors: [
      { id: 'c1', name: '김전세', claims: [jeonseNoClaimed] },
      { id: 'c2', name: '김전세', claims: [general] },
    ],
  };
  const dupRes = reviewDistribution(prepareCaseForReview(dupData));
  assert.equal(dupRes.draft, undefined);
  assert.ok(dupRes.reviews.every((r) => r.issues.some((m) => m.includes('중복 채권 가능성'))));

  jeonseNoClaimed.debtKey = 'jeonse-1';
  general.debtKey = 'loan-1';
  const resolvedRes = reviewDistribution(prepareCaseForReview(dupData));
  assert.deepEqual(resolvedRes.issues, []);
  assert.equal(resolvedRes.draft?.distributed, 70000000n);
});

test('공과금·보험료 비추정 유지·amountLabel·기관명 사용·레거시 신고액·선행압류·종기 후 제외·복수 공과금·중복 감지 확인', () => {
  const baseData = {
    ...newIntake(),
    salePrice: '100000000',
    coOwned: 'no',
    ownerName: '김소유',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    distributionDate: '2024-07-10',
  };

  // 1. hasPreference는 자동 추정하지 않음
  const fresh = newClaim(baseData, 'publicCharge');
  assert.equal(fresh.facts.hasPreference, undefined);

  // 2. amountLabel은 원금 + 가산액 합계를 표시
  const withSurcharge = {
    ...fresh,
    facts: {
      legalBasis: fact('국민건강보험료'),
      hasPreference: fact('yes'),
      dueDate: fact('2023-06-01'),
      chargePrincipal: fact('2000000'),
      surcharge: fact('150000'),
      collectionRequestDate: fact('2024-03-01'),
    },
  };
  assert.equal(amountLabel(withSurcharge), '2150000');
  assert.equal(amountLabel({ ...withSurcharge, facts: { ...withSurcharge.facts, surcharge: fact('') } }), '2000000');

  const renderCharge = (claim, dataPatch = {}) => {
    const creditor = { id: 'p1', name: '국민건강보험공단', claims: [claim] };
    const data = { ...baseData, ...dataPatch, creditors: dataPatch.creditors ?? [creditor] };
    return renderToStaticMarkup(
      React.createElement(CaseFacts, {
        data,
        catalog: baseline,
        creditor,
        claim,
        updateFact: () => {},
        onClearLegacyClaimed: () => {},
      }),
    );
  };

  // 3. 정상 상태 SSR: 라벨·합계·기관명 사용 버튼 표시, 종기 내이므로 압류등기 없음 체크박스 미표시
  const normalHtml = renderCharge(withSurcharge);
  assert.match(normalHtml, /가산액 \(선택\)/);
  assert.match(normalHtml, /압류등기일 \(선택\)/);
  assert.match(normalHtml, /기관명 사용/);
  assert.match(normalHtml, /청구 합계 2,150,000원 \(원금 2,000,000원 \+ 가산액 150,000원\)/);
  assert.doesNotMatch(normalHtml, /압류등기 없음 \(종기 후 교부청구/);
  assert.doesNotMatch(normalHtml, /이전 신고액 비우기/);

  // 4. 레거시 claimedPrincipal 불일치 배너
  const legacyHtml = renderCharge({ ...withSurcharge, claimedPrincipal: '2000000' });
  assert.match(legacyHtml, /이전 신고액 비우기/);

  // 5. 종기 후 교부청구 시 '압류등기 없음' 체크박스 노출 및 notApplicable 확인 시 배당 제외
  const lateCharge = {
    ...withSurcharge,
    facts: {
      ...withSurcharge.facts,
      agency: fact('국민건강보험공단'),
      collectionRequestDate: fact('2024-05-01'),
    },
  };
  const lateHtml = renderCharge(lateCharge);
  assert.match(lateHtml, /압류등기 없음 \(종기 후 교부청구 · 배당 제외 확인\)/);
  const lateExcluded = {
    ...lateCharge,
    facts: {
      ...lateCharge.facts,
      seizureDate: { value: '', status: 'notApplicable', source: '' },
    },
  };
  const excludedRes = reviewDistribution(
    prepareCaseForReview({
      ...baseData,
      creditors: [{ id: 'p1', name: '국민건강보험공단', claims: [lateExcluded] }],
    }),
  );
  assert.equal(excludedRes.reviews[0].issues.length, 0);
  assert.equal(excludedRes.reviews[0].excluded, true);

  // 6. 개시 전 압류 체납 구분: 교부청구일 (선택), 합계 불일치 경고
  const earlySeizure = {
    ...withSurcharge,
    facts: {
      ...withSurcharge.facts,
      agency: fact('국민건강보험공단'),
      seizureDate: fact('2023-10-01'),
      seizedArrears: fact('1500000'),
      laterArrears: fact('500000'),
      collectionRequestDate: fact(''),
    },
  };
  const earlyHtml = renderCharge(earlySeizure);
  assert.match(earlyHtml, /교부청구일 \(선택\)/);
  assert.match(earlyHtml, /개시 전 압류/);
  assert.match(earlyHtml, /원금·가산액 합계\(2,150,000원\)와 다릅니다/);

  // 7. 복수 공과금 경고 배너
  const multiHtml = renderCharge(withSurcharge, {
    creditors: [
      { id: 'p1', name: '국민건강보험공단', claims: [withSurcharge] },
      { id: 'p2', name: '근로복지공단', claims: [{ ...withSurcharge, id: 'p2-claim' }] },
    ],
  });
  assert.match(multiHtml, /사건 내 공과금이 2건입니다/);

  // 8. hasPreference='no' 세분화 오류 메시지
  const noPref = {
    ...withSurcharge,
    facts: {
      ...withSurcharge.facts,
      agency: fact('국민건강보험공단'),
      hasPreference: fact('no'),
    },
  };
  const noPrefRes = reviewDistribution(
    prepareCaseForReview({
      ...baseData,
      creditors: [{ id: 'p1', name: '국민건강보험공단', claims: [noPref] }],
    }),
  );
  assert.match(noPrefRes.reviews[0].issues.join(' '), /우선변제 규정이 없는 공과금은 자동 배당 계산 대상이 아니므로/);

  // 9. 동일 기관 공과금 + 일반채권 중복 감지 및 debtKey 구분
  const validCharge = {
    ...withSurcharge,
    facts: { ...withSurcharge.facts, agency: fact('국민건강보험공단') },
  };
  const general = {
    ...newClaim(baseData, 'general'),
    demandDate: '2024-03-01',
    claimedPrincipal: '1000000',
    facts: {
      ...newClaim(baseData, 'general').facts,
      titleType: fact('확정판결'),
      titleObtainedDate: fact('2024-02-01'),
      principalOnly: fact('yes'),
    },
  };
  const dupData = {
    ...baseData,
    creditors: [
      { id: 'c1', name: '국민건강보험공단', claims: [validCharge] },
      { id: 'c2', name: '국민건강보험공단', claims: [general] },
    ],
  };
  const dupRes = reviewDistribution(prepareCaseForReview(dupData));
  assert.equal(dupRes.draft, undefined);
  assert.ok(dupRes.reviews.every((r) => r.issues.some((m) => m.includes('중복 채권 가능성'))));

  validCharge.debtKey = 'health-insurance';
  general.debtKey = 'other-judgment';
  const resolvedRes = reviewDistribution(prepareCaseForReview(dupData));
  assert.deepEqual(resolvedRes.issues, []);
  assert.equal(resolvedRes.draft?.distributed, 3150000n);
});
