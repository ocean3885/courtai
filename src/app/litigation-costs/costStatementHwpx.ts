import {
  BORDER_FILL,
  CHAR_PR,
  HWPX_BODY_WIDTH,
  PARA_PR,
  buildHwpxPackage,
  type HwpxBlock,
  type HwpxCell,
  type HwpxRun,
  type HwpxTableRow,
} from '@/lib/hwpx-builder';
import { isNewAppealCounter } from './appealCounter';
import { reviewScopeValues } from './appealValues';
import { unallocatedApplicationNotice } from './applicationCosts';
import { type Cost, type Party, type Stage, type StatementNotes } from './caseInput';
import { money } from './costReview';
import { hasPartialCounter } from './calculationSupport';
import { calculateLitigationCosts, type LitigationCalculation } from './litigationCalculation';
import { buildSettlementReport, type FormulaParts } from './settlementReport';
import { buildStatementNotes, type StatementText } from './statementNotes';
import {
  buildStatementBurdenLines,
  buildValueSummaryTable,
  formatStatementApplicantLabel,
  formatStatementCaseNumbers,
  groupValueSummaryColumns,
  offsetSummary, partialPartySummary, partialStatementIssue,
  settlementSectionTitle,
  subjectParticle,
  type ValueSummaryTable,
} from './statementPresentation';

export type CostStatementHwpxInput = {
  parties: Party[];
  stages: Stage[];
  applicationCosts: Cost[];
  caseNumber: string;
  label: (p: Party) => string;
  calculation?: LitigationCalculation;
  statementNotes?: StatementNotes;
};

function formatWon(n: bigint | number): string {
  return BigInt(n).toLocaleString('ko-KR');
}

const formatAppealWon = (value: string, selected: boolean): string =>
  !selected ? '0원' : /^\d{1,16}$/.test(value) ? `${formatWon(BigInt(value))}원` : '미입력';

function distributeColumnWidths(totalWidth: number, firstColWidth: number, dataCols: number): number[] {
  if (dataCols <= 0) return [totalWidth];
  const remaining = totalWidth - firstColWidth;
  const base = Math.floor(remaining / dataCols);
  const widths = [firstColWidth];
  let used = firstColWidth;
  for (let i = 0; i < dataCols - 1; i++) {
    widths.push(base);
    used += base;
  }
  widths.push(totalWidth - used);
  return widths;
}

const COST_TABLE_INLINE_OUT_MARGIN = { left: 0, right: 0, top: 100, bottom: 320 };
const COST_TABLE_FLOATING_OUT_MARGIN = { left: 0, right: 0, top: 160, bottom: 600 };
const SINGLE_PAGE_TABLE_MAX_HEIGHT = 34000; // ~120mm (split larger tables across pages with repeated headers)

function visualCharUnits(line: string): number {
  let units = 0;
  for (const ch of line) {
    units += ch.charCodeAt(0) <= 0x7f ? 0.55 : 1;
  }
  return units;
}

function polishDataTable(columnWidths: number[], rows: HwpxTableRow[], repeatHeader = true): HwpxBlock {
  const colCnt = columnWidths.length;
  const rowCnt = rows.length;
  const cellMargin = colCnt >= 6
    ? { left: 160, right: 160, top: 280, bottom: 280 }
    : { left: 220, right: 220, top: 280, bottom: 280 };

  const occupied: boolean[][] = Array.from({ length: rowCnt }, () => Array(colCnt).fill(false));
  const adjustedRows: HwpxTableRow[] = rows.map((row, rowIdx) => {
    let colCursor = 0;
    let maxLines = 1;

    const styledCells = row.cells.map(cell => {
      while (colCursor < colCnt && occupied[rowIdx][colCursor]) colCursor++;
      const colSpan = cell.colSpan ?? 1;
      const rowSpan = cell.rowSpan ?? 1;
      for (let r = rowIdx; r < Math.min(rowCnt, rowIdx + rowSpan); r++) {
        for (let c = colCursor; c < Math.min(colCnt, colCursor + colSpan); c++) {
          occupied[r][c] = true;
        }
      }

      let cellWidth = 0;
      for (let c = colCursor; c < Math.min(colCnt, colCursor + colSpan); c++) {
        cellWidth += columnWidths[c];
      }
      colCursor += colSpan;

      const fontW =
        cell.charPr === CHAR_PR.TABLE_REMARK || cell.charPr === CHAR_PR.MUTED || cell.charPr === CHAR_PR.FOOTNOTE
          ? 850
          : cell.charPr === CHAR_PR.TABLE_AMOUNT
            ? 900
            : 950;
      const usableW = Math.max(1600, cellWidth - cellMargin.left - cellMargin.right);
      const charsPerLine = Math.max(3, usableW / fontW);
      const rawText = cell.text ?? (cell.paragraphs?.map(p => p.text ?? '').join('\n') || '');
      const wrappedLines = rawText
        .split('\n')
        .reduce((sum, line) => sum + Math.max(1, Math.ceil(visualCharUnits(line) / charsPerLine)), 0);
      const perRowLines = Math.ceil(wrappedLines / rowSpan);
      if (perRowLines > maxLines) maxLines = perRowLines;

      return {
        ...cell,
        borderFillId: cell.borderFillId ?? (cell.isHeader ? BORDER_FILL.TABLE_HEADER : BORDER_FILL.TABLE_CELL),
      };
    });

    return {
      ...row,
      height: Math.max(1950, cellMargin.top + cellMargin.bottom + maxLines * 1320),
      cells: styledCells,
    };
  });

  const totalHeight = adjustedRows.reduce((sum, r) => sum + (r.height ?? 1950), 0);
  const fitsSinglePage = totalHeight <= SINGLE_PAGE_TABLE_MAX_HEIGHT;
  return {
    type: 'table',
    table: {
      columnWidths,
      rows: adjustedRows,
      repeatHeader: !fitsSinglePage && repeatHeader,
      cellMargin,
      outMargin: fitsSinglePage ? COST_TABLE_INLINE_OUT_MARGIN : COST_TABLE_FLOATING_OUT_MARGIN,
      treatAsChar: fitsSinglePage,
      pageBreak: fitsSinglePage ? 'NONE' : 'TABLE',
    },
  };
}

function sectionHeaderTable(leftTitle: string, rightUnit: string): HwpxBlock {
  return {
    type: 'table',
    table: {
      columnWidths: [34000, HWPX_BODY_WIDTH - 34000],
      borderFillId: BORDER_FILL.NONE_CELL,
      cellMargin: { left: 0, right: 0, top: 60, bottom: 60 },
      outMargin: { left: 0, right: 0, top: 0, bottom: 0 },
      paraPr: PARA_PR.SUBSECTION_GAP,
      treatAsChar: true,
      pageBreak: 'NONE',
      rows: [
        {
          height: 1350,
          cells: [
            { text: leftTitle, paraPr: PARA_PR.LEFT, charPr: CHAR_PR.META_BOLD, borderFillId: BORDER_FILL.NONE_CELL },
            { text: rightUnit, paraPr: PARA_PR.RIGHT, charPr: CHAR_PR.TABLE_TEXT, borderFillId: BORDER_FILL.NONE_CELL },
          ],
        },
      ],
    },
  };
}

function buildValueSummaryHwpxBlocks(table: ValueSummaryTable): HwpxBlock[] {
  const blocks: HwpxBlock[] = [sectionHeaderTable('1) 소송목적의 값', '(단위: 원)')];

  if (table.mode === 'parties') {
    const colCount = table.columns.length;
    const firstCol = Math.max(8500, Math.min(11500, Math.round(HWPX_BODY_WIDTH * 0.22)));
    const columnWidths = distributeColumnWidths(HWPX_BODY_WIDTH, firstCol, colCount);
    const stageGroups = groupValueSummaryColumns(table);
    const hasGroupedHeader = stageGroups.some(group => group.total.span > 1);

    const rows: HwpxTableRow[] = [];
    if (hasGroupedHeader) {
      rows.push({
        height: 1100,
        cells: [
          {
            text: '구분',
            rowSpan: 2,
            isHeader: true,
            paraPr: PARA_PR.TABLE_CENTER,
            charPr: CHAR_PR.TABLE_BOLD,
          },
          ...stageGroups.map<HwpxCell>(group =>
            group.total.span === 1
              ? {
                  text: `${group.cols[0].stageLabel} ${group.cols[0].claimLabel}`,
                  rowSpan: 2,
                  isHeader: true,
                  paraPr: PARA_PR.TABLE_CENTER,
                  charPr: CHAR_PR.TABLE_BOLD,
                }
              : {
                  text: group.stageLabel,
                  colSpan: group.total.span,
                  isHeader: true,
                  paraPr: PARA_PR.TABLE_CENTER,
                  charPr: CHAR_PR.TABLE_BOLD,
                },
          ),
        ],
      });
      rows.push({
        height: 1100,
        cells: stageGroups.flatMap(group =>
          group.total.span > 1
            ? group.cols.map<HwpxCell>(col => ({
                text: col.claimLabel,
                isHeader: true,
                paraPr: PARA_PR.TABLE_CENTER,
                charPr: CHAR_PR.TABLE_BOLD,
              }))
            : [],
        ),
      });
    } else {
      rows.push({
        height: 1200,
        cells: [
          { text: '구분', isHeader: true, paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_BOLD },
          ...table.columns.map<HwpxCell>(col => ({
            text: `${col.stageLabel} ${col.claimLabel}`,
            isHeader: true,
            paraPr: PARA_PR.TABLE_CENTER,
            charPr: CHAR_PR.TABLE_BOLD,
          })),
        ],
      });
    }

    for (const row of table.rows) {
      rows.push({
        height: 1100,
        cells: [
          {
            text: row.indented && !row.sideSummary ? `  ${row.partyName}` : row.partyName,
            paraPr: PARA_PR.TABLE_LEFT,
            charPr: row.sideSummary ? CHAR_PR.TABLE_BOLD : CHAR_PR.TABLE_TEXT,
          },
          ...row.cells.map<HwpxCell>(val => {
            const muted =
              (!row.sideSummary && !/^-?[\d,]+$/.test(val) && val !== '미입력') ||
              (row.sideSummary && (val === '—' || val === '단독'));
            return {
              text: val,
              paraPr: PARA_PR.TABLE_RIGHT,
              charPr: muted ? CHAR_PR.MUTED : row.sideSummary ? CHAR_PR.TABLE_BOLD : CHAR_PR.TABLE_AMOUNT,
            };
          }),
        ],
      });
    }

    if (table.claimTotals) {
      rows.push({
        height: 1150,
        cells: [
          {
            text: '청구별 사건 소가',
            paraPr: PARA_PR.TABLE_LEFT,
            charPr: CHAR_PR.TABLE_BOLD,
            borderFillId: BORDER_FILL.TABLE_TOP_THICK,
          },
          ...table.claimTotals.map<HwpxCell>(value => ({
            text: value === null ? '미입력' : value.toLocaleString('ko-KR'),
            paraPr: PARA_PR.TABLE_RIGHT,
            charPr: CHAR_PR.TABLE_AMOUNT,
            borderFillId: BORDER_FILL.TABLE_TOP_THICK,
          })),
        ],
      });
    }

    const totalBorder = BORDER_FILL.TABLE_HEADER;
    rows.push({
      height: 1200,
      cells: [
        { text: table.totalLabel, paraPr: PARA_PR.TABLE_LEFT, charPr: CHAR_PR.TABLE_BOLD, borderFillId: totalBorder },
        ...table.totals.map<HwpxCell>(total => {
          const prefix = [
            total.direct && table.totalLabel === '심급 전체 소가' ? '(직접 입력) ' : '',
            total.span > 1 && total.combineMode ? `[${total.combineMode}] ` : '',
          ].join('');
          return {
            text: `${prefix}${total.amount === null ? '확인 필요' : total.amount.toLocaleString('ko-KR')}`,
            colSpan: total.span,
            paraPr: total.span > 1 ? PARA_PR.TABLE_CENTER : PARA_PR.TABLE_RIGHT,
            charPr: CHAR_PR.TABLE_BOLD,
            borderFillId: totalBorder,
          };
        }),
      ],
    });

    blocks.push(polishDataTable(columnWidths, rows, true));
    return blocks;
  }

  const columnWidths = distributeColumnWidths(HWPX_BODY_WIDTH, 11000, table.columns.length);
  const rows: HwpxTableRow[] = [
    {
      height: 1200,
      cells: [
        { text: '구분', isHeader: true, paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_BOLD },
        ...table.columns.map<HwpxCell>(col => ({
          text: col.label,
          isHeader: true,
          paraPr: PARA_PR.TABLE_CENTER,
          charPr: CHAR_PR.TABLE_BOLD,
        })),
      ],
    },
    ...table.rows.map<HwpxTableRow>(row => {
      const isTotal = row.label.startsWith('합계');
      const borderFillId = isTotal ? BORDER_FILL.TABLE_TOP_THICK : BORDER_FILL.TABLE_CELL;
      return {
        height: 1150,
        cells: [
          {
            text: row.label,
            paraPr: PARA_PR.TABLE_LEFT,
            charPr: isTotal ? CHAR_PR.TABLE_BOLD : CHAR_PR.TABLE_TEXT,
            borderFillId,
          },
          ...row.cells.map<HwpxCell>(val => ({
            text: val === null ? '-' : formatWon(val),
            paraPr: PARA_PR.TABLE_RIGHT,
            charPr: isTotal ? CHAR_PR.TABLE_BOLD : CHAR_PR.TABLE_AMOUNT,
            borderFillId,
          })),
        ],
      };
    }),
  ];

  blocks.push(polishDataTable(columnWidths, rows, true));
  return blocks;
}

function buildFormulaParagraphs(formula: string, parts: FormulaParts | undefined): HwpxBlock[] {
  if (!parts) {
    return [{ type: 'paragraph', paragraph: { text: `= ${formula}`, paraPr: PARA_PR.INDENT_2, charPr: CHAR_PR.META } }];
  }
  const activeCount = Number(Boolean(parts.forward)) + Number(Boolean(parts.reverse)) + Number(Boolean(parts.application));
  if (activeCount <= 1) {
    const body = [
      parts.forward || '0',
      parts.reverse ? ` − ${parts.reverse.includes(' + ') ? `(${parts.reverse})` : parts.reverse}` : '',
      parts.application ? ` + ${parts.application}` : '',
    ].join('');
    const text = parts.negative ? `= −(${body})` : `= ${body}`;
    return [{ type: 'paragraph', paragraph: { text, paraPr: PARA_PR.INDENT_2, charPr: CHAR_PR.META } }];
  }

  const lines: string[] = [];
  const head = `${parts.negative ? '= −(' : '= '}${parts.forward || '0'}`;
  lines.push(head);
  if (parts.reverse) {
    lines.push(`− ${parts.reverse.includes(' + ') ? `(${parts.reverse})` : parts.reverse}`);
  }
  if (parts.application) {
    lines.push(`+ ${parts.application}`);
  }
  if (parts.negative) {
    lines[lines.length - 1] += ')';
  }
  return lines.map(text => ({
    type: 'paragraph' as const,
    paragraph: { text, paraPr: PARA_PR.INDENT_2, charPr: CHAR_PR.META },
  }));
}

export function costStatementHwpxFilename(caseNumber: string, fallbackPartyName = ''): string {
  const sanitize = (raw: string) =>
    raw
      .replace(/[\\/:*?"<>|\u0000-\u001F]+/g, '_')
      .replace(/\s+/g, ' ')
      .replace(/^[._\s]+|[._\s]+$/g, '')
      .slice(0, 60)
      .replace(/^[._\s]+|[._\s]+$/g, '');
  const cleaned = sanitize(caseNumber) || sanitize(fallbackPartyName) || '사건';
  return `소송비용계산서_${cleaned}.hwpx`;
}

export function buildCostStatementHwpx({
  parties,
  stages,
  applicationCosts,
  caseNumber,
  label,
  calculation: suppliedCalculation,
  statementNotes,
}: CostStatementHwpxInput): Uint8Array {
  const calculation = suppliedCalculation ?? calculateLitigationCosts(parties, stages, applicationCosts);
  const issue = partialStatementIssue(stages, calculation);
  if (issue) throw Error(issue);
  if (!calculation.supported) {
    throw Error(calculation.errors.join(' ') || '지원되지 않는 계산 범위입니다.');
  }

  const { application, settlements, stageResults } = calculation;
  const invalid = calculation.errors.length > 0;
  const applicationUnallocated = Boolean(application.unallocatedRelations?.size);
  const statement = buildStatementNotes(parties, calculation, label, statementNotes);
  const { twoColumns, stageRows, applicationRows } = statement;
  const valueTable = buildValueSummaryTable(stages, stageResults, parties, label);
  const report = buildSettlementReport(calculation);
  const footnotes = statement.customFootnotes.map(note => ({ ...note, id: `custom:${note.id}` }));

  const mainCaseNumbers = formatStatementCaseNumbers(stages);
  const statementApplicantLabel = formatStatementApplicantLabel(stages, parties, label);

  const blocks: HwpxBlock[] = [];

  // 1. 문서 제목
  blocks.push({
    type: 'paragraph',
    paragraph: { text: '소 송 비 용 계 산 서', paraPr: PARA_PR.CENTER, charPr: CHAR_PR.TITLE },
  });

  // 2. 사건 및 당사자 정보
  if (caseNumber.trim()) {
    blocks.push({
      type: 'paragraph',
      paragraph: { text: caseNumber.trim(), paraPr: PARA_PR.LEFT, charPr: CHAR_PR.META },
    });
  }

  blocks.push({
    type: 'paragraph',
    paragraph: {
      paraPr: PARA_PR.LEFT,
      runs: [
        { text: '신청인 : ', charPr: CHAR_PR.META },
        {
          text: `${statementApplicantLabel}${mainCaseNumbers ? ` (${mainCaseNumbers})` : ''}`,
          charPr: CHAR_PR.META,
        },
      ],
    },
  });

  for (const { stage: s, level: sLevel, mainValue: soga, counterValue: counterSoga, value: combined } of stageResults) {
    const runs: HwpxRun[] = [];
    const scope = reviewScopeValues(s);
    const printedLevel = { '1심': '제1심', '항소심': '제2심', '상고심': '제3심' }[sLevel];
    const baseText = `${printedLevel} 소가 : ${combined === null ? '입력 확인 필요' : `${formatWon(combined)}원`}`;
    runs.push({ text: baseText, charPr: CHAR_PR.META });

    const extraParts: string[] = [];
    if (s.counter) {
      extraParts.push(
        `(${`본소 ${soga === null ? '미입력' : formatWon(soga)} / ${isNewAppealCounter(s) ? '신규 반소' : '반소'} ${
          counterSoga === null ? '미입력' : formatWon(counterSoga)
        }${s.counterFeeMode ? ` · ${s.counterFeeMode}` : ''}`})`,
      );
    }
    if (scope) {
      extraParts.push(
        `[본소 원고 불복분 ${formatAppealWon(scope.main.plaintiff.amount, !!scope.main.plaintiff.partyIds.length)} + 본소 피고 불복분 ${formatAppealWon(scope.main.defendant.amount, !!scope.main.defendant.partyIds.length)}]`,
      );
    }
    if (scope?.counter) {
      extraParts.push(
        `[반소 원고 불복분 ${formatAppealWon(scope.counter.plaintiff.amount, !!scope.counter.plaintiff.partyIds.length)} + 반소 피고 불복분 ${formatAppealWon(scope.counter.defendant.amount, !!scope.counter.defendant.partyIds.length)}]`,
      );
    }
    if (s.partialCounter) extraParts.push(`[${partialPartySummary(s, parties, label)}]`);
    if (isNewAppealCounter(s)) {
      extraParts.push(
        `[신규 반소 소가 ${counterSoga === null ? '미입력' : `${formatWon(counterSoga)}원`}${
          s.appealCounterFiling?.number ? ` · ${s.appealCounterFiling.number}` : ''
        }]`,
      );
    }
    for (const expansion of s.claimExpansions ?? []) {
      extraParts.push(
        `[${expansion.claim} 청구확장 ${formatAppealWon(expansion.before, true)} → ${formatAppealWon(expansion.after, true)}]`,
      );
    }
    if (extraParts.length) {
      runs.push({ text: ` ${extraParts.join(' ')}`, charPr: CHAR_PR.MUTED });
    }
    blocks.push({ type: 'paragraph', paragraph: { paraPr: PARA_PR.LEFT, runs } });
  }

  for (const line of buildStatementBurdenLines(stages, parties, label)) {
    blocks.push({
      type: 'paragraph',
      paragraph: { text: `▶ ${line}`, paraPr: PARA_PR.LEFT, charPr: CHAR_PR.TABLE_TEXT },
    });
  }

  // 3. 1. 총 소송비용 표
  blocks.push(sectionHeaderTable('1. 총 소송비용', '(단위: 원, 원 미만 버림)'));

  const costColWidths = twoColumns ? [5100, 6200, 6500, 6500, 23890] : [5783, 7229, 7229, 27949];
  const costRows: HwpxTableRow[] = [];

  if (twoColumns) {
    costRows.push({
      height: 1100,
      cells: [
        { text: '심급', rowSpan: 2, isHeader: true, paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_BOLD },
        { text: '비목', rowSpan: 2, isHeader: true, paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_BOLD },
        { text: '비용액', colSpan: 2, isHeader: true, paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_BOLD },
        { text: '비고', rowSpan: 2, isHeader: true, paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_BOLD },
      ],
    });
    costRows.push({
      height: 1100,
      cells: [
        { text: '신청인', isHeader: true, paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_TEXT },
        { text: '피신청인', isHeader: true, paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_TEXT },
      ],
    });
  } else {
    costRows.push({
      height: 1300,
      cells: [
        { text: '심급', isHeader: true, paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_BOLD },
        { text: '비목', isHeader: true, paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_BOLD },
        { text: '비용액', isHeader: true, paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_BOLD },
        { text: '비고', isHeader: true, paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_BOLD },
      ],
    });
  }

  const totalRow = (
    title: string,
    applicant: bigint,
    respondent: bigint,
    remark: StatementText,
    bold = true,
  ): HwpxTableRow => {
    const amountCharPr = bold ? CHAR_PR.TABLE_BOLD : CHAR_PR.TABLE_AMOUNT;
    const fill = bold ? BORDER_FILL.TABLE_HEADER : BORDER_FILL.TABLE_CELL;
    return {
      height: 1950,
      cells: [
        {
          text: title,
          colSpan: 2,
          paraPr: PARA_PR.TABLE_CENTER,
          charPr: bold ? CHAR_PR.TABLE_BOLD : CHAR_PR.TABLE_TEXT,
          borderFillId: fill,
        },
        ...(twoColumns
          ? [
              {
                text: invalid ? '확인 필요' : formatWon(applicant),
                paraPr: PARA_PR.TABLE_RIGHT,
                charPr: amountCharPr,
                borderFillId: fill,
              },
              {
                text: invalid ? '확인 필요' : formatWon(respondent),
                paraPr: PARA_PR.TABLE_RIGHT,
                charPr: amountCharPr,
                borderFillId: fill,
              },
            ]
          : [
              {
                text: invalid ? '확인 필요' : formatWon(applicant),
                paraPr: PARA_PR.TABLE_RIGHT,
                charPr: amountCharPr,
                borderFillId: fill,
              },
            ]),
        {
          text: remark.text,
          paraPr: PARA_PR.TABLE_LEFT,
          charPr: CHAR_PR.TABLE_REMARK,
          borderFillId: fill,
        },
      ],
    };
  };

  for (const { level, rows, totals, subtotal } of stageRows) {
    rows.forEach((row, index) => {
      const cells: HwpxCell[] = [];
      if (index === 0) {
        cells.push({
          text: level,
          rowSpan: rows.length,
          paraPr: PARA_PR.TABLE_CENTER,
          charPr: CHAR_PR.TABLE_BOLD,
        });
      }
      cells.push({
        text: row.label,
        paraPr: PARA_PR.TABLE_CENTER,
        charPr: CHAR_PR.TABLE_TEXT,
      });
      if (twoColumns) {
        cells.push({
          text: row.applicant ? formatWon(row.applicant.recognized) : '',
          paraPr: PARA_PR.TABLE_RIGHT,
          charPr: CHAR_PR.TABLE_AMOUNT,
        });
        cells.push({
          text: row.respondent ? formatWon(row.respondent.recognized) : '',
          paraPr: PARA_PR.TABLE_RIGHT,
          charPr: CHAR_PR.TABLE_AMOUNT,
        });
      } else {
        const only = (row.applicant ?? row.respondent)!;
        cells.push({
          text: formatWon(only.recognized),
          paraPr: PARA_PR.TABLE_RIGHT,
          charPr: CHAR_PR.TABLE_AMOUNT,
        });
      }
      cells.push({
        text: row.remark.text,
        paraPr: PARA_PR.TABLE_LEFT,
        charPr: CHAR_PR.TABLE_REMARK,
      });
      costRows.push({ height: 1300, cells });
    });
    costRows.push(totalRow(`${level} 소계`, totals.applicant, totals.respondent, subtotal));
  }

  if (stageRows.length > 0) {
    costRows.push(totalRow('본안비용소계', calculation.mainTotals.applicant, calculation.mainTotals.respondent, statement.mainSubtotal));
  }

  applicationRows.forEach(({ expense, remark }, index) => {
    const cells: HwpxCell[] = [];
    if (index === 0) {
      cells.push({
        text: '소송비용\n확정신청',
        rowSpan: applicationRows.length,
        paraPr: PARA_PR.TABLE_CENTER,
        charPr: CHAR_PR.TABLE_BOLD,
      });
    }
    cells.push({
      text: expense.cost.title || expense.cost.kind,
      paraPr: PARA_PR.TABLE_CENTER,
      charPr: CHAR_PR.TABLE_TEXT,
    });
    cells.push({
      text: formatWon(expense.recognized),
      paraPr: PARA_PR.TABLE_RIGHT,
      charPr: CHAR_PR.TABLE_AMOUNT,
    });
    if (twoColumns) {
      cells.push({
        text: '-',
        paraPr: PARA_PR.TABLE_RIGHT,
        charPr: CHAR_PR.TABLE_AMOUNT,
      });
    }
    cells.push({
      text: remark.text,
      paraPr: PARA_PR.TABLE_LEFT,
      charPr: CHAR_PR.TABLE_REMARK,
    });
    costRows.push({ height: 1200, cells });
  });

  if (applicationRows.length > 0) {
    costRows.push(totalRow('신청비용소계', calculation.applicationTotal, 0n, statement.applicationSubtotal));
  }
  costRows.push(totalRow('합계', calculation.totals.applicant, calculation.totals.respondent, statement.grandTotal, true));

  blocks.push(polishDataTable(costColWidths, costRows, true));

  // 4. 1) 소송목적의 값 표 (있을 때)
  if (valueTable) {
    blocks.push(...buildValueSummaryHwpxBlocks(valueTable));
  }

  // 5. 2. 상환액 본문형 (output_sample 동일 스타일)
  blocks.push({
    type: 'paragraph',
    paragraph: {
      text: settlementSectionTitle(parties, report, applicationUnallocated),
      paraPr: PARA_PR.SECTION_GAP,
      charPr: CHAR_PR.META_BOLD,
    },
  });

  if (hasPartialCounter(stages)) {
    blocks.push({ type: 'paragraph', paragraph: {
      text: calculation.roundingDescription, paraPr: PARA_PR.LEFT, charPr: CHAR_PR.META,
    } });
  }
  if (applicationUnallocated) {
    blocks.push({
      type: 'paragraph',
      paragraph: { text: unallocatedApplicationNotice, paraPr: PARA_PR.LEFT, charPr: CHAR_PR.MUTED },
    });
  }

  if (!settlements.length) {
    blocks.push({
      type: 'paragraph',
      paragraph: { text: '비용과 부담 주문의 입력을 확인하세요.', paraPr: PARA_PR.LEFT, charPr: CHAR_PR.META },
    });
  } else {
    report.forEach(({ rows, formula, formulaParts, directions }, index) => {
      const row = rows[0];
      const marker = index < 14 ? '가나다라마바사아자차카타파하'[index] : String(index + 1);
      const recipients = rows.map(item => label(item.receiver)).join(', ');
      if (row.missing) {
        blocks.push({
          type: 'paragraph',
          paragraph: {
            text: `${label(row.a)} ↔ ${label(row.b)} : 최종 정산액 입력 확인 필요 (${row.missing})`,
            paraPr: PARA_PR.INDENT_1,
            charPr: CHAR_PR.META_BOLD,
          },
        });
        return;
      }

      const singlePair = report.length === 1 && rows.length === 1;
      const payerName = label(row.payer);
      const prefix = singlePair ? '' : `${marker}. `;
      const statementText =
        row.payable.n === 0n
          ? `${prefix}${payerName}${subjectParticle(payerName)} ${recipients}에게 상환하여야 할 소송비용액 없음 (금 0원)`
          : singlePair
            ? `${payerName}${subjectParticle(payerName)} ${recipients}에게 상환하여야 할 소송비용액 금 ${money(row.payable)}`
            : `${prefix}${payerName}${subjectParticle(payerName)} ${recipients}에게 ${rows.length > 1 ? '각 ' : ''}상환하여야 할 소송비용액 금 ${money(row.payable)}`;

      blocks.push({
        type: 'paragraph',
        paragraph: {
          text: `${statementText}${row.applicationUnallocated ? ' (미배분 신청비용 제외)' : ''}`,
          paraPr: singlePair ? PARA_PR.LEFT : PARA_PR.INDENT_1,
          charPr: CHAR_PR.META_BOLD,
        },
      });

      if (directions) {
        for (const { title, terms } of directions) {
          blocks.push({ type: 'paragraph', paragraph: { text: title, paraPr: PARA_PR.INDENT_2, charPr: CHAR_PR.META_BOLD } });
          for (const text of terms)
            blocks.push({ type: 'paragraph', paragraph: { text, paraPr: PARA_PR.INDENT_2, charPr: CHAR_PR.META } });
        }
        blocks.push({ type: 'paragraph', paragraph: {
          text: offsetSummary(row), paraPr: PARA_PR.INDENT_2, charPr: CHAR_PR.META_BOLD,
        } });
      } else if (formula) {
        blocks.push(...buildFormulaParagraphs(formula, formulaParts));
      }
    });
  }

  // 6. 각주 (output_sample 왼쪽 짧은 구분선 + 번호 목록)
  if (footnotes.length > 0) {
    blocks.push({ type: 'paragraph', paragraph: { text: '', paraPr: PARA_PR.LEFT, charPr: CHAR_PR.FOOTNOTE } });
    blocks.push({
      type: 'table',
      table: {
        columnWidths: [16866, HWPX_BODY_WIDTH - 16866],
        borderFillId: BORDER_FILL.NONE_CELL,
        cellMargin: { left: 0, right: 0, top: 0, bottom: 0 },
        paraPr: PARA_PR.FOOTNOTE_SEP,
        treatAsChar: true,
        pageBreak: 'NONE',
        rows: [
          {
            height: 220,
            cells: [
              { text: '', paraPr: PARA_PR.TABLE_LEFT, charPr: CHAR_PR.FOOTNOTE, borderFillId: BORDER_FILL.TOP_RULE_ONLY },
              { text: '', paraPr: PARA_PR.TABLE_LEFT, charPr: CHAR_PR.FOOTNOTE, borderFillId: BORDER_FILL.NONE_CELL },
            ],
          },
        ],
      },
    });
    footnotes.forEach((note, idx) => {
      const noteLines = note.text.split('\n');
      noteLines.forEach((line, lineIdx) => {
        blocks.push({
          type: 'paragraph',
          paragraph: {
            text: lineIdx === 0 ? `${idx + 1}) ${line}` : line,
            paraPr: lineIdx === 0 ? PARA_PR.FOOTNOTE : PARA_PR.FOOTNOTE_CONT,
            charPr: CHAR_PR.FOOTNOTE,
          },
        });
      });
    });
  }

  return buildHwpxPackage(blocks, {
    title: caseNumber.trim() ? `소송비용계산서 (${caseNumber.trim()})` : '소송비용계산서',
    pageNumbers: true,
  });
}
