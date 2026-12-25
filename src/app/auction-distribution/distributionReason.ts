import type { AuctionClaimV2 } from '@/lib/auction-distribution-v2';
import type { Part } from '@/lib/auction/priority';
import { isApplication } from '@/lib/auction/participation';

const compact = (text?: string) => text?.replace(/\s+/g, ' ').trim() ?? '';
const date = (value: string) => value && value.replaceAll('-', '.') + '.';

export function substitutionReason(target: Part, tax: Part) {
  const right = target.jeonse ? '주거용 전세권자'
    : target.label === '임차권등기 보증금' ? '임차권등기 임차인' : '확정일자부임차인';
  return right + '\n(' + compact(tax.name) + '\n당해세 변제분\n법정기일 ' + date(tax.date) + ')';
}

export function distributionReason(row: Part, claim?: AuctionClaimV2) {
  if (!claim) return row.label;
  const verified = (key: string) => {
    const fact = claim.facts[key];
    return fact?.status === 'verified' ? compact(fact.value) : '';
  };
  const publicDebt = ['propertyTax', 'tax', 'charge'].includes(row.kind);
  const role = publicDebt
    ? verified('collectionRequestDate') ? '교부권자' : row.seizure ? '압류권자' : ''
    : isApplication(claim) ? '신청채권자' : claim.demandDate ? '배당요구권자' : '';
  const describe = (...lines: string[]) => {
    const body = lines.filter(Boolean).join('\n');
    return role ? role + '\n(' + body + ')' : body;
  };

  if (row.kind === 'propertyTax') return describe('당해세');
  if (row.kind === 'tax') return describe('조세', row.date ? date(row.date) : '', row.previousLimit ? '한도분' : '');
  if (row.kind === 'charge') return describe('공과금', row.date && '납부기한 ' + date(row.date));

  const receipt = verified('registrationReceipt');
  const receiptPart = /^\d+$/.test(receipt) ? '제' + receipt + '호' : '';
  const registration = [date(row.date), receiptPart].filter(Boolean).join('\n');
  if (claim.kind === 'pledgeSubrogation' && row.kind === 'mortgage') {
    return row.label + '\n(' + registration + ')';
  }
  if (row.kind === 'mortgage' || (claim.kind === 'jeonse' && row.kind === 'fixed')) {
    const type = verified('mortgageType');
    if (claim.kind === 'mortgage' && !role) {
      const holder = type === 'ordinary' ? '저당권자' : '근저당권자';
      return holder + (registration ? '\n(' + registration + ')' : '');
    }
    const right = claim.kind !== 'mortgage' ? row.label
      : type === 'maximum' ? '근저당권' : type === 'ordinary' ? '저당권' : row.label;
    return describe(right, registration);
  }
  if (claim.kind === 'general' || claim.kind === 'provisional') {
    const attachment = compact(claim.attachmentCaseNumber);
    const title = compact(claim.titleCaseNumber);
    const converted = claim.kind === 'provisional' && verified('convertedToExecution') === 'yes';
    if (row.kind === 'provisional' && !converted) {
      if (role) return describe('가압류채권', attachment || registration, title);
      const body = [attachment || registration, title].filter(Boolean).join('\n');
      return body ? '가압류권자\n(' + body + ')' : '가압류권자';
    }
    const right =
      row.kind === 'provisional'
        ? '가압류채권(본압류 이전)'
        : converted
          ? '본압류 이전 초과분'
          : verified('titleType') || row.label;
    return describe(right, attachment || (row.kind === 'provisional' ? registration : ''), title);
  }
  if (row.kind === 'fixed' && (claim.kind === 'housingTenant' || claim.kind === 'commercialTenant')) {
    if (row.label === '증액 보증금') {
      const incDate = date(row.eligibleDate || row.date);
      return incDate ? '확정일자부임차인\n(증액분 확정 ' + incDate + ')' : '확정일자부임차인\n(증액 보증금)';
    }
    const fixedDate = verified('fixedDate');
    const moveDate = verified(claim.kind === 'commercialTenant' ? 'businessApplicationDate' : 'moveInDate');
    if (fixedDate && moveDate) {
      const moveLabel = claim.kind === 'commercialTenant' ? '사업자등록 ' : '전입 ';
      return '확정일자부임차인\n(' + moveLabel + date(moveDate) + '\n확정 ' + date(fixedDate) + ')';
    }
  }
  return describe(compact(row.label), date(row.date));
}
