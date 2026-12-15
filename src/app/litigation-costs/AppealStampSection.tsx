'use client';
import type { InputIssue } from './workspaceTools';
import { type ReactNode } from 'react';
import { costOwnerIds, isApplicantSideParty, usesClaimRelations, type Cost, type Party, type PartySide, type Stage } from './caseInput';
import { reviewScopeValues, reviewTerms } from './appealValues';
import { CostEditor } from './CostEditor';
import { ExpansionStampFeeReference, CounterFilingStampFeeReference, StampFeeReference } from './StampFeeReference';
import { Field, Pick, button } from './formControls';
import { isTotalStamp, stampScopeIssue, stampScopes, stampScopeValue, syncTotalStampOwners, totalStampOwnerIds } from './stampCosts';
import { totalStampPartyValue } from './costReview';
import { claimOwnerAmounts } from './relationValues';
import { convertTotalStampCosts } from './totalStampConversion';
import { isNewAppealCounter } from './appealCounter';
import { openAppealAllocation } from './AppealValueSection';

type Props = { issues?: InputIssue[]; stage: Stage; stages: Stage[]; parties: Party[]; side: PartySide; label: (party: Party) => string;
  onCostsChange: (costs: Cost[]) => void;
  costs: Cost[]; legacy: ReactNode; section?: 'expense' | 'all' };

function optionalStamp(key: string, title: string, entered: boolean, children: ReactNode) {
  return <details key={key} open={entered} className={entered ? 'lc-stamp-entered space-y-2' : 'space-y-2'}>
    <summary className="cursor-pointer text-sm font-semibold text-blue-800">
      {title} 입력 · {entered ? '계산에 포함 (제외하려면 삭제)' : '선택'}
    </summary>
    {children}
  </details>;
}

export function AppealStampSection({ stage: s, stages, parties, side, label, issues, onCostsChange, costs, legacy, section = 'all' }: Props) {
  const { action, level, appellant } = reviewTerms(s);
  const values = reviewScopeValues(s);
  const totals = costs.filter(isTotalStamp);
  const old = costs.filter(cost => !isTotalStamp(cost) && cost.stampEntry !== 'expansion' && cost.stampEntry !== 'counter-filing');
  const filingPayers = isNewAppealCounter(s) ? parties.filter(p => isApplicantSideParty(p) === (side === '신청인측') &&
    s.appealCounterFiling?.plaintiffIds.includes(p.id) && s.members[p.id]) : [];
  const expansions = (s.claimExpansions || []).flatMap(expansion => {
    const payer = parties.find(p => p.id === expansion.partyId);
    return payer && isApplicantSideParty(payer) === (side === '신청인측') ? [{ expansion, payer }] : [];
  });
  const ownerIds = totalStampOwnerIds(s, parties, side);
  const scopes = stampScopes(s, parties, side);
  const hasBothClaims = scopes.some(scope => scope.claim === '본소') && scopes.some(scope => scope.claim === '반소');
  const replace = (cost: Cost, patch: Partial<Cost>) => onCostsChange(s.costs.some(row => row.id === cost.id)
    ? s.costs.map(row => row.id === cost.id ? { ...cost, ...patch } : row)
    : [...s.costs, { ...cost, ...patch }]);
  const baseId = `stamp:${s.id.slice(0, 36)}:${side}:total`;
  let draftId = baseId, suffix = 0;
  while (s.costs.some(cost => cost.id === draftId)) draftId = `${baseId}:${++suffix}`;
  const draft: Cost = { id: draftId, side, kind: '인지대', claim: '공통', stampEntry: level === '상고심' ? 'cassation-total' : 'appeal-total',
    payer: ownerIds[0] || '', ids: ownerIds, shared: ownerIds.length > 1, method: '안분', paid: '', refund: '0', title: '', evidence: '' };
  const entries = totals.length ? totals : !old.length && ownerIds.length ? [draft] : [];
  const filingEntries = costs.filter(cost => cost.stampEntry === 'counter-filing');
  if (!filingEntries.length && filingPayers.length) {
    const filingIds = filingPayers.map(p => p.id);
    const filingBaseId = `stamp:${s.id.slice(0, 36)}:${side}:filing`;
    let filingId = filingBaseId, filingSuffix = 0;
    while (s.costs.some(cost => cost.id === filingId)) filingId = `${filingBaseId}:${++filingSuffix}`;
    filingEntries.push({
      ...draft,
      id: filingId,
      claim: '반소',
      stampEntry: 'counter-filing',
      payer: filingIds[0] || '',
      ids: filingIds,
      shared: filingIds.length > 1,
      method: filingIds.length > 1 ? '안분' : '',
    });
  }
  const conversion = old.length && !totals.length ? convertTotalStampCosts(old, s, stages, parties, side) : undefined;
  const showFeeReference = Boolean(values) || !s.appellantSelection || s.appellantSelection === '양측' || s.appellantSelection === side;
  const isAppSide = side === '신청인측';
  const editors = entries.map(cost => {
      const update = (patch: Partial<Cost>) => replace(cost, patch);
      const allocation = cost.stampAllocation;
      const manual = allocation?.amounts;
      const ids = costOwnerIds(cost);
      const normalizedMethod = cost.method === '소가 비율' ? '안분' : cost.method;
      const scopeIssue = stampScopeIssue(cost, s, parties);
      const hasMultiOwnerScope = scopes.some(scope => scope.ownerIds.length > 1);
      const hasLegacyPartyValues = Boolean(
        allocation?.partyValues && Object.values(allocation.partyValues).some(map => map && Object.keys(map).length > 0)
      );
      const showOwnershipPanel = ids.length > 1 || ids.length === 0 || Boolean(scopeIssue) || hasLegacyPartyValues;
      const targetCounts = (['신청인', '피신청인', '신청외'] as const).map(group => {
        const count = parties.filter(p => p.group === group && ids.includes(p.id)).length;
        return count ? group + ' ' + count + '명' : '';
      }).filter(Boolean).join(' + ');

      const ownershipPanel = showOwnershipPanel ? (
        <div className="rounded-md bg-slate-50 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-semibold text-slate-600">비용 귀속자</span>
              {ids.length === 0 ? (
                <span className="text-xs text-slate-600">{appellant} 선택 필요</span>
              ) : (
                ids.map(id => {
                  const party = parties.find(p => p.id === id);
                  if (!party) return null;
                  return (
                    <span
                      key={id}
                      className={`rounded-md border px-2.5 py-1 text-sm font-semibold text-white ${
                        isAppSide ? 'border-blue-600 bg-blue-700' : 'border-slate-800 bg-slate-900'
                      }`}
                    >
                      ✓ {label(party)}
                    </span>
                  );
                })
              )}
              {scopeIssue && (
                <button
                  type="button"
                  className={button}
                  onClick={() => update(syncTotalStampOwners(cost, s, parties))}
                >
                  {action}범위에 맞춰 귀속 당사자 갱신
                </button>
              )}
            </div>

            {hasMultiOwnerScope && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-600">기준 :</span>
                {(['균분', '안분'] as const).map(opt => (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={normalizedMethod === opt}
                    onClick={() => update({ method: opt })}
                    className={`rounded border px-2.5 py-1 text-sm font-medium ${
                      normalizedMethod === opt
                        ? 'border-blue-500 bg-blue-100 text-blue-950'
                        : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {opt === '균분' ? '균분(1/n)' : '소가 비율 안분'}
                  </button>
                ))}
              </div>
            )}
          </div>

          {ids.length > 1 && (
            <p className="mt-2 text-sm font-semibold">
              {targetCounts}, 총 {ids.length}명
              {normalizedMethod === '균분' ? '에게 균분' : normalizedMethod === '안분' ? '에게 소가 비율 안분' : ' 선택'}
            </p>
          )}

          {normalizedMethod !== '균분' && scopes.map(scope => {
            const key = scope.claim === '본소' ? 'main' : 'counter';
            const hasScopeLegacyPartyValues = Boolean(
              allocation?.partyValues?.[key] && Object.keys(allocation.partyValues[key]!).length > 0
            );
            const useMatrixOwners = scope.ownerIds.length > 1 && !hasScopeLegacyPartyValues && usesClaimRelations(s, scope.claim);
            let matrixValues: bigint[] | null = null;
            let matrixError = '';
            if (useMatrixOwners) {
              try {
                matrixValues = claimOwnerAmounts(s, parties, scope.ownerIds, scope.claim);
              } catch (error) {
                matrixError = (error as Error).message;
              }
            }
            const ownerValues = scope.ownerIds.map((id, idx) => ({
              id,
              party: parties.find(p => p.id === id),
              value: useMatrixOwners
                ? (matrixValues ? matrixValues[idx] : null)
                : totalStampPartyValue(cost, s, id, scope.claim),
            }));
            const hasScopeMissing = scope.ownerIds.length > 1 && (Boolean(matrixError) || ownerValues.some(row => row.value === null));
            if (scope.ownerIds.length <= 1 && !hasScopeLegacyPartyValues) return null;
            return (
              <div key={scope.key} className="mt-2 space-y-1.5 text-xs text-slate-600">
                <p className="tabular-nums">
                  {scopes.length > 1 ? `${scope.claim} ` : ''}안분 기준 소가 ·{' '}
                  {ownerValues
                    .map(({ id, party, value }) => `${party ? label(party) : id} ${value === null ? '미입력' : value.toLocaleString('ko-KR') + '원'}`)
                    .join(' / ')}
                </p>
                {hasScopeMissing && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-amber-800">{matrixError || <>위 &lsquo;{scope.claim} 비용 안분 기준&rsquo;에서 당사자별 소가를 입력하거나 배분 기준을 균분으로 변경하세요.</>}</span>
                    <button type="button" className={button} onClick={() => openAppealAllocation(s, scope.claim)}>
                      {scope.claim} 비용 안분 기준 설정
                    </button>
                  </div>
                )}
                {hasScopeLegacyPartyValues && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span>이 인지대에 별도로 저장된 안분 소가가 적용 중입니다.</span>
                    <button
                      type="button"
                      className={button}
                      onClick={() => {
                        const nextPartyValues = { ...allocation?.partyValues };
                        delete nextPartyValues[key];
                        const hasRemainingPartyValues = Object.values(nextPartyValues).some(
                          map => map && Object.keys(map).length > 0
                        );
                        update({
                          stampAllocation:
                            manual || hasRemainingPartyValues
                              ? {
                                  ...(manual ? { amounts: manual } : {}),
                                  ...(hasRemainingPartyValues ? { partyValues: nextPartyValues } : {}),
                                }
                              : undefined,
                        });
                      }}
                    >
                      위 비용 안분 기준 소가 사용으로 전환
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : null;

      const showClaimAllocationBox = scopes.length > 1 || Boolean(manual);
      const footerContent = (showClaimAllocationBox || showFeeReference) ? (
        <div className="space-y-3">
          {showClaimAllocationBox && (
            <div className="space-y-2 rounded-md border border-blue-200 bg-blue-50/30 p-3">
              {scopes.length > 1 && (
                <Pick
                  label="본소·반소 인지대 배분 방식"
                  value={manual ? '직접 입력' : '자동 배분'}
                  options={['자동 배분', '직접 입력']}
                  names={{ '자동 배분': values ? '해당 측 불복금액 비율' : `${level} 소가 비율` }}
                  change={value => update({
                    stampAllocation: { ...allocation, amounts: value === '직접 입력' ? { main: '', counter: '' } : undefined },
                  })}
                />
              )}
              {manual && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {(['main', 'counter'] as const).map(key => (
                    <Field
                      key={key}
                      numeric
                      label={`${key === 'main' ? '본소' : '반소'} 인지대 실지출 배분액 (원)`}
                      value={manual[key]}
                      change={value => update({ stampAllocation: { ...allocation, amounts: { ...manual, [key]: value } } })}
                    />
                  ))}
                  <p className="text-xs text-slate-600 sm:col-span-2">두 배분액의 합계는 실지출액(납부액 − 환급액)과 같아야 합니다.</p>
                  {scopes.length <= 1 && (
                    <button
                      type="button"
                      className={button}
                      onClick={() => update({ stampAllocation: { ...allocation, amounts: undefined } })}
                    >
                      자동 배분으로 전환
                    </button>
                  )}
                </div>
              )}
              {scopes.map(scope => {
                const basis = stampScopeValue(scope, s);
                return (
                  <p key={scope.key} className="text-xs font-semibold text-slate-800">
                    {scope.claim}{scope.appealPart ? ` ${scope.appealPart} 불복분` : ''} · {scope.ownerIds.map(id => label(parties.find(p => p.id === id)!)).join(', ')}
                    {!manual && ` · 배분 기준 ${basis === null ? '금액 확인 필요' : basis.toLocaleString('ko-KR') + '원'}`}
                  </p>
                );
              })}
            </div>
          )}
          {showFeeReference && <StampFeeReference stage={s} level={level} scopes={scopes} />}
        </div>
      ) : undefined;

      return (
        <CostEditor issues={issues}
          key={cost.id}
          section={section}
          cost={cost}
          stage={s}
          stages={stages}
          parties={parties}
          label={label}
          update={update}
          ownershipPanel={ownershipPanel}
          footerContent={footerContent}
          remove={totals.length ? () => onCostsChange(s.costs.filter(row => row.id !== cost.id)) : undefined}
        />
      );
    });
  return <section aria-label={side + ' 인지대'} className="space-y-3 border-t border-slate-200 pt-3">
    {!entries.length && old.length > 0 && showFeeReference && <StampFeeReference stage={s} level={level} scopes={scopes} />}
    {entries.length > 0 && optionalStamp(baseId, isNewAppealCounter(s) ? '본소 항소 인지대' : level + ' 인지대', totals.length > 0, <>
      {hasBothClaims && <p className="text-xs text-slate-600">본소·반소 인지대는 합산해 납부액과 환급액을 각각 한 번만 입력하세요.</p>}
      {editors}
    </>)}
    {filingEntries.map(cost => optionalStamp(cost.id, '신규 반소 제기 인지대', costs.includes(cost),
      <CostEditor issues={issues}
        key={cost.id}
        section={section}
        cost={cost}
        stage={s}
        stages={stages}
        parties={parties}
        label={label}
        update={patch => replace(cost, patch)}
        onOpenAllocation={claim => openAppealAllocation(s, claim)}
        footerContent={<CounterFilingStampFeeReference stage={s} />}
        remove={s.costs.some(saved => saved.id === cost.id) ? () => onCostsChange(s.costs.filter(saved => saved.id !== cost.id)) : undefined}
      />
    ))}
    {!entries.length && !old.length && !expansions.length && !filingEntries.length && <p className="text-xs text-slate-600">{action}장 인지대를 입력하려면 {isNewAppealCounter(s) ? '본소' : '본소·반소'} {action}범위에서 해당 측 {appellant}을 먼저 선택하세요.</p>}
    {expansions.map(({ expansion, payer }) => {
      const saved = costs.find(cost => cost.expansionId === expansion.id);
      const draft: Cost = { id: expansion.id, kind: '인지대', stampEntry: 'expansion', expansionId: expansion.id,
        claim: expansion.claim, payer: payer.id, side, ids: [payer.id], shared: false, method: '', paid: '', refund: '0', title: '', evidence: '' };
      return optionalStamp(expansion.id, expansion.claim + ' 청구확장 인지대 · ' + label(payer), Boolean(saved), <>
        <CostEditor issues={issues} section={section} cost={saved || draft} stage={s} stages={stages} parties={parties} label={label}
          update={patch => replace(saved || { ...draft, id: crypto.randomUUID() }, patch)}
          remove={saved ? () => onCostsChange(s.costs.filter(cost => cost.id !== saved.id)) : undefined} />
        <p className="text-xs text-slate-600">항소장 인지대에 이미 입력한 납부액은 중복 입력하지 마세요.</p>
        <ExpansionStampFeeReference expansion={expansion} />
      </>);
    })}
    {old.length > 0 && <div className="space-y-3">
      <h4 className="text-sm font-bold text-slate-800">기존 인지대 내역</h4>
      {conversion?.cost && <button type="button" className={button} onClick={() => {
        const ids = new Set(old.map(cost => cost.id));
        onCostsChange([...s.costs.filter(cost => !ids.has(cost.id)), conversion.cost!]);
      }}>계산 결과를 유지하며 합계 입력으로 전환</button>}
      {conversion?.reason && <p className="text-xs text-slate-600">{conversion.reason}</p>}
      {legacy}
    </div>}
  </section>;
}
