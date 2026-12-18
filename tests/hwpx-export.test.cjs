const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const load = require('./load-ts.cjs')();
const { readZipEntries } = load('src/lib/zip-writer.ts');
const { HWPX_BODY_WIDTH } = load('src/lib/hwpx-builder.ts');
const { buildCostStatementHwpx, costStatementHwpxFilename } = load('src/app/litigation-costs/costStatementHwpx.ts');
const { CostStatementModal } = load('src/app/litigation-costs/CostStatementModal.tsx');

const decoder = new TextDecoder();

function assertXmlWellFormed(xml, name) {
  assert(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(xml), `Illegal XML control chars in ${name}`);
  const stack = [];
  const tagRe = /<\?[\s\S]*?\?>|<\/?([A-Za-z_][\w:.-]*)(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
  let match;
  while ((match = tagRe.exec(xml)) !== null) {
    const raw = match[0];
    if (raw.startsWith('<?')) continue;
    const tag = match[1];
    const selfClosing = raw.endsWith('/>');
    if (raw.startsWith('</')) {
      const open = stack.pop();
      assert.equal(open, tag, `Mismatched XML closing tag </${tag}> in ${name} (expected </${open}>)`);
    } else if (!selfClosing) {
      stack.push(tag);
    }
  }
  assert.deepEqual(stack, [], `Unclosed XML tags in ${name}: ${stack.join(', ')}`);
}

function assertValidHwpxArchive(bytes) {
  const entries = readZipEntries(bytes);
  assert.equal(entries[0].name, 'mimetype');
  assert.equal(entries[0].method, 0);
  assert.equal(decoder.decode(entries[0].data), 'application/hwp+zip');

  const names = new Set(entries.map(e => e.name));
  for (const required of [
    'mimetype',
    'version.xml',
    'META-INF/container.xml',
    'META-INF/manifest.xml',
    'Contents/content.hpf',
    'Contents/header.xml',
    'Contents/section0.xml',
    'Preview/PrvText.txt',
  ]) {
    assert(names.has(required), `Missing required entry: ${required}`);
  }
  const files = Object.fromEntries(entries.map(e => [e.name, decoder.decode(e.data)]));
  assert.match(files['version.xml'], / tagetApplication="WORDPROCESSOR"/);
  assert.doesNotMatch(files['version.xml'], / targetApplication=/);
  const numbering = files['Contents/header.xml'].match(/<hh:numbering id="1"[^>]*>(.*?)<\/hh:numbering>/s);
  assert.ok(numbering);
  assert.equal(numbering[1].match(/<hh:paraHead /g)?.length, 10);
  for (const [name, content] of Object.entries(files)) {
    if (name.endsWith('.xml') || name.endsWith('.hpf')) {
      assertXmlWellFormed(content, name);
    }
  }
  return files;
}

function assertValidHwpxTables(sectionXml) {
  assert(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(sectionXml), 'Illegal XML control chars found');
  const textMatches = sectionXml.matchAll(/<hp:t>([\s\S]*?)<\/hp:t>/g);
  for (const m of textMatches) {
    assert(!/[<>]/.test(m[1]), `Unescaped angle bracket in <hp:t>: ${m[1]}`);
  }

  const tables = [...sectionXml.matchAll(/<hp:tbl\b[^>]*rowCnt="(\d+)" colCnt="(\d+)"[^>]*>([\s\S]*?)<\/hp:tbl>/g)];
  assert(tables.length > 0, 'Expected at least one <hp:tbl>');

  for (const tblMatch of tables) {
    const rowCnt = Number(tblMatch[1]);
    const colCnt = Number(tblMatch[2]);
    const body = tblMatch[3];
    const szMatch = body.match(/^<hp:sz width="(\d+)"/);
    assert(szMatch, 'Missing <hp:sz> in table');
    const tableWidth = Number(szMatch[1]);
    assert.equal(tableWidth, HWPX_BODY_WIDTH);

    const grid = Array.from({ length: rowCnt }, () => Array(colCnt).fill(false));
    const rowWidthSums = Array(rowCnt).fill(0);
    const rows = [...body.matchAll(/<hp:tr>([\s\S]*?)<\/hp:tr>/g)];
    assert.equal(rows.length, rowCnt);

    for (const rowMatch of rows) {
      const cells = [...rowMatch[1].matchAll(/<hp:tc\b[\s\S]*?<\/hp:tc>/g)];
      for (const cellMatch of cells) {
        const cellXml = cellMatch[0];
        const addr = cellXml.match(/<hp:cellAddr colAddr="(\d+)" rowAddr="(\d+)"\/>/);
        const span = cellXml.match(/<hp:cellSpan colSpan="(\d+)" rowSpan="(\d+)"\/>/);
        const csz = cellXml.match(/<hp:cellSz width="(\d+)" height="(\d+)"\/>/);
        assert(addr && span && csz, 'Missing cellAddr/cellSpan/cellSz');
        const colAddr = Number(addr[1]);
        const rowAddr = Number(addr[2]);
        const colSpan = Number(span[1]);
        const rowSpan = Number(span[2]);
        const width = Number(csz[1]);

        for (let r = rowAddr; r < rowAddr + rowSpan; r++) {
          for (let c = colAddr; c < colAddr + colSpan; c++) {
            assert.equal(grid[r][c], false, `Overlapping cell at (${r}, ${c})`);
            grid[r][c] = true;
          }
          rowWidthSums[r] += width;
        }
      }
    }

    for (let r = 0; r < rowCnt; r++) {
      assert.equal(rowWidthSums[r], tableWidth, `Row ${r} width sum ${rowWidthSums[r]} !== ${tableWidth}`);
      for (let c = 0; c < colCnt; c++) {
        assert.equal(grid[r][c], true, `Missing cell coverage at (${r}, ${c})`);
      }
    }
  }
}

test('HWPX 1:1 단독 1심 계산서: 4열 비용표와 단수 상환액 서식이 올바른 ZIP/OWPML로 생성된다', () => {
  const parties = [
    { id: 'a1', name: '김원고', group: '신청인' },
    { id: 'b1', name: '이피고', group: '피신청인' },
  ];
  const stages = [{
    id: 'first',
    level: '1심',
    number: '2026가단1001',
    value: '30000000',
    mainValueTarget: '신청인측',
    members: { a1: {}, b1: {} },
    costs: [
      { id: 'c1', payer: 'a1', kind: '인지대', paid: '130000', refund: '0', ids: ['a1'], shared: false, method: '' },
      { id: 'c2', payer: 'a1', kind: '변호사보수', paid: '3300000', refund: '0', ids: ['a1'], shared: false, method: '' },
    ],
    rules: [{ id: 'r1', left: ['a1'], right: ['b1'], mode: '2측 전부 부담', n: '1', d: '1', scope: '1심 비용' }],
  }];
  const applicationCosts = [
    { id: 'app1', payer: 'a1', kind: '인지대', paid: '900', refund: '0', ids: ['a1'], shared: false, method: '' },
  ];

  const bytes = buildCostStatementHwpx({
    parties,
    stages,
    applicationCosts,
    caseNumber: '2026카확500',
    label: p => p.name,
  });

  const files = assertValidHwpxArchive(bytes);
  assertValidHwpxTables(files['Contents/section0.xml']);

  const sec = files['Contents/section0.xml'];
  assert.match(sec, /소 송 비 용 계 산 서/);
  assert.match(sec, /2026카확500/);
  assert.match(sec, /신청인 : /);
  assert.match(sec, /원고 \(2026가단1001\)/);
  assert.doesNotMatch(sec, /피신청인 : /);
  assert.match(sec, /이피고가 김원고에게/);
  assert.match(sec, /제1심 소가 : 30,000,000원/);
  assert.match(sec, /1\. 총 소송비용/);
  assert.match(sec, /이피고가 김원고에게 상환하여야 할 소송비용액 금 /);
  assert.doesNotMatch(sec, /가\. /);
});

test('HWPX 2:2 양측 비용 사건 (output_sample 35081형): 2행 병합 헤더, 안분 상환액 산식, 각주 구분선을 생성한다', () => {
  const parties = [
    { id: 'a1', name: '박경임', group: '신청인' },
    { id: 'a2', name: '박경순', group: '신청인' },
    { id: 'b1', name: '박관수', group: '피신청인' },
    { id: 'b2', name: '이보순', group: '피신청인' },
  ];
  const stages = [{
    id: 'first',
    level: '1심',
    number: '2024가단5215484',
    value: '105361798',
    useIndividualValues: true,
    mainValueTarget: '신청인측',
    members: {
      a1: { value: '52680899' },
      a2: { value: '52680899' },
      b1: { value: '105361798' },
      b2: { value: '57144171' },
    },
    costs: [
      { id: 'fee-a', payer: 'a1', kind: '변호사보수', paid: '6600000', refund: '0', ids: ['a1', 'a2'], shared: true, method: '균분' },
      { id: 'stamp-a', payer: 'a1', kind: '인지대', paid: '259000', refund: '0', ids: ['a1', 'a2'], shared: true, method: '균분' },
      { id: 'fee-b', payer: 'b1', kind: '변호사보수', paid: '7600000', refund: '0', ids: ['b1', 'b2'], shared: true, method: '안분' },
    ],
    rules: [{
      id: 'r1',
      left: ['a1', 'a2'],
      right: ['b1', 'b2'],
      mode: '비율로 분담',
      n: '1',
      d: '3',
      scope: '1심 비용',
      leftMethod: '균분',
      rightMethod: '안분',
    }],
  }];
  const applicationCosts = [
    {
      id: 'app-deliv',
      payer: 'a1',
      kind: '송달료',
      paid: '12327',
      refund: '0',
      ids: ['a1'],
      shared: false,
      method: '',
      deliveryDetail: { incurred: '12273', decision: '0', mobile: '54' },
    },
  ];

  const bytes = buildCostStatementHwpx({
    parties,
    stages,
    applicationCosts,
    caseNumber: '2026카확35081',
    label: p => p.name,
  });

  const files = assertValidHwpxArchive(bytes);
  assertValidHwpxTables(files['Contents/section0.xml']);

  const sec = files['Contents/section0.xml'];
  assert.match(sec, /비용액/);
  assert.match(sec, /원고들 \(2024가단5215484\)/);
  assert.doesNotMatch(sec, /피신청인 : /);
  assert.match(sec, /피신청인/);
  assert.match(sec, /6,600,000/);
  assert.match(sec, /7,600,000/);
  assert.match(sec, /본안비용소계/);
  assert.match(sec, /신청비용소계/);
  assert.match(sec, /합계/);
  assert.match(sec, /1\) 소송목적의 값/);
  assert.match(sec, /가\. /);
  assert.match(sec, /나\. /);
  assert.doesNotMatch(sec, /borderFillIDRef="4"/); // 사용자 주석이 없으면 각주 구분선도 미생성
  assert.doesNotMatch(sec, /변호사보수액은 대법원규칙에 의하여|1993마410|1991마420/);
  assert.doesNotMatch(sec, /최종 지급액에서만 1원 미만 버림|절사액/);
});

test('HWPX 본소·반소·항소심·청구확장 + 편집된 비고·커스텀 주석·XML 특수문자 이스케이프를 처리한다', () => {
  const parties = [
    { id: 'a1', name: '원고<갑>', group: '신청인' },
    { id: 'b1', name: '피고&을', group: '피신청인' },
  ];
  const stages = [
    {
      id: 'first',
      level: '1심',
      number: '2025가합100',
      counter: '반소',
      counterNumber: '2025가합101',
      value: '50000000',
      counterValue: '30000000',
      counterFeeMode: '합산',
      mainValueTarget: '신청인측',
      members: { a1: {}, b1: {} },
      costs: [
        { id: 'c1', payer: 'a1', kind: '인지대', claim: '본소', paid: '200000', refund: '0', ids: ['a1'], shared: false, method: '' },
      ],
      rules: [{ id: 'r1', left: ['a1'], right: ['b1'], mode: '2측 전부 부담', n: '1', d: '1', scope: '1심 비용', claim: '본소와 반소' }],
    },
    {
      id: 'appeal',
      level: '항소심',
      number: '2026나200',
      counter: '반소',
      counterNumber: '2026나201',
      value: '50000000',
      counterValue: '40000000',
      counterFeeMode: '흡수',
      mainValueTarget: '신청인측',
      appealValues: {
        main: { plaintiff: { partyIds: ['a1'], amount: '50000000' }, defendant: { partyIds: [], amount: '' }, appellantSide: '원고' },
        counter: { plaintiff: { partyIds: ['b1'], amount: '30000000' }, defendant: { partyIds: [], amount: '' }, appellantSide: '원고' },
      },
      claimExpansions: [{ id: 'exp1', claim: '반소', partyId: 'b1', before: '30000000', after: '40000000' }],
      members: { a1: {}, b1: {} },
      costs: [
        { id: 'c2', payer: 'a1', kind: '변호사보수', claim: '공통', paid: '3500000', refund: '0', ids: ['a1'], shared: false, method: '' },
      ],
      rules: [{ id: 'r2', left: ['a1'], right: ['b1'], mode: '2측 전부 부담', n: '1', d: '1', scope: '항소심 비용', claim: '본소와 반소' }],
    },
  ];

  const statementNotes = {
    overrides: {
      'remark:["expense","first","c1",null]': {
        text: '수정된 비고 <테스트> & "확인"',
        basis: '0000000000000000',
      },
      'footnote:fee-limit': {
        text: '',
        basis: '0000000000000000',
      },
    },
    customFootnotes: [
      { id: 'lib1', text: '라이브러리 추가 주석\n둘째 줄 <각주>' },
    ],
  };

  const bytes = buildCostStatementHwpx({
    parties,
    stages,
    applicationCosts: [],
    caseNumber: '2026카확999',
    label: p => p.name,
    statementNotes,
  });

  const files = assertValidHwpxArchive(bytes);
  assertValidHwpxTables(files['Contents/section0.xml']);

  const sec = files['Contents/section0.xml'];
  assert.match(sec, /원고\(반소피고\)/);
  assert.match(sec, /원고&lt;갑&gt;/);
  assert.match(sec, /피고&amp;을/);
  assert.match(sec, /수정된 비고 &lt;테스트&gt; &amp; &quot;확인&quot;/);
  assert.match(sec, /borderFillIDRef="4"/); // 사용자/라이브러리 주석이 있으면 왼쪽 짧은 각주 구분선 출력
  assert.match(sec, /1\) 라이브러리 추가 주석/);
  assert.match(sec, /둘째 줄 &lt;각주&gt;/);
  assert.doesNotMatch(sec, /변호사보수액은 대법원규칙에 의하여|1993마410/); // 자동 주석 미출력 및 레거시 override 무시
  assert.match(sec, /반소 청구확장 30,000,000원 → 40,000,000원/);

  assert.equal(costStatementHwpxFilename('2026카확/999:테스트', '김원고'), '소송비용계산서_2026카확_999_테스트.hwpx');
  assert.equal(costStatementHwpxFilename('', '원고*1'), '소송비용계산서_원고_1.hwpx');

  const modalMarkup = renderToStaticMarkup(React.createElement(CostStatementModal, {
    parties,
    stages,
    applicationCosts: [],
    applicationCaseNumber: '2026카확999',
    label: p => p.name,
    onClose() {},
    statementNotes,
  }));
  assert.match(modalMarkup, /HWPX 저장/);
  assert.match(modalMarkup.replace(/<[^>]*>/g, ''), /신청인 : 원고\(반소피고\)/);
  assert.doesNotMatch(modalMarkup, /최종 지급액에서만 1원 미만 버림|절사액/);
});

test('계산서 미리보기와 HWPX는 항소심 신규 반소 사건번호와 피고(반소원고) 신청인 표기를 표시하고 상단 피신청인 줄을 생략한다', () => {
  const parties = [
    { id: 'a1', name: '김피고', group: '신청인' },
    { id: 'b1', name: '이원고', group: '피신청인' },
  ];
  const stages = [
    {
      id: 'first',
      level: '1심',
      number: '2025가단509106',
      value: '100000000',
      mainValueTarget: '피신청인측',
      members: { a1: {}, b1: {} },
      costs: [
        { id: 'c1', payer: 'a1', kind: '변호사보수', paid: '5500000', refund: '0', ids: ['a1'], shared: false, method: '' },
      ],
      rules: [{ id: 'r1', left: ['a1'], right: ['b1'], mode: '2측 전부 부담', n: '1', d: '1', scope: '소송총비용' }],
    },
    {
      id: 'appeal',
      level: '항소심',
      number: '2025나13442',
      counter: '반소',
      appealCounterMode: 'new',
      appealCounterFiling: { plaintiffIds: ['a1'], defendantIds: ['b1'], value: '80000000', number: '2026나20675' },
      value: '100000000',
      counterFeeMode: '합산',
      mainValueTarget: '피신청인측',
      appealValues: {
        main: { plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: ['a1'], amount: '100000000' }, appellantSide: '피고' },
      },
      members: { a1: {}, b1: {} },
      costs: [
        { id: 'c2', payer: 'a1', kind: '인지대', stampEntry: 'counter-filing', claim: '반소', paid: '345000', refund: '0', ids: ['a1'], shared: false, method: '' },
      ],
      rules: [{ id: 'r2', left: ['a1'], right: ['b1'], mode: '2측 전부 부담', n: '1', d: '1', scope: '항소심 비용', claim: '본소와 반소' }],
    },
  ];

  const bytes = buildCostStatementHwpx({
    parties,
    stages,
    applicationCosts: [],
    caseNumber: '2026카확21762',
    label: p => p.name,
  });
  const files = assertValidHwpxArchive(bytes);
  assertValidHwpxTables(files['Contents/section0.xml']);

  const sec = files['Contents/section0.xml'];
  assert.match(sec, /피고\(반소원고\) \(2025가단509106, 2025나13442\(본소\), 2026나20675\(반소\)\)/);
  assert.match(sec, /<hp:t>제1심 소가 : 100,000,000원<\/hp:t><\/hp:run><\/hp:p><hp:p[^>]*><hp:run[^>]*><hp:t>제2심 소가 : 180,000,000원<\/hp:t>/);
  assert.doesNotMatch(sec, /항소 입력 소가/);
  assert.match(sec, /▶ .*전부 부담/);
  assert.doesNotMatch(sec, /피신청인 : /);

  const modalMarkup = renderToStaticMarkup(React.createElement(CostStatementModal, {
    parties,
    stages,
    applicationCosts: [],
    applicationCaseNumber: '2026카확21762',
    label: p => p.name,
    onClose() {},
  }));
  const modalText = modalMarkup.replace(/<[^>]*>/g, '');
  assert.match(modalText, /신청인 : 피고\(반소원고\) \(2025가단509106, 2025나13442\(본소\), 2026나20675\(반소\)\)/);
  assert.match(modalMarkup, /<div>제1심 소가 : 100,000,000원<\/div><div>제2심 소가 : 180,000,000원/);
  assert.doesNotMatch(modalText, /항소 입력 소가/);
  assert.match(modalText, /▶ .*전부 부담/);
  assert.doesNotMatch(modalText, /피신청인 : /);
});

test('일부반소 사례의 심급별 산식·상계·수령인 묶음을 미리보기와 HWPX에 동일하게 표시', () => {
  const props = { ...require('./fixtures/partial-counter.cjs')(), label: party => party.name, caseNumber: '', onClose() {} };
  const html = renderToStaticMarkup(React.createElement(CostStatementModal, props));
  const archive = assertValidHwpxArchive(buildCostStatementHwpx(props));
  const section = archive['Contents/section0.xml'];
  assertValidHwpxTables(section);
  for (const raw of [html, section]) {
    const text = raw.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
    assert.match(text, /원고 가, 나, 다, 라/);
    assert.doesNotMatch(text, /원고\(반소피고\)들/);
    assert.equal(text.match(/일부반소 · 반소원고 A · 반소피고 가, 나/g)?.length, 2);
    assert.match(text, /10원 미만을 버린 뒤 상계/);
    assert.match(text, /1심 본소 변호사보수 11,759,640 × 311,706,817\/335,964,067/);
    assert.match(text, /항소심 반소 변호사보수 11,759,640 × 24,257,250\/335,964,067/);
    assert.match(text, /신청비용 인지대 900 × 1\/4 × 7\/10 × 1\/2/);
    assert.equal(text.match(/상계 후 ① − ②/g)?.length, 6);
    for (const expected of [
      '3,399,630원 − 722,600원 = 2,677,030원', '6,004,040원 − 1,239,220원 = 4,764,820원',
      '2,805,280원 − 562,800원 = 2,242,480원', '5,409,690원 − 1,079,420원 = 4,330,270원',
    ]) assert.ok(text.includes(expected), expected);
    assert.equal(text.match(/다, 라에게 각 상환하여야 할 소송비용액 금 307,700원/g)?.length, 2);
  }
});
