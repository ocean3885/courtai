// C-01. Standalone diagnostic. Probe results are observations, never legal expectations.
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { newIntake, intakeSave } = load('src/lib/auction/intake.ts');
const { emptyAuctionClaimV2 } = load('src/lib/auction-distribution-v2.ts');
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { prepareSave } = load('src/lib/auction/storage.ts');
const { baseline } = load('src/lib/auction/standards.ts');
const { supportedClaimKinds } = load('src/lib/auction/guides.ts');

const amount = '30000000';
const filed = '2024-03-01';
const registrationDate = '2021-08-01';
const demand = { demandDate: filed, participationRoute: 'demand' };
const tenant = {
  depositAmount: amount,
  deliveryDate: '2022-03-01',
  fixedDate: '2022-03-02',
  possessionMaintained: 'yes',
  registrationMaintained: 'yes',
};
const tax = {
  taxpayer: '갑',
  taxScope: 'current',
  securedTax: 'no',
  seizureKind: 'none',
  statutoryDate: '2022-06-01',
  collectionRequestDate: filed,
  taxPrincipal: amount,
  collectionAmount: amount,
};
const templates = {
  mortgage: [
    {
      registrationDate,
      mortgageType: 'maximum',
      maximumAmount: '40000000',
      securedPrincipal: amount,
      ownAuction: 'no',
      extinguished: 'yes',
      statementFiled: 'yes',
      partialTransfer: 'no',
    },
    { laterStatementDate: filed },
  ],
  housingTenant: [{ ...tenant, moveInDate: tenant.deliveryDate, priorLease: 'no', corporate: 'no' }, demand],
  commercialTenant: [
    {
      ...tenant,
      priorLease: 'no',
      businessApplicationDate: tenant.deliveryDate,
      fixedDateIssuer: '세무서',
      monthlyRent: '300000',
    },
    demand,
  ],
  nationalTax: [{ ...tax, taxItem: '소득세' }],
  localTax: [{ ...tax, taxItem: '재산세', propertyTax: 'yes' }],
  provisional: [
    {
      registrationDate,
      ordinaryRight: 'yes',
      underlyingRight: '대여금',
      convertedToExecution: 'no',
      faceAmount: amount,
      reported: 'yes',
      paymentProof: 'no',
    },
  ],
  general: [
    {
      titleType: '집행력 있는 정본',
      titleObtainedDate: '2023-12-01',
      executoryCopy: 'yes',
      ordinaryRight: 'yes',
      principalOnly: 'yes',
      limited: 'no',
    },
    demand,
  ],
  wage: [
    { employerName: '갑', employerProperty: 'yes', workerProof: 'yes', lastThreeMonths: amount },
    { ...demand, evidenceType: '확인서', evidenceSubmittedDate: filed },
  ],
  jeonse: [
    {
      residential: 'yes',
      survivesSale: 'no',
      alsoTenant: 'no',
      depositAmount: amount,
      registrationDate,
      propertyScope: '건물 전체',
    },
    demand,
  ],
  securityRegistration: [
    {
      registrationDate,
      isSecurity: 'yes',
      reportDate: filed,
      securedAmount: amount,
    },
    {},
  ],
  pledgeSubrogation: [
    {
      parentClaimId: 'c0:q',
      subType: 'fullSubrogation',
      registrationDate: '2022-01-01',
      derivativeSeizure: 'no',
    },
    {},
  ],
  publicCharge: [
    {
      agency: '건강보험공단',
      legalBasis: '건강보험료',
      chargePrincipal: amount,
      hasPreference: 'yes',
      dueDate: '2022-06-01',
      collectionRequestDate: filed,
    },
  ],
};
function right(kind, fields = {}, patch = {}) {
  const [facts, defaults] = templates[kind];
  return {
    ...emptyAuctionClaimV2('q', kind),
    claimedPrincipal: amount,
    ...defaults,
    ...patch,
    facts: Object.fromEntries(
      Object.entries({ ...facts, ...fields })
        .filter(([, v]) => v !== undefined)
        .map(([k, value]) => [k, { value, status: 'verified', source: '가정' }]),
    ),
  };
}
function scenario(claims, changes = {}) {
  const data = newIntake();
  Object.assign(data, {
    ownerName: '갑',
    location: '서울 강남구',
    buildingType: claims.some((c) => c.kind === 'commercialTenant') ? 'commercial' : 'housing',
    salePrice: '50000000',
    housingValue: '50000000',
    firstRegistrationDate: '2024-01-10',
    demandDeadline: '2024-04-10',
    salePaymentDate: '2024-06-10',
    distributionDate: '2024-07-10',
    coOwned: 'no',
    creditors: claims.map((c, i) => ({ id: 'c' + i, name: '채권자' + i, claims: [c] })),
    ...changes,
  });
  Object.assign(data.rules, { date: data.distributionDate, source: '가정', approval: '2024-05-01' });
  return data;
}

module.exports = { right, scenario };

function inspect(label, claims, changes = {}) {
  const data = scenario(claims, changes);
  const result = reviewDistribution(prepareCaseForReview(data));
  const saved = prepareSave(intakeSave(data, baseline.revision));
  assert.ok(saved, label);
  const json = JSON.stringify(result.draft ?? null, (_, v) => (typeof v === 'bigint' ? String(v) : v));
  assert.deepEqual(saved.snapshot.draft, JSON.parse(json), label);
  const { draft } = result;
  const issues = [...result.issues, ...result.reviews.flatMap((r) => r.issues)];
  if (draft) {
    assert.equal(draft.distributed + draft.remainder, result.available);
    assert.equal(draft.payouts.reduce((n, p) => n + p.amount, 0n) + draft.deposit, draft.distributed);
  }
  console.log(
    label,
    draft
      ? draft.rows
          .map((r) => r.name + ' ' + r.label + ' ' + r.paid + (r.settlement === 'deposit' ? ' 공탁' : ''))
          .join(' / ')
      : '보류 ' + issues.join(' · '),
  );
  return result;
}
if (require.main === module) {
  assert.deepEqual(Object.keys(templates), [...supportedClaimKinds]);
  for (const kind of supportedClaimKinds) {
    const claims =
      kind === 'pledgeSubrogation'
        ? [right('mortgage', { partialTransfer: 'yes' }), right('pledgeSubrogation')]
        : [right(kind)];
    const { draft } = inspect(kind, claims);
    assert.equal(draft?.distributed, BigInt(amount), kind);
    assert.equal(draft.deposit, kind === 'provisional' ? BigInt(amount) : 0n);
  }
  inspect('J1', [right('jeonse', { registrationReceipt: '101' }), right('jeonse', { registrationReceipt: '102' })]);
  inspect('J2', [right('jeonse', { propertyScope: '건물 일부' })]);
  inspect('J3', [right('jeonse', { registrationReceipt: '101' }), right('mortgage', { registrationReceipt: '102' })]);
  for (const kind of ['general', 'wage', 'housingTenant', 'commercialTenant', 'jeonse']) {
    inspect('D ' + kind, [right(kind, {}, { demandDate: '2023-12-20' })]);
  }
  inspect('W1', [right('wage', { employerName: '을' })]);
  inspect('T1', [right('nationalTax', { seizureKind: 'join', seizureDate: '2023-08-01' })]);
  inspect('T2', [right('localTax', { seizureKind: 'join', seizureDate: '2023-08-01' })]);
  inspect('T3', [
    right('nationalTax', { seizureKind: 'first', seizureDate: '2023-08-01', collectionRequestDate: undefined }),
  ]);
  inspect('T4', [right('nationalTax', { seizureKind: 'first', seizureDate: '2024-08-01' })]);
  inspect('P1', [right('publicCharge', { collectionRequestDate: '2023-10-01' })]);
  inspect('P2', [right('publicCharge', { collectionRequestDate: undefined, seizureDate: '2023-10-01' })]);
  inspect('C1', [right('commercialTenant', { monthlyRent: '350000' }), right('mortgage')]);
  inspect('C2', [right('commercialTenant', { monthlyRent: '385000' }), right('mortgage')]);
  inspect('H1', [right('housingTenant'), right('mortgage')], { housingValue: '60000000' });
  inspect('H2', [right('housingTenant', { leaseRegistrationDate: '2023-02-01' })]);
  inspect('A1', [right('mortgage', { registrationReceipt: '101' }), right('provisional', { registrationReceipt: '100' })]);
  inspect('M1', [right('mortgage', { registrationReceipt: '101' }), right('mortgage', { registrationReceipt: '102' })]);
  inspect('J4', [right('jeonse', { registrationReceipt: '102' }), right('jeonse', { registrationReceipt: '101' })]);
  inspect('T5', [
    right('nationalTax', { seizureKind: 'first', seizureDate: '2024-08-01' }),
    right('localTax', { taxItem: '취득세', propertyTax: undefined }),
  ]);
  inspect('T6', [right('nationalTax'), right('localTax', { taxItem: '취득세', propertyTax: undefined })]);
  inspect('T7', [
    right('nationalTax', { seizureKind: 'join', seizureDate: '2023-08-01', taxItem: '상속세', propertyTax: 'yes' }),
  ]);
  inspect('T8', [
    right('localTax', { seizureKind: 'join', seizureDate: '2023-08-01', taxItem: '취득세', propertyTax: undefined }),
  ]);
  inspect('H3', [
    right('housingTenant', { deliveryDate: '2024-01-11', moveInDate: '2024-01-11', fixedDate: '2024-01-11' }),
    right('mortgage'),
  ]);
  inspect('H4', [right('housingTenant'), right('mortgage', { registrationDate: '2017-01-01' })]);
}
