import { seizureFields } from './auction/seizure';
import { exampleNames, zones, type Rules } from './auction/rules';
import {taxFields} from './tax-review';
import { mortgageFields } from './mortgage-fields';
export const claimKinds = {
  general: '집행력 있는 일반채권',
  provisional: '가압류채권',
  mortgage: '저당권·근저당권',
  jeonse: '전세권',
  securityRegistration: '담보가등기',
  housingTenant: '주택임차인',
  commercialTenant: '상가건물임차인',
  wage: '임금·퇴직급여·재해보상',
  nationalTax: '국세',
  localTax: '지방세',
  publicCharge: '공과금·보험료',
  pledgeSubrogation: '근저당권부 질권·대위권',
  other: '기타 권리',
} as const;

export type ClaimKindV2 = keyof typeof claimKinds;
export type FactStatus = 'unknown' | 'verified' | 'notApplicable';
export type Fact = { value: string; status: FactStatus; source: string };
export type FieldDefinition = {
  key: string;
  label: string;
  type: 'text' | 'date' | 'money' | 'choice' | 'memo';
  options?: readonly { value: string; label: string }[];
  hint?: string;
  placeholder?: string;
};

const yesNo = [
  { value: '', label: '미확인' },
  { value: 'yes', label: '예' },
  { value: 'no', label: '아니오' },
] as const;

const field = (key: string, label: string, type: FieldDefinition['type'] = 'text', hint?: string): FieldDefinition => ({ key, label, type, hint });
const choice = (key: string, label: string, options = yesNo): FieldDefinition => ({ key, label, type: 'choice', options });

export const claimFields: Record<ClaimKindV2, readonly FieldDefinition[]> = {
  general: [
    { ...field('titleType','집행권원 종류'), placeholder: '예) 확정판결, 지급명령, 공정증서' }, choice('executoryCopy','집행력 확인'),
    field('titleObtainedDate','집행력 취득일','date'),
    choice('ordinaryRight','일반채권임을 확인'),
    choice('principalOnly','원금만 청구'),
    { ...choice('interestAllowed','집행권원 및 청구서에 이자·지연손해금 포함'), hint: '미확인으로 두면 입력한 이자를 포함해 계산합니다. 제외할 때만 ‘아니오’를 선택하세요.' },
    { ...choice('costAllowed','별도 청구 가능한 비용 확인'), hint: '미확인으로 두면 입력한 비용을 포함해 계산합니다. 제외할 때만 ‘아니오’를 선택하세요.' },
    choice('calculateInterest','단일 연이율로 이자 계산'),
    field('interestRate','연이율 (%)','text','예시 5 또는 4.75 · 365일 단리, 양 끝날 포함, 원 미만 버림'),
    field('interestStart','이자 기산일','date'), field('interestEnd','이자 산정 종료일 (선택)','date','비우면 배당기일을 사용합니다.'),
    choice('limited','일부 또는 특정 총액으로 한정 청구'),
    choice('extension','후속 계산서로 적법한 추가 배당요구'),
    { ...field('applicationWording','청구 문구 메모 (선택)','memo'), placeholder: '예) 경매신청서·배당요구서 청구 문구' },
  ],
  provisional: [
    field('registrationDate','가압류 등기일','date'), field('registrationReceipt','등기 접수번호'),
    field('openingReceipt','첫 경매개시결정 등기 접수번호'),
    field('faceAmount','가압류 청구금액','money'), { ...field('underlyingRight','피보전채권 종류 (선택)'), placeholder: '예) 대여금, 구상금, 카드대금' },
    choice('ordinaryRight','일반채권임을 확인'),choice('convertedToExecution','본압류로 이전'),
    choice('demandFiled','후행 가압류 배당요구 제출'),
    choice('reported','채권액 신고 여부'),
    field('titleObtainedDate','집행권원 취득일','date'),field('titleSubmittedDate','집행권원 제출일 (선택)','date'),
    choice('titleAttached','동일 채권의 집행권원을 첨부한 적법한 채권신고'),
    choice('paymentProof','지급 가능한 확정판결 등 제출 확인'),
    choice('depositStatus','배당금 공탁 검토'),
  ],
  mortgage: mortgageFields,
  jeonse: [field('registrationDate', '전세권 등기일', 'date'), field('registrationReceipt', '등기 접수번호'), field('depositAmount', '전세금', 'money'), field('propertyScope', '권리 목적물 범위'), choice('survivesSale', '매수인 인수 여부'), choice('alsoTenant', '임차인 지위와 중첩')],
  securityRegistration: [field('registrationDate', '담보가등기일', 'date'), choice('isSecurity', '담보가등기 여부'), field('reportNoticeDate', '채권신고 최고일', 'date'), field('reportDeadline', '신고 기한', 'date'), field('reportDate', '채권신고일', 'date'), field('securedAmount', '피담보채권액', 'money')],
  housingTenant: [field('contractDate', '임대차계약일', 'date'), field('depositAmount', '보증금', 'money'),
    field('household', '가정공동생활 그룹', 'text', '같은 가정은 같은 이름으로 입력하세요. 공란은 개별 계산합니다.'),
    { ...choice('priorityIncluded', '최우선변제 검토 대상에 포함'), options: [
      {value:'',label:'자동 검토'}, {value:'yes',label:'직접 포함 · 모의 계산'}, {value:'no',label:'직접 제외 · 모의 계산'}
    ] },
    choice('priorLease', '선행 임차권등기 후 임차'), { ...choice('corporate', '법인 임차인'), hint: 'LH·SH·중소기업 법인 특례는 별도 검토 대상입니다.' },
    choice('leaseExtinguished','본인 임차권등기의 매각 소멸'), choice('preservedUntilRegistration','본인 등기까지 기존 대항요건 유지'),
     field('deliveryDate', '주택 인도·점유 시작일', 'date'), choice('possessionMaintained', '점유 유지 여부'), field('moveInDate', '전입신고일', 'date'), choice('registrationMaintained', '전입 유지 여부'), field('fixedDate', '확정일자', 'date'), field('leaseRegistrationDate', '임차권등기일', 'date'), field('rentArrears', '연체 차임 (선택)', 'money')],
  commercialTenant: [field('contractDate', '임대차계약일', 'date'), field('depositAmount', '보증금', 'money'), field('monthlyRent', '월 차임', 'money'), field('deliveryDate', '건물 인도·점유 시작일', 'date'), choice('possessionMaintained', '점유 유지 여부'), field('businessApplicationDate', '사업자등록 신청일', 'date'), choice('registrationMaintained', '등록 유지 여부'), field('fixedDate', '확정일자', 'date'), field('fixedDateIssuer', '확정일자 부여 기관'), field('leaseRegistrationDate', '임차권등기일', 'date'), field('rentArrears', '연체 차임', 'money')],
  wage: [
    field('employerName','사업주명'), choice('employerProperty','사업주 소유 재산 확인'),
    field('employerOwnerRelation','사용자·소유자·채무자 관계','memo'),
    choice('workerProof','근로자성·체불액·우선변제 범위 소명 확인'),
    field('hireDate','입사일','date'),field('retirementDate','퇴직일','date'),
    field('registrationDate','임금 가압류 등기일','date'), field('faceAmount','임금 가압류 청구액','money'),
    choice('paymentProof','가압류 지급 증빙 확인'),
    field('lastThreeMonths','최종 3개월 임금','money'),field('lastThreeYearsRetirement','최종 3년 퇴직급여','money'),
    field('injuryCompensation','재해보상금','money'), field('otherWages','기타 임금·퇴직급여 등','money'),
    field('delayDamages','지연손해금','money'),choice('delayTitle','지연손해금 집행권원 및 종기 내 배당요구 확인'),
    field('subrogatedAmount','대지급금 지급액','money'),field('subrogatedBy','지급기관'),
    field('paymentDate','대지급금 지급일','date'),choice('agencyProof','최우선분 대지급 및 배당표 확정 전 대위 소명 확인'),
  ],
  nationalTax: taxFields('국세'),
  localTax: taxFields('지방세'),
  publicCharge: [field('agency', '부과 기관'), field('legalBasis', '근거 법률·부과 종류'), field('dueDate', '납부기한', 'date'), field('chargePrincipal', '원금', 'money'), field('surcharge', '가산액', 'money'), field('seizureDate', '압류등기일', 'date'), field('collectionRequestDate', '교부청구일', 'date'), choice('hasPreference', '우선변제 규정 확인')],
  pledgeSubrogation: [field('parentClaimId', '연결된 원채권·담보권'), field('registrationDate', '질권·일부 이전 등기일', 'date'), field('registrationReceipt', '등기 접수번호'), field('securedAmount', '피담보채권액', 'money'), field('maximumAmount', '채권최고액', 'money'), field('subrogatedAmount', '대위변제액', 'money'), field('subrogatedDate', '대위변제일', 'date')],
  other: [field('legalBasis', '권리 근거', 'memo'), field('relevantDate', '권리 기준일', 'date'), field('amountLimit', '채권액 상한', 'money')],
};

const tenantLimits = [
  field('smallThreshold', '소액보증금 상한', 'money', '지역과 담보권 취득 시기별 기준을 확인하세요. 상가의 경우 환산보증금과 비교합니다.'),
  field('smallLimit', '최우선변제 한도', 'money', '모든 상대방에게 같은 기준을 적용할 수 있는 경우에만 확인하세요.'),
  choice('uniformLimits', '상대 권리별 보호 범위 동일'),
];
const requestLimit = field('requestLimit', '신청·요구 범위 내 인정 상한', 'money', '신청서상 이자 청구 범위까지 반영한 금액입니다. 최초 신청액과 다르면 근거를 기록하세요.');

export const guidedFields: Record<ClaimKindV2, readonly FieldDefinition[]> = {
  general: [requestLimit, field('titleType', '집행권원 종류'), choice('executoryCopy', '집행력 확인'), field('interestRate', '이자율'), field('interestStart', '이자 기산일', 'date'), field('interestEnd', '이자 산정 종료일', 'date'), field('applicationWording', '경매신청서 청구 문구', 'memo')],
  provisional: [choice('ordinaryDebt', '피보전채권이 일반채권임을 확인'), field('registrationDate', '가압류 등기일', 'date'), field('registrationReceipt', '등기 접수번호'), field('faceAmount', '가압류 청구금액', 'money'), field('underlyingRight', '피보전채권 종류'), choice('convertedToExecution', '본압류로 이전'), field('titleObtainedDate', '집행권원 취득일', 'date'), field('titleSubmittedDate', '집행권원 제출일', 'date'), choice('depositStatus', '배당금 공탁 검토')],
  mortgage: [requestLimit, field('registrationDate', '설정등기일', 'date'), field('registrationReceipt', '등기 접수번호'), field('maximumAmount', '채권최고액', 'money'), field('securedPrincipal', '실제 피담보 원금', 'money'), field('securedInterest', '실제 피담보 이자·지연손해금', 'money'), choice('ownAuction', '이 권리로 경매신청'), field('applicationScope', '경매신청서 청구 범위', 'memo'), field('claimFixedDate', '피담보채권 확정 관련일', 'date'), choice('partialTransfer', '일부 이전 또는 질권 부기등기')],
  jeonse: [choice('residential', '주거용 건물 전세권'), field('registrationDate', '전세권 등기일', 'date'), field('registrationReceipt', '등기 접수번호'), field('depositAmount', '전세금', 'money'), field('propertyScope', '권리 목적물 범위'), choice('survivesSale', '매수인 인수 여부'), choice('alsoTenant', '임차인 지위와 중첩')],
  securityRegistration: [field('registrationDate', '담보가등기일', 'date'), choice('isSecurity', '담보가등기 여부'), field('reportNoticeDate', '채권신고 최고일', 'date'), field('reportDeadline', '신고 기한', 'date'), field('reportDate', '채권신고일', 'date'), field('securedAmount', '피담보채권액', 'money')],
  housingTenant: [...tenantLimits, field('contractDate', '임대차계약일', 'date'), field('depositAmount', '보증금', 'money'), field('deliveryDate', '주택 인도·점유 시작일', 'date'), choice('possessionMaintained', '점유 유지 여부'), field('moveInDate', '전입신고일', 'date'), choice('registrationMaintained', '전입 유지 여부'), field('fixedDate', '확정일자', 'date'), field('leaseRegistrationDate', '임차권등기일', 'date'), field('rentArrears', '연체 차임', 'money')],
  commercialTenant: [...tenantLimits, field('commercialLimit', '상가 적용범위 환산보증금 상한', 'money'), field('contractDate', '임대차계약일', 'date'), field('depositAmount', '보증금', 'money'), field('monthlyRent', '월 차임', 'money'), field('deliveryDate', '건물 인도·점유 시작일', 'date'), choice('possessionMaintained', '점유 유지 여부'), field('businessApplicationDate', '사업자등록 신청일', 'date'), choice('registrationMaintained', '등록 유지 여부'), field('fixedDate', '확정일자', 'date'), field('fixedDateIssuer', '확정일자 부여 기관'), field('leaseRegistrationDate', '임차권등기일', 'date'), field('rentArrears', '연체 차임', 'money')],
  wage: [choice('delayTitle','지연손해금 일반채권 집행권원 확인'), choice('employerConfirmed', '현재 소유자와 사용자 동일'), choice('wageEvidence', '체불임금 및 증빙 확인'), field('employerName', '사용자명'), field('employerOwnerRelation', '사용자·소유자·채무자 관계', 'memo'), field('lastThreeMonths', '최종 3개월 임금', 'money'), field('lastThreeYearsRetirement', '최종 3년 퇴직급여', 'money'), field('injuryCompensation', '재해보상금', 'money'), field('otherWages', '그 밖의 근로관계채권', 'money'), field('delayDamages', '지연손해금', 'money'), field('subrogatedAmount', '대위 지급액', 'money'), field('subrogatedBy', '대위 지급자')],
  nationalTax: [field('period', '귀속연월 (선택)'), {key:'seizureKind',label:'압류 구분',type:'choice',options:[{value:'', label:'미확인'}, {value:'first',label:'최초 압류'}, {value:'join',label:'참가압류'}, {value:'none',label:'교부청구만'}]}, field('taxItem', '국세 세목'), { ...choice('propertyTax', '해당 부동산에 부과된 세금'), hint: '매각 부동산 자체에 부과된 당해세인지 확인하세요.' }, field('taxpayer', '납세자'), field('statutoryDate', '법정기일', 'date'), field('taxPrincipal', '본세', 'money'), field('surcharge', '가산금 (선택)', 'money'), field('seizureDate', '압류·참가압류 등기일', 'date'), field('collectionRequestDate', '교부청구일', 'date'), field('collectionAmount', '교부청구액 (미입력 시 본세+가산금)', 'money')],
  localTax: [field('period', '귀속연월 (선택)'), {key:'seizureKind',label:'압류 구분',type:'choice',options:[{value:'', label:'미확인'}, {value:'first',label:'최초 압류'}, {value:'join',label:'참가압류'}, {value:'none',label:'교부청구만'}]}, field('taxItem', '지방세 세목'), { ...choice('propertyTax', '해당 부동산에 부과된 세금'), hint: '매각 부동산 자체에 부과된 당해세인지 확인하세요.' }, field('taxpayer', '납세자'), field('statutoryDate', '법정기일', 'date'), field('taxPrincipal', '본세', 'money'), field('surcharge', '가산금 (선택)', 'money'), field('seizureDate', '압류·참가압류 등기일', 'date'), field('collectionRequestDate', '교부청구일', 'date'), field('collectionAmount', '교부청구액 (미입력 시 본세+가산금)', 'money')],
  publicCharge: [field('agency', '부과 기관'), field('legalBasis', '근거 법률·부과 종류'), field('dueDate', '납부기한', 'date'), field('chargePrincipal', '원금', 'money'), field('surcharge', '가산액', 'money'), field('seizureDate', '압류등기일', 'date'), field('collectionRequestDate', '교부청구일', 'date'), choice('hasPreference', '우선변제 규정 확인')],
  pledgeSubrogation: [field('parentClaimId', '연결된 원채권·담보권'), field('registrationDate', '질권·일부 이전 등기일', 'date'), field('registrationReceipt', '등기 접수번호'), field('securedAmount', '피담보채권액', 'money'), field('maximumAmount', '채권최고액', 'money'), field('subrogatedAmount', '대위변제액', 'money'), field('subrogatedDate', '대위변제일', 'date')],
  other: [field('legalBasis', '권리 근거', 'memo'), field('relevantDate', '권리 기준일', 'date'), field('amountLimit', '채권액 상한', 'money')],
};

// The schema is selected by right, never by the order creditors were added.
export const usesClaimReview = (kind: ClaimKindV2) =>
  kind === 'general' || kind === 'provisional' || kind === 'wage' || kind === 'mortgage';
const taxChecks = claimFields.nationalTax.filter(f=>['taxScope','surchargeClaimed','securedTax'].includes(f.key));
export const intakeFields: typeof guidedFields = {
  ...guidedFields,
  publicCharge: [
    ...guidedFields.publicCharge.map((f): FieldDefinition => {
      if (f.key === 'agency') {
        return { ...f, placeholder: '예) 국민건강보험공단, 근로복지공단' };
      }
      if (f.key === 'legalBasis') {
        return { ...f, placeholder: '예) 국민건강보험료, 국민연금보험료, 고용·산재보험료' };
      }
      if (f.key === 'hasPreference') {
        return {
          ...f,
          hint: '국민건강보험법·국민연금법 등 근거 법률에 조세 다음 순위의 우선변제 규정이 있는 경우에만 ‘예’를 선택하세요.',
        };
      }
      if (f.key === 'dueDate') {
        return {
          ...f,
          hint: '담보권 설정일 등과 순위를 비교하는 기준일입니다. 납부기한이 다른 건은 별도로 확인하세요.',
        };
      }
      if (f.key === 'surcharge') {
        return {
          ...f,
          label: '가산액 (선택)',
          hint: '연체금·가산금이 없으면 비워 두세요. 빈칸은 0원으로 계산합니다.',
        };
      }
      if (f.key === 'seizureDate') {
        return {
          ...f,
          label: '압류등기일 (선택)',
          hint: '압류가 없으면 비워 두세요. 첫 개시결정 등기 전 압류를 입력하면 체납 내역 구분 입력이 열립니다.',
        };
      }
      return f;
    }),
    ...seizureFields,
  ],
  jeonse: guidedFields.jeonse.map((f): FieldDefinition => {
    if (f.key === 'propertyScope') {
      return {
        ...f,
        type: 'choice',
        options: [
          { value: '', label: '미확인' },
          { value: '건물 전체', label: '매각 건물 전체' },
          { value: '부분 재원 확정', label: '건물 일부 · 해당 재원과 참가 채권만 입력함' },
          { value: '건물 일부', label: '건물 일부 · 재원 미확정' },
        ],
        hint: '부분 전세권은 미리 배정한 해당 부분의 재원과 참가 채권만 이 사건에 입력하세요. 재원이 미확정이면 배당표를 보류합니다.',
      };
    }
    if (f.key === 'registrationReceipt') {
      return { ...f, hint: '같은 날 설정된 권리는 등기 접수번호를 숫자로 입력하세요.' };
    }
    if (f.key === 'residential') {
      return {
        ...f,
        hint: '주거용 건물 전세권만 자동 배당(당해세 대신 변제 포함)을 지원합니다. 상가·업무용 전세권은 별도 검토합니다.',
      };
    }
    if (f.key === 'survivesSale') {
      return {
        ...f,
        hint: '후순위 전세권이거나 최선순위 전세권이 종기 내 배당요구로 소멸하면 ‘아니오’를 선택하세요. 매수인 인수 시 배당에서 제외·별도 검토합니다.',
      };
    }
    if (f.key === 'alsoTenant') {
      return {
        ...f,
        hint: '주택임대차보호법상 대항력·확정일자·소액임차인 지위를 겸유한 경우 ‘예’를 선택해 별도 검토하세요.',
      };
    }
    return f;
  }),
  commercialTenant: [
    ...guidedFields.commercialTenant.map((f): FieldDefinition => {
      if (f.key === 'monthlyRent') {
        return {
          ...f,
          label: '월 차임 (선택)',
          hint: '부가가치세가 있으면 포함한 월 차임을 입력하세요. 비워 두면 0원으로 계산하며 세액을 별도로 더하지 않습니다.',
        };
      }
      if (f.key === 'rentArrears') {
        return {
          ...f,
          label: '연체 차임 (선택)',
          hint: '보증금에서 공제되며 환산보증금 산정에는 차감하지 않습니다. 비워 두면 0원으로 계산합니다.',
        };
      }
      if (f.key === 'registrationMaintained') {
        return { ...f, label: '사업자등록 유지 여부' };
      }
      if (f.key === 'fixedDateIssuer') {
        return {
          ...f,
          placeholder: '예) 관할 세무서 (강남세무서)',
          hint: '상가건물 임대차보호법상 확정일자는 관할 세무서장이 부여합니다.',
        };
      }
      if (f.key === 'leaseRegistrationDate') {
        return {
          ...f,
          hint: '개시결정 전 임차권등기가 매각으로 소멸하면 당연배당을 검토합니다.',
        };
      }
      return f;
    }),
    choice('priorLease', '선행 임차권등기 후 임차'),
    choice('leaseExtinguished', '본인 임차권등기의 매각 소멸'),
    choice('preservedUntilRegistration', '본인 등기까지 기존 대항요건 유지'),
  ],
  securityRegistration: [
    ...guidedFields.securityRegistration.slice(0, 1),
    field('registrationReceipt', '등기 접수번호', 'text', '같은 날 설정된 권리는 등기 접수번호를 숫자로 입력하세요.'),
    ...guidedFields.securityRegistration.slice(1).map((f): FieldDefinition =>
      f.key === 'isSecurity'
        ? { ...f, hint: '소유권이전 보전가등기(아니오)는 배당 대상이 아니며 매수인 인수 여부를 별도 검토합니다.' }
        : f.key === 'reportDeadline'
          ? { ...f, hint: '비워 두면 사건의 배당요구 종기를 채권신고 기한으로 적용합니다.' }
          : f.key === 'securedAmount'
            ? { ...f, hint: '원금·이자 등 피담보채권 총액 (지연손해금은 이행기 경과 후 1년분 한도 확인)' }
            : f,
    ),
  ],
  pledgeSubrogation: [
    ...guidedFields.pledgeSubrogation,
    {
      key: 'subType',
      label: '질권·대위 유형',
      type: 'choice',
      options: [
        { value: '', label: '선택하세요' },
        { value: 'pledge', label: '근저당권부 질권' },
        { value: 'fullSubrogation', label: '전부대위 (전액 대위변제)' },
        { value: 'partialSubrogation', label: '일부대위 (채권자 우선 원칙)' },
      ],
    },
    choice('priorityAgreement', '일부대위 우선변제 특약 있음'),
    choice('derivativeSeizure', '질권·대위권에 압류·가압류 경합'),
  ],
  general:claimFields.general, provisional:claimFields.provisional, mortgage:claimFields.mortgage, wage:claimFields.wage,
  housingTenant:claimFields.housingTenant.filter(f=>f.key!=='priorityIncluded'),
  nationalTax:[...guidedFields.nationalTax,...taxChecks,...seizureFields],
  localTax:[...guidedFields.localTax,...taxChecks,...seizureFields],
};

export const eventKinds = {
  additionalLoan: '추가 대출 잔존 원금',
  depositIncrease: '보증금 증액',
  wagePeriod: '임금 발생 기간',
  taxPeriod: '세액 건별 기간',
  subrogation: '대위변제',
  other: '기타 금액 변동',
} as const;
export type EventKind = keyof typeof eventKinds;
export const claimEventKinds: Record<ClaimKindV2, readonly EventKind[]> = {
  general: ['other'], provisional: ['other'], mortgage: ['other','additionalLoan'],
  jeonse: ['other'], securityRegistration: ['other'],
  housingTenant: ['depositIncrease', 'other'], commercialTenant: ['depositIncrease', 'other'],
  wage: ['wagePeriod', 'subrogation', 'other'],
  nationalTax: ['taxPeriod', 'other'], localTax: ['taxPeriod', 'other'],
  publicCharge: ['other'], pledgeSubrogation: ['subrogation', 'other'], other: ['other'],
};

export const guidedEventKinds: Record<ClaimKindV2, readonly EventKind[]> = {
  general: ['other'], provisional: ['other'], mortgage: ['other'],
  jeonse: ['other'], securityRegistration: ['other'],
  housingTenant: ['depositIncrease', 'other'], commercialTenant: ['depositIncrease', 'other'],
  wage: ['wagePeriod', 'subrogation', 'other'],
  nationalTax: ['taxPeriod', 'other'], localTax: ['taxPeriod', 'other'],
  publicCharge: ['other'], pledgeSubrogation: ['subrogation', 'other'], other: ['other'],
};

export type ClaimEvent = { id: string; kind: EventKind; amount: string; date: string; note: string; source: string };
export type SurplusRecipient = {
  id: string;
  name: string;
  shareNumerator: string;
  shareDenominator: string;
  role?: string;
};
export type DistributionPoolLink = { poolId: string; registrationDate?: string; registrationReceipt?: string; taxShare?: string };
export type PoolTaxMode = 'ratio' | 'manual';
export type PoolOwnerType = 'debtor' | 'guarantor';
export type DistributionPool = {
  id: string;
  label: string;
  ratio: string;
  salePrice: string;
  otherProceeds: string;
  enforcementCost: string;
  recipient: string;
  recipientRole: string;
  ownerType?: '' | PoolOwnerType;
};
export type DistributionPools = {
  mode: 'manual' | 'ratio';
  pools: DistributionPool[];
  jointConfirmed?: boolean;
};

export type AuctionClaimV2 = {
  poolLinks?: DistributionPoolLink[];
  poolTaxMode?: PoolTaxMode;
  id: string; kind: ClaimKindV2; debtorName: string; debtKey?: string;
  claimedPrincipal: string; claimedInterest: string; claimedCosts: string; amountAsOf: string;
  initialRequestedAmount: string; laterStatementAmount: string; laterStatementDate: string;
  participationRoute: '' | 'auction' | 'demand' | 'registration' | 'other';
  auctionApplicationDate: string; demandDate: string; rightReportDate: string;
  evidenceType: string; evidenceDate: string; evidenceSubmittedDate: string;
  attachmentCaseNumber?: string; titleCaseNumber?: string;
  notes: string; facts: Record<string, Fact>; events: ClaimEvent[];
};
export type AuctionCreditorV2 = { id: string; name: string; claims: AuctionClaimV2[] };
export type AuctionCaseV2 = {
  distributionPools?: DistributionPools;
  tenantFundNeedsSplit?: boolean;
  priorityDate?: string; housingValue?: string; priorityRegion?: string;
  manualDeposit?: string; manualLimit?: string; manualSource?: string;
  version: 2;
  editor?: 'live' | 'guided' | 'unified';
  rules?: Rules;
  exampleNumber?: 1 | 3;
  court: string; caseNumber: string; auctionType: '' | 'compulsory' | 'security' | 'formal'; applicantName: string;
  auctionDivision?: string; fundDetails?: string[]; distributionNotes?: string;
  propertyLabel: string; location: string; buildingType: '' | 'housing' | 'commercial' | 'other';
  ownerName: string; debtorName: string; previousOwnerName: string; ownershipTransferDate: string;
  surplusRecipients?: SurplusRecipient[];
  coOwned: '' | 'yes' | 'no'; shareDetails: string;
  firstRegistrationDate: string; demandDeadline: string; salePaymentDate: string; distributionDate: string;
  salePrice: string; otherProceeds: string; enforcementCost: string;
  creditors: AuctionCreditorV2[];
};

export const emptyAuctionCaseV2 = (): AuctionCaseV2 => ({
  version: 2, court: '', caseNumber: '', auctionType: '', applicantName: '',
  propertyLabel: '', location: '', buildingType: '', ownerName: '', debtorName: '',
  previousOwnerName: '', ownershipTransferDate: '', coOwned: '', shareDetails: '',
  firstRegistrationDate: '', demandDeadline: '', salePaymentDate: '', distributionDate: '',
  salePrice: '', otherProceeds: '', enforcementCost: '', creditors: [],
});
export const emptyGuidedCase = (): AuctionCaseV2 => ({ ...emptyAuctionCaseV2(), otherProceeds: '0', enforcementCost: '0' });
export const emptyAuctionCreditorV2 = (id: string): AuctionCreditorV2 => ({ id, name: '', claims: [] });
export const emptyAuctionClaimV2 = (id: string, kind: ClaimKindV2 = 'general'): AuctionClaimV2 => ({
  id, kind, debtorName: '', claimedPrincipal: '', claimedInterest: '', claimedCosts: '', amountAsOf: '',
  initialRequestedAmount: '', laterStatementAmount: '', laterStatementDate: '', participationRoute: '',
  auctionApplicationDate: '', demandDate: '', rightReportDate: '', evidenceType: '',
  evidenceDate: '', evidenceSubmittedDate: '', notes: '', facts: {}, events: [],
});

const moneyPattern = /^(0|[1-9]\d{0,14})$/;
const positiveIntPattern = /^[1-9]\d{0,9}$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export const propertyLabelLimit = 5000;
export const distributionNotesLimit = 3000;

const validText = (value: unknown, max = 500): value is string => typeof value === 'string' && value.length <= max;
const validMoney = (value: unknown): value is string => validText(value, 15) && (value === '' || moneyPattern.test(value));
function validDate(value: unknown): value is string {
  if (!validText(value, 10)) return false;
  if (value === '') return true;
  if (!datePattern.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
const validId = (value: unknown): value is string => validText(value, 100) && value.length > 0;
const has = (values: readonly string[], value: unknown): boolean => typeof value === 'string' && values.includes(value);

export function validateAuctionCaseV2(value: unknown): value is AuctionCaseV2 {
  return validateLiveCase(value) || validateGuidedCase(value);
}

// Older V2 rows have no editor tag. Validate a whole record against one schema
// so a mix of incompatible facts cannot be saved or silently reinterpreted.
export function validateLiveCase(value: unknown): value is AuctionCaseV2 {
  return validateShape(value, true);
}

export function validateGuidedCase(value: unknown): value is AuctionCaseV2 {
  return validateShape(value, false);
}

function validateShape(value: unknown, live: boolean): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  const unified = data.editor === 'unified';
  if (live) {
    if (data.rules !== undefined || data.exampleNumber !== undefined ||
        (data.editor !== undefined && data.editor !== 'live')) return false;
  } else if (unified) {
    if (!data.rules || data.exampleNumber!==undefined ||
        ['priorityDate','priorityRegion','manualDeposit','manualLimit','manualSource'].some(key=>data[key]!==undefined)) return false;
  } else if ((data.editor !== undefined && data.editor !== 'guided') ||
    (data.exampleNumber !== undefined && data.exampleNumber !== 1 && data.exampleNumber !== 3) ||
    (data.housingValue !== undefined && !data.rules) || ['priorityDate','priorityRegion','manualDeposit','manualLimit','manualSource'].some(key => data[key] !== undefined)) return false;
  if (data.version !== 2 ||
    (data.tenantFundNeedsSplit !== undefined && typeof data.tenantFundNeedsSplit !== 'boolean') ||
    (data.auctionDivision !== undefined && !validText(data.auctionDivision, 20)) ||
    !validText(data.propertyLabel, propertyLabelLimit) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(data.propertyLabel) ||
    (data.distributionNotes !== undefined &&
      (!validText(data.distributionNotes, distributionNotesLimit) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(data.distributionNotes))) ||
    (data.fundDetails !== undefined && (!Array.isArray(data.fundDetails) || data.fundDetails.length !== 4 || !data.fundDetails.every(validMoney))) ||
    (data.priorityDate !== undefined && !validDate(data.priorityDate)) ||
    (data.priorityRegion !== undefined && !has(['', '1', '2', '3', '4', 'manual'], data.priorityRegion)) ||
    (data.manualSource !== undefined && !validText(data.manualSource)) ||
    !['housingValue', 'manualDeposit', 'manualLimit'].every(key => data[key] === undefined || validMoney(data[key])) ||
    !['court', 'caseNumber', 'applicantName', 'location', 'ownerName', 'debtorName', 'previousOwnerName', 'shareDetails'].every(key => validText(data[key], 500)) ||
    !has(['', 'compulsory', 'security', 'formal'], data.auctionType) || !has(['', 'housing', 'commercial', 'other'], data.buildingType) || !has(['', 'yes', 'no'], data.coOwned) ||
    !['ownershipTransferDate', 'firstRegistrationDate', 'demandDeadline', 'salePaymentDate', 'distributionDate'].every(key => validDate(data[key])) ||
    !['salePrice', 'otherProceeds', 'enforcementCost'].every(key => validMoney(data[key])) ||
    !Array.isArray(data.creditors) || data.creditors.length > 100) return false;

  if (data.distributionPools !== undefined) {
    const config = data.distributionPools as DistributionPools;
    if (!unified || !config || !has(['manual', 'ratio'], config.mode) ||
        (config.jointConfirmed !== undefined && typeof config.jointConfirmed !== 'boolean') ||
        !Array.isArray(config.pools) || config.pools.length > 20 ||
        new Set(config.pools.map(pool => pool?.id)).size !== config.pools.length ||
        config.pools.some(pool => !pool || !validId(pool.id) || !validText(pool.label, 80) ||
          !validText(pool.recipient, 200) || !validText(pool.recipientRole, 80) ||
          (pool.ownerType !== undefined && !has(['', 'debtor', 'guarantor'], pool.ownerType)) ||
          ![pool.ratio, pool.salePrice, pool.otherProceeds, pool.enforcementCost].every(validMoney))) return false;
  }

  if (data.rules !== undefined) {
    const rules = data.rules as Rules;
    if (rules?.arrears !== undefined && (!Array.isArray(rules.arrears) || rules.arrears.length > 100 ||
      rules.arrears.some(r => !r || !validDate(r.date) || !validMoney(r.amount) || !validText(r.source)))) return false;
    if (!rules || typeof rules !== 'object' || Array.isArray(rules) ||
        !validDate(rules.date) || !validDate(rules.approval) || !validDate(rules.previousAcquired) ||
        !validMoney(rules.previousLimit) || !validText(rules.source) || !has(zones.map(z => z[0]),rules.zone) ||
        (rules.sample !== undefined && !Object.keys(exampleNames).some(k => (k === '6b' ? k : Number(k)) === rules.sample))) return false;
  }

  if (data.surplusRecipients !== undefined) {
    if (!Array.isArray(data.surplusRecipients) || data.surplusRecipients.length > 50) return false;
    const recipientIds = new Set<string>();
    for (const raw of data.surplusRecipients) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
      const r = raw as Record<string, unknown>;
      if (
        !validId(r.id) ||
        recipientIds.has(r.id) ||
        !validText(r.name, 200) ||
        !validText(r.shareNumerator, 10) ||
        (r.shareNumerator !== '' && !positiveIntPattern.test(r.shareNumerator)) ||
        !validText(r.shareDenominator, 10) ||
        (r.shareDenominator !== '' && !positiveIntPattern.test(r.shareDenominator)) ||
        (r.role !== undefined && !validText(r.role, 100))
      )
        return false;
      recipientIds.add(r.id);
    }
  }

  const creditorIds = new Set<string>();
  let claimCount = 0;
  for (const entry of data.creditors) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
    const creditor = entry as Record<string, unknown>;
    if (!validId(creditor.id) || creditorIds.has(creditor.id) || !validText(creditor.name, 200) || !Array.isArray(creditor.claims) || creditor.claims.length > 30) return false;
    creditorIds.add(creditor.id);
    const claimIds = new Set<string>();
    for (const item of creditor.claims) {
      claimCount++;
      if (claimCount > 200 || !item || typeof item !== 'object' || Array.isArray(item)) return false;
      const claim = item as Record<string, unknown>;
      if (!validId(claim.id) || claimIds.has(claim.id) || !has(Object.keys(claimKinds), claim.kind) ||
        !['debtorName', 'evidenceType'].every(key => validText(claim[key], 200)) ||
        !['attachmentCaseNumber', 'titleCaseNumber'].every(key => claim[key] === undefined || validText(claim[key], 100)) ||
        !validText(claim.notes, 2000) ||
        !['claimedPrincipal', 'claimedInterest', 'claimedCosts', 'initialRequestedAmount', 'laterStatementAmount'].every(key => validMoney(claim[key])) ||
        !['amountAsOf', 'laterStatementDate', 'auctionApplicationDate', 'demandDate', 'rightReportDate', 'evidenceDate', 'evidenceSubmittedDate'].every(key => validDate(claim[key])) ||
        !has(['', 'auction', 'demand', 'registration', 'other'], claim.participationRoute) ||
        (claim.debtKey !== undefined && (!live && !unified || !validText(claim.debtKey,100))) ||
        !claim.facts || typeof claim.facts !== 'object' || Array.isArray(claim.facts) ||
        !Array.isArray(claim.events) || claim.events.length > 100) return false;
      if (claim.poolLinks !== undefined) {
        const links = claim.poolLinks as DistributionPoolLink[];
        const tax = claim.kind === 'localTax' || claim.kind === 'nationalTax';
        if (!data.distributionPools || !Array.isArray(links) || links.length > 20 ||
            new Set(links.map(link => link?.poolId)).size !== links.length ||
            links.some(link => !link || !validId(link.poolId) ||
              (link.registrationDate !== undefined && !validDate(link.registrationDate)) ||
              (link.registrationReceipt !== undefined && !validText(link.registrationReceipt, 100)) ||
              (link.taxShare !== undefined && (!tax || !validMoney(link.taxShare))))) return false;
      }
      if (claim.poolTaxMode !== undefined && (!data.distributionPools ||
          (claim.kind !== 'localTax' && claim.kind !== 'nationalTax') ||
          !has(['ratio', 'manual'], claim.poolTaxMode) ||
          !Array.isArray(claim.poolLinks) || claim.poolLinks.length < 2)) return false;
      claimIds.add(claim.id);
      const allowed = new Map((unified ? intakeFields : live ? claimFields : guidedFields)[claim.kind as ClaimKindV2].map(def => [def.key, def]));
      for (const [key, raw] of Object.entries(claim.facts)) {
        const definition = allowed.get(key);
        if (!definition || !raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
        const fact = raw as Record<string, unknown>;
        if (!has(['unknown', 'verified', 'notApplicable'], fact.status) || !validText(fact.source, 500) || !validText(fact.value, 2000)) return false;
        if (definition.type === 'money' && !validMoney(fact.value)) return false;
        if (definition.type === 'date' && !validDate(fact.value)) return false;
        if (definition.type === 'choice' && !has((definition.options || []).map(option => option.value), fact.value)) return false;
      }
      const eventIds = new Set<string>();
      for (const raw of claim.events) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
        const event = raw as Record<string, unknown>;
        if (!validId(event.id) || eventIds.has(event.id) || !has((live || (unified && usesClaimReview(claim.kind as ClaimKindV2)) ? claimEventKinds : guidedEventKinds)[claim.kind as ClaimKindV2], event.kind) ||
          !validMoney(event.amount) || !validDate(event.date) || !validText(event.note, 500) || !validText(event.source, 500)) return false;
        eventIds.add(event.id);
      }
    }
  }
  return new TextEncoder().encode(JSON.stringify(value)).length <= 1_000_000;
}
