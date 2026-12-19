'use client';

import type { ReactNode } from 'react';
import { isNewAppealCounter } from './appealCounter';
import { costOwnerIds, isApplicantSideParty, usesClaimRelations, type Level, type Party, type Stage } from './caseInput';
import { ClaimRelationInput, overlappingClaimIds } from './ClaimRelationInput';
import { allocationSums, amountText, individualPatch, relationSummary, sumPatch } from './allocationReuse';
import { InputFold } from './InputFold';
import { button } from './formControls';
import { stageClaimValueWithExpansion, stageMemberValue } from './costReview';
import { claimAllocationParties, claimRelationIssue, stageClaimRelations } from './relationValues';

export const allocationId = (stageId: string, claim: string) => `allocation-${stageId}-${claim}`;

export function openStageAllocation(s: Stage, claim?: '본소' | '반소') {
  const targets = claim ? [claim] : ['본소', ...(s.counter ? ['반소'] : [])];
  const sections = targets.map(target => document.getElementById(allocationId(s.id, target)));
  for (const section of sections) {
    const fold = section?.querySelector?.<HTMLDetailsElement>(':scope > .lc-fold');
    if (fold) fold.open = true;
  }
  sections[0]?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
}

type Props = {
  stage: Stage;
  level: Level;
  claim: '본소' | '반소';
  parties: Party[];
  label: (party: Party) => string;
  patchStage: (patch: Partial<Stage>) => void;
  renderPartyValues: (people: Party[], isApplicantSide: boolean, claim: '본소' | '반소') => ReactNode;
};

export function ClaimAllocationSection({ stage: s, level, claim, parties, label, patchStage, renderPartyValues }: Props) {
  const counter = claim === '반소';
  const newCounter = isNewAppealCounter(s);
  const people = claimAllocationParties(s, parties, claim);

  const applicantPeople = people.filter(isApplicantSideParty);
  const opponentPeople = people.filter(p => !isApplicantSideParty(p));
  const multiSidePeople = [
    ...(applicantPeople.length > 1 ? applicantPeople : []),
    ...(opponentPeople.length > 1 ? opponentPeople : []),
  ];

  const usesMatrix = usesClaimRelations(s, claim);
  const useIndividual = counter ? s.useCounterIndividualValues === true : s.useIndividualValues !== false;
  const individualActive = !usesMatrix && useIndividual;
  const matrixRows = stageClaimRelations(s, claim);
  const hasSavedIndividual = Boolean(
    (counter ? s.counterValues : s.mainValues)?.length ||
    people.some(p => {
      const m = s.members[p.id];
      return counter ? Boolean(m.counterValue) : Boolean(m.value);
    }),
  );
  const hasSavedMatrix = matrixRows.length > 0;
  const hasSaved = hasSavedIndividual || hasSavedMatrix;

  if (multiSidePeople.length === 0 && !hasSaved && !usesMatrix) return null;

  const relevantCosts = s.costs.filter(c => !c.claim || c.claim === '공통' || c.claim === claim);
  const needed = multiSidePeople.length > 0 && relevantCosts.some(c =>
    (costOwnerIds(c).length > 1 && (c.method === '안분' || c.method === '소가 비율')) || c.opponentMethod === '안분');

  const matrixIssue = usesMatrix && hasSavedMatrix ? claimRelationIssue(s, parties, claim) : '';
  const hasPositiveMatrix = matrixRows.some(r => /^\d{1,16}$/.test(r.amount) && BigInt(r.amount) > 0n);
  const missingIndividual = individualActive && needed && multiSidePeople.some(p => stageMemberValue(s, p.id, counter) === null);
  const invalidIndividual = individualActive && people.some(p => {
    const m = s.members[p.id], value = counter ? m.counterValue : m.value;
    return Boolean(value && !/^\d{1,16}$/.test(value));
  });

  const needsAttention = usesMatrix
    ? Boolean(matrixIssue) || (needed && !hasPositiveMatrix)
    : Boolean(invalidIndividual) || (needed && (!individualActive || missingIndividual));

  const statusText = needsAttention
    ? '확인 필요'
    : usesMatrix
      ? (hasSavedMatrix ? '청구 관계별 소가표 설정됨' : '청구 관계별 소가표 사용 중')
      : hasSavedIndividual
        ? (individualActive ? '설정됨' : '보관된 입력 있음 · 미적용')
        : individualActive
          ? '사용 중'
          : multiSidePeople.length > 0
            ? '필요 시 설정'
            : '선택 사항';

  const mode: 'equal' | 'individual' | 'relations' = usesMatrix ? 'relations' : individualActive ? 'individual' : 'equal';
  const radioName = `allocation-mode-${s.id}-${claim}`;
  const individualKey = counter ? 'useCounterIndividualValues' : 'useIndividualValues';
  const matrixFlagKey = counter ? 'useCounterClaimRelations' : 'useClaimRelations';
  const matrixRowsKey = counter ? 'counterClaimRelations' : 'claimRelations';

  const basic = { allocationByClaim: true, [individualKey]: true, [matrixFlagKey]: false };
  const detailed = { allocationByClaim: true, [matrixFlagKey]: true, [matrixRowsKey]: matrixRows };
  const summary = relationSummary(s, parties, claim);
  const converted = new Map<string, string>();
  for (const person of multiSidePeople) {
    const amount = summary?.totals.get(person.id);
    if (amount !== undefined && String(amount).length <= 16) converted.set(person.id, String(amount));
  }
  const canConvert = converted.size > 0 && converted.size === multiSidePeople.length &&
    !(counter ? s.counterValues : s.mainValues)?.length;
  const sums = allocationSums(s, parties, claim);
  const whole = stageClaimValueWithExpansion(s, claim);
  const compare = (input: HTMLInputElement) => input.closest('section')!.querySelector('dialog')!.showModal();

  const complete = usesMatrix
    ? Boolean(summary && hasPositiveMatrix)
    : individualActive && multiSidePeople.length > 0 &&
      multiSidePeople.every(p => stageMemberValue(s, p.id, counter) !== null);
  const overlap = usesMatrix && overlappingClaimIds(matrixRows).size > 0;
  const mismatch = sums.some(({ total }) => whole !== null && total !== whole);
  const summaryText = usesMatrix ? `청구 ${matrixRows.length}건`
    : individualActive ? `당사자별 · ${people.length}명` : statusText;

  return (
    <section
      id={allocationId(s.id, claim)}
      aria-label={`${claim} 비용 안분 기준`}
      className="scroll-mt-24 rounded-lg border border-slate-200 bg-slate-50/50 p-3"
    >
      <InputFold
        title={<h4 className="font-semibold">{claim} 비용 안분 기준<span className="sr-only">{statusText}</span></h4>}
        info={<>{summaryText}{overlap && ' · 중복 청구 확인'}{mismatch && ' · 전체 소가와 차이 있음'}</>}
        amount={sums.length ? sums.map(({ title, total }) => `${title} ${amountText(String(total))}`).join(' · ')
          : whole !== null ? `전체 소가 ${amountText(String(whole))}` : null}
        incomplete={!complete || whole === null}
        warning={needsAttention || overlap}
      >
      <div className="mt-2.5 space-y-2.5">
        <div role="radiogroup" aria-label={`${claim} 비용 안분 방식`} className="flex flex-wrap items-center gap-1.5">
          <label className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm ${mode === 'equal' ? 'border-blue-600 bg-white font-semibold text-blue-950' : 'border-slate-300 bg-white/60 text-slate-700'}`}>
            <input
              type="radio"
              name={radioName}
              value="equal"
              className="accent-blue-700"
              checked={mode === 'equal'}
              onChange={() => patchStage({
                allocationByClaim: true,
                [individualKey]: false,
                [matrixFlagKey]: false,
              })}
            />
            미사용 (균분)
          </label>
          <label className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm ${mode === 'individual' ? 'border-blue-600 bg-white font-semibold text-blue-950' : 'border-slate-300 bg-white/60 text-slate-700'}`}>
            <input
              type="radio"
              name={radioName}
              value="individual"
              className="accent-blue-700"
              checked={mode === 'individual'}
              onChange={e => usesMatrix && hasSavedMatrix ? compare(e.currentTarget) : patchStage(basic)}
            />
            당사자별 소가
          </label>
          <label className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm ${mode === 'relations' ? 'border-blue-600 bg-white font-semibold text-blue-950' : 'border-slate-300 bg-white/60 text-slate-700'}`}>
            <input
              type="radio"
              name={radioName}
              value="relations"
              className="accent-blue-700"
              checked={mode === 'relations'}
              onChange={e => hasSavedMatrix && hasSavedIndividual ? compare(e.currentTarget) : patchStage(detailed)}
            />
            청구 관계별 소가표
          </label>
        </div>
        <p className="lc-mode-tip">
          {mode === 'equal' ? '각 당사자의 몫이 같으면 비용 항목에서 균분을 선택하세요. 기존 비용의 배분 설정은 유지됩니다.'
            : mode === 'individual'
              ? (counter && newCounter
                ? '당사자별 소가는 신규 반소 비용의 배분에 사용합니다. 공동 청구는 공통소가로 묶으세요.'
                : `당사자별 소가는 비용 안분에만 사용하며 ${level} 전체 소가·보수 한도에는 더하지 않습니다.`)
              : '상대방별 청구 비율이 다르거나 일부 상대방에게만 청구한 경우 표에 입력하세요.'}
        </p>
        {hasSavedMatrix && (
          <dialog aria-label={`${claim} 안분 기준 변경`} className="m-auto max-h-[85vh] w-[min(94vw,560px)] overflow-auto rounded border border-slate-300 bg-white p-4 text-sm backdrop:bg-slate-900/35">
            <h4 className="font-semibold">{claim} 안분 기준 변경 · {usesMatrix ? '기본 입력으로 전환' : '보관된 상세표 사용'}</h4>
            <p className="my-2">상세표는 보관됩니다. 기본 입력에서는 상대방별 관계를 적용하지 않습니다. 공동 청구액은 각 참여자의 합계에 포함되므로 비율을 확인하세요.</p>
            <table className="w-full">
              <thead><tr><th>당사자</th><th>기본 입력</th><th>상세표 합계</th></tr></thead>
              <tbody>{multiSidePeople.map(p => (
                <tr key={p.id}>
                  <th scope="row">{label(p)}</th>
                  <td className="text-right">{amountText(s.members[p.id][counter ? 'counterValue' : 'value'])}</td>
                  <td className="text-right">{amountText(summary?.totals.get(p.id)?.toString())}</td>
                </tr>
              ))}</tbody>
            </table>
            {usesMatrix && !canConvert && <p className="mt-2 text-amber-800">공통소가 묶음, 미연결 당사자 또는 금액을 확인하세요. 자동 변환할 수 없습니다.</p>}
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <button type="button" className={button} onClick={e => e.currentTarget.closest('dialog')!.close()}>취소</button>
              <button type="button" className={button} onClick={e => {
                e.currentTarget.closest('dialog')!.close();
                patchStage(usesMatrix ? basic : detailed);
              }}>{usesMatrix ? '기존 기본 입력 사용' : '보관된 상세표 적용'}</button>
              {usesMatrix && canConvert && <button type="button" className="lc-primary" onClick={e => {
                e.currentTarget.closest('dialog')!.close();
                patchStage(individualPatch(s, claim, converted));
              }}>상세표 금액 적용</button>}
            </div>
          </dialog>
        )}
        {sums.map(({ title, total }) => {
          const patch = sumPatch(s, claim, total);
          const diff = whole === null ? null : total - whole;
          const isMismatch = diff !== null && diff !== 0n;
          return (
            <div key={title} className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded border px-2.5 py-1.5 text-xs ${isMismatch ? 'border-amber-200 bg-amber-50/60' : 'border-slate-200 bg-white/80'}`}>
              <strong>{title} {amountText(String(total))}</strong>
              <span className="text-slate-600">{claim} 전체 소가 {amountText(whole?.toString())}</span>
              {diff !== null && <span className={diff ? 'font-semibold text-amber-800' : 'font-semibold text-teal-800'}>
                {diff ? `차액 ${diff > 0n ? '+' : ''}${diff.toLocaleString('ko-KR')}원` : '일치'}
              </span>}
              {patch && diff !== 0n && <button type="button" className={button}
                onClick={() => {
                  if (whole === null || window.confirm(`${level} ${claim} 전체 소가를 변경할까요?
${amountText(String(whole))} → ${amountText(String(total))}
변호사보수 한도에 영향을 줄 수 있습니다.`)) patchStage(patch);
                }}>안분 합계 적용</button>}
              {!patch && diff !== 0n && <span className="text-slate-500">{String(total).length > 16 ? '16자리 초과' : '불복금액 기준 자동 산정'}</span>}
            </div>
          );
        })}
        {needsAttention && (
          <p role="status" className="text-xs text-amber-800">
            {usesMatrix
              ? (matrixIssue || '비용에서 선택한 안분 기준을 확인하고 청구 관계별 소가표에 금액을 입력하세요.')
              : '비용에서 선택한 안분 기준을 확인하고 필요한 당사자별 소가를 입력하세요.'}
          </p>
        )}
        {usesMatrix ? (
          <ClaimRelationInput
            stage={s}
            level={level}
            claim={claim}
            parties={parties}
            label={label}
            changeScope={enabled => patchStage({
              allocationByClaim: true,
              [counter ? 'allocateToCounterClaimOpponents' : 'allocateToClaimOpponents']: enabled,
            })}
            change={rows => patchStage({
              allocationByClaim: true,
              [matrixFlagKey]: true,
              [matrixRowsKey]: rows,
            })}
          />
        ) : (individualActive || hasSavedIndividual) && (
          <div className={applicantPeople.length > 1 && opponentPeople.length > 1 ? 'grid items-start gap-3 md:grid-cols-2' : 'space-y-2'}>
            {renderPartyValues(applicantPeople, true, claim)}
            {renderPartyValues(opponentPeople, false, claim)}
          </div>
        )}
      </div>
      </InputFold>
    </section>
  );
}
