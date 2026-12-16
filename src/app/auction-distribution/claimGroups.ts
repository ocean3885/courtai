import type { ClaimKindV2, FieldDefinition } from '@/lib/auction-distribution-v2';

type SplitSpec = {
  essential: readonly string[];
  advanced: readonly string[];
  omitted?: readonly string[];
};

const splitSpecs: Partial<Record<ClaimKindV2, SplitSpec>> = {
  housingTenant: {
    essential: ['depositAmount', 'rentArrears', 'deliveryDate', 'moveInDate', 'fixedDate'],
    advanced: [
      'leaseRegistrationDate',
      'household',
      'possessionMaintained',
      'registrationMaintained',
      'priorLease',
      'corporate',
      'leaseExtinguished',
      'preservedUntilRegistration',
    ],
    omitted: ['contractDate'],
  },
  commercialTenant: {
    essential: ['depositAmount', 'monthlyRent', 'rentArrears', 'deliveryDate', 'businessApplicationDate', 'fixedDate'],
    advanced: ['leaseRegistrationDate', 'possessionMaintained', 'registrationMaintained'],
    omitted: ['contractDate', 'fixedDateIssuer'],
  },
  nationalTax: {
    essential: [
      'taxItem',
      'propertyTax',
      'statutoryDate',
      'taxPrincipal',
      'surcharge',
      'collectionAmount',
      'collectionRequestDate',
      'seizureKind',
      'seizureDate',
    ],
    advanced: ['taxpayer', 'taxScope', 'surchargeClaimed', 'securedTax'],
    omitted: ['period'],
  },
  localTax: {
    essential: [
      'taxItem',
      'propertyTax',
      'statutoryDate',
      'taxPrincipal',
      'surcharge',
      'collectionAmount',
      'collectionRequestDate',
      'seizureKind',
      'seizureDate',
    ],
    advanced: ['taxpayer', 'taxScope', 'surchargeClaimed', 'securedTax'],
    omitted: ['period'],
  },
  provisional: {
    essential: ['registrationDate', 'registrationReceipt', 'faceAmount', 'paymentProof'],
    advanced: ['openingReceipt', 'demandFiled', 'convertedToExecution', 'titleSubmittedDate', 'titleAttached'],
    omitted: ['underlyingRight', 'titleObtainedDate', 'ordinaryRight', 'ordinaryDebt', 'reported', 'depositStatus'],
  },
  general: {
    essential: ['calculateInterest', 'interestRate', 'interestStart', 'interestEnd'],
    advanced: ['limited', 'extension', 'titleObtainedDate'],
    omitted: [
      'titleType',
      'executoryCopy',
      'ordinaryRight',
      'principalOnly',
      'interestAllowed',
      'costAllowed',
      'applicationWording',
    ],
  },
  wage: {
    essential: [
      'lastThreeMonths',
      'lastThreeYearsRetirement',
      'injuryCompensation',
      'otherWages',
      'delayDamages',
      'delayTitle',
      'subrogatedAmount',
      'paymentDate',
    ],
    advanced: ['employerName', 'registrationDate', 'faceAmount', 'paymentProof', 'subrogatedBy', 'agencyProof'],
    omitted: [
      'hireDate',
      'retirementDate',
      'employerOwnerRelation',
      'employerProperty',
      'workerProof',
      'employerConfirmed',
      'wageEvidence',
    ],
  },
  jeonse: {
    essential: ['registrationDate', 'registrationReceipt', 'depositAmount'],
    advanced: ['survivesSale', 'alsoTenant', 'residential'],
    omitted: ['propertyScope'],
  },
  publicCharge: {
    essential: ['dueDate', 'chargePrincipal', 'surcharge', 'collectionRequestDate', 'seizureDate'],
    advanced: ['hasPreference'],
    omitted: ['agency', 'legalBasis'],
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
  const omitted = new Set(spec.omitted || []);
  const used = new Set<string>();

  const pick = (keys: readonly string[]) => {
    const out: FieldDefinition[] = [];
    for (const key of keys) {
      if (omitted.has(key)) continue;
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
    if (!omitted.has(field.key) && !used.has(field.key)) {
      advanced.push(field);
    }
  }

  return { essential, advanced };
}
