import { isUnchallengedCassationClaim } from './appealValues';
import { counterPartyIds } from './appealCounter';
import { summarizeOrders } from './burdenOrders';
import { isApplicantSideParty, type Party, type Stage } from './caseInput';
import { claimOpponentIds } from './relationValues';

// A missing pair is a review hint. Independent claims do not necessarily link every participant.
export function orderCoverage(stages: Stage[], parties: Party[]) {
  const summary = summarizeOrders(stages, parties);
  const groups = stages.flatMap((stage, index) => {
    const participants = parties.filter(p => stage.members[p.id]);
    const claims = stage.counter ? ['본소', '반소'] as const : ['본소'] as const;
    return claims.flatMap(claim => {
      if (isUnchallengedCassationClaim(stage, claim)) return [];
      const ids = claim === '반소' ? counterPartyIds(stage, parties) : undefined;
      const eligible = ids ? participants.filter(p => ids.includes(p.id)) : participants;
      const opponents = eligible.filter(p => !isApplicantSideParty(p));
      const rows = summary.rows.filter(row => row.stage === index && (row.claim ?? '본소') === claim);
      const pair = (a: string, b: string) => JSON.stringify([a, b]);
      const assigned = new Set(rows.map(row => pair(row.owner, row.opponent)));
      const sources = [...new Set(rows.map(row => row.source))];
      const missing: [Party, Party][] = [];
      let total = 0;
      for (const owner of eligible.filter(isApplicantSideParty)) {
        const allowed = claimOpponentIds(stage, owner.id, parties, claim);
        for (const opponent of opponents) {
          if (allowed && !allowed.has(opponent.id)) continue;
          total++;
          if (!assigned.has(pair(owner.id, opponent.id))) missing.push([owner, opponent]);
        }
      }
      return [{ index, claim, sources, total, missing }];
    });
  });
  return { groups, issues: summary.issues };
}
