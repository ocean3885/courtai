const { test } = require('node:test');
const assert = require('node:assert/strict');
const { right, scenario } = require('./auction-c1-audit.cjs');
const load = require('./load-ts.cjs')();
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { intakeSave } = load('src/lib/auction/intake.ts');
const { baseline } = load('src/lib/auction/standards.ts');
const { prepareSave } = load('src/lib/auction/storage.ts');

// Expected amounts in millions of won, indexed by original creditor ID.
// These are independent expectations, not values copied from the calculator.
const won = (n) => BigInt(Math.round(n * 1e6));
const bank = (date = '2021-08-01', receipt) => right('mortgage', { registrationDate: date, registrationReceipt: receipt });
const house = (fields, patch) => right('housingTenant', fields, patch);
const shop = (fields, patch) => right('commercialTenant', fields, patch);
const wage = (fields, patch) => right('wage', fields, patch);
const attach = (date = '2021-01-01') => right('provisional', { registrationDate: date });
const general = () => right('general');
const national = (fields) => right('nationalTax', fields);
const local = (fields) => right('localTax', { taxItem: '취득세', propertyTax: undefined, ...fields });
const property = (fields) => right('localTax', fields);
const charge = (fields) => right('publicCharge', fields);
const first = { seizureKind: 'first', seizureDate: '2023-04-01' };
const join = { seizureKind: 'join', seizureDate: '2023-05-01' };
const early = { demandDate: '2023-12-20' };
function check(
  label,
  claims,
  expected,
  { fund = 50, changes = {}, rules = {}, deposit = 0, agency = 0, sub = 0, adjustment } = {},
) {
  test(label, () => {
    const data = scenario(claims, { salePrice: String(won(fund)), housingValue: String(won(fund)), ...changes });
    Object.assign(data.rules, rules);
    const snapshot = JSON.parse(JSON.stringify(data));
    for (const input of [data, { ...data, creditors: [...data.creditors].reverse() }]) {
      const result = reviewDistribution(prepareCaseForReview(input));
      const saved = prepareSave(intakeSave(input, baseline.revision));
      assert.ok(saved, '저장 형식');
      const { draft } = result;
      const issues = [...result.issues, ...result.reviews.flatMap((r) => r.issues)].join(' ');
      assert.deepEqual(
        saved.snapshot.draft,
        JSON.parse(JSON.stringify(draft ?? null, (_, v) => (typeof v === 'bigint' ? String(v) : v))),
      );
      if (expected instanceof RegExp) {
        assert.ok(!draft, '배당표 보류 필요');
        assert.match(issues, expected);
        continue;
      }
      assert.ok(draft, issues);
      assert.equal(expected.length, claims.length);
      const amounts = expected.map((_, i) =>
        draft.rows.filter((p) => p.claimKey === JSON.stringify(['c' + i, 'q'])).reduce((n, p) => n + p.paid, 0n),
      );
      assert.deepEqual(amounts, expected.map(won));
      assert.equal(draft.deposit, won(deposit));
      assert.equal(draft.payouts.find((p) => p.name === '근로복지공단')?.amount ?? 0n, won(agency));
      assert.equal(
        draft.rows.reduce((n, p) => n + (p.substitute ?? 0n), 0n),
        won(sub),
      );
      if (adjustment) assert.ok(draft.movements.some((m) => m.kind === adjustment));
      assert.equal(draft.distributed + draft.remainder, won(fund));
      assert.equal(draft.payouts.reduce((n, p) => n + p.amount, 0n) + draft.deposit, draft.distributed);
      for (const p of draft.rows) assert.ok(p.paid >= 0n && p.unpaid >= 0n && p.claim === p.paid + p.unpaid);
    }
    assert.deepEqual(JSON.parse(JSON.stringify(data)), snapshot);
  });
}
check('S01 선순위 은행과 소액·확정일자 잔액', [bank(), house()], [25, 25]);
check('S01 후순위 은행', [bank('2023-01-01'), house()], [20, 30]);
check('S01 대항력과 담보권 발생일 일치', [bank('2022-03-02'), house()], /같은 날/);
check('S01 개시 후 전입', [bank(), house({ moveInDate: '2024-02-01' })], [30, 20]);
check('S01 개시 전 요구', [bank(), house({}, early)], /개시결정 등기 전/);
check('S01 임차권등기', [bank(), house({ leaseRegistrationDate: '2023-04-01' })], /임차권등기/);
check('S02 두 임차인과 은행', [house(), bank(), house()], [12.5, 25, 12.5]);
check('S02 동일 가구', [house({ household: '가' }), house({ household: '가' })], /같은 가구/);
check('S02 과거 주택가액이 순재원보다 커도 순재원 기준', [house(), bank()], [25,25], {
  changes: { housingValue: '60000000' },
});
check('S02 한도에 영향 없는 재원 차이', [house(), bank()], [30, 30], { fund: 70, changes: { housingValue: '80000000' } });
for (const [label, tenant] of [['주택', house], ['상가', shop]]) {
  check(label + ' · 기타 재원과 비용을 반영한 홀수 금액의 절반', [tenant(), bank()], [10, 10.000001], {
    fund: 20.000001,
    changes: { housingValue: undefined, salePrice: '21000000', otherProceeds: '1000001',
      fundDetails: ['1','400000','600000','0'], enforcementCost: '2000000' },
  });
  check(label + ' · 재원 구분 필요 시 전체 금액으로 산정하지 않음', [tenant(), bank()], /건물과 대지의 배당재원/, {
    changes: { tenantFundNeedsSplit: true },
  });
}
check('S03 임금과 소액보증금 동순위', [wage(), house()], [20, 10], { fund: 30 });
check('S03 임금과 소액 안분 후 담보권 잔액', [wage(), house(), bank()], [30, 30, 10], { fund: 70 });
check('S03 소유자와 사용자 불일치', [wage({ employerName: '을' }), house()], /현재 소유자/);
check('S03 임금의 개시 전 요구', [wage({}, early), house()], /개시결정 등기 전/);
check('S04 후행 가압류와 일반채권 안분', [bank(), attach('2023-01-01'), general()], [30, 10, 10], { deposit: 10 });
check('S04 선행 가압류와 은행', [attach(), bank()], [25, 25], { deposit: 25 });
check('S04 선행 가압류와 은행·일반채권의 미검증 순환', [attach(), bank(), general()], /순환관계/);
check('S04 가압류와 담보권 같은 날', [bank(), attach('2021-08-01')], /대항관계/);
check('S04 일반채권의 개시 전 요구', [right('general', {}, early), bank()], /개시/);
check(
  'S05 복수 담보권 뒤 가압류 두 건',
  [bank(), bank('2022-01-01'), attach('2023-01-01'), attach('2023-04-01')],
  [30, 30, 5, 5],
  { fund: 70, deposit: 10 },
);
check('S05 선행 가압류와 복수 은행 미검증 순환', [attach(), bank(), bank('2022-01-01'), attach('2023-01-01')], /순환관계/);
check('S05 담보권 접수번호 수치 비교', [bank(undefined, '100'), bank(undefined, '99')], [20, 30]);
check('S05 담보권 접수번호 불명', [bank(), bank()], /접수번호/);
check('S06 당해세와 임차권·은행', [property(), house(), bank()], [25, 25, 0], { sub: 5 });
check('S06 확정일자와 같은 법정기일', [property({ statutoryDate: '2022-03-02' }), house(), bank()], [25, 25, 0]);
for (const [date, expected] of [
  ['2023-05-03', /경과규정/],
  ['2023-05-04', [25, 25, 0]],
]) {
  check(
    'S06 지방세 특례 ' + date,
    [property({ collectionRequestDate: '2023-04-10' }), house({}, { demandDate: '2023-04-10' }), bank()],
    expected,
    { rules: { approval: date }, changes: { firstRegistrationDate: '2023-04-01', demandDeadline: '2023-04-20' }, sub: 5 },
  );
}
check('S06 당해세 후보 미확인', [property({ propertyTax: undefined }), bank()], /해당 부동산/);
check('S06 매각물건과 무관한 재산세', [property({ propertyTax: 'no' }), bank()], [20, 30]);
check('S07 미압류 일반조세 안분', [national(), local()], [25, 25]);
check('S07 국세 압류선착', [national(first), local(join)], [30, 20], { adjustment: '압류선착' });
check('S07 지방세 압류선착', [national(join), local(first)], [20, 30], { adjustment: '압류선착' });
check('S07 미래 국세 압류', [national({ ...first, seizureDate: '2024-07-11' }), local()], /배당기일 이후 압류/);
check('S07 미래 지방세 압류', [national(), local({ ...first, seizureDate: '2024-08-01' })], /배당기일 이후 압류/);
check('S07 배당기일 누락', [national(first), local()], /배당기일/, {
  changes: { distributionDate: '' },
  rules: { date: '2024-07-10' },
});
check('S07 유효한 최초 압류 없는 참가압류', [national(join), bank()], /최초 압류/);
check('S07 최초 압류 없는 지방 당해세', [property(join), bank()], /최초 압류/);
check('S07 최초 압류 없는 국세 당해세', [national({ ...join, taxItem: '상속세', propertyTax: 'yes' }), bank()], /최초 압류/);
check('S07 참가압류 선후 역전', [national(join), local({ ...first, seizureDate: '2023-06-01' })], /압류의 순서/);
check('S07 일반세목을 당해세로 잘못 지정', [national({ propertyTax: 'yes' }), bank()], /세목과 해당 재산/);
check('S08 공과금·은행·조세 순환', [charge({ dueDate: '2020-01-01' }), bank(), national()], [10, 10, 10], {
  fund: 30,
  adjustment: '흡수',
});
check('S08 담보권 우선 후 조세', [charge(), bank(), national()], [0, 30, 20]);
check('S08 개시 전 교부청구', [charge({ collectionRequestDate: '2023-01-01' }), bank()], /개시결정 등기 전 교부청구/);
check('S08 공과금 미래 압류', [charge({ seizureDate: '2024-07-11' }), bank()], /배당기일 이후 압류/);
check('S08 복수 공과금', [charge(), charge({ dueDate: '2022-12-01' })], /복수 공과금/);
const transfer = {
  changes: { previousOwnerName: '을', ownershipTransferDate: '2022-01-01' },
  rules: { previousAcquired: '2019-01-01', previousLimit: '0' },
};
const changed = { taxScope: 'changed' };
check('S09 이전 소유자 담보권과 지방세', [bank(), property(changed)], [30, 20], transfer);
check(
  'S09 이전 소유자 담보권과 종부세',
  [bank(), national({ ...changed, taxItem: '종합부동산세', propertyTax: 'yes' })],
  [20, 30],
  transfer,
);
check('S09 직전 보유자 한도 없음', [bank(), national(changed)], [30, 20], transfer);
check('S09 직전 보유자 한도 전액', [bank(), national(changed)], [20, 30], {
  ...transfer,
  rules: { ...transfer.rules, previousLimit: '30000000' },
});
check('S09 소유권 이전과 가압류', [bank(), attach('2023-08-01')], /소유권 이전/, transfer);
check('S09 이전 소유자 한도 미확인', [bank(), national(changed)], /체납국세 한도/, {
  ...transfer,
  rules: { ...transfer.rules, previousLimit: '' },
});

// 서울, 보증금 1억 2천만원, 은행 1억 2천만원. 확정일자는 담보권보다 늦다.
for (const [date, protectedAmount] of [
  ['2021-05-10', 0],
  ['2021-05-11', 50],
  ['2023-02-20', 50],
  ['2023-02-21', 55],
]) {
  const home = house(
    { depositAmount: '120000000', fixedDate: '2023-06-01', moveInDate: '2023-05-01', deliveryDate: '2023-05-01' },
    { claimedPrincipal: '120000000' },
  );
  const loan = right(
    'mortgage',
    { registrationDate: date, securedPrincipal: '120000000', maximumAmount: '120000000' },
    { claimedPrincipal: '120000000' },
  );
  check('S10 담보권 설정일 ' + date, [home, loan], [protectedAmount, 120 - protectedAmount], { fund: 120 });
}
check('S10 미수록 개정 전 담보권', [bank('2017-01-01'), house()], /담보권 취득 당시/);
const increase = {
  id: 'e',
  date: '2023-07-01',
  amount: '10000000',
  kind: 'depositIncrease',
  note: '증액',
  source: '계약서',
};
const increased = (event, fields = {}) => house(fields, { claimedPrincipal: '', events: [event] });
check('S11 최초 계약과 증액 사이 담보권', [increased(increase), bank('2023-01-01')], [30, 20]);
check('S11 증액 후 담보권', [increased(increase), bank('2023-10-01')], [40, 10]);
check('S11 증빙 없는 증액', [increased({ ...increase, source: '' }), bank()], /증액/);
check('S11 최초 확정일자보다 이른 증액', [increased({ ...increase, date: '2022-02-01' }), bank()], /증액/);
check('S11 증액 및 연체차임', [increased(increase, { rentArrears: '1000000' }), bank()], /공제 순서/);
const agencyFacts = {
  agencyProof: 'yes',
  paymentDate: '2024-04-01',
  subrogatedBy: '근로복지공단',
  subrogatedAmount: '10000000',
};
check('S12 일부 대위와 가압류 공탁', [wage(agencyFacts), attach()], [30, 20], { deposit: 20, agency: 10 });
check('S12 대위 전 근로자 잔액 먼저 지급', [wage(agencyFacts), attach()], [20, 0], { fund: 20 });
check('S12 공단 일부 수령', [wage(agencyFacts), bank()], [25, 0], { fund: 25, agency: 5 });
check('S12 지급일이 배당기일 이후', [wage({ ...agencyFacts, paymentDate: '2024-08-01' }), bank()], /대지급금/);
check('S12 대위액 최우선분 초과', [wage({ ...agencyFacts, subrogatedAmount: '31000000' }), attach()], /대위 지급액/);

const lease = (registrationReceipt, fields = {}) => right('jeonse', { registrationReceipt, ...fields });
check('J1 전세권 접수순', [lease('101'), lease('102')], [30, 20]);
check('J4 반대 접수순', [lease('102'), lease('101')], [20, 30]);
check('J3 같은 날 은행과 전세권', [lease('101'), bank(undefined, '102')], [30, 20]);
check('J 접수번호 미확인', [lease('101'), lease()], /접수번호/);
check('J 접수번호 동일', [lease('001'), lease('1')], /접수번호/);
check('J 목적물 미확인', [lease('101', { propertyScope: undefined }), bank('2023-01-01')], /권리 목적물/);
check('J 개시 전 요구', [right('jeonse', {}, early), bank('2023-01-01')], /개시결정 등기 전/);
check('C 상가 선행등기 불명', [shop({ priorLease: undefined }), bank()], /선행 임차권등기/);
check('C 상가 선행등기 있음', [shop({ priorLease: 'yes' }), bank()], /선행 임차권등기/);
check('C 상가 개시 전 요구', [shop({}, early), bank()], /개시결정 등기 전/);
check('C 상가 환산보증금 경계', [shop({ monthlyRent: '350000' }), bank()], [22, 28]);
check('C 상가 환산보증금 초과', [shop({ monthlyRent: '385000' }), bank()], [20, 30]);
const proof = {
  ...first,
  collectionRequestDate: undefined,
  collectionAmount: undefined,
  seizedArrears: '20000000',
  laterArrears: '10000000',
  seizureProof: '압류조서 123',
};
const chargeProof = { ...proof, seizureKind: undefined };
const timelyProof = {
  ...proof,
  collectionRequestDate: '2024-04-10',
  collectionAmount: '26000000',
  requestedLater: '6000000',
};
check('선행 압류 국세 당시 체납분만', [national(proof), general()], [20, 30]);
check('선행 압류 지방세 당시 체납분만', [local(proof), bank()], [20, 30]);
check('선행 압류 공과금 당시 체납분만', [charge(chargeProof), general()], [20, 30]);
check('종기일 추가분 일부 청구', [national(timelyProof), general()], [26, 24]);
check(
  '공과금 추가분 일부 청구',
  [charge({ ...chargeProof, collectionRequestDate: '2024-04-10', requestedLater: '6000000' }), general()],
  [26, 24],
);
check('종기 다음날 청구', [national({ ...timelyProof, collectionRequestDate: '2024-04-11' }), general()], [20, 30]);
check('증빙 누락', [national({ ...proof, seizureProof: undefined })], /증빙/);
check('체납액 합계 오류', [local({ ...proof, laterArrears: '0' })], /합계/);
check('추가 청구액 과다', [national({ ...timelyProof, requestedLater: '11000000' })], /증빙 금액/);
check('체납분 중복 산입 방지', [national({ ...timelyProof, collectionAmount: '30000000' })], /증빙 금액/);
check('압류 후 납부기한', [charge({ ...chargeProof, dueDate: '2023-06-01' })], /압류일보다/);
const partial = lease('101', { propertyScope: '부분 재원 확정' });
check('부분 전세권 전용 재원', [partial, bank('2023-01-01')], [30, 20]);
check('부분 전세권 범위 미확정', [lease('101', { propertyScope: '건물 일부' })], /배당재원/);
check('부분 및 전체 재원 혼재', [partial, lease('102')], /혼재/);
