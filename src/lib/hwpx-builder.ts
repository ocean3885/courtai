import { buildZip } from './zip-writer';

// A4 portrait dimensions and margins in HWPUNIT (1 mm ≈ 283.465 HWPUNIT; 1 pt = 100 HWPUNIT)
export const HWPX_PAGE_WIDTH = 59528; // 210mm
export const HWPX_PAGE_HEIGHT = 84186; // 297mm
export const HWPX_MARGIN_LEFT = 5669; // 20mm
export const HWPX_MARGIN_RIGHT = 5669; // 20mm
export const HWPX_MARGIN_TOP = 5669; // 20mm
export const HWPX_MARGIN_BOTTOM = 4252; // 15mm
export const HWPX_MARGIN_HEADER = 2834; // 10mm
export const HWPX_MARGIN_FOOTER = 2834; // 10mm
export const HWPX_BODY_WIDTH = HWPX_PAGE_WIDTH - HWPX_MARGIN_LEFT - HWPX_MARGIN_RIGHT; // 48190

export const CHAR_PR = {
  BODY: 0, // 10pt
  TITLE: 1, // 17pt title
  META: 2, // 10.5pt
  META_BOLD: 3, // 10.5pt bold
  TABLE_TEXT: 4, // 9.5pt
  TABLE_BOLD: 5, // 9.5pt bold
  TABLE_AMOUNT: 6, // 9pt
  TABLE_REMARK: 7, // 8.5pt
  FOOTNOTE: 8, // 8.5pt
  FORM_TITLE: 10, // 14pt bold
  MUTED: 9, // 8.5pt gray
} as const;

export const PARA_PR = {
  LEFT: 0,
  CENTER: 1,
  RIGHT: 2,
  TABLE_LEFT: 3,
  TABLE_CENTER: 4,
  TABLE_RIGHT: 5,
  INDENT_1: 6,
  INDENT_2: 7,
  FOOTNOTE: 8,
  SECTION_GAP: 9,
  SUBSECTION_GAP: 10,
  FOOTNOTE_CONT: 11,
  FOOTNOTE_SEP: 12,
} as const;

export const BORDER_FILL = {
  NONE_PAGE: 1,
  NONE_CELL: 2,
  TABLE_CELL: 3,
  TOP_RULE_ONLY: 4,
  TABLE_TOP_THICK: 5,
  TABLE_HEADER: 6,
} as const;

export type HwpxRun = {
  text: string;
  charPr?: number;
};

export type HwpxParagraphSpec = {
  paraPr?: number;
  charPr?: number;
  runs?: HwpxRun[];
  text?: string;
  pageBreak?: boolean;
};

export type HwpxCell = {
  text?: string;
  paragraphs?: HwpxParagraphSpec[];
  colSpan?: number;
  rowSpan?: number;
  paraPr?: number;
  charPr?: number;
  borderFillId?: number;
  vertAlign?: 'TOP' | 'CENTER' | 'BOTTOM';
  isHeader?: boolean;
};

export type HwpxTableRow = {
  cells: HwpxCell[];
  height?: number;
};

export type HwpxTableSpec = {
  columnWidths: number[];
  rows: HwpxTableRow[];
  repeatHeader?: boolean;
  borderFillId?: number;
  cellMargin?: { left: number; right: number; top: number; bottom: number };
  outMargin?: { left: number; right: number; top: number; bottom: number };
  treatAsChar?: boolean;
  pageBreak?: 'CELL' | 'TABLE' | 'NONE';
  paraPr?: number;
  pageBreakBefore?: boolean;
};

export type HwpxPageMargins = {
  top?: number;
  bottom?: number;
  header?: number;
  footer?: number;
  left?: number;
  right?: number;
};

export type HwpxBlock =
  | { type: 'paragraph'; paragraph: HwpxParagraphSpec }
  | { type: 'table'; table: HwpxTableSpec };

export function sanitizeXmlText(value: string): string {
  // Strip XML 1.0 illegal control characters while keeping \t, \n, \r.
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

export function escapeXml(value: string): string {
  return sanitizeXmlText(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function paragraphLinesToXml(
  spec: HwpxParagraphSpec,
  defaultParaPr: number,
  defaultCharPr: number,
  secPrXml = '',
): string {
  const paraPr = spec.paraPr ?? defaultParaPr;
  const baseCharPr = spec.charPr ?? defaultCharPr;
  const firstPageBreak = spec.pageBreak ? '1' : '0';
  if (spec.runs && spec.runs.length > 0) {
    const runsXml = spec.runs
      .map((run, idx) => {
        const prefix = idx === 0 ? secPrXml : '';
        return `<hp:run charPrIDRef="${run.charPr ?? baseCharPr}">${prefix}<hp:t>${escapeXml(run.text)}</hp:t></hp:run>`;
      })
      .join('');
    return `<hp:p id="0" paraPrIDRef="${paraPr}" styleIDRef="0" pageBreak="${firstPageBreak}" columnBreak="0" merged="0">${runsXml}</hp:p>`;
  }

  const lines = (spec.text ?? '').split('\n');
  return lines
    .map((line, idx) => {
      const prefix = idx === 0 ? secPrXml : '';
      const pb = idx === 0 ? firstPageBreak : '0';
      return `<hp:p id="0" paraPrIDRef="${paraPr}" styleIDRef="0" pageBreak="${pb}" columnBreak="0" merged="0"><hp:run charPrIDRef="${baseCharPr}">${prefix}<hp:t>${escapeXml(line)}</hp:t></hp:run></hp:p>`;
    })
    .join('');
}

export function buildHwpxTableXml(table: HwpxTableSpec, tableId: number): string {
  const colCnt = table.columnWidths.length;
  const rowCnt = table.rows.length;
  if (colCnt === 0 || rowCnt === 0) {
    throw Error('HWPX table must have at least one row and one column.');
  }

  const totalWidth = table.columnWidths.reduce((sum, w) => sum + w, 0);
  const occupied: boolean[][] = Array.from({ length: rowCnt }, () => Array(colCnt).fill(false));
  const defaultBorderFill = table.borderFillId ?? BORDER_FILL.TABLE_CELL;
  const margin = table.cellMargin ?? { left: 170, right: 170, top: 113, bottom: 113 };

  let totalHeight = 0;
  const rowsXml = table.rows
    .map((row, rowAddr) => {
      const rowHeight = row.height ?? 1400;
      totalHeight += rowHeight;
      let colCursor = 0;

      const cellsXml = row.cells
        .map(cell => {
          while (colCursor < colCnt && occupied[rowAddr][colCursor]) {
            colCursor++;
          }
          if (colCursor >= colCnt) {
            throw Error(`HWPX table row ${rowAddr} exceeds column count ${colCnt}.`);
          }

          const colAddr = colCursor;
          const colSpan = cell.colSpan ?? 1;
          const rowSpan = cell.rowSpan ?? 1;
          if (colSpan < 1 || rowSpan < 1 || colAddr + colSpan > colCnt || rowAddr + rowSpan > rowCnt) {
            throw Error(
              `HWPX table span out of bounds at (${rowAddr}, ${colAddr}) span (${rowSpan}x${colSpan}) for ${rowCnt}x${colCnt}.`,
            );
          }

          for (let r = rowAddr; r < rowAddr + rowSpan; r++) {
            for (let c = colAddr; c < colAddr + colSpan; c++) {
              if (occupied[r][c]) {
                throw Error(`HWPX table overlapping cell at (${r}, ${c}).`);
              }
              occupied[r][c] = true;
            }
          }

          let cellWidth = 0;
          for (let c = colAddr; c < colAddr + colSpan; c++) {
            cellWidth += table.columnWidths[c];
          }
          let cellHeight = 0;
          for (let r = rowAddr; r < rowAddr + rowSpan; r++) {
            cellHeight += table.rows[r].height ?? 1400;
          }

          const paragraphs: HwpxParagraphSpec[] =
            cell.paragraphs && cell.paragraphs.length > 0
              ? cell.paragraphs
              : [{ text: cell.text ?? '', paraPr: cell.paraPr ?? PARA_PR.TABLE_LEFT, charPr: cell.charPr ?? CHAR_PR.TABLE_TEXT }];
          const innerXml = paragraphs
            .map(p => paragraphLinesToXml(p, cell.paraPr ?? PARA_PR.TABLE_LEFT, cell.charPr ?? CHAR_PR.TABLE_TEXT))
            .join('');

          colCursor += colSpan;

          return `<hp:tc name="" header="${cell.isHeader ? 1 : 0}" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="${cell.borderFillId ?? defaultBorderFill}">` +
            `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="${cell.vertAlign ?? 'CENTER'}" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${innerXml}</hp:subList>` +
            `<hp:cellAddr colAddr="${colAddr}" rowAddr="${rowAddr}"/>` +
            `<hp:cellSpan colSpan="${colSpan}" rowSpan="${rowSpan}"/>` +
            `<hp:cellSz width="${cellWidth}" height="${cellHeight}"/>` +
            `<hp:cellMargin left="${margin.left}" right="${margin.right}" top="${margin.top}" bottom="${margin.bottom}"/>` +
            `</hp:tc>`;
        })
        .join('');

      return `<hp:tr>${cellsXml}</hp:tr>`;
    })
    .join('');

  for (let r = 0; r < rowCnt; r++) {
    for (let c = 0; c < colCnt; c++) {
      if (!occupied[r][c]) {
        throw Error(`HWPX table cell missing at (${r}, ${c}).`);
      }
    }
  }

  const treatAsChar = table.treatAsChar ?? rowCnt <= 1;
  const tablePageBreak = table.pageBreak ?? 'CELL';
  const outMargin = table.outMargin ?? { left: 0, right: 0, top: 140, bottom: 140 };
  const hostParaPr = table.paraPr ?? PARA_PR.LEFT;
  const zOrder = Math.max(0, tableId - 1001);

  return `<hp:p id="0" paraPrIDRef="${hostParaPr}" styleIDRef="0" pageBreak="${table.pageBreakBefore ? 1 : 0}" columnBreak="0" merged="0">` +
    `<hp:run charPrIDRef="${CHAR_PR.BODY}">` +
    `<hp:tbl id="${tableId}" zOrder="${zOrder}" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="${tablePageBreak}" repeatHeader="${table.repeatHeader ? 1 : 0}" rowCnt="${rowCnt}" colCnt="${colCnt}" cellSpacing="0" borderFillIDRef="${defaultBorderFill}" noAdjust="0">` +
    `<hp:sz width="${totalWidth}" widthRelTo="ABSOLUTE" height="${totalHeight}" heightRelTo="ABSOLUTE" protect="0"/>` +
    `<hp:pos treatAsChar="${treatAsChar ? 1 : 0}" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="${treatAsChar ? 0 : 1}" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>` +
    `<hp:outMargin left="${outMargin.left}" right="${outMargin.right}" top="${outMargin.top}" bottom="${outMargin.bottom}"/>` +
    `<hp:inMargin left="${margin.left}" right="${margin.right}" top="${margin.top}" bottom="${margin.bottom}"/>` +
    rowsXml +
    `</hp:tbl>` +
    `<hp:t/>` +
    `</hp:run></hp:p>`;
}

function buildHeaderXml(): string {
  const fontLangs = ['HANGUL', 'LATIN', 'HANJA', 'JAPANESE', 'OTHER', 'SYMBOL', 'USER'];
  const fontfacesXml = fontLangs
    .map(
      lang =>
        `<hh:fontface lang="${lang}" fontCnt="2">` +
        `<hh:font id="0" face="함초롬바탕" type="TTF" isEmbedded="0"/>` +
        `<hh:font id="1" face="함초롬돋움" type="TTF" isEmbedded="0"/>` +
        `</hh:fontface>`,
    )
    .join('');

  const borderFillsXml = `
    <hh:borderFills itemCnt="6">
      <hh:borderFill id="1" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="NONE" width="0.1 mm" color="#000000"/><hh:rightBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:topBorder type="NONE" width="0.1 mm" color="#000000"/><hh:bottomBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>
      </hh:borderFill>
      <hh:borderFill id="2" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="NONE" width="0.1 mm" color="#000000"/><hh:rightBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:topBorder type="NONE" width="0.1 mm" color="#000000"/><hh:bottomBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>
      </hh:borderFill>
      <hh:borderFill id="3" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="SOLID" width="0.12 mm" color="#000000"/><hh:rightBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hh:topBorder type="SOLID" width="0.12 mm" color="#000000"/><hh:bottomBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>
      </hh:borderFill>
      <hh:borderFill id="4" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="NONE" width="0.1 mm" color="#000000"/><hh:rightBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:topBorder type="SOLID" width="0.12 mm" color="#000000"/><hh:bottomBorder type="NONE" width="0.1 mm" color="#000000"/>
        <hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>
      </hh:borderFill>
      <hh:borderFill id="5" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="SOLID" width="0.12 mm" color="#000000"/><hh:rightBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hh:topBorder type="SOLID" width="0.4 mm" color="#000000"/><hh:bottomBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>
      </hh:borderFill>
      <hh:borderFill id="6" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">
        <hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>
        <hh:leftBorder type="SOLID" width="0.12 mm" color="#000000"/><hh:rightBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hh:topBorder type="SOLID" width="0.12 mm" color="#000000"/><hh:bottomBorder type="SOLID" width="0.12 mm" color="#000000"/>
        <hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>
        <hc:fillBrush>
          <hc:winBrush faceColor="#F2F2F2" hatchColor="#999999" alpha="0"/>
        </hc:fillBrush>
      </hh:borderFill>
    </hh:borderFills>`.trim();

  const charProp = (id: number, height: number, opts?: { bold?: boolean; color?: string; spacing?: number }) => {
    const spacing = opts?.spacing ?? 0;
    return `<hh:charPr id="${id}" height="${height}" textColor="${opts?.color ?? '#000000'}" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">` +
      `<hh:fontRef hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>` +
      `<hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>` +
      `<hh:spacing hangul="${spacing}" latin="${spacing}" hanja="${spacing}" japanese="${spacing}" other="${spacing}" symbol="${spacing}" user="${spacing}"/>` +
      `<hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>` +
      `<hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>` +
      (opts?.bold ? `<hh:bold/>` : '') +
      `<hh:underline type="NONE" shape="SOLID" color="#000000"/>` +
      `<hh:strikeout shape="NONE" color="#000000"/>` +
      `<hh:outline type="NONE"/>` +
      `<hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>` +
      `</hh:charPr>`;
  };

  const charPropsXml = `
    <hh:charProperties itemCnt="11">
      ${charProp(CHAR_PR.BODY, 1000)}
      ${charProp(CHAR_PR.TITLE, 1700, { spacing: 5 })}
      ${charProp(CHAR_PR.META, 1050)}
      ${charProp(CHAR_PR.META_BOLD, 1050, { bold: true })}
      ${charProp(CHAR_PR.TABLE_TEXT, 950)}
      ${charProp(CHAR_PR.TABLE_BOLD, 950, { bold: true })}
      ${charProp(CHAR_PR.TABLE_AMOUNT, 900)}
      ${charProp(CHAR_PR.TABLE_REMARK, 850)}
      ${charProp(CHAR_PR.FOOTNOTE, 850)}
      ${charProp(CHAR_PR.MUTED, 850, { color: '#555555' })}
      ${charProp(CHAR_PR.FORM_TITLE, 1400, { bold: true })}
    </hh:charProperties>`.trim();

  const paraProp = (
    id: number,
    align: 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFY',
    lineSpacing: number,
    opts?: { indent?: number; left?: number; prev?: number; next?: number; keepWithNext?: boolean },
  ) =>
    `<hh:paraPr id="${id}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0">` +
    `<hh:align horizontal="${align}" vertical="BASELINE"/>` +
    `<hh:heading type="NONE" idRef="0" level="0"/>` +
    `<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="0" keepWithNext="${opts?.keepWithNext ? 1 : 0}" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>` +
    `<hh:autoSpacing eAsianEng="0" eAsianNum="0"/>` +
    `<hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">` +
    `<hh:margin><hc:intent value="${opts?.indent ?? 0}" unit="HWPUNIT"/><hc:left value="${opts?.left ?? 0}" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/><hc:prev value="${opts?.prev ?? 0}" unit="HWPUNIT"/><hc:next value="${opts?.next ?? 0}" unit="HWPUNIT"/></hh:margin>` +
    `<hh:lineSpacing type="PERCENT" value="${lineSpacing}" unit="HWPUNIT"/>` +
    `</hp:case><hp:default>` +
    `<hh:margin><hc:intent value="${opts?.indent ?? 0}" unit="HWPUNIT"/><hc:left value="${opts?.left ?? 0}" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/><hc:prev value="${opts?.prev ?? 0}" unit="HWPUNIT"/><hc:next value="${opts?.next ?? 0}" unit="HWPUNIT"/></hh:margin>` +
    `<hh:lineSpacing type="PERCENT" value="${lineSpacing}" unit="HWPUNIT"/>` +
    `</hp:default></hp:switch>` +
    `<hh:border borderFillIDRef="2" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/>` +
    `</hh:paraPr>`;

  const paraPropsXml = `
    <hh:paraProperties itemCnt="13">
      ${paraProp(PARA_PR.LEFT, 'LEFT', 160, { next: 200 })}
      ${paraProp(PARA_PR.CENTER, 'CENTER', 160, { next: 600 })}
      ${paraProp(PARA_PR.RIGHT, 'RIGHT', 160)}
      ${paraProp(PARA_PR.TABLE_LEFT, 'LEFT', 135)}
      ${paraProp(PARA_PR.TABLE_CENTER, 'CENTER', 135)}
      ${paraProp(PARA_PR.TABLE_RIGHT, 'RIGHT', 135)}
      ${paraProp(PARA_PR.INDENT_1, 'LEFT', 155, { left: 1200, prev: 300, next: 100 })}
      ${paraProp(PARA_PR.INDENT_2, 'LEFT', 150, { left: 2200, next: 150 })}
      ${paraProp(PARA_PR.FOOTNOTE, 'LEFT', 140, { left: 1000, indent: -1000, next: 120 })}
      ${paraProp(PARA_PR.SECTION_GAP, 'LEFT', 160, { prev: 950, next: 250, keepWithNext: true })}
      ${paraProp(PARA_PR.SUBSECTION_GAP, 'LEFT', 150, { prev: 650, next: 160, keepWithNext: true })}
      ${paraProp(PARA_PR.FOOTNOTE_CONT, 'LEFT', 140, { left: 1000, indent: 0, next: 120 })}
      ${paraProp(PARA_PR.FOOTNOTE_SEP, 'LEFT', 100, { prev: 160, next: 60, keepWithNext: true })}
    </hh:paraProperties>`.trim();

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<hh:head xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0" version="1.5" secCnt="1">
  <hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/>
  <hh:refList>
    <hh:fontfaces itemCnt="7">${fontfacesXml}</hh:fontfaces>
    ${borderFillsXml}
    ${charPropsXml}
    <hh:tabProperties itemCnt="1">
      <hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/>
    </hh:tabProperties>
    <hh:numberings itemCnt="1">
      <hh:numbering id="1" start="0">${Array.from({ length: 10 }, (_, index) => {
        const level = index + 1;
        return `<hh:paraHead start="1" level="${level}" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="DIGIT" charPrIDRef="4294967295" checkable="0">^${level}.</hh:paraHead>`;
      }).join('')}</hh:numbering>
    </hh:numberings>
    <hh:bullets itemCnt="0"/>
    ${paraPropsXml}
    <hh:styles itemCnt="1">
      <hh:style id="0" type="PARA" name="바탕글" engName="Normal" paraPrIDRef="0" charPrIDRef="0" nextStyleIDRef="0" langID="1042" lockForm="0"/>
    </hh:styles>
  </hh:refList>
  <hh:compatibleDocument targetProgram="HWP201X">
    <hh:layoutCompatibility/>
  </hh:compatibleDocument>
  <hh:docOption>
    <hh:linkinfo path="" pageInherit="0" footnoteInherit="0"/>
  </hh:docOption>
  <hh:trackchageConfig flags="56"/>
</hh:head>`;
}

function buildSectionXml(blocks: HwpxBlock[], margins?: HwpxPageMargins, pageNumbers = false): string {
  const mHeader = margins?.header ?? HWPX_MARGIN_HEADER;
  const mFooter = margins?.footer ?? HWPX_MARGIN_FOOTER;
  const mLeft = margins?.left ?? HWPX_MARGIN_LEFT;
  const mRight = margins?.right ?? HWPX_MARGIN_RIGHT;
  const mTop = margins?.top ?? HWPX_MARGIN_TOP;
  const mBottom = margins?.bottom ?? HWPX_MARGIN_BOTTOM;
  const secPrXml =
    `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">` +
    `<hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/>` +
    `<hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>` +
    `<hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/>` +
    `<hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/>` +
    `<hp:pagePr landscape="WIDELY" width="${HWPX_PAGE_WIDTH}" height="${HWPX_PAGE_HEIGHT}" gutterType="LEFT_ONLY">` +
    `<hp:margin header="${mHeader}" footer="${mFooter}" gutter="0" left="${mLeft}" right="${mRight}" top="${mTop}" bottom="${mBottom}"/>` +
    `</hp:pagePr>` +
    `<hp:footNotePr>` +
    `<hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/>` +
    `<hp:noteLine length="-1" type="SOLID" width="0.12 mm" color="#000000"/>` +
    `<hp:noteSpacing betweenNotes="283" belowLine="567" aboveLine="850"/>` +
    `<hp:numbering type="CONTINUOUS" newNum="1"/>` +
    `<hp:placement place="EACH_COLUMN" beneathText="0"/>` +
    `</hp:footNotePr>` +
    `<hp:endNotePr>` +
    `<hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/>` +
    `<hp:noteLine length="14692344" type="SOLID" width="0.12 mm" color="#000000"/>` +
    `<hp:noteSpacing betweenNotes="0" belowLine="567" aboveLine="850"/>` +
    `<hp:numbering type="CONTINUOUS" newNum="1"/>` +
    `<hp:placement place="END_OF_DOCUMENT" beneathText="0"/>` +
    `</hp:endNotePr>` +
    `<hp:pageBorderFill type="BOTH" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER">` +
    `<hp:offset left="1417" right="1417" top="1417" bottom="1417"/>` +
    `</hp:pageBorderFill>` +
    `<hp:pageBorderFill type="EVEN" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER">` +
    `<hp:offset left="1417" right="1417" top="1417" bottom="1417"/>` +
    `</hp:pageBorderFill>` +
    `<hp:pageBorderFill type="ODD" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER">` +
    `<hp:offset left="1417" right="1417" top="1417" bottom="1417"/>` +
    `</hp:pageBorderFill>` +
    `</hp:secPr>` +
    `<hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>` +
    (pageNumbers ? `<hp:ctrl><hp:pageNum pos="BOTTOM_CENTER" formatType="DIGIT" sideChar="-"/></hp:ctrl>` : '');

  const parts: string[] = [];
  let secPrAttached = false;
  let nextTableId = 1000;

  if (blocks.length === 0 || blocks[0].type !== 'paragraph') {
    parts.push(paragraphLinesToXml({ text: '', paraPr: PARA_PR.LEFT, charPr: CHAR_PR.BODY }, PARA_PR.LEFT, CHAR_PR.BODY, secPrXml));
    secPrAttached = true;
  }

  for (const block of blocks) {
    if (block.type === 'paragraph') {
      const prefix = secPrAttached ? '' : secPrXml;
      secPrAttached = true;
      parts.push(paragraphLinesToXml(block.paragraph, PARA_PR.LEFT, CHAR_PR.BODY, prefix));
    } else {
      nextTableId += 1;
      parts.push(buildHwpxTableXml(block.table, nextTableId));
    }
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0">
  ${parts.join('')}
</hs:sec>`;
}

function extractPreviewText(blocks: HwpxBlock[]): string {
  const lines: string[] = [];
  for (const block of blocks) {
    if (block.type === 'paragraph') {
      const text = block.paragraph.runs
        ? block.paragraph.runs.map(r => r.text).join('')
        : block.paragraph.text ?? '';
      if (text.trim()) lines.push(text.trim());
    } else {
      for (const row of block.table.rows) {
        const rowTexts = row.cells
          .map(cell => {
            if (cell.paragraphs?.length) {
              return cell.paragraphs
                .map(p => (p.runs ? p.runs.map(r => r.text).join('') : p.text ?? ''))
                .join(' ');
            }
            return cell.text ?? '';
          })
          .map(s => s.replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        if (rowTexts.length) lines.push(rowTexts.join(' | '));
      }
    }
  }
  return sanitizeXmlText(lines.join('\n')).slice(0, 4000);
}

export function buildHwpxPackage(
  blocks: HwpxBlock[],
  options?: { title?: string; margins?: HwpxPageMargins; pageNumbers?: boolean },
): Uint8Array {
  const title = escapeXml(options?.title ?? '문서');
  // Hancom requires the literal spelling "tagetApplication" in version.xml.
  const versionXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" tagetApplication="WORDPROCESSOR" major="5" minor="1" micro="0" buildNumber="0" os="1" xmlVersion="1.5" application="Hancom Office Hangul" appVersion="12, 0, 0, 0"/>`;

  const containerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf">
  <ocf:rootfiles>
    <ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/>
  </ocf:rootfiles>
</ocf:container>`;

  const manifestXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>`;

  const contentHpf = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<opf:package xmlns:opf="http://www.idpf.org/2007/opf/" version="" unique-identifier="" id="">
  <opf:metadata>
    <opf:title>${title}</opf:title>
    <opf:language>ko</opf:language>
  </opf:metadata>
  <opf:manifest>
    <opf:item id="header" href="Contents/header.xml" media-type="application/xml"/>
    <opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/>
    <opf:item id="preview" href="Preview/PrvText.txt" media-type="text/plain"/>
  </opf:manifest>
  <opf:spine>
    <opf:itemref idref="header" linear="yes"/>
    <opf:itemref idref="section0" linear="yes"/>
  </opf:spine>
</opf:package>`;

  return buildZip([
    { name: 'mimetype', data: 'application/hwp+zip' },
    { name: 'version.xml', data: versionXml },
    { name: 'META-INF/container.xml', data: containerXml },
    { name: 'META-INF/manifest.xml', data: manifestXml },
    { name: 'Contents/content.hpf', data: contentHpf },
    { name: 'Contents/header.xml', data: buildHeaderXml() },
    { name: 'Contents/section0.xml', data: buildSectionXml(blocks, options?.margins, options?.pageNumbers) },
    { name: 'Preview/PrvText.txt', data: extractPreviewText(blocks) },
  ]);
}
