import { costOwnerIds, type Cost, type Party, type PartySide, type Stage } from './caseInput';
import { add, allocationMemberValue, expenseNet, fraction, inferredCostClaim, money, reviewCosts } from './costReview';
import { stampScopes, syncTotalStampOwners } from './stampCosts';

// Conversion is optional. Keep saved rows when their exact allocation cannot be represented by one total.
export function convertTotalStampCosts(costs: Cost[], stage: Stage, stages: Stage[], parties: Party[], side: PartySide): { cost?: Cost; reason?: string } {
  const keep = { reason: '기존 내역의 개별 설정을 보존하기 위해 현재 입력 방식을 유지합니다.' };
  if (!costs.length) return keep;
  try {
    const first = costs[0];
    const method = (cost: Cost) => cost.method === '소가 비율' ? '안분' : cost.method;
    if (costs.some(cost => method(cost) !== method(first) ||
      (['ruleId', 'mainRuleId', 'counterRuleId', 'opponentMethod'] as const).some(key => cost[key] !== first[key]))) return keep;
    const scopes = stampScopes(stage, parties, side);
    const allocation: NonNullable<Cost['stampAllocation']> = { amounts: { main: '0', counter: '0' }, partyValues: {} };
    const seen = new Set<string>();
    let paid = BigInt(0), refund = BigInt(0), recognized = BigInt(0);
    for (const cost of costs) {
      const claim = inferredCostClaim(cost, stage, parties);
      const scope = scopes.find(scope => scope.claim === claim && (!cost.appealPart || scope.appealPart === cost.appealPart));
      const owners = costOwnerIds(cost);
      if (!scope || seen.has(scope.key) || owners.length !== scope.ownerIds.length || owners.some(id => !scope.ownerIds.includes(id))) return keep;
      seen.add(scope.key);
      const key = claim === '본소' ? 'main' : 'counter';
      const net = expenseNet(cost);
      allocation.amounts![key] = net.toString();
      if (owners.length > 1 && method(cost) !== '균분') {
        const values: Record<string, string> = {};
        for (const id of owners) {
          const party = parties.find(p => p.id === id);
          const value = party ? allocationMemberValue(stage, party) : null;
          if (value === null) return keep;
          values[id] = value.toString();
        }
        allocation.partyValues![key] = values;
      }
      paid += BigInt(cost.paid); refund += BigInt(cost.refund);
      recognized += cost.recognized ? BigInt(cost.recognized) : net;
    }
    if (paid.toString().length > 16 || refund.toString().length > 16) return keep;
    const cost = syncTotalStampOwners({ ...first, claim: '공통', stampEntry: stage.level === '상고심' ? 'cassation-total' : 'appeal-total', stampAllocation: allocation,
      method: method(first), paid: paid.toString(), refund: refund.toString(), recognized: recognized.toString(),
      appealPart: undefined, appealSplit: undefined, claimSplit: undefined, title: '',
      evidence: [...new Set(costs.map(cost => cost.evidence).filter(Boolean))].join(' / ') }, stage, parties);
    const oldIds = new Set(costs.map(cost => cost.id));
    const next = stages.map(s => s.id === stage.id ? { ...s, costs: [...s.costs.filter(c => !oldIds.has(c.id)), cost] } : s);
    const before = reviewCosts(stages, parties), after = reviewCosts(next, parties);
    if (before.errors.length || after.errors.length) return keep;
    const snapshot = (result: ReturnType<typeof reviewCosts>) => {
      const groups = new Map<string, ReturnType<typeof fraction>>();
      for (const line of result.lines) {
        const key = JSON.stringify([line.stageId, line.owner, line.debtor]);
        groups.set(key, add(groups.get(key) || fraction(BigInt(0)), line.amount));
      }
      return JSON.stringify({ lines: [...groups].map(([key, value]) => [key, money(value)]).sort(),
        owners: [...result.ownerTotals].map(([key, value]) => [key, money(value)]).sort() });
    };
    if (snapshot(before) !== snapshot(after)) return keep;
    return { cost };
  } catch { return keep; }
}
