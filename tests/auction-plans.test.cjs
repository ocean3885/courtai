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
  assert.equal((text.match(/<hp:tbl /g) || []).length, tables.length);
  const columns = [];
  for (const { table } of tables) {
    const band = label => table.rows.find(r => r.cells.some(c => c.text === label)).cells.slice(-3);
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
  return { p, columns, draft: result.draft, text };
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
    const { p, columns, text } = sheet(id, d => { d.debtorName = ' 갑 '; });
    const rows = p.rows.map(expected);
    rows.at(-1).label = '갑';
    assert.deepEqual(columns, rows);
    assert.ok(text.includes('채무자겸소유자(잉여금)'));
    const ratio = text.split('</hp:tr>').find(line => line.includes('배 당 비 율'));
    assert.ok(ratio.split('</hp:tc>')[3].includes('<hp:t>100 %</hp:t>'));
    if (id === 15) assert.doesNotMatch(text, /13,163,822/);
  });
}

test('부분 비교 5 · 지분 재원을 이미 확정한 경우에 한해 이자 중복 없이 일치', () => {
  const { p, columns } = sheet(5, d => { d.coOwned = 'no'; });
  assert.deepEqual(columns, p.rows.map(expected));
});

test('부분 비교 9 · 등기 5건을 사전 합산한 한 건의 수치만 검증', () => {
  const { p, columns } = sheet(9);
  assert.deepEqual(columns, p.rows.map(expected));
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

test('유형 미지원 8 · 자동차 저당의 이자를 전액 인정하면 비율 차이', () => {
  const { p, columns } = sheet(8);
  assert.equal(p.rows[1].percent, 50.2);
  assert.deepEqual(columns, [expected(p.rows[0]), { ...expected(p.rows[1]), percent: '38.6 %' }]);
});

test('유형 미지원 17 · 건설기계 저당의 이자를 전액 인정하면 공과금 2,234,242원 감소', () => {
  const { p, columns } = sheet(17);
  const [mortgage, charge] = p.rows;
  const rest = money(charge.paid - mortgage.interest);
  assert.deepEqual(columns, [
    { ...expected(mortgage), paid: money(mortgage.paid + mortgage.interest), remaining: rest },
    { ...expected(charge), paid: rest, percent: '5.79 %' },
  ]);
});

test('구조 미지원 10 · 접수번호 입력만으로 목록별 동순위가 복원되지 않음', () => {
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

test('구조 미지원 18 · 한정상속인 2명 대신 소유자 잉여금 한 칸', () => {
  const { p, columns } = sheet(18);
  const [tax, mortgage, first, second] = p.rows;
  assert.equal(first.paid + second.paid, mortgage.remaining);
  assert.deepEqual(columns, [expected(tax), expected(mortgage), {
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
