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

test('권리별 사례 06~15는 법원 구분·호칭 중복 제거·불필요 경고/보충명세 제거·채권신고액 반영이 적용된다', () => {
  const { distributionEntries } = load('src/app/auction-distribution/distributionEntries.ts');
  const { distributionPages } = load('src/app/auction-distribution/distributionSheet.ts');
  for (const id of [1, 3, 108, 109, 122]) {
    const raw = practice(id);
    assert.equal(raw.court, '의정부지방법원 고양지원');
    assert.equal(raw.auctionDivision, '경매1계');
  }
  for (const id of [110, 111, 112, 121, 124]) {
    const raw = practice(id);
    assert.equal(raw.court, '전주지방법원');
    assert.equal(raw.auctionDivision, '경매1계');
  }

  const c1 = renderCase(1);
  const card = distributionEntries(c1.data, c1.result).creditors.find(e => e.row.name === '국민카드');
  assert.equal(card.reason, '배당요구권자\n(가압류채권\n2024.11.05.)');

  const c112 = renderCase(112);
  assert.ok(!c112.html.includes('원금만 청구하여 이자와 비용 제외'));
  assert.ok(c112.html.includes('공탁'));

  const c121 = renderCase(121);
  const holder = c121.data.creditors.find(c => c.name === '가등기권자').claims[0];
  assert.equal(holder.claimedPrincipal, '60000000');
  const holderReview = c121.result.reviews.find(r => r.name === '가등기권자');
  assert.ok(!holderReview.reasons.some(s => s.includes('신고액 미입력')));

  for (const id of [111, 122, 124]) {
    const c = renderCase(id);
    const pages = distributionPages(c.data, c.result);
    assert.equal(pages.some(p => !('table' in p) && p.title.startsWith('배당표 보충 명세')), false);
    const header = pages[0].table.rows[0].cells[0].paragraphs.map(p => p.text).join(' ');
    assert.ok(!header.includes('… (별지)'), header);
  }
});

test('심화 사례 16~23은 법원 구분·증액 보증금 기준일 수정·근저당 원리금 분리가 반영된다', () => {
  const { distributionEntries } = load('src/app/auction-distribution/distributionEntries.ts');
  for (const id of [2, 4, 5, 6, '6b', 7]) {
    const raw = practice(id);
    assert.equal(raw.court, '의정부지방법원 고양지원');
    assert.equal(raw.auctionDivision, '경매1계');
  }
  for (const id of [119, 123]) {
    const raw = practice(id);
    assert.equal(raw.court, '전주지방법원');
    assert.equal(raw.auctionDivision, '경매1계');
  }

  const c119 = renderCase(119);
  const inc = distributionEntries(c119.data, c119.result).creditors[2];
  assert.equal(inc.reason, '확정일자부임차인\n(증액분 확정 2024.01.05.)');

  for (const [id, expectedParts, expectedPaid] of [
    [6, [10000000n, 3000000n, 0n], 11250000n],
    [5, [10000000n, 3000000n, 0n], 11500000n],
    [7, [9000000n, 3000000n, 0n], 9600000n],
  ]) {
    const c = renderCase(id);
    const bank = distributionEntries(c.data, c.result).creditors.find(e => e.row.name === '신한은행');
    assert.deepEqual(bank.parts, expectedParts);
    assert.equal(bank.row.paid, expectedPaid);
  }
});

test('배당표 실무 사례 24~27은 법원 구분·125 경고 제거·120 채권최고액 통일이 반영된다', () => {
  for (const id of [120, 125, 127]) {
    const raw = practice(id);
    assert.equal(raw.court, '전주지방법원');
    assert.equal(raw.auctionDivision, '경매1계');
  }
  assert.equal(practice(126).court, '의정부지방법원 고양지원');
  assert.equal(practice(126).auctionDivision, '경매1계');

  const c125 = renderCase(125);
  assert.ok(!c125.html.includes('border-amber-500'));

  const c120 = renderCase(120);
  assert.equal(c120.result.draft, undefined);
  assert.equal(c120.data.creditors[0].claims[0].facts.maximumAmount.value, '84000000');
  assert.equal(c120.data.creditors[1].claims[0].facts.maximumAmount.value, '60000000');
});

test('다물건 사례 28~31은 법원 구분·131 불필요 경고 제거가 반영된다', () => {
  const c128Raw = practice(128);
  assert.equal(c128Raw.court, '전주지방법원');
  assert.equal(c128Raw.auctionDivision, '경매1계');
  assert.equal(c128Raw.location, '전북특별자치도 전주시');

  const c129Raw = practice(129);
  assert.equal(c129Raw.court, '의정부지방법원 고양지원');
  assert.equal(c129Raw.auctionDivision, '경매1계');

  for (const id of [130, 131]) {
    const raw = practice(id);
    assert.equal(raw.court, '수원지방법원');
    assert.equal(raw.auctionDivision, '경매1계');
  }

  const c131 = renderCase(131);
  assert.ok(!c131.html.includes('원금만 청구하여 이자와 비용 제외'));
  assert.ok(c131.html.includes('서울캐피탈') && c131.html.includes('공탁'));
});
