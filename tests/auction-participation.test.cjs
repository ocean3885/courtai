const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { right, scenario } = require('./auction-c1-audit.cjs');
const lib = (name) => load('src/lib/auction/' + name + '.ts');
const { applications, participation } = lib('participation');
const { practice } = lib('examples');
const { lessonOrder, lessonNumber, timeline } = lib('rules');
const { expectedPayments } = lib('verification');
const { prepareCaseForReview } = lib('prepare');
const { reviewDistribution } = lib('review');
const { prepareSave } = lib('storage');
const { baseline } = lib('standards');
const { claimGuide, caseGuide } = load('src/app/auction-distribution/inputGuide.ts');
const review = (data) => reviewDistribution(prepareCaseForReview(data));
const amounts = (data) => review(data).draft?.rows.map((p) => p.paid);

for (const id of lessonOrder) {
  test('연습 ' + lessonNumber(id) + ' 신청 권리와 필수 항목, 배당 결과 대조', () => {
    const data = prepareCaseForReview(practice(id));
    assert.equal(data.editor, 'unified');
    const { entries, mismatch } = applications(data);
    assert.equal(mismatch, false);
    if (data.auctionType === 'formal') {
      assert.equal(entries.length, 0);
    } else {
      assert.equal(entries.length, 1);
      const { claim, owner } = entries[0];
      assert.equal(owner.name, data.applicantName);
      assert.ok(claim.auctionApplicationDate && claim.auctionApplicationDate <= data.firstRegistrationDate);
    }
    const result = review(data);
    assert.deepEqual(caseGuide(data, result.issues), []);
    const missing = data.creditors.flatMap((c) => c.claims.flatMap((q) => claimGuide(q, data, baseline)));
    if (id === 120) {
      assert.deepEqual(missing, ['등기 접수번호', '등기 접수번호']);
      assert.equal(result.draft, undefined);
      assert.match(result.issues.join(), /접수번호/);
    } else {
      assert.deepEqual(missing, []);
      assert.deepEqual(amounts(data), expectedPayments.find(([no]) => no === id)[1].map(BigInt));
    }
  });
}
test('사례 22 요구일은 선택, 종기 후 실제 요구도 기록하며 임차인과 은행 배당은 유지', () => {
  const d = practice(122);
  const [lease, bank] = d.creditors.map((c) => c.claims[0]);
  assert.equal(bank.laterStatementAmount, '70000000');
  assert.equal(bank.facts.requestedPrincipal.value, '70000000');
  for (const date of ['', d.demandDeadline, '2025-01-06']) {
    for (const c of [lease, bank]) c.demandDate = date;
    assert.equal(participation(d, lease).earlyLease, true);
    assert.ok(!claimGuide(lease, d, baseline).includes('배당요구일'));
    assert.deepEqual(amounts(d), [48000000n, 32000000n, 20000000n]);
    const { snapshot } = prepareSave({ version: 3, input: d });
    for (const r of snapshot.reviews) {
      assert.equal(r.entry.optional, true);
      assert.ok(r.entry.record.includes(date || '미입력'));
      assert.equal(r.entry.late, date === '2025-01-06');
    }
  }
  lease.demandDate = '2025-07-01';
  assert.equal(review(d).draft, undefined);
});
test('임차권등기 시점이 바뀌면 요구일 필수 여부가 바뀌고 원본은 보존', () => {
  const d = practice(122),
    c = d.creditors[0].claims[0];
  c.facts.leaseRegistrationDate.value = '2024-11-01';
  assert.ok(claimGuide(c, d, baseline).includes('배당요구일'));
  assert.equal(review(d).draft, undefined);
  c.demandDate = d.demandDeadline;
  assert.ok(review(d).draft);
  c.facts.leaseRegistrationDate.value = '2024-06-01';
  c.participationRoute = 'registration';
  assert.ok(review(d).draft);
  assert.equal(c.demandDate, d.demandDeadline);
  c.facts.leaseExtinguished.value = 'no';
  assert.equal(review(d).draft, undefined);
});
test('신청 명의 대조는 다른 권리의 경매신청 여부를 변경하지 않는다', () => {
  const d = practice(122);
  const extra = right('general', {}, { participationRoute: 'auction', auctionApplicationDate: '2024-10-04' });
  d.creditors.push({ id: 'third', name: '채권자 을', claims: [extra] });
  assert.ok(applications(d).mismatch);
  d.applicantName = '신한은행, 채권자 을';
  assert.equal(applications(d).mismatch, false);
  assert.equal(applications(d).entries.length, 2);
  extra.participationRoute = 'demand';
  assert.ok(applications(d).mismatch);
  assert.equal(extra.auctionApplicationDate, '2024-10-04');
  assert.ok(!JSON.stringify(timeline(d)).includes('채권자 을 · 경매신청'));
});
test('선행 가압류와 신청 채권의 선택 요구일은 순위나 배당에 영향을 주지 않는다', () => {
  const d = practice(112);
  const original = review(d).draft;
  for (const owner of d.creditors) owner.claims[0].demandDate = '2025-02-01';
  assert.deepEqual(review(d).draft, original);
});
test('후행 담보권과 가압류는 여전히 종기 내 요구 확인', () => {
  for (const kind of ['mortgage', 'provisional']) {
    const d = scenario([right(kind, { registrationDate: '2024-02-01' }), right('general')]);
    const c = d.creditors[0].claims[0];
    c.demandDate = '';
    assert.equal(participation(d, c).optional, false);
    assert.equal(review(d).draft, undefined);
    c.demandDate = d.demandDeadline;
    assert.ok(review(d).draft);
  }
});
test('결과 화면에 당연배당 근거와 실제 요구일, 구간별 배당액 표시', () => {
  const data = practice(122);
  data.creditors[0].claims[0].demandDate = '2025-01-07';
  const { DistributionReport } = load('src/app/auction-distribution/DistributionReport.tsx');
  const html = require('react-dom/server').renderToStaticMarkup(
    require('react').createElement(DistributionReport, { data, result: review(data), showDraft: true }),
  );
  for (const expected of [
    '당연배당 · 개시결정 전 임차권등기',
    '배당요구일 2025-01-07 (종기 후)',
    '48,000,000원',
    '32,000,000원',
    '신청일 2024-10-04',
  ])
    assert.ok(html.includes(expected), expected);
});
