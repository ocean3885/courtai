import type { AuctionCaseV2 } from '@/lib/auction-distribution-v2';
import { formatPercent } from '@/lib/auction-distribution';
import { distributionEntries } from './distributionEntries';
import type { AuctionReview, PoolReview } from '@/lib/auction/review';
import { buildHwpxPackage, CHAR_PR, PARA_PR, HWPX_BODY_WIDTH, type HwpxBlock, type HwpxTableSpec, type HwpxCell, type HwpxTableRow } from '@/lib/hwpx-builder';

export type DistributionSheetMode = 'unified' | 'perPool';

export const fundLabels = ['지연이자 및 절차비용', '전경매보증금', '매각대금이자', '항고보증금'];
const amount = (n: bigint) => n.toLocaleString('ko-KR');
const money = (s?: string) => s && /^\d{1,16}$/.test(s) ? BigInt(s) : 0n;
export const fundDifference = (data: AuctionCaseV2) =>
  money(data.otherProceeds) - (data.fundDetails ?? []).reduce((sum, v) => sum + money(v), 0n);

const center = (text: string, colSpan = 1, rowSpan = 1): HwpxCell =>
  ({ text, colSpan, rowSpan, paraPr: PARA_PR.TABLE_CENTER });
const fundCell = (n: bigint): HwpxCell => ({
  text: '　　금' + amount(n).padStart(28), colSpan: 3, paraPr: PARA_PR.TABLE_LEFT,
});
const depositBlank = '　 년 금제　　 호\n(　　 .　　 .　　 .)';
const formDate = (value: string) => value ? value.split('-').map(Number).join('. ') + '.' : '년　　 월　　 일';
const line = (height: number, ...cells: HwpxCell[]): HwpxTableRow & { height: number } => ({ height, cells });
const units = (s: string) => Array.from(s).reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 1 : 2), 0);
function wrap(text: string, width: number) {
  return text.replace(/\r\n?/g, '\n').split('\n').flatMap(l => {
    const lines = [''];
    for (const ch of l) {
      if (units(lines[lines.length - 1] + ch) > width) lines.push('');
      lines[lines.length - 1] += ch;
    }
    return lines;
  });
}

const FIXED_ROW_LABELS = new Set([
  '채 권 자',
  '이 유',
  '공 탁 번 호\n(공 탁 일)',
  '실제 배당할 금액\n(① − ②)',
  '매각부동산',
  '매각목록',
]);

function shrinkRows(rows: HwpxTableRow[], excess: number, floor: number): number {
  if (excess <= 0 || !rows.length) return excess;
  let remaining = excess;
  for (let pass = 0; pass < 3 && remaining > 0; pass++) {
    const adjustable = rows.filter(r => r.height !== undefined && r.height > floor);
    if (!adjustable.length) break;
    const step = Math.ceil(remaining / adjustable.length);
    for (const r of adjustable) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, step, (r.height ?? 0) - floor);
      r.height = (r.height ?? 0) - take;
      remaining -= take;
    }
  }
  return remaining;
}

function clampTableHeight(rows: HwpxTableRow[], maxHeight: number) {
  const total = rows.reduce((sum, r) => sum + (r.height ?? 0), 0);
  let excess = total - maxHeight;
  if (excess <= 0) return;

  // 1) 서명 행 우선 축소 (바닥 5200)
  const signRows = rows.filter(
    r => r.cells.length === 1 && r.cells[0].colSpan === 5 && r.cells[0].text?.includes('사법보좌관'),
  );
  excess = shrinkRows(signRows, excess, 5200);
  if (excess <= 0) return;

  // 2) 단일 줄 데이터 행 균등 축소 (바닥 1350)
  const dataRows = rows.filter(r => {
    if (r.height === undefined || r.height <= 1350) return false;
    if (r.cells[0]?.colSpan === 5) return false;
    if (r.cells.length === 1 && !r.cells[0].text) return false;
    if (FIXED_ROW_LABELS.has(r.cells[0]?.text ?? '')) return false;
    if (r.cells.some(c => c.text?.includes('지연이자 및\n절차비용'))) return false;
    return true;
  });
  excess = shrinkRows(dataRows, excess, 1350);
  if (excess <= 0) return;

  // 3) 예비 축소: 채권자명 -> 공탁번호 -> 상단 제목 행
  excess = shrinkRows(rows.filter(r => r.cells[0]?.text === '채 권 자'), excess, 2200);
  excess = shrinkRows(rows.filter(r => r.cells[0]?.text === '공 탁 번 호\n(공 탁 일)'), excess, 2800);
  shrinkRows(
    rows.filter(r => r.cells[0]?.colSpan === 5 && Boolean(r.cells[0]?.paragraphs?.length)),
    excess,
    6800,
  );
}

function footnoteHeightBudget(footnotes: readonly string[]) {
  const footnoteLines = footnotes.reduce((sum, note, idx) => sum + wrap(`${idx + 1}) ${note}`, 96).length, 0);
  return (1 + footnoteLines) * 1300 + footnotes.length * 150;
}

function clampForFootnotes(rows: HwpxTableRow[], footnotes: readonly string[]) {
  clampTableHeight(rows, Math.max(52000, 64000 - footnoteHeightBudget(footnotes)));
}

export type SheetTablePage = {
  table: HwpxTableSpec;
  footnotes?: string[];
  isContinuation?: boolean;
  hasSignature?: boolean;
};
export type SheetPage = SheetTablePage | { title: string; reference: string; lines: string[] };

export function isSupplementPage(page: SheetPage): boolean {
  return !('table' in page) && page.title.startsWith('배당표 보충 명세');
}

export function sheetPageNumbers(pages: readonly SheetPage[]): { total: number; labels: Array<string | undefined> } {
  const total = pages.filter((p) => !isSupplementPage(p)).length;
  let seq = 0;
  const labels = pages.map((p) => {
    if (isSupplementPage(p)) return undefined;
    seq += 1;
    return `${total}-${seq}`;
  });
  return { total, labels };
}

const substituteFootnoteText =
  '국세기본법 제35조 제7항 및 지방세기본법 제71조에 의하여 확정일자보다 법정기일이 늦은 당해세를 임차인에게 배당함';

function appendAnnex(pages: SheetPage[], title: string, reference: string, content: string) {
  const lines = wrap(content, 72);
  for (let i = 0; i < lines.length; i += 32) {
    pages.push({ title: title + (i ? ' (계속)' : ''), reference, lines: lines.slice(i, i + 32) });
  }
}

type SheetColumn = { cells: string[]; isDeposit: boolean };

function insertPoolLabel(reason: string, poolLabel: string) {
  const idx = reason.indexOf('(');
  if (idx >= 0) {
    const rest = reason.slice(idx + 1);
    const firstLine = rest.split('\n', 1)[0].replace(/\)$/, '');
    const sep = units(poolLabel + ', ' + firstLine) > 22 ? ',\n' : ', ';
    return reason.slice(0, idx + 1) + poolLabel + sep + rest;
  }
  return poolLabel + '\n' + reason;
}

function buildBandRows(sliceCols: SheetColumn[], compact: boolean) {
  const maxReasonLines = Math.max(1, ...sliceCols.map(col => col.cells[6].split('\n').length));
  const nameHeight = compact ? 2400 : 3000;
  const regularHeight = compact ? 1850 : 2200;
  const reasonHeight = compact
    ? (maxReasonLines >= 5 ? 4400 : maxReasonLines >= 4 ? 3900 : 3500)
    : (maxReasonLines >= 5 ? 5400 : maxReasonLines >= 4 ? 4600 : 3900);
  const depositHeight = compact ? 2900 : 3600;

  const band = (index: number, label: string, height = regularHeight, numeric = false) => line(height,
    ...(index === 1 ? [center('채권\n금액', 1, 4)] : []),
    center(label, index >= 1 && index <= 4 ? 1 : 2),
    ...[0, 1, 2].map(i => {
      const column = sliceCols[i];
      const text = column?.cells[index] || (index === 11 && column ? depositBlank : '');
      const charPr = index === 8 && column?.isDeposit
        ? CHAR_PR.META_BOLD
        : numeric ? (text.length > 17 ? CHAR_PR.TABLE_REMARK : CHAR_PR.META)
          : index === 0 || index === 5 || index === 10 ? CHAR_PR.TABLE_TEXT : CHAR_PR.TABLE_REMARK;
      return {
        text,
        charPr,
        paraPr: numeric ? PARA_PR.TABLE_RIGHT : PARA_PR.TABLE_CENTER,
      };
    }));

  return [
    band(0, '채 권 자', nameHeight),
    band(1, '원 금', regularHeight, true),
    band(2, '이 자', regularHeight, true),
    band(3, '비 용', regularHeight, true),
    band(4, '계', regularHeight, true),
    band(5, '배 당 순 위'),
    band(6, '이 유', reasonHeight),
    band(7, '채 권 최 고 액', regularHeight, true),
    band(8, '배 당 액', regularHeight, true),
    band(9, '잔 여 액', regularHeight, true),
    band(10, '배 당 비 율'),
    band(11, '공 탁 번 호\n(공 탁 일)', depositHeight),
  ];
}

function makeShortener(notes: string[]) {
  return (label: string, text: string, max: number, target = notes) => {
    const oneLine = text.replace(/\s+/g, ' ').trim();
    if (units(oneLine) <= max) return oneLine;
    target.push(label + ' · ' + oneLine);
    return wrap(oneLine, max - 9)[0] + '… (별지)';
  };
}

function formatColumn(
  short: ReturnType<typeof makeShortener>,
  key: string,
  name: string,
  parts: readonly bigint[] | undefined,
  reported: bigint | undefined,
  claim: bigint,
  priority: number,
  reason: string,
  maximum: bigint,
  paid: bigint,
  balance: bigint,
  percent: string,
  isDeposit: boolean,
  notes: string[],
  isSurplus = false,
): SheetColumn {
  if (!isSurplus && !parts) {
    notes.push(key + ' · ' + name + '의 원금·이자·비용 구분은 확인이 필요합니다.' + (reported === undefined ? ' 계에는 배당기준액을 표시했습니다.' : ''));
  }
  const lines = wrap(reason, 24);
  const overflow = lines.length > 6;
  if (overflow) notes.push(key + ' · ' + name + ' 배당이유 · ' + reason.replaceAll('\n', ' '));
  const printedReason = overflow ? lines[0] + '\n(상세 이유 별지)' : lines.join('\n');
  if (!isSurplus && reported !== undefined && reported !== claim && maximum !== claim) {
    notes.push(key + ' · ' + name + '의 배당기준액은 ' + amount(claim) + '원입니다.');
  }
  return {
    isDeposit,
    cells: [
      short(key + (isSurplus ? '' : ' 채권자'), name, 34),
      ...[0, 1, 2].map(i => isSurplus ? (i === 0 ? amount(paid) : '0') : parts ? amount(parts[i]) : '—'),
      amount(isSurplus ? paid : reported ?? claim),
      String(priority),
      printedReason,
      isSurplus ? '0' : amount(maximum),
      amount(paid),
      amount(balance),
      percent,
      '',
    ],
  };
}

function renderTablePages(params: {
  data: AuctionCaseV2;
  proceeds: bigint;
  cost: bigint;
  available: bigint;
  columns: SheetColumn[];
  poolLabel?: string;
  pageBreakFirst: boolean;
  headerNotes: string[];
  notes: string[];
  short: ReturnType<typeof makeShortener>;
}) {
  const { data, proceeds, cost, available, columns, poolLabel, pageBreakFirst, headerNotes, short } = params;
  const other = fundDifference(data);
  if (other < 0n) throw Error('기타 배당재원 명세가 합계를 초과합니다.');
  const tables: SheetTablePage[] = [];

  const reference = short('사건번호', data.caseNumber, 46, headerNotes);
  const division = short('담당계', data.auctionDivision ?? '', 18, headerNotes);
  const court = short('법원', data.court, 36, headerNotes) || '법원 __________________';
  const type = data.auctionType === 'security' ? '부동산임의경매' : data.auctionType === 'compulsory' ? '부동산강제경매' :
    data.auctionType === 'formal' ? '청산을 위한 형식적 경매' : '부동산경매';
  const heading = data.court.trim() && units(court) <= 20 ? Array.from(court.replace(/\s/g, '')).join('　') : court;
  const divisionText = division && (division.startsWith('(') ? division : '(' + division + ')');
  const caseLine = ['사　　 건　　　　', reference, type, divisionText].filter(Boolean).join('   ');
  const propText = data.propertyLabel.trim();
  const inlineProperty = !poolLabel && !!propText && !propText.includes('\n') && units(propText) <= 64;
  const propertyRowLabel = data.auctionType === 'formal' ? '매각목록' : '매각부동산';
  const propertyCellText = poolLabel || (inlineProperty ? propText : propText ? '별지 기재와 같음' : '');

  const labels = [3600, 10100];
  const space = HWPX_BODY_WIDTH - labels[0] - labels[1];
  const width = Math.floor(space / 3);
  const columnWidths = [...labels, width, width, space - 2 * width];
  const signatureText = formDate(data.distributionDate) + '\n\n사법보좌관　　　　　　　　';
  const funds = (label: string, n: bigint, height = 2150) => line(height, center(label, 2), fundCell(n));
  const details = [
    ['매각대금', money(data.salePrice)],
    ...fundLabels.map((s, i) => [s, money(data.fundDetails?.[i])] as const),
    ...(other ? [['기타 (미분류)', other] as const] : []),
  ] as const;

  const hasContinuation = columns.length > 3;
  const firstSlice = columns.slice(0, 3);
  const firstRows: HwpxTableRow[] = [
    line(7800, {
      colSpan: 5,
      paragraphs: [
        { text: heading, charPr: CHAR_PR.FORM_TITLE, paraPr: PARA_PR.TABLE_CENTER },
        { text: poolLabel ? poolLabel + ' · 배당표' : '배  당  표', charPr: CHAR_PR.FORM_TITLE, paraPr: PARA_PR.TABLE_CENTER },
        { text: '　　' + caseLine, paraPr: PARA_PR.TABLE_LEFT, charPr: CHAR_PR.TABLE_TEXT },
      ],
    }),
    funds('배 당 할 금 액 (①)', proceeds),
    ...details.map(([label, n], i) => line(i === 1 ? 2700 : 2100, ...(i ? [] : [center('명\n세', 1, details.length)]),
      { ...center(i === 1 ? '지연이자 및\n절차비용' : label), charPr: i === 1 ? CHAR_PR.TABLE_REMARK : CHAR_PR.TABLE_TEXT }, fundCell(n))),
    funds('집 행 비 용 (②)', cost),
    funds('실제 배당할 금액\n(① − ②)', available, 2800),
    line(2600, center(propertyRowLabel, 2), {
      text: propertyCellText,
      colSpan: 3,
      paraPr: PARA_PR.TABLE_LEFT,
      charPr: inlineProperty && units(propText) > 44 ? CHAR_PR.TABLE_REMARK : CHAR_PR.TABLE_TEXT,
    }),
    ...buildBandRows(firstSlice, false),
    ...(!hasContinuation ? [line(7500, center(signatureText, 5))] : []),
  ];
  clampTableHeight(firstRows, 64000);
  tables.push({
    table: {
      columnWidths,
      rows: firstRows,
      treatAsChar: true,
      pageBreak: 'NONE',
      pageBreakBefore: pageBreakFirst,
      cellMargin: { left: 280, right: 280, top: 65, bottom: 65 },
    },
    isContinuation: false,
    hasSignature: !hasContinuation,
  });

  const rest = columns.slice(3);
  const contChunks: SheetColumn[][] = [];
  for (let i = 0; i < rest.length; i += 6) contChunks.push(rest.slice(i, i + 6));
  contChunks.forEach((chunk, chunkIndex) => {
    const isLast = chunkIndex === contChunks.length - 1;
    const isTwoBand = chunk.length > 3;
    const rows: HwpxTableRow[] = [
      ...buildBandRows(chunk.slice(0, 3), isTwoBand),
      ...(isTwoBand ? [line(1000, { text: '', colSpan: 5 }), ...buildBandRows(chunk.slice(3, 6), true)] : []),
      ...(isLast ? [line(isTwoBand ? 5200 : 7000, center(signatureText, 5))] : []),
    ];
    clampTableHeight(rows, 64000);
    tables.push({
      table: {
        columnWidths,
        rows,
        treatAsChar: true,
        pageBreak: 'NONE',
        pageBreakBefore: true,
        cellMargin: { left: 280, right: 280, top: 65, bottom: 65 },
      },
      isContinuation: true,
      hasSignature: isLast,
    });
  });

  return { tables, reference, inlineProperty };
}

function collectPoolAuditNotes(result: AuctionReview, pool?: PoolReview): string[] {
  const notes: string[] = [];
  if (result.draft?.rows.some(p => p.paid && (p.derivativeKind || p.substitute || p.agency || p.recipient))) {
    notes.push('실제 수령인별 예상 지급액 (공탁액 제외)', ...(result.draft.payouts ?? []).map(p => p.name + '   ' + amount(p.amount) + '원'));
  }
  if (pool?.joints?.length === 1) {
    const j = pool.joints[0];
    const basisNote =
      j.basis === 'debtorFirst'
        ? ' (채무자 소유 우선 충당 · 93다25417)'
        : j.basis === 'guarantorRemainder'
          ? j.allocation === 0n
            ? ' (채무자 소유 물건에서 전액 충당 · 93다25417)'
            : ' (물상보증인 부족분 충당 · 93다25417)'
          : '';
    notes.push(
      '공동저당 동시배당' + basisNote + ' · 선순위 공제 후 경매대가 ' + amount(j.capacity) + '원 · 할당액 ' + amount(j.allocation) + '원',
    );
  } else if ((pool?.joints?.length ?? 0) > 1) {
    for (const j of pool!.joints!) {
      const basisNote =
        j.basis === 'debtorFirst'
          ? ' (채무자 소유 우선 충당 · 93다25417)'
          : j.basis === 'guarantorRemainder'
            ? j.allocation === 0n
              ? ' (채무자 소유 물건에서 전액 충당 · 93다25417)'
              : ' (물상보증인 부족분 충당 · 93다25417)'
            : '';
      notes.push(
        j.name + ' · 공동저당 동시배당' + basisNote + ' · 선순위 공제 후 경매대가 ' + amount(j.capacity) + '원 · 할당액 ' + amount(j.allocation) + '원',
      );
    }
  } else if (pool?.joint) {
    notes.push(
      '공동저당 동시배당 · 선순위 공제 후 경매대가 ' + amount(pool.joint.capacity) + '원 · 할당액 ' + amount(pool.joint.allocation) + '원',
    );
  }
  if (result.taxAllocations?.length === 1) {
    notes.push('이 물건의 당해세 부담액 · ' + amount(result.taxAllocations[0].amount) + '원');
  } else if ((result.taxAllocations?.length ?? 0) > 1) {
    for (const tax of result.taxAllocations!) {
      notes.push((tax.name || '당해세') + ' · 이 물건의 당해세 부담액 · ' + amount(tax.amount) + '원');
    }
  } else if (result.taxAllocation) {
    notes.push('이 물건의 당해세 부담액 · ' + amount(result.taxAllocation.amount) + '원');
  }
  if (pool?.sharedAllocations?.length) {
    for (const s of pool.sharedAllocations) {
      notes.push(
        (s.kind === 'firstWage' ? '최우선 임금 다물건 안분 · ' : '공통 참가 배분 · ') +
        s.name + ' · 이 물건 배정 ' + amount(s.allocated) + '원 (배당 ' + amount(s.paid) + '원 / 전체 ' + amount(s.total) + '원)',
      );
    }
  }
  return notes;
}

function buildSingleSheet(data: AuctionCaseV2, result: AuctionReview, pool?: PoolReview) {
  const { draft, available, proceeds, cost } = result;
  if (!draft) throw Error('배당표 계산을 먼저 완료하세요.');
  const headerNotes: string[] = [];
  const notes: string[] = [];
  const short = makeShortener(notes);
  const poolLabel = pool && short('배당재원', pool.label, 23);

  const { creditors, surpluses } = distributionEntries(data, result, pool?.recipient);
  const paidCreditors = creditors.filter(({ row }) => row.paid > 0n);
  const columns: SheetColumn[] = paidCreditors.map(({ row: p, reason, parts, reported, maximum, balance, percent }, index) =>
    formatColumn(
      short,
      '제' + (index + 1) + '열',
      p.name,
      parts,
      reported,
      p.claim,
      p.priority,
      reason,
      maximum,
      p.paid,
      balance,
      percent,
      Boolean(p.settlement === 'deposit' && p.paid > 0n),
      notes,
    ));
  for (const [index, entry] of surpluses.entries()) {
    columns.push(
      formatColumn(
        short,
        surpluses.length > 1 ? '잉여금 ' + (index + 1) : '소유자',
        entry.name,
        undefined,
        entry.amount,
        entry.amount,
        entry.priority,
        entry.reason,
        0n,
        entry.amount,
        entry.balance,
        entry.percent,
        false,
        notes,
        true,
      ),
    );
  }

  const rendered = renderTablePages({
    data,
    proceeds,
    cost,
    available,
    columns,
    poolLabel,
    pageBreakFirst: !!pool,
    headerNotes,
    notes,
    short,
  });
  notes.push(...collectPoolAuditNotes(result, pool));
  return { ...rendered, headerNotes, notes };
}

function splitDistributionNotes(data: AuctionCaseV2, hasSubstitute: boolean) {
  const inlineFootnotes: string[] = [];
  const annexNotes: string[] = [];
  if (hasSubstitute) inlineFootnotes.push(substituteFootnoteText);
  const trimmed = data.distributionNotes?.trim() ?? '';
  if (trimmed) {
    if (wrap(trimmed, 72).length <= 5) {
      inlineFootnotes.push(trimmed);
    } else {
      annexNotes.push('배당표 각주 · 통지 사항', data.distributionNotes!);
    }
  }
  return { inlineFootnotes, annexNotes };
}

type UnifiedCreditorItem = {
  name: string;
  parts: readonly bigint[] | undefined;
  reported: bigint | undefined;
  claim: bigint;
  rankBasis: number;
  isMergedTax: boolean;
  sortPool: number;
  sortIdx: number;
  reason: string;
  maximum: bigint;
  paid: bigint;
  percent: string;
  isDeposit: boolean;
};

function buildUnifiedMultiPoolSheet(data: AuctionCaseV2, result: AuctionReview): SheetPage[] {
  const pools = result.pools;
  if (!pools || !result.draft) throw Error('배당표 계산을 먼저 완료하세요.');
  const headerNotes: string[] = [];
  const notes: string[] = [];
  const short = makeShortener(notes);

  const poolEntries = pools.map((pool, poolIndex) => ({
    pool,
    poolIndex,
    entries: distributionEntries(pool.input, pool.result, pool.recipient),
  }));

  // Count distinct pools with paid > 0n for each candidate shared tax / shared allocation key.
  const candidateTaxKeys = new Set<string>();
  for (const tax of result.sharedTaxes ?? []) candidateTaxKeys.add(tax.key);
  for (const pool of pools) {
    if (pool.result.taxAllocation?.key) candidateTaxKeys.add(pool.result.taxAllocation.key);
    for (const tax of pool.result.taxAllocations ?? []) candidateTaxKeys.add(tax.key);
  }
  const candidateSharedAllocKeys = new Set<string>();
  for (const pool of pools) {
    for (const s of pool.sharedAllocations ?? []) {
      if (s.kind === 'firstWage' || s.kind === 'shared') candidateSharedAllocKeys.add(s.key);
    }
  }

  const paidPoolCount = (key: string) => {
    const seen = new Set<number>();
    for (const { poolIndex, entries } of poolEntries) {
      if (entries.creditors.some(e => e.row.claimKey === key && e.row.paid > 0n)) seen.add(poolIndex);
    }
    return seen.size;
  };
  const sharedTaxKeys = new Set([...candidateTaxKeys].filter(k => paidPoolCount(k) >= 2));
  const sharedAllocKeys = new Set([...candidateSharedAllocKeys].filter(k => paidPoolCount(k) >= 2));

  // Consistent rank basis for joint mortgages that appear at different per-pool ranks.
  const jointRankMap = new Map<string, number>();
  for (const { entries } of poolEntries) {
    for (const e of entries.creditors) {
      if (e.row.jointAllocated && e.row.claimKey && e.row.paid > 0n) {
        const prev = jointRankMap.get(e.row.claimKey) ?? 0;
        if (e.row.priority > prev) jointRankMap.set(e.row.claimKey, e.row.priority);
      }
    }
  }

  const items: UnifiedCreditorItem[] = [];
  const mergedTaxGroups = new Map<string, Array<{ poolIndex: number; entryIndex: number; entry: (typeof poolEntries)[number]['entries']['creditors'][number] }>>();
  const mergedAllocGroups = new Map<string, Array<{ pool: PoolReview; poolIndex: number; entryIndex: number; entry: (typeof poolEntries)[number]['entries']['creditors'][number] }>>();

  for (const { pool, poolIndex, entries } of poolEntries) {
    entries.creditors.forEach((entry, entryIndex) => {
      if (entry.row.paid <= 0n) return;
      const claimKey = entry.row.claimKey ?? '';
      const groupKey = JSON.stringify([claimKey, entry.row.kind, entry.row.settlement ?? 'pay']);
      if (claimKey && sharedTaxKeys.has(claimKey) && entry.row.kind === 'propertyTax') {
        const list = mergedTaxGroups.get(groupKey) ?? [];
        list.push({ poolIndex, entryIndex, entry });
        mergedTaxGroups.set(groupKey, list);
        return;
      }
      if (claimKey && sharedAllocKeys.has(claimKey) && !entry.row.jointAllocated) {
        const list = mergedAllocGroups.get(groupKey) ?? [];
        list.push({ pool, poolIndex, entryIndex, entry });
        mergedAllocGroups.set(groupKey, list);
        return;
      }
      const isUnsharedPropertyTax = entry.row.kind === 'propertyTax' && !sharedTaxKeys.has(claimKey);
      const reason = isUnsharedPropertyTax ? entry.reason : insertPoolLabel(entry.reason, pool.label);
      const rankBasis = entry.row.jointAllocated && claimKey
        ? (jointRankMap.get(claimKey) ?? entry.row.priority)
        : entry.row.priority;
      items.push({
        name: entry.row.name,
        parts: entry.parts,
        reported: entry.reported,
        claim: entry.row.claim,
        rankBasis,
        isMergedTax: false,
        sortPool: poolIndex,
        sortIdx: entryIndex,
        reason,
        maximum: entry.maximum,
        paid: entry.row.paid,
        percent: entry.percent,
        isDeposit: Boolean(entry.row.settlement === 'deposit' && entry.row.paid > 0n),
      });
    });
  }

  for (const group of mergedTaxGroups.values()) {
    const first = group[0];
    const paid = group.reduce((s, g) => s + g.entry.row.paid, 0n);
    const claim = group.reduce((s, g) => s + g.entry.row.claim, 0n);
    items.push({
      name: first.entry.row.name,
      parts: [claim, 0n, 0n],
      reported: claim,
      claim,
      rankBasis: Math.max(...group.map(g => g.entry.row.priority)),
      isMergedTax: true,
      sortPool: first.poolIndex,
      sortIdx: first.entryIndex,
      reason: first.entry.reason,
      maximum: 0n,
      paid,
      percent: formatPercent(paid, claim),
      isDeposit: Boolean(first.entry.row.settlement === 'deposit' && paid > 0n),
    });
  }

  for (const group of mergedAllocGroups.values()) {
    const first = group[0];
    const claimKey = first.entry.row.claimKey ?? '';
    const sharedAlloc = first.pool.sharedAllocations?.find(s => s.key === claimKey);
    const paid = group.reduce((s, g) => s + g.entry.row.paid, 0n);
    const totalClaim = sharedAlloc?.total ?? group.reduce((s, g) => s + g.entry.row.claim, 0n);
    items.push({
      name: first.entry.row.name,
      parts: first.entry.parts,
      reported: first.entry.reported ?? totalClaim,
      claim: totalClaim,
      rankBasis: Math.max(...group.map(g => g.entry.row.priority)),
      isMergedTax: false,
      sortPool: first.poolIndex,
      sortIdx: first.entryIndex,
      reason: first.entry.reason,
      maximum: first.entry.maximum,
      paid,
      percent: formatPercent(paid, totalClaim),
      isDeposit: Boolean(first.entry.row.settlement === 'deposit' && paid > 0n),
    });
  }

  items.sort((a, b) =>
    a.rankBasis !== b.rankBasis
      ? a.rankBasis - b.rankBasis
      : (a.isMergedTax ? 0 : 1) !== (b.isMergedTax ? 0 : 1)
        ? (a.isMergedTax ? 0 : 1) - (b.isMergedTax ? 0 : 1)
        : a.sortPool !== b.sortPool
          ? a.sortPool - b.sortPool
          : a.sortIdx - b.sortIdx,
  );

  // Normalize priorities sequentially (1, 2, 3...) while preserving ties.
  const rankMap = new Map<number, number>();
  let nextPriority = 1;
  for (const item of items) {
    if (!rankMap.has(item.rankBasis)) {
      rankMap.set(item.rankBasis, nextPriority++);
    }
  }
  const maxCreditorPriority = items.length ? nextPriority - 1 : 0;

  // Group surpluses across pools by (name, reason).
  const surplusMap = new Map<string, { name: string; reason: string; amount: bigint; poolLabels: string[] }>();
  for (const { pool, entries } of poolEntries) {
    for (const s of entries.surpluses) {
      const k = s.name + '\0' + s.reason;
      const existing = surplusMap.get(k);
      if (existing) {
        existing.amount += s.amount;
        if (!existing.poolLabels.includes(pool.label)) existing.poolLabels.push(pool.label);
      } else {
        surplusMap.set(k, { name: s.name, reason: s.reason, amount: s.amount, poolLabels: [pool.label] });
      }
    }
  }
  const surplusGroups = Array.from(surplusMap.values());
  const surplusPriority = maxCreditorPriority + 1;
  const distinctSurplusPools = new Set(surplusGroups.flatMap(g => g.poolLabels)).size;

  let balance = result.available;
  const columns: SheetColumn[] = items.map((item, idx) => {
    balance -= item.paid;
    return formatColumn(
      short,
      '제' + (idx + 1) + '열',
      item.name,
      item.parts,
      item.reported,
      item.claim,
      rankMap.get(item.rankBasis) ?? item.rankBasis,
      item.reason,
      item.maximum,
      item.paid,
      balance,
      item.percent,
      item.isDeposit,
      notes,
    );
  });

  surplusGroups.forEach((s, idx) => {
    balance -= s.amount;
    const reason = distinctSurplusPools >= 2
      ? insertPoolLabel(s.reason, s.poolLabels.join('·'))
      : s.reason;
    columns.push(
      formatColumn(
        short,
        surplusGroups.length > 1 ? '잉여금 ' + (idx + 1) : '소유자',
        s.name,
        undefined,
        s.amount,
        s.amount,
        surplusPriority,
        reason,
        0n,
        s.amount,
        balance,
        formatPercent(s.amount, s.amount),
        false,
        notes,
        true,
      ),
    );
  });

  if (balance !== 0n) throw Error('배당 후 잔액을 확인하세요.');

  const rendered = renderTablePages({
    data,
    proceeds: result.proceeds,
    cost: result.cost,
    available: result.available,
    columns,
    pageBreakFirst: false,
    headerNotes,
    notes,
    short,
  });

  const auditNotes: string[] = [];
  const sharedTaxes = result.sharedTaxes?.length ? result.sharedTaxes : result.sharedTax ? [result.sharedTax] : [];
  for (const tax of sharedTaxes) {
    auditNotes.push('사건 전체 당해세 배분 대상액 · ' + tax.name + ' · ' + amount(tax.total) + '원');
  }
  for (const pool of pools) {
    const poolNotes = collectPoolAuditNotes(pool.result, pool);
    if (poolNotes.length) auditNotes.push('[' + pool.label + ']', ...poolNotes);
  }

  const pages: SheetPage[] = [...rendered.tables];
  const lastTablePage = rendered.tables.at(-1);
  const hasSubstitute = pools.some(p => p.result.draft?.rows.some(r => r.substitute));
  const { inlineFootnotes, annexNotes } = splitDistributionNotes(data, hasSubstitute);
  if (inlineFootnotes.length && lastTablePage) {
    lastTablePage.footnotes = inlineFootnotes;
    clampForFootnotes(lastTablePage.table.rows, inlineFootnotes);
  }
  const propText = data.propertyLabel.trim();
  if (propText && !rendered.inlineProperty) {
    appendAnnex(pages, data.auctionType === 'formal' ? '목록' : '부동산의 표시', rendered.reference, data.propertyLabel);
  }
  const allNotes = [...headerNotes, ...auditNotes, ...notes, ...annexNotes];
  if (allNotes.length) appendAnnex(pages, '배당표 보충 명세', rendered.reference, allNotes.join('\n'));
  return pages;
}

export function distributionPages(
  data: AuctionCaseV2,
  result: AuctionReview,
  pool?: PoolReview,
  sharedTax?: AuctionReview['sharedTax'],
  options?: { multiPoolMode?: DistributionSheetMode },
): SheetPage[] {
  if (!result.draft) throw Error('배당표 계산을 먼저 완료하세요.');
  if (result.pools) {
    const mode = options?.multiPoolMode ?? 'unified';
    if (mode === 'unified') return buildUnifiedMultiPoolSheet(data, result);

    const pages: SheetPage[] = [];
    const headerNotes = new Set<string>();
    const notes: string[] = [];
    let reference = '';
    const sharedTaxes = result.sharedTaxes?.length ? result.sharedTaxes : result.sharedTax ? [result.sharedTax] : [];
    for (const tax of sharedTaxes) {
      notes.push('사건 전체 당해세 배분 대상액 · ' + tax.name + ' · ' + amount(tax.total) + '원');
    }
    let lastTablePage: SheetTablePage | undefined;
    for (const item of result.pools) {
      const built = buildSingleSheet({ ...item.input, distributionNotes: undefined, propertyLabel: '' }, item.result, item);
      if (!reference) reference = built.reference;
      pages.push(...built.tables);
      lastTablePage = built.tables.at(-1) ?? lastTablePage;
      for (const note of built.headerNotes) headerNotes.add(note);
      if (built.notes.length) notes.push('[' + item.label + ']', ...built.notes);
    }
    const first = pages[0];
    if (first && 'table' in first) first.table.pageBreakBefore = false;
    const hasSubstitute = result.pools.some(p => p.result.draft?.rows.some(r => r.substitute));
    const { inlineFootnotes, annexNotes } = splitDistributionNotes(data, hasSubstitute);
    if (inlineFootnotes.length && lastTablePage) {
      lastTablePage.footnotes = inlineFootnotes;
      clampForFootnotes(lastTablePage.table.rows, inlineFootnotes);
    }
    if (data.propertyLabel.trim()) appendAnnex(pages, '사건 전체 매각목록', reference, data.propertyLabel);
    const allNotes = [...headerNotes, ...notes, ...annexNotes];
    if (allNotes.length) appendAnnex(pages, '배당표 보충 명세', reference, allNotes.join('\n'));
    return pages;
  }

  const built = buildSingleSheet(data, result, pool);
  const pages: SheetPage[] = [...built.tables];
  const lastTablePage = built.tables.at(-1);
  const hasSubstitute = result.draft.rows.some(r => r.substitute);
  const { inlineFootnotes, annexNotes } = splitDistributionNotes(data, hasSubstitute);
  if (inlineFootnotes.length && lastTablePage) {
    lastTablePage.footnotes = inlineFootnotes;
    clampForFootnotes(lastTablePage.table.rows, inlineFootnotes);
  }
  const notes = [...built.headerNotes, ...built.notes];
  if (sharedTax) notes.push('사건 전체 당해세 배분 대상액 · ' + sharedTax.name + ' · ' + amount(sharedTax.total) + '원');
  notes.push(...annexNotes);
  const propText = data.propertyLabel.trim();
  if (propText && !built.inlineProperty) {
    appendAnnex(pages, pool ? '사건 전체 매각목록' : data.auctionType === 'formal' ? '목록' : '부동산의 표시', built.reference, data.propertyLabel);
  }
  if (notes.length) appendAnnex(pages, '배당표 보충 명세', built.reference, notes.join('\n'));
  return pages;
}

export function distributionHwpx(pages: SheetPage[]) {
  const blocks: HwpxBlock[] = [];
  const { labels } = sheetPageNumbers(pages);
  pages.forEach((page, index) => {
    const pageLabel = labels[index];
    if ('table' in page) {
      blocks.push({ type: 'table', table: page.table });
      const pageCap = index === 0 ? 66000 : 69500;
      const tableHeight = page.table.rows.reduce((sum, r) => sum + (r.height ?? 1400), 0);
      const footnoteHeight = page.footnotes?.length ? footnoteHeightBudget(page.footnotes) : 0;
      const pageNumHeight = pageLabel ? 1200 : 0;
      const remaining = pageCap - tableHeight - footnoteHeight - pageNumHeight;
      const spacerLineHeight = 1150;
      const blankLines = remaining >= spacerLineHeight ? Math.floor(remaining / spacerLineHeight) : 0;
      if (blankLines > 0) {
        blocks.push({
          type: 'paragraph',
          paragraph: { text: '\n'.repeat(blankLines - 1), charPr: CHAR_PR.TABLE_REMARK, paraPr: PARA_PR.TABLE_LEFT },
        });
      }
      if (page.footnotes?.length) {
        blocks.push({
          type: 'paragraph',
          paragraph: { text: '────────────────────', charPr: CHAR_PR.FOOTNOTE, paraPr: PARA_PR.FOOTNOTE },
        });
        page.footnotes.forEach((note, idx) => {
          blocks.push({
            type: 'paragraph',
            paragraph: { text: `${idx + 1}) ${note}`, charPr: CHAR_PR.FOOTNOTE, paraPr: PARA_PR.FOOTNOTE },
          });
        });
      }
    } else {
      blocks.push(
        { type: 'paragraph', paragraph: { text: page.title, charPr: CHAR_PR.FORM_TITLE, paraPr: PARA_PR.CENTER, pageBreak: true } },
        { type: 'paragraph', paragraph: { text: page.reference, paraPr: PARA_PR.RIGHT } },
        { type: 'paragraph', paragraph: { text: page.lines.join('\n'), paraPr: PARA_PR.INDENT_2 } },
      );
    }
    if (pageLabel) {
      blocks.push({
        type: 'paragraph',
        paragraph: { text: pageLabel, charPr: CHAR_PR.TABLE_AMOUNT, paraPr: PARA_PR.TABLE_CENTER },
      });
    }
  });
  return buildHwpxPackage(blocks, { title: '배당표', margins: { bottom: 2834, footer: 1417 } });
}
