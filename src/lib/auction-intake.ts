import { isTax, showTaxField } from './tax-review';
import { visibleWageField } from './wage-review';
import { reviewTenant } from './tenant-review';
import { visibleMortgageFields, mortgageValue } from './mortgage-fields';
import {
  claimFields,
  emptyAuctionClaimV2,
  type AuctionCaseV2,
  type AuctionClaimV2,
  type ClaimKindV2,
} from './auction-distribution-v2';

export function parseWon(text: string): string | null {
  const raw = text.trim();
  if (!raw) return '';
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)\s*원?$/.test(raw)) return null;
  const digits = raw.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '');
  return digits.length <= 15 ? digits : null;
}

export function readWon(value: string) {
  if (!value) return '';
  if (value === '0') return '0원';
  return (
    ['조', '억', '만', '']
      .map((unit, i) => {
        const n = Number(value.padStart(16, '0').slice(i * 4, i * 4 + 4));
        return n ? n.toLocaleString('ko-KR') + unit : '';
      })
      .filter(Boolean)
      .join(' ') + '원'
  );
}

export function newClaim(data: AuctionCaseV2, kind: ClaimKindV2) {
  const base = {
    ...emptyAuctionClaimV2(crypto.randomUUID(), kind),
    debtorName: data.debtorName.length <= 200 ? data.debtorName : '',
    amountAsOf: kind === 'mortgage' ? '' : data.distributionDate,
  };
  if (kind === 'mortgage') {
    const preset = (value: string) => ({ value, status: 'verified' as const, source: '' });
    return {
      ...base,
      facts: {
        mortgageType: preset('maximum'),
        extinguished: preset('yes'),
        ownAuction: preset('no'),
        partialTransfer: preset('no'),
        statementFiled: preset('yes'),
        jointMortgage: preset('no'),
      },
    };
  }
  if (kind === 'housingTenant') {
    const preset = (value: string) => ({ value, status: 'verified' as const, source: '' });
    return {
      ...base,
      facts: {
        possessionMaintained: preset('yes'),
        registrationMaintained: preset('yes'),
        priorLease: preset('no'),
        corporate: preset('no'),
      },
    };
  }
  if (kind === 'commercialTenant') {
    const preset = (value: string) => ({ value, status: 'verified' as const, source: '' });
    return {
      ...base,
      facts: {
        possessionMaintained: preset('yes'),
        registrationMaintained: preset('yes'),
        priorLease: preset('no'),
      },
    };
  }
  if (kind === 'nationalTax' || kind === 'localTax') {
    const preset = (value: string) => ({ value, status: 'verified' as const, source: '' });
    const ownerName = data.ownerName.trim();
    return {
      ...base,
      facts: {
        ...(ownerName ? { taxpayer: preset(ownerName) } : {}),
        taxScope: preset(data.ownershipTransferDate ? 'changed' : 'current'),
        securedTax: preset('no'),
        seizureKind: preset('none'),
      },
    };
  }
  if (kind === 'provisional') {
    const preset = (value: string) => ({ value, status: 'verified' as const, source: '' });
    return {
      ...base,
      facts: {
        ordinaryRight: preset('yes'),
        convertedToExecution: preset('no'),
        reported: preset('no'),
      },
    };
  }
  if (kind === 'general') {
    const preset = (value: string) => ({ value, status: 'verified' as const, source: '' });
    return {
      ...base,
      participationRoute: 'demand' as const,
      facts: {
        executoryCopy: preset('yes'),
        ordinaryRight: preset('yes'),
        principalOnly: preset('no'),
        limited: preset('no'),
        calculateInterest: preset('no'),
      },
    };
  }
  if (kind === 'wage') {
    return {
      ...base,
      participationRoute: 'demand' as const,
    };
  }
  if (kind === 'securityRegistration') {
    return {
      ...base,
      facts: {
        isSecurity: { value: 'yes', status: 'verified' as const, source: '' },
      },
    };
  }
  if (kind === 'pledgeSubrogation') {
    return {
      ...base,
      facts: {
        derivativeSeizure: { value: 'no', status: 'verified' as const, source: '' },
      },
    };
  }
  if (kind === 'jeonse') {
    const preset = (value: string) => ({ value, status: 'verified' as const, source: '' });
    return {
      ...base,
      facts: {
        ...(data.buildingType !== 'commercial' ? { residential: preset('yes') } : {}),
        survivesSale: preset('no'),
        alsoTenant: preset('no'),
        propertyScope: preset('건물 전체'),
      },
    };
  }
  return base;
}

export function missingFields(claim: AuctionClaimV2, data?: AuctionCaseV2) {
  const fields: string[] = [];
  if (claim.kind === 'housingTenant') {
    const { priorityIncluded, depositAmount } = claim.facts;
    if (data && !priorityIncluded?.value) {
      const review = reviewTenant(data, claim);
      if (review.small.status === 'review') {
        for (const [key, label] of Object.entries({
          deliveryDate: '주택 인도·점유 시작일',
          moveInDate: '전입신고일',
          possessionMaintained: '점유 유지 여부',
          registrationMaintained: '전입 유지 여부',
          priorLease: '선행 임차권등기 후 임차',
          corporate: '법인 임차인',
        })) {
          if (!claim.facts[key]?.value || claim.facts[key].status === 'notApplicable') fields.push(label);
        }
        if (!claim.demandDate && review.entry.status === 'review') fields.push('배당요구일');
      }
    } else if (!priorityIncluded?.value || priorityIncluded.status === 'notApplicable')
      fields.push('최우선변제 검토 대상에 포함');
    if (priorityIncluded?.value !== 'no' && (!Number(depositAmount?.value) || depositAmount.status === 'notApplicable'))
      fields.push('보증금');
  } else if (claim.kind === 'mortgage') {
    const required = [
      'mortgageType',
      'registrationDate',
      'ownAuction',
      'extinguished',
      'partialTransfer',
      'statementFiled',
      'maximumAmount',
      'registeredPrincipal',
      'securedPrincipal',
      'contractInterest',
      'delayInterest',
      'penalty',
      'scope',
      'requestedPrincipal',
    ];
    if (claim.facts.statementFiled?.value === 'yes' && !claim.laterStatementDate) fields.push('채권계산서 제출일');
    if (claim.facts.ownAuction?.value === 'yes' && claim.facts.scope?.value === 'fixed' && !claim.initialRequestedAmount)
      fields.push('최초 신청액');
    if (
      mortgageValue(claim, 'mortgageType') === 'ordinary' &&
      (Number(mortgageValue(claim, 'contractInterest')) > 0 || Number(mortgageValue(claim, 'penalty')) > 0) &&
      !mortgageValue(claim, 'interestRegistered')
    )
      fields.push('이자·위약금 등기(등록) 여부');
    for (const f of visibleMortgageFields(claim, '')) {
      if (required.includes(f.key) && !mortgageValue(claim, f.key)) fields.push(f.label);
    }
  } else if (isTax(claim.kind)) {
    const tenant = !!data?.creditors.some((c) => c.claims.some((q) => q.kind === 'housingTenant'));
    for (const def of claimFields[claim.kind]) {
      if (!showTaxField(claim, def.key, tenant) || def.key === 'covered' || def.key === 'collectionRequestDate') continue;
      if (!claim.facts[def.key]?.value || claim.facts[def.key].status === 'notApplicable') fields.push(def.label);
    }
  } else if (claim.kind === 'wage') {
    if (!claim.participationRoute) fields.push('배당 참가 경로');
    if (claim.participationRoute === 'demand' && !claim.demandDate) fields.push('배당요구일');
    for (const f of claimFields.wage) {
      if (!visibleWageField(claim, f.key) || ['hireDate', 'retirementDate', 'employerOwnerRelation'].includes(f.key))
        continue;
      if (!claim.facts[f.key]?.value || claim.facts[f.key].status === 'notApplicable') fields.push(f.label);
    }
    if (!claim.evidenceType) fields.push('증빙 종류');
    if (!claim.evidenceSubmittedDate) fields.push('증빙 제출일');
  } else if (claim.kind === 'provisional' && data?.editor === 'unified') {
    if (claim.facts.reported?.value === 'yes' && !claim.claimedPrincipal) fields.push('실제 신고 원금');
    if (data.firstRegistrationDate && (claim.facts.registrationDate?.value || '') > data.firstRegistrationDate &&
      claim.facts.demandFiled?.value !== 'no' && !claim.demandDate) fields.push('가압류 배당요구일');
  } else if (!claim.claimedPrincipal) fields.push('신고 원금');
  return fields;
}

export function tenantChecks(data: AuctionCaseV2, claim: AuctionClaimV2) {
  const f = claim.facts;
  const entry = f.moveInDate?.value;
  const delivery = f.deliveryDate?.value;
  const start = data.firstRegistrationDate;
  const demand = claim.demandDate;
  const deadline = data.demandDeadline;
  const maintained = (key: string) => f[key]?.value === 'yes' && f[key].status === 'verified';
  return [
    [
      '인도·전입',
      !entry || !delivery || !start
        ? '날짜 확인 필요'
        : entry < start && delivery < start
          ? '개시결정 등기일 전 입력'
          : '등기일과 선후 검토',
    ],
    [
      '점유·전입 유지',
      maintained('possessionMaintained') && maintained('registrationMaintained') ? '유지 확인' : '확인 필요',
    ],
    ['배당요구', !demand || !deadline ? '기일·참가 경로 확인' : demand <= deadline ? '종기 이내' : '종기 경과'],
    ['확정일자', f.fixedDate?.value || '잔여 보증금 순위 검토 필요'],
  ];
}
