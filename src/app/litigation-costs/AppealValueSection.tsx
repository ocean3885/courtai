'use client';

import type { ReactNode } from 'react';
import { AppealClaimSection, appealClaimFieldGrid } from './AppealClaimSection';
import { appealValueIssues, reviewScopeValues, reviewTerms } from './appealValues';
import { costOwnerIds, isApplicantSideParty, type AppealValues, type ClaimExpansion, type Party, type Stage } from './caseInput';
import { ClaimExpansionInput } from './ClaimExpansionInput';
import { appealCounterFilingCandidates, appealCounterFilingIds, appealCounterFilingIssue, hasCounterAppeal, isNewAppealCounter } from './appealCounter';
import { combinePartyValues, counterEffectiveValue, stageClaimValueWithExpansion, stageEffectiveValue, stageMemberValue } from './costReview';
import { Field } from './formControls';

type Claim = ClaimExpansion['claim'];
const won = (value: bigint) => value.toLocaleString('ko-KR') + '원';
const allocationId = (stageId: string, claim: string) => `allocation-${stageId}-${claim}`;

export function openAppealAllocation(s: Stage, claim?: Claim) {
  const targets = claim ? [claim] : ['본소', ...(s.counter ? ['반소'] : [])];
  const sections = targets.map(target => document.getElementById(allocationId(s.id, target)));
  sections.forEach(section => { if (section instanceof HTMLDetailsElement) section.open = true; });
  sections[0]?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
}

function renderAppealValueTotal(s: Stage) {
  if (!s.counter) return null;
  const { level } = reviewTerms(s);
  const main = stageEffectiveValue(s), counter = counterEffectiveValue(s);
  const mainTotal = stageClaimValueWithExpansion(s, '본소'), counterTotal = stageClaimValueWithExpansion(s, '반소');
  const mode = s.counterFeeMode;
  let content;
  if (main === null || counter === null) {
    content = <p>본소·반소의 {level} 소가를 확인하세요.</p>;
  } else if (mainTotal === null || counterTotal === null) {
    content = <p>청구확장의 변경 전·후 청구액을 확인하세요.</p>;
  } else if (!mode) {
    content = <p>보수 산정 설정에서 합산 또는 흡수를 선택하세요.</p>;
  } else {
    const total = combinePartyValues([mainTotal, counterTotal], mode);
    content = <>
      <p className="text-lg font-bold tabular-nums text-blue-950">{won(total)}</p>
      <p className="break-words text-xs leading-relaxed">
        {mode === '합산'
          ? `합산 · 본소 ${won(mainTotal)} + 반소 ${won(counterTotal)}`
          : `흡수 · 본소 ${won(mainTotal)}과 반소 ${won(counterTotal)} 중 큰 금액`}
      </p>
      {s.appealValues && Boolean(s.claimExpansions?.length) &&
        <p className="text-xs">청구확장 반영 금액입니다. 개별 보수는 각 항목의 대리 범위에 따라 계산합니다.</p>}
    </>;
  }
  return <section aria-label={`전체 ${level} 소가`} className="space-y-1 rounded-lg border border-blue-200 bg-white p-3.5">
    <h4 className="text-sm font-semibold text-slate-900">전체 {level} 소가</h4>
    <div className="space-y-1 text-sm text-slate-600" role="status" aria-atomic="true">{content}</div>
  </section>;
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
    const counter = claim === '반소';
    const filingIds = new Set(appealCounterFilingIds(filing));
    const people = parties.filter(p => s.members[p.id] && (!counter || !newCounter || filingIds.has(p.id)));
    const applicantPeople = people.filter(isApplicantSideParty);
    const opponentPeople = people.filter(p => !isApplicantSideParty(p));
    const multiSidePeople = [
      ...(applicantPeople.length > 1 ? applicantPeople : []),
      ...(opponentPeople.length > 1 ? opponentPeople : []),
    ];
    const enabled = counter ? s.useCounterIndividualValues === true : s.useIndividualValues !== false;
    const hasSaved = Boolean((counter ? s.counterValues : s.mainValues)?.length || people.some(p => {
      const m = s.members[p.id];
      return counter ? m.counterValue || m.counterRelationValues : m.value || m.relationValues;
    }));
    const relevantCosts = s.costs.filter(c => !c.claim || c.claim === '공통' || c.claim === claim);
    const needed = multiSidePeople.length > 0 && relevantCosts.some(c =>
      (costOwnerIds(c).length > 1 && (c.method === '안분' || c.method === '소가 비율')) || c.opponentMethod === '안분');
    const missing = enabled && needed && multiSidePeople.some(p => stageMemberValue(s, p.id, counter) === null);
    const invalid = enabled && people.some(p => {
      const m = s.members[p.id], value = counter ? m.counterValue : m.value;
      return value && !/^\d{1,16}$/.test(value);
    });
    const needsAttention = invalid || needed && (!enabled || missing);
    return <details id={allocationId(s.id, claim)} open={needsAttention || undefined}
      className="scroll-mt-24 rounded-lg border border-slate-200 bg-slate-50/50 p-3">
      <summary className="cursor-pointer text-sm font-semibold text-slate-800">
        {claim} 비용 안분 기준
        <span className={`ml-2 text-xs font-normal ${needsAttention ? 'text-amber-800' : 'text-slate-600'}`}>
          {needsAttention ? '확인 필요' : hasSaved ? enabled ? '설정됨' : '보관된 입력 있음 · 미적용' : multiSidePeople.length > 0 ? '필요 시 설정' : '선택 사항'}
        </span>
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-slate-600">{counter && newCounter ? '당사자별 소가는 신규 반소 비용의 배분에 사용합니다.' :
          `당사자별 소가는 여러 당사자 사이의 비용 안분에 사용합니다. 청구별 불복금액과 ${level} 소가에는 더하지 않습니다.`}</p>
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
          <input type="checkbox" className="accent-blue-700" checked={enabled}
            onChange={e => patchStage({ allocationByClaim: true, [counter ? 'useCounterIndividualValues' : 'useIndividualValues']: e.currentTarget.checked })} />
          {claim} 당사자별 비용 안분용 소가 사용
        </label>
        {!s.allocationByClaim && hasSaved && <p className="text-xs text-slate-600">기존 자료의 안분 방식이 적용 중입니다. 이 영역에서 금액이나 사용 여부를 변경하면 본소·반소별 안분 기준을 적용합니다.</p>}
        {needsAttention && <p role="status" className="text-xs text-amber-800">비용에서 선택한 안분 기준을 확인하고 필요한 당사자별 소가를 입력하세요.</p>}
        {(enabled || hasSaved) && <div className="grid items-start gap-4 md:grid-cols-2">
          {renderPartyValues(applicantPeople, true, claim)}
          {renderPartyValues(opponentPeople, false, claim)}
        </div>}
      </div>
    </details>;
  }

  return <section aria-label={`${action}범위·소가·비용 안분`} className="space-y-4 rounded-xl border border-blue-200 bg-blue-50/30 p-3 sm:p-4">
    <h3 className="text-base font-bold text-slate-900">{action}범위·소가·비용 안분</h3>
    <fieldset>
      <legend className="text-sm font-semibold text-slate-800">소가 산정 방식</legend>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {[true, false].map(detailed => (
          <div key={String(detailed)} className="space-y-1.5">
            <label
              className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${Boolean(values) === detailed ? 'border-blue-600 bg-white font-semibold text-blue-950' : 'border-slate-300 text-slate-700'}`}>
              <input type="radio" name={`appeal-mode-${s.id}`} className="accent-blue-700"
                aria-describedby={`appeal-mode-help-${s.id}-${detailed}`} checked={Boolean(values) === detailed}
                onChange={() => changeMode(detailed)} />
              {detailed ? newCounter ? '항소범위 상세 입력' : '불복금액으로 계산' : '소가 직접 입력'}
            </label>
            <p id={`appeal-mode-help-${s.id}-${detailed}`} className="text-xs leading-relaxed text-slate-600">
              {detailed ? `${action}로 다투는 부분을 금액으로 입력하면, 그 금액으로 ${level} 소가를 계산합니다.`
                : `불복금액만으로 소가를 구하기 어렵거나 사건기록의 소가를 그대로 쓸 때, 확인하거나 별도로 산정한 ${level} 소가를 입력합니다.`}
            </p>
          </div>
        ))}
      </div>
    </fieldset>
    {values && !s.mainValueTarget && <p role="alert" className="text-sm text-red-700">본소 원고 측을 먼저 선택하세요.</p>}
    {level === '항소심' && s.counter && <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-slate-800">반소 유형</legend>
      <div className="flex flex-wrap gap-2">
        {([['prior', '1심에서 제기한 반소'], ['new', '항소심에서 처음 제기한 반소']] as const).map(([mode, title]) =>
          <label key={mode} className="inline-flex min-h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-sm">
            <input type="radio" name={`appeal-counter-mode-${s.id}`} checked={(s.appealCounterMode || 'prior') === mode}
              onChange={() => changeCounterMode(mode)} />{title}
          </label>)}
      </div>
    </fieldset>}
    {(['본소', ...(hasCounterAppeal(s) ? ['반소'] : [])] as ('본소' | '반소')[]).map(claimName => {
      const key = claimName === '본소' ? 'main' : 'counter';
      const allocation = renderAppealAllocation(claimName);
      const expansionInput = level === '항소심' && <ClaimExpansionInput stage={s} claim={claimName} parties={parties} label={label}
        change={expansions => changeExpansions(claimName, expansions)} />;
      return values?.[key]
        ? <AppealClaimSection key={`${caseRevision}-${s.id}-${s.mainValueTarget}-${claimName}`} stage={s} claimName={claimName} parties={parties} label={label}
            change={claim => changeAppealValues({ ...values, [key]: claim })}
            changeCounterNumber={counterNumber => patchStage({ counterNumber })}>{expansionInput}{allocation}</AppealClaimSection>
        : <fieldset key={claimName} data-claim={claimName} className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
            <legend className="px-1 text-base font-bold text-slate-900">{claimName}</legend>
            <div className={appealClaimFieldGrid}>
              {claimName === '반소' && <Field label="반소 사건번호" value={s.counterNumber || ''}
                change={counterNumber => patchStage({ counterNumber })} />}
              <div className="md:col-start-1"><Field claimValue label={`${claimName} ${level} 소가 (원)`}
                value={claimName === '본소' ? s.value : s.counterValue}
                change={value => patchStage(claimName === '본소' ? { value } : { counterValue: value })} /></div>
            </div>
            {expansionInput}
            {allocation}
          </fieldset>;
    })}
    {newCounter && filing && <fieldset data-claim="반소" className="space-y-4 rounded-xl border border-slate-200 bg-white p-3.5">
      <legend className="px-1 text-base font-bold text-slate-900">반소</legend>
      {!s.mainValueTarget && <p className="text-xs text-slate-600">본소 원고 측을 먼저 선택하세요.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {([['plaintiff', 'plaintiffIds', '반소 제기자'], ['defendant', 'defendantIds', '반소 상대방']] as const).map(([role, key, title]) =>
          <fieldset key={role}>
            <legend className="text-sm font-semibold text-slate-800">{title}</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {appealCounterFilingCandidates(s, parties, role).map(p => <label key={p.id}
                className="inline-flex min-h-9 items-center gap-2 rounded border border-slate-200 px-2 text-sm">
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
    {hasCounterAppeal(s) && counterSettings}
    {!counterPending && counterFeeSettings}
    {(values && (s.costs.length > 0 || s.rules.some(rule => rule.appealPart)) ? appealValueIssues(s, parties) :
      [appealCounterFilingIssue(s, parties)].filter(Boolean)).map(issue => <p key={issue} role="alert" className="text-xs text-red-700">{issue}</p>)}
    {!counterPending && renderAppealValueTotal(s)}
  </section>;
}
