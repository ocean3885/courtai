const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();

const { newIntake } = load('src/lib/auction/intake.ts');
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { emptyAuctionClaimV2, validateGuidedCase } = load('src/lib/auction-distribution-v2.ts');

function fact(value) {
  return { value, status: value ? 'verified' : 'unknown', source: '검증 입력' };
}

function mortgageCreditor(id, name, securedPrincipal, maximumAmount, partialTransfer = 'yes') {
  const claim = {
    ...emptyAuctionClaimV2('q1', 'mortgage'),
    laterStatementDate: '2024-03-01',
    facts: Object.fromEntries(
      Object.entries({
        registrationDate: '2021-05-10',
        mortgageType: 'maximum',
        maximumAmount,
        securedPrincipal,
        ownAuction: 'no',
        extinguished: 'yes',
        statementFiled: 'yes',
        partialTransfer,
      }).map(([k, v]) => [k, fact(v)]),
    ),
  };
  return { id, name, claims: [claim] };
}

function derivativeCreditor(id, name, facts) {
  const claim = {
    ...emptyAuctionClaimV2('qd', 'pledgeSubrogation'),
    facts: Object.fromEntries(Object.entries(facts).map(([k, v]) => [k, fact(v)])),
  };
  return { id, name, claims: [claim] };
}

function baseCase(salePrice, creditors) {
  const data = newIntake();
  Object.assign(data, {
    caseNumber: '2024타경9200',
    ownerName: '김소유',
    location: '서울특별시 강남구',
    buildingType: 'housing',
    salePrice,
    housingValue: salePrice,
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    salePaymentDate: '2024-06-10',
    distributionDate: '2024-07-10',
    coOwned: 'no',
    creditors,
  });
  Object.assign(data.rules, {
    zone: 'seoul',
    date: data.distributionDate,
    source: '테스트 기준표',
    approval: '2024-05-01',
  });
  return data;
}

test('근저당권부 질권(pledge): 질권자가 한도까지 우선 수령하고 잔액은 원 담보권자가 수령한다', () => {
  // 매각대금 5000만원, 원 근저당 1억, 질권 한도 4000만원 -> 질권자 4000만 / 원 근저당자 1000만
  const partial = reviewDistribution(
    prepareCaseForReview(
      baseCase('50000000', [
        mortgageCreditor('c1', '국민은행', '100000000', '120000000'),
        derivativeCreditor('c2', '신한저축은행', {
          parentClaimId: 'c1:q1',
          subType: 'pledge',
          registrationDate: '2022-03-01',
          securedAmount: '40000000',
          maximumAmount: '50000000',
          derivativeSeizure: 'no',
        }),
      ]),
    ),
  );
  assert.deepEqual(partial.issues, []);
  assert.deepEqual(partial.reviews.filter((r) => r.issues.length), []);
  assert.ok(partial.draft);
  assert.equal(partial.draft.payouts.find((p) => p.name === '신한저축은행')?.amount, 40000000n);
  assert.equal(partial.draft.payouts.find((p) => p.name === '국민은행')?.amount, 10000000n);

  // 매각대금 3000만원 < 질권 한도 4000만원 -> 질권자 3000만 / 원 근저당자 0원
  const insufficient = reviewDistribution(
    prepareCaseForReview(
      baseCase('30000000', [
        mortgageCreditor('c1', '국민은행', '100000000', '120000000'),
        derivativeCreditor('c2', '신한저축은행', {
          parentClaimId: 'c1:q1',
          subType: 'pledge',
          registrationDate: '2022-03-01',
          securedAmount: '40000000',
          maximumAmount: '50000000',
          derivativeSeizure: 'no',
        }),
      ]),
    ),
  );
  assert.deepEqual(insufficient.issues, []);
  assert.ok(insufficient.draft);
  assert.equal(insufficient.draft.payouts.find((p) => p.name === '신한저축은행')?.amount, 30000000n);
  assert.equal(insufficient.draft.payouts.find((p) => p.name === '국민은행')?.amount ?? 0n, 0n);

  // 질권 채권최고액(2500만원)이 피담보채권액(4000만원)보다 작으면 채권최고액으로 제한
  const cappedByMax = reviewDistribution(
    prepareCaseForReview(
      baseCase('50000000', [
        mortgageCreditor('c1', '국민은행', '100000000', '120000000'),
        derivativeCreditor('c2', '신한저축은행', {
          parentClaimId: 'c1:q1',
          subType: 'pledge',
          registrationDate: '2022-03-01',
          securedAmount: '40000000',
          maximumAmount: '25000000',
          derivativeSeizure: 'no',
        }),
      ]),
    ),
  );
  assert.deepEqual(cappedByMax.issues, []);
  assert.equal(cappedByMax.draft.payouts.find((p) => p.name === '신한저축은행')?.amount, 25000000n);
  assert.equal(cappedByMax.draft.payouts.find((p) => p.name === '국민은행')?.amount, 25000000n);
});

test('전부대위(fullSubrogation): 원 담보권 배당액 전액을 대위변제자가 수령한다', () => {
  const data = prepareCaseForReview(
    baseCase('60000000', [
      mortgageCreditor('c1', '국민은행', '100000000', '120000000'),
      derivativeCreditor('c2', '보증기관', {
        parentClaimId: 'c1:q1',
        subType: 'fullSubrogation',
        registrationDate: '2022-08-01',
        subrogatedDate: '2022-07-20',
        derivativeSeizure: 'no',
      }),
    ]),
  );
  assert.equal(validateGuidedCase(data), true);
  const reviewed = reviewDistribution(data);
  assert.deepEqual(reviewed.issues, []);
  assert.deepEqual(reviewed.reviews.filter((r) => r.issues.length), []);
  assert.ok(reviewed.draft);
  assert.equal(reviewed.draft.distributed, 60000000n);
  assert.equal(reviewed.draft.payouts.find((p) => p.name === '보증기관')?.amount, 60000000n);
  assert.equal(reviewed.draft.payouts.find((p) => p.name === '국민은행'), undefined);
});

test('일부대위(partialSubrogation · 채권자 우선 원칙): 원 담보권 잔존 채권을 먼저 충당한 뒤 잔액을 대위변제자가 수령한다', () => {
  const runPartial = (salePrice) =>
    reviewDistribution(
      prepareCaseForReview(
        baseCase(salePrice, [
          mortgageCreditor('c1', '국민은행', '100000000', '120000000'),
          derivativeCreditor('c2', '보증기관', {
            parentClaimId: 'c1:q1',
            subType: 'partialSubrogation',
            registrationDate: '2022-08-01',
            subrogatedAmount: '40000000',
            subrogatedDate: '2022-07-20',
            priorityAgreement: 'no',
            derivativeSeizure: 'no',
          }),
        ]),
      ),
    );

  // 배당액 5000만 <= 원 담보권 잔존 6000만 -> 원 채권자 5000만 / 대위자 0원
  const r50 = runPartial('50000000');
  assert.deepEqual(r50.issues, []);
  assert.equal(r50.draft.payouts.find((p) => p.name === '국민은행')?.amount, 50000000n);
  assert.equal(r50.draft.payouts.find((p) => p.name === '보증기관')?.amount ?? 0n, 0n);

  // 배당액 8000만 -> 원 채권자 6000만 / 대위자 2000만
  const r80 = runPartial('80000000');
  assert.deepEqual(r80.issues, []);
  assert.equal(r80.draft.payouts.find((p) => p.name === '국민은행')?.amount, 60000000n);
  assert.equal(r80.draft.payouts.find((p) => p.name === '보증기관')?.amount, 20000000n);

  // 배당액 1억 -> 원 채권자 6000만 / 대위자 4000만
  const r100 = runPartial('100000000');
  assert.deepEqual(r100.issues, []);
  assert.equal(r100.draft.payouts.find((p) => p.name === '국민은행')?.amount, 60000000n);
  assert.equal(r100.draft.payouts.find((p) => p.name === '보증기관')?.amount, 40000000n);
});

test('질권·대위권 보수적 보류 경계: 특약, 압류 경합, 복수 연결, 금액 모순, 원 담보권 미체크/미연결을 보류한다', () => {
  // 1. 일부대위 우선변제 특약 있음 -> 보류
  const agreement = reviewDistribution(
    prepareCaseForReview(
      baseCase('100000000', [
        mortgageCreditor('c1', '국민은행', '100000000', '120000000'),
        derivativeCreditor('c2', '보증기관', {
          parentClaimId: 'c1:q1',
          subType: 'partialSubrogation',
          registrationDate: '2022-08-01',
          subrogatedAmount: '40000000',
          priorityAgreement: 'yes',
          derivativeSeizure: 'no',
        }),
      ]),
    ),
  );
  assert.equal(agreement.draft, undefined);
  assert.match(agreement.reviews[1].issues.join(' '), /우선변제 특약/);

  // 2. 압류·가압류 경합 -> 보류
  const seized = reviewDistribution(
    prepareCaseForReview(
      baseCase('100000000', [
        mortgageCreditor('c1', '국민은행', '100000000', '120000000'),
        derivativeCreditor('c2', '신한저축은행', {
          parentClaimId: 'c1:q1',
          subType: 'pledge',
          registrationDate: '2022-08-01',
          securedAmount: '40000000',
          derivativeSeizure: 'yes',
        }),
      ]),
    ),
  );
  assert.equal(seized.draft, undefined);
  assert.match(seized.reviews[1].issues.join(' '), /압류·가압류 경합/);

  // 3. 동일 원 담보권에 복수 질권·대위권 연결 -> 보류
  const duplicate = reviewDistribution(
    prepareCaseForReview(
      baseCase('100000000', [
        mortgageCreditor('c1', '국민은행', '100000000', '120000000'),
        derivativeCreditor('c2', '질권자1', {
          parentClaimId: 'c1:q1',
          subType: 'pledge',
          registrationDate: '2022-08-01',
          securedAmount: '30000000',
          derivativeSeizure: 'no',
        }),
        derivativeCreditor('c3', '질권자2', {
          parentClaimId: 'c1:q1',
          subType: 'pledge',
          registrationDate: '2022-09-01',
          securedAmount: '30000000',
          derivativeSeizure: 'no',
        }),
      ]),
    ),
  );
  assert.equal(duplicate.draft, undefined);
  assert.match(duplicate.reviews[0].issues.join(' '), /복수의 질권·대위권/);

  // 4. 일부대위 금액 >= 원 인정액 -> 보류
  const tooLargePartial = reviewDistribution(
    prepareCaseForReview(
      baseCase('100000000', [
        mortgageCreditor('c1', '국민은행', '100000000', '120000000'),
        derivativeCreditor('c2', '보증기관', {
          parentClaimId: 'c1:q1',
          subType: 'partialSubrogation',
          registrationDate: '2022-08-01',
          subrogatedAmount: '100000000',
          priorityAgreement: 'no',
          derivativeSeizure: 'no',
        }),
      ]),
    ),
  );
  assert.equal(tooLargePartial.draft, undefined);
  assert.match(tooLargePartial.reviews[1].issues.join(' '), /일부대위 금액은 원 담보권 인정액보다 작아야/);

  // 5. 원 담보권 partialTransfer='no' 상태에서 연결 -> 보류
  const noTransferFlag = reviewDistribution(
    prepareCaseForReview(
      baseCase('100000000', [
        mortgageCreditor('c1', '국민은행', '100000000', '120000000', 'no'),
        derivativeCreditor('c2', '보증기관', {
          parentClaimId: 'c1:q1',
          subType: 'fullSubrogation',
          registrationDate: '2022-08-01',
          derivativeSeizure: 'no',
        }),
      ]),
    ),
  );
  assert.equal(noTransferFlag.draft, undefined);
  assert.match(noTransferFlag.reviews[1].issues.join(' '), /일부 이전·질권 부기등기/);

  // 6. 원 담보권 partialTransfer='yes'인데 연결된 질권·대위권 없음 -> 기존 안전장치대로 보류 유지
  const unlinkedParent = reviewDistribution(
    prepareCaseForReview(baseCase('100000000', [mortgageCreditor('c1', '국민은행', '100000000', '120000000', 'yes')])),
  );
  assert.equal(unlinkedParent.draft, undefined);
  assert.match(unlinkedParent.reviews[0].issues.join(' '), /일부 이전·질권 부기등기/);
});

test('질권 분리 후 신고 원금이 비어 있으면 원 근저당권의 피담보 원금을 보존한다', () => {
  const { distributionEntries } = load('src/app/auction-distribution/distributionEntries.ts');
  const data = prepareCaseForReview(baseCase('50000000', [
    mortgageCreditor('c1', '은행', '100000000', '120000000'),
    derivativeCreditor('c2', '질권자', {
      parentClaimId: 'c1:q1', subType: 'pledge', registrationDate: '2022-03-01',
      registrationReceipt: '12345', securedAmount: '40000000', maximumAmount: '50000000', derivativeSeizure: 'no',
    }),
  ]));
  const { creditors: [holder, parent] } = distributionEntries(data, reviewDistribution(data));
  assert.equal(holder.maximum, 120000000n);
  assert.equal(holder.reported, 40000000n);
  assert.match(holder.reason, /2022\.03\.01\.\n제12345호/);
  assert.equal(parent.reported, 100000000n);
  assert.deepEqual(parent.parts, [100000000n, 0n, 0n]);
  assert.equal(parent.maximum, 80000000n);
  assert.equal(parent.row.claim, 60000000n);
  assert.equal(parent.row.paid, 10000000n);
  assert.equal(parent.percent, '16.67 %');
});

test('방향 A UI 연동: 질권·일부대위·전부대위 성격별 라벨·근저당권 연동 버튼·참가 근거·목록 금액을 분리 표시한다', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { newClaim } = load('src/lib/auction-intake.ts');
  const { participation } = load('src/lib/auction/participation.ts');
  const { amountLabel } = load('src/app/auction-distribution/inputGuide.ts');
  const MortgageReview = load('src/app/auction-distribution/MortgageReview.tsx').default;
  const { CaseFacts } = load('src/app/auction-distribution/CaseBasis.tsx');
  const { baseline } = load('src/lib/auction/standards.ts');

  const d0 = baseCase('50000000', [mortgageCreditor('c1', '국민은행', '100000000', '120000000', 'yes')]);
  const freshDeriv = newClaim(d0, 'pledgeSubrogation');
  assert.equal(freshDeriv.facts.derivativeSeizure?.value, 'no');

  // 1. 근저당권 partialTransfer=yes & 미연결 시 질권/일부대위/전부대위 3개 추가 버튼 노출
  const unlinkedHtml = renderToStaticMarkup(
    React.createElement(MortgageReview, {
      data: prepareCaseForReview(d0),
      claim: d0.creditors[0].claims[0],
      update: () => {},
      onAddDerivative: () => {},
      onJumpToClaim: () => {},
    }),
  );
  assert.ok(unlinkedHtml.includes('+ 질권자 추가'));
  assert.ok(unlinkedHtml.includes('+ 일부대위 추가'));
  assert.ok(unlinkedHtml.includes('+ 전부대위 추가'));

  // 2. 연결 시 근저당권 화면에 연결 카드와 편집 이동 버튼 노출
  const pledgeClaim = derivativeCreditor('c2', '신한저축은행', {
    parentClaimId: 'c1:q1',
    subType: 'pledge',
    registrationDate: '2022-03-01',
    securedAmount: '40000000',
    maximumAmount: '30000000',
    derivativeSeizure: 'no',
  });
  const dLinked = baseCase('50000000', [mortgageCreditor('c1', '국민은행', '100000000', '120000000', 'yes'), pledgeClaim]);
  const linkedMortgageHtml = renderToStaticMarkup(
    React.createElement(MortgageReview, {
      data: prepareCaseForReview(dLinked),
      claim: dLinked.creditors[0].claims[0],
      update: () => {},
      onAddDerivative: () => {},
      onJumpToClaim: () => {},
    }),
  );
  assert.ok(linkedMortgageHtml.includes('신한저축은행'));
  assert.ok(linkedMortgageHtml.includes('편집 이동 →'));

  // 3. 질권 vs 일부대위 vs 전부대위: CaseFacts 라벨·안내·원 담보권 보기 버튼 및 participation/amountLabel 확인
  const pledgeHtml = renderToStaticMarkup(
    React.createElement(CaseFacts, {
      data: dLinked,
      catalog: baseline,
      creditor: pledgeClaim,
      claim: pledgeClaim.claims[0],
      updateFact: () => {},
      onJumpToClaim: () => {},
    }),
  );
  assert.ok(pledgeHtml.includes('근저당권부 질권 (민법 §348·§353)'));
  assert.ok(pledgeHtml.includes('질권 설정 부기등기일'));
  assert.ok(pledgeHtml.includes('질권 피담보채권액'));
  assert.ok(pledgeHtml.includes('원 담보권(국민은행) 보기 →'));
  assert.equal(amountLabel(pledgeClaim.claims[0]), '30000000');
  assert.match(participation(dLinked, pledgeClaim.claims[0]).basis, /질권자|우선 수령/);

  const partialSub = derivativeCreditor('c3', '보증기관', {
    parentClaimId: 'c1:q1',
    subType: 'partialSubrogation',
    registrationDate: '2022-08-01',
    subrogatedAmount: '40000000',
    priorityAgreement: 'no',
    derivativeSeizure: 'no',
  });
  const partialHtml = renderToStaticMarkup(
    React.createElement(CaseFacts, {
      data: baseCase('50000000', [mortgageCreditor('c1', '국민은행', '100000000', '120000000', 'yes'), partialSub]),
      catalog: baseline,
      creditor: partialSub,
      claim: partialSub.claims[0],
      updateFact: () => {},
      onJumpToClaim: () => {},
    }),
  );
  assert.ok(partialHtml.includes('일부대위 · 근저당권 일부 이전 (민법 §483)'));
  assert.ok(partialHtml.includes('일부 이전 부기등기일'));
  assert.ok(partialHtml.includes('대위권에 압류·가압류 경합'));
  assert.equal(amountLabel(partialSub.claims[0]), '40000000');
  assert.match(participation(dLinked, partialSub.claims[0]).basis, /채권자 잔존 채권 충당/);

  const fullSub = derivativeCreditor('c4', '전부대위기관', {
    parentClaimId: 'c1:q1',
    subType: 'fullSubrogation',
    registrationDate: '2022-08-01',
    derivativeSeizure: 'no',
  });
  assert.equal(amountLabel(fullSub.claims[0]), '');
  assert.match(participation(dLinked, fullSub.claims[0]).basis, /전액 승계/);
});
