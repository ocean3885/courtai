const assert = require('node:assert/strict');
const { test } = require('node:test');
const load = require('./load-ts.cjs')();
const { right, scenario } = require('./auction-c1-audit.cjs');
const { resolvePoolFunds } = load('src/lib/auction/pool-funds.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { intakeSave, readIntakeRecord } = load('src/lib/auction/intake.ts');
const { prepareSave } = load('src/lib/auction/storage.ts');
const { baseline } = load('src/lib/auction/standards.ts');
const { distributionPages, distributionHwpx } = load('src/app/auction-distribution/distributionSheet.ts');
const { distributionEntries } = load('src/app/auction-distribution/distributionEntries.ts');
const { practice } = load('src/lib/auction/examples.ts');
const { readZipEntries } = load('src/lib/zip-writer.ts');
const fact = value => ({ value, status: 'verified', source: '테스트' });
const pool = (id, patch = {}) => ({
  id, label: '목록 ' + id, salePrice: '', otherProceeds: '0', enforcementCost: '',
  ratio: '', recipient: '소유자 갑', recipientRole: '소유자', ...patch,
});
const review = input => reviewDistribution(prepareCaseForReview(input));
function requireDraft(result) {
  assert.ok(result.draft, [...result.issues, ...result.reviews.flatMap(row => row.issues)].join(' / '));
  return result.draft;
}

test('법원표 사례 14 연습 입력은 가압류 공탁과 신청인 잉여금을 별도 재원으로 출력한다', () => {
  const plan = require('./fixtures/auction-plans.json').find(item => item.id === 14);
  const data = practice(129);
  const result = review(data);
  const draft = requireDraft(result);
  assert.equal(result.available, BigInt(plan.net));
  assert.deepEqual(draft.rows.map(row => [row.priority, row.paid]), plan.rows.slice(0, 2).map(row => [row.rank, BigInt(row.paid)]));
  assert.equal(draft.deposit, 4549886n);
  assert.equal(draft.remainder, 6767832n);
  const [a, b] = result.pools;
  assert.equal(distributionEntries(a.input, a.result).creditors[1].percent, '16.44 %');
  assert.equal(plan.rows[2].rank, 2);
  assert.deepEqual(distributionEntries(b.input, b.result, b.recipient).surpluses.map(row => [row.name, row.reason, row.priority, row.amount]),
    [['신청인 갑', '신청인', 1, BigInt(plan.rows[2].paid)]]);
  const saved = prepareSave(intakeSave(data, baseline.revision));
  const reopened = readIntakeRecord(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(review(reopened.data).draft, draft);
  assert.equal(saved.snapshot.pools[1].result.draft.remainder, '6767832');
  // 통합 모드 (기본): 1쪽 3열 + 표 하단 각주
  const unifiedPages = distributionPages(data, result);
  assert.deepEqual(unifiedPages.map(page => ('table' in page ? 'table' : page.title)), ['table']);
  assert.ok(unifiedPages[0].footnotes?.some(f => f.includes('매각대금이자·집행비용·당해세 전액을 목록 1에 배정했습니다.')));
  const unifiedXml = new TextDecoder().decode(readZipEntries(distributionHwpx(unifiedPages))
    .find(file => file.name === 'Contents/section0.xml').data);
  for (const value of ['청산을 위한 형식적 경매', '파주시', '20,210', '저축은행', '4,549,886', '목록 1', '신청인 갑', '6,767,832', '고양지원 2025카단00001'])
    assert.ok(unifiedXml.includes(value), value);
  assert.ok(!unifiedXml.includes('기타 (미분류)'));

  // 물건별 모드: 2쪽 + 표 하단 각주
  const pages = distributionPages(data, result, undefined, undefined, { multiPoolMode: 'perPool' });
  assert.deepEqual(pages.map(page => ('table' in page ? 'table' : page.title)), ['table', 'table']);
  assert.ok(pages[1].footnotes?.some(f => f.includes('매각대금이자·집행비용·당해세 전액을 목록 1에 배정했습니다.')));
  assert.deepEqual(result.pools[0].input.fundDetails, ['0', '0', '11506', '0']);
  assert.equal(result.pools[1].input.fundDetails, undefined);
  const xml = new TextDecoder().decode(readZipEntries(distributionHwpx(pages))
    .find(file => file.name === 'Contents/section0.xml').data);
  for (const value of ['청산을 위한 형식적 경매', '목록 1 · 배당표', '그 밖의 목록 · 배당표', '4,549,886', '6,767,832', '신청인 갑', '고양지원 2025카단00001'])
    assert.ok(xml.includes(value), value);
  assert.ok(!xml.includes('사건번호 · 사례 29'));
  assert.ok(!xml.includes('… (별지)'));
  assert.ok(!xml.includes('기타 (미분류)'));
  const printedText = [...xml.matchAll(/<hp:t>([^<]*)<\/hp:t>/g)].map(match => match[1]).join('').replace(/\s+/g, '');
  assert.ok(printedText.includes('매각대금이자금11,506'));
  assert.ok(printedText.includes('매각대금이자·집행비용·당해세전액을목록1에배정'));
  assert.ok(!printedText.includes('2025타경31673'));
  const { DistributionReport } = load('src/app/auction-distribution/DistributionReport.tsx');
  const html = require('react-dom/server').renderToStaticMarkup(
    require('react').createElement(DistributionReport, { data, result, showDraft: true }),
  );
  assert.ok(html.includes('배당표 각주 · 통지 사항'));
  assert.ok(html.includes('매각대금이자·집행비용·당해세 전액을 목록 1에 배정했습니다.'));
  assert.ok(html.includes('이 재원에 대한 검토용 초안입니다.'));
  assert.ok(!html.includes('단일 재단에 대한 검토용 초안입니다.'));
  data.distributionPools.pools[1].recipient = '';
  assert.match(review(data).issues.join(' '), /귀속자/);
});

test('복수 재원의 기타 재원 명세는 단일 항목이거나 한 재원에 집중된 경우에만 분류를 유지한다', () => {
  const data = scenario([right('general')], {
    salePrice: '100', otherProceeds: '15', enforcementCost: '0',
    fundDetails: ['5', '0', '10', '0'],
  });
  data.distributionPools = {
    mode: 'manual',
    pools: [
      pool('a', { salePrice: '60', otherProceeds: '10', enforcementCost: '0' }),
      pool('b', { salePrice: '40', otherProceeds: '5', enforcementCost: '0' }),
    ],
  };
  data.creditors[0].claims[0].poolLinks = [{ poolId: 'a' }];
  const split = review(data);
  requireDraft(split);
  assert.deepEqual(split.pools.map(item => item.input.fundDetails), [undefined, undefined]);
  data.distributionPools.pools[0].otherProceeds = '15';
  data.distributionPools.pools[1].otherProceeds = '0';
  const concentrated = review(data);
  requireDraft(concentrated);
  assert.deepEqual(concentrated.pools.map(item => item.input.fundDetails), [['5', '0', '10', '0'], undefined]);
});

test('법원 확정 비율은 매각대금과 비용을 각각 안분하며 기타재원은 확인한 금액을 사용한다', () => {
  const data = scenario([], { salePrice: '101', otherProceeds: '5', enforcementCost: '11' });
  const pools = [
    pool('a', { ratio: '3', otherProceeds:'2' }),
    pool('b', { ratio: '2', otherProceeds:'3' }),
  ];
  data.distributionPools = { mode:'ratio', pools };
  const values = () => resolvePoolFunds(data).amounts.map(item => [item.pool.id, item.sale, item.cost, item.available]).sort();
  const expected = [['a',61n,7n,56n],['b',40n,4n,39n]];
  assert.deepEqual(values(), expected);
  data.distributionPools.pools = [...pools].reverse();
  assert.deepEqual(values(), expected);
  data.distributionPools.pools[1].otherProceeds = '3';
  assert.match(resolvePoolFunds(data).issue, /합계/);
});

test('공동저당은 선순위 공제 후 경매대가로 한 번만 분담하고 후순위에 잔액을 남긴다', () => {
  const data = scenario([
    right('mortgage', { registrationDate:'2020-01-01', securedPrincipal:'30000000' }),
    right('mortgage', { registrationDate:'2021-01-01', jointMortgage:'yes', securedPrincipal:'35000000' }),
    right('general'),
    right('general'),
  ], { salePrice:'100000000', otherProceeds:'0', enforcementCost:'0', ownerName:'갑', debtorName:'갑' });
  const pools = [pool('a', { ratio:'6' }), pool('b', { ratio:'4' })];
  data.distributionPools = { mode:'ratio', pools, jointConfirmed:true };
  const [senior, joint, lowerA, lowerB] = data.creditors.map(c => c.claims[0]);
  senior.poolLinks = lowerA.poolLinks = [{poolId:'a'}];
  lowerB.poolLinks = [{poolId:'b'}];
  joint.poolLinks = [
    {poolId:'a', registrationDate:'2021-01-01'},
    {poolId:'b', registrationDate:'2021-03-01'},
  ];
  const result = review(data);
  requireDraft(result);
  assert.deepEqual(result.pools.map(item => [item.joint.capacity, item.joint.allocation]), [[30000000n,15000000n],[40000000n,20000000n]]);
  assert.deepEqual(result.pools.map(item => item.result.draft.rows.map(row => row.paid)),
    [[30000000n,15000000n,15000000n],[20000000n,20000000n]]);
  data.distributionPools.pools = [...pools].reverse();
  assert.deepEqual(review(data).pools.map(item => item.joint.allocation), [20000000n,15000000n]);
  data.distributionPools.jointConfirmed = false;
  assert.equal(review(data).draft, undefined);
  data.distributionPools.jointConfirmed = true;
  joint.facts.jointMortgage = fact('no');
  assert.match(review(data).issues.join(' '), /공동저당/);
  joint.facts.jointMortgage = fact('yes');
  lowerA.poolLinks = [{poolId:'누락'}];
  assert.match(review(data).issues.join(' '), /연결/);
});

test('법원표 사례 10 연습 입력은 당해세 한 건을 안분하고 별도 근저당 4건을 각 목록에서 배당한다', () => {
  const plan = require('./fixtures/auction-plans.json').find(item => item.id === 10);
  const mortgages = plan.rows.slice(1).sort((a, b) => a.label.localeCompare(b.label));
  const data = practice(128);
  const tax = data.creditors[0].claims[0];
  const result = review(data);
  const draft = requireDraft(result);
  assert.equal(result.proceeds, BigInt(plan.gross));
  assert.equal(result.cost, BigInt(plan.executionCost));
  assert.equal(draft.distributed, BigInt(plan.net));
  assert.equal(draft.remainder, 0n);
  assert.equal(result.sharedTax.total, 6576100n);
  const allocations = [1962482n, 2254413n, 1284179n, 1075026n];
  assert.deepEqual(result.pools.map(item => item.result.taxAllocation.amount), allocations);
  assert.deepEqual(draft.rows.filter(row => row.kind === 'propertyTax').map(row => row.paid), allocations);
  assert.equal(result.reviews[0].reported, 6576100n);
  assert.equal(result.reviews[0].admitted, 6576100n);
  assert.deepEqual(result.pools.map(item => {
    assert.equal(item.joint, undefined);
    const entry = distributionEntries(item.input, item.result).creditors.find(e => e.row.kind === 'mortgage');
    assert.equal(entry.maximum, 216000000n);
    assert.equal(entry.reported, 213528375n);
    assert.equal(entry.balance, 0n);
    return [item.label.replace(' ', ''), entry.row.paid, entry.percent];
  }), mortgages.map(row => [row.label, BigInt(row.paid), row.percent + ' %']));
  assert.equal(draft.payouts.find(row => row.name === '전주농업협동조합').amount, 407057341n);

  // 통합 모드 (기본): 2쪽 (1쪽 3열 + 2쪽 2열) + 보충 명세
  const pages = distributionPages(data, result);
  assert.equal(pages.filter(page => page.table).length, 2);
  const extractCols = (tblPages) => tblPages.filter(p => p.table).flatMap(p => {
    const out = [];
    for (let r = 0; r < p.table.rows.length; r++) {
      if (p.table.rows[r].cells[0].text !== '채 권 자') continue;
      const b = p.table.rows.slice(r, r + 12);
      for (let i = 0; i < 3; i++) {
        if (!b[0].cells[i + 1].text) continue;
        out.push({ name: b[0].cells[i + 1].text, rank: b[5].cells[i + 1].text, paid: b[8].cells[i + 1].text, rem: b[9].cells[i + 1].text });
      }
    }
    return out;
  });
  assert.deepEqual(extractCols(pages), [
    { name: '전주시 덕진구', rank: '1', paid: '6,576,100', rem: '407,057,341' },
    { name: '전주농업협동조합', rank: '2', paid: '121,476,658', rem: '285,580,683' },
    { name: '전주농업협동조합', rank: '2', paid: '139,547,071', rem: '146,033,612' },
    { name: '전주농업협동조합', rank: '2', paid: '79,490,066', rem: '66,543,546' },
    { name: '전주농업협동조합', rank: '2', paid: '66,543,546', rem: '0' },
  ]);
  const xml = new TextDecoder().decode(readZipEntries(distributionHwpx(pages))
    .find(file => file.name === 'Contents/section0.xml').data);
  assert.equal(xml.split('6,576,100원').length - 1, 1);
  assert.ok(xml.includes('이 물건의 당해세 부담액 · 1,284,179원'));
  assert.ok(xml.includes('목록 1, '));
  const printedText = [...xml.matchAll(/<hp:t>([^<]*)<\/hp:t>/g)].map(match => match[1]).join('').replace(/\s+/g, '');
  assert.ok(printedText.includes('목록1·2·4의집행비용은법원표에서역산한가정값'));

  // 물건별 모드: 4쪽 유지
  const perPoolPages = distributionPages(data, result, undefined, undefined, { multiPoolMode: 'perPool' });
  assert.equal(perPoolPages.filter(page => page.table).length, 4);

  tax.poolTaxMode = 'manual';
  assert.match(review(data).issues.join(' '), /부담액을 모두 입력/);
  tax.poolLinks.forEach((link, i) => { link.taxShare = String(allocations[i]); });
  assert.deepEqual(requireDraft(review(data)), draft);
  const saved = prepareSave(intakeSave(data, baseline.revision));
  assert.equal(saved.snapshot.sharedTax.total, '6576100');
  assert.equal(saved.snapshot.pools[2].result.taxAllocation.amount, '1284179');
  const reopened = readIntakeRecord(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(requireDraft(review(reopened.data)), draft);
  tax.poolLinks[0].taxShare = String(allocations[0] + 1n);
  assert.match(review(data).issues.join(' '), /부담액 합계/);
  tax.poolLinks[1].taxShare = String(allocations[1] - 1n);
  const shifted = requireDraft(review(data)).rows.filter(row => row.kind === 'mortgage').map(row => row.paid);
  assert.deepEqual(shifted, mortgages.map((row, i) => BigInt(row.paid) + [-1n, 1n, 0n, 0n][i]));

  tax.poolTaxMode = 'ratio';
  tax.facts.collectionAmount = fact('6576099');
  const capped = review(data);
  assert.equal(capped.draft, undefined);
  assert.ok(capped.reviews.some(row => row.issues.some(issue => issue.includes('교부청구로 전액'))));
});

test('당해세 안분의 동률 단수는 재원 순서와 무관하며 0원 부담 재원에는 배당 행을 만들지 않는다', () => {
  const data = scenario([right('localTax', {
    propertyTax: 'yes', taxItem: '재산세', taxPrincipal: '1', collectionAmount: '1',
  }, { claimedPrincipal: '1' })], { salePrice: '200', otherProceeds: '0', enforcementCost: '0' });
  data.distributionPools = { mode: 'ratio', pools: [pool('b', { ratio: '1' }), pool('a', { ratio: '1' })] };
  const tax = data.creditors[0].claims[0];
  tax.poolLinks = [{ poolId: 'b' }, { poolId: 'a' }];
  assert.match(review(data).issues.join(' '), /배분 방식을 선택/);
  tax.poolTaxMode = 'ratio';
  const initial = review(data);
  assert.deepEqual(requireDraft(initial).rows.map(row => row.paid), [1n]);
  assert.deepEqual(initial.pools.map(item => [item.id, item.result.taxAllocation.amount]), [['b', 0n], ['a', 1n]]);
  data.distributionPools.pools.reverse();
  const reversed = review(data);
  assert.deepEqual(requireDraft(reversed), requireDraft(initial));
  assert.deepEqual(reversed.pools.map(item => [item.id, item.result.taxAllocation.amount]), [['a', 1n], ['b', 0n]]);
  assert.equal(reversed.reviews[0].excluded, false);
});

test('PoolFields SSR: 기타 재원 요약 표시, 입력 순서 일치, 총액 불일치 시 맞추기 버튼 노출', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { PoolFields, nextPoolIndex } = load('src/app/auction-distribution/PoolFields.tsx');

  assert.equal(nextPoolIndex([pool('1', { label: '물건 1' }), pool('3', { label: '물건 3' })]), 2);
  assert.equal(nextPoolIndex([pool('1', { label: '물건 1' }), pool('2', { label: '물건 2' })]), 3);

  const data = practice(129);
  const matchedHtml = renderToStaticMarkup(
    React.createElement(PoolFields, { data, change: () => {}, onSyncTotals: () => {} }),
  );
  assert.ok(matchedHtml.indexOf('>물건명<') < matchedHtml.indexOf('>매각대금 (원)<'));
  assert.ok(matchedHtml.indexOf('>매각대금 (원)<') < matchedHtml.indexOf('>기타 재원 (선택) (원)<'));
  assert.ok(matchedHtml.indexOf('>기타 재원 (선택) (원)<') < matchedHtml.indexOf('>집행비용 (선택) (원)<'));
  assert.match(matchedHtml, /title="연결된 채권 2건\(파주시, 저축은행\) 해제 후 삭제 가능"/);
  assert.match(matchedHtml, /<strong>물건 합계:<\/strong> 대금 13,246,000원 \+ 기타 11,506원 − 비용 1,919,578원 = <strong>배당 가능액 11,337,928원<\/strong>/);
  assert.doesNotMatch(matchedHtml, /물건별 합계로 전체 배당재원 맞추기/);

  // 빈 기타 재원·집행비용은 0원으로 처리
  const blankOptional = {
    ...data,
    otherProceeds: '0',
    enforcementCost: '0',
    distributionPools: {
      mode: 'manual',
      pools: [
        { ...data.distributionPools.pools[0], salePrice: '6000000', otherProceeds: '', enforcementCost: '' },
        { ...data.distributionPools.pools[1], salePrice: '7246000', otherProceeds: '', enforcementCost: '' },
      ],
    },
  };
  const blankResolved = resolvePoolFunds(blankOptional);
  assert.ok(blankResolved.amounts);
  assert.equal(blankResolved.amounts[0].other, 0n);
  assert.equal(blankResolved.amounts[0].cost, 0n);

  const mismatched = {
    ...data,
    distributionPools: {
      ...data.distributionPools,
      pools: [
        { ...data.distributionPools.pools[0], salePrice: '7000000' },
        data.distributionPools.pools[1],
      ],
    },
  };
  const mismatchedHtml = renderToStaticMarkup(
    React.createElement(PoolFields, { data: mismatched, change: () => {}, onSyncTotals: () => {} }),
  );
  assert.match(mismatchedHtml, /물건별 합계로 전체 배당재원 맞추기/);

  // ratio 모드는 기타 재원 0원·귀속자 입력 완료 시 물건명·감정가격 2개 입력칸만 기본 노출(행별 배당가능액·연결 열 제외)
  const ratioCompactData = {
    ...data,
    salePrice: '100000000',
    otherProceeds: '0',
    enforcementCost: '5000000',
    distributionPools: {
      mode: 'ratio',
      pools: [
        pool('a', { ratio: '60000000', otherProceeds: '' }),
        pool('b', { ratio: '40000000', otherProceeds: '' }),
      ],
    },
  };
  const ratioCompactHtml = renderToStaticMarkup(
    React.createElement(PoolFields, { data: ratioCompactData, change: () => {} }),
  );
  assert.match(ratioCompactHtml, /감정가격 \(비율 기준\)/);
  assert.match(ratioCompactHtml, /aria-label="귀속자 변경"/);
  assert.doesNotMatch(ratioCompactHtml, />배당 가능액</);
  assert.doesNotMatch(ratioCompactHtml, />연결 채권</);
  assert.doesNotMatch(ratioCompactHtml, /기타 재원 \(선택 · 비우면 비율 안분\)/);
  assert.doesNotMatch(ratioCompactHtml, /기타 재원을 모두 비우면/);
  assert.doesNotMatch(ratioCompactHtml, />잉여금 귀속자</);

  // ratio 모드에서 사건 기타 배당재원이 있으면 기타 재원 입력칸 표시, 귀속자가 비어 있어도 1행 유지(변경 버튼으로 펼침)
  const ratioWithOtherData = {
    ...ratioCompactData,
    otherProceeds: '1000000',
    distributionPools: {
      mode: 'ratio',
      pools: [
        pool('a', { ratio: '60000000', otherProceeds: '', recipient: '' }),
        pool('b', { ratio: '40000000', otherProceeds: '' }),
      ],
    },
  };
  const ratioWithOtherHtml = renderToStaticMarkup(
    React.createElement(PoolFields, { data: ratioWithOtherData, change: () => {} }),
  );
  assert.match(ratioWithOtherHtml, /기타 재원 \(선택 · 비우면 비율 안분\)/);
  assert.match(ratioWithOtherHtml, /기타 재원을 모두 비우면/);
  assert.match(ratioWithOtherHtml, />미입력</);
  assert.doesNotMatch(ratioWithOtherHtml, />잉여금 귀속자</);
  assert.match(ratioWithOtherHtml, /aria-label="귀속자 변경"/);
});

test('PoolLinks SSR: 단일·복수 물건 선택이 동일한 칩 UI와 선택 방식 안내로 렌더링된다', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { PoolLinks } = load('src/app/auction-distribution/PoolFields.tsx');

  const data = practice(129);
  const taxClaim = data.creditors[0].claims[0];
  const provClaim = data.creditors[1].claims[0];
  const mortgageData = practice(128);
  const mortgageClaim = mortgageData.creditors[1].claims[0];
  const generalClaim = { ...provClaim, kind: 'general' };
  const tenantClaim = { ...provClaim, kind: 'housingTenant' };

  const provHtml = renderToStaticMarkup(
    React.createElement(PoolLinks, { config: data.distributionPools, claim: provClaim, change: () => {}, confirm: () => {} }),
  );
  assert.match(provHtml, /복수 선택 가능/);
  assert.match(provHtml, /class="sr-only" type="checkbox"/);
  assert.match(provHtml, /전체 물건 선택/);
  assert.match(provHtml, /aria-hidden="true"[^>]*>✓</);

  const generalHtml = renderToStaticMarkup(
    React.createElement(PoolLinks, { config: data.distributionPools, claim: generalClaim, change: () => {}, confirm: () => {} }),
  );
  assert.match(generalHtml, /class="sr-only" type="checkbox"/);
  assert.match(generalHtml, /전체 물건 선택/);

  const tenantHtml = renderToStaticMarkup(
    React.createElement(PoolLinks, { config: data.distributionPools, claim: tenantClaim, change: () => {}, confirm: () => {} }),
  );
  assert.match(tenantHtml, /1개 선택/);
  assert.match(tenantHtml, /class="sr-only" type="radio"/);

  const taxHtml = renderToStaticMarkup(
    React.createElement(PoolLinks, { config: data.distributionPools, claim: taxClaim, change: () => {}, confirm: () => {} }),
  );
  assert.match(taxHtml, /복수 선택 가능 \(당해세 안분\)/);
  assert.match(taxHtml, /class="sr-only" type="checkbox"/);

  const mortgageHtml = renderToStaticMarkup(
    React.createElement(PoolLinks, { config: mortgageData.distributionPools, claim: mortgageClaim, change: () => {}, confirm: () => {} }),
  );
  assert.match(mortgageHtml, /복수 선택 가능 \(공동저당\)/);
  assert.match(mortgageHtml, /class="sr-only" type="checkbox"/);
});

test('비율 안분 모드는 물건별 기타 재원이 모두 비어 있으면 사건 기타 배당재원을 감정가격 비율로 자동 안분한다', () => {
  const data = scenario([], { salePrice: '100', otherProceeds: '10', enforcementCost: '0' });
  data.distributionPools = {
    mode: 'ratio',
    pools: [
      pool('a', { ratio: '60', otherProceeds: '' }),
      pool('b', { ratio: '40', otherProceeds: '' }),
    ],
  };
  const resolved = resolvePoolFunds(data);
  assert.ok(resolved.amounts, resolved.issue);
  assert.deepEqual(
    resolved.amounts.map(item => [item.pool.id, item.sale, item.other, item.available]),
    [['a', 60n, 6n, 66n], ['b', 40n, 4n, 44n]],
  );
  // 하나라도 명시하면 수동 합계 검증 적용
  data.distributionPools.pools[0].otherProceeds = '7';
  assert.match(resolvePoolFunds(data).issue, /합계/);
});

test('다중 당해세(재산세 + 종합부동산세) 2건을 동시에 물건별 배분한다', () => {
  const data = scenario([
    right('localTax', {
      propertyTax: 'yes', taxItem: '재산세', taxPrincipal: '1000000', collectionAmount: '1000000',
    }, { claimedPrincipal: '1000000' }),
    right('nationalTax', {
      propertyTax: 'yes', taxItem: '종합부동산세', taxPrincipal: '2000000', collectionAmount: '2000000',
    }, { claimedPrincipal: '2000000' }),
    right('mortgage', { registrationDate: '2022-01-01', securedPrincipal: '50000000', maximumAmount: '60000000' }),
    right('mortgage', { registrationDate: '2022-02-01', securedPrincipal: '50000000', maximumAmount: '60000000' }),
  ], { salePrice: '100000000', otherProceeds: '0', enforcementCost: '0', ownerName: '갑', debtorName: '갑' });
  data.distributionPools = {
    mode: 'ratio',
    pools: [pool('a', { ratio: '60', otherProceeds: '' }), pool('b', { ratio: '40', otherProceeds: '' })],
  };
  const [localTax, nationalTax, mA, mB] = data.creditors.map(c => c.claims[0]);
  localTax.poolLinks = [{ poolId: 'a' }, { poolId: 'b' }];
  localTax.poolTaxMode = 'ratio';
  nationalTax.poolLinks = [{ poolId: 'a' }, { poolId: 'b' }];
  nationalTax.poolTaxMode = 'manual';
  nationalTax.poolLinks[0].taxShare = '1500000';
  nationalTax.poolLinks[1].taxShare = '500000';
  mA.poolLinks = [{ poolId: 'a' }];
  mB.poolLinks = [{ poolId: 'b' }];

  const result = review(data);
  const draft = requireDraft(result);
  assert.equal(result.sharedTaxes.length, 2);
  assert.deepEqual(
    result.pools[0].result.taxAllocations.map(t => t.amount),
    [600000n, 1500000n],
  );
  assert.deepEqual(
    result.pools[1].result.taxAllocations.map(t => t.amount),
    [400000n, 500000n],
  );
  assert.equal(draft.distributed, 3000000n + 50000000n + 39100000n);
  assert.equal(draft.remainder, 7900000n);
});

test('복수 공동저당 2건은 선순위부터 순차 동시배당하고 교차 순위는 보류한다', () => {
  const data = scenario([
    right('mortgage', { registrationDate: '2020-01-01', securedPrincipal: '20000000', maximumAmount: '30000000' }),
    right('mortgage', { registrationDate: '2021-01-01', jointMortgage: 'yes', securedPrincipal: '30000000', maximumAmount: '40000000' }),
    right('mortgage', { registrationDate: '2022-01-01', jointMortgage: 'yes', securedPrincipal: '40000000', maximumAmount: '50000000' }),
  ], { salePrice: '100000000', otherProceeds: '0', enforcementCost: '0', ownerName: '갑', debtorName: '갑' });
  const pools = [pool('a', { ratio: '60', otherProceeds: '' }), pool('b', { ratio: '40', otherProceeds: '' })];
  data.distributionPools = { mode: 'ratio', pools, jointConfirmed: true };
  const [seniorA, j1, j2] = data.creditors.map(c => c.claims[0]);
  seniorA.poolLinks = [{ poolId: 'a' }];
  // A: 60M - 20M = 40M, B: 40M -> j1 (30M) splits 15M / 15M
  // After j1: A: 25M, B: 25M -> j2 (40M) splits 20M / 20M, leaving 5M / 5M remainder
  j1.poolLinks = [
    { poolId: 'a', registrationDate: '2021-01-01' },
    { poolId: 'b', registrationDate: '2021-01-01' },
  ];
  j2.poolLinks = [
    { poolId: 'a', registrationDate: '2022-01-01' },
    { poolId: 'b', registrationDate: '2022-01-01' },
  ];
  const result = review(data);
  const draft = requireDraft(result);
  assert.deepEqual(
    result.pools[0].joints.map(j => [j.capacity, j.allocation]),
    [[40000000n, 15000000n], [25000000n, 20000000n]],
  );
  assert.deepEqual(
    result.pools[1].joints.map(j => [j.capacity, j.allocation]),
    [[40000000n, 15000000n], [25000000n, 20000000n]],
  );
  assert.equal(draft.remainder, 10000000n);

  // 물건별 선후순위 교차 시 안전 보류
  j1.poolLinks[1].registrationDate = '2023-01-01';
  const crossed = review(data);
  assert.equal(crossed.draft, undefined);
  assert.match(crossed.issues.join(' '), /교차/);
});

test('다물건 최우선 임금은 공동저당 전에 경매대가 비율로 안분한다', () => {
  const data = scenario([
    right('wage', {
      employerName: '갑',
      employerProperty: 'yes',
      workerProof: 'yes',
      lastThreeMonths: '10000000',
      subrogatedAmount: '4000000',
      subrogatedBy: '근로복지공단',
      paymentDate: '2024-02-10',
      agencyProof: 'yes',
    }, { claimedPrincipal: '10000000' }),
    right('mortgage', { registrationDate: '2021-01-01', jointMortgage: 'yes', securedPrincipal: '50000000', maximumAmount: '60000000' }),
  ], { salePrice: '100000000', otherProceeds: '0', enforcementCost: '0', ownerName: '갑', debtorName: '갑' });
  data.distributionPools = {
    mode: 'ratio',
    pools: [pool('a', { ratio: '60', otherProceeds: '' }), pool('b', { ratio: '40', otherProceeds: '' })],
    jointConfirmed: true,
  };
  const [wage, joint] = data.creditors.map(c => c.claims[0]);
  wage.poolLinks = [{ poolId: 'a' }, { poolId: 'b' }];
  joint.poolLinks = [
    { poolId: 'a', registrationDate: '2021-01-01' },
    { poolId: 'b', registrationDate: '2021-01-01' },
  ];
  const result = review(data);
  const draft = requireDraft(result);
  assert.deepEqual(
    result.pools.map(p => p.result.draft.rows.filter(r => r.kind === 'firstWage').map(r => [r.paid, r.agency])),
    [[[6000000n, 2400000n]], [[4000000n, 1600000n]]],
  );
  // After firstWage: A has 54M, B has 36M -> joint (50M) splits 30M / 20M
  assert.deepEqual(
    result.pools.map(p => [p.joint.capacity, p.joint.allocation]),
    [[54000000n, 30000000n], [36000000n, 20000000n]],
  );
  assert.equal(draft.remainder, 40000000n);
});

test('안A 공통 일반채권: 부족 재원·잉여 재원 혼재 시 잔여금을 재배분해 이중배당과 부당 잉여금을 막는다', () => {
  // Pool A: 30M (single general 30M + shared general 20M -> tight!)
  // Pool B: 50M (shared general 20M only -> surplus!)
  const data = scenario([
    right('general', {}, { claimedPrincipal: '30000000' }),
    right('general', {}, { claimedPrincipal: '20000000' }),
  ], { salePrice: '80000000', otherProceeds: '0', enforcementCost: '0' });
  data.distributionPools = {
    mode: 'manual',
    pools: [
      pool('a', { salePrice: '30000000', enforcementCost: '0', otherProceeds: '0' }),
      pool('b', { salePrice: '50000000', enforcementCost: '0', otherProceeds: '0' }),
    ],
  };
  const [singleA, sharedAB] = data.creditors.map(c => c.claims[0]);
  singleA.poolLinks = [{ poolId: 'a' }];
  sharedAB.poolLinks = [{ poolId: 'a' }, { poolId: 'b' }];

  const result = review(data);
  const draft = requireDraft(result);
  const sharedKey = JSON.stringify([data.creditors[1].id, sharedAB.id]);
  const sharedPaid = draft.rows.filter(r => r.claimKey === sharedKey).reduce((s, r) => s + r.paid, 0n);
  // 공통 일반채권자는 합계 20,000,000원 전액(이중배당 없음) 수령하고 Pool B의 잉여금에서 부족분을 채움
  assert.equal(sharedPaid, 20000000n);
  assert.equal(draft.distributed + draft.remainder, 80000000n);
  assert.equal(result.pools[0].result.draft.remainder, 0n);
  // Pool A 단독 채권자는 비율(30:50) 기준 24,000,000원 유지, 부족분 1,500,000원은 Pool B 잉여금에서 충당
  const singleKey = JSON.stringify([data.creditors[0].id, singleA.id]);
  assert.equal(result.pools[0].result.draft.rows.find(r => r.claimKey === singleKey).paid, 24000000n);
  assert.equal(result.pools[0].result.draft.rows.find(r => r.claimKey === sharedKey).paid, 6000000n);
  assert.equal(result.pools[1].result.draft.rows.find(r => r.claimKey === sharedKey).paid, 14000000n);
  assert.equal(result.pools[1].result.draft.remainder, 36000000n);
  assert.ok(result.pools[1].sharedAllocations.some(s => s.key === sharedKey));
});

test('안A 공통 일반채권: 양 물건 모두 부족할 때 잔여 재원 비율로 안분하며 순서를 바꿔도 결과가 같다', () => {
  const data = scenario([
    right('general', {}, { claimedPrincipal: '40000000' }),
    right('general', {}, { claimedPrincipal: '100000000' }),
  ], { salePrice: '100000000', otherProceeds: '0', enforcementCost: '0' });
  const pools = [
    pool('a', { ratio: '60', otherProceeds: '' }),
    pool('b', { ratio: '40', otherProceeds: '' }),
  ];
  data.distributionPools = { mode: 'ratio', pools };
  const [singleA, sharedAB] = data.creditors.map(c => c.claims[0]);
  singleA.poolLinks = [{ poolId: 'a' }];
  sharedAB.poolLinks = [{ poolId: 'a' }, { poolId: 'b' }];

  const first = review(data);
  const firstDraft = requireDraft(first);
  const sharedKey = JSON.stringify([data.creditors[1].id, sharedAB.id]);
  const firstSharedPaid = firstDraft.rows.filter(r => r.claimKey === sharedKey).reduce((s, r) => s + r.paid, 0n);
  // Pool A: cap 60M -> shared alloc 60M, Pool B: cap 40M -> shared alloc 40M
  // Pool A distributes 60M between singleA (40M) & shared (60M) => 24M / 36M; Pool B gives 40M to shared => total 76M
  assert.equal(firstSharedPaid, 76000000n);
  assert.equal(firstDraft.remainder, 0n);
  assert.equal(first.pools[0].result.draft.rows.find(r => r.claimKey !== sharedKey).paid, 24000000n);

  data.distributionPools.pools = [...pools].reverse();
  const second = review(data);
  const secondDraft = requireDraft(second);
  const secondSharedPaid = secondDraft.rows.filter(r => r.claimKey === sharedKey).reduce((s, r) => s + r.paid, 0n);
  assert.equal(secondSharedPaid, firstSharedPaid);
});

test('다물건 일반 조세(비당해세)가 공동저당보다 선순위이면 안전하게 보류한다', () => {
  const data = scenario([
    right('localTax', {
      propertyTax: 'no', taxItem: '취득세', statutoryDate: '2020-01-01', taxPrincipal: '10000000', collectionAmount: '10000000',
    }, { claimedPrincipal: '10000000' }),
    right('mortgage', { registrationDate: '2021-01-01', jointMortgage: 'yes', securedPrincipal: '50000000', maximumAmount: '60000000' }),
  ], { salePrice: '100000000', otherProceeds: '0', enforcementCost: '0', ownerName: '갑', debtorName: '갑' });
  data.distributionPools = {
    mode: 'ratio',
    pools: [pool('a', { ratio: '60', otherProceeds: '' }), pool('b', { ratio: '40', otherProceeds: '' })],
    jointConfirmed: true,
  };
  const [tax, joint] = data.creditors.map(c => c.claims[0]);
  tax.poolLinks = [{ poolId: 'a' }, { poolId: 'b' }];
  joint.poolLinks = [
    { poolId: 'a', registrationDate: '2021-01-01' },
    { poolId: 'b', registrationDate: '2021-01-01' },
  ];
  const result = review(data);
  assert.equal(result.draft, undefined);
  assert.match(result.issues.join(' '), /선순위|별도 검토/);
});

test('물상보증인 혼재 공동저당: 채무자 소유 물건에서 전액 충당 시 물상보증인 할당액 0원 및 잉여금 보존', () => {
  const data = scenario([
    right('mortgage', { registrationDate: '2021-01-01', jointMortgage: 'yes', securedPrincipal: '30000000', maximumAmount: '40000000' }),
  ], { salePrice: '100000000', otherProceeds: '0', enforcementCost: '0', ownerName: '갑', debtorName: '갑' });
  data.distributionPools = {
    mode: 'ratio',
    jointConfirmed: true,
    pools: [
      pool('d', { ratio: '50', otherProceeds: '', recipient: '갑', recipientRole: '소유자', ownerType: 'debtor' }),
      pool('g', { ratio: '50', otherProceeds: '', recipient: '을', recipientRole: '물상보증인', ownerType: 'guarantor' }),
    ],
  };
  const joint = data.creditors[0].claims[0];
  joint.poolLinks = [
    { poolId: 'd', registrationDate: '2021-01-01' },
    { poolId: 'g', registrationDate: '2021-01-01' },
  ];
  const result = review(data);
  const draft = requireDraft(result);
  assert.equal(result.pools[0].joints[0].basis, 'debtorFirst');
  assert.equal(result.pools[0].joints[0].allocation, 30000000n);
  assert.equal(result.pools[1].joints[0].basis, 'guarantorRemainder');
  assert.equal(result.pools[1].joints[0].allocation, 0n);
  assert.equal(result.pools[0].result.draft.remainder, 20000000n);
  assert.equal(result.pools[1].result.draft.remainder, 50000000n);
  assert.equal(draft.distributed, 30000000n);

  const pages = distributionPages(data, result);
  const xml = new TextDecoder().decode(readZipEntries(distributionHwpx(pages))
    .find(file => file.name === 'Contents/section0.xml').data);
  assert.ok(xml.includes('93다25417'));
});

test('물상보증인 혼재 복수 공동저당: 선순위·후순위 모두 채무자 우선 충당 후 부족분만 물상보증인 부담', () => {
  const data = scenario([
    right('mortgage', { registrationDate: '2021-01-01', jointMortgage: 'yes', securedPrincipal: '30000000', maximumAmount: '40000000' }),
    right('mortgage', { registrationDate: '2022-01-01', jointMortgage: 'yes', securedPrincipal: '40000000', maximumAmount: '50000000' }),
  ], { salePrice: '100000000', otherProceeds: '0', enforcementCost: '0', ownerName: '갑', debtorName: '갑' });
  data.distributionPools = {
    mode: 'ratio',
    jointConfirmed: true,
    pools: [
      pool('d', { ratio: '50', otherProceeds: '', recipient: '갑', recipientRole: '소유자', ownerType: 'debtor' }),
      pool('g', { ratio: '50', otherProceeds: '', recipient: '을', recipientRole: '물상보증인', ownerType: 'guarantor' }),
    ],
  };
  const [j1, j2] = data.creditors.map(c => c.claims[0]);
  j1.poolLinks = [
    { poolId: 'd', registrationDate: '2021-01-01' },
    { poolId: 'g', registrationDate: '2021-01-01' },
  ];
  j2.poolLinks = [
    { poolId: 'd', registrationDate: '2022-01-01' },
    { poolId: 'g', registrationDate: '2022-01-01' },
  ];
  const result = review(data);
  const draft = requireDraft(result);
  assert.deepEqual(
    result.pools[0].joints.map(j => [j.capacity, j.allocation, j.basis]),
    [[50000000n, 30000000n, 'debtorFirst'], [20000000n, 20000000n, 'debtorFirst']],
  );
  assert.deepEqual(
    result.pools[1].joints.map(j => [j.capacity, j.allocation, j.basis]),
    [[50000000n, 0n, 'guarantorRemainder'], [50000000n, 20000000n, 'guarantorRemainder']],
  );
  assert.equal(result.pools[0].result.draft.remainder, 0n);
  assert.equal(result.pools[1].result.draft.remainder, 30000000n);
  assert.equal(draft.distributed, 70000000n);
});

test('채무자 2물건 + 물상보증인 2물건 혼재 시 그룹 내 비율 안분, 그룹 간 채무자 우선 충당 및 순서 독립성', () => {
  const data = scenario([
    right('mortgage', { registrationDate: '2021-01-01', jointMortgage: 'yes', securedPrincipal: '70000000', maximumAmount: '80000000' }),
  ], { salePrice: '100000000', otherProceeds: '0', enforcementCost: '0', ownerName: '갑', debtorName: '갑' });
  const pools = [
    pool('d1', { ratio: '30', otherProceeds: '', recipient: '갑', recipientRole: '소유자', ownerType: 'debtor' }),
    pool('d2', { ratio: '10', otherProceeds: '', recipient: '갑', recipientRole: '소유자', ownerType: 'debtor' }),
    pool('g1', { ratio: '40', otherProceeds: '', recipient: '을', recipientRole: '물상보증인', ownerType: 'guarantor' }),
    pool('g2', { ratio: '20', otherProceeds: '', recipient: '병', recipientRole: '물상보증인', ownerType: 'guarantor' }),
  ];
  data.distributionPools = { mode: 'ratio', jointConfirmed: true, pools };
  data.creditors[0].claims[0].poolLinks = pools.map(p => ({ poolId: p.id, registrationDate: '2021-01-01' }));

  const forward = review(data);
  requireDraft(forward);
  const byId = r => Object.fromEntries(r.pools.map(p => [p.id, [p.joints[0].allocation, p.joints[0].basis]]));
  // 채무자 30M+10M=40M 전액 우선 충당 → 부족분 30M를 물상보증인 40M:20M(=2:1) 비율로 20M/10M 부담
  assert.deepEqual(byId(forward), {
    d1: [30000000n, 'debtorFirst'],
    d2: [10000000n, 'debtorFirst'],
    g1: [20000000n, 'guarantorRemainder'],
    g2: [10000000n, 'guarantorRemainder'],
  });

  data.distributionPools.pools = [...pools].reverse();
  const reversed = review(data);
  requireDraft(reversed);
  assert.deepEqual(byId(reversed), byId(forward));
});

test('전원 물상보증인 소유 공동저당은 민법 §368① 유추로 경매대가 비율 안분한다', () => {
  const data = scenario([
    right('mortgage', { registrationDate: '2021-01-01', jointMortgage: 'yes', securedPrincipal: '30000000', maximumAmount: '40000000' }),
  ], { salePrice: '100000000', otherProceeds: '0', enforcementCost: '0', ownerName: '을', debtorName: '갑' });
  data.distributionPools = {
    mode: 'ratio',
    jointConfirmed: true,
    pools: [
      pool('g1', { ratio: '60', otherProceeds: '', recipient: '을', recipientRole: '물상보증인', ownerType: 'guarantor' }),
      pool('g2', { ratio: '40', otherProceeds: '', recipient: '병', recipientRole: '물상보증인', ownerType: 'guarantor' }),
    ],
  };
  data.creditors[0].claims[0].poolLinks = [
    { poolId: 'g1', registrationDate: '2021-01-01' },
    { poolId: 'g2', registrationDate: '2021-01-01' },
  ];
  const result = review(data);
  requireDraft(result);
  assert.deepEqual(
    result.pools.map(p => [p.id, p.joints[0].allocation, p.joints[0].basis, p.result.draft.remainder]),
    [['g1', 18000000n, 'proportional', 42000000n], ['g2', 12000000n, 'proportional', 28000000n]],
  );
});

test('물상보증인 안전 가드: 교차 공통 일반채권 · 제3취득자 · 소유 구분 불명확 보류', () => {
  // 1. 채무자·물상보증인 물건에 공통 일반채권 연결
  const mixedGeneral = scenario([
    right('general', {}, { claimedPrincipal: '10000000' }),
  ], { salePrice: '100000000', otherProceeds: '0', enforcementCost: '0', ownerName: '갑', debtorName: '갑' });
  mixedGeneral.distributionPools = {
    mode: 'ratio',
    pools: [
      pool('d', { ratio: '50', otherProceeds: '', recipient: '갑', recipientRole: '소유자', ownerType: 'debtor' }),
      pool('g', { ratio: '50', otherProceeds: '', recipient: '을', recipientRole: '물상보증인', ownerType: 'guarantor' }),
    ],
  };
  mixedGeneral.creditors[0].claims[0].poolLinks = [{ poolId: 'd' }, { poolId: 'g' }];
  assert.match(review(mixedGeneral).issues.join(' '), /채무자 소유 물건과 물상보증인 소유 물건/);

  // 2. 제3취득자 포함 공동저당
  const withThird = scenario([
    right('mortgage', {
      registrationDate: '2021-01-01', jointMortgage: 'yes', thirdOwner: 'yes',
      securedPrincipal: '30000000', maximumAmount: '40000000',
    }),
  ], { salePrice: '100000000', otherProceeds: '0', enforcementCost: '0', ownerName: '갑', debtorName: '갑' });
  withThird.distributionPools = {
    mode: 'ratio',
    jointConfirmed: true,
    pools: [
      pool('d', { ratio: '50', otherProceeds: '', recipient: '갑', recipientRole: '소유자', ownerType: 'debtor' }),
      pool('g', { ratio: '50', otherProceeds: '', recipient: '을', recipientRole: '물상보증인', ownerType: 'guarantor' }),
    ],
  };
  withThird.creditors[0].claims[0].poolLinks = [
    { poolId: 'd', registrationDate: '2021-01-01' },
    { poolId: 'g', registrationDate: '2021-01-01' },
  ];
  assert.match(review(withThird).issues.join(' '), /제3취득자/);

  // 3. 소유 구분 불명확(ownerType 미지정, recipient != debtorName, ownerName != debtorName)
  const ambiguous = scenario([
    right('mortgage', { registrationDate: '2021-01-01', jointMortgage: 'yes', securedPrincipal: '30000000', maximumAmount: '40000000' }),
  ], { salePrice: '100000000', otherProceeds: '0', enforcementCost: '0', ownerName: '을', debtorName: '갑' });
  ambiguous.distributionPools = {
    mode: 'ratio',
    jointConfirmed: true,
    pools: [
      pool('a', { ratio: '50', otherProceeds: '', recipient: '을', recipientRole: '소유자' }),
      pool('b', { ratio: '50', otherProceeds: '', recipient: '병', recipientRole: '소유자' }),
    ],
  };
  ambiguous.creditors[0].claims[0].poolLinks = [
    { poolId: 'a', registrationDate: '2021-01-01' },
    { poolId: 'b', registrationDate: '2021-01-01' },
  ];
  assert.match(review(ambiguous).issues.join(' '), /소유 구분/);
});

test('연습 사례 30·31은 저장/복원 왕복과 배당표·HWPX 출력을 정확히 통과한다', () => {
  // 사례 30: 물상보증인 혼재 복수 공동저당
  const data30 = practice(130);
  const res30 = review(data30);
  const draft30 = requireDraft(res30);
  assert.deepEqual(
    res30.pools[0].joints.map(j => [j.allocation, j.basis]),
    [[60000000n, 'debtorFirst'], [40000000n, 'debtorFirst']],
  );
  assert.deepEqual(
    res30.pools[1].joints.map(j => [j.allocation, j.basis]),
    [[0n, 'guarantorRemainder'], [30000000n, 'guarantorRemainder']],
  );
  assert.equal(res30.pools[0].result.draft.remainder, 0n);
  assert.equal(res30.pools[1].result.draft.remainder, 70000000n);
  const saved30 = prepareSave(intakeSave(data30, baseline.revision));
  const reopened30 = readIntakeRecord(JSON.parse(JSON.stringify(saved30)));
  assert.deepEqual(requireDraft(review(reopened30.data)), draft30);
  const unified30 = distributionPages(data30, res30);
  assert.equal(unified30.filter(p => p.table).length, 2);
  const xml30u = new TextDecoder().decode(readZipEntries(distributionHwpx(unified30))
    .find(file => file.name === 'Contents/section0.xml').data);
  for (const text of ['우리은행', '60,000,000', '국민은행', '40,000,000', '30,000,000', '이영희', '70,000,000', '93다25417']) {
    assert.ok(xml30u.includes(text), text);
  }
  const xml30 = new TextDecoder().decode(readZipEntries(distributionHwpx(distributionPages(data30, res30, undefined, undefined, { multiPoolMode: 'perPool' })))
    .find(file => file.name === 'Contents/section0.xml').data);
  for (const text of ['물건 1 · 배당표', '물건 2 · 배당표', '93다25417', '이영희']) {
    assert.ok(xml30.includes(text), text);
  }

  // 사례 31: 복수 당해세 2건 + 공통 일반채권 안A 재배분
  const data31 = practice(131);
  const res31 = review(data31);
  const draft31 = requireDraft(res31);
  assert.equal(res31.sharedTaxes.length, 2);
  assert.deepEqual(res31.pools[0].result.taxAllocations.map(t => t.amount), [1200000n, 1800000n]);
  assert.deepEqual(res31.pools[1].result.taxAllocations.map(t => t.amount), [800000n, 1200000n]);
  assert.equal(res31.pools[0].result.draft.remainder, 0n);
  assert.equal(res31.pools[1].result.draft.remainder, 15666667n);
  assert.equal(draft31.payouts.find(p => p.name === '대한상사').amount, 29000000n);
  assert.equal(draft31.rows.find(r => r.name === '서울캐피탈').paid, 13333333n);
  assert.equal(draft31.deposit, 13333333n);
  const saved31 = prepareSave(intakeSave(data31, baseline.revision));
  const reopened31 = readIntakeRecord(JSON.parse(JSON.stringify(saved31)));
  assert.deepEqual(requireDraft(review(reopened31.data)), draft31);
  const unified31 = distributionPages(data31, res31);
  assert.equal(unified31.filter(p => p.table).length, 2);
  const xml31u = new TextDecoder().decode(readZipEntries(distributionHwpx(unified31))
    .find(file => file.name === 'Contents/section0.xml').data);
  for (const text of ['용인시', '2,000,000', '용인세무서', '3,000,000', '신한은행', '37,000,000', '대한상사', '29,000,000', '서울캐피탈', '13,333,333', '박민수', '15,666,667']) {
    assert.ok(xml31u.includes(text), text);
  }
  const xml31 = new TextDecoder().decode(readZipEntries(distributionHwpx(distributionPages(data31, res31, undefined, undefined, { multiPoolMode: 'perPool' })))
    .find(file => file.name === 'Contents/section0.xml').data);
  for (const text of ['물건 1 · 배당표', '물건 2 · 배당표', '용인시', '용인세무서', '대한상사']) {
    assert.ok(xml31.includes(text), text);
  }
});
