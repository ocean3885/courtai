'use client';
import type { InputIssue } from './workspaceTools';
import { useState } from 'react';
import { costOwnerIds, inferFirstStagePlaintiffSide, isApplicantCost, stageLevel, type Cost, type Party, type PartySide, type Stage } from './caseInput';
import { inferredCostClaim, inferredCostAppealPart } from './costReview';
import { bindStampScope, isTotalStamp, splitStampCost, stampScopeIssue, stampScopes, summedStampScopeValues, type StampScope } from './stampCosts';
import { createStageCost } from './caseCommands';
import { CostEditor } from './CostEditor';
import { AppealStampSection } from './AppealStampSection';
import { StampFeeReference } from './StampFeeReference';
import { Field, button } from './formControls';
const uid = () => crypto.randomUUID();
function LegacyStampSplit({ cost, scopes, replaceCost }: {
  cost: Cost; scopes: StampScope[]; replaceCost: (costs: Cost[]) => void;
}) {
  const [amounts, setAmounts] = useState<Record<string, { paid: string; refund: string; recognized: string }>>({});
  const [error, setError] = useState('');
  const owners = costOwnerIds(cost);
  const eligible = scopes.filter(scope => owners.length && owners.every(id => scope.ownerIds.includes(id)));
  if (eligible.length < 2) return <p className="text-xs text-slate-600">
    청구별 귀속 당사자가 다르면 실제 납부내역에 따라 별도로 입력하세요.
  </p>;
  return <details className="rounded-md border border-slate-200 p-3">
    <summary className="cursor-pointer text-sm font-medium text-blue-700">청구별 금액 나누기</summary>
    <p className="mt-2 text-xs text-slate-600">항목별 합계는 기존 금액과 같아야 합니다. 청구별 금액에 따라 상환액은 달라질 수 있습니다.</p>
    {eligible.map(scope => {
      const current = amounts[scope.key] || { paid: '', refund: '0', recognized: '' };
      const change = (key: keyof typeof current, value: string) => {
        setAmounts(previous => ({ ...previous, [scope.key]: { ...current, [key]: value } }));
        setError('');
      };
      return <div key={scope.key} className="mt-3 space-y-2">
        <p className="text-sm font-semibold">{scope.label}</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <Field numeric label={scope.label + ' 납부액 (원)'} value={current.paid} change={v => change('paid', v)} />
          <Field numeric label={scope.label + ' 환급액 (원)'} value={current.refund} change={v => change('refund', v)} />
          {Boolean(cost.recognized) && <Field numeric label={scope.label + ' 인정액 (원)'} value={current.recognized} change={v => change('recognized', v)} />}
        </div>
      </div>;
    })}
    {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
    <button type="button" className={button + ' mt-3'} onClick={() => {
      try {
        const entries = eligible.filter(scope => amounts[scope.key]?.paid !== undefined && amounts[scope.key].paid !== '')
          .map(scope => ({ id: uid(), scope, ...amounts[scope.key] }));
        replaceCost(splitStampCost(cost, entries));
      } catch (e) { setError((e as Error).message); }
    }}>합계 확인 후 나누기</button>
  </details>;
}
type Props = { issues?: InputIssue[]; stage: Stage; stages: Stage[]; parties: Party[]; side: PartySide; label: (party: Party) => string;
  onCostsChange: (costs: Cost[]) => void; section?: 'expense' | 'all' };
export function StampCostSection({ stage: s, stages, parties, side, label, issues, onCostsChange, section = 'all' }: Props) {
  const level = stageLevel(s, stages.findIndex(stage => stage.id === s.id));
  const scopes = stampScopes(s, parties, side);
  const costs = s.costs.filter(c => c.kind === '인지대' && isApplicantCost(c, parties) === (side === '신청인측'));
  const matches = (cost: Cost, scope: StampScope) => {
    if (cost.stampEntry) return cost.stampEntry === scope.source && cost.claim === scope.claim &&
      cost.appealPart === scope.appealPart && !stampScopeIssue(cost, s);
    const claim = inferredCostClaim(cost, s, parties);
    const owners = costOwnerIds(cost);
    return claim === scope.claim && (claim !== '반소' || inferredCostAppealPart(cost, s) === scope.appealPart) &&
      owners.length > 0 && owners.every(id => scope.ownerIds.includes(id));
  };
  const replaceCost = (cost: Cost, next: Cost[]) => onCostsChange(s.costs.flatMap(current => current.id === cost.id ? next : [current]));
  const editor = (cost: Cost) => <CostEditor issues={issues} key={cost.id} section={section} cost={cost} stage={s} parties={parties} stages={stages} label={label}
    update={patch => replaceCost(cost, [{ ...cost, ...patch }])} remove={() => replaceCost(cost, [])} />;
  const legacyEditor = (cost: Cost) => <div key={cost.id} className="space-y-2">
        {editor(cost)}
        {cost.stampEntry && stampScopeIssue(cost, s) && <div className="flex flex-wrap gap-2">
          {scopes.filter(scope => costOwnerIds(cost).length > 0 &&
            costOwnerIds(cost).every(id => scope.ownerIds.includes(id)))
            .map(scope => <button type="button" key={scope.key} className={button}
              onClick={() => replaceCost(cost, [bindStampScope(cost, scope)])}>기존 금액을 이 구역으로 이동 · {scope.label}</button>)}
        </div>}
        {!cost.stampEntry && <>
          {!inferredCostClaim(cost, s, parties) && <div className="flex flex-wrap gap-2">
            <p className="w-full text-xs text-amber-800">기존 납부액의 청구가 불명확합니다. 전액의 귀속을 지정하거나 청구별로 나누어 입력하세요.</p>
            {scopes.filter(scope => costOwnerIds(cost).length > 0 &&
              costOwnerIds(cost).every(id => scope.ownerIds.includes(id)))
              .map(scope => <button type="button" key={scope.key} className={button}
                onClick={() => replaceCost(cost, [bindStampScope(cost, scope)])}>이 구역에 전액 지정 · {scope.label}</button>)}
          </div>}
          <LegacyStampSplit key={cost.id + ':' + cost.paid + ':' + cost.refund + ':' + cost.recognized}
            cost={cost} scopes={scopes} replaceCost={next => replaceCost(cost, next)} />
        </>}
      </div>;
  const legacy = costs.filter(cost => !scopes.some(scope => matches(cost, scope)));
  if (level === '항소심' || level === '상고심' && (s.cassationValues || costs.some(isTotalStamp)))
    return <AppealStampSection issues={issues} stage={s} stages={stages} parties={parties} side={side}
    label={label} onCostsChange={onCostsChange} costs={costs} section={section}
    legacy={costs.filter(cost => !isTotalStamp(cost) && cost.stampEntry !== 'expansion' && cost.stampEntry !== 'counter-filing').map(legacyEditor)} />;
  const firstInstancePlaintiffSide = level === '1심' && !s.counter
    ? s.mainValueTarget ?? inferFirstStagePlaintiffSide(s, parties) : undefined;
  const showFeeReference = !firstInstancePlaintiffSide || firstInstancePlaintiffSide === side;
  const showSharedReference = showFeeReference && Boolean(summedStampScopeValues(s, level, scopes));
  return <section aria-label={side + ' 인지대'} className="space-y-3 border-t border-slate-200 pt-3">
    {showSharedReference && <StampFeeReference stage={s} level={level} scopes={scopes} />}
    {scopes.map(scope => {
      const scopeCosts = costs.filter(cost => matches(cost, scope));
      return <div key={scope.key} className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-slate-900">{scope.label}</h4>
          <button type="button" className={button} onClick={() => onCostsChange([...s.costs, createStageCost(s, parties, side === '신청인측' ? 'applicant' : 'opponent', '인지대', uid(), scope)])}>+ {scope.label}</button>
        </div>
        {!scopeCosts.length && scope.ownerIds.length === 1 && <p className="text-xs text-slate-600">납부대상 · {label(parties.find(p => p.id === scope.ownerIds[0])!)}</p>}
        {showFeeReference && !showSharedReference && <StampFeeReference stage={s} level={level} scopes={[scope]} />}
        {[...scopeCosts].reverse().map(editor)}
      </div>;
    })}
    {!scopes.length && <p className="text-xs text-slate-600">인지대를 입력하려면 이 심급에 참여할 해당 측 당사자를 먼저 지정하세요.</p>}
    {legacy.length > 0 && <div className="space-y-3">
      <h4 className="text-sm font-bold text-slate-800">기존 인지대 · 확인 필요한 내역</h4>
      {legacy.map(legacyEditor)}
    </div>}
  </section>;
}
