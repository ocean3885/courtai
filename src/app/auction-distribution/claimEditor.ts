import { claimKinds, type AuctionClaimV2, type AuctionCreditorV2 } from '@/lib/auction-distribution-v2';
import { makeParentRef } from '@/lib/auction/derivative';

export const taxItem = (q: AuctionClaimV2) => q.kind === 'nationalTax' || q.kind === 'localTax';

export function claimList(creditors: AuctionCreditorV2[]) {
  return creditors.flatMap((owner, ownerIndex) => owner.claims.map((claim, index) => ({
    owner, ownerIndex, claim, index, key: JSON.stringify([owner.id, claim.id]),
    title: claim.facts.taxItem?.value || claimKinds[claim.kind],
  }))).map((row, i) => ({ ...row, number: i + 1 }));
}

export function copyClaim(source: AuctionClaimV2): AuctionClaimV2 {
  const copy = structuredClone(source);
  copy.id = crypto.randomUUID();
  copy.events.forEach(event => { event.id = crypto.randomUUID(); });
  delete copy.debtKey;
  delete copy.facts.parentClaimId;
  if (copy.kind === 'mortgage' && copy.facts.partialTransfer?.value === 'yes') delete copy.facts.partialTransfer;
  return copy;
}

export function removeClaim(creditors: AuctionCreditorV2[], owner: AuctionCreditorV2, id: string) {
  const claims = owner.claims.filter(q => q.id !== id);
  return creditors.flatMap(c => c !== owner ? [c] : claims.length ? [{ ...c, claims }] : []);
}

// Older records can hold unrelated claims under one name. Split only on a name edit,
// retaining calculation order and the original mortgage references.
export function renameClaim(creditors: AuctionCreditorV2[], owner: AuctionCreditorV2, index: number, name: string) {
  const claim = owner.claims[index];
  const group = taxItem(claim) ? owner.claims.filter(taxItem) : [claim];
  if (group.length === owner.claims.length) {
    return { creditors: creditors.map(c => c === owner ? { ...c, name } : c), id: owner.id, index };
  }
  const refs = new Map<string, string>();
  const id = crypto.randomUUID();
  const segments: AuctionCreditorV2[] = [];
  let selectedIndex = 0;
  for (const q of owner.claims) {
    const selected = group.includes(q);
    let segment = segments.at(-1);
    if (!segment || (segment.id === id) !== selected) {
      segment = { id: selected ? id : crypto.randomUUID(), name: selected ? name : owner.name, claims: [] };
      segments.push(segment);
    }
    if (q === claim) selectedIndex = segment.claims.length;
    if (q.kind === 'mortgage') refs.set(makeParentRef(owner.id,q.id), makeParentRef(segment.id,q.id));
    segment.claims.push(q);
  }
  const next = creditors.flatMap(c => c === owner ? segments : [c]);
  if (next.length > 100 || segments.filter(c => c.id === id).length > 1) return;
  return { id, index: selectedIndex, creditors: next.map(c => ({ ...c, claims: c.claims.map(q => {
    const parent = q.facts.parentClaimId;
    const value = parent && refs.get(parent.value);
    return value ? { ...q, facts: { ...q.facts, parentClaimId: { ...parent, value } } } : q;
  }) })) };
}

// Start from an empty claim so dates, proof, amounts and payments stay worker-specific.
export function nextWorker(fresh: AuctionClaimV2, previous: AuctionClaimV2): AuctionClaimV2 {
  const facts: AuctionClaimV2['facts'] = {};
  for (const key of ['employerName', 'employerProperty']) {
    const fact = previous.facts[key];
    if (fact?.value) facts[key] = { ...fact };
  }
  return { ...fresh, participationRoute: 'demand', facts };
}
