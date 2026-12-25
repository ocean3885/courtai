const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { practice } = load('src/lib/auction/examples.ts');
const { lessonOrder } = load('src/lib/auction/rules.ts');
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { distributionPages, distributionHwpx, sheetPageNumbers } = load('src/app/auction-distribution/distributionSheet.ts');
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
    const xml = section(pages);
    assert.equal((xml.match(/<hp:tbl /g)||[]).length,tables.length);
    assert.equal((xml.match(/pageBreak="1"/g)||[]).length,pages.length-1);
    if (result.pools) {
      // 통합 모드: 전체 배당 가능액부터 0원까지 연속 잔액 검증
      let unifiedRest = result.available;
      for (const tbl of tables) {
        const rows = tbl.table.rows;
        for (let r = 0; r < rows.length; r++) {
          if (rows[r].cells[0].text !== '채 권 자') continue;
          const bandRows = rows.slice(r, r + 12);
          const names = bandRows[0].cells.slice(-3);
          const paids = bandRows[8].cells.slice(-3);
          const rems = bandRows[9].cells.slice(-3);
          for (let c = 0; c < 3; c++) {
            if (!names[c].text) continue;
            unifiedRest -= BigInt(paids[c].text.replaceAll(',', ''));
            assert.equal(rems[c].text, unifiedRest.toLocaleString('ko-KR'));
          }
        }
      }
      assert.equal(unifiedRest, 0n);
    }
    const perPoolPages = result.pools
      ? distributionPages(data, result, undefined, undefined, { multiPoolMode: 'perPool' })
      : pages;
    const perPoolTables = perPoolPages.filter(p => p.table);
    const groups = result.pools ?? [{ input: data, result }];
    let tableIndex = 0;
    for (const group of groups) {
      const { draft, available } = group.result;
      const paidRows = draft.rows.flatMap(r => {
        const sub = r.substitute ?? 0n;
        return [
          ...(sub ? [{ ...r, name: r.beneficiary, paid: sub }] : []),
          ...(r.paid > sub ? [{ ...r, paid: r.paid - sub }] : []),
        ];
      });
      const surplusCount = draft.remainder > 0n ? (group.input.surplusRecipients?.length || 1) : 0;
      const totalCols = paidRows.length + surplusCount;
      const groupTableCount = 1 + (totalCols > 3 ? Math.ceil((totalCols - 3) / 6) : 0);
      const groupBands = [];
      for (const tbl of perPoolTables.slice(tableIndex, tableIndex + groupTableCount)) {
        const rows = tbl.table.rows;
        for (let r = 0; r < rows.length; r++) {
          if (rows[r].cells[0].text === '채 권 자') groupBands.push(rows.slice(r, r + 12));
        }
      }
      let rest = available;
      paidRows.forEach((row, i) => {
        const bandRows = groupBands[Math.floor(i / 3)];
        const value = label => bandRows.find(r => r.cells.some(c => c.text === label)).cells.slice(-3)[i % 3];
        assert.equal(value('채 권 자').text, row.name);
        assert.equal(value('배 당 액').text, row.paid.toLocaleString('ko-KR'));
        rest -= row.paid;
        assert.equal(value('잔 여 액').text, rest.toLocaleString('ko-KR'));
        if (row.settlement === 'deposit' && row.paid) {
          assert.match(value('공 탁 번 호\n(공 탁 일)').text, /년 금제/);
          assert.equal(value('배 당 액').charPr, 3);
        }
      });
      assert.equal(rest, draft.remainder);
      tableIndex += groupTableCount;
    }
    assert.equal(perPoolTables.length, tableIndex);
    if (!result.pools && data.propertyLabel.trim()) assert.match(xml,/부동산의 표시|목록/);
    if (id === 123) assert.match(xml,/보증기관\s+20,000,000원/);
    if (id === 124) {
      assert.match(xml,/10,000,000/);
      assert.match(xml,/건강·요양보험 4,500,000원/);
    }
    if (id === 125) {
      assert.match(xml,/채무자겸소유자\(잉여금\)/);
      assert.match(xml,/서민금융진흥원, 잉여금 채권가압류, 12,000,000원/);
    }
    if (id === 126) {
      assert.equal(tables.length, 2);
      assert.match(xml,/한정상속인 갑/);
      assert.match(xml,/한정상속인 을/);
      assert.match(xml,/30,000,000/);
      assert.match(xml,/20,000,000/);
    }
    if (id === 127) {
      assert.equal(tables.length, 1);
      assert.match(xml,/제101호/);
      assert.match(xml,/제102호/);
      assert.doesNotMatch(xml,/2022\.06\.15/);
    }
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

// Isolate the print model from eligibility decisions using anonymized PDF figures.
function sample(available, entries, ownerName = '') {
  const data = prepareCaseForReview(practice(101));
  Object.assign(data, { ownerName, debtorName: '별도 채무자', salePrice: String(available), otherProceeds: '0', fundDetails: [] });
  data.creditors = entries.map(([kind, principal, interest, limit], i) => ({
    id: i, claims: [{ id: i, kind, claimedPrincipal: String(principal), claimedInterest: String(interest),
      facts: Object.fromEntries(Object.entries({securedPrincipal:principal,contractInterest:interest,
        taxPrincipal:principal,maximumAmount:limit,faceAmount:limit,reported:'yes'}).map(([k,v]) => [k,{value:String(v)}])) }]
  }));
  const rows = entries.map(([kind,,,,claim,paid],i) => ({ kind, claimKey: JSON.stringify([i,i]),
    claim, paid, name: '채권자'+i, priority: i+1, label: kind }));
  const distributed = rows.reduce((sum,r) => sum+r.paid,0n);
  const draft = { rows, distributed, remainder: available-distributed };
  const original = structuredClone(draft);
  const reviews = entries.map(([,principal,interest],i) => ({key:rows[i].claimKey,reported:BigInt(principal+interest)}));
  const pages = distributionPages(data,{ reviews, available, proceeds:available, cost:0n, draft });
  assert.deepEqual(draft,original);
  const bands = pages.filter(p => 'table' in p).flatMap(p => {
    const out = [];
    for (let r = 0; r < p.table.rows.length; r++) {
      if (p.table.rows[r].cells[0].text === '채 권 자') out.push(p.table.rows.slice(r, r + 12));
    }
    return out;
  });
  const cell = (i,label) => bands[Math.floor(i/3)].find(r => r.cells.some(c => c.text === label)).cells.slice(-3)[i%3].text;
  return { pages,cell,xml:section(pages) };
}

test('샘플 1 · 잉여금은 마지막 소유자 열에만 표시하고 별도 보충 명세를 만들지 않는다', () => {
  const {pages,cell,xml} = sample(127232037n,[
    ['mortgage',21900000,4447429,195000000,26347429n,26347429n],
    ['tax',1311990,0,0,1311990n,1311990n],
  ],'소유자 갑');
  assert.equal(pages.length,1);
  assert.deepEqual([0,1,2].map(i => cell(i,'잔 여 액')),['100,884,608','99,572,618','0']);
  assert.equal(cell(2,'채 권 자'),'소유자 갑');
  assert.equal(cell(2,'배 당 순 위'),'3');
  for (const label of ['원 금','계','배 당 액']) assert.equal(cell(2,label),'99,572,618');
  assert.equal(cell(2,'배 당 비 율'),'100 %');
  assert.equal(cell(2,'이 유'),'소유자(잉여금)');
  assert.match(cell(2,'공 탁 번 호\n(공 탁 일)'),/년 금제/);
  assert.match(xml,/소유자\(잉여금\)/);
  assert.doesNotMatch(xml,/별도 채무자/);
});

test('샘플 2 · 배당비율은 소수 둘째 자리로 반올림하고 잉여금이 없으면 열을 추가하지 않는다', () => {
  const {cell,xml} = sample(54185673n,[['mortgage',77000000,9518010,92400000,86518010n,54185673n]]);
  assert.equal(cell(0,'배 당 비 율'),'62.63 %');
  assert.doesNotMatch(xml,/잉여금/);
});

test('샘플 3 · 신고액과 가압류 청구금액을 구분하고 인정액으로 배당비율을 표시한다', () => {
  const {cell,xml} = sample(1778110n,[
    ['tax',320990,0,0,320990n,320990n],
    ['general',22750690,6036141,0,28786831n,970282n],
    ['provisional',12605717,3766619,14443746,14443746n,486838n],
  ]);
  assert.equal(cell(2,'원 금'),'12,605,717');
  assert.equal(cell(2,'이 자'),'3,766,619');
  assert.equal(cell(2,'계'),'16,372,336');
  assert.equal(cell(2,'채 권 최 고 액'),'14,443,746');
  assert.equal(cell(1,'배 당 비 율'),'3.37 %');
  assert.equal(cell(2,'배 당 비 율'),'3.37 %');
  assert.match(xml,/16,372,336.*14,443,746.*3\.37 %/s);
});

test('소유자 이름이 비었으면 채무자로 추정하지 않고 다음 쪽으로 잔액을 이월한다', () => {
  const {cell} = sample(10n,Array(3).fill(['general',1,0,0,1n,1n]));
  assert.equal(cell(2,'잔 여 액'),'7');
  assert.equal(cell(3,'채 권 자'),'소유자');
  assert.equal(cell(3,'배 당 액'),'7');
  assert.equal(cell(3,'잔 여 액'),'0');
});

test('실제 검토 결과에서 한도 적용 전 신고액을 보존하고 분할된 임차권은 중복 기재하지 않는다', () => {
  const { distributionEntries } = load('src/app/auction-distribution/distributionEntries.ts');
  for (const id of [103,3,122]) {
    const data = prepareCaseForReview(practice(id));
    const result = reviewDistribution(data);
    const { creditors } = distributionEntries(data,result);
    if (id === 122) {
      const tenant = creditors.filter(e => ['small','fixed'].includes(e.row.kind));
      assert.equal(tenant.length,2);
      assert.ok(tenant.every(e => e.reported === undefined));
      assert.equal(tenant.reduce((sum,e) => sum+e.parts[0],0n),80000000n);
    } else {
      const entry = creditors.find(e => e.row.kind === (id === 103 ? 'mortgage' : 'small'));
      assert.equal(entry.reported,id === 103 ? 130000000n : 30000000n);
      assert.equal(entry.row.claim,id === 103 ? 120000000n : 25000000n);
      assert.equal(entry.parts.reduce((sum,n) => sum+n,0n),entry.reported);
    }
    result.draft.remainder += 1n;
    assert.throws(() => distributionPages(data,result), /잔액/);
  }
});

test('배당이유는 해당 권리의 신청 여부와 등기 접수번호, 교부청구, 당해세 판단을 반영한다', () => {
  const { distributionReason } = load('src/app/auction-distribution/distributionReason.ts');
  const fact = value => ({status:'verified',value});
  const c = {kind:'mortgage', demandDate:'2024-12-01', facts:{
    ownAuction:fact('yes'), mortgageType:fact('maximum'), registrationReceipt:fact('27944'),
  }};
  const row = {kind:'mortgage',date:'2013-12-16',label:'담보권',receipt:'27944'};
  assert.equal(distributionReason(row,c),'신청채권자\n(근저당권\n2013.12.16.\n제27944호)');
  c.facts.ownAuction = fact('no');
  c.facts.registrationReceipt.status = 'unknown';
  assert.equal(distributionReason(row,c),'배당요구권자\n(근저당권\n2013.12.16.)');
  const tax = {kind:'localTax',facts:{collectionRequestDate:fact('2024-07-01')}};
  const ordinary = {kind:'tax',date:'2024-06-10'};
  assert.equal(distributionReason(ordinary,tax),'교부권자\n(조세\n2024.06.10.)');
  assert.equal(distributionReason({...ordinary,kind:'propertyTax'},tax),'교부권자\n(당해세)');
  tax.facts.collectionRequestDate.status = 'notApplicable';
  assert.equal(distributionReason({...ordinary,seizure:'2024-06-11'},tax),'압류권자\n(조세\n2024.06.10.)');
});

test('사건번호는 저장 후 배당이유에만 표시하고 본압류 이행이나 배당액 변경을 유발하지 않는다', () => {
  const { intakeSave, readIntakeRecord } = load('src/lib/auction/intake.ts');
  const { prepareSave } = load('src/lib/auction/storage.ts');
  const data = practice(112);
  const before = reviewDistribution(prepareCaseForReview(data));
  const c = data.creditors.flatMap(o=>o.claims).find(c=>c.kind==='provisional');
  c.attachmentCaseNumber = '전주 24카단12622';
  c.titleCaseNumber = '서울중앙24가소1920382';
  const saved = prepareSave(intakeSave(data,1));
  const opened = prepareCaseForReview(readIntakeRecord(JSON.parse(JSON.stringify(saved))).data);
  const after = reviewDistribution(opened);
  assert.deepEqual(after.draft.rows,before.draft.rows);
  const pages = distributionPages(opened,after);
  const reasons = pages[0].table.rows.find(r=>r.cells[0].text==='이 유').cells.map(c=>c.text);
  assert.ok(reasons.includes('가압류권자\n(전주 24카단12622\n서울중앙24가소1920382)'));
  assert.match(section(pages),/전주 24카단12622.*서울중앙24가소1920382/s);
  assert.doesNotMatch(section(pages),/본압류 이행/);
  c.titleCaseNumber = '긴법원명'.repeat(16)+'2024가소123';
  const prepared = prepareCaseForReview(data);
  const long = distributionPages(prepared,reviewDistribution(prepared));
  assert.match(long[long.length-1].lines.join(''),/2024가소123/);
  assert.match(section(long),/상세 이유 별지/);
  c.titleCaseNumber = 'a'.repeat(101);
  assert.equal(intakeSave(data,1),undefined);
});

test('배당표는 A4 본문 높이를 지키고 공탁 기입란과 서명란을 실제 지급 정보와 구별한다', () => {
  const data = prepareCaseForReview(practice(103));
  Object.assign(data,{court:'전주지방법원',caseNumber:'2025타경123',auctionDivision:'경매5계',
    otherProceeds:'1000',fundDetails:['','','','']});
  const pages = distributionPages(data,reviewDistribution(data));
  const rows = pages[0].table.rows;
  assert.ok(rows.reduce((sum,r) => sum+r.height,0) <= 66000);
  const header = rows[0].cells[0].paragraphs;
  assert.equal(header[0].text.replace(/\s/g,''),data.court);
  assert.match(header[2].text,/2025타경123.*\(경매5계\)/);
  assert.match(rows.at(-1).cells[0].text,/2025\. 6\. 10\./);
  const xml = section(pages);
  assert.match(xml,/년 금제/);
  assert.match(xml,/사법보좌관/);
  assert.doesNotMatch(xml,/전자서명완료/);
  assert.match(xml,/기타 \(미분류\)/);
});

test('배당액이 0원인 후순위 채권자는 배당표 열과 HWPX에서 제외하고 전원 0원이어도 1쪽을 안전하게 출력한다', () => {
  const { pages, cell, xml } = sample(50000000n, [
    ['mortgage', 50000000, 0, 60000000, 50000000n, 50000000n],
    ['general', 20000000, 0, 0, 20000000n, 0n],
    ['provisional', 10000000, 0, 10000000, 10000000n, 0n],
    ['general', 5000000, 0, 0, 5000000n, 0n],
  ]);
  const tables = pages.filter((p) => p.table);
  assert.equal(tables.length, 1);
  assert.equal(cell(0, '채 권 자'), '채권자0');
  assert.equal(cell(0, '배 당 액'), '50,000,000');
  assert.equal(cell(1, '채 권 자'), '');
  assert.equal(cell(2, '채 권 자'), '');
  assert.doesNotMatch(xml, /채권자1|채권자2|채권자3/);

  const empty = sample(0n, [['general', 10000000, 0, 0, 10000000n, 0n]]);
  assert.equal(empty.pages.filter((p) => p.table).length, 1);
  assert.equal(empty.cell(0, '채 권 자'), '');
  assert.doesNotMatch(empty.xml, /채권자0/);
});

test('당해세 일부만 대신 변제하면 같은 순위에서 수령인을 분리하고 잔액을 다음 페이지로 이어간다', () => {
  const { distributionEntries } = load('src/app/auction-distribution/distributionEntries.ts');
  const data = practice(4);
  const tax = data.creditors[0].claims[0];
  tax.kind = 'localTax';
  tax.facts.taxItem.value = '재산세';
  data.creditors[0].name = '시청';
  data.creditors.splice(1,1);
  data.salePrice = '150000000';
  const prepared = prepareCaseForReview(data);
  const result = reviewDistribution(prepared);
  const before = structuredClone(result.draft);
  const { creditors } = distributionEntries(prepared,result);
  assert.deepEqual(creditors.map(({row, balance}) => [row.name,row.priority,row.claim,row.paid,balance]), [
    ['임차인 갑',1,48000000n,48000000n,102000000n],
    ['임차인 갑',2,2000000n,2000000n,100000000n],
    ['시청',2,10000000n,10000000n,90000000n],
    ['임차인 갑',3,90000000n,90000000n,0n],
  ]);
  assert.ok(creditors.every(e => e.percent === '100 %' && e.row.unpaid === 0n));
  const pages = distributionPages(prepared,result);
  assert.equal(pages.filter(p => p.table).length,2);
  const xml = section(pages);
  assert.match(xml,/당해세 변제분/);
  assert.match(xml,/임차인 갑\s+140,000,000원/);
  assert.deepEqual(result.draft,before);
});

test('배당표 각주·통지 메모는 계산액을 바꾸지 않고 저장 왕복 후 보충 명세 별지와 HWPX에 출력한다', () => {
  const { intakeSave, readIntakeRecord } = load('src/lib/auction/intake.ts');
  const { prepareSave } = load('src/lib/auction/storage.ts');
  const data = practice(101);
  const before = reviewDistribution(prepareCaseForReview(data));
  const beforePages = distributionPages(prepareCaseForReview(data), before);
  assert.equal(beforePages.some(p => !('table' in p) && p.title.startsWith('배당표 보충 명세')), false);

  data.distributionNotes = '   \n\t  ';
  const blankPages = distributionPages(prepareCaseForReview(data), reviewDistribution(prepareCaseForReview(data)));
  assert.equal(blankPages.some(p => !('table' in p) && p.title.startsWith('배당표 보충 명세')), false);

  data.distributionNotes = '2026.04.29. 서민금융진흥원, 잉여금 채권가압류, 13,163,822원 통지 접수\n참고: <채권자 & 공탁> 확인 필요';
  const saved = prepareSave(intakeSave(data, 1));
  assert.ok(saved);
  const opened = prepareCaseForReview(readIntakeRecord(JSON.parse(JSON.stringify(saved))).data);
  assert.equal(opened.distributionNotes, data.distributionNotes);
  const after = reviewDistribution(opened);
  assert.deepEqual(after.draft.rows, before.draft.rows);
  assert.equal(after.draft.remainder, before.draft.remainder);

  const pages = distributionPages(opened, after);
  assert.equal(pages.some(p => !('table' in p) && p.title.startsWith('배당표 보충 명세')), false);
  const lastTable = pages.filter(p => 'table' in p).at(-1);
  assert.ok(lastTable?.footnotes?.length);
  assert.match(lastTable.footnotes.join('\n'), /13,163,822원 통지 접수/);
  const xml = section(pages);
  assert.match(xml, /13,163,822원 통지 접수/);
  assert.match(xml, /&lt;채권자 &amp; 공탁&gt;/);

  data.distributionNotes = '긴각주'.repeat(120);
  const longPages = distributionPages(prepareCaseForReview(data), reviewDistribution(prepareCaseForReview(data)));
  const annex = longPages.find(p => !('table' in p) && p.title === '배당표 보충 명세');
  assert.ok(annex);
  assert.match(annex.lines.join('\n'), /배당표 각주 · 통지 사항/);

  data.distributionNotes = '가'.repeat(3001);
  assert.equal(intakeSave(data, 1), undefined);
  data.distributionNotes = '잘못된\u0000문자';
  assert.equal(intakeSave(data, 1), undefined);
});

test('복수 잉여금 귀속자는 원 단위 안분·연속 잔액·저장 왕복을 보존하고 지분 오류와 공유지분은 보류한다', () => {
  const { intakeSave, readIntakeRecord } = load('src/lib/auction/intake.ts');
  const { prepareSave } = load('src/lib/auction/storage.ts');
  const data = practice(101);
  data.salePrice = '140000100';
  data.surplusRecipients = [
    { id: 'r1', name: '상속인 갑', shareNumerator: '1', shareDenominator: '3', role: '한정상속인(잉여금)' },
    { id: 'r2', name: '상속인 을', shareNumerator: '1', shareDenominator: '3', role: '한정상속인(잉여금)' },
    { id: 'r3', name: '상속인 병', shareNumerator: '1', shareDenominator: '3' },
  ];
  const saved = prepareSave(intakeSave(data, 1));
  assert.ok(saved);
  const opened = prepareCaseForReview(readIntakeRecord(JSON.parse(JSON.stringify(saved))).data);
  const result = reviewDistribution(opened);
  assert.ok(result.draft, result.issues.join('\n'));
  const pages = distributionPages(opened, result);
  const tables = pages.filter(p => 'table' in p);
  assert.equal(tables.length, 2);
  const cols = [];
  for (const { table } of tables) {
    const band = label => table.rows.find(r => r.cells.some(c => c.text === label)).cells.slice(-3);
    for (let i = 0; i < 3; i++) {
      if (!band('채 권 자')[i].text) continue;
      cols.push({
        name: band('채 권 자')[i].text,
        rank: band('배 당 순 위')[i].text,
        paid: band('배 당 액')[i].text,
        remaining: band('잔 여 액')[i].text,
        percent: band('배 당 비 율')[i].text,
      });
    }
  }
  const surplusCols = cols.slice(-3);
  assert.deepEqual(surplusCols, [
    { name: '상속인 갑', rank: '3', paid: '6,666,700', remaining: '13,333,400', percent: '100 %' },
    { name: '상속인 을', rank: '3', paid: '6,666,700', remaining: '6,666,700', percent: '100 %' },
    { name: '상속인 병', rank: '3', paid: '6,666,700', remaining: '0', percent: '100 %' },
  ]);

  // 100원 잉여금의 1/3씩 분배 시 34/33/33원 단수 확인
  const odd = structuredClone(data);
  odd.salePrice = '120000100';
  const oddPrepared = prepareCaseForReview(odd);
  const oddResult = reviewDistribution(oddPrepared);
  const { distributionEntries } = load('src/app/auction-distribution/distributionEntries.ts');
  const { surpluses } = distributionEntries(oddPrepared, oddResult);
  assert.deepEqual(surpluses.map(s => [s.name, s.amount, s.balance]), [
    ['상속인 갑', 34n, 66n],
    ['상속인 을', 33n, 33n],
    ['상속인 병', 33n, 0n],
  ]);

  // 지분 합계가 1이 아니면 보류
  const badSum = structuredClone(data);
  badSum.surplusRecipients[2].shareNumerator = '2';
  const badReview = reviewDistribution(prepareCaseForReview(badSum));
  assert.equal(badReview.draft, undefined);
  assert.match(badReview.issues.join('\n'), /지분 합계가 1/);

  // 공유지분 경매는 여전히 보류
  const coOwned = structuredClone(data);
  coOwned.coOwned = 'yes';
  const coReview = reviewDistribution(prepareCaseForReview(coOwned));
  assert.equal(coReview.draft, undefined);
  assert.match(coReview.issues.join('\n'), /공유지분/);

  // 잉여금 0원일 때는 잉여금 열을 추가하지 않음
  const zeroRem = structuredClone(data);
  zeroRem.salePrice = '120000000';
  const zeroPrepared = prepareCaseForReview(zeroRem);
  const zeroResult = reviewDistribution(zeroPrepared);
  assert.equal(zeroResult.draft.remainder, 0n);
  assert.deepEqual(distributionEntries(zeroPrepared, zeroResult).surpluses, []);

  // 스키마 검증: 0 분모 거부
  const zeroDen = structuredClone(data);
  zeroDen.surplusRecipients[0].shareDenominator = '0';
  assert.equal(intakeSave(zeroDen, 1), undefined);
});

test('부동산 5천 자와 각주 3천 자를 저장하고 별지와 HWPX에 빈 줄과 들여쓰기를 유지한다', () => {
  const { intakeSave, readIntakeRecord } = load('src/lib/auction/intake.ts');
  const { prepareSave } = load('src/lib/auction/storage.ts');
  const data = practice(101);
  data.propertyLabel = '1. 토지\n\n  지번\n'.padEnd(4996, '가') + '토지끝표';
  data.distributionNotes = '통지\r\n\r\n  채권자\r\n'.padEnd(2996, '나') + '각주끝표';
  const saved = prepareSave(intakeSave(data, 1));
  assert.ok(saved);
  const opened = prepareCaseForReview(readIntakeRecord(JSON.parse(JSON.stringify(saved))).data);
  assert.equal(opened.propertyLabel, data.propertyLabel);
  assert.equal(opened.distributionNotes, data.distributionNotes);
  const pages = distributionPages(opened, reviewDistribution(opened));
  const xml = section(pages);
  for (const [title, first, indent, last, fill, original] of [
    ['부동산의 표시', '1. 토지', '  지번', '토지끝표', '가', data.propertyLabel],
    ['배당표 보충 명세', '통지', '  채권자', '각주끝표', '나', data.distributionNotes],
  ]) {
    const annex = pages.filter(p => p.title?.startsWith(title));
    assert.ok(annex.length > 1 && annex.every(p => p.lines.length <= 32));
    const lines = annex.flatMap(p => p.lines);
    const start = lines.indexOf(first);
    assert.deepEqual(lines.slice(start, start + 3), [first, '', indent]);
    assert.ok(lines.join('').endsWith(last));
    assert.equal(xml.split(fill).length, original.split(fill).length);
    assert.ok(xml.includes('<hp:t>' + indent + '</hp:t>'));
  }
  assert.equal(intakeSave({...data, propertyLabel: data.propertyLabel + '가'}, 1), undefined);
  assert.equal(intakeSave({...data, distributionNotes: data.distributionNotes + '나'}, 1), undefined);
});

test('1단계 양식 · 9명 채권자는 2쪽(1쪽 3열+2쪽 2단 6열)으로 출력하고 서명란은 마지막 쪽에만 둔다', () => {
  const entries = Array.from({ length: 9 }, () => ['general', 1000000, 0, 0, 1000000n, 1000000n]);
  const { pages, cell } = sample(9000000n, entries);
  const tables = pages.filter(p => 'table' in p);
  assert.equal(tables.length, 2);
  assert.equal(tables[0].isContinuation, false);
  assert.equal(tables[0].hasSignature, false);
  assert.equal(tables[1].isContinuation, true);
  assert.equal(tables[1].hasSignature, true);
  assert.ok(tables[0].table.rows.reduce((s, r) => s + r.height, 0) <= 66000);
  assert.ok(tables[1].table.rows.reduce((s, r) => s + r.height, 0) <= 66000);
  assert.equal(tables[1].table.rows.filter(r => r.cells[0].text === '채 권 자').length, 2);
  assert.equal(tables[1].table.rows.some(r => r.cells.some(c => c.text?.includes('사법보좌관'))), true);
  assert.equal(tables[0].table.rows.some(r => r.cells.some(c => c.text?.includes('사법보좌관'))), false);
  assert.equal(cell(0, '채 권 자'), '채권자0');
  assert.equal(cell(8, '채 권 자'), '채권자8');
  assert.equal(cell(8, '잔 여 액'), '0');
});

test('1단계 양식 · 부동산 표시는 공란 시 별지 생략, 1줄 시 직접 기재, 다중 줄 시 별지 출력한다', () => {
  const base = prepareCaseForReview(practice(101));
  const emptyPages = distributionPages(base, reviewDistribution(base));
  assert.equal(emptyPages.some(p => !('table' in p) && (p.title === '부동산의 표시' || p.title === '목록')), false);

  const inline = { ...base, propertyLabel: '1. 전주시 덕진구 금암동 565-3 대 209㎡' };
  const inlinePages = distributionPages(inline, reviewDistribution(inline));
  assert.equal(inlinePages.some(p => !('table' in p) && p.title === '부동산의 표시'), false);
  const inlinePropRow = inlinePages[0].table.rows.find(r => r.cells[0].text === '매각부동산');
  assert.equal(inlinePropRow.cells[1].text, inline.propertyLabel);

  const multi = { ...base, propertyLabel: '1. 토지\n2. 건물' };
  const multiPages = distributionPages(multi, reviewDistribution(multi));
  const multiPropRow = multiPages[0].table.rows.find(r => r.cells[0].text === '매각부동산');
  assert.equal(multiPropRow.cells[1].text, '별지 기재와 같음');
  assert.ok(multiPages.some(p => !('table' in p) && p.title === '부동산의 표시'));
});

test('1단계 양식 · 당해세 대신 변제 사례 19는 표 하단에 자동 각주를 표시한다', () => {
  const data = prepareCaseForReview(practice(4));
  const pages = distributionPages(data, reviewDistribution(data));
  const lastTable = pages.filter(p => 'table' in p).at(-1);
  assert.ok(lastTable?.footnotes?.some(f => f.includes('국세기본법 제35조 제7항')));
  assert.match(section(pages), /국세기본법 제35조 제7항/);
});

test('페이지 번호는 총쪽수-현재쪽 형식으로 표시하고 배당표 보충 명세는 제외한다', () => {
  const single = prepareCaseForReview(practice(101));
  const singlePages = distributionPages(single, reviewDistribution(single));
  assert.deepEqual(sheetPageNumbers(singlePages), { total: 1, labels: ['1-1'] });
  const singleXml = section(singlePages);
  assert.ok(singleXml.includes('<hp:t>1-1</hp:t>'));

  const multi = prepareCaseForReview(practice(128));
  multi.propertyLabel = '1. 목록 1\n2. 목록 2\n3. 목록 3\n4. 목록 4';
  const multiPages = distributionPages(multi, reviewDistribution(multi));
  assert.deepEqual(
    sheetPageNumbers(multiPages),
    { total: 3, labels: ['3-1', '3-2', '3-3', undefined] },
  );
  const multiXml = section(multiPages);
  for (const label of ['3-1', '3-2', '3-3']) {
    assert.ok(multiXml.includes(`<hp:t>${label}</hp:t>`), `missing HWPX page label ${label}`);
  }
  assert.ok(!multiXml.includes('<hp:t>3-4</hp:t>'));
  assert.ok(!multiXml.includes('<hp:t>4-4</hp:t>'));

  const perPoolPages = distributionPages(multi, reviewDistribution(multi), undefined, undefined, { multiPoolMode: 'perPool' });
  assert.deepEqual(
    sheetPageNumbers(perPoolPages),
    { total: 5, labels: ['5-1', '5-2', '5-3', '5-4', '5-5', undefined] },
  );
});

test('각주가 있는 단면 배당표는 HWPX 가용 높이 안으로 실제 축소된다', () => {
  for (const id of [4, 125, 129]) {
    const data = prepareCaseForReview(practice(id));
    const pages = distributionPages(data, reviewDistribution(data));
    const lastTable = pages.filter(p => 'table' in p).at(-1);
    const totalRowHeight = lastTable.table.rows.reduce((sum, r) => sum + (r.height ?? 0), 0);
    assert.ok(lastTable.footnotes?.length > 0, `case ${id} expected footnotes`);
    assert.ok(totalRowHeight <= 61000, `case ${id} row height ${totalRowHeight} exceeds 61000`);
  }
});

test('주석은 표가 중간에서 끝나도 웹 미리보기·인쇄와 HWPX에서 항상 최하단에 배치된다', () => {
  const fs = require('node:fs');
  const css = fs.readFileSync('src/app/auction-distribution/distributionPreview.css', 'utf8');
  assert.match(css, /\.ad-paper\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s);
  assert.match(css, /\.ad-footnotes\s*\{[^}]*margin-top:\s*auto;/s);

  // 반쪽 계속 페이지에 각주가 붙는 사례 28(통합) -> 표와 각주 구분선 사이에 빈 문단 스페이서 삽입
  const c128 = prepareCaseForReview(practice(128));
  const p128 = distributionPages(c128, reviewDistribution(c128));
  const xml128 = section(p128);
  assert.match(xml128, /<hp:margin[^>]*footer="1417"[^>]*bottom="2834"/);
  const lastTblEnd = xml128.lastIndexOf('</hp:tbl>');
  const sepIdx = xml128.indexOf('────────────────────', lastTblEnd);
  assert.ok(lastTblEnd > 0 && sepIdx > lastTblEnd);
  const between128 = xml128.slice(lastTblEnd, sepIdx);
  const spacerCount128 = (between128.match(/<hp:t><\/hp:t>/g) || []).length;
  assert.ok(spacerCount128 >= 18, `expected >= 18 blank paragraphs on case 128 p2, got ${spacerCount128}`);

  // 가득 찬 단면 페이지(사례 19, 29) -> 불필요한 빈 문단 없음
  for (const id of [4, 129]) {
    const data = prepareCaseForReview(practice(id));
    const xml = section(distributionPages(data, reviewDistribution(data)));
    const tblEnd = xml.lastIndexOf('</hp:tbl>');
    const sep = xml.indexOf('────────────────────', tblEnd);
    const between = xml.slice(tblEnd, sep);
    const spacerCount = (between.match(/<hp:t><\/hp:t>/g) || []).length;
    assert.equal(spacerCount, 0, `expected 0 blank paragraphs on full case ${id}, got ${spacerCount}`);
  }
});
