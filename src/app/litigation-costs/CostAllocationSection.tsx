'use client';

import { CostEditor } from './CostEditor';
import { stageLevel, type Cost, type Party, type Stage } from './caseInput';
import { stampCostLabel } from './stampCosts';

type Props = {
  stages: Stage[];
  parties: Party[];
  applicationCosts: Cost[];
  label: (party: Party) => string;
  onUpdateCost: (stageId: string | undefined, costId: string, patch: Partial<Cost>) => void;
  onGoToExpense: (stageId?: string) => void;
};

export function CostAllocationSection({ stages, parties, applicationCosts, label, onUpdateCost, onGoToExpense }: Props) {
  const groups = [
    ...stages.map((stage, i) => ({ stage, title: stageLevel(stage, i), costs: stage.costs })),
    { stage: undefined, title: '소송비용액확정신청', costs: applicationCosts },
  ].filter(group => group.costs.length);
  return <details className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
    <summary className="cursor-pointer text-sm font-semibold text-slate-800">비용별 주문 적용·배분 설정 (선택)</summary>
    <p className="mt-3 text-xs text-slate-600">기본은 각 비용의 당사자·청구에 해당하는 주문을 자동 적용합니다. 본소·반소 공통비용 배분이나 특정 관계만 적용할 때 이곳에서 설정하세요. 금액·귀속자는 ①에서 수정합니다.</p>
    {!groups.length && <p className="mt-3 text-sm text-slate-500">①에서 지출 비용을 추가하면 이곳에 표시됩니다.</p>}
    {groups.map(group => <div key={group.stage?.id || 'application'} className="mt-4 space-y-2">
      <h3 className="text-sm font-bold text-slate-800">{group.title}</h3>
      {group.costs.map((cost, i) => <details key={cost.id} className="rounded-lg border border-slate-200 p-3">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">비용 {i + 1} · {cost.stampEntry === 'expansion' && group.stage ? stampCostLabel(cost, group.stage) : cost.title || cost.kind} · {cost.paid ? Number(cost.paid).toLocaleString('ko-KR') + '원' : '금액 미입력'}</summary>
        <div className="mt-3 space-y-2">
          <CostEditor section="allocation" cost={cost} stage={group.stage} parties={parties} stages={stages} label={label}
            update={patch => onUpdateCost(group.stage?.id, cost.id, patch)} />
          <a className="inline-block text-xs font-semibold text-blue-700 underline"
            href={group.stage ? '#cost-stage-' + group.stage.id : '#cost-application'}
            onClick={() => onGoToExpense(group.stage?.id)}>①에서 금액·귀속자 수정</a>
        </div>
      </details>)}
    </div>)}
  </details>;
}
