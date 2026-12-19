const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-ts.cjs')();

const {
  caseExamples,
  caseExampleCategories,
  searchCaseExamples,
  summarizeCaseMetrics,
  findCaseExamplePlaceholderWarnings,
} = load('src/app/case-input/examples.ts');
const { CaseExamplePicker } = load('src/app/case-input/components/CaseExamplePicker.tsx');
const { validateCase } = load('src/lib/case-validation.ts');
const { enrichDocumentData, generateDocumentHTML } = load('src/lib/document-service.ts');
const { generateRepaymentPlanHTML } = load('src/lib/repayment-plan-service.ts');
const { readZipEntries } = load('src/lib/zip-writer.ts');
const { HWPX_BODY_WIDTH } = load('src/lib/hwpx-builder.ts');
const {
  buildRehabilitationHwpxFromHtml,
  rehabilitationHwpxFilename,
} = load('src/lib/rehabilitation-hwpx.ts');

const decoder = new TextDecoder();

function assertValidRehabHwpx(bytes) {
  const entries = readZipEntries(bytes);
  assert.equal(entries[0].name, 'mimetype');
  assert.equal(entries[0].method, 0);
  assert.equal(decoder.decode(entries[0].data), 'application/hwp+zip');

  const files = Object.fromEntries(entries.map(e => [e.name, decoder.decode(e.data)]));
  for (const required of [
    'mimetype', 'version.xml', 'META-INF/container.xml', 'META-INF/manifest.xml',
    'Contents/content.hpf', 'Contents/header.xml', 'Contents/section0.xml', 'Preview/PrvText.txt',
  ]) {
    assert.ok(files[required], `Missing ${required}`);
  }

  // header.xml에 연회색 헤더 음영(hc:fillBrush) 및 제목 keepWithNext 확인
  assert.match(files['Contents/header.xml'], /<hc:fillBrush>\s*<hc:winBrush faceColor="#F2F2F2"/);
  assert.match(files['Contents/header.xml'], /<hh:paraPr id="9"[\s\S]*?keepWithNext="1"/);
  assert.match(files['Contents/header.xml'], /<hh:paraPr id="10"[\s\S]*?keepWithNext="1"/);

  // XML well-formedness & table grid integrity on section0.xml
  const sectionXml = files['Contents/section0.xml'];
  const stack = [];
  const tagRe = /<\?[\s\S]*?\?>|<\/?([A-Za-z_][\w:.-]*)(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
  let match;
  while ((match = tagRe.exec(sectionXml)) !== null) {
    const raw = match[0];
    if (raw.startsWith('<?')) continue;
    const tag = match[1];
    if (raw.startsWith('</')) {
      assert.equal(stack.pop(), tag, `Mismatched XML closing tag </${tag}>`);
    } else if (!raw.endsWith('/>')) {
      stack.push(tag);
    }
  }
  assert.deepEqual(stack, []);

  const tables = [...sectionXml.matchAll(/<hp:tbl\b([^>]*)>([\s\S]*?)<\/hp:tbl>/g)];
  assert.ok(tables.length > 0, 'Expected at least one HWPX table');
  let shadedTableCount = 0;

  for (const tbl of tables) {
    const attrs = tbl[1];
    const body = tbl[2];
    const pbMatch = attrs.match(/pageBreak="([^"]+)"/);
    const rhMatch = attrs.match(/repeatHeader="(\d+)"/);
    const rcMatch = attrs.match(/rowCnt="(\d+)" colCnt="(\d+)"/);
    const bfMatch = attrs.match(/borderFillIDRef="(\d+)"/);
    assert.ok(pbMatch && rhMatch && rcMatch && bfMatch);

    const rowCnt = Number(rcMatch[1]);
    const colCnt = Number(rcMatch[2]);
    const isBorderlessMeta = bfMatch[1] === '2';

    const szMatch = body.match(/^<hp:sz width="(\d+)"/);
    assert.ok(szMatch);
    const tableWidth = Number(szMatch[1]);
    assert.ok(tableWidth > 0 && tableWidth <= HWPX_BODY_WIDTH, `Invalid table width: ${tableWidth}`);

    const grid = Array.from({ length: rowCnt }, () => Array(colCnt).fill(false));
    const rowWidthSums = Array(rowCnt).fill(0);
    const rows = [...body.matchAll(/<hp:tr>([\s\S]*?)<\/hp:tr>/g)];
    assert.equal(rows.length, rowCnt);

    if (!isBorderlessMeta) {
      if (rowCnt <= 4) {
        assert.equal(pbMatch[1], 'NONE', 'Short tables (<= 4 rows) should not split mid-table');
        assert.equal(rhMatch[1], '0', 'Short tables (<= 4 rows) should not repeat headers');
      } else {
        assert.equal(pbMatch[1], 'TABLE', 'Multi-row tables should split at row boundaries across pages');
      }
      assert.ok(body.includes('treatAsChar="0"'), 'Data tables must not use treatAsChar=1');
      const outMargin = body.match(/<hp:outMargin left="(\d+)" right="(\d+)" top="(\d+)" bottom="(\d+)"\/>/);
      assert.ok(outMargin && Number(outMargin[4]) >= 800, 'Data tables should have comfortable bottom outMargin');
      if (body.includes('borderFillIDRef="6"')) shadedTableCount++;
      // repeatHeader=1인 다행 표의 마지막(데이터/합계) 행에는 header="1"이 들어가면 안 됨
      if (rhMatch[1] === '1' && rowCnt > 1) {
        assert.ok(!rows[rowCnt - 1][1].includes('header="1"'), 'Last row should not have header="1"');
      }
    }

    for (const rMatch of rows) {
      for (const cMatch of rMatch[1].matchAll(/<hp:tc\b[\s\S]*?<\/hp:tc>/g)) {
        const cell = cMatch[0];
        const addr = cell.match(/<hp:cellAddr colAddr="(\d+)" rowAddr="(\d+)"\/>/);
        const span = cell.match(/<hp:cellSpan colSpan="(\d+)" rowSpan="(\d+)"\/>/);
        const csz = cell.match(/<hp:cellSz width="(\d+)" height="(\d+)"\/>/);
        const cmargin = cell.match(/<hp:cellMargin left="(\d+)" right="(\d+)" top="(\d+)" bottom="(\d+)"\/>/);
        assert.ok(addr && span && csz && cmargin);
        if (!isBorderlessMeta) {
          assert.ok(Number(csz[2]) >= 2000, `Cell height too tight: ${csz[2]}`);
          assert.ok(Number(cmargin[3]) >= 280 && Number(cmargin[4]) >= 280, `Cell vertical margin too tight: ${cmargin[3]}/${cmargin[4]}`);
        }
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
      assert.equal(rowWidthSums[r], tableWidth, `Row ${r} width mismatch`);
      for (let c = 0; c < colCnt; c++) {
        assert.equal(grid[r][c], true, `Missing cell at (${r}, ${c})`);
      }
    }
  }
  assert.ok(shadedTableCount > 0, 'Expected shaded header/total cells using borderFillIDRef="6"');
  return sectionXml;
}

test('개인회생 예시 카탈로그는 고유 ID·분류·검색 필터를 지원한다', () => {
  assert.equal(new Set(caseExamples.map(row => row.id)).size, caseExamples.length);
  assert.equal(caseExamples.length, 7);
  for (const category of caseExampleCategories) {
    assert.ok(searchCaseExamples('', category).length > 0, `category ${category} should not be empty`);
  }
  assert.deepEqual(searchCaseExamples('압류적립금').map(row => row.id), ['seized-reserves']);
  assert.deepEqual(searchCaseExamples('겸업', '기본사건').map(row => row.id), ['wage-and-business']);
  assert.deepEqual(searchCaseExamples('별제권', '특수채권').map(row => row.id), ['secured-claims']);
  assert.deepEqual(searchCaseExamples('다수 대위변제').map(row => row.id), ['subrogated-multi']);
  assert.equal(searchCaseExamples('압류적립금', '기본사건').length, 0);
});

for (const example of caseExamples) {
  test(`개인회생 예시 ${example.no} (${example.title}): 독립 복사본 · 유효성 · 자동계산 정합성 · 문서 생성`, () => {
    const first = example.create();
    const snapshot = JSON.parse(JSON.stringify(first));
    first.debtorInfo.name = '변경됨';
    first.creditors[0].principal = 1;
    assert.deepEqual(JSON.parse(JSON.stringify(example.create())), snapshot);

    const { title, debtorInfo, creditors, repaymentPlan } = snapshot;

    // validateCase(generating = true) 통과
    validateCase(title, { debtorInfo, creditors, repaymentPlan }, true);

    // page.tsx의 자동계산 useEffect와 1원 오차 없이 일치 (초기 isDirty 방지)
    const expectedAvailable = Math.max(0, repaymentPlan.monthlyAverageIncome - repaymentPlan.monthlyAverageLivingCost);
    const expectedFee = Math.floor(expectedAvailable * (repaymentPlan.trusteeFee.postConfirmationRate / 100));
    const expectedActual = Math.max(0, expectedAvailable - expectedFee - repaymentPlan.otherEstateClaims);
    const expectedTotal = expectedActual * repaymentPlan.repaymentPeriod.months;
    assert.equal(repaymentPlan.monthlyAverageAvailableIncome, expectedAvailable);
    assert.equal(repaymentPlan.monthlyTrusteeFee, expectedFee);
    assert.equal(repaymentPlan.monthlyActualAvailableIncome, expectedActual);
    assert.equal(repaymentPlan.totalActualAvailableIncome, expectedTotal);
    assert.equal(repaymentPlan.repaymentCount, repaymentPlan.repaymentPeriod.months);

    // 대위변제 채권자는 모두 subrogatedList 정규화
    for (const c of creditors) {
      if (c.isSubrogated) {
        assert.ok(Array.isArray(c.subrogatedList) && c.subrogatedList.length > 0);
      }
    }

    // 요약 지표 계산
    const metrics = summarizeCaseMetrics(creditors, repaymentPlan);
    assert.equal(metrics.error, undefined);
    assert.ok(metrics.totalDebt > 0);
    assert.ok(metrics.totalPayment > 0);
    assert.ok(metrics.averageRate > 0);

    // 채권자목록 + 변제계획안 HTML 생성
    const enriched = enrichDocumentData({ debtorInfo, creditors, repaymentPlan });
    const creditorHtml = generateDocumentHTML(title, enriched);
    const planHtml = generateRepaymentPlanHTML({
      debtorInfo: enriched.debtorInfo,
      creditors: enriched.creditors,
      repaymentPlan: enriched.repaymentPlan,
      creationDate: '2026년 12월 19일',
    });
    assert.ok(creditorHtml.includes(debtorInfo.name));
    assert.ok(creditorHtml.includes(creditors[0].name));
    assert.ok(planHtml.includes(debtorInfo.name));

    // 채권자목록 + 변제계획안 HWPX 생성 및 ZIP/XML/표 그리드 무결성 검증
    const creditorHwpx = buildRehabilitationHwpxFromHtml(creditorHtml, { title: `개인회생채권자목록 (${debtorInfo.name})` });
    const creditorSection = assertValidRehabHwpx(creditorHwpx);
    assert.ok(creditorSection.includes('개인회생채권자 목록'));
    assert.ok(creditorSection.includes(debtorInfo.name));
    assert.ok(creditorSection.includes(creditors[0].name));

    const planHwpx = buildRehabilitationHwpxFromHtml(planHtml, { title: `변제계획안 (${debtorInfo.name})` });
    const planSection = assertValidRehabHwpx(planHwpx);
    assert.ok(planSection.includes('변제계획안'));
    assert.ok(planSection.includes('개인회생채권 변제예정액표'));
    assert.ok(planSection.includes('별표(1) 가용소득에 의한 변제내역'));
    assert.ok(planSection.includes('pageBreak="1"'));
    assert.ok(planSection.includes(debtorInfo.name));
  });
}

test('rehabilitationHwpxFilename은 문서 종류·채무자명·날짜로 안전한 파일명을 만든다', () => {
  const fixedDate = new Date(2026, 11, 19);
  assert.equal(rehabilitationHwpxFilename('creditor-list', '김민수', fixedDate), '개인회생채권자목록_김민수_20261219.hwpx');
  assert.equal(rehabilitationHwpxFilename('repayment-plan', '박/서*연', fixedDate), '변제계획안_박_서_연_20261219.hwpx');
  assert.equal(rehabilitationHwpxFilename('repayment-plan', '', fixedDate), '변제계획안_20261219.hwpx');
});

test('예시 기본값 저장 경고는 미수정 시 경고하고 수정 시 해제한다', () => {
  const example = caseExamples[0];
  const data = example.create();
  const warnings = findCaseExamplePlaceholderWarnings(example, data);
  assert.equal(warnings.length, 2);

  data.debtorInfo.name = '홍실제';
  data.creditors[0].principal += 100000;
  assert.deepEqual(findCaseExamplePlaceholderWarnings(example, data), []);
});

test('CaseExamplePicker 버튼은 일반 모드와 예시 모드 모두 예시 라벨로 표시한다', () => {
  const normalHtml = renderToStaticMarkup(React.createElement(CaseExamplePicker, { practice: false }));
  assert.ok(normalHtml.includes('>예시</button>'));

  const practiceHtml = renderToStaticMarkup(React.createElement(CaseExamplePicker, { practice: true }));
  assert.ok(practiceHtml.includes('>예시</button>'));
});
