import type { AuctionCaseV2 } from '@/lib/auction-distribution-v2';
import { distributionEntries } from './distributionEntries';
import type { AuctionReview, PoolReview } from '@/lib/auction/review';
import { buildHwpxPackage, CHAR_PR, PARA_PR, HWPX_BODY_WIDTH, type HwpxBlock, type HwpxTableSpec, type HwpxCell } from '@/lib/hwpx-builder';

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
const line = (height: number, ...cells: HwpxCell[]) => ({ height, cells });
const units = (s: string) => Array.from(s).reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 1 : 2), 0);
function wrap(text: string, width: number) {
  return text.replace(/\r\n?/g, '\n').split('\n').flatMap(line => {
    const lines = [''];
    for (const ch of line) {
      if (units(lines[lines.length - 1] + ch) > width) lines.push('');
      lines[lines.length - 1] += ch;
    }
    return lines;
  });
}

export type SheetPage = { table: HwpxTableSpec } | { title: string; reference: string; lines: string[] };

function appendAnnex(pages: SheetPage[], title: string, reference: string, content: string) {
  const lines = wrap(content, 72);
  for (let i = 0; i < lines.length; i += 32) {
    pages.push({ title: title + (i ? ' (계속)' : ''), reference, lines: lines.slice(i, i + 32) });
  }
}

function buildSingleSheet(data: AuctionCaseV2, result: AuctionReview, pool?: PoolReview) {
  const { draft, available, proceeds, cost } = result;
  if (!draft) throw Error('배당표 계산을 먼저 완료하세요.');
  const other = fundDifference(data);
  if (other < 0n) throw Error('기타 배당재원 명세가 합계를 초과합니다.');
  const tables: SheetPage[] = [];
  const headerNotes: string[] = [];
  const notes: string[] = [];
  function short(label: string, text: string, max: number, target = notes) {
    const oneLine = text.replace(/\s+/g, ' ').trim();
    if (units(oneLine) <= max) return oneLine;
    target.push(label + ' · ' + oneLine);
    return wrap(oneLine, max - 9)[0] + '… (별지)';
  }
  const reference = short('사건번호', data.caseNumber, 32, headerNotes);
  const division = short('담당계', data.auctionDivision ?? '', 18, headerNotes);
  const court = short('법원', data.court, 36, headerNotes) || '법원 __________________';
  const type = data.auctionType === 'security' ? '부동산임의경매' : data.auctionType === 'compulsory' ? '부동산강제경매' :
    data.auctionType === 'formal' ? '청산을 위한 형식적 경매' : '부동산경매';
  const heading = data.court.trim() && units(court) <= 20 ? Array.from(court.replace(/\s/g, '')).join('　') : court;
  const divisionText = division && (division.startsWith('(') ? division : '(' + division + ')');
  const caseLine = ['사　　 건　　　　', reference, type, divisionText].filter(Boolean).join('   ');
  const poolLabel = pool && short('배당재원', pool.label, 23);
  const { creditors, surpluses } = distributionEntries(data, result, pool?.recipient);
  const paidCreditors = creditors.filter(({ row }) => row.paid > 0n);
  const columns = paidCreditors.map(({ row: p, reason, parts, reported, maximum, balance, percent }, index) => {
    const key = '제' + (index + 1) + '열';
    if (!parts) notes.push(key + ' · ' + p.name + '의 원금·이자·비용 구분은 확인이 필요합니다.' + (reported === undefined ? ' 계에는 배당기준액을 표시했습니다.' : ''));
    // Keep the reason within the fixed-height band in both print formats.
    const lines = wrap(reason, 24);
    const overflow = lines.length > 4;
    if (overflow) notes.push(key + ' · ' + p.name + ' 배당이유 · ' + reason.replaceAll('\n', ' '));
    const printedReason = overflow ? lines[0] + '\n(상세 이유 별지)' : lines.join('\n');
    if (reported !== undefined && reported !== p.claim && maximum !== p.claim)
      notes.push(key + ' · ' + p.name + '의 배당기준액은 ' + amount(p.claim) + '원입니다.');
    return [
      short(key + ' 채권자', p.name, 34),
      ...[0,1,2].map(i => parts ? amount(parts[i]) : '—'),
      amount(reported ?? p.claim), String(p.priority), printedReason,
      amount(maximum),
      amount(p.paid), amount(balance), percent,
      p.settlement === 'deposit' && p.paid ? '공탁 예정\n(번호·일자 미정)' : '',
    ];
  });
  for (const [index, entry] of surpluses.entries()) {
    const value = amount(entry.amount);
    const key = surpluses.length > 1 ? '잉여금 ' + (index + 1) : '소유자';
    const lines = wrap(entry.reason, 24);
    const overflow = lines.length > 4;
    if (overflow) notes.push(key + ' · ' + entry.name + ' 배당이유 · ' + entry.reason.replaceAll('\n', ' '));
    const printedReason = overflow ? lines[0] + '\n(상세 이유 별지)' : lines.join('\n');
    columns.push([
      short(key, entry.name, 34),
      value,
      '0',
      '0',
      value,
      String(entry.priority),
      printedReason,
      '0',
      value,
      amount(entry.balance),
      entry.percent,
      '',
    ]);
  }
  // The first two bands are labels. Three creditor columns use the remaining width.
  const labels = [3600, 10100];
  const space = HWPX_BODY_WIDTH - labels[0] - labels[1];
  const width = Math.floor(space / 3);
  const columnWidths = [...labels, width, width, space - 2 * width];
  const total = Math.max(1, Math.ceil(columns.length / 3));
  for (let page = 0; page < total; page++) {
    const band = (index: number, label: string, height = 2200, numeric = false) => line(height,
      ...(index === 1 ? [center('채권\n금액', 1, 4)] : []),
      center(label, index >= 1 && index <= 4 ? 1 : 2),
      ...[0,1,2].map(i => {
        const column = columns[page * 3 + i];
        const text = column?.[index] || (index === 11 && column ? depositBlank : '');
        const charPr = numeric ? (text.length > 17 ? CHAR_PR.TABLE_REMARK : CHAR_PR.META)
          : index === 0 || index === 5 || index === 10 ? CHAR_PR.TABLE_TEXT : CHAR_PR.TABLE_REMARK;
        return { text, charPr,
          paraPr: numeric ? PARA_PR.TABLE_RIGHT : PARA_PR.TABLE_CENTER };
      }));
    const funds = (label: string, n: bigint, height = 2150) => line(height, center(label,2), fundCell(n));
    const details = [['매각대금',money(data.salePrice)], ...fundLabels.map((s,i) => [s,money(data.fundDetails?.[i])] as const),
      ...(other ? [['기타 (미분류)', other] as const] : [])] as const;
    const reasonLines = Math.max(1, ...columns.slice(page * 3, page * 3 + 3).map(col => col[6].split('\n').length));
    const rows = [
      line(7800, { colSpan: 5, paragraphs: [
        { text: heading, charPr: CHAR_PR.FORM_TITLE, paraPr: PARA_PR.TABLE_CENTER },
        { text: (poolLabel ? poolLabel + ' · 배당표' : '배  당  표') + (total > 1 ? '   (' + (page+1) + '/' + total + ')' : ''), charPr: CHAR_PR.FORM_TITLE, paraPr: PARA_PR.TABLE_CENTER },
        { text: '　　' + caseLine, paraPr: PARA_PR.TABLE_LEFT, charPr: CHAR_PR.TABLE_TEXT },
      ]}),
      funds('배 당 할 금 액 (①)', proceeds),
      ...details.map(([label,n],i) => line(i === 1 ? 2700 : 2100, ...(i ? [] : [center('명\n세',1,details.length)]),
        {...center(i === 1 ? '지연이자 및\n절차비용' : label), charPr: i === 1 ? CHAR_PR.TABLE_REMARK : CHAR_PR.TABLE_TEXT},fundCell(n))),
      funds('집 행 비 용 (②)',cost),
      funds('실제 배당할 금액\n(① − ②)', available, 2800),
      line(2600,center('매각부동산',2),{ text: poolLabel || '별지 기재와 같음', colSpan: 3 }),
      band(0,'채 권 자',3000), band(1,'원 금',2200,true), band(2,'이 자',2200,true), band(3,'비 용',2200,true),
      band(4,'계',2200,true), band(5,'배 당 순 위'), band(6,'이 유',reasonLines >= 4 ? 5100 : 3900), band(7,'채 권 최 고 액',2200,true),
      band(8,'배 당 액',2200,true), band(9,'잔 여 액',2200,true), band(10,'배 당 비 율'),
      band(11,'공 탁 번 호\n(공 탁 일)',3600),
      line(7500, center(formDate(data.distributionDate) + '\n\n사법보좌관　　　　　　　　　(인)',5)),
    ];
    // Reserve space for the section paragraph and table margins on the first HWPX page.
    const excess = rows.reduce((sum, row) => sum + row.height, 0) - 66000;
    if (excess > 0) {
      const regular = rows.filter(row => row.height === 2200);
      const reduction = Math.ceil(excess / regular.length);
      regular.forEach(row => { row.height -= reduction; });
    }
    tables.push({table:{ columnWidths, rows, treatAsChar:true, pageBreak:'NONE', pageBreakBefore:!!pool || page>0,
      cellMargin:{left:280, right:280, top:65, bottom:65} }});
  }
  if (draft.rows.some(p => p.paid && (p.derivativeKind || p.substitute || p.agency || p.recipient))) {
    notes.push('실제 수령인별 예상 지급액 (공탁액 제외)', ...(draft.payouts ?? []).map(p => p.name + '   ' + amount(p.amount) + '원'));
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
  return { tables, headerNotes, notes, reference };
}

export function distributionPages(data: AuctionCaseV2, result: AuctionReview, pool?: PoolReview, sharedTax?: AuctionReview['sharedTax']): SheetPage[] {
  if (!result.draft) throw Error('배당표 계산을 먼저 완료하세요.');
  if (result.pools) {
    const pages: SheetPage[] = [];
    const headerNotes = new Set<string>();
    const notes: string[] = [];
    let reference = '';
    const sharedTaxes = result.sharedTaxes?.length ? result.sharedTaxes : result.sharedTax ? [result.sharedTax] : [];
    for (const tax of sharedTaxes) {
      notes.push('사건 전체 당해세 배분 대상액 · ' + tax.name + ' · ' + amount(tax.total) + '원');
    }
    for (const item of result.pools) {
      const built = buildSingleSheet({ ...item.input, distributionNotes: undefined, propertyLabel: '' }, item.result, item);
      if (!reference) reference = built.reference;
      pages.push(...built.tables);
      for (const note of built.headerNotes) headerNotes.add(note);
      if (built.notes.length) notes.push('[' + item.label + ']', ...built.notes);
    }
    const first = pages[0];
    if (first && 'table' in first) first.table.pageBreakBefore = false;
    if (data.propertyLabel.trim()) appendAnnex(pages, '사건 전체 매각목록', reference, data.propertyLabel);
    const allNotes = [...headerNotes, ...notes];
    if (data.distributionNotes?.trim()) allNotes.push('배당표 각주 · 통지 사항', data.distributionNotes);
    if (allNotes.length) appendAnnex(pages, '배당표 보충 명세', reference, allNotes.join('\n'));
    return pages;
  }

  const built = buildSingleSheet(data, result, pool);
  const pages: SheetPage[] = [...built.tables];
  const notes = [...built.headerNotes, ...built.notes];
  if (sharedTax) notes.push('사건 전체 당해세 배분 대상액 · ' + sharedTax.name + ' · ' + amount(sharedTax.total) + '원');
  if (data.distributionNotes?.trim()) notes.push('배당표 각주 · 통지 사항', data.distributionNotes);
  if (!pool || data.propertyLabel.trim()) {
    appendAnnex(pages, pool ? '사건 전체 매각목록' : '부동산의 표시', built.reference, data.propertyLabel.trim() ? data.propertyLabel : '');
  }
  if (notes.length) appendAnnex(pages, '배당표 보충 명세', built.reference, notes.join('\n'));
  return pages;
}

export function distributionHwpx(pages: SheetPage[]) {
  const blocks: HwpxBlock[] = [];
  for (const page of pages) {
    if ('table' in page) blocks.push({ type:'table',table:page.table });
    else {
      blocks.push({type:'paragraph',paragraph:{text:page.title, charPr:CHAR_PR.FORM_TITLE,paraPr:PARA_PR.CENTER,pageBreak:true}},
        {type:'paragraph',paragraph:{text:page.reference,paraPr:PARA_PR.RIGHT}},
        {type:'paragraph',paragraph:{text:page.lines.join('\n'),paraPr:PARA_PR.INDENT_2}});
    }
  }
  return buildHwpxPackage(blocks,{title:'배당표'});
}
