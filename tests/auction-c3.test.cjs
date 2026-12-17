const { test } = require('node:test');
const assert = require('node:assert/strict');
const { right, scenario } = require('./auction-c1-audit.cjs');
const loader = require('./load-ts.cjs');
const load = loader();
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { practice } = load('src/lib/auction/examples.ts');
const { verifyDistribution } = load('src/lib/auction/integrity.ts');
const general = (debtKey) => right('general', {}, { debtKey });
const paired = () => scenario([general('A'), general('B')]);
const review = (data) => reviewDistribution(prepareCaseForReview(data));

function faulty(label, make, change, reason) {
  test('검산 보류 · ' + label, () => {
    const result = review(make());
    const { draft, available, reviews } = result;
    assert.ok(draft, result.issues.join());
    const original = structuredClone(draft.rows);
    assert.equal(verifyDistribution(draft, available, original, reviews), undefined);
    change(draft, reviews);
    assert.match(verifyDistribution(draft, available, original, reviews), reason);
  });
}
faulty('잔여금 1원 차이', paired, (d) => d.remainder++, /잔여금/);
faulty('총배당액 변경', paired, (d) => d.distributed--, /총배당액/);
faulty('미배당액 오류', paired, (d) => d.rows[0].unpaid++, /미배당액/);
faulty(
  '개별 한도 초과',
  paired,
  (d) => {
    const p = d.rows[0];
    p.paid = p.claim + 1n;
    p.unpaid = -1n;
  },
  /채권액/,
);
faulty('채권 누락', paired, (d) => d.rows.pop(), /누락/);
faulty('동액 채권 중복', paired, (d) => (d.rows[1] = { ...d.rows[0] }), /중복/);
faulty('제외된 채권 포함', paired, (_, reviews) => (reviews[0].excluded = true), /제외/);
faulty('권리 식별번호 중복', paired, (_, reviews) => reviews.push(reviews[0]), /식별번호/);
faulty(
  '분할 한도 초과',
  () => scenario([right('housingTenant')]),
  (_, reviews) => reviews[0].admitted--,
  /인정 한도/,
);
faulty('순위 누락', paired, (d) => (d.rows[1].priority = 3), /순위/);
faulty(
  '총액을 유지한 최초 안분 변조',
  paired,
  (d) => {
    d.rows[0].initial++;
    d.rows[1].initial--;
  },
  /안분액/,
);
faulty(
  '총액을 유지한 수령인별 변조',
  paired,
  (d) => {
    d.payouts[0].amount++;
    d.payouts[1].amount--;
  },
  /수령인별/,
);
faulty('수령인 중복', paired, (d) => (d.payouts[1].name = d.payouts[0].name), /수령인별/);
faulty(
  '공탁액을 지급액으로 변경',
  () => scenario([right('provisional'), general('B')]),
  (d) => {
    d.deposit--;
    d.payout++;
    d.payouts[0].amount++;
  },
  /공탁액/,
);
faulty(
  '흡수 조정 누락',
  () => practice(4),
  (d) => d.movements.shift(),
  /흡수/,
);
faulty(
  '흡수 한도 초과',
  () => practice(4),
  (d) => (d.movements[0].amount = d.distributed + 1n),
  /흡수액/,
);
faulty(
  '흡수 전후 합계 동일한 오류',
  () => practice(4),
  (d) => {
    d.rows[0].afterAbsorption++;
    d.rows[1].afterAbsorption--;
  },
  /흡수/,
);
faulty(
  '압류선착 조정 금액 변경',
  () => practice(2),
  (d) => d.movements[0].amount++,
  /압류선착/,
);
faulty(
  '잘못된 대상 행',
  () => practice(2),
  (d) => (d.movements[0].toRow = 1000),
  /대상/,
);
faulty(
  '대신 변제 수령 권리 변경',
  () => practice(4),
  (d) => (d.rows.find((r) => r.substitute).beneficiaryKey = 'wrong'),
  /수령 권리/,
);
faulty(
  '대신 변제 중복',
  () => practice(4),
  (d) => d.movements.push(d.movements.find((m) => m.kind === '대신 변제')),
  /대신 변제/,
);

test('동명이인의 동순위 원 단위 배분은 채권자 순서와 무관하다', () => {
  const data = paired();
  data.salePrice = '50000001';
  data.creditors.forEach((c) => (c.name = '동일인'));
  const payments = () => {
    const { draft } = review(data);
    return Object.fromEntries(draft.rows.map((r) => [r.claimKey, r.paid]));
  };
  const expected = payments();
  assert.deepEqual(Object.values(expected).sort(), [25000000n, 25000001n]);
  data.creditors.reverse();
  assert.deepEqual(payments(), expected);
});
test('동일 채권 식별번호는 다른 채권자에게도 중복 배당하지 않는다', () => {
  const r = review(scenario([general('ABC 123'), general('abc123')]));
  assert.equal(r.draft, undefined);
  assert.match(r.reviews[0].issues.join(), /중복/);
});
test('한 채권자의 권리 순서를 바꿔도 원 단위 배당이 같다', () => {
  const data = paired();
  const second = data.creditors.pop().claims[0];
  second.id = 'q2';
  data.creditors[0].claims.push(second);
  data.salePrice = '1';
  const before = review(data).draft;
  assert.equal(before.distributed, 1n);
  data.creditors[0].claims.reverse();
  assert.deepEqual(review(data).draft, before);
});
test('검산 실패 시 화면과 서버 저장본 모두 배당표를 보류하고 사유를 남긴다', () => {
  const { settle } = load('src/lib/auction/settle.ts');
  const broken = loader({
    './settle': {
      settle(...args) {
        const d = settle(...args);
        d.payouts[0].amount++;
        d.payouts[1].amount--;
        return d;
      },
    },
  });
  const data = paired();
  const result = broken('src/lib/auction/review.ts').reviewDistribution(prepareCaseForReview(data));
  const { prepareSave } = broken('src/lib/auction/storage.ts');
  const { snapshot } = prepareSave({ version: 3, input: data });
  assert.equal(result.draft, undefined);
  assert.equal(snapshot.draft, null);
  assert.deepEqual(snapshot.issues, result.issues);
  assert.match(result.issues.join(), /검산 실패.*수령인별/);
});

test('동명이인 채권을 반대 순서로 새로 등록해도 식별번호별 1원 배분이 같다', () => {
  for (const keys of [['A', 'B'], ['B', 'A']]) {
    const data = scenario(keys.map(general), { salePrice: '1' });
    data.creditors.forEach((c) => (c.name = '동일인'));
    const winner = review(data).draft.rows.find((row) => row.paid === 1n);
    assert.equal(winner.claimKey, JSON.stringify(['c' + keys.indexOf('A'), 'q']));
  }
});
