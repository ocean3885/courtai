import type { ClaimKindV2 } from '@/lib/auction-distribution-v2';
export { prepareCaseForReview } from '@/lib/auction/prepare';

export const supportedClaimKinds: readonly ClaimKindV2[] = [
  'mortgage',
  'housingTenant',
  'commercialTenant',
  'nationalTax',
  'localTax',
  'provisional',
  'general',
  'wage',
  'jeonse',
  'publicCharge',
];
