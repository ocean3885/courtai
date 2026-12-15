'use client';

import { OrderOverview } from './OrderOverview';
import { useRef, useState, type ReactNode } from 'react';
import { isReviewBurdenMode, reviewBurdenBasis, reviewBurdenClaim, reviewBurdenDescription, reviewBurdenMode, reviewScopeValues } from './appealValues';
import { counterPartyIds } from './appealCounter';
import { isApplicantSideParty, type Cost, type Party, type Rule, type Stage, stageLevel } from './caseInput';
import { burden } from './costReview';
import { canSplitPartyOrder, splitPartyOrder, orderInputId, separateBurdenPreset, judgmentSides, splitClaimOrders, matchingClaimTargets, canSelectOrderParty, conflictingOrderPairs, orderDescription, orderIssues, orderScopeIssues, patchOrder, percentageFraction, suggestedOrder, summarizeOrders } from './burdenOrders';
import { calculationSupportIssues } from './calculationSupport';
import { isExpansionStampOrder } from './claimExpansions';
import { stampCostLabel } from './stampCosts';
import { preserveUncoveredOrders } from './orderInheritance';

type Props = {
  stages: Stage[];
  parties: Party[];
  label: (p: Party) => string;
  onUpdateStageRules: (stageId: string, rules: Rule[], status?: Stage['orderInput'], omittedRules?: Rule[]) => void;
  applicationCosts?: Cost[];
  stageId?: string;
  locate?: (target: string) => void;
  summaryOnly?: boolean;
  showSummary?: boolean;
  omittedOrdersRef?: { current: Record<string, Rule[]> };
};

type Sides = ReturnType<typeof judgmentSides>;
function burdenModes({ left, right }: Sides) {
  return [
    ['1측 전부 부담', left + ' 전부 부담 (100%)'],
    ['2측 전부 부담', right + ' 전부 부담 (100%)'],
    ['각자 부담', '각자 부담'],
    ['비율로 분담', '비율로 분담'],
  ] as const;
}
const button = 'rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50';
const input = 'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900';

function RatioEditor({ rule, change, sides }: {
  rule: Rule; change: (patch: Partial<Rule>) => void; sides: Sides;
}) {
  // Keep the stored fraction exact; switching the display never changes the order.
  const [format, setFormat] = useState<'percent' | 'fraction'>(rule.d === '100' ? 'percent' : 'fraction');
  return <div className="space-y-3 rounded-lg border border-blue-200 bg-white p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs font-semibold text-slate-800">신청인 측 부담 비율 {sides.left === '신청인 측' ? '' : `(본소 ${sides.left})`}</span>
      <div className="flex gap-2">
        {(['percent', 'fraction'] as const).map(value => <button key={value} type="button" className={button}
          aria-pressed={format === value} onClick={() => setFormat(value)}>{value === 'percent' ? '% (백분율)' : '분수'}</button>)}
      </div>
    </div>
    {format === 'percent' ? <label className="block space-y-1 text-xs text-slate-700">
      <span>신청인 측 부담 (%)</span>
      <input className={input} type="number" min="0" max="100" step="any"
        value={rule.n && rule.d && Number(rule.d) > 0 ? Number(rule.n) / Number(rule.d) * 100 : ''}
        onChange={e => {
          const patch = percentageFraction(e.target.value);
          if (patch) change(patch);
        }} />
    </label> : <div className="grid grid-cols-2 gap-3">
      {(['n', 'd'] as const).map(key => <label key={key} className="space-y-1 text-xs text-slate-700">
        <span>{key === 'n' ? '신청인 측 부담 분자' : '전체 부담 분모'}</span>
        <input className={input} type="text" inputMode="numeric" value={rule[key]}
          onChange={e => change({ [key]: e.target.value.replace(/\D/g, '').slice(0, 16) })} />
      </label>)}
    </div>}
    <p className="text-xs text-blue-900">{orderDescription(rule, sides.left === '신청인 측' ? undefined : sides)}</p>
  </div>;
}

function ClaimControls({ stage, rules, sides, linked, update }: {
  stage: Stage; rules: Rule[]; sides: Sides; linked: boolean; update: (rules: Rule[]) => void;
}) {
  const main = rules.find(r => r.claim === '본소');
  const counter = rules.find(r => r.claim === '반소');
  const single = rules[0];
  const paired = Boolean(main && counter);
  const full = (r: Rule) => r.mode === '1측 전부 부담' || r.mode === '2측 전부 부담';
  const combined = main && counter && matchingClaimTargets(main, counter) && full(main) && full(counter) &&
    sides.left !== '신청인 측' && main.mode !== counter.mode;
  const mismatch = main && counter && !matchingClaimTargets(main, counter);
  const blocked = linked || mismatch;
  const modes = burdenModes(sides);
  const chip = button + ' aria-pressed:border-blue-600 aria-pressed:bg-blue-50 aria-pressed:text-blue-900 disabled:opacity-50';
  const preview = (rule: Rule) => {
    const part = rule.claim + '에 관한 부분은 ';
    if (rule.mode === '각자 부담') return part + '각자 부담한다.';
    if (rule.mode === '비율로 분담') return part + orderDescription(rule, sides);
    const who = rule.mode === '1측 전부 부담' ? sides.left : sides.right;
    return part + who + (who === '원고' || who === '피고' ? '가' : '이') + ' 부담한다.';
  };
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2">
      <button type="button" className={chip} aria-pressed={!paired} disabled={Boolean(paired && blocked)}
        onClick={() => {
          if (!main || !counter || blocked) return;
          if ((main.mode !== counter.mode || main.n !== counter.n || main.d !== counter.d) &&
            !window.confirm('반소의 부담 방식을 본소와 동일하게 변경하고 두 주문을 합칠까요?')) return;
          update([{ ...main, claim: '본소와 반소' }]);
        }}>본소·반소 동일</button>
      <button type="button" className={chip} aria-pressed={paired} disabled={!paired && linked}
        onClick={() => {
          if (!paired && !linked) update(splitClaimOrders(stage, single, crypto.randomUUID()));
        }}>본소·반소 구분</button>
      {sides.left !== '신청인 측' && <button type="button" className={chip} disabled={!paired && linked}
        onClick={() => {
          const next = separateBurdenPreset(stage, rules, sides.left === '원고', paired ? '' : crypto.randomUUID());
          if (stage.rules.length && !window.confirm('기존 주문의 대상과 비용 범위를 유지하고 본소는 원고, 반소는 피고 부담으로 변경할까요?')) return;
          update(next);
        }}>본소 원고 부담 · 반소 피고 부담</button>}
    </div>
    <p className="text-xs text-slate-600">{sides.left === '신청인 측'
      ? '본소 지위를 확인할 수 없어 신청인 측과 상대방 기준으로 표시합니다.'
      : `본소 기준 · 원고는 ${sides.left === '원고' ? '신청인 측' : '상대방 측'}, 피고는 ${sides.left === '피고' ? '신청인 측' : '상대방 측'}입니다.`}</p>
    {blocked && <p className="text-xs text-amber-800">{linked ? '비용에 직접 연결된 주문은 연결을 해제한 뒤 구분하거나 합칠 수 있습니다.' : '대상·범위·분담 설정과 메모가 같은 주문만 합칠 수 있습니다.'}</p>}
    {main && counter && <div className="grid gap-3 sm:grid-cols-2">
      {[main, counter].map(rule => {
        const change = (patch: Partial<Rule>) => update(patchOrder(stage, rule, patch));
        return <div key={rule.id} className="space-y-2">
          <label className="lc-field font-semibold"><span>{rule.claim} 부담 방식</span>
            <select className={input} aria-label={rule.claim + ' 부담 방식'} value={rule.mode}
              onChange={e => change({ mode: e.target.value })}>
              {modes.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
            </select>
          </label>
          {rule.mode === '비율로 분담' && <RatioEditor rule={rule} change={change} sides={sides} />}
        </div>;
      })}
    </div>}
    <div aria-live="polite" className="space-y-1 rounded-lg bg-blue-50 p-3 text-sm text-blue-950">
      <strong>주문 미리보기{!stage.rules.length && ' (반영 전)'}</strong>
      {combined ? <p>{main.scope} 중 본소에 관한 부분은 {main.mode === '1측 전부 부담' ? sides.left : sides.right}가, 반소에 관한 부분은 {counter.mode === '1측 전부 부담' ? sides.left : sides.right}가 각 부담한다.</p>
        : rules.map(rule => <p key={rule.id}>{rule.scope} 중 {preview(rule)}</p>)}
    </div>
  </div>;
}

function OrderEditor({ stage, stages, index, rule, parties, label, change, sides, paired }: {
  sides: Sides; paired: boolean;
  stage: Stage; stages: Stage[]; index: number; rule: Rule; parties: Party[];
  label: Props['label']; change: (patch: Partial<Rule>) => void;
}) {
  const modes = burdenModes(sides);
  const level = stageLevel(stage, index);
  const reviewMode = isReviewBurdenMode(rule.mode);
  const filingIds = counterPartyIds(stage, parties);
  const counterOnly = Boolean(filingIds && rule.claim === '반소');
  const orderParties = (ids: string[]) => counterOnly ? ids.filter(id => filingIds?.includes(id)) : ids;
  const issues = [...orderIssues(stage, rule, parties), ...orderScopeIssues(rule, stages)];
  const mode = reviewBurdenMode(level);
  const availableModes = mode ? [...modes, [mode, mode] as const] : modes;
  const selectedIds = [...rule.left, ...rule.right];
  const unused = parties.filter(p => stage.members[p.id] && !selectedIds.includes(p.id) && (!counterOnly || filingIds?.includes(p.id)));
  const suggested = suggestedOrder(stage, parties, index, rule.id);
  const fullSelection = { left: orderParties(suggested.left), right: orderParties(suggested.right) };
  const fullSelectionConflicts = conflictingOrderPairs(stage, { ...rule, ...fullSelection }).length > 0;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {(['left', 'right'] as const).map(side => (
          <fieldset key={side} className="rounded-lg border border-slate-200 bg-white p-3">
            <legend className="px-1 text-xs font-semibold text-slate-800">
              주문 적용 대상 · {side === 'left' ? '신청인 측' : '상대방 측'}
            </legend>
            <div className="flex flex-wrap gap-2">
              {parties.filter(p => (side === 'left' ? isApplicantSideParty(p) : !isApplicantSideParty(p)) &&
                (rule[side].includes(p.id) || stage.members[p.id] && (!counterOnly || filingIds?.includes(p.id)))).map(p => {
                const blocked = !canSelectOrderParty(stage, rule, side, p.id);
                return <label key={p.id} title={blocked ? '다른 주문에 이미 지정된 신청인–상대방 관계입니다.' : undefined}
                  className={`inline-flex items-center gap-1.5 rounded border border-slate-200 px-2 py-1.5 text-sm ${blocked ? 'cursor-not-allowed bg-slate-100 text-slate-400' : ''}`}>
                  <input type="checkbox" checked={rule[side].includes(p.id)}
                    disabled={blocked}
                    onChange={e => {
                      if (e.target.checked && !canSelectOrderParty(stage, rule, side, p.id)) return;
                      change({ [side]: e.target.checked ? [...rule[side], p.id] : rule[side].filter(id => id !== p.id) });
                    }} />
                  {label(p)}{!stage.members[p.id] && <span className="text-red-700">(비참여자)</span>}
                </label>;
              })}
              {!parties.some(p => stage.members[p.id] && (side === 'left' ? isApplicantSideParty(p) : !isApplicantSideParty(p))) &&
                <p className="text-xs text-slate-500">위 심급 정보에서 참여 당사자를 먼저 선택하세요.</p>}
            </div>
          </fieldset>
        ))}
      </div>
      {stage.rules.length > 1 && (
        <p className="text-xs text-slate-500">같은 심급 내 다른 주문과 중복되는 당사자 관계(회색)는 자동 비활성화됩니다.</p>
      )}
      <button type="button" disabled={fullSelectionConflicts}
        title={fullSelectionConflicts ? '전체를 선택하면 다른 주문의 적용 대상과 중복됩니다.' : undefined}
        className={`${button} disabled:cursor-not-allowed disabled:opacity-40`}
        onClick={() => { if (!fullSelectionConflicts) change(fullSelection); }}>
        {counterOnly ? '반소 참여자 전체 선택' : '해당 심급 참여자 전체 선택'}
      </button>
      {unused.length > 0 && <p className="text-xs text-slate-600">이 주문에 포함되지 않은 참여자: {unused.map(label).join(', ')} (별도 주문으로 구분 가능)</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="lc-field font-semibold">
          <span>주문이 정한 비용 범위</span>
          <select className={input} value={rule.scope} disabled={reviewMode} onChange={e => change({ scope: e.target.value,
            targetStageIds: e.target.value === '선택 비용' ? [stage.id] : undefined, targetCostIds: undefined })}>
            <option value={level + ' 비용'}>{level} 비용만 적용</option>
            {level === '상고심' && stages.some((s, i) => stageLevel(s, i) === '항소심') && (
              <option value="항소 이후 총비용">항소 이후 총비용 (항소심·상고심)</option>
            )}
            {level !== '1심' && <option value="소송총비용">소송총비용 (종전 심급 비용 포함)</option>}
            <option value="선택 비용">적용 심급·비용 직접 지정</option>
          </select>
        </label>
        {stage.counter && <label className="lc-field font-semibold">
          <span>적용 청구</span>
          <select className={input} value={rule.claim} disabled={reviewMode} onChange={e => {
            const claim = e.target.value;
            change({ claim, appealPart: undefined, ...(claim === '반소' && filingIds ? {
              left: rule.left.filter(id => filingIds.includes(id)), right: rule.right.filter(id => filingIds.includes(id)),
            } : {}) });
          }}>
            <option value="">청구 선택</option>
            {['본소와 반소', '본소', '반소'].map(value => <option key={value}
              disabled={conflictingOrderPairs(stage, { ...rule, claim: value }).length > 0}>{value}</option>)}
          </select>
        </label>}
      </div>
      {rule.scope === '선택 비용' && <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
        <fieldset className="flex flex-wrap gap-3">
          <legend className="mb-2 text-xs font-semibold text-slate-700">주문 적용 심급</legend>
          {stages.map((s, i) => <label key={s.id} className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" checked={rule.targetStageIds?.includes(s.id) || false}
              onChange={e => change({ targetStageIds: e.target.checked ? [...(rule.targetStageIds || []), s.id]
                : rule.targetStageIds?.filter(id => id !== s.id) })} />{stageLevel(s, i)}
          </label>)}
        </fieldset>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={rule.targetCostIds !== undefined}
            onChange={e => change({ targetCostIds: e.target.checked ? [] : undefined })} />특정 비용 항목만 지정
        </label>
        {rule.targetCostIds !== undefined && <fieldset className="space-y-2">
          <legend className="mb-2 text-xs font-semibold text-slate-700">주문 적용 비용</legend>
          {stages.flatMap((s, i) => s.costs.map((cost, j) => {
            const checked = rule.targetCostIds!.includes(cost.id);
            const eligible = rule.targetStageIds?.includes(s.id);
            return <label key={cost.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={checked} disabled={!eligible && !checked}
                onChange={e => change({ targetCostIds: e.target.checked ? [...rule.targetCostIds!, cost.id]
                  : rule.targetCostIds!.filter(id => id !== cost.id) })} />
              {stageLevel(s, i)} · 비용 {j + 1} · {cost.stampEntry === 'expansion' ? stampCostLabel(cost, s) : cost.title || cost.kind} · {cost.paid || '미입력'}원
              {!eligible && checked && <span className="text-red-700">적용 심급 확인 필요</span>}
            </label>;
          }))}
          {!stages.some(s => s.costs.length) && <p className="text-xs text-slate-500">①에서 지출 비용을 먼저 추가하세요.</p>}
        </fieldset>}
      </div>}
      {level !== '1심' && reviewScopeValues(stage)?.counter && rule.claim === '반소' && <label className="block max-w-md space-y-1 text-xs font-semibold text-slate-700">
        <span>반소 주문 적용 불복 부분</span>
        <select className={input} value={rule.appealPart || ''} onChange={e => change({ appealPart: (e.target.value || undefined) as Rule['appealPart'] })}>
          <option value="">반소 전체</option>
          <option value="원고">반소 원고 불복분</option>
          <option value="피고">반소 피고 불복분</option>
        </select>
      </label>}
      {rule.scope === '소송총비용' && <p className="rounded bg-blue-50 p-2 text-xs text-blue-900">
        선택한 당사자 관계의 종전 심급 비용까지 이 주문 비율로 덮어씁니다 (미선택 당사자는 종전 주문 유지).
      </p>}
      {rule.scope === '항소 이후 총비용' && <p className="rounded bg-blue-50 p-2 text-xs text-blue-900">
        선택한 당사자 관계의 항소심·상고심 비용에 적용합니다 (1심 주문은 유지).
      </p>}
      {rule.mode === '원문만 기록' && <p className="rounded bg-amber-50 p-3 text-xs text-amber-900">
        자동 계산과 PDF 인쇄를 하려면 판결문에 맞는 부담 방식을 선택하세요.
      </p>}
      {!paired && <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {availableModes.map(([value, title]) => <button key={value} type="button" aria-pressed={rule.mode === value}
          disabled={value === mode && conflictingOrderPairs(stage, { ...rule, claim: reviewBurdenClaim(stage), appealPart: undefined }).length > 0}
          onClick={() => change(value === mode ? { mode: value, scope: `${level} 비용`, claim: reviewBurdenClaim(stage),
            appealPart: undefined, targetStageIds: undefined, targetCostIds: undefined } : { mode: value })}
          className={`rounded-lg border p-3 text-left text-sm ${rule.mode === value ? 'border-blue-600 bg-blue-50 font-bold text-blue-950 ring-1 ring-blue-600' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
          {title}
        </button>)}
      </div>}
      {reviewMode && <div className="space-y-1 rounded-lg bg-blue-50 p-3 text-xs text-blue-950">
        <p>인지대 각자 부담 · 변호사보수는 불복금액 비율 · 송달료는 양측 균분</p>
        {!issues.length && <p>{reviewBurdenDescription(reviewBurdenBasis(stage, rule))}</p>}
      </div>}
      {!paired && rule.mode === '비율로 분담' && <RatioEditor rule={rule} change={change} sides={sides} />}
      {(() => {
        const liabilitySides = (['left', 'right'] as const).filter(side => rule[side].length >= 2 || Boolean(rule[`${side}Liability`]));
        if (!liabilitySides.length) return null;
        return (
          <div className={liabilitySides.length > 1 ? 'grid items-start gap-3 sm:grid-cols-2' : 'max-w-md'}>
            {liabilitySides.map(side => {
              const liabilityKey = `${side}Liability` as const;
              const weightsKey = `${side}Weights` as const;
              return <fieldset key={side} className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                <legend className="px-1 text-xs font-semibold text-slate-700">{side === 'left' ? '신청인 측' : '상대방 측'} 공동소송인 사이의 분담</legend>
                <select className={input} aria-label={`${side === 'left' ? '신청인 측' : '상대방 측'} 공동소송인 분담 방식`}
                  value={rule[liabilityKey] || ''} onChange={e => change({ [liabilityKey]: e.target.value || undefined })}>
                  <option value="">기본 배분 기준 사용 (비용별 균분·안분)</option>
                  <option value="연대">연대 부담</option>
                  <option value="직접 비율">당사자별 분담 비율 직접 입력</option>
                </select>
                {rule[liabilityKey] === '직접 비율' && <>
                  <p className="text-xs text-slate-600">2 : 1이면 각 당사자는 해당 측 부담액의 2/3, 1/3을 분담합니다.</p>
                  {rule[side].map(id => {
                    const party = parties.find(p => p.id === id);
                    return <label key={id} className="block space-y-1 text-xs text-slate-700">
                      <span>{party ? label(party) : '당사자 확인 필요'} 분담 비율</span>
                      <input className={input} inputMode="numeric" value={rule[weightsKey]?.[id] || ''}
                        onChange={e => change({ [weightsKey]: { ...rule[weightsKey], [id]: e.target.value.replace(/\D/g, '').slice(0, 16) } })} />
                    </label>;
                  })}
                </>}
              </fieldset>;
            })}
          </div>
        );
      })()}
      {(rule.scope === '선택 비용' && !isExpansionStampOrder(stage, rule) || rule.leftLiability || rule.rightLiability) &&
        <p className="rounded bg-amber-50 p-3 text-xs text-amber-900">이 주문은 입력·저장할 수 있습니다. 지정 범위·공동소송인 분담의 자동 계산은 아직 지원하지 않습니다.</p>}
      {issues.map(issue => <p key={issue} role="alert" className="text-xs text-red-700">{issue}</p>)}
      <details open={rule.mode === '원문만 기록' ? true : undefined} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
        <summary className="cursor-pointer text-xs font-semibold text-slate-700">
          판결문 부담주문 원문·메모 ({rule.text?.trim() ? '기록 있음' : '선택'})
        </summary>
        <textarea aria-label="판결문 부담주문 원문·메모" className={`${input} mt-2 h-24 py-2`} maxLength={20000} value={rule.text || ''}
          placeholder="판결문 문구나 참고 사항을 기록하세요. 원문·메모는 자동 계산에 반영되지 않습니다."
          onChange={e => change({ text: e.target.value })} />
      </details>
    </div>
  );
}

function OrderShare({ rule, owner, applicant }: { rule: Rule; owner: string; applicant: boolean }) {
  if (rule.mode === '각자 부담') return <span className="font-semibold text-slate-600">각자 부담</span>;
  if (isReviewBurdenMode(rule.mode)) return <span className="font-semibold text-slate-600">비목별 부담</span>;
  const rate = (() => {
    try {
      const onLeft = rule.left.includes(owner);
      return burden(rule, applicant ? !onLeft : onLeft);
    } catch {
      return null;
    }
  })();
  if (!rate) return <span className="text-amber-800">부담 비율 확인 필요</span>;
  return <strong className={applicant ? 'text-base text-blue-900' : 'text-base text-slate-900'}>{rate.n === BigInt(0) ? '0' : rate.n === rate.d ? '전부' : String(rate.n) + '/' + String(rate.d)}</strong>;
}

function OrderFold({ stage, rule, number, parties, stages, children }: {
  stage: Stage; rule: Rule; number: number; parties: Party[]; stages: Stage[]; children: ReactNode;
}) {
  const errors = [...orderIssues(stage, rule, parties), ...orderScopeIssues(rule, stages)];
  // Keep the user's open/closed choice while editing, including after the last error clears.
  const [initiallyOpen] = useState(stage.rules.length <= 1 || errors.length > 0);
  return <details id={orderInputId(stage.id, rule.id)} tabIndex={-1} open={initiallyOpen} className="lc-order-fold">
    <summary>주문 {number} 대상·범위·부담 방식
      {errors.length > 0 && <span className="lc-order-warning"> · 입력 확인 {errors.length}건</span>}
    </summary>
    {children}
  </details>;
}

export function BurdenOrderSection({ stages, applicationCosts = [], parties, label, onUpdateStageRules, stageId, locate, summaryOnly, showSummary = true, omittedOrdersRef }: Props) {
  const localOmittedOrders = useRef<Record<string, Rule[]>>({});
  const omittedOrders = omittedOrdersRef || localOmittedOrders;
  const appliedStages = preserveUncoveredOrders(stages);
  const unsupported = calculationSupportIssues(stages, parties);
  const summary = !showSummary ? { rows: [], issues: [] } : unsupported.length ? { rows: [], issues: unsupported } : summarizeOrders(stages, parties);
  const partyName = (id: string) => {
    const party = parties.find(p => p.id === id);
    return party ? label(party) : '삭제된 당사자';
  };
  const orderSideLabel = (stage: Stage, ids: string[], group: '신청인' | '피신청인') => {
    if (!ids.length || ids.some(id => !parties.some(p => p.id === id && p.group === group))) return `${group} 측`;
    const roles = ids.map(id => stage.members[id]?.role?.trim());
    return roles.every(Boolean) ? `${group}(${[...new Set(roles)].join('·')})` : group;
  };
  return (
    <section id={stageId ? `cost-burden-orders-${stageId}` : 'cost-burden-orders'} className="space-y-4 rounded-xl border border-slate-300 bg-white p-3 sm:p-5" aria-label={summaryOnly ? '당사자 관계별 최종 적용 주문' : '판결의 소송비용부담 주문'}>
      <div className="space-y-1 border-b border-slate-200 pb-3">
        <h2 className="text-lg font-bold text-slate-900">{summaryOnly ? '당사자 관계별 최종 적용 주문' : '판결의 소송비용부담 주문'}</h2>
        <p className="text-xs text-slate-600">판결문 주문대로 적용 대상·비용 범위·부담 비율을 설정하세요. 상급심 &apos;소송총비용&apos;·&apos;항소 이후 총비용&apos; 주문이 종전 심급 전체에 적용되면 종전 주문은 생략할 수 있습니다.</p>
      </div>
      {locate && !summaryOnly && stages.length > 0 && <OrderOverview stages={stages} parties={parties}
        label={label} unsupported={unsupported} locate={locate} />}
      {!summaryOnly && stages.map((stage, index) => {
        if (stageId && stage.id !== stageId) return null;
        const level = stageLevel(stage, index);
        const canOmit = index < stages.length - 1;
        const omitted = stage.rules.length === 0 && stage.orderInput === 'inherit';
        const orders = stage.rules.length ? stage.rules : [suggestedOrder(stage, parties, index, stage.id + '-order')];
        const sides = judgmentSides(stages, stage, parties);
        const simple = stage.counter && orders.every(r => !r.appealPart && burdenModes(sides).some(([mode]) => mode === r.mode));
        const paired = Boolean(simple && orders.length === 2 && ['본소', '반소'].every(claim => orders.some(r => r.claim === claim)));
        const controls = paired || (simple && orders.length === 1 && orders[0].claim === '본소와 반소');
        const linked = Boolean(stage.rules.some(r =>
          stages.some(s => s.costs.some(c => [c.ruleId, c.mainRuleId, c.counterRuleId].includes(r.id))) ||
          applicationCosts.some(c => Object.values(c.application?.orderReferences || {}).some(row =>
            Object.values(row).some(ref => ref.stageId === stage.id && ref.ruleId === r.id)))));
        return <div key={stage.id} id={'lc-orders-' + stage.id} tabIndex={-1} className="space-y-4 rounded-lg border border-slate-200 bg-slate-50/50 p-4">
          <h3 className="text-sm font-bold text-slate-900">{level} 판결 주문 {stage.number && <span className="font-normal text-slate-500">({stage.number})</span>}</h3>
          <p className="text-xs font-semibold text-slate-600">입력 상태: {omitted ? '상급심 주문 적용' : stage.rules.length ? '직접 입력' : '미입력'}</p>
          {(canOmit || omitted) && <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700">
            <input type="checkbox" checked={omitted} onChange={e => {
              if (e.target.checked) {
                omittedOrders.current[stage.id] = stage.rules;
                onUpdateStageRules(stage.id, [], 'inherit', stage.rules);
              } else {
                const previous = stage.omittedRules || omittedOrders.current[stage.id];
                const participating = new Set(parties.filter(p => stage.members[p.id]).map(p => p.id));
                onUpdateStageRules(stage.id, previous?.length
                  ? previous.map(rule => ({
                      ...rule,
                      left: rule.left.filter(id => participating.has(id)),
                      right: rule.right.filter(id => participating.has(id)),
                    }))
                  : [suggestedOrder(stage, parties, index, crypto.randomUUID())], 'entered', []);
              }
            }} />
            {level} 주문 입력 생략 (상급심 {level === '항소심' ? '소송총비용·항소 이후 총비용' : '소송총비용'} 주문 적용)
          </label>}
          {omitted && <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
            {level} 참여자·지출 비용은 유지됩니다. 해당 관계를 포괄하는 상급심의 {level === '항소심' ? <>&lsquo;소송총비용&rsquo; 또는 &lsquo;항소 이후 총비용&rsquo;</> : <>&lsquo;소송총비용&rsquo;</>} 주문을 적용합니다.
            {appliedStages[index].rules.length > 0 && ` 상급심 주문이 포함하지 않는 관계에는 보관된 ${level} 주문을 적용합니다.`}
            {!!stage.omittedRules?.length && ` 기존 주문 ${stage.omittedRules.length}건은 보관되며, 생략을 해제하면 복원됩니다.`}
          </p>}
          {!omitted && controls && <ClaimControls stage={stage} rules={orders} sides={sides} linked={linked}
            update={rules => onUpdateStageRules(stage.id, rules, 'entered')} />}
          {stage.rules.length === 1 && !linked && !stage.partialCounter && !stage.appealCounterFiling &&
            !orderIssues(stage, orders[0], parties).length &&
            <div className="flex flex-wrap gap-2">
              {(['left', 'right'] as const).map(side => {
                const original = orders[0];
                const count = original[side].length;
                if (!canSplitPartyOrder(original, side)) return null;
                const group = side === 'left' ? '신청인 측' : '상대방 측';
                return <button type="button" className={button} key={side} onClick={() => {
                  if (!window.confirm(`${group} ${count}명의 주문을 1명씩 나눌까요? 비용 범위와 부담 방식은 유지됩니다. 분리 후 각 주문의 비율을 확인하세요.`)) return;
                  const separate = splitPartyOrder(original, side, () => crypto.randomUUID());
                  if (separate) onUpdateStageRules(stage.id, separate, 'entered');
                }}>{group} 당사자별로 나누기 · {count}명</button>;
              })}
            </div>}
          {!omitted && orders.map((rule, orderIndex) => <div key={rule.id} className="space-y-3 border-t border-slate-200 pt-3">
            <div className={`flex items-start justify-between gap-3 ${stage.rules.length ? 'rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5' : ''}`}>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <h4 className="text-xs font-bold text-slate-700">주문 {orderIndex + 1}</h4>
                  {stage.rules.length > 0 && <strong className="break-words text-sm text-blue-950">{orderDescription(rule, {
                    left: orderSideLabel(stage, rule.left, '신청인'),
                    right: orderSideLabel(stage, rule.right, '피신청인'),
                  })}</strong>}
                </div>
                {stage.rules.length > 0 && <p className="break-words text-xs leading-relaxed text-slate-700">
                  {[rule.scope, rule.claim, rule.appealPart && `${rule.appealPart} 불복분`].filter(Boolean).join(' · ')}
                  {' · '}{rule.left.map(partyName).join(', ') || '신청인 측 미선택'} ↔ {rule.right.map(partyName).join(', ') || '피신청인 측 미선택'}
                </p>}
              </div>
              {stage.rules.length > 0 && <button type="button" className={`${button} shrink-0`}
                onClick={() => {
                  const rules = stage.rules.filter(r => r.id !== rule.id);
                  onUpdateStageRules(stage.id, rules, rules.length ? 'entered' : 'pending');
                }}>주문 {orderIndex + 1} 삭제</button>}
            </div>
            <OrderFold stage={stage} rule={rule} number={orderIndex + 1} parties={parties} stages={stages}>
            <OrderEditor sides={sides} paired={paired} stage={stage} stages={stages} index={index} rule={rule} parties={parties} label={label}
              change={patch => onUpdateStageRules(stage.id, patchOrder(stage, rule, patch), 'entered')} />
            {!stage.rules.length && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/50 px-3 py-2">
                <span className="text-xs text-slate-700">
                  위 {level} 주문 내용을 확인한 뒤 버튼을 눌러 반영하세요.
                </span>
                <button
                  type="button"
                  className="cursor-pointer rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700"
                  onClick={() => onUpdateStageRules(stage.id, [rule])}
                >
                  이 주문 확인·반영
                </button>
              </div>
            )}
            </OrderFold>
          </div>)}
          {stage.rules.length > 0 && <button type="button" className={button} onClick={() => {
            const next = suggestedOrder(stage, parties, index, crypto.randomUUID());
            onUpdateStageRules(stage.id, [...stage.rules, { ...next, left: [], right: [] }]);
            locate?.(orderInputId(stage.id, next.id));
          }}>+ 적용 대상이 다른 주문 추가</button>}
        </div>;
      })}
      {!stageId && showSummary && <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/30 p-4">
        {!summaryOnly && <h3 className="text-sm font-bold text-slate-900">당사자 관계별 최종 적용 주문</h3>}
        <p className="text-xs text-slate-600">각 심급 비용에 최종 적용되는 당사자별 부담 기준입니다 (&lsquo;소송총비용&rsquo; 주문이 있는 관계는 상급심 주문 자동 반영).</p>
        {summary.issues.map(issue => <p key={issue} role="alert" className="text-xs text-red-700">{issue}</p>)}
        {stages.map((stage, index) => {
          const claims = [...new Map(summary.rows.filter(row => row.stage === index)
            .map(row => [`${row.claim || '전체'}:${row.appealPart || ''}`, { claim: row.claim, appealPart: row.appealPart }])).values()];
          return claims.map(({ claim, appealPart }) => {
            const rows = summary.rows.filter(row => row.stage === index && row.claim === claim && row.appealPart === appealPart);
            const scopeLabel = `${stageLevel(stage, index)} 비용${claim ? ' · ' + claim : ''}${appealPart ? ' · ' + appealPart + ' 불복분' : ''}`;
            return <div key={stage.id + ':' + scopeLabel} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <h4 className="border-b border-slate-200 bg-slate-100 px-4 py-3 text-sm font-bold text-slate-900">{scopeLabel}</h4>
              <table className="block w-full text-sm md:table md:table-fixed" aria-label={scopeLabel + ' 최종 적용 주문'}>
                <thead className="hidden bg-slate-50 text-left text-xs text-slate-600 md:table-header-group"><tr>
                  <th scope="col" className="bg-blue-50/60 px-3 py-2.5 md:w-[22%]">신청인 측</th>
                  <th scope="col" className="bg-blue-50/60 px-3 py-2.5 md:w-[12%]">부담 비율</th>
                  <th scope="col" className="px-3 py-2.5 md:w-[22%]">피신청인 측</th>
                  <th scope="col" className="px-3 py-2.5 md:w-[12%]">부담 비율</th>
                  <th scope="col" className="px-3 py-2.5 md:w-[32%]">적용 주문</th>
                </tr></thead>
              {parties.filter(isApplicantSideParty).map(applicant => {
                const relations = rows.filter(row => row.owner === applicant.id);
                if (!relations.length) return null;
                return <tbody key={applicant.id} className="block divide-y divide-slate-100 border-t-2 border-slate-200 first-of-type:border-t-0 md:table-row-group">
                  {relations.map(row => <tr key={row.opponent} className="grid grid-cols-2 gap-x-3 gap-y-2 p-3 md:table-row md:p-0">
                    <th scope="row" className="order-1 min-w-0 text-left align-top font-semibold text-blue-950 md:table-cell md:bg-blue-50/40 md:px-3 md:py-3">
                      <span className="mb-1 block text-xs font-normal text-slate-500 md:hidden">신청인 측</span>
                      <span className="line-clamp-2 break-all" title={partyName(row.owner)}>{partyName(row.owner)}</span>
                    </th>
                    <td className="order-3 min-w-0 align-top md:table-cell md:bg-blue-50/40 md:px-3 md:py-3">
                      <span className="mb-1 block text-xs text-slate-500 md:hidden">신청인 측 부담</span>
                      <OrderShare rule={row.rule} owner={row.owner} applicant />
                    </td>
                    <td className="order-2 min-w-0 align-top font-semibold text-slate-900 md:table-cell md:px-3 md:py-3">
                      <span className="mb-1 block text-xs font-normal text-slate-500 md:hidden">피신청인 측</span>
                      <span className="line-clamp-2 break-all" title={partyName(row.opponent)}>{partyName(row.opponent)}</span>
                    </td>
                    <td className="order-4 min-w-0 align-top md:table-cell md:px-3 md:py-3">
                      <span className="mb-1 block text-xs text-slate-500 md:hidden">피신청인 측 부담</span>
                      <OrderShare rule={row.rule} owner={row.owner} applicant={false} />
                    </td>
                    <td className="order-5 col-span-2 min-w-0 align-top text-xs text-slate-600 md:table-cell md:px-3 md:py-3">
                      <span className="mb-1 block text-xs text-slate-500 md:hidden">적용 주문</span>
                      <span className="inline-block rounded-md border border-slate-200 bg-slate-50 px-2 py-1">{stageLevel(stages[row.source], row.source)} · {row.rule.scope}{isReviewBurdenMode(row.rule.mode) && ` · ${row.rule.mode}`}</span>
                    </td>
                  </tr>)}
                </tbody>;
              })}
              </table>
            </div>;
          });
        })}
      </div>}
    </section>
  );
}
