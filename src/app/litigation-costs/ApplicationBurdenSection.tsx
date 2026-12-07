import { useState } from 'react';
import { ApplicationCostAllocation } from './ApplicationCostAllocation';
import { applicationOrderBasis, applicationOrderOptions, applicationOrderReference, commonApplicationBasis, reviewAutomaticApplicationCosts, unallocatedApplicationNotice, type ApplicationBasisPatch } from './applicationCosts';
import { type ApplicationOrderReference, type Cost, type Party, type Stage } from './caseInput';
import { add, fraction, money, nothing } from './costReview';
import { input } from './formControls';
import { indexRelationLines, relationKey } from './relationIndex';

type Props = {
  costs: Cost[];
  stages: Stage[];
  parties: Party[];
  label: (party: Party) => string;
  onUpdateBasis: (patch: ApplicationBasisPatch) => void;
};

const orderKey = (ref: ApplicationOrderReference) => JSON.stringify([ref.stageId, ref.ruleId]);
const hasSeparateBasis = (cost: Cost) => Boolean(cost.application?.useManualAllocation || cost.application?.orderReferences);
const title = '소송비용확정신청비용 부담 기준';

export function ApplicationBurdenSection({ costs, stages, parties, label, onUpdateBasis }: Props) {
  const [showSeparateBasis, setShowSeparateBasis] = useState(false);
  if (!costs.length) return null;
  const applicants = parties.filter(p => p.group === '신청인');
  const respondents = parties.filter(p => p.group === '피신청인');
  const automaticCosts = costs.filter(cost => !hasSeparateBasis(cost));
  const common = commonApplicationBasis(costs);
  const automatic = automaticCosts.length ? reviewAutomaticApplicationCosts(automaticCosts, parties, stages) : undefined;
  const recognizedByKind = new Map<string, bigint>();
  let recognizedTotal = 0n;
  for (const { cost, recognized } of automatic?.expenses ?? []) {
    recognizedByKind.set(cost.kind, (recognizedByKind.get(cost.kind) ?? 0n) + recognized);
    recognizedTotal += recognized;
  }
  const total = fraction(recognizedTotal);
  const name = (id: string) => label(parties.find(p => p.id === id)!);

  return <section id="application-burden" tabIndex={-1} aria-labelledby="application-burden-title"
    className="scroll-mt-40 space-y-3 rounded-xl border border-slate-300 bg-white p-4">
    <h3 id="application-burden-title" className="text-lg font-bold text-slate-900">{title}</h3>
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3 text-sm text-slate-800">
      <p className="font-semibold">자동 적용</p>
      {automatic && !automatic.errors.length && recognizedByKind.size > 0 && <p className="break-words tabular-nums">
        {[...recognizedByKind].map(([kind, amount]) => `${kind} ${money(fraction(amount))}`).join(', ')}{', '}
        <strong>합계 {money(total)}</strong>
      </p>}
      {!automatic && <p className="text-xs text-slate-600">자동 적용되는 신청비용이 없습니다.</p>}
      {automatic?.errors.map((error, index) => <p key={index} className="text-xs text-amber-900">{error}</p>)}
      {!!automatic?.unallocatedRelations?.size && <p className="text-xs text-slate-600">{unallocatedApplicationNotice}</p>}
      {automatic && [...indexRelationLines(automatic.lines)].map(([key, lines]) => {
        const [first] = lines;
        const factors = first.steps.map(({ factor }) => `${factor.n}/${factor.d}`);
        const amount = lines.reduce((sum, line) => add(sum, line.exactAmount), nothing);
        return <div key={key} className="space-y-1 border-t border-slate-200 pt-2">
          <p className="text-xs font-semibold">{name(first.debtor)} → {name(first.owner)}</p>
          <p className="break-words text-xs text-slate-600">{first.basis}</p>
          <p className="break-words font-semibold tabular-nums text-blue-900">{money(total)} × {factors.join(' × ') || '100%'} = {money(amount)}</p>
        </div>;
      })}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <label className="inline-flex items-center gap-2 font-semibold text-slate-800">
        <input type="checkbox" checked={showSeparateBasis} aria-controls="application-separate-basis"
          onChange={e => setShowSeparateBasis(e.currentTarget.checked)} />별도 부담 기준 설정 열기
      </label>
      {!common && <span className="text-xs text-slate-600">기존 항목별 기준 유지 중</span>}
      {common?.application && <span className="text-xs text-slate-600">
        {common.application.useManualAllocation ? '공통 별도 부담률' : '공통 판결 주문'} 설정됨
      </span>}
    </div>
    {showSeparateBasis && <div id="application-separate-basis" className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/50 p-3">
      {!common && <p className="text-xs text-amber-900">기존 항목별 기준은 그대로 계산됩니다. 공통 기준을 선택하면 신청비용 전체에 적용합니다.</p>}
      <ApplicationBasisEditor cost={{ ...costs[0], method: common?.method || '균분', application: common?.application }}
        mixed={!common} stages={stages} parties={parties} applicants={applicants} respondents={respondents}
        label={label} update={onUpdateBasis} />
    </div>}
  </section>;
}

function ApplicationBasisEditor({ cost, mixed, stages, parties, applicants, respondents, label, update }: Pick<Props, 'stages' | 'parties' | 'label'> & {
  cost: Cost;
  mixed: boolean;
  applicants: Party[];
  respondents: Party[];
  update: (patch: ApplicationBasisPatch) => void;
}) {
  const allocation = cost.application || { opponentIds: [] };
  const references = allocation.orderReferences;
  const mode = mixed ? 'mixed' : allocation.useManualAllocation ? 'manual' : references ? 'order' : 'automatic';
  const ownerIds = applicants.map(p => p.id);
  return <>
    <label className="block text-sm font-semibold text-slate-800">신청비용 전체에 적용할 기준
      <select aria-label={title} className={input} value={mode} onChange={e => {
        const next = e.currentTarget.value;
        update({ ...(next === 'manual' ? { method: cost.method || '균분' } : {}), application: next === 'automatic' ? undefined : {
          ...allocation,
          useManualAllocation: next === 'manual',
          orderReferences: next === 'order' ? references || {} : undefined,
          opponentIds: next === 'manual' && !allocation.opponentIds.length ? respondents.map(p => p.id) : allocation.opponentIds,
        } });
      }}>
        {mixed && <option value="mixed" disabled>기존 항목별 기준 유지 중</option>}
        <option value="automatic">자동 적용</option>
        <option value="order">별도 판결 주문 지정</option>
        <option value="manual">별도 부담률 입력</option>
      </select>
    </label>
    {mode === 'manual' && <ApplicationCostAllocation manualOnly hideRecognized
      cost={{ ...cost, payer: ownerIds[0] || '', ids: ownerIds, shared: ownerIds.length > 1 }}
      parties={parties} label={label} update={update} />}
    {mode === 'order' && applicants.flatMap(applicant => respondents.map(respondent => {
      const { id: owner } = applicant, { id: debtor } = respondent;
      const relation = `${label(applicant)} ↔ ${label(respondent)}`;
      const reference = applicationOrderReference(references, owner, debtor);
      const options = applicationOrderOptions(stages, parties, owner, debtor);
      let issue = '';
      try {
        applicationOrderBasis(stages, parties, owner, debtor, reference ?? null);
      } catch (error) {
        issue = (error as Error).message;
      }
      return <div key={relationKey(owner, debtor)} className="space-y-1 border-t border-slate-200 pt-2 text-xs text-slate-700">
        <label className="block space-y-1">
          <span className="font-semibold">{relation}</span>
          <select className={input} aria-label={`${relation} 연결 주문`}
            value={reference && options.some(option => orderKey(option) === orderKey(reference)) ? orderKey(reference) : ''}
            onChange={e => {
              const next = options.find(option => orderKey(option) === e.currentTarget.value);
              const orderReferences = { ...references };
              const saved = Object.hasOwn(orderReferences, owner) ? orderReferences[owner] : undefined;
              const ownerOrders = next ? { ...saved, [debtor]: { stageId: next.stageId, ruleId: next.ruleId } } : { ...saved };
              if (!next) delete ownerOrders[debtor];
              update({ application: { ...allocation, orderReferences: { ...orderReferences, [owner]: ownerOrders } } });
            }}>
            <option value="">{options.length ? '연결할 주문 선택' : '선택 가능한 주문 없음'}</option>
            {options.map(option => <option key={orderKey(option)} value={orderKey(option)}>{option.label}</option>)}
          </select>
        </label>
        {issue && <p className="text-amber-900">{issue}</p>}
      </div>;
    }))}
  </>;
}
