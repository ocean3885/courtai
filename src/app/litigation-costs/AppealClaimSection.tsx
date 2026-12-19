'use client';

import { counterPartyIds } from './appealCounter';
import { useState, type ReactNode } from 'react';
import { appealAppellantSide, appealClaimValue, reviewScopeValues, reviewTerms } from './appealValues';
import { isApplicantSideParty, type AppealAppellantSide, type AppealClaimValues, type Party, type Stage } from './caseInput';
import { claimExpansionIncreaseTotal } from './claimExpansions';
import { button, Field } from './formControls';

export const appealClaimFieldGrid = 'grid grid-cols-1 items-start gap-3 md:grid-cols-2';

type Props = {
  stage: Stage;
  claimName: '본소' | '반소';
  parties: Party[];
  label: (party: Party) => string;
  change: (claim: AppealClaimValues) => void;
  changeCounterNumber: (value: string) => void;
  children?: ReactNode;
  summaryAction?: ReactNode;
  allocation?: ReactNode;
};

export function AppealClaimSection({ stage, claimName, parties, label, change, changeCounterNumber, children, summaryAction, allocation }: Props) {
  const [pendingSide, setPendingSide] = useState<AppealAppellantSide | null>(null);
  const { action, level, appellant } = reviewTerms(stage);
  const claim = reviewScopeValues(stage)![claimName === '본소' ? 'main' : 'counter']!;
  const selection = appealAppellantSide(claim);
  const sideLabels = claimName === '반소'
    ? { 원고: '반소원고', 피고: '반소피고', 양측: '쌍방', 없음: `${action} 없음` }
    : { 원고: '원고', 피고: '피고', 양측: '쌍방', 없음: `${action} 없음` };
  const counterIds = claimName === '반소' ? counterPartyIds(stage, parties) : undefined;
  const people = parties.filter(p => stage.members[p.id] && (!counterIds || counterIds.includes(p.id) ||
    claim.plaintiff.partyIds.includes(p.id) || claim.defendant.partyIds.includes(p.id)));
  const plaintiffIsApplicant = claimName === '본소'
    ? stage.mainValueTarget === '신청인측' : stage.mainValueTarget === '피신청인측';
  const groups = (['원고', '피고'] as const).map(role => ({
    role, key: role === '원고' ? 'plaintiff' as const : 'defendant' as const,
    people: stage.mainValueTarget ? people.filter(p =>
      isApplicantSideParty(p) === (role === '원고' ? plaintiffIsApplicant : !plaintiffIsApplicant)) : [],
  }));
  const active = (side: AppealAppellantSide, role: '원고' | '피고') => side === role || side === '양측';
  function applySelection(side: AppealAppellantSide) {
    const next = { ...claim, appellantSide: side };
    for (const group of groups) {
      const part = claim[group.key];
      next[group.key] = active(side, group.role)
        ? { ...part, partyIds: part.partyIds.length ? part.partyIds : group.people.length === 1 ? [group.people[0].id] : [] }
        : { partyIds: [], amount: '' };
    }
    change(next);
    setPendingSide(null);
  }
  function select(side: AppealAppellantSide) {
    if (groups.some(group => !active(side, group.role) &&
      (claim[group.key].partyIds.length || claim[group.key].amount))) setPendingSide(side);
    else applySelection(side);
  }
  const appealValue = appealClaimValue(claim);
  const hasExpansions = stage.claimExpansions?.some(expansion => expansion.claim === claimName);
  const expansionValue = claimExpansionIncreaseTotal(stage, claimName);
  const total = appealValue === null || expansionValue === null ? null : appealValue + expansionValue;
  const activeGroups = groups.filter(group => active(selection, group.role));
  const summaryStatus = appealValue === null
    ? selection === '미선택' ? `${action}범위 선택 전` : `${appellant}·불복금액 입력 필요`
    : expansionValue === null ? '청구확장의 변경 전·후 청구액 입력 필요'
    : !hasExpansions ? selection === '없음' ? `${action} 없음 · 0원` : '선택한 불복금액으로 자동 계산'
    : null;

  return <fieldset className="min-w-0 space-y-2.5 rounded-xl border border-slate-200 bg-white p-3" data-claim={claimName}>
    <legend className="px-1 text-base font-bold text-slate-900">{claimName}</legend>
    <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-600">
      {groups.map(group => <p key={group.role}>
        <span className="font-semibold text-slate-800">{claimName} {group.role}</span>: {group.people.map(label).join(', ') || '당사자 선택 전'}
      </p>)}
    </div>
    {claimName === '반소' && <div className={appealClaimFieldGrid}>
      <Field label="반소 사건번호" value={stage.counterNumber || ''} change={changeCounterNumber} />
    </div>}
    <fieldset>
      <legend className="text-sm font-semibold text-slate-800">{claimName} {action}한 측</legend>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {(['원고', '피고', '양측', '없음'] as const).map(side => <label key={side}
          className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm has-disabled:cursor-not-allowed has-disabled:opacity-50 ${selection === side ? 'border-blue-600 bg-blue-50 font-semibold text-blue-950' : 'border-slate-300 text-slate-700'}`}>
          <input type="radio" name={`${stage.id}-${claimName}-appellant-side`} checked={selection === side}
            disabled={!stage.mainValueTarget} onChange={() => select(side)} className="accent-blue-700" />
          {sideLabels[side]}
        </label>)}
      </div>
    </fieldset>
    {pendingSide && <div role="alert" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-950">
      <p>{action}한 측을 변경하면 제외되는 측의 {appellant} 선택과 불복금액이 지워집니다. 비용 안분용 소가는 유지됩니다.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={() => applySelection(pendingSide)}>{action}한 측 변경</button>
        <button type="button" className={button} onClick={() => setPendingSide(null)}>취소</button>
      </div>
    </div>}
    {selection === '미선택' && <p className="text-xs text-slate-600">{action}한 측을 선택하세요. 해당 청구에 {action}가 없으면 {action} 없음을 선택하세요.</p>}
    {activeGroups.length > 0 && (
      <div className={activeGroups.length > 1 ? appealClaimFieldGrid : 'space-y-2'}>
        {activeGroups.map(group => {
          const part = claim[group.key];
          const singleActive = activeGroups.length === 1;
          return <div key={group.role} className={`min-w-0 border-t border-slate-100 pt-2 ${singleActive ? 'grid grid-cols-1 items-start gap-3 sm:grid-cols-2' : 'space-y-1.5'}`}>
            {!singleActive && <h4 className="text-xs font-semibold text-slate-700">{claimName} {group.role} 측</h4>}
            <div className="min-w-0 space-y-1">
              <fieldset>
                <legend className="text-xs font-medium text-slate-700">{claimName} {group.role} {appellant}</legend>
                {group.people.length === 1 && (!counterIds || counterIds.includes(group.people[0].id)) && part.partyIds.includes(group.people[0].id) ? <p className="mt-1 text-sm text-slate-800">{label(group.people[0])} · 자동 선택</p>
                  : <div className="mt-1 flex flex-wrap gap-1.5">{group.people.map(p => <label key={p.id}
                      className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1 text-sm text-slate-800">
                      <input type="checkbox" className="accent-blue-700" checked={part.partyIds.includes(p.id)} onChange={e => {
                        const partyIds = e.target.checked ? [...part.partyIds, p.id] : part.partyIds.filter(id => id !== p.id);
                        change({ ...claim, [group.key]: { ...part, partyIds } });
                      }} />{label(p)}
                    </label>)}</div>}
              </fieldset>
              {!part.partyIds.length && <p role="status" className="text-xs text-amber-800">실제 {action}한 당사자를 선택하세요.</p>}
            </div>
            <div className="min-w-0 space-y-1">
              <Field claimValue label={`${claimName} ${group.role} 불복금액 (원)`} value={part.amount}
                disabled={!part.partyIds.length} change={amount => change({ ...claim, [group.key]: { ...part, amount } })} />
              {!!part.partyIds.length && (!/^\d{1,16}$/.test(part.amount) || BigInt(part.amount) === BigInt(0)) &&
                <p role="status" className="text-xs text-amber-800">0원보다 큰 불복금액을 입력하세요.</p>}
            </div>
          </div>;
        })}
      </div>
    )}
    {children}
    <div
      aria-label={`${claimName} ${level} 소가`}
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border border-blue-200 bg-blue-50/50 px-3 py-2"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="text-sm font-semibold text-slate-900">{claimName} {level} 소가</span>
        {total !== null && (
          <span className="text-base font-bold tabular-nums text-blue-950">{total.toLocaleString('ko-KR')}원</span>
        )}
        {(hasExpansions || summaryStatus) && (
          <span className="text-xs text-slate-600 tabular-nums">
            {hasExpansions && (
              <>
                불복 소가 {appealValue === null ? '확인 필요' : `${appealValue.toLocaleString('ko-KR')}원`}
                {' + '}청구확장 소가 {expansionValue === null ? '확인 필요' : `${expansionValue.toLocaleString('ko-KR')}원`}
              </>
            )}
            {summaryStatus && <span role="status">{hasExpansions ? ` · ${summaryStatus}` : summaryStatus}</span>}
          </span>
        )}
      </div>
      {summaryAction}
    </div>
    {allocation}
  </fieldset>;
}
