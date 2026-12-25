const { test } = require('node:test');
const assert = require('node:assert/strict');
const plans = require('./fixtures/auction-plans.json');
const { planInput } = require('./fixtures/auction-plan-input.cjs');
const load = require('./load-ts.cjs')();
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { distributionEntries } = load('src/app/auction-distribution/distributionEntries.ts');
const { distributionPages, distributionHwpx } = load('src/app/auction-distribution/distributionSheet.ts');
const { readZipEntries } = load('src/lib/zip-writer.ts');
const { apportionWon } = load('src/lib/apportion-won.ts');
const { formatPercent } = load('src/lib/auction-distribution.ts');
const { escapeXml } = load('src/lib/hwpx-builder.ts');

const plan = id => plans.find(p => p.id === id);
const money = n => n.toLocaleString('ko-KR');

// 미확정 배당계획안. 원본 검산은 엔진의 사건 재현과 독립적으로 수행한다.
test('baedang50 원본 18건·60칸 및 각주 4건', () => {
  assert.deepEqual(plans.map(p => p.id), Array.from({ length: 18 }, (_, i) => i + 1));
  assert.deepEqual(plans.map(p => p.rows.length), [9,2,3,2,2,1,2,2,1,5,4,1,12,3,3,2,2,4]);
  assert.deepEqual(plans.filter(p => p.noteSummary).map(p => p.id), [7,13,15,17]);
  assert.match(plan(7).noteSummary, /국세기본법 제35조 제7항.*지방세기본법 제71조/);
  assert.match(plan(13).noteSummary, /1,260,526,767.*2,027,023,213.*10%.*90%/);
  assert.match(plan(15).noteSummary, /2026.04.29.*잉여금 채권가압류.*13,163,822원/);
  const insurance = [...plan(17).noteSummary.matchAll(/([\d,]+)원/g)].map(m => Number(m[1].replaceAll(',', '')));
  assert.deepEqual(insurance, [7392890, 5525020, 14498090, 23036140]);
  assert.equal(insurance.reduce((a,b) => a+b), plan(17).rows[1].total);
});

for (const p of plans) {
  test('원본 검산 ' + p.id + ' · ' + p.procedure, () => {
    assert.equal(p.sale + p.delayAndProcedure + p.previousDeposit + p.saleInterest + p.appealDeposit, p.gross);
    assert.equal(p.gross - p.executionCost, p.net);
    let balance = p.net, rank = 0;
    for (const r of p.rows) {
      const where = p.id + '번 ' + r.page + '쪽 ' + r.label;
      assert.ok(r.rank > 0 && (r.rank === rank || r.rank === rank + 1), where);
      rank = r.rank;
      assert.equal(r.principal + r.interest + r.expense, r.total, where);
      const base = Math.min(r.total, r.maximum || r.total);
      assert.ok(r.paid > 0 && r.paid <= base, where);
      balance -= r.paid;
      assert.equal(balance, r.remaining, where);
      const ratio = formatPercent(BigInt(r.paid), BigInt(base));
      if (p.id === 13 && r.label === '기술보증') {
        // 합의에 따른 표시 비율은 일반식과 다르며 분모의 근거는 원본에 없다.
        assert.equal(r.percent, 100);
        assert.equal(ratio, '16.51 %');
      } else assert.equal(ratio, r.percent + ' %', where);
    }
    assert.equal(balance, 0);
  });
}

function run(id, setup = () => {}) {
  const p = typeof id === 'number' ? plan(id) : id;
  const input = planInput(p);
  setup(input);
  const data = prepareCaseForReview(input);
  const result = reviewDistribution(data);
  const issues = [...result.issues, ...result.reviews.flatMap(r => r.issues)];
  assert.deepEqual([result.proceeds, result.cost, result.available], [p.gross, p.executionCost, p.net].map(BigInt));
  return { p, data, result, issues };
}

function sheet(id, setup) {
  const { p, data, result, issues } = run(id, setup);
  assert.ok(result.draft, issues.join('\n'));
  const pages = distributionPages(data, result);
  const tables = pages.filter(page => page.table);
  const xml = readZipEntries(distributionHwpx(pages)).find(f => f.name === 'Contents/section0.xml');
  const text = new TextDecoder().decode(xml.data);
  const xmlTables = [...text.matchAll(/<hp:tbl\s[^>]*>([\s\S]*?)<\/hp:tbl>/g)].map(match => match[1]);
  assert.equal(xmlTables.length, tables.length);
  const columns = [];
  for (const [pageIndex, { table }] of tables.entries()) {
    const xmlRows = [...xmlTables[pageIndex].matchAll(/<hp:tr>([\s\S]*?)<\/hp:tr>/g)]
      .map(match => [...match[1].matchAll(/<hp:tc\s[^>]*>([\s\S]*?)<\/hp:tc>/g)].map(cell => cell[1]));
    assert.equal(xmlRows.length, table.rows.length);
    for (let start = 0; start < table.rows.length; start++) {
      if (table.rows[start].cells[0].text !== '채 권 자') continue;
      const bandRows = table.rows.slice(start, start + 12);
      const bandXmlRows = xmlRows.slice(start, start + 12);
      const bands = new Map();
      const band = label => {
        if (!bands.has(label)) {
          const rowIndex = bandRows.findIndex(r => r.cells.some(c => c.text === label));
          const cells = bandRows[rowIndex].cells.slice(-3);
          const xmlCells = bandXmlRows[rowIndex].slice(-3);
          assert.deepEqual(xmlCells.map(cell => cell.match(/<hp:t>(.*?)<\/hp:t>/)?.[1] ?? ''),
            cells.map(cell => escapeXml(cell.text ?? '')),
            '사례 ' + p.id + ' · ' + (pageIndex + 1) + '번째 표 · ' + label);
          bands.set(label, cells);
        }
        return bands.get(label);
      };
      for (let i = 0; i < 3; i++) {
        const cell = label => band(label)[i].text;
        if (!cell('채 권 자')) continue;
        columns.push({
          label: cell('채 권 자'), rank: cell('배 당 순 위'), principal: cell('원 금'),
          interest: cell('이 자'), expense: cell('비 용'), total: cell('계'), maximum: cell('채 권 최 고 액'),
          paid: cell('배 당 액'), remaining: cell('잔 여 액'), percent: cell('배 당 비 율'),
        });
      }
    }
  }
  return { p, columns, draft: result.draft, text, pages };
}

function assertDistributionNote({ p, pages, text }) {
  assert.ok(p.noteSummary);
  const compact = value => value.replace(/\s+/g, '');
  const preview = pages.flatMap(page => 'lines' in page ? page.lines : (page.footnotes ?? [])).join('');
  assert.ok(compact(preview).includes(compact(p.noteSummary)));
  const hwpx = [...text.matchAll(/<hp:t>([^<]*)<\/hp:t>/g)].map(match => match[1]).join('');
  assert.ok(compact(hwpx).includes(compact(escapeXml(p.noteSummary))));
}

function expected(r) {
  return {
    label: r.label, rank: String(r.rank), principal: money(r.principal), interest: money(r.interest),
    expense: money(r.expense), total: money(r.total), maximum: money(r.maximum),
    paid: money(r.paid), remaining: money(r.remaining), percent: r.percent + ' %',
  };
}

for (const id of [1,2,4,6,12]) {
  test('조건부 일치 ' + id + ' · 통합 입력부터 본표까지 배당 순서와 원 단위 전 항목', () => {
    const { p, columns, text } = sheet(id);
    assert.deepEqual(columns, p.rows.map(expected));
    for (const r of p.rows) {
      assert.ok(text.includes(money(r.paid)));
      assert.ok(text.includes(money(r.remaining)));
    }
  });
}

test('7 · 주택가액 없이 실배당액의 절반으로 소액분을 계산하고 대신 변제 수령액을 보존한다', () => {
  const { draft, columns } = sheet(7);
  assert.equal(draft.rows.find(r => r.kind === 'small').paid, 12804629n);
  assert.equal(draft.payouts.find(r => r.name === '임차인').amount, 25609258n);
  assert.deepEqual(columns.map(c => c.paid), ['12,804,629', '63,690', '12,740,939']);
  assert.equal(columns.at(-1).remaining, '0');
});

for (const [id, reason] of [[5,/단독 소유/],
  [10,/등기 접수번호/], [16,/공유지분/]]) {
  test('보류 ' + id + ' · ' + (id === 10 ? '접수번호 누락 시' : plan(id).procedure), () => {
    const { result, issues, data } = run(id);
    assert.match(issues.join('\n'), reason);
    assert.equal(result.draft, undefined);
    assert.throws(() => distributionPages(data, result), /계산/);
  });
}

test('채무자 또는 소유자 이름이 비어 있으면 채무자겸소유자로 추정하지 않는다', () => {
  for (const [ownerName, debtorName] of [['갑', ''], ['', '갑'], ['', '']]) {
    const { text } = sheet(15, d => { Object.assign(d, { ownerName, debtorName }); });
    assert.ok(text.includes('소유자(잉여금)'));
    assert.ok(!text.includes('채무자겸소유자'));
  }
});
for (const id of [3,15]) {
  test('잉여금 ' + id + ' · 채무자겸소유자 표시와 전액 배당', () => {
    const output = sheet(id, d => { d.debtorName = ' 갑 '; });
    const { p, columns, text } = output;
    const rows = p.rows.map(expected);
    rows.at(-1).label = '갑';
    assert.deepEqual(columns, rows);
    assert.ok(text.includes('채무자겸소유자(잉여금)'));
    const ratio = text.split('</hp:tr>').find(line => line.includes('배 당 비 율'));
    assert.ok(ratio.split('</hp:tc>')[3].includes('<hp:t>100 %</hp:t>'));
    if (id === 15) {
      assertDistributionNote(output);
    }
  });
}

test('부분 비교 5 · 지분 재원을 이미 확정한 경우에 한해 이자 중복 없이 일치', () => {
  const { p, columns } = sheet(5, d => { d.coOwned = 'no'; });
  assert.deepEqual(columns, p.rows.map(expected));
});

test('조건부 일치 9 · 근저당 5건의 원본 합산 칸을 대표 담보 입력으로 재현', () => {
  const { p, columns, draft, text } = sheet(9);
  assert.deepEqual(columns, p.rows.map(expected));
  assert.deepEqual(draft.payouts, [{ name: '합산', amount: 296088626n }]);
  assert.match(text, /2017\.05\.04\.[\s\S]*?제46166호/);
});

test('사례 9 확장 · 실제 등기와 가정한 등기별 금액으로 개별 열 배당 및 순서 무관성 검증', () => {
  const p = plan(9);
  const { right, scenario } = require('./auction-c1-audit.cjs');
  // 원본에는 합산액만 표시된다. 등기별 금액과 신청 권리는 시험 가정이다.
  const amounts = [
    { principal: '100000000', interest: '30000000', maximum: '120000000' },
    { principal: '90000000', interest: '28000000', maximum: '110000000' },
    { principal: '85000000', interest: '27000000', maximum: '100000000' },
    { principal: '75220000', interest: '26509303', maximum: '90000000' },
    { principal: '60000000', interest: '25000000', maximum: '78000000' },
  ];
  assert.equal(amounts.length, p.mortgageRegistrations.length);
  const entries = p.mortgageRegistrations.map((registration, index) => ({
    ...registration, ...amounts[index], id: 'm' + (index + 1), own: index === 0,
  }));
  for (const field of ['principal', 'interest', 'maximum']) {
    assert.equal(entries.reduce((sum, row) => sum + BigInt(row[field]), 0n), BigInt(p.rows[0][field]));
  }
  const makeCase = (list) => {
    const claims = list.map((e) => {
      const total = String(BigInt(e.principal) + BigInt(e.interest));
      return right('mortgage', {
        registrationDate: e.date,
        registrationReceipt: e.receipt,
        mortgageType: 'maximum',
        maximumAmount: e.maximum,
        securedPrincipal: e.principal,
        contractInterest: e.interest,
        delayInterest: '0',
        penalty: '0',
        ownAuction: e.own ? 'yes' : 'no',
        partialTransfer: 'no',
        ...(e.own ? { scope: 'interest', requestedPrincipal: e.principal } : {}),
        sameDebtor: 'yes',
        thirdOwner: 'no',
        excessClaimed: 'no',
      }, {
        id: e.id,
        claimedPrincipal: e.principal,
        claimedInterest: e.interest,
        claimedCosts: '0',
        ...(e.own
          ? { demandDate: '', participationRoute: 'auction', auctionApplicationDate: '2026-01-05' }
          : { participationRoute: 'registration' }),
        laterStatementDate: '2026-03-01',
        laterStatementAmount: total,
        amountAsOf: '2026-12-23',
      });
    });
    const funds = [p.delayAndProcedure, p.previousDeposit, p.saleInterest, p.appealDeposit];
    const data = scenario([claims[0]], {
      caseNumber: '계획안 9 개별등기',
      auctionType: 'security',
      location: '전주시',
      coOwned: 'no',
      firstRegistrationDate: '2026-01-10',
      demandDeadline: '2026-03-31',
      salePaymentDate: '2026-05-10',
      distributionDate: '2026-12-23',
      salePrice: String(p.sale),
      fundDetails: funds.map(String),
      otherProceeds: String(funds.reduce((a, b) => a + b)),
      enforcementCost: String(p.executionCost),
    });
    data.rules.zone = 'other';
    data.rules.approval = '2026-04-01';
    data.creditors = [{ id: 'bank-1', name: '단일은행', claims }];
    return prepareCaseForReview(data);
  };

  const forward = makeCase(entries);
  const resF = reviewDistribution(forward);
  assert.ok(resF.draft, [...resF.issues, ...resF.reviews.flatMap(r => r.issues)].join('\n'));
  assert.deepEqual(resF.draft.rows.map(r => [r.priority, r.date, r.receipt, r.claim, r.paid]), [
    [1, '2017-05-04', '46166', 120000000n, 120000000n],
    [2, '2020-05-04', '49204', 110000000n, 110000000n],
    [3, '2021-04-21', '40585', 100000000n, 66088626n],
    [4, '2022-04-13', '31448', 90000000n, 0n],
    [5, '2023-04-21', '33571', 78000000n, 0n],
  ]);
  assert.deepEqual(resF.draft.payouts, [{ name: '단일은행', amount: BigInt(p.net) }]);
  assert.equal(resF.draft.remainder, 0n);
  assert.equal(formatPercent(resF.draft.distributed, BigInt(p.rows[0].maximum)), p.rows[0].percent + ' %');

  const pagesF = distributionPages(forward, resF);
  const tablesF = pagesF.filter(page => page.table);
  // 0원 후순위 2건은 배당표 열에서 제외되므로 3열 = 1쪽
  assert.equal(tablesF.length, 1);
  const xmlF = new TextDecoder().decode(readZipEntries(distributionHwpx(pagesF)).find(f => f.name === 'Contents/section0.xml').data);
  for (const receipt of ['46166', '49204', '40585']) assert.ok(xmlF.includes('제' + receipt + '호'));
  for (const receipt of ['31448', '33571']) assert.ok(!xmlF.includes('제' + receipt + '호'));
  assert.match(xmlF, /66,088,626/);

  // 5건 입력 순서를 뒤집어도 동일한 순위·배당액·HWPX 결과
  const reversed = makeCase([...entries].reverse());
  const resR = reviewDistribution(reversed);
  assert.ok(resR.draft);
  assert.deepEqual(
    resR.draft.rows.map(r => [r.priority, r.date, r.receipt, r.claim, r.paid]),
    resF.draft.rows.map(r => [r.priority, r.date, r.receipt, r.claim, r.paid]),
  );
  assert.deepEqual(resR.draft.payouts, resF.draft.payouts);
  assert.deepEqual(distributionPages(reversed, resR), pagesF);
});

test('7 · 소액분 판단과 별도로 확정일자부 보증금만 정산하면 법원표의 두 칸과 일치', () => {
  const p = plan(7);
  const data = prepareCaseForReview(planInput(p));
  const { settle } = load('src/lib/auction/settle.ts');
  const parts = data.creditors.map(({ id, name, claims: [claim] }, i) => ({
    name, claimKey: JSON.stringify([id, claim.id]), claim: BigInt(claim.claimedPrincipal),
    paid: 0n, unpaid: BigInt(claim.claimedPrincipal), priority: 0, receipt: '',
    ...(i === 0
      ? { kind: 'propertyTax', label: '당해세', national: true, date: '2025-11-21' }
      : { kind: 'fixed', label: '확정일자부 보증금', date: '2023-02-02', eligibleDate: '2023-01-17' }),
  }));
  const issues = [];
  const draft = settle(parts, BigInt(p.net), issues, [], data);
  assert.deepEqual(issues, []);
  const result = {
    draft, reviews: parts.map(r => ({ key: r.claimKey, reported: r.claim })),
    available: BigInt(p.net), cost: BigInt(p.executionCost), proceeds: BigInt(p.gross),
  };
  const before = structuredClone(draft);
  const { creditors } = distributionEntries(data, result);
  assert.deepEqual(creditors.map(e => [e.row.name, e.row.priority, Number(e.reported),
    Number(e.row.paid), Number(e.balance), e.percent]), p.rows.map(r =>
    ['임차인', r.rank, r.total, r.paid, r.remaining, r.percent + ' %']));
  assert.equal(creditors[0].row.claimKey, parts[1].claimKey);
  assert.equal(creditors[1].row.unpaid, 39390742n);
  const table = distributionPages(data, result)[0].table;
  const row = label => table.rows.find(r => r.cells[0].text === label).cells.slice(1,3).map(c => c.text);
  assert.deepEqual(row('채 권 자'), ['임차인', '임차인']);
  assert.deepEqual(row('계'), ['63,690', '64,936,310']);
  assert.deepEqual(row('배 당 비 율'), ['100 %', '39.34 %']);
  assert.deepEqual(draft, before);
});

test('11 · 대체분, 질권, 승계인, 임차인 4칸과 수령액이 원본과 일치', () => {
  const { p, columns, draft, text } = sheet(11);
  assert.match(text, /확정일자부임차인.*과세관청.*당해세 변제분.*법정기일 2025\.07\.10\./s);
  const [tax, pledge, owner, tenant] = p.rows;
  assert.deepEqual(Object.fromEntries(draft.payouts.map(x => [x.name, Number(x.amount)])), {
    과세관청: 0, 임차인: tax.paid + tenant.paid, 질권: pledge.paid, 승계인: owner.paid,
  });
  assert.deepEqual(columns, [
    { ...expected(tax), label: '임차인' },
    expected(pledge), expected(owner), expected(tenant),
  ]);
  assert.match(text, /근저당권부채권 질권자.*2025\.10\.24\..*40,247,709/s);
  assert.equal((text.match(/<hp:tbl /g) || []).length, 2);
});

for (const [budget, pledge, owner, ratio] of [
  [80000000, 80000000, 0, '73.46 %'],
  [108900000, 108900000, 0, '100 %'],
  [120000000, 108900000, 11100000, '100 %'],
]) {
  test('11 · 원 근저당 배당액 ' + money(budget) + '원에서 질권 우선 지급 및 미배당 검산', () => {
    const base = plan(11);
    const net = budget + base.rows[0].paid;
    const variant = { ...base, net, gross: net + base.executionCost, sale: base.sale + net - base.net };
    const { data, result } = run(variant);
    const before = structuredClone(result.draft);
    const { creditors } = distributionEntries(data, result);
    const [, holder, parent] = creditors;
    assert.equal(holder.row.claimKey, parent.original.derivativeClaimKey);
    assert.equal(parent.row.claimKey, parent.original.claimKey);
    assert.equal(holder.row.paid, BigInt(pledge));
    assert.equal(holder.percent, ratio);
    assert.equal(parent.row.paid, BigInt(owner));
    assert.equal(parent.reported, 146522334n);
    assert.equal(parent.percent, owner ? '30.58 %' : '0 %');
    assert.equal(holder.balance, BigInt(owner));
    assert.equal(parent.balance, 0n);
    for (const field of ['claim','paid','unpaid']) {
      assert.equal(holder.row[field] + parent.row[field], parent.original[field]);
    }
    assert.deepEqual(result.draft, before);
    const { columns } = sheet(variant);
    assert.deepEqual(columns.map(c => c.label), owner ? ['임차인','질권','승계인'] : ['임차인','질권']);
  });
}

test('질권과 연결된 근저당에 동순위 채권이 있으면 표시 순위도 유지한다', () => {
  const { data, result } = run(11);
  // 출력 단계만 격리하여 같은 순위에 금액이 배정된 경우를 재현한다.
  result.draft.rows[2].priority = 2;
  const { creditors } = distributionEntries(data, result);
  assert.deepEqual(creditors.map(e => e.row.priority), [1,2,2,2]);
  assert.equal(creditors.at(-1).balance, 0n);
});

test('질권이 아닌 대위변제는 기존 단일 원담보 행을 유지한다', () => {
  const { data, result } = run(11);
  for (const kind of ['partialSubrogation', 'fullSubrogation']) {
    result.draft.rows[1].derivativeKind = kind;
    const { creditors } = distributionEntries(data, result);
    assert.deepEqual(creditors.map(e => e.row.name), ['임차인','승계인','임차인']);
  }
});

for (const id of [8, 17, 18]) {
  test('일반 저당권 ' + id + ' · 미리보기와 HWPX의 채권최고액 칸에 등기 원금 표시', () => {
    const { p, columns, text } = sheet(id);
    const index = p.rows.findIndex(r => r.label === '저당');
    const amount = money(p.rows[index].maximum);
    assert.equal(columns[index].maximum, amount);
    const row = text.split('</hp:tr>').find(line => line.includes('채 권 최 고 액'));
    assert.ok(row.split('</hp:tc>')[index + 1].includes('<hp:t>' + amount + '</hp:t>'));
  });
}

test('조건부 일치 8 · 자동차 일반 저당권 미등기 이자 제외 시 원본 배당표·비율 일치', () => {
  const { p, columns, text } = sheet(8);
  assert.deepEqual(columns, p.rows.map(expected));
  assert.ok(text.includes(money(p.rows[1].paid)));
  assert.ok(text.includes('50.2 %'));
});

test('조건부 일치 17 · 건설기계 일반 저당권 미등기 이자 제외 시 저당·공과금 원본 일치', () => {
  const output = sheet(17);
  const { p, columns, text } = output;
  assert.deepEqual(columns, p.rows.map(expected));
  assert.ok(text.includes('10,000,000'));
  assert.ok(text.includes('5,157,243'));
  assert.ok(text.includes('10.22 %'));
  assertDistributionNote(output);
});

test('8·17 경계 · 일반 저당권 이자 등기 여부 미확인 시 보류, 등기됨 선택 시 이자 포함', () => {
  for (const id of [8, 17]) {
    const held = run(id, (d) => {
      const m = d.creditors.flatMap((c) => c.claims).find((q) => q.kind === 'mortgage');
      delete m.facts.interestRegistered;
    });
    assert.equal(held.result.draft, undefined);
    assert.match(held.issues.join('\n'), /이자·위약금 등기\(등록\) 여부/);
  }
  const { p: p8, columns: c8 } = sheet(8, (d) => {
    const m = d.creditors.flatMap((c) => c.claims).find((q) => q.kind === 'mortgage');
    m.facts.interestRegistered = { value: 'yes', status: 'verified', source: '등기 확인' };
  });
  assert.deepEqual(c8, [expected(p8.rows[0]), { ...expected(p8.rows[1]), percent: '38.6 %' }]);
  const { p: p17, columns: c17 } = sheet(17, (d) => {
    const m = d.creditors.flatMap((c) => c.claims).find((q) => q.kind === 'mortgage');
    m.facts.interestRegistered = { value: 'yes', status: 'verified', source: '등기 확인' };
  });
  const [mortgage, charge] = p17.rows;
  const rest = money(charge.paid - mortgage.interest);
  assert.deepEqual(c17, [
    { ...expected(mortgage), paid: money(mortgage.paid + mortgage.interest), remaining: rest },
    { ...expected(charge), paid: rest, percent: '5.79 %' },
  ]);
});

test('단일 재원 비교 10 · 접수번호 입력만으로 목록별 배당이 복원되지 않음', () => {
  const { p, draft } = sheet(10, d => {
    const receipts = { 목록3: '11442', 목록4: '11444', 목록1: '11440', 목록2: '11441' };
    for (const c of d.creditors.slice(1)) {
      c.claims[0].facts.registrationReceipt = { value: receipts[c.name], status: 'verified', source: '계획안' };
    }
  });
  assert.deepEqual(p.rows.slice(1).map(r => [r.label,r.rank]), [['목록3',2],['목록4',2],['목록1',2],['목록2',2]]);
  assert.deepEqual(draft.rows.slice(1).map(r => [r.name,r.paid]), [
    ['목록1',213528375n], ['목록2',193528966n], ['목록3',0n], ['목록4',0n],
  ]);
});

test('부분 비교 13 · 공단과 합의를 제외한 임금 5건 및 당해세 순위·배당액', () => {
  const { p, draft } = sheet(13);
  assert.deepEqual(draft.rows.map(r => [r.name,r.priority,Number(r.paid)]),
    p.rows.slice(1,7).map(r => [r.label,r.rank,r.paid]));
});

test('구조 미지원 14 · 단일 재원 가정에서 목록 1 가압류 과다 배당', () => {
  const { p, columns } = sheet(14);
  const [tax, attachment, applicant] = p.rows;
  assert.deepEqual(columns, [expected(tax), {
    ...expected(attachment), paid: money(attachment.paid + applicant.paid), remaining: '0', percent: '40.9 %',
  }]);
});

test('조건부 일치 18 · 복수 잉여금 귀속자(한정상속인 3/5·2/5) 원본 4칸 및 2쪽 HWPX 일치', () => {
  const { p, columns, text } = sheet(18);
  assert.deepEqual(columns, p.rows.map(expected));
  assert.equal((text.match(/<hp:tbl /g) || []).length, 2);
  assert.match(text, /청산을 위한 형식적 경매/);
  assert.match(text, /한정상속인\(잉여금\)/);
  assert.ok(text.includes('37,899,843'));
  assert.ok(text.includes('25,266,562'));

  const single = sheet(18, (d) => {
    delete d.surplusRecipients;
  });
  const [tax, mortgage, first] = p.rows;
  assert.deepEqual(single.columns, [expected(tax), expected(mortgage), {
    ...expected(first), label: '갑', principal: money(mortgage.remaining), total: money(mortgage.remaining),
    paid: money(mortgage.remaining), remaining: '0',
  }]);
});

for (const [id, weights, delta] of [[13,[9n,1n],[1n,-1n]], [16,[1n,1n],[1n,-1n]], [18,[3n,2n],[0n,0n]]]) {
  test('안분 함수 별도 비교 ' + id + ' · 법원표 대비 원 단위 차이', () => {
    const p = plan(id);
    const budget = BigInt(p.rows.at(-3)?.remaining ?? p.net);
    // apportionWon은 가중치를 채권 한도로도 사용하므로 비율을 금액 단위로 확대한다.
    const shares = apportionWon(budget, weights.map(w => w * budget));
    assert.deepEqual(shares.map((v,i) => v - BigInt(p.rows.at(i-2).paid)), delta);
  });
}
