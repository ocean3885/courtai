import { prepareCaseForReview } from './prepare';
import { baseline, catalogLabel, type Catalog } from './standards';
import { validateAuctionCaseV2, type AuctionCaseV2 } from '../auction-distribution-v2';
import { validateAuctionCaseData } from '../auction-distribution';
import { reviewDistribution } from './review';
import { ruleVersion, timeline } from './rules';

export function snapshot(input: AuctionCaseV2, catalog:Catalog=baseline) {
  const { draft, issues, reviews, available, cost, proceeds, pools, sharedTax, sharedTaxes } = reviewDistribution(prepareCaseForReview(input),catalog);
  const payload = { ruleVersion:ruleVersion+' · '+catalogLabel(catalog), catalogRevision:catalog.revision, timeline:timeline(input), available, cost, proceeds, issues, reviews, draft:draft || null,
    ...(sharedTax && { sharedTax }),
    ...(sharedTaxes?.length && { sharedTaxes }),
    ...(pools && { pools: pools.map(({ id, label, recipient, joint, joints, sharedAllocations, result }) => ({
      id, label, recipient, joint,
      ...(joints?.length && { joints }),
      ...(sharedAllocations?.length && { sharedAllocations }),
      result: { available: result.available, proceeds: result.proceeds, cost: result.cost, issues: result.issues,
        taxAllocation: result.taxAllocation,
        ...(result.taxAllocations?.length && { taxAllocations: result.taxAllocations }),
        draft: draft ? result.draft : null },
    })) }),
  };
  return JSON.parse(JSON.stringify(payload, (_, value) => typeof value === 'bigint' ? value.toString() : value));
}

// V3 is a separate envelope so upgrading never overwrites a V2 row.
// Only inputs are trusted after validation. The API computes the frozen report.
export function prepareSave(body: unknown, catalog:Catalog=baseline) {
  if (validateAuctionCaseData(body) || (validateAuctionCaseV2(body) && !body.rules)) return body;
  if (!body || typeof body !== 'object' || !('version' in body) || body.version !== 3 || !('input' in body)) return;
  const input = body.input;
  if (!validateAuctionCaseV2(input) || !input.rules) return;
  return {version:3 as const, court:input.court, caseNumber:input.caseNumber, propertyLabel:input.propertyLabel,
    input, snapshot:snapshot(input,catalog)};
}
