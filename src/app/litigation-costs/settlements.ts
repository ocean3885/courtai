import { type Party, type Stage } from './caseInput';
import { add, burden, fraction, nothing, resolveRuleRoutes, subtract, truncateWon, type Amount, type reviewCosts } from './costReview';
import { type reviewApplicationCosts } from './applicationCosts';
import { relationKey } from './relationIndex';
import { hasPartialCounter } from './calculationSupport';
import { counterPartyIds } from './appealCounter';

function truncateTens(amount: Amount): Amount {
  return fraction(amount.n / (amount.d * 10n) * 10n);
}

export function absoluteAmount(amount: Amount): Amount {
  return amount.n < BigInt(0) ? subtract(nothing, amount) : amount;
}

function cannotRecover(stages: Stage[], owner: string, debtor: string): boolean {
  const relevant = stages.map((stage, index) => ({ stage, index }))
    .filter(({ stage }) => stage.members[owner] && stage.members[debtor]);
  if (!relevant.length) return false;
  try {
    return relevant.every(({ stage, index }) => {
      const filingIds = counterPartyIds(stage);
      const claims = stage.counter && (!filingIds || filingIds.includes(owner) && filingIds.includes(debtor)) ? ['본소', '반소'] as const : ['본소'] as const;
      return claims.every(claim => {
        const routes = resolveRuleRoutes(stages, index, owner, undefined, claim).filter(r => r.debtor === debtor);
        return routes.length > 0 && routes.every(r => burden(r.rule, r.rule.left.includes(owner)).n === BigInt(0));
      });
    });
  } catch {
    // Missing or conflicting orders cannot establish a zero recovery amount.
    return false;
  }
}

// Missing expenses remain unknown unless every applicable order establishes
// that this respondent cannot recover from this applicant at any stage.
export function settleCosts(
  parties: Party[],
  main: ReturnType<typeof reviewCosts>,
  application: ReturnType<typeof reviewApplicationCosts>,
  stages: Stage[] = [],
) {
  const beforeOffset = hasPartialCounter(stages);
  const mainAmounts = new Map<string, Amount>(), applicationAmounts = new Map<string, Amount>();
  const relationships = new Set<string>();
  for (const [lines, amounts] of [[main.lines, mainAmounts], [application.lines, applicationAmounts]] as const) {
    for (const line of lines) {
      const key = relationKey(line.owner, line.debtor);
      amounts.set(key, add(amounts.get(key) ?? nothing, line.amount));
      relationships.add(key);
      relationships.add(relationKey(line.debtor, line.owner));
    }
  }
  application.unallocatedRelations?.forEach(key => relationships.add(key));
  const total = (owner: string, debtor: string) => mainAmounts.get(relationKey(owner, debtor)) ?? nothing;
  return parties.filter(p => p.group === '신청인').flatMap(a =>
    parties.filter(b => b.group === '피신청인' && relationships.has(relationKey(a.id, b.id))).map(b => {
      const forward = total(a.id, b.id);
      const reverse = total(b.id, a.id);
      const net = subtract(forward, reverse);
      const applicationAmount = applicationAmounts.get(relationKey(a.id, b.id)) ?? nothing;
      const applicationUnallocated = application.unallocatedRelations?.has(relationKey(a.id, b.id)) ?? false;
      // The worked partial-counterclaim case includes application costs in
      // the applicant's recovery and truncates each direction before offset.
      const grossForward = add(forward, applicationAmount);
      const offset = beforeOffset ? { forward: truncateTens(grossForward), reverse: truncateTens(reverse) } : undefined;
      const combinedAmount = offset ? subtract(offset.forward, offset.reverse) : add(net, applicationAmount);
      const respondentRecoveryExcluded = !main.ownerTotals.has(b.id) && cannotRecover(stages, b.id, a.id);
      const respondentAssumedZero = !main.ownerTotals.has(b.id) && !respondentRecoveryExcluded;
      let missing = '';
      if (main.errors.length || application.errors.length) missing = '비용과 부담 주문의 입력 오류를 확인하세요.';
      else if (!main.ownerTotals.has(a.id)) missing = '신청인 지출 비용을 입력하세요. 반영할 비용이 없으면 0원을 입력하세요.';
      const negative = combinedAmount.n < BigInt(0);
      const exactPayable = absoluteAmount(combinedAmount);
      const payable = offset ? exactPayable : truncateWon(exactPayable);
      return { a, b, forward, reverse, net, applicationAmount, applicationUnallocated, combinedAmount, missing,
        applicantEntered: main.ownerTotals.has(a.id), respondentEntered: main.ownerTotals.has(b.id),
        respondentRecoveryExcluded, respondentAssumedZero,
        negative, payer: negative ? a : b, receiver: negative ? b : a,
        payable, offset, discarded: offset
          ? add(subtract(grossForward, offset.forward), subtract(reverse, offset.reverse))
          : subtract(exactPayable, payable) };
    }),
  );
}
