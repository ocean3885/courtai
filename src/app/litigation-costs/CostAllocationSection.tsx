'use client';

import { CostEditor } from './CostEditor';
import { expenseInputId, stageLevel, type Cost, type Party, type Stage } from './caseInput';
import { stampCostLabel } from './stampCosts';

type Props = {
  stages: Stage[];
  parties: Party[];
  applicationCosts: Cost[];
  label: (party: Party) => string;
  onUpdateCost: (stageId: string | undefined, costId: string, patch: Partial<Cost>) => void;
  onGoToExpense: (stageId: string | undefined, costId: string) => void;
  expenseIssues: ReadonlyArray<{ stageId: string; costId: string }>;
  applicationNeedsReview: boolean;
};

export function CostAllocationSection({ stages, parties, applicationCosts, label, onUpdateCost, onGoToExpense,
  expenseIssues, applicationNeedsReview }: Props) {
  const groups = [
    ...stages.map((stage, i) => ({ stage, title: stageLevel(stage, i), costs: stage.costs })),
    { stage: undefined, title: '소송비용액확정신청', costs: applicationCosts },
  ];
  return groups.flatMap(({ stage, title, costs }) => costs.map(cost => {
    const stageId = stage?.id;
    const costLabel = stage && cost.kind === '인지대' ? stampCostLabel(cost, stage) : cost.title || cost.kind;
    const needsReview = stageId
      ? expenseIssues.some(issue => issue.stageId === stageId && issue.costId === cost.id)
      : applicationNeedsReview && (applicationCosts.length === 1 || cost.application?.useManualAllocation);
    return <CostEditor key={expenseInputId(stageId, cost.id)} section="allocation" cost={cost} stage={stage}
      parties={parties} stages={stages} label={label} update={patch => onUpdateCost(stageId, cost.id, patch)}
      renderAllocation={editor => <details open={needsReview ? true : undefined} className="rounded-lg border border-slate-200 bg-white p-3">
        <summary className="cursor-pointer text-sm font-medium text-slate-800">
          {title} · {costLabel} · {stage ? '적용 주문·배분 수정' : '신청비용 부담률 수정'}
        </summary>
        <div className="mt-3 space-y-2">
          {editor}
          <a className="inline-block text-xs font-semibold text-blue-700 underline"
            href={'#' + expenseInputId(stageId, cost.id)} onClick={event => {
              event.preventDefault();
              onGoToExpense(stageId, cost.id);
            }}>①에서 금액·귀속자 수정</a>
        </div>
      </details>} />;
  }));
}
