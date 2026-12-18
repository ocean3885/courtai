import {
  BORDER_FILL,
  CHAR_PR,
  HWPX_BODY_WIDTH,
  HWPX_MARGIN_BOTTOM,
  HWPX_MARGIN_TOP,
  HWPX_PAGE_HEIGHT,
  PARA_PR,
  buildHwpxPackage,
  type HwpxBlock,
  type HwpxCell,
  type HwpxParagraphSpec,
  type HwpxRun,
  type HwpxTableRow,
} from './hwpx-builder';

const REHAB_TABLE_OUT_MARGIN = { left: 0, right: 0, top: 220, bottom: 850 };
const USABLE_PAGE_HEIGHT = HWPX_PAGE_HEIGHT - HWPX_MARGIN_TOP - HWPX_MARGIN_BOTTOM - 3200; // ~71065 HWPUNIT (~251mm)

type HtmlNode =
  | { kind: 'text'; text: string }
  | {
      kind: 'element';
      tag: string;
      attrs: Record<string, string>;
      children: HtmlNode[];
    };

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const BLOCK_TAGS = new Set([
  'div', 'p', 'h1', 'h2', 'h3', 'h4', 'table', 'section', 'article', 'header', 'footer', 'ul', 'ol', 'li', 'pre',
]);

function decodeEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    });
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(raw)) !== null) {
    const name = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[name] = decodeEntities(val);
  }
  return attrs;
}

function parseHtml(rawHtml: string): HtmlNode[] {
  const cleaned = rawHtml
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const root: { kind: 'element'; tag: string; attrs: Record<string, string>; children: HtmlNode[] } = {
    kind: 'element',
    tag: 'root',
    attrs: {},
    children: [],
  };
  const stack = [root];

  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^"'<>]|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(cleaned)) !== null) {
    const [, closing, tagRaw, attrRaw, selfClosing, textChunk] = match;
    if (textChunk !== undefined) {
      stack[stack.length - 1].children.push({ kind: 'text', text: decodeEntities(textChunk) });
      continue;
    }

    const tag = tagRaw.toLowerCase();
    if (closing) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const el: Extract<HtmlNode, { kind: 'element' }> = {
      kind: 'element',
      tag,
      attrs: parseAttributes(attrRaw || ''),
      children: [],
    };
    stack[stack.length - 1].children.push(el);
    if (!selfClosing && !VOID_TAGS.has(tag)) {
      stack.push(el);
    }
  }

  return root.children;
}

function hasClass(el: Extract<HtmlNode, { kind: 'element' }>, name: string): boolean {
  const classes = (el.attrs.class || '').split(/\s+/).filter(Boolean);
  return classes.includes(name);
}

function getStyleProp(style: string | undefined, prop: string): string | undefined {
  if (!style) return undefined;
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i');
  const match = style.match(re);
  return match ? match[1].replace(/!important/gi, '').trim().toLowerCase() : undefined;
}

function parseWidthPercent(style: string | undefined): number | null {
  const w = getStyleProp(style, 'width');
  if (!w) return null;
  const match = w.match(/^([\d.]+)%$/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function hasPageBreak(el: Extract<HtmlNode, { kind: 'element' }>): boolean {
  const style = el.attrs.style || '';
  const pb = getStyleProp(style, 'page-break-before') || getStyleProp(style, 'break-before');
  return pb === 'always' || pb === 'page' || hasClass(el, 'page-break');
}

function normalizeInlineText(text: string): string {
  return text.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
}

function collectCellText(nodes: HtmlNode[]): string {
  const parts: string[] = [];
  const walk = (list: HtmlNode[]) => {
    for (const node of list) {
      if (node.kind === 'text') {
        parts.push(normalizeInlineText(node.text));
      } else if (node.tag === 'br') {
        parts.push('\n');
      } else if (BLOCK_TAGS.has(node.tag)) {
        if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
          parts.push('\n');
        }
        walk(node.children);
        if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
          parts.push('\n');
        }
      } else {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return parts
    .join('')
    .split('\n')
    .map(line => line.trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && idx < arr.length - 1 && arr[idx - 1].length > 0))
    .join('\n')
    .trim();
}

function collectInlineLines(nodes: HtmlNode[], baseCharPr: number, boldCharPr: number): HwpxRun[][] {
  const lines: HwpxRun[][] = [[]];

  const pushText = (raw: string, charPr: number) => {
    const normalized = normalizeInlineText(raw);
    if (!normalized) return;
    const currentLine = lines[lines.length - 1];
    if (currentLine.length === 0 && normalized.trim() === '') return;
    if (currentLine.length > 0 && currentLine[currentLine.length - 1].charPr === charPr) {
      currentLine[currentLine.length - 1].text += normalized;
    } else {
      currentLine.push({ text: normalized, charPr });
    }
  };

  const walk = (list: HtmlNode[], bold: boolean) => {
    for (const node of list) {
      if (node.kind === 'text') {
        pushText(node.text, bold ? boldCharPr : baseCharPr);
      } else if (node.tag === 'br') {
        lines.push([]);
      } else {
        const fw = getStyleProp(node.attrs.style, 'font-weight');
        const nextBold = bold || node.tag === 'b' || node.tag === 'strong' || fw === 'bold' || Number(fw) >= 600;
        walk(node.children, nextBold);
      }
    }
  };

  walk(nodes, false);

  return lines
    .map(runs => {
      const trimmed = runs.map(r => ({ ...r }));
      if (trimmed.length > 0) {
        trimmed[0].text = trimmed[0].text.replace(/^\s+/, '');
        trimmed[trimmed.length - 1].text = trimmed[trimmed.length - 1].text.replace(/\s+$/, '');
      }
      return trimmed.filter(r => r.text.length > 0);
    })
    .filter(runs => runs.length > 0);
}

function computeColumnWidths(
  colCnt: number,
  percents: (number | null)[],
  targetTotalWidth = HWPX_BODY_WIDTH,
): number[] {
  const weights: number[] = [];
  const knownSum = percents.reduce<number>((sum, p) => sum + (p ?? 0), 0);
  const missingCount = percents.filter(p => p === null).length;
  const fallbackWeight = missingCount > 0 ? Math.max(10, (100 - Math.min(knownSum, 90)) / missingCount) : 0;

  for (let i = 0; i < colCnt; i++) {
    weights.push(percents[i] ?? fallbackWeight);
  }

  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || colCnt;
  const minColWidth = Math.min(2400, Math.floor(targetTotalWidth / colCnt));
  const rawWidths = weights.map(w => Math.max(minColWidth, Math.round((w / totalWeight) * targetTotalWidth)));

  // Normalize exact sum to targetTotalWidth
  let diff = targetTotalWidth - rawWidths.reduce((s, w) => s + w, 0);
  if (diff !== 0) {
    let widestIdx = 0;
    for (let i = 1; i < rawWidths.length; i++) {
      if (rawWidths[i] > rawWidths[widestIdx]) widestIdx = i;
    }
    if (rawWidths[widestIdx] + diff >= minColWidth) {
      rawWidths[widestIdx] += diff;
    } else {
      for (let i = 0; i < rawWidths.length && diff !== 0; i++) {
        const delta = diff > 0 ? 1 : -1;
        if (rawWidths[i] + delta >= minColWidth) {
          rawWidths[i] += delta;
          diff -= delta;
        }
      }
      if (diff !== 0) rawWidths[rawWidths.length - 1] += diff;
    }
  }
  return rawWidths;
}

function buildLiquidationComparisonBlock(
  topTablesEl: Extract<HtmlNode, { kind: 'element' }>,
): HwpxBlock | null {
  const subTables = topTablesEl.children.filter(
    (n): n is Extract<HtmlNode, { kind: 'element' }> => n.kind === 'element' && n.tag === 'table',
  );
  if (subTables.length !== 2) return null;

  const extractPairs = (tbl: Extract<HtmlNode, { kind: 'element' }>) => {
    const pairs: [string, string][] = [];
    const walkTr = (nodes: HtmlNode[]) => {
      for (const n of nodes) {
        if (n.kind !== 'element') continue;
        if (n.tag === 'tr') {
          const cells = n.children.filter(
            (c): c is Extract<HtmlNode, { kind: 'element' }> =>
              c.kind === 'element' && (c.tag === 'td' || c.tag === 'th'),
          );
          if (cells.length === 2) {
            pairs.push([collectCellText(cells[0].children), collectCellText(cells[1].children)]);
          }
        } else {
          walkTr(n.children);
        }
      }
    };
    walkTr(tbl.children);
    return pairs;
  };

  const leftPairs = extractPairs(subTables[0]);
  const rightPairs = extractPairs(subTables[1]);
  if (leftPairs.length !== 1 || rightPairs.length !== 2) return null;

  const columnWidths = computeColumnWidths(4, [20, 24, 30, 26], HWPX_BODY_WIDTH);
  const cellMargin = { left: 220, right: 220, top: 280, bottom: 280 };

  return {
    type: 'table',
    table: {
      columnWidths,
      repeatHeader: false,
      cellMargin,
      outMargin: REHAB_TABLE_OUT_MARGIN,
      treatAsChar: false,
      pageBreak: 'NONE',
      rows: [
        {
          height: 2200,
          cells: [
            {
              text: leftPairs[0][0],
              rowSpan: 2,
              paraPr: PARA_PR.TABLE_CENTER,
              charPr: CHAR_PR.TABLE_BOLD,
              borderFillId: BORDER_FILL.TABLE_HEADER,
            },
            {
              text: leftPairs[0][1],
              rowSpan: 2,
              paraPr: PARA_PR.TABLE_RIGHT,
              charPr: CHAR_PR.TABLE_AMOUNT,
            },
            {
              text: rightPairs[0][0],
              paraPr: PARA_PR.TABLE_CENTER,
              charPr: CHAR_PR.TABLE_BOLD,
              borderFillId: BORDER_FILL.TABLE_HEADER,
            },
            {
              text: rightPairs[0][1],
              paraPr: PARA_PR.TABLE_RIGHT,
              charPr: CHAR_PR.TABLE_AMOUNT,
            },
          ],
        },
        {
          height: 2200,
          cells: [
            {
              text: rightPairs[1][0],
              paraPr: PARA_PR.TABLE_CENTER,
              charPr: CHAR_PR.TABLE_BOLD,
              borderFillId: BORDER_FILL.TABLE_HEADER,
            },
            {
              text: rightPairs[1][1],
              paraPr: PARA_PR.TABLE_RIGHT,
              charPr: CHAR_PR.TABLE_AMOUNT,
            },
          ],
        },
      ],
    },
  };
}

function buildMetaBarTable(leftRuns: HwpxRun[], rightRuns: HwpxRun[]): HwpxBlock {
  const leftWidth = Math.round(HWPX_BODY_WIDTH * 0.65);
  return {
    type: 'table',
    table: {
      columnWidths: [leftWidth, HWPX_BODY_WIDTH - leftWidth],
      borderFillId: BORDER_FILL.NONE_CELL,
      cellMargin: { left: 0, right: 0, top: 40, bottom: 80 },
      treatAsChar: true,
      rows: [
        {
          height: 1100,
          cells: [
            {
              paragraphs: [{ paraPr: PARA_PR.LEFT, charPr: CHAR_PR.BODY, runs: leftRuns }],
              borderFillId: BORDER_FILL.NONE_CELL,
            },
            {
              paragraphs: [{ paraPr: PARA_PR.RIGHT, charPr: CHAR_PR.BODY, runs: rightRuns }],
              borderFillId: BORDER_FILL.NONE_CELL,
            },
          ],
        },
      ],
    },
  };
}

function convertTable(tableEl: Extract<HtmlNode, { kind: 'element' }>): HwpxBlock | null {
  const colPercentsFromColgroup: (number | null)[] = [];
  const rawRows: { el: Extract<HtmlNode, { kind: 'element' }>; inThead: boolean; inTfoot: boolean }[] = [];

  const collectRows = (nodes: HtmlNode[], inThead: boolean, inTfoot: boolean) => {
    for (const node of nodes) {
      if (node.kind !== 'element') continue;
      if (node.tag === 'colgroup') {
        for (const child of node.children) {
          if (child.kind === 'element' && child.tag === 'col') {
            colPercentsFromColgroup.push(parseWidthPercent(child.attrs.style));
          }
        }
      } else if (node.tag === 'thead') {
        collectRows(node.children, true, false);
      } else if (node.tag === 'tbody') {
        collectRows(node.children, false, false);
      } else if (node.tag === 'tfoot') {
        collectRows(node.children, false, true);
      } else if (node.tag === 'tr') {
        rawRows.push({ el: node, inThead, inTfoot });
      }
    }
  };
  collectRows(tableEl.children, false, false);

  if (rawRows.length === 0) return null;

  // First pass: measure exact grid dimensions (rowCnt x colCnt) and per-column percentage hints
  const rowCnt = rawRows.length;
  const occupied: boolean[][] = Array.from({ length: rowCnt }, () => []);
  let colCnt = colPercentsFromColgroup.length;
  const cellWidthHints = new Map<number, number>();

  const parsedRowCells = rawRows.map(({ el, inThead, inTfoot }, rowIdx) => {
    const cellEls = el.children.filter(
      (n): n is Extract<HtmlNode, { kind: 'element' }> =>
        n.kind === 'element' && (n.tag === 'th' || n.tag === 'td'),
    );

    let colCursor = 0;
    const placed: {
      cellEl: Extract<HtmlNode, { kind: 'element' }>;
      colAddr: number;
      colSpan: number;
      rowSpan: number;
    }[] = [];

    for (const cellEl of cellEls) {
      while (occupied[rowIdx][colCursor]) colCursor++;
      const colSpan = Math.max(1, parseInt(cellEl.attrs.colspan || '1', 10) || 1);
      const rawRowSpan = Math.max(1, parseInt(cellEl.attrs.rowspan || '1', 10) || 1);
      const rowSpan = Math.min(rawRowSpan, rowCnt - rowIdx);

      for (let r = rowIdx; r < rowIdx + rowSpan; r++) {
        for (let c = colCursor; c < colCursor + colSpan; c++) {
          occupied[r][c] = true;
        }
      }

      if (colSpan === 1 && !cellWidthHints.has(colCursor)) {
        const hint = parseWidthPercent(cellEl.attrs.style);
        if (hint !== null) cellWidthHints.set(colCursor, hint);
      }

      placed.push({ cellEl, colAddr: colCursor, colSpan, rowSpan });
      colCursor += colSpan;
      if (colCursor > colCnt) colCnt = colCursor;
    }

    return { rowEl: el, inThead, inTfoot, placed };
  });

  if (colCnt === 0) return null;

  // Resolve target table width (keep compact sub-tables like .basis-table proportional)
  const tableWidthPct = parseWidthPercent(tableEl.attrs.style);
  const targetTotalWidth =
    tableWidthPct !== null && tableWidthPct < 90
      ? Math.round(HWPX_BODY_WIDTH * Math.max(0.65, tableWidthPct / 100))
      : HWPX_BODY_WIDTH;

  const isRepaymentPlanTable = hasClass(tableEl, 'repayment-plan');
  const isDenseTable = colCnt >= 7;

  // Resolve column widths (give 8-col repayment-plan amount columns extra room to prevent wrapping)
  const percents: (number | null)[] = Array.from({ length: colCnt }, (_, idx) => {
    if (isRepaymentPlanTable && colCnt === 8) {
      return idx === 0 ? 6.5 : idx === 1 ? 15.5 : 13;
    }
    if (colPercentsFromColgroup.length === colCnt && colPercentsFromColgroup[idx] !== null) {
      return colPercentsFromColgroup[idx];
    }
    return cellWidthHints.get(idx) ?? null;
  });
  const columnWidths = computeColumnWidths(colCnt, percents, targetTotalWidth);

  const isCenteredTable =
    isRepaymentPlanTable ||
    hasClass(tableEl, 'basis-table') ||
    hasClass(tableEl, 'income-table');
  const hasThead = rawRows.some(r => r.inThead);
  const cellMargin = isDenseTable
    ? { left: 150, right: 150, top: 280, bottom: 280 }
    : { left: 260, right: 260, top: 300, bottom: 300 };
  const fontWidthUnit = isDenseTable && isRepaymentPlanTable ? 850 : 950;
  const visualLength = (line: string) => {
    let units = 0;
    for (const ch of line) {
      units += ch.charCodeAt(0) <= 0x7f ? 0.55 : 1;
    }
    return units;
  };

  // Build HwpxTableRow[] with safety padding for any uncovered grid slot
  const rows: HwpxTableRow[] = parsedRowCells.map(({ rowEl, inThead, inTfoot, placed }, rowIdx) => {
    const rowShaded =
      inThead ||
      hasClass(rowEl, 'header-bg') ||
      hasClass(rowEl, 'bg-gray') ||
      hasClass(rowEl, 'total-row');
    const rowBold =
      rowShaded ||
      inTfoot ||
      getStyleProp(rowEl.attrs.style, 'font-weight') === 'bold';

    const cells: HwpxCell[] = [];
    const cellStarts: number[] = [];
    const placedByCol = new Map(placed.map(p => [p.colAddr, p]));

    let c = 0;
    while (c < colCnt) {
      const item = placedByCol.get(c);
      if (item) {
        const { cellEl, colSpan, rowSpan } = item;
        // Only actual <thead> rows should carry header="1" for Hangul's repeatHeader
        const isRepeatingHeader = inThead;
        const isShadedCell =
          cellEl.tag === 'th' ||
          rowShaded ||
          hasClass(cellEl, 'header-bg') ||
          hasClass(cellEl, 'bg-gray');
        const textAlign = getStyleProp(cellEl.attrs.style, 'text-align');
        const isRight =
          hasClass(cellEl, 'text-right') ||
          hasClass(cellEl, 'amount') ||
          textAlign === 'right';
        const isLeft =
          hasClass(cellEl, 'left-align') ||
          hasClass(cellEl, 'text-left') ||
          textAlign === 'left';
        const isCenter =
          hasClass(cellEl, 'center') ||
          hasClass(cellEl, 'text-center') ||
          textAlign === 'center';

        const paraPr = isRight
          ? PARA_PR.TABLE_RIGHT
          : isLeft
            ? PARA_PR.TABLE_LEFT
            : isCenter || cellEl.tag === 'th' || isCenteredTable
              ? PARA_PR.TABLE_CENTER
              : PARA_PR.TABLE_LEFT;

        const cellBold =
          isShadedCell ||
          rowBold ||
          getStyleProp(cellEl.attrs.style, 'font-weight') === 'bold';
        const charPr = cellBold
          ? CHAR_PR.TABLE_BOLD
          : isRight
            ? isDenseTable && isRepaymentPlanTable
              ? CHAR_PR.TABLE_REMARK
              : CHAR_PR.TABLE_AMOUNT
            : CHAR_PR.TABLE_TEXT;

        const text = collectCellText(cellEl.children);
        cells.push({
          text,
          colSpan,
          rowSpan,
          isHeader: isRepeatingHeader,
          borderFillId: isShadedCell ? BORDER_FILL.TABLE_HEADER : BORDER_FILL.TABLE_CELL,
          paraPr,
          charPr,
        });
        cellStarts.push(c);
        c += colSpan;
      } else if (occupied[rowIdx][c]) {
        // Covered by a previous row's rowSpan
        c += 1;
      } else {
        // Safety pad for ragged HTML table rows
        cells.push({
          text: '',
          paraPr: PARA_PR.TABLE_LEFT,
          charPr: CHAR_PR.TABLE_TEXT,
        });
        cellStarts.push(c);
        occupied[rowIdx][c] = true;
        c += 1;
      }
    }

    const lineEstimate = cells.reduce((max, cell, idx) => {
      const spanCols = cell.colSpan ?? 1;
      const startCol = cellStarts[idx];
      let cellWidth = 0;
      for (let col = startCol; col < Math.min(colCnt, startCol + spanCols); col++) {
        cellWidth += columnWidths[col];
      }
      const usableWidth = Math.max(1800, cellWidth - cellMargin.left - cellMargin.right);
      const charsPerLine = Math.max(4, usableWidth / fontWidthUnit);
      const rawLines = (cell.text || '').split('\n');
      const wrappedLines = rawLines.reduce(
        (sum, line) => sum + Math.max(1, Math.ceil(visualLength(line) / charsPerLine)),
        0,
      );
      const perRowLines = Math.ceil(wrappedLines / (cell.rowSpan ?? 1));
      return Math.max(max, perRowLines);
    }, 1);

    return {
      height: Math.max(2000, cellMargin.top + cellMargin.bottom + lineEstimate * 1360),
      cells,
    };
  });

  const isShortTable = rows.length <= 4;

  return {
    type: 'table',
    table: {
      columnWidths,
      rows,
      repeatHeader: !isShortTable && hasThead,
      cellMargin,
      outMargin: REHAB_TABLE_OUT_MARGIN,
      treatAsChar: false,
      pageBreak: isShortTable ? 'NONE' : 'TABLE',
    },
  };
}

function htmlToHwpxBlocks(html: string): HwpxBlock[] {
  const nodes = parseHtml(html);
  const blocks: HwpxBlock[] = [];
  let pendingPageBreak = false;

  const consumePageBreak = () => {
    const value = pendingPageBreak;
    pendingPageBreak = false;
    return value;
  };

  const pushParagraph = (spec: HwpxParagraphSpec) => {
    const pageBreak = spec.pageBreak || consumePageBreak();
    blocks.push({ type: 'paragraph', paragraph: { ...spec, pageBreak } });
  };

  const emitInlineBuffer = (
    buffer: HtmlNode[],
    options: { paraPr?: number; baseCharPr?: number; boldCharPr?: number } = {},
  ) => {
    if (!buffer.length) return;
    const baseCharPr = options.baseCharPr ?? CHAR_PR.BODY;
    const boldCharPr = options.boldCharPr ?? CHAR_PR.META_BOLD;
    const paraPr = options.paraPr ?? PARA_PR.LEFT;
    const lines = collectInlineLines(buffer, baseCharPr, boldCharPr);
    for (const runs of lines) {
      pushParagraph({ paraPr, charPr: baseCharPr, runs });
    }
  };

  const resolveContainerParaPr = (el: Extract<HtmlNode, { kind: 'element' }>, inheritedParaPr: number): number => {
    const align = getStyleProp(el.attrs.style, 'text-align');
    if (align === 'right' || hasClass(el, 'header-info') || hasClass(el, 'text-right')) {
      return PARA_PR.RIGHT;
    }
    if (align === 'center' || hasClass(el, 'center') || hasClass(el, 'text-center')) {
      return PARA_PR.CENTER;
    }
    const marginLeft = getStyleProp(el.attrs.style, 'margin-left') || getStyleProp(el.attrs.style, 'padding-left');
    if (marginLeft) {
      const px = parseFloat(marginLeft);
      if (Number.isFinite(px) && px >= 20) return PARA_PR.INDENT_2;
      if (Number.isFinite(px) && px >= 8) return PARA_PR.INDENT_1;
    }
    if (hasClass(el, 'footer-note')) return PARA_PR.FOOTNOTE;
    return inheritedParaPr;
  };

  const resolveContainerCharPr = (el: Extract<HtmlNode, { kind: 'element' }>, inheritedCharPr: number): number => {
    const color = getStyleProp(el.attrs.style, 'color');
    const fontSize = getStyleProp(el.attrs.style, 'font-size');
    if (hasClass(el, 'footer-note') || color === '#666' || color === '#555' || color === '#888') {
      return CHAR_PR.FOOTNOTE;
    }
    if (fontSize && parseFloat(fontSize) <= 12) {
      return CHAR_PR.FOOTNOTE;
    }
    return inheritedCharPr;
  };

  const walk = (list: HtmlNode[], inheritedParaPr: number, inheritedCharPr: number) => {
    let inlineBuffer: HtmlNode[] = [];
    const flushInline = () => {
      emitInlineBuffer(inlineBuffer, { paraPr: inheritedParaPr, baseCharPr: inheritedCharPr });
      inlineBuffer = [];
    };

    for (const node of list) {
      if (node.kind === 'text') {
        if (node.text.trim().length > 0 || inlineBuffer.length > 0) {
          inlineBuffer.push(node);
        }
        continue;
      }

      if (hasPageBreak(node)) {
        flushInline();
        pendingPageBreak = true;
      }

      if (node.tag === 'h1') {
        flushInline();
        const text = collectCellText(node.children);
        if (text) {
          pushParagraph({ paraPr: PARA_PR.CENTER, charPr: CHAR_PR.TITLE, text });
        }
        continue;
      }

      if (hasClass(node, 'top-tables')) {
        flushInline();
        const combined = buildLiquidationComparisonBlock(node);
        if (combined) {
          if (pendingPageBreak) {
            pushParagraph({ paraPr: PARA_PR.LEFT, charPr: CHAR_PR.BODY, text: '' });
          }
          blocks.push(combined);
          continue;
        }
      }

      if (
        node.tag === 'h2' ||
        node.tag === 'h3' ||
        hasClass(node, 'section-title') ||
        hasClass(node, 'sub-title')
      ) {
        flushInline();
        const text = collectCellText(node.children);
        if (text) {
          const isMajor =
            node.tag === 'h2' ||
            (hasClass(node, 'section-title') && /^(?:\d+\.|부속서류|별표)/.test(text));
          pushParagraph({
            paraPr: isMajor ? PARA_PR.SECTION_GAP : PARA_PR.SUBSECTION_GAP,
            charPr: isMajor ? CHAR_PR.META_BOLD : CHAR_PR.TABLE_BOLD,
            text,
          });
        }
        continue;
      }

      if (node.tag === 'table') {
        flushInline();
        const tbl = convertTable(node);
        if (tbl) {
          if (pendingPageBreak) {
            pushParagraph({ paraPr: PARA_PR.LEFT, charPr: CHAR_PR.BODY, text: '' });
          }
          blocks.push(tbl);
        }
        continue;
      }

      if (BLOCK_TAGS.has(node.tag)) {
        flushInline();
        const nextParaPr = resolveContainerParaPr(node, inheritedParaPr);
        const nextCharPr = resolveContainerCharPr(node, inheritedCharPr);
        const hasBlockChild = node.children.some(
          c => c.kind === 'element' && (BLOCK_TAGS.has(c.tag) || hasPageBreak(c)),
        );
        if (hasBlockChild) {
          walk(node.children, nextParaPr, nextCharPr);
        } else {
          const fw = getStyleProp(node.attrs.style, 'font-weight');
          const text = collectCellText(node.children);
          const isScheduleHeading =
            (fw === 'bold' || Number(fw) >= 600) &&
            /^(?:제\s*\d+\s*회차|총\s*변제예정액)/.test(text);
          if (isScheduleHeading) {
            pushParagraph({
              paraPr: PARA_PR.SUBSECTION_GAP,
              charPr: CHAR_PR.TABLE_BOLD,
              text,
            });
          } else {
            emitInlineBuffer(node.children, { paraPr: nextParaPr, baseCharPr: nextCharPr });
          }
        }
        continue;
      }

      inlineBuffer.push(node);
    }

    flushInline();
  };

  walk(nodes, PARA_PR.LEFT, CHAR_PR.BODY);

  // Merge top debtor info + right-aligned date line into one neat 2-column borderless header row
  if (
    blocks.length >= 3 &&
    blocks[0].type === 'paragraph' &&
    blocks[0].paragraph.charPr === CHAR_PR.TITLE &&
    blocks[1].type === 'paragraph' &&
    blocks[2].type === 'paragraph' &&
    blocks[2].paragraph.paraPr === PARA_PR.RIGHT
  ) {
    const leftText = blocks[1].paragraph.runs?.map(r => r.text).join('') || blocks[1].paragraph.text || '';
    const rightText = blocks[2].paragraph.runs?.map(r => r.text).join('') || blocks[2].paragraph.text || '';
    if (leftText.includes('성명') && (rightText.includes('작성일') || rightText.includes('목록작성일'))) {
      const leftRuns = blocks[1].paragraph.runs ?? [{ text: leftText, charPr: CHAR_PR.BODY }];
      const rightRuns = blocks[2].paragraph.runs ?? [{ text: rightText, charPr: CHAR_PR.BODY }];
      blocks.splice(1, 2, buildMetaBarTable(leftRuns, rightRuns));
    }
  }

  // Prevent orphan table headers: if a multi-row table cannot fit its header + at least 2 data rows
  // (or an entire short table) in the remaining space of the current page, start its preceding
  // heading/table cleanly at the top of the next page.
  const estimateParagraphHeight = (p: HwpxParagraphSpec): number => {
    const text = p.runs ? p.runs.map(r => r.text).join('') : (p.text ?? '');
    const charPr = p.charPr ?? CHAR_PR.BODY;
    const fontH =
      charPr === CHAR_PR.TITLE ? 1700 :
      charPr === CHAR_PR.META || charPr === CHAR_PR.META_BOLD ? 1050 :
      charPr === CHAR_PR.TABLE_TEXT || charPr === CHAR_PR.TABLE_BOLD ? 950 :
      charPr === CHAR_PR.FOOTNOTE || charPr === CHAR_PR.TABLE_REMARK ? 850 : 1000;
    const paraPr = p.paraPr ?? PARA_PR.LEFT;
    const spacing =
      paraPr === PARA_PR.SECTION_GAP ? 950 + 250 :
      paraPr === PARA_PR.SUBSECTION_GAP ? 650 + 160 :
      paraPr === PARA_PR.CENTER ? 600 :
      paraPr === PARA_PR.INDENT_1 ? 400 : 200;
    const lineH = Math.round(fontH * 1.6);
    const charsPerLine = Math.max(20, Math.floor(HWPX_BODY_WIDTH / fontH));
    const lines = text.split('\n').reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
    return lines * lineH + spacing;
  };

  const isTableCaptionParagraph = (block: HwpxBlock | undefined): boolean => {
    if (!block || block.type !== 'paragraph') return false;
    const pr = block.paragraph.paraPr;
    if (pr === PARA_PR.SECTION_GAP || pr === PARA_PR.SUBSECTION_GAP) return true;
    const text = (block.paragraph.runs?.map(r => r.text).join('') || block.paragraph.text || '').trim();
    return text === '(단위 : 원)' || text.startsWith('기간 :');
  };

  const paginated: HwpxBlock[] = [];
  let pageCursor = 0;

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];

    if (block.type === 'paragraph') {
      if (block.paragraph.pageBreak) {
        pageCursor = 0;
      }
      pageCursor += estimateParagraphHeight(block.paragraph);
      if (pageCursor > USABLE_PAGE_HEIGHT) {
        pageCursor = pageCursor % USABLE_PAGE_HEIGHT;
      }
      paginated.push(block);
      continue;
    }

    const tbl = block.table;
    const outTop = tbl.outMargin?.top ?? 140;
    const outBottom = tbl.outMargin?.bottom ?? 140;
    const rowHeights = tbl.rows.map(r => r.height ?? 1400);
    const totalTableH = rowHeights.reduce((s, h) => s + h, 0) + outTop + outBottom;

    // Only apply orphan-header guard to bordered data tables (skip 1-row borderless meta bar)
    if (tbl.borderFillId !== BORDER_FILL.NONE_CELL && tbl.rows.length > 1) {
      let headerRowCount = 0;
      for (const row of tbl.rows) {
        if (row.cells.some(c => c.isHeader)) headerRowCount++;
        else break;
      }
      // Minimum height needed so the table never leaves an orphan header alone at page bottom:
      // all header rows + at least 2 data rows (or full table if shorter)
      const minRowsToKeepTogether =
        tbl.rows.length <= 4 ? tbl.rows.length : Math.min(tbl.rows.length, headerRowCount + 2);
      const minTableStartH =
        rowHeights.slice(0, minRowsToKeepTogether).reduce((s, h) => s + h, 0) + outTop + 1200;

      // Include immediately preceding caption/heading(s) (up to 2, e.g., "부속서류 1..." + "(단위 : 원)")
      let leadCount = 0;
      let leadHeight = 0;
      while (leadCount < 2 && paginated.length - 1 - leadCount >= 0) {
        const prev = paginated[paginated.length - 1 - leadCount];
        if (!isTableCaptionParagraph(prev)) break;
        leadHeight += estimateParagraphHeight((prev as Extract<HwpxBlock, { type: 'paragraph' }>).paragraph);
        leadCount++;
      }

      const remaining = USABLE_PAGE_HEIGHT - pageCursor;
      if (pageCursor > 0 && remaining < minTableStartH) {
        if (leadCount > 0) {
          const anchor = paginated[paginated.length - leadCount];
          if (anchor.type === 'paragraph') {
            anchor.paragraph = { ...anchor.paragraph, pageBreak: true };
          }
          pageCursor = leadHeight;
        } else {
          paginated.push({
            type: 'paragraph',
            paragraph: { paraPr: PARA_PR.LEFT, charPr: CHAR_PR.BODY, text: '', pageBreak: true },
          });
          pageCursor = 0;
        }
      }
    }

    paginated.push(block);

    // Advance page cursor across single-page or multi-page tables
    if (pageCursor + totalTableH <= USABLE_PAGE_HEIGHT) {
      pageCursor += totalTableH;
    } else {
      const headerH = tbl.rows
        .filter(r => r.cells.some(c => c.isHeader))
        .reduce((s, r) => s + (r.height ?? 1400), 0);
      const firstPageDataSpace = Math.max(0, USABLE_PAGE_HEIGHT - pageCursor - outTop);
      let remainingH = totalTableH - firstPageDataSpace;
      const perContPage = Math.max(10000, USABLE_PAGE_HEIGHT - (tbl.repeatHeader ? headerH : 0));
      while (remainingH > perContPage) {
        remainingH -= perContPage;
      }
      pageCursor = Math.min(USABLE_PAGE_HEIGHT, remainingH + (tbl.repeatHeader ? headerH : 0));
    }
  }

  if (paginated.length === 0) {
    paginated.push({ type: 'paragraph', paragraph: { paraPr: PARA_PR.LEFT, charPr: CHAR_PR.BODY, text: '' } });
  }
  return paginated;
}

export function rehabilitationHwpxFilename(
  kind: 'creditor-list' | 'repayment-plan',
  debtorName = '',
  date = new Date(),
): string {
  const prefix = kind === 'creditor-list' ? '개인회생채권자목록' : '변제계획안';
  const cleanedName = debtorName.trim().replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '');
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return cleanedName ? `${prefix}_${cleanedName}_${y}${m}${d}.hwpx` : `${prefix}_${y}${m}${d}.hwpx`;
}

export function buildRehabilitationHwpxFromHtml(
  html: string,
  options?: { title?: string },
): Uint8Array {
  const blocks = htmlToHwpxBlocks(html);
  return buildHwpxPackage(blocks, { title: options?.title || '개인회생 서류' });
}

export function downloadHwpxBlob(bytes: Uint8Array, filename: string): void {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], { type: 'application/hwp+zip' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
