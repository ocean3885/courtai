import type { AuctionClaimV2, FieldDefinition } from './auction-distribution-v2';

const field = (key: string, label: string, type: FieldDefinition['type'] = 'text', hint?: string): FieldDefinition => ({
  key,
  label,
  type,
  hint,
});
const money = (key: string, label: string, hint?: string) => field(key, label, 'money', hint);
function select(
  key: string,
  label: string,
  items: Record<string, string> = { yes: '예', no: '아니오' },
  hint?: string,
): FieldDefinition {
  return {
    ...field(key, label, 'choice', hint),
    options: [{ value: '', label: '미확인' }, ...Object.entries(items).map(([value, label]) => ({ value, label }))],
  };
}

export const mortgageFields = [
  select('mortgageType', '담보권 구분', { maximum: '근저당권', ordinary: '일반 저당권' }),
  field('registrationDate', '설정등기일', 'date'),
  field('registrationReceipt', '등기 접수번호'),
  field('openingReceipt', '첫 경매개시결정 등기 접수번호', 'text', '같은 등기기록에서 접수 순서를 비교합니다.'),
  select('extinguished', '매각으로 소멸'),
  select('ownAuction', '이 권리로 경매신청'),
  select('demandFiled', '후행 담보권 배당요구 제출'),
  select('statementFiled', '채권계산서 제출'),
  select('partialTransfer', '일부 이전 또는 질권 부기등기'),
  select('jointMortgage', '공동저당 여부'),
  field('claimFixedDate', '별도 확정일', 'date', '기존 확정 관련일은 근거 확인 후 사용합니다.'),
  field('fixedReason', '별도 확정 근거'),
  select('scope', '신청서 청구 범위', {
    principal: '원금만',
    interest: '원금 및 약정이자',
    delay: '원금 및 지연손해금',
    both: '원금 및 약정이자·지연손해금',
    fixed: '특정 총액 한정',
    review: '기타 · 해석 필요',
  }),
  money('requestedPrincipal', '신청 원금', '신청서에서 청구한 원금만 입력하세요.'),
  field('applicationScope', '경매신청서 청구 범위 원문', 'memo'),
  money('maximumAmount', '채권최고액'),
  money('registeredPrincipal', '등기된 채권 원금'),
  select(
    'interestRegistered',
    '이자·위약금 등기(등록) 여부',
    { yes: '등기·등록됨', no: '미등기 (원금만 등기·등록)' },
    '일반 저당권은 등기(등록)된 약정이자·위약금만 우선변제 범위에 포함됩니다. 자동차·건설기계 저당 등 원금만 등록된 경우 미등기를 선택하세요.',
  ),
  money('securedPrincipal', '실제 피담보 원금', '잔존 원금 총액입니다. 아래 추가 대출 잔액도 포함하세요.'),
  money('securedInterest', '기존 이자·지연손해금 합계', '참조용입니다. 아래 두 항목으로 나누어 입력하세요.'),
  money('contractInterest', '약정이자 (선택)', '담보 원금에 귀속되는 금액만 입력하세요. 빈칸은 0원으로 계산합니다.'),
  money('delayInterest', '지연손해금 (선택)', '빈칸은 0원으로 계산합니다.'),
  money('annualDelay', '제360조 적용 지연배상액', '이행기 경과 후 1년분 제한을 검토한 금액입니다.'),
  money('penalty', '위약금'),
  money('requestedInterest', '신청 원금에 해당하는 청구 약정이자'),
  money('requestedDelay', '신청 원금에 해당하는 청구 지연손해금'),
  select('penaltyClaimed', '신청 범위에 위약금 전액 포함'),
  field('grantor', '담보권 설정자'),
  select('sameDebtor', '설정자와 채무자 동일'),
  select('thirdOwner', '제3취득자 존재'),
  select('excessClaimed', '최고액 초과분까지 청구'),
  select('competing', '다른 배당 참가 채권자 존재'),
  select('extraBasis', '초과분에 별도 적법한 일반채권 참가 근거 확인'),
  field('extraDemand', '초과분 별도 배당요구일', 'date'),
];

export function mortgageValue(claim: AuctionClaimV2, key: string) {
  const fact = claim.facts[key];
  return fact?.status === 'notApplicable' ? '' : fact?.value.trim() || '';
}

export function visibleMortgageFields(
  claim: AuctionClaimV2,
  opening: string,
  excess?: bigint,
  sameDayConflict = false,
) {
  const v = (key: string) => mortgageValue(claim, key);
  const ordinary = v('mortgageType') === 'ordinary';
  const applicant = v('ownAuction') === 'yes';
  const partial = v('requestedPrincipal') !== v('securedPrincipal');
  return mortgageFields.filter(({ key }) => {
    switch (key) {
      case 'registrationReceipt':
        return !!v(key) || sameDayConflict || (!!opening && v('registrationDate') === opening);
      case 'demandFiled':
        return !!v(key) || (!applicant && !!opening && v('registrationDate') >= opening);
      case 'openingReceipt':
        return !!v(key) || (!!opening && v('registrationDate') === opening && !applicant);
      case 'registeredPrincipal':
      case 'interestRegistered':
      case 'annualDelay':
        return ordinary;
      case 'maximumAmount':
      case 'claimFixedDate':
      case 'fixedReason':
        return !ordinary;
      case 'scope':
      case 'applicationScope':
        return applicant || !!v(key);
      case 'requestedPrincipal':
        return applicant && ['principal', 'interest', 'delay', 'both'].includes(v('scope'));
      case 'requestedInterest':
        return (
          applicant &&
          partial &&
          ['interest', 'both'].includes(v('scope')) &&
          (!ordinary || v('interestRegistered') !== 'no')
        );
      case 'requestedDelay':
        return applicant && partial && ['delay', 'both'].includes(v('scope'));
      case 'penaltyClaimed':
        return (
          applicant &&
          Number(v('penalty')) > 0 &&
          ['interest', 'delay', 'both'].includes(v('scope')) &&
          (!ordinary || v('interestRegistered') !== 'no')
        );
      case 'securedInterest':
        return !!claim.facts.securedInterest?.value;
      case 'grantor':
        return false;
      case 'sameDebtor':
      case 'thirdOwner':
      case 'excessClaimed':
      case 'competing':
        return !ordinary && !!excess;
      case 'extraBasis':
      case 'extraDemand':
        return !ordinary && !!excess && v('competing') === 'yes';
      default:
        return true;
    }
  });
}
