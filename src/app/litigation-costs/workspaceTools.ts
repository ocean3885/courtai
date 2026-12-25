import { claimRelationIssue, invalidRelation } from './relationValues';
import { isApplicantCost, stageLevel, type Cost, type Party, type Stage } from './caseInput';
import { orderIssues, orderScopeIssues } from './burdenOrders';
import { expenseNet } from './costReview';
import { calculateLitigationCosts } from './litigationCalculation';
import { restoreLitigationCase } from './caseMigration';

export type InputIssue = {
  message: string;
  stageId?: string;
  costId?: string;
  ruleId?: string;
  relation?: NonNullable<ReturnType<typeof invalidRelation>> & { claim: '본소' | '반소'; costIds: string[] };
  target: 'input' | 'application' | 'order' | 'basis';
};

export function workspaceSummary(parties: Party[], stages: Stage[], application: Cost[]) {
  const totals = { applicant: 0n, opponent: 0n };
  const issues: InputIssue[] = [];
  const incomplete = new Set<Cost>();
  function include(cost: Cost, stage?: Stage) {
    const side = !stage || isApplicantCost(cost, parties) ? 'applicant' : 'opponent';
    try {
      totals[side] += expenseNet(cost);
    } catch (error) {
      incomplete.add(cost);
      const name = stage ? stageLevel(stage, stages.indexOf(stage)) : '신청비용';
      const owner = side === 'applicant' ? '신청인 측' : '피신청인 측';
      issues.push({ target: stage ? 'input' : 'application', stageId: stage?.id, costId: cost.id,
        message: `${name} · ${owner} · ${cost.title || cost.kind} — ${(error as Error).message}` });
    }
  }
  for (const stage of stages) for (const cost of stage.costs) include(cost, stage);
  for (const cost of application) include(cost);
  // Use the same allocation and order checks as the final statement. A pending
  // amount should appear once, even if it also prevents later calculations.
  const calculation = calculateLitigationCosts(parties, stages, application);
  const { main } = calculation;
  const links = new Map(main.expenseIssues.map(issue => [issue.errorIndex, issue]));
  main.errors.forEach((message, index) => {
    const link = links.get(index);
    const stage = link ? stages.find(s => s.id === link.stageId)
      : stages.find((s, i) => message.startsWith(stageLevel(s, i)));
    if (link && stage?.costs.some(c => c.id === link.costId && incomplete.has(c))) return;
    // A shared allocation row can block several expenses. Keep unrelated expense errors separate.
    if (stage && link && stage.mainValueTarget) {
      for (const claim of ['본소', '반소'] as const) {
        const reason = claimRelationIssue(stage, parties, claim);
        if (!reason || !message.endsWith(reason)) continue;
        const row = invalidRelation(stage, parties, claim);
        if (!row) continue;
        const existing = issues.find(issue => issue.stageId === stage.id && issue.relation?.claim === claim &&
          issue.relation.id === row.id);
        if (existing?.relation) {
          existing.relation.costIds.push(link.costId);
        } else {
          const field = row.field === 'amount' ? '안분 기준 소가' : row.field === 'plaintiff' ? '원고' : '피고';
          issues.push({ target: 'input', stageId: stage.id, relation: { ...row, claim, costIds: [link.costId] },
            message: `${stageLevel(stage, stages.indexOf(stage))} · ${claim} 청구 관계의 ${field}를 확인하세요.` });
        }
        return;
      }
    }
    const order = /주문|부담률/.test(message);
    issues.push({ message, target: order ? 'order' : 'input', stageId: stage?.id, costId: order ? undefined : link?.costId });
  });
  for (const [index, message] of calculation.application.errors.entries()) {
    if (main.errors.includes(message)) continue;
    const cost = application.find(c => c.id === calculation.application.errorCostIds?.[index]);
    if (cost && incomplete.has(cost)) continue;
    issues.push({ message, target: /주문|부담률|배분/.test(message) ? 'basis' : 'application', costId: cost?.id });
  }
  for (const [index, stage] of stages.entries()) {
    stage.rules.forEach((rule, i) => {
      for (const message of [...orderIssues(stage, rule, parties), ...orderScopeIssues(rule, stages)]) {
        const existing = issues.find(issue => issue.stageId === stage.id && !issue.ruleId && issue.message.endsWith(message));
        if (existing) {
          existing.target = 'order';
          existing.ruleId = rule.id;
        } else issues.push({ target: 'order', stageId: stage.id, ruleId: rule.id, message: `${stageLevel(stage, index)} 주문 ${i + 1} · ${message}` });
      }
    });
  }
  if (calculation.supported && !calculation.errors.length && (application.length || main.expenses.length)) {
    const missing = new Set<string>();
    for (const row of calculation.settlements) {
      if (!row.missing || missing.has(row.a.id)) continue;
      missing.add(row.a.id);
      const stage = stages.find(s => s.members[row.a.id]);
      const number = parties.filter(p => p.group === '신청인').findIndex(p => p.id === row.a.id) + 1;
      issues.push({ target: 'input', stageId: stage?.id, message: `신청인 ${number} ${row.a.name} · ${row.missing}` });
    }
  }
  const ready = calculation.supported && !issues.length && calculation.settlements.length > 0 &&
    !calculation.settlements.some(row => row.missing) && !!(main.lines.length || calculation.application.lines.length);
  const payableTotal = ready && !calculation.settlements.some(row => row.applicationUnallocated)
    ? calculation.settlements.reduce((sum, row) => sum + row.payable.n, 0n) : null;
  return { totals, issues, ready, payableTotal, partial: incomplete.size > 0, calculation };
}

export function readBackup(raw: string) {
  const { savedAt, data } = JSON.parse(raw);
  const restored = restoreLitigationCase(data);
  if (!restored || !Number.isFinite(savedAt)) throw Error('임시 자료를 확인할 수 없습니다.');
  return { savedAt: Number(savedAt), data: restored };
}

export function moveField(current: HTMLInputElement, backwards: boolean) {
  if (!current.matches('input:not([type=checkbox], [type=radio], [type=search], [type=button])')) return;
  const root = current.closest('section[id^="cost-"]') || current.closest('[data-case-form]');
  if (!root) return;
  const fields = Array.from(root.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
    'input:not([type=checkbox],[type=radio],[type=search],[readonly]),select'
  )).filter(field => !field.matches(':disabled') && field.tabIndex >= 0 && field.getClientRects().length > 0);
  const index = fields.indexOf(current);
  if (index >= 0) fields[index + (backwards ? -1 : 1)]?.focus();
}
