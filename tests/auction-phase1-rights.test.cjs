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

function makeCreditor(id, name, kind, facts, patch = {}) {
  const claim = {
    ...emptyAuctionClaimV2(`claim-${id}`, kind),
    ...patch,
    facts: Object.fromEntries(Object.entries(facts).map(([k, v]) => [k, fact(v)])),
  };
  return { id, name, claims: [claim] };
}

function baseCase(creditors, changes = {}) {
  const data = newIntake();
  Object.assign(data, {
    caseNumber: '2024타경9001',
    ownerName: '김소유',
    location: '서울특별시 강남구',
    buildingType: 'housing',
    salePrice: '100000000',
    housingValue: '100000000',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    salePaymentDate: '2024-06-10',
    distributionDate: '2024-07-10',
    coOwned: 'no',
    creditors,
    ...changes,
  });
  Object.assign(data.rules, {
    zone: 'seoul',
    date: data.distributionDate,
    source: '테스트 기준표',
    approval: '2024-05-01',
  });
  return data;
}

test('담보가등기: 선순위 담보가등기는 저당권과 동일 순위(같은 날 접수번호 포함)로 배당된다', () => {
  const raw = baseCase(
    [
      makeCreditor('c1', '가등기권자', 'securityRegistration', {
        registrationDate: '2021-05-10',
        registrationReceipt: '100',
        isSecurity: 'yes',
        reportDate: '2024-03-01',
        securedAmount: '60000000',
      }),
      makeCreditor('c2', '국민은행', 'mortgage', {
        registrationDate: '2021-05-10',
        registrationReceipt: '200',
        mortgageType: 'maximum',
        maximumAmount: '80000000',
        securedPrincipal: '60000000',
        ownAuction: 'no',
        extinguished: 'yes',
        statementFiled: 'yes',
        partialTransfer: 'no',
      }, { laterStatementDate: '2024-03-01' }),
      makeCreditor('c3', '박일반', 'general', {
        titleType: '집행력 있는 정본',
        executoryCopy: 'yes',
        titleObtainedDate: '2023-05-01',
        ordinaryRight: 'yes',
        principalOnly: 'yes',
        limited: 'no',
      }, { claimedPrincipal: '20000000', demandDate: '2024-03-01' }),
    ],
    { salePrice: '80000000', housingValue: '80000000' },
  );

  const prepared = prepareCaseForReview(raw);
  assert.equal(validateGuidedCase(prepared), true);
  const reviewed = reviewDistribution(prepared);
  assert.deepEqual(reviewed.issues, []);
  assert.deepEqual(
    reviewed.reviews.filter((r) => r.issues.length > 0),
    [],
  );
  assert.ok(reviewed.draft);
  assert.equal(reviewed.draft.payouts.find((p) => p.name === '가등기권자')?.amount, 60000000n);
  assert.equal(reviewed.draft.payouts.find((p) => p.name === '국민은행')?.amount, 20000000n);
  assert.equal(reviewed.draft.payouts.find((p) => p.name === '박일반')?.amount ?? 0n, 0n);
});

test('담보가등기: 보전가등기(isSecurity=no), 개시 후 설정, 신고일 누락은 보류되고, 기한 도과는 제외된다', () => {
  const preserve = reviewDistribution(
    prepareCaseForReview(
      baseCase([
        makeCreditor('c1', '보전가등기', 'securityRegistration', {
          registrationDate: '2021-05-10',
          isSecurity: 'no',
          reportDate: '2024-03-01',
          securedAmount: '50000000',
        }),
      ]),
    ),
  );
  assert.equal(preserve.draft, undefined);
  assert.match(preserve.reviews[0].issues.join(' '), /보전가등기/);

  const postOpening = reviewDistribution(
    prepareCaseForReview(
      baseCase([
        makeCreditor('c1', '후행가등기', 'securityRegistration', {
          registrationDate: '2024-02-01',
          isSecurity: 'yes',
          reportDate: '2024-03-01',
          securedAmount: '50000000',
        }),
      ]),
    ),
  );
  assert.equal(postOpening.draft, undefined);
  assert.match(postOpening.reviews[0].issues.join(' '), /개시결정 등기 이후/);

  const missingReport = reviewDistribution(
    prepareCaseForReview(
      baseCase([
        makeCreditor('c1', '미신고가등기', 'securityRegistration', {
          registrationDate: '2021-05-10',
          isSecurity: 'yes',
          securedAmount: '50000000',
        }),
      ]),
    ),
  );
  assert.equal(missingReport.draft, undefined);
  assert.match(missingReport.reviews[0].issues.join(' '), /채권신고일/);

  const lateReport = reviewDistribution(
    prepareCaseForReview(
      baseCase([
        makeCreditor('c1', '지연신고가등기', 'securityRegistration', {
          registrationDate: '2021-05-10',
          isSecurity: 'yes',
          reportNoticeDate: '2024-01-15',
          reportDeadline: '2024-02-15',
          reportDate: '2024-02-20',
          securedAmount: '50000000',
        }),
        makeCreditor('c2', '일반채권자', 'general', {
          titleType: '집행력 있는 정본',
          executoryCopy: 'yes',
          titleObtainedDate: '2023-05-01',
          ordinaryRight: 'yes',
          principalOnly: 'yes',
          limited: 'no',
        }, { claimedPrincipal: '40000000', demandDate: '2024-03-01' }),
      ]),
    ),
  );
  assert.equal(lateReport.reviews[0].excluded, true);
  assert.ok(lateReport.draft);
  assert.equal(lateReport.draft.payouts.find((p) => p.name === '지연신고가등기'), undefined);
  assert.equal(lateReport.draft.payouts.find((p) => p.name === '일반채권자')?.amount, 40000000n);
});

test('담보가등기: 신고 원금(claimedPrincipal)이 피담보채권액보다 적으면 신고 원금 한도로 인정한다', () => {
  const reviewed = reviewDistribution(
    prepareCaseForReview(
      baseCase([
        makeCreditor(
          'c1',
          '가등기권자',
          'securityRegistration',
          {
            registrationDate: '2021-05-10',
            isSecurity: 'yes',
            reportDate: '2024-03-01',
            securedAmount: '60000000',
          },
          { claimedPrincipal: '45000000' },
        ),
      ]),
    ),
  );
  assert.deepEqual(reviewed.issues, []);
  assert.equal(reviewed.reviews[0].admitted, 45000000n);
  assert.equal(reviewed.draft.distributed, 45000000n);
});

test('담보가등기 입력 구성: 기본값 프리셋·신고 기한 노출·실제 신고액 상한·참가 근거 안내를 확인한다', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { newClaim } = load('src/lib/auction-intake.ts');
  const { intakeFields } = load('src/lib/auction-distribution-v2.ts');
  const { splitEssentialAndAdvanced } = load('src/app/auction-distribution/claimGroups.ts');
  const { participation } = load('src/lib/auction/participation.ts');
  const { amountLabel } = load('src/app/auction-distribution/inputGuide.ts');
  const { CaseFacts } = load('src/app/auction-distribution/CaseBasis.tsx');
  const { Field } = load('src/app/auction-distribution/IntakeFields.tsx');
  const { baseline } = load('src/lib/auction/standards.ts');

  const d = baseCase([]);
  const fresh = newClaim(d, 'securityRegistration');
  assert.equal(fresh.facts.isSecurity?.value, 'yes');

  const { essential, advanced } = splitEssentialAndAdvanced('securityRegistration', intakeFields.securityRegistration);
  assert.deepEqual(
    essential.map((f) => f.key),
    ['registrationDate', 'isSecurity', 'reportDate', 'reportDeadline', 'securedAmount'],
  );
  assert.deepEqual(
    advanced.map((f) => f.key),
    ['reportNoticeDate', 'registrationReceipt'],
  );

  // 참가 근거: 보전가등기(isSecurity=no) vs 담보가등기(신고 기한/종기 fallback)
  assert.equal(participation(d, fresh).basis, '담보가등기 채권신고');
  assert.equal(participation(d, fresh).explanation, '신고 기한 2024-04-10 (종기 적용)');
  assert.equal(
    participation(d, { ...fresh, facts: { ...fresh.facts, reportDeadline: fact('2024-03-20') } }).explanation,
    '신고 기한 2024-03-20',
  );
  assert.match(
    participation(d, { ...fresh, facts: { ...fresh.facts, isSecurity: fact('no') } }).basis,
    /보전가등기/,
  );

  // 목록 금액 표시: 피담보채권액과 실제 신고액 중 작은 금액 반영
  const capped = {
    ...fresh,
    claimedPrincipal: '45000000',
    facts: { ...fresh.facts, securedAmount: fact('60000000') },
  };
  assert.equal(amountLabel(capped), '45000000');
  assert.equal(amountLabel({ ...capped, claimedPrincipal: '70000000' }), '60000000');
  assert.equal(amountLabel({ ...capped, claimedPrincipal: '' }), '60000000');

  // CaseFacts SSR: trailingEssential(실제 신고액)과 신고 기한 힌트 렌더링
  const creditor = { id: 'c1', name: '가등기권자', claims: [capped] };
  const html = renderToStaticMarkup(
    React.createElement(CaseFacts, {
      data: { ...d, creditors: [creditor] },
      catalog: baseline,
      creditor,
      claim: capped,
      trailingEssential: React.createElement(Field, {
        label: '실제 신고액 (미입력 시 피담보채권액)',
        type: 'money',
        value: capped.claimedPrincipal,
        onChange: () => {},
      }),
      updateFact: () => {},
    }),
  );
  assert.ok(html.includes('신고 기한'));
  assert.ok(html.includes('비워 두면 사건의 배당요구 종기를 채권신고 기한으로 적용합니다.'));
  assert.ok(html.includes('실제 신고액 (미입력 시 피담보채권액)'));
  assert.ok(html.includes('45,000,000'));
});

test('주택 임차권등기명령: 개시결정 전 등기 + 소멸 + 기존 대항요건 유지 시 배당요구·점유유지 없이도 당연배당 및 기존 순위 유지', () => {
  const reviewed = reviewDistribution(
    prepareCaseForReview(
      baseCase(
        [
          makeCreditor('c1', '임차권등기임차인', 'housingTenant', {
            depositAmount: '80000000',
            deliveryDate: '2020-01-10',
            moveInDate: '2020-01-10',
            fixedDate: '2020-02-01',
            possessionMaintained: 'no',
            registrationMaintained: 'no',
            priorLease: 'no',
            corporate: 'no',
            leaseRegistrationDate: '2023-05-01',
            leaseExtinguished: 'yes',
            preservedUntilRegistration: 'yes',
          }),
          makeCreditor(
            'c2',
            '신한은행',
            'mortgage',
            {
              registrationDate: '2023-03-01',
              mortgageType: 'maximum',
              maximumAmount: '100000000',
              securedPrincipal: '70000000',
              ownAuction: 'no',
              extinguished: 'yes',
              statementFiled: 'yes',
              partialTransfer: 'no',
            },
            { laterStatementDate: '2024-03-01' },
          ),
        ],
        { salePrice: '100000000', housingValue: '100000000' },
      ),
    ),
  );

  assert.deepEqual(reviewed.issues, []);
  assert.deepEqual(reviewed.reviews.filter((r) => r.issues.length), []);
  assert.ok(reviewed.draft);
  // 2020-02-01 확정일자 순위가 2023-03-01 근저당보다 앞서 8000만원 전액 배당 (소액 5500만 + 확정일자 잔액 2500만)
  assert.equal(reviewed.draft.payouts.find((p) => p.name === '임차권등기임차인')?.amount, 80000000n);
  assert.equal(reviewed.draft.payouts.find((p) => p.name === '신한은행')?.amount, 20000000n);
});

test('주택 임차권등기명령: 등기 전 대항요건 미유지(preserved=no) 또는 최초 등기 취득 시 임차권등기일이 새 순위 기준이 된다', () => {
  const lostPrior = reviewDistribution(
    prepareCaseForReview(
      baseCase(
        [
          makeCreditor('c1', '대항요건상실임차인', 'housingTenant', {
            depositAmount: '180000000',
            deliveryDate: '2020-01-10',
            moveInDate: '2020-01-10',
            fixedDate: '2020-02-01',
            priorLease: 'no',
            corporate: 'no',
            leaseRegistrationDate: '2022-05-01',
            leaseExtinguished: 'yes',
            preservedUntilRegistration: 'no',
          }),
          makeCreditor(
            'c2',
            '신한은행',
            'mortgage',
            {
              registrationDate: '2021-01-01',
              mortgageType: 'maximum',
              maximumAmount: '100000000',
              securedPrincipal: '70000000',
              ownAuction: 'no',
              extinguished: 'yes',
              statementFiled: 'yes',
              partialTransfer: 'no',
            },
            { laterStatementDate: '2024-03-01' },
          ),
        ],
        { salePrice: '100000000', housingValue: '100000000' },
      ),
    ),
  );
  assert.deepEqual(lostPrior.issues, []);
  assert.ok(lostPrior.draft);
  // 대항요건 미유지 -> 2022-05-01 기준 소액 상한 초과로 소액 0원, 확정일자/등기 잔액 기준일 2022-05-01이므로 2021-01-01 은행이 선순위
  assert.equal(lostPrior.draft.payouts.find((p) => p.name === '신한은행')?.amount, 70000000n);
  assert.equal(lostPrior.draft.payouts.find((p) => p.name === '대항요건상실임차인')?.amount, 30000000n);

  const freshLeaseReg = reviewDistribution(
    prepareCaseForReview(
      baseCase(
        [
          makeCreditor('c1', '등기최초임차인', 'housingTenant', {
            depositAmount: '40000000',
            priorLease: 'no',
            corporate: 'no',
            leaseRegistrationDate: '2021-06-01',
            leaseExtinguished: 'yes',
          }),
        ],
        { salePrice: '100000000', housingValue: '100000000' },
      ),
    ),
  );
  assert.deepEqual(freshLeaseReg.issues, []);
  assert.ok(freshLeaseReg.draft);
  assert.equal(freshLeaseReg.draft.payouts.find((p) => p.name === '등기최초임차인')?.amount, 40000000n);
});

test('주택 임차권등기명령: 개시결정 후 등기는 종기 내 배당요구가 필요하고, 매수인 인수 시 보류한다', () => {
  const postNoDemand = reviewDistribution(
    prepareCaseForReview(
      baseCase([
        makeCreditor('c1', '개시후임차인', 'housingTenant', {
          depositAmount: '40000000',
          priorLease: 'no',
          corporate: 'no',
          leaseRegistrationDate: '2024-02-01',
          leaseExtinguished: 'yes',
        }),
      ]),
    ),
  );
  assert.equal(postNoDemand.draft, undefined);
  assert.match(postNoDemand.reviews[0].issues.join(' '), /배당요구일/);

  const postWithDemand = reviewDistribution(
    prepareCaseForReview(
      baseCase([
        makeCreditor(
          'c1',
          '개시후임차인',
          'housingTenant',
          {
            depositAmount: '40000000',
            priorLease: 'no',
            corporate: 'no',
            leaseRegistrationDate: '2024-02-01',
            leaseExtinguished: 'yes',
          },
          { demandDate: '2024-03-01' },
        ),
      ]),
    ),
  );
  assert.deepEqual(postWithDemand.issues, []);
  assert.equal(postWithDemand.draft.distributed, 40000000n);

  const surviving = reviewDistribution(
    prepareCaseForReview(
      baseCase([
        makeCreditor('c1', '인수임차인', 'housingTenant', {
          depositAmount: '40000000',
          priorLease: 'no',
          corporate: 'no',
          leaseRegistrationDate: '2023-05-01',
          leaseExtinguished: 'no',
        }),
      ]),
    ),
  );
  assert.equal(surviving.draft, undefined);
  assert.match(surviving.reviews[0].issues.join(' '), /매수인에게 인수/);
});

test('상가 임차권등기명령: 개시결정 전 등기 + 소멸 + 기존 대항요건 유지 시 배당요구·점유유지 없이 당연배당', () => {
  const reviewed = reviewDistribution(
    prepareCaseForReview(
      baseCase(
        [
          makeCreditor('c1', '상가임차권등기', 'commercialTenant', {
            depositAmount: '50000000',
            monthlyRent: '200000',
            deliveryDate: '2020-03-01',
            businessApplicationDate: '2020-03-01',
            fixedDate: '2020-03-02',
            fixedDateIssuer: '관할 세무서',
            possessionMaintained: 'no',
            registrationMaintained: 'no',
            priorLease: 'no',
            leaseRegistrationDate: '2023-05-01',
            leaseExtinguished: 'yes',
            preservedUntilRegistration: 'yes',
          }),
          makeCreditor(
            'c2',
            '국민은행',
            'mortgage',
            {
              registrationDate: '2021-01-01',
              mortgageType: 'maximum',
              maximumAmount: '80000000',
              securedPrincipal: '70000000',
              ownAuction: 'no',
              extinguished: 'yes',
              statementFiled: 'yes',
              partialTransfer: 'no',
            },
            { laterStatementDate: '2024-03-01' },
          ),
        ],
        { buildingType: 'commercial', salePrice: '100000000', housingValue: '' },
      ),
    ),
  );

  assert.deepEqual(reviewed.issues, []);
  assert.deepEqual(reviewed.reviews.filter((r) => r.issues.length), []);
  assert.ok(reviewed.draft);
  assert.equal(reviewed.draft.payouts.find((p) => p.name === '상가임차권등기')?.amount, 50000000n);
  assert.equal(reviewed.draft.payouts.find((p) => p.name === '국민은행')?.amount, 50000000n);
});
