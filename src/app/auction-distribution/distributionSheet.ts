import type { AuctionCaseV2, AuctionClaimV2 } from '@/lib/auction-distribution-v2';
import { formatPercent } from '@/lib/auction-distribution';
import type { AuctionReview } from '@/lib/auction/review';
import type { Part } from '@/lib/auction/priority';
import { isApplication } from '@/lib/auction/participation';
import { buildHwpxPackage, CHAR_PR, PARA_PR, HWPX_BODY_WIDTH, type HwpxBlock, type HwpxTableSpec, type HwpxCell } from '@/lib/hwpx-builder';

export const fundLabels = ['지연이자 및 절차비용', '전경매보증금', '매각대금이자', '항고보증금'];
const amount = (n: bigint) => n.toLocaleString('ko-KR');
const money = (s?: string) => s && /^\d{1,16}$/.test(s) ? BigInt(s) : 0n;
export const fundDifference = (data: AuctionCaseV2) =>
  money(data.otherProceeds) - (data.fundDetails ?? []).reduce((sum, v) => sum + money(v), 0n);

function components(p: Part, c: AuctionClaimV2 | undefined, result: AuctionReview) {
  const v = (key: string) => money(c?.facts[key]?.value);
  const detail = result.detailed?.find(r => r.claim === c)?.unsecured;
  let principal = detail?.principal ?? money(c?.claimedPrincipal);
  let interest = detail?.interest ?? money(c?.claimedInterest);
  let costs = detail?.costs ?? money(c?.claimedCosts);
  if (c?.kind === 'mortgage') {
    principal = v('securedPrincipal');
    interest = v('contractInterest') + v('delayInterest');
    costs = 0n;
    if (v('penalty')) return;
  } else if (['small', 'fixed'].includes(p.kind) || c?.kind === 'jeonse' || c?.kind === 'securityRegistration') {
    return [p.claim, 0n, 0n];
  } else if (['tax', 'propertyTax', 'charge'].includes(p.kind)) {
    principal = v(p.kind === 'charge' ? 'chargePrincipal' : 'taxPrincipal');
    interest = costs = 0n;
  }
  // A cap or a split may leave no verified breakdown for this particular row.
  if (principal + interest + costs === p.claim) return [principal, interest, costs];
  if (principal >= p.claim && !interest && !costs) return [p.claim, 0n, 0n];
}

const center = (text: string, colSpan = 1, rowSpan = 1): HwpxCell =>
  ({ text, colSpan, rowSpan, paraPr: PARA_PR.TABLE_CENTER });
const fundCell = (n: bigint) => center('금    ' + amount(n).padStart(22), 3);
const line = (height: number, ...cells: HwpxCell[]) => ({ height, cells });
const units = (s: string) => Array.from(s).reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 1 : 2), 0);
function wrap(text: string, width: number) {
  return text.replace(/\r/g, '').split('\n').flatMap(line => {
    const lines = [''];
    for (const ch of line) {
      if (units(lines[lines.length - 1] + ch) > width) lines.push('');
      lines[lines.length - 1] += ch;
    }
    return lines;
  });
}

export type SheetPage = { table: HwpxTableSpec } | { title: string; reference: string; lines: string[] };

export function distributionPages(data: AuctionCaseV2, result: AuctionReview): SheetPage[] {
  const { draft, available, proceeds, cost } = result;
  if (!draft) throw Error('배당표 계산을 먼저 완료하세요.');
  const other = fundDifference(data);
  if (other < 0n) throw Error('기타 배당재원 명세가 합계를 초과합니다.');
  const pages: SheetPage[] = [];
  const notes: string[] = [];
  function short(label: string, text: string, max: number) {
    const oneLine = text.replace(/\s+/g, ' ').trim();
    if (units(oneLine) <= max) return oneLine;
    notes.push(label + ' · ' + oneLine);
    return wrap(oneLine, max - 9)[0] + '… (별지)';
  }
  const reference = short('사건번호', data.caseNumber, 44);
  const division = short('담당계', data.auctionDivision ?? '', 18);
  const court = short('법원', data.court, 40) || '법원 __________________';
  const type = data.auctionType === 'security' ? '부동산임의경매' : data.auctionType === 'compulsory' ? '부동산강제경매' : '부동산경매';
  const claims = new Map(data.creditors.flatMap(owner => owner.claims.map(c => [JSON.stringify([owner.id, c.id]), c] as const)));
  let balance = available;
  const columns = draft.rows.map((p, index) => {
    const c = claims.get(p.claimKey ?? '');
    const parts = components(p, c, result);
    const key = '제' + (index + 1) + '열';
    if (!parts) notes.push(key + ' · ' + p.name + '의 원금·이자·비용 구분은 확인이 필요합니다. 계에는 인정 채권액을 표시했습니다.');
    const role = c && isApplication(c) ? '신청채권자' : c?.facts.collectionRequestDate?.value ? '교부권자' : c?.demandDate ? '배당요구권자' : '';
    const right = p.kind === 'mortgage' && c?.kind === 'mortgage'
      ? (c.facts.mortgageType?.value === 'maximum' ? '근저당권' : '저당권') : p.label;
    const reason = [role, short(key + ' 이유', right, 32), p.date].filter(Boolean).join('\n');
    balance -= p.paid;
    return [
      short(key + ' 채권자', p.name, 34),
      ...[0,1,2].map(i => parts ? amount(parts[i]) : '—'),
      amount(p.claim), String(p.priority), reason,
      amount(p.kind === 'mortgage' ? money(c?.facts.maximumAmount?.value) : 0n),
      amount(p.paid), amount(balance), formatPercent(p.paid, p.claim),
      p.settlement === 'deposit' && p.paid ? '공탁 예정\n(번호·일자 미정)' : '',
    ];
  });
  if (balance !== draft.remainder) throw Error('배당 후 잔액을 확인하세요.');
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
      ...[0,1,2].map(i => ({
        text: columns[page * 3 + i]?.[index] ?? '',
        paraPr: numeric ? PARA_PR.TABLE_RIGHT : PARA_PR.TABLE_CENTER,
        charPr: numeric ? CHAR_PR.TABLE_AMOUNT : CHAR_PR.TABLE_REMARK,
      })));
    const funds = (label: string, n: bigint) => line(2170, center(label,2), fundCell(n));
    const details = [['매각대금',money(data.salePrice)], ...fundLabels.map((s,i) => [s,money(data.fundDetails?.[i])] as const),
      ...(other ? [['기타 (미분류)', other] as const] : [])] as const;
    const rows = [
      line(7650, { colSpan: 5, paragraphs: [
        { text: court, charPr: CHAR_PR.META_BOLD, paraPr: PARA_PR.TABLE_CENTER },
        { text: '배  당  표' + (total > 1 ? '   (' + (page+1) + '/' + total + ')' : ''), charPr: CHAR_PR.TITLE, paraPr: PARA_PR.TABLE_CENTER },
        { text: ['사  건', reference, type, division].filter(Boolean).join('    '), paraPr: PARA_PR.TABLE_CENTER, charPr: CHAR_PR.TABLE_REMARK },
      ]}),
      funds('배 당 할 금 액 (①)', proceeds),
      ...details.map(([label,n],i) => line(i === 1 ? 2900 : 2100, ...(i ? [] : [center('명\n세',1,details.length)]),
        {...center(label), charPr: CHAR_PR.TABLE_REMARK},fundCell(n))),
      funds('집 행 비 용 (②)',cost),
      funds('실제 배당할 금액 (①−②)', available),
      line(2300,center('매각부동산',2),{ text: '별지 기재와 같음', colSpan: 3 }),
      band(0,'채 권 자',3400), band(1,'원 금',2200,true), band(2,'이 자',2200,true), band(3,'비 용',2200,true),
      band(4,'계',2200,true), band(5,'배 당 순 위'), band(6,'이 유',5500), band(7,'채 권 최 고 액',2200,true),
      band(8,'배 당 액',2200,true), band(9,'잔 여 액',2200,true), band(10,'배 당 비 율'),
      band(11,'공 탁 번 호\n(공 탁 일)',3250),
      line(5600,center((data.distributionDate ? data.distributionDate.replaceAll('-', '. ') + '.' : '년　　 월　　 일') +
        '\n\n사법보좌관　　　　　　　　　(인)',5)),
    ];
    pages.push({table:{ columnWidths, rows, treatAsChar:true, pageBreak:'NONE', pageBreakBefore:page>0 }});
  }
  if (balance) notes.push('잔여액 ' + amount(balance) + '원 · 잉여금 귀속 확인 필요');
  if (draft.rows.some(p => p.derivativeKind || p.substitute || p.agency || p.recipient)) {
    notes.push('실제 수령인별 예상 지급액 (공탁액 제외)', ...(draft.payouts ?? []).map(p => p.name + '   ' + amount(p.amount) + '원'));
  }
  const annex = (title: string, content: string) => {
    const lines = wrap(content, 78);
    for (let i=0; i<lines.length; i+=32) pages.push({ title: title + (i ? ' (계속)' : ''), reference, lines:lines.slice(i,i+32) });
  };
  annex('부동산의 표시',data.propertyLabel.trim() || '');
  if (notes.length) annex('배당표 보충 명세', notes.join('\n'));
  return pages;
}

export function distributionHwpx(pages: SheetPage[]) {
  const blocks: HwpxBlock[] = [];
  for (const page of pages) {
    if ('table' in page) blocks.push({ type:'table',table:page.table });
    else {
      blocks.push({type:'paragraph',paragraph:{text:page.title, charPr:CHAR_PR.TITLE,paraPr:PARA_PR.CENTER,pageBreak:true}},
        {type:'paragraph',paragraph:{text:page.reference,paraPr:PARA_PR.RIGHT}},
        {type:'paragraph',paragraph:{text:page.lines.join('\n')}});
    }
  }
  return buildHwpxPackage(blocks,{title:'배당표'});
}
