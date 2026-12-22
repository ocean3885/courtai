const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { practice } = load('src/lib/auction/examples.ts');
const { lessonOrder } = load('src/lib/auction/rules.ts');
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { distributionPages, distributionHwpx } = load('src/app/auction-distribution/distributionSheet.ts');
const { readZipEntries } = load('src/lib/zip-writer.ts');

function section(pages) {
  const files = readZipEntries(distributionHwpx(pages));
  const decode = name => new TextDecoder().decode(files.find(f => f.name === name).data);
  assert.equal(decode('mimetype'), 'application/hwp+zip');
  return decode('Contents/section0.xml');
}

test('모든 사례의 배당표와 HWPX는 같은 채권 순서와 연속 잔액을 사용하고 보류 사건은 출력하지 않는다', () => {
  for (const id of lessonOrder) {
    const data = prepareCaseForReview(practice(id));
    const result = reviewDistribution(data);
    if (id === 120) {
      assert.throws(() => distributionPages(data,result), /계산/);
      continue;
    }
    const pages = distributionPages(data,result);
    const tables = pages.filter(p => p.table);
    assert.equal(tables.length, Math.ceil(result.draft.rows.length / 3));
    let rest = result.available;
    result.draft.rows.forEach((row,i) => {
      const rows = tables[Math.floor(i / 3)].table.rows;
      const value = label => rows.find(r => r.cells[0].text === label).cells[i%3+1].text;
      assert.equal(value('채 권 자'),row.name);
      assert.equal(value('배 당 액'),row.paid.toLocaleString('ko-KR'));
      rest -= row.paid;
      assert.equal(value('잔 여 액'),rest.toLocaleString('ko-KR'));
      if (row.settlement === 'deposit' && row.paid) assert.match(value('공 탁 번 호\n(공 탁 일)'), /공탁 예정/);
    });
    assert.equal(rest,result.draft.remainder);
    const xml = section(pages);
    assert.equal((xml.match(/<hp:tbl /g)||[]).length,tables.length);
    assert.match(xml,/부동산의 표시/);
    assert.equal((xml.match(/pageBreak="1"/g)||[]).length,pages.length-1);
    if (id === 123) assert.match(xml,/보증기관\s+20,000,000원/);
  }
});

test('기타 재원은 한 번만 합산하고 미분류액과 별지 특수문자를 보존한다', () => {
  const data = prepareCaseForReview(practice(101));
  Object.assign(data,{otherProceeds:'1000',fundDetails:['200','300','','400'],auctionDivision:'경매5계',
    propertyLabel:'1. 토지 <가> & 건물\n2. 부속 건물',court:'테스트지방법원'});
  const result = reviewDistribution(data);
  const pages = distributionPages(data,result);
  const xml = section(pages);
  assert.equal(result.proceeds,100001000n);
  assert.match(xml,/토지 &lt;가&gt; &amp; 건물/);
  assert.match(xml,/경매5계/);
  assert.match(xml,/기타 \(미분류\)/);
  data.fundDetails[0] = '500';
  assert.throws(() => distributionPages(data,reviewDistribution(data)), /초과/);
});
