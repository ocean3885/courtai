import { seizureFields } from '@/lib/auction/seizure';
import type { ClaimKindV2, FieldDefinition } from '@/lib/auction-distribution-v2';

type SplitSpec = {
  essential: readonly string[];
  advanced: readonly string[];
};

const taxFields: SplitSpec = {
  essential: [
    'taxItem',
    'statutoryDate',
    'taxPrincipal',
    'surcharge',
    'collectionRequestDate',
    'seizureKind',
    'seizureDate',
    'propertyTax',
    'surchargeClaimed',
    'collectionAmount',
    'taxpayer',
    'taxScope',
    'securedTax',
    'period',
    ...seizureFields.map(f=>f.key),
  ],
  advanced: [],
};

const splitSpecs: Partial<Record<ClaimKindV2, SplitSpec>> = {
  housingTenant: {
    essential: [
      'depositAmount',
      'deliveryDate',
      'moveInDate',
      'fixedDate',
      'rentArrears',
      'leaseRegistrationDate',
      'leaseExtinguished',
      'preservedUntilRegistration',
      'possessionMaintained',
      'registrationMaintained',
      'priorLease',
      'corporate',
      'household',
      'contractDate',
    ],
    advanced: [],
  },
  commercialTenant: {
    essential: [
      'depositAmount',
      'monthlyRent',
      'rentArrears',
      'deliveryDate',
      'businessApplicationDate',
      'fixedDate',
      'fixedDateIssuer',
      'possessionMaintained',
      'registrationMaintained',
      'leaseRegistrationDate',
      'leaseExtinguished',
      'preservedUntilRegistration',
      'priorLease',
    ],
    advanced: ['contractDate'],
  },
  securityRegistration: {
    essential: ['registrationDate', 'isSecurity', 'reportDate', 'reportDeadline', 'securedAmount'],
    advanced: ['reportNoticeDate', 'registrationReceipt'],
  },
  nationalTax: taxFields,
  localTax: taxFields,
  provisional: {
    essential: [
      'registrationDate',
      'faceAmount',
      'reported',
      'demandFiled',
      'registrationReceipt',
      'openingReceipt',
      'titleSubmittedDate',
      'titleObtainedDate',
      'paymentProof',
      'titleAttached',
      'underlyingRight',
      'ordinaryRight',
      'convertedToExecution',
      'depositStatus',
    ],
    advanced: [],
  },
  general: {
    essential: [
      'titleType',
      'titleObtainedDate',
      'executoryCopy',
      'ordinaryRight',
      'principalOnly',
      'calculateInterest',
      'limited',
      'interestAllowed',
      'costAllowed',
      'interestRate',
      'interestStart',
      'interestEnd',
      'extension',
      'applicationWording',
    ],
    advanced: [],
  },
  wage: {
    essential: [
      'employerName',
      'employerProperty',
      'workerProof',
      'registrationDate',
      'faceAmount',
      'paymentProof',
      'lastThreeMonths',
      'lastThreeYearsRetirement',
      'injuryCompensation',
      'otherWages',
      'delayDamages',
      'delayTitle',
      'subrogatedAmount',
      'subrogatedBy',
      'paymentDate',
      'agencyProof',
    ],
    advanced: ['hireDate', 'retirementDate', 'employerOwnerRelation'],
  },
  jeonse: {
    essential: [
      'registrationDate',
      'registrationReceipt',
      'depositAmount',
      'residential',
      'survivesSale',
      'alsoTenant',
      'propertyScope',
    ],
    advanced: [],
  },
  publicCharge: {
    essential: [
      'agency',
      'legalBasis',
      'hasPreference',
      'dueDate',
      'chargePrincipal',
      'surcharge',
      'collectionRequestDate',
      'seizureDate',
    ...seizureFields.map(f=>f.key),
    ],
    advanced: [],
  },
  pledgeSubrogation: {
    essential: [
      'parentClaimId',
      'subType',
      'registrationDate',
      'securedAmount',
      'maximumAmount',
      'subrogatedAmount',
      'priorityAgreement',
      'derivativeSeizure',
    ],
    advanced: ['registrationReceipt', 'subrogatedDate'],
  },
};

export function splitEssentialAndAdvanced(
  kind: ClaimKindV2,
  fields: readonly FieldDefinition[],
): { essential: FieldDefinition[]; advanced: FieldDefinition[] } {
  const spec = splitSpecs[kind];
  if (!spec) {
    return { essential: [...fields], advanced: [] };
  }

  const byKey = new Map(fields.map((field) => [field.key, field]));
  const used = new Set<string>();

  const pick = (keys: readonly string[]) => {
    const out: FieldDefinition[] = [];
    for (const key of keys) {
      const def = byKey.get(key);
      if (def) {
        out.push(def);
        used.add(key);
      }
    }
    return out;
  };

  const essential = pick(spec.essential);
  const advanced = pick(spec.advanced);

  for (const field of fields) {
    if (!used.has(field.key)) {
      advanced.push(field);
    }
  }

  return { essential, advanced };
}
