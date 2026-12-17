import type { AuctionCaseV2, AuctionClaimV2, FieldDefinition } from '../auction-distribution-v2';
import { formatWon } from '../auction-distribution';

export const seizureFields: FieldDefinition[] = [
  {
    key: 'seizedArrears',
    label: '압류 당시 체납분',
    type: 'money',
    hint: '증빙상 압류 대상 잔액을 입력하세요. 추가 발생분과 합한 금액이 본세·원금과 인정 가산액 합계여야 합니다.',
  },
  {
    key: 'laterArrears',
    label: '압류 후 추가 발생분',
    type: 'money',
    hint: '없으면 0원입니다. 법정기일이나 납부기한이 다르면 별도 권리로 입력하세요.',
  },
  {
    key: 'seizureProof',
    label: '선행 압류 증빙',
    type: 'text',
    hint: '압류조서·체납내역서의 문서번호와 대상 기간 등 금액을 확인한 근거를 입력하세요.',
  },
  {
    key: 'requestedLater',
    label: '교부청구액 중 추가 발생분',
    type: 'money',
    hint: '압류 당시 체납분을 중복 포함하지 마세요. 추가분을 청구하지 않았다면 0원을 입력하세요.',
  },
];

export function seizureContext(data: AuctionCaseV2, claim: AuctionClaimV2) {
  const f = claim.facts;
  const date = f.seizureDate?.value;
  const request = f.collectionRequestDate?.value;
  const early = !!date && date < data.firstRegistrationDate;
  const timely = !!request && request <= data.demandDeadline;
  const entered = seizureFields.some((field) => !!f[field.key]?.value);
  return { early, timely, entered, split: data.editor === 'unified' && (entered || (early && !timely)) };
}

// A timely request may overlap the original arrears. Only the proven increment
// is added, never the entire request on top of the original seizure.
export function reviewSeizure(
  data: AuctionCaseV2,
  claim: AuctionClaimV2,
  total: bigint,
  fact: (key: string, required?: boolean) => string,
  issues: string[],
  reasons: string[],
) {
  const { early, timely } = seizureContext(data, claim);
  const tax = claim.kind !== 'publicCharge';
  const date = fact('seizureDate');
  const request = fact('collectionRequestDate', false);
  const original = BigInt(fact('seizedArrears') || 0);
  const later = BigInt(fact('laterArrears') || 0);
  const proof = fact('seizureProof');
  const increment = BigInt(fact('requestedLater', timely && later > 0n) || 0);
  const requested = tax ? BigInt(fact('collectionAmount', timely) || 0) : 0n;
  if (!early || (tax && fact('seizureKind') !== 'first'))
    issues.push('선행 압류 증빙은 첫 개시결정 등기 전 압류에만 적용합니다. 참가압류는 별도 확인하세요.');
  if (!original || original + later !== total)
    issues.push('압류 당시 체납분과 추가 발생분 합계를 확인하세요. 압류 당시 금액은 0원보다 커야 합니다.');
  const basis = fact(tax ? 'statutoryDate' : 'dueDate');
  if (basis > date) issues.push('법정기일 또는 납부기한이 압류일보다 늦습니다. 압류 대상 체납분을 확인하세요.');
  if (data.ownershipTransferDate && date <= data.ownershipTransferDate)
    issues.push('소유권 이전 전 압류의 납세자와 체납 범위를 확인하세요.');
  if (!request && (requested || increment)) issues.push('교부청구액이 있으면 교부청구일을 입력하세요.');
  if (increment > later || (tax && (increment > requested || (timely && requested > original + increment))))
    issues.push('교부청구액과 그중 추가 발생분이 증빙 금액과 일치하는지 확인하세요.');
  const included = timely ? increment : 0n;
  reasons.push('선행 압류 ' + date + ' · 당시 체납분 ' + formatWon(original) + ' · 증빙 ' + proof);
  reasons.push(
    '추가 발생분 ' +
      formatWon(later) +
      ' 중 종기 내 교부청구 인정 ' +
      formatWon(included) +
      (request && !timely ? ' · 종기 후 청구 제외' : ''),
  );
  return original + included;
}
