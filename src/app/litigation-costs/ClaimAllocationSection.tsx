'use client';

import type { ReactNode } from 'react';
import { appealCounterFilingIds, isNewAppealCounter } from './appealCounter';
import { costOwnerIds, isApplicantSideParty, usesClaimRelations, type Level, type Party, type Stage } from './caseInput';
import { ClaimRelationInput } from './ClaimRelationInput';
import { stageMemberValue } from './costReview';
import { claimRelationIssue, stageClaimRelations } from './relationValues';

export const allocationId = (stageId: string, claim: string) => `allocation-${stageId}-${claim}`;

export function openStageAllocation(s: Stage, claim?: '본소' | '반소') {
  const targets = claim ? [claim] : ['본소', ...(s.counter ? ['반소'] : [])];
  const sections = targets.map(target => document.getElementById(allocationId(s.id, target)));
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
  const filingIds = new Set(appealCounterFilingIds(s.appealCounterFiling));
  const partialIds = s.partialCounter
    ? new Set([...s.partialCounter.counterPlaintiffIds, ...s.partialCounter.counterDefendantIds])
    : null;
  const people = parties.filter(p => {
    if (!s.members[p.id]) return false;
    if (!counter) return true;
    if (newCounter) return filingIds.has(p.id);
    if (partialIds) return partialIds.has(p.id);
    return true;
  });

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

  return (
    <section
      id={allocationId(s.id, claim)}
      aria-label={`${claim} 비용 안분 기준`}
      className="scroll-mt-24 rounded-lg border border-slate-200 bg-slate-50/50 p-3"
    >
      <h4 className="text-sm font-semibold text-slate-800">
        {claim} 비용 안분 기준
        <span className={`ml-2 text-xs font-normal ${needsAttention ? 'text-amber-800' : 'text-slate-600'}`}>
          {statusText}
        </span>
      </h4>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-slate-600">
          {counter && newCounter
            ? '당사자별 소가는 신규 반소 비용의 배분에 사용합니다.'
            : `당사자별 소가는 여러 당사자 사이의 비용 안분에 사용합니다. 상대방별 청구 비율이 다르거나 일부 상대방에게만 청구한 경우 청구 관계별 소가표를 선택하며, ${level} 전체 소가와 보수 한도에는 더하지 않습니다.`}
        </p>
        <div role="radiogroup" aria-label={`${claim} 비용 안분 방식`} className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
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
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
            <input
              type="radio"
              name={radioName}
              value="individual"
              className="accent-blue-700"
              checked={mode === 'individual'}
              onChange={() => patchStage({
                allocationByClaim: true,
                [individualKey]: true,
                [matrixFlagKey]: false,
              })}
            />
            당사자별 소가 입력 (기본)
          </label>
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
            <input
              type="radio"
              name={radioName}
              value="relations"
              className="accent-blue-700"
              checked={mode === 'relations'}
              onChange={() => patchStage({
                allocationByClaim: true,
                [matrixFlagKey]: true,
                [matrixRowsKey]: matrixRows,
              })}
            />
            청구 관계별 소가표 입력 (상세)
            <span className="text-xs font-normal text-slate-500">(상대방별 청구 비율이 다르거나 일부 상대방에게만 청구한 경우)</span>
          </label>
        </div>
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
          <div className="grid items-start gap-4 md:grid-cols-2">
            {renderPartyValues(applicantPeople, true, claim)}
            {renderPartyValues(opponentPeople, false, claim)}
          </div>
        )}
      </div>
    </section>
  );
}
