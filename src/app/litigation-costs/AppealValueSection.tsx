'use client';

import type { ReactNode } from 'react';
import { AppealClaimSection, appealClaimFieldGrid } from './AppealClaimSection';
import { appealValueIssues, reviewScopeValues, reviewTerms } from './appealValues';
import { type AppealValues, type ClaimExpansion, type Party, type Stage } from './caseInput';
import { ClaimAllocationSection, openStageAllocation } from './ClaimAllocationSection';
import { ClaimExpansionInput, createClaimExpansion } from './ClaimExpansionInput';
import { appealCounterFilingCandidates, appealCounterFilingIssue, hasCounterAppeal, isNewAppealCounter } from './appealCounter';
import { combineCounterStageValue, counterEffectiveValue, stageClaimValueWithExpansion, stageEffectiveValue } from './costReview';
import { button, Field } from './formControls';

type Claim = ClaimExpansion['claim'];
const won = (value: bigint) => value.toLocaleString('ko-KR') + '원';

export function openAppealAllocation(s: Stage, claim?: Claim) {
  openStageAllocation(s, claim);
}

function renderAppealValueTotal(s: Stage) {
  if (!s.counter) return null;
  const { level } = reviewTerms(s);
  const main = stageEffectiveValue(s), counter = counterEffectiveValue(s);
  const mainTotal = stageClaimValueWithExpansion(s, '본소'), counterTotal = stageClaimValueWithExpansion(s, '반소');
  const mode = s.counterFeeMode;
  let detail: string | null = null;
  let amountNode: ReactNode;

  if (mode === '직접 입력') {
    const total = combineCounterStageValue(s, mainTotal, counterTotal);
    if (total === null) {
      amountNode = <span className="text-sm text-slate-600">보수 산정 설정에서 전체 소가를 입력하세요.</span>;
    } else {
      detail = '직접 입력 · 본소·반소 전체 소가';
      amountNode = <span className="text-lg font-bold tabular-nums text-blue-950">{won(total)}</span>;
    }
  } else if (main === null || counter === null) {
    amountNode = <span className="text-sm text-slate-600">본소·반소의 {level} 소가를 확인하세요.</span>;
  } else if (mainTotal === null || counterTotal === null) {
    amountNode = <span className="text-sm text-slate-600">청구확장의 변경 전·후 청구액을 확인하세요.</span>;
  } else if (!mode) {
    amountNode = <span className="text-sm text-slate-600">보수 산정 설정에서 합산, 흡수 또는 직접 입력을 선택하세요.</span>;
  } else {
    const total = combineCounterStageValue(s, mainTotal, counterTotal)!;
    detail = mode === '합산'
      ? `합산 · 본소 ${won(mainTotal)} + 반소 ${won(counterTotal)}`
      : `흡수 · 본소 ${won(mainTotal)}과 반소 ${won(counterTotal)} 중 큰 금액`;
    if (s.appealValues && Boolean(s.claimExpansions?.length)) {
      detail += ' (청구확장 반영 · 개별 보수는 각 대리 범위 기준)';
    }
    amountNode = <span className="text-lg font-bold tabular-nums text-blue-950">{won(total)}</span>;
  }

  return (
    <section
      aria-label={`전체 ${level} 소가`}
      className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-lg border border-blue-200 bg-white px-3.5 py-2"
    >
      <h4 className="shrink-0 text-sm font-semibold text-slate-900">전체 {level} 소가</h4>
      <div
        role="status"
        aria-atomic="true"
        className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-1"
      >
        {amountNode}
        {detail && <p className="break-words text-xs leading-relaxed text-slate-600">{detail}</p>}
      </div>
    </section>
  );
}

type Props = {
  stage: Stage;
  parties: Party[];
  caseRevision: number;
  label: (party: Party) => string;
  patchStage: (patch: Partial<Stage>) => void;
  changeMode: (detailed: boolean) => void;
  changeCounterMode: (mode: 'prior' | 'new') => void;
  changeAppealValues: (values: AppealValues) => void;
  changeExpansions: (claim: Claim, expansions: ClaimExpansion[]) => void;
  renderPartyValues: (people: Party[], isApplicantSide: boolean, claim: Claim) => ReactNode;
  counterSettings: ReactNode;
  counterFeeSettings: ReactNode;
};

export function AppealValueSection({ stage: s, parties, caseRevision, label, patchStage, changeMode, changeAppealValues,
  changeCounterMode, changeExpansions, renderPartyValues, counterSettings, counterFeeSettings }: Props) {
  const values = reviewScopeValues(s);
  const { action, level } = reviewTerms(s);
  const newCounter = isNewAppealCounter(s);
  const filing = s.appealCounterFiling;
  const counterPending = level === '항소심' && s.appealCounterMode === 'pending';
  function renderAppealAllocation(claim: Claim) {
    return (
      <ClaimAllocationSection
        stage={s}
        level={level}
        claim={claim}
        parties={parties}
        label={label}
        patchStage={patchStage}
        renderPartyValues={renderPartyValues}
      />
    );
  }

  const hasTwoCards = hasCounterAppeal(s) || Boolean(newCounter && filing);
  return <section aria-label={`${action}범위·소가·비용 안분`} className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/30 p-3">
    <h3 className="text-base font-bold text-slate-900">{action}범위·소가·비용 안분</h3>
    <div className="grid grid-cols-1 items-start gap-x-6 gap-y-2 md:grid-cols-2">
      <fieldset className="min-w-0 space-y-1">
        <legend className="text-xs font-semibold text-slate-700">소가 산정 방식</legend>
        <div className="flex flex-wrap gap-1.5">
          {[true, false].map(detailed => (
            <label
              key={String(detailed)}
              className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm ${Boolean(values) === detailed ? 'border-blue-600 bg-white font-semibold text-blue-950' : 'border-slate-300 bg-white/60 text-slate-700'}`}>
              <input type="radio" name={`appeal-mode-${s.id}`} className="accent-blue-700"
                aria-describedby={`appeal-mode-help-${s.id}`} checked={Boolean(values) === detailed}
                onChange={() => changeMode(detailed)} />
              {detailed ? '불복금액으로 계산' : '소가 직접 입력'}
            </label>
          ))}
        </div>
        <p id={`appeal-mode-help-${s.id}`} className="text-xs text-slate-600">
          {values
            ? `${action} 불복금액으로 ${level} 소가를 자동 계산합니다.`
            : `사건기록 또는 별도 산정 ${level} 소가를 직접 입력합니다.`}
        </p>
      </fieldset>
      {level === '항소심' && s.counter && <fieldset className="min-w-0 space-y-1">
        <legend className="text-xs font-semibold text-slate-700">반소 유형</legend>
        <div className="flex flex-wrap gap-1.5">
          {([['prior', '1심에서 제기한 반소'], ['new', '항소심에서 처음 제기한 반소']] as const).map(([mode, title]) => {
            const active = (s.appealCounterMode || 'prior') === mode;
            return <label key={mode}
              className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm ${active ? 'border-blue-600 bg-white font-semibold text-blue-950' : 'border-slate-300 bg-white/60 text-slate-700'}`}>
              <input type="radio" name={`appeal-counter-mode-${s.id}`} className="accent-blue-700" checked={active}
                onChange={() => changeCounterMode(mode)} />{title}
            </label>;
          })}
        </div>
      </fieldset>}
    </div>
    {values && !s.mainValueTarget && <p role="alert" className="text-sm text-red-700">본소 원고 측을 먼저 선택하세요.</p>}
    <div className={hasTwoCards ? 'grid grid-cols-1 items-start gap-3 xl:grid-cols-2' : 'space-y-3'}>
      {(['본소', ...(hasCounterAppeal(s) ? ['반소'] : [])] as ('본소' | '반소')[]).map(claimName => {
        const key = claimName === '본소' ? 'main' : 'counter';
        const allocation = renderAppealAllocation(claimName);
        const hasExpansionRows = Boolean(s.claimExpansions?.some(expansion => expansion.claim === claimName));
        const expansionInput = level === '항소심' && <ClaimExpansionInput stage={s} claim={claimName} parties={parties} label={label}
          compactEmpty change={expansions => changeExpansions(claimName, expansions)} />;
        const addExpansionBtn = level === '항소심' && !hasExpansionRows ? (
          <button
            type="button"
            className={button}
            onClick={() => changeExpansions(claimName, [...(s.claimExpansions || []), createClaimExpansion(s, claimName, parties)])}
          >
            + 청구확장 추가
          </button>
        ) : null;
        return values?.[key]
          ? <AppealClaimSection key={`${caseRevision}-${s.id}-${s.mainValueTarget}-${claimName}`} stage={s} claimName={claimName} parties={parties} label={label}
              change={claim => changeAppealValues({ ...values, [key]: claim })}
              changeCounterNumber={counterNumber => patchStage({ counterNumber })}
              summaryAction={addExpansionBtn}
              allocation={allocation}>{expansionInput}</AppealClaimSection>
          : <fieldset key={claimName} data-claim={claimName} className="min-w-0 space-y-2.5 rounded-xl border border-slate-200 bg-white p-3">
              <legend className="px-1 text-base font-bold text-slate-900">{claimName}</legend>
              <div className={appealClaimFieldGrid}>
                {claimName === '반소' && <Field label="반소 사건번호" value={s.counterNumber || ''}
                  change={counterNumber => patchStage({ counterNumber })} />}
                <Field claimValue label={`${claimName} ${level} 소가 (원)`}
                  value={claimName === '본소' ? s.value : s.counterValue}
                  change={value => patchStage(claimName === '본소' ? { value } : { counterValue: value })} />
              </div>
              {addExpansionBtn && <div className="flex justify-end">{addExpansionBtn}</div>}
              {expansionInput}
              {allocation}
            </fieldset>;
      })}
      {newCounter && filing && <fieldset data-claim="반소" className="min-w-0 space-y-2.5 rounded-xl border border-slate-200 bg-white p-3">
        <legend className="px-1 text-base font-bold text-slate-900">반소 (항소심 신규 제기)</legend>
        {!s.mainValueTarget && <p className="text-xs text-slate-600">본소 원고 측을 먼저 선택하세요.</p>}
        <div className="grid gap-2.5 sm:grid-cols-2">
          {([['plaintiff', 'plaintiffIds', '반소 제기자'], ['defendant', 'defendantIds', '반소 상대방']] as const).map(([role, key, title]) =>
            <fieldset key={role}>
              <legend className="text-xs font-semibold text-slate-700">{title}</legend>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {appealCounterFilingCandidates(s, parties, role).map(p => <label key={p.id}
                  className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded border border-slate-200 px-2 py-1 text-sm">
                  <input type="checkbox" checked={filing[key].includes(p.id)} onChange={e => patchStage({
                    appealCounterFiling: { ...filing, [key]: e.target.checked ? [...filing[key], p.id] : filing[key].filter(id => id !== p.id) },
                  })} />{label(p)}
                </label>)}
              </div>
            </fieldset>)}
          <Field claimValue label="소가 (원)" value={filing.value} change={value => patchStage({ appealCounterFiling: { ...filing, value } })} />
          <Field label="반소 사건번호" value={filing.number} change={number => patchStage({ appealCounterFiling: { ...filing, number } })} />
        </div>
        {renderAppealAllocation('반소')}
      </fieldset>}
    </div>
    {hasCounterAppeal(s) && counterSettings}
    {!counterPending && counterFeeSettings}
    {(values && (s.costs.length > 0 || s.rules.some(rule => rule.appealPart)) ? appealValueIssues(s, parties) :
      [appealCounterFilingIssue(s, parties)].filter(Boolean)).map(issue => <p key={issue} role="alert" className="text-xs text-red-700">{issue}</p>)}
    {!counterPending && renderAppealValueTotal(s)}
  </section>;
}
