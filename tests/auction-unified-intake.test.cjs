const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { practice } = load('src/lib/auction/examples.ts');
const { prepareSave } = load('src/lib/auction/storage.ts');
const { emptyAuctionClaimV2 } = load('src/lib/auction-distribution-v2.ts');
const { intakeSave, readIntakeRecord, newIntake, stripSample } = load('src/lib/auction/intake.ts');

const { exampleNames, lessonCatalog, lessonOrder } = load('src/lib/auction/rules.ts');

test('전체 연습 사례를 동일한 입력 화면의 저장 경로로 왕복한다', () => {
  for (const id of lessonOrder) {
    const data = practice(id);
    assert.equal(intakeSave(data), undefined);
    const payload = intakeSave(data, 1);
    assert.equal(payload.version, 3);
    const row = prepareSave(payload);
    const opened = readIntakeRecord(JSON.parse(JSON.stringify(row)));
    assert.equal(opened.data.rules.sample, id);
    assert.equal(Boolean(opened.report.draft), id !== 120, String(id));
    assert.deepEqual(intakeSave(opened.data, 1), payload);
  }
});

test('기본 초안 자동저장 전후에 상가, 공과금, 전세권을 추가해도 같은 기준 항목을 제공한다', () => {
  const initial = newIntake();
  const saved = readIntakeRecord(prepareSave(intakeSave(initial, 1))).data;
  for (const kind of ['commercialTenant', 'publicCharge', 'jeonse', 'mortgage']) {
    const add = (data) => ({
      ...data,
      creditors: [{ id: '1', name: '갑', claims: [emptyAuctionClaimV2('1', kind)] }],
    });
    const payload = intakeSave(add(initial), 1);
    assert.equal(payload.version, 3);
    assert.deepEqual(payload, intakeSave(add(saved), 1));
    assert.ok(prepareSave(payload));
  }
});

test('권리 추가 시 기존 근저당의 전용 자료를 유실하지 않는다', () => {
  const claim = emptyAuctionClaimV2('a', 'mortgage');
  claim.facts.mortgageType = { value: 'maximum', status: 'verified', source: '등기' };
  const before = { ...newIntake(), creditors: [{ id: '1', name: '갑', claims: [claim] }] };
  const after = {
    ...before,
    creditors: [...before.creditors, { id: '2', name: '을', claims: [emptyAuctionClaimV2('b', 'jeonse')] }],
  };
  assert.deepEqual(readIntakeRecord(prepareSave(intakeSave(after, 1))).data.creditors, after.creditors);
});

test('불완전한 계산 저장본과 잘못된 금액은 입력을 교체하기 전에 차단한다', () => {
  const input = practice(1);
  assert.equal(readIntakeRecord({ version: 3, input }), undefined);
  assert.equal(
    readIntakeRecord({ version: 3, input, snapshot: { ruleVersion: 'v1', draft: { distributed: '오류' } } }),
    undefined,
  );
  assert.equal(readIntakeRecord({ version: 1 }), undefined);
});

test('연습 해설은 원본 기준으로 계산 과정을 설명하고 변경 결과는 배당표에만 반영한다', () => {
  const { LessonList, LessonReview } = load('src/app/auction-distribution/Practice.tsx');
  const { reviewDistribution } = load('src/lib/auction/review.ts');
  const render = (component, props) => require('react-dom/server').renderToStaticMarkup(
    require('react').createElement(component, props));
  const list = render(LessonList, {});
  assert.equal(new Set(lessonOrder).size, lessonOrder.length);
  assert.equal(lessonOrder.length, Object.keys(exampleNames).length);
  assert.equal(lessonCatalog.length, lessonOrder.length);
  assert.equal((list.match(/<button/g) || []).length, lessonOrder.length);
  assert.match(list, /기초 · 배당 원리/);
  assert.match(list, /권리별 · 주요 권리 배당/);
  assert.match(list, /심화 · 경합과 배당 조정/);
  assert.match(list, /배당표 실무 · 보류 · 각주 · 잉여금/);
  assert.match(list, /다물건 배당 · 매각물건별 · 공동저당/);
  assert.match(list, /28 · 개별매각 · 물건별 근저당과 당해세 안분/);
  assert.match(list, /29 · 형식적 경매 · 가압류 공탁과 신청인 잉여금/);
  assert.match(list, /30 · 일괄매각 · 물상보증인 공동저당 우선 충당/);
  assert.match(list, /31 · 일괄매각 · 복수 당해세와 공통 일반채권/);
  for (const id of lessonOrder) {
    const result = reviewDistribution(practice(id));
    const view = render(LessonReview, { id });
    assert.match(view, /원본 해설/);
    assert.doesNotMatch(view, /<table|현재 입력|원본 다시 불러오기/);
    assert.match(view, /배당 결과|입력 예시 결과/);
    if (id === 5) assert.match(view, /150 \+ 50 − 150 = 50/);
    else assert.match(view, /판단 근거[\s\S]*(계산 과정|입력 방법)/);
    if (id === 6) assert.match(view, /375만원 − 75만원 = 300만원/);
    if (id === 104) assert.equal(result.draft.remainder, 28000000n);
    if (id === 112) assert.equal(result.draft.deposit, 10000000n);
    if (id === 120) assert.match(view, /보류/);
    if (id === 128) assert.match(view, /목록 1·2·4의 집행비용은 역산한 가정값/);
    if (id === 129) assert.match(view, /파주시에 20,210원.*저축은행 몫 4,549,886원.*신청인 갑에게 1순위 잉여금/);
    if (id === 130) assert.match(view, /93다25417.*이영희의 잉여금/);
    if (id === 131) assert.match(view, /2,900만 원.*15,666,667원/);
  }
  const data = practice(120);
  data.creditors.forEach((c,i) => {
    c.claims[0].facts.registrationReceipt = {value:String(101+i),status:'verified',source:'연습'};
  });
  const result = reviewDistribution(data);
  assert.deepEqual(result.draft.rows.map(r=>r.paid), [70000000n,30000000n]);
  const view = render(LessonReview, {id:120});
  assert.match(view,/보류/);
  assert.match(view,/입력 예시 결과/);
  assert.doesNotMatch(view,/70,000,000원/);
});

test('stripSample는 연습 사례 표시를 원본 변경 없이 제거하고 저장 왕복 후 배당액을 유지한다', () => {
  const fresh = newIntake();
  assert.equal(stripSample(fresh), fresh);

  const original = practice(4);
  const stripped = stripSample(original);
  assert.equal(original.rules.sample, 4);
  assert.equal(stripped.rules.sample, undefined);
  assert.equal(stripped.exampleNumber, undefined);

  const withExampleNumber = { ...stripped, exampleNumber: 3 };
  assert.equal(stripSample(withExampleNumber).exampleNumber, undefined);

  const payload = intakeSave(stripped, 1);
  const row = prepareSave(payload);
  const opened = readIntakeRecord(JSON.parse(JSON.stringify(row)));
  assert.equal(opened.data.rules.sample, undefined);
  assert.equal(opened.data.exampleNumber, undefined);
  assert.equal(opened.report.draft.distributed, '400000000');
});
