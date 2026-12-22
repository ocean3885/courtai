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
  if (row.kind === 'tax') return describe(row.date ? '조세 법기 ' + date(row.date) : '일반조세', row.previousLimit ? '한도분' : '');
  if (row.kind === 'charge') return describe('공과금', row.date && '납부기한 ' + date(row.date));

  const receipt = verified('registrationReceipt');
  const registration = date(row.date) + (/^\d+$/.test(receipt) ? '제' + receipt + '호' : '');
  if (claim.kind === 'pledgeSubrogation' && row.kind === 'mortgage') {
    return row.label + '\n(' + registration + ')';
  }
  if (row.kind === 'mortgage' || (claim.kind === 'jeonse' && row.kind === 'fixed')) {
    const type = verified('mortgageType');
    const right = claim.kind !== 'mortgage' ? row.label
      : type === 'maximum' ? '근저당권' : type === 'ordinary' ? '저당권' : row.label;
    return describe(right, registration);
  }
  if (claim.kind === 'general' || claim.kind === 'provisional') {
    const attachment = compact(claim.attachmentCaseNumber);
    const title = compact(claim.titleCaseNumber);
    const converted = claim.kind === 'provisional' && verified('convertedToExecution') === 'yes';
    const right =
      row.kind === 'provisional'
        ? converted
          ? '가압류채권(본압류 이전)'
          : '가압류채권'
        : converted
          ? '본압류 이전 초과분'
          : verified('titleType') || row.label;
    return describe(right, attachment || (row.kind === 'provisional' ? registration : ''), title);
  }
  return describe(compact(row.label), date(row.date));
}
