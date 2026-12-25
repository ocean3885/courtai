const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const loadTs = require('./load-ts.cjs');

const load = loadTs();
const { practice } = load('src/lib/auction/examples.ts');
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { timeline } = load('src/lib/auction/rules.ts');
const { DistributionReport } = load('src/app/auction-distribution/DistributionReport.tsx');

function renderCase(id) {
  const data = prepareCaseForReview(practice(id));
  const result = reviewDistribution(data);
  const html = renderToStaticMarkup(
    React.createElement(DistributionReport, { data, result, showDraft: true }),
  );
  return { data, result, html };
}

function countOccurrences(text, needle) {
  return text.split(needle).length - 1;
}

test('다물건 사례 28은 각주가 한 번만 출력되고 타임라인에 등기 접수번호가 표시된다', () => {
  const { data, html } = renderCase(128);
  assert.equal(countOccurrences(html, '배당표 각주 · 통지 사항'), 1);
  assert.equal(countOccurrences(html, '이 재원에 대한 검토용 초안입니다.'), 1);
  const entries = JSON.stringify(timeline(data));
  assert.ok(entries.includes('제11440호'), 'timeline should include 제11440호');
  assert.ok(entries.includes('제11444호'), 'timeline should include 제11444호');
});

test('다물건 사례 29는 각주가 한 번만 출력되고 빈 물건에 지급액 섹션이 비어 있지 않는다', () => {
  const { html } = renderCase(129);
  assert.equal(countOccurrences(html, '배당표 각주 · 통지 사항'), 1);
  // 목록 1에는 공탁 항목이 있어 1회만 렌더링되고, 채권자 0건인 그 밖의 목록에는 렌더링되지 않아야 한다.
  assert.equal(countOccurrences(html, '채권자 예상 지급액 · 공탁액'), 1);
  assert.equal(countOccurrences(html, '채권자 예상 지급액<'), 0);
});

test('다물건 사례 30은 일괄매각 배지와 채무자·물상보증인 소유 구분을 표시한다', () => {
  const { html } = renderCase(130);
  assert.ok(html.includes('일괄매각'));
  assert.ok(html.includes('채무자 소유'));
  assert.ok(html.includes('물상보증인 소유'));
});

test('다물건 사례 31은 공통 일반채권 배당이유에 공통 참가 물건별 배정분을 표시한다', () => {
  const { html } = renderCase(131);
  assert.ok(html.includes('공통 참가 물건별 배정분'));
});

test('사례 16·19는 배당 조정 탭 건수를 표시하고 0원 채권자 지급 카드를 제외한다', () => {
  const c2 = renderCase(2);
  assert.ok(c2.html.includes('배당 조정 (1)'));
  assert.ok(c2.html.includes('압류선착 조정 1건'));
  assert.ok(!/<span>서울보증보험<\/span>[^<]*<\/span><b[^>]*>0원<\/b>/.test(c2.html));

  const c4 = renderCase(4);
  assert.ok(c4.html.includes('배당 조정 (4)'));
  assert.ok(c4.html.includes('흡수 3건'));
  assert.ok(c4.html.includes('당해세 대신 변제 1건'));
  assert.ok(!/<span>고양세무서<\/span>[^<]*<\/span><b[^>]*>0원<\/b>/.test(c4.html));
  assert.ok(c4.html.includes('미배당'));
});

test('사례 12는 가압류 공탁 항목을 공탁 배지와 함께 표시한다', () => {
  const { html } = renderCase(112);
  assert.ok(html.includes('채권자 예상 지급액 · 공탁액'));
  assert.ok(html.includes('가압류권자'));
  assert.ok(html.includes('>공탁<'));
});

test('사례 08은 주의사항 목록에 빈 <li> 요소를 렌더링하지 않는다', () => {
  const { html } = renderCase(108);
  assert.ok(!html.includes('<li></li>'));
});

test('사례 01은 배당 조정이 없으면 탭을 숨기고 중복 참가근거 버튼을 노출하지 않는다', () => {
  const { html } = renderCase(101);
  assert.ok(!html.includes('배당 조정'));
  assert.ok(!html.includes('참가·제외 사유 및 채권액 산정 근거 보기'));
});

test('기초 사례 01~05는 전주지방법원·경매1계로 채워지고 사례 02 경고 제거·사례 03 원리금 분리가 반영된다', () => {
  const { distributionEntries } = load('src/app/auction-distribution/distributionEntries.ts');
  for (const id of [101, 102, 103, 104, 105]) {
    const raw = practice(id);
    assert.equal(raw.court, '전주지방법원');
    assert.equal(raw.auctionDivision, '경매1계');
  }
  const c102 = renderCase(102);
  assert.ok(!c102.html.includes('border-amber-500'));

  const c103 = renderCase(103);
  const entry = distributionEntries(c103.data, c103.result).creditors[0];
  assert.deepEqual(entry.parts, [100000000n, 30000000n, 0n]);
  assert.equal(entry.maximum, 120000000n);
  assert.equal(entry.row.paid, 120000000n);
  assert.equal(c103.result.draft.remainder, 30000000n);
});
