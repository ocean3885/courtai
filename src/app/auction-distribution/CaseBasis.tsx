import { seizureContext, seizureFields } from '@/lib/auction/seizure';
import { formatWon } from '@/lib/auction-distribution';
import { reviewDistribution } from '@/lib/auction/review';
import { participation } from '@/lib/auction/participation';
import { makeParentRef, findParentMortgage } from '@/lib/auction/derivative';
import {
  lessonNumber,
  classifyTax,
  limits,
  newRules,
  previousTaxLimit,
  region,
  type Rules,
} from '@/lib/auction/rules';
import { baseline, smallTenantCap, taxList, type Catalog, type TaxKind } from '@/lib/auction/standards';
import { monthlyRentMultiplier } from '@/lib/auction/standards/commercial';
import { useContext, useMemo, useState, type ReactNode } from 'react';
import {
  type AuctionCaseV2,
  type AuctionClaimV2,
  type AuctionCreditorV2,
  type Fact,
  type FieldDefinition,
  guidedFields as claimFields,
  intakeFields,
} from '@/lib/auction-distribution-v2';
import { invalidAmount } from './inputGuide';
import { Field, FactField, MissingLabels, MoneyInput, secondaryButton } from './IntakeFields';
import { splitEssentialAndAdvanced } from './claimGroups';
import { prepareCaseForReview, resolveRuleDate } from './intakeDefaults';
import type { StoredReport } from '@/lib/auction/intake';
export function useCaseReview(data: AuctionCaseV2) {
  const prepared = useMemo(() => prepareCaseForReview(data), [data]);
  const result = useMemo(() => reviewDistribution(prepared, baseline), [prepared]);
  return { prepared, result, catalog: baseline };
}
type Review = ReturnType<typeof useCaseReview>;
export function CaseBasis({
  data,
  review,
  updateCase,
  frozen,
  section = 'all',
}: {
  data: AuctionCaseV2;
  review: Review;
  updateCase: <K extends keyof AuctionCaseV2>(key: K, value: AuctionCaseV2[K]) => void;
  frozen: StoredReport | null;
  section?: 'notices' | 'rules' | 'arrears' | 'all';
}) {
  const { catalog } = review;
  const [overrideOpen, setOverrideOpen] = useState(false);
  const rules = data.rules;
  const example = rules?.sample || data.exampleNumber;
  const arrears = rules?.arrears || [];
  const taxLimit = invalidAmount(rules?.previousLimit) || arrears.some(r => invalidAmount(r.amount))
    ? undefined : previousTaxLimit(data);
  const updateRules = (patch: Partial<Rules>) => updateCase('rules', { ...newRules(), ...rules, ...patch });
  function editArrears(i: number, update: Partial<(typeof arrears)[number]>) {
    updateRules({ arrears: arrears.map((r, k) => (k === i ? { ...r, ...update } : r)) });
  }
  const resolved = resolveRuleDate(data);
  const autoResolved = resolveRuleDate({ ...data, rules: rules ? { ...rules, date: '' } : undefined });
  const isManualRuleDate = Boolean(rules?.date && rules.date !== autoResolved.date);
  const displayResolved = isManualRuleDate ? resolved : autoResolved.date ? autoResolved : resolved;
  const effectiveDate = resolved.date;
  const zone = rules?.zone || region(data.location, effectiveDate, catalog);
  const basis = rules && limits(zone, effectiveDate, data.buildingType === 'housing', catalog);

  const showNotices = section === 'all' || section === 'notices';
  const showRules = section === 'all' || section === 'rules';
  const showArrears = section === 'all' || section === 'arrears';

  return (
    <>
      {showNotices && example && (
        <p className="rounded-[4px] border border-[#b9d9d7] border-l-4 border-l-[#137975] bg-[#e2f2f1]/60 px-3 py-2 text-[13px] leading-5 text-[#17365d]">
          <strong className="text-[#0d5c59]">연습용 사례 {lessonNumber(example)} · </strong>
          {example === 1
            ? '순위 검증용으로 금액과 일부 날짜를 가정했습니다. 종기 후 지방세 추가분은 제외합니다.'
            : example === 3
              ? '집행비용을 공제한 실제 배당할 금액의 절반이 소액임차인 전체의 최우선변제 한도입니다.'
              : example === '6b'
                ? '가압류 배당액은 원 단위로 안분합니다.'
                : '자료에 없는 상세 날짜·세목·증빙 조건은 예제용으로 가정했습니다.'}
        </p>
      )}
      {showNotices && frozen && (
        <details className="rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-2 text-[13px] text-[#17365d]">
          <summary className="cursor-pointer font-semibold">저장 당시 결과</summary>
          <p className="my-1.5 text-[#4b6086]">현재 화면은 입력값을 다시 계산합니다. 아래는 불러온 시점의 저장본입니다.</p>
          {frozen.draft ? (
            <div className="space-y-0.5 text-[13px]">
              <strong className="text-[#0d5c59]">배당액 {formatWon(BigInt(frozen.draft.distributed))}</strong>
              {frozen.draft.payouts?.map((p) => (
                <p key={p.name}>
                  {p.name} · {formatWon(BigInt(p.amount))}
                </p>
              ))}
            </div>
          ) : (
            '검토 중 저장한 사건입니다.'
          )}
        </details>
      )}
      {showRules &&
        rules &&
        (() => {
          const hasTenant = data.creditors.some(c => c.claims.some(q =>
            q.kind === 'housingTenant' || q.kind === 'commercialTenant'));
          const showBasisBanner = Boolean(data.buildingType && data.buildingType !== 'other');
          const toggleLabel = overrideOpen ? '닫기' : isManualRuleDate ? '기준일 변경' : '직접 지정';
          return (
            <div className="space-y-2.5 border-t border-[#dce2e8] pt-2.5 text-[13px]">
              {(hasTenant || data.tenantFundNeedsSplit) && (
                <div className="space-y-1 text-xs leading-5 text-[#4b6086]">
                  <p>주택·상가 소액임차인 전체의 최우선변제 한도는 실제 배당할 금액의 1/2입니다.
                    {!data.tenantFundNeedsSplit && review.result.available > 0n && (
                      <strong className="ml-1 text-[#0d5c59]">
                        {formatWon(review.result.available)} × 1/2 = {formatWon(smallTenantCap(review.result.available))}
                      </strong>
                    )}
                  </p>
                  <label className="flex items-start gap-2">
                    <input type="checkbox" className="mt-1" checked={!!data.tenantFundNeedsSplit}
                      onChange={e => updateCase('tenantFundNeedsSplit', e.target.checked)} />
                    건물과 대지의 배당재원을 따로 계산해야 합니다
                  </label>
                  <p>임대인 소유 대지는 원칙적으로 포함합니다. 분할매각, 다른 소유자의 대지, 나대지에 저당권 설정 후 신축한 건물 등은 재원 구분이 필요합니다.</p>
                  {data.tenantFundNeedsSplit && (
                    <p className="text-amber-900">소액임차인이 있으면 배당표 생성을 보류합니다. 분할매각 시 먼저 변제받은 금액도 확인하세요.</p>
                  )}
                </div>
              )}
              {showBasisBanner ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-[#b9d9d7] bg-[#e2f2f1]/60 px-3 py-1.5 text-[13px] font-medium text-[#0d5c59]">
                  <p>
                    {basis
                      ? `${[
                          basis.zone + ' 제' + basis.band + '지역',
                          basis.since + ' 시행표',
                          basis.law,
                          '소액 상한 ' + formatWon(basis.threshold),
                          '개별 최우선 한도 ' + formatWon(basis.limit),
                          basis.scope ? '상가 적용 한도 ' + formatWon(basis.scope) : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')} · 기준일 ${displayResolved.date} (${displayResolved.label})`
                      : zone && effectiveDate
                        ? `기준일 ${displayResolved.date} (${displayResolved.label})에 적용할 ${data.buildingType === 'commercial' ? '상가' : '주택'} 보호 기준표가 수록되어 있지 않습니다.${data.buildingType === 'commercial' ? ' (상가 기준은 2019-04-02 시행표부터 수록)' : ''}`
                        : `소재지와 경매 일정(배당기일 등)을 입력하면 소액임차인 보호 기준이 자동 적용됩니다.${displayResolved.date ? ` (기준일 ${displayResolved.date}, ${displayResolved.label})` : ''}`}
                  </p>
                  <button
                    type="button"
                    className="shrink-0 min-h-0! text-xs font-semibold text-[#137975] underline underline-offset-2"
                    onClick={() => setOverrideOpen((open) => !open)}
                  >
                    {toggleLabel}
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-1.5 text-xs text-[#4b6086]">
                  <p>
                    시행령 적용 기준일:{' '}
                    {displayResolved.date ? `${displayResolved.date} (${displayResolved.label})` : '경매 일정(배당기일 등) 입력 시 자동 적용'}
                  </p>
                  <button
                    type="button"
                    className="shrink-0 min-h-0! text-xs font-semibold text-[#137975] underline underline-offset-2"
                    onClick={() => setOverrideOpen((open) => !open)}
                  >
                    {toggleLabel}
                  </button>
                </div>
              )}
              {overrideOpen && (
                <div className="space-y-2 rounded-[4px] border border-[#dce2e8] bg-[#f8fafc] p-2.5">
                  <div className="flex flex-wrap items-end gap-2.5">
                    <div className="w-full sm:w-64">
                      <Field
                        label="시행령 적용 기준일 (예외 시 직접 지정)"
                        type="date"
                        value={rules.date}
                        onChange={(date) => updateRules({ date })}
                      />
                    </div>
                    {rules.date && (
                      <button
                        type="button"
                        className={`${secondaryButton} min-h-0! py-1.5! text-xs!`}
                        onClick={() => updateRules({ date: data.editor === 'unified' ? '' : autoResolved.date })}
                      >
                        {autoResolved.date ? `자동 적용(${autoResolved.date})으로 되돌리기` : '입력 지우기'}
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-[#4b6086]">
                    비워 두면 배당기일 등 경매 일정으로 자동 적용됩니다. 개정 시행령 부칙·경과규정으로 다른 기준일을 적용해야 할 때만 입력하세요.
                  </p>
                </div>
              )}
            </div>
          );
        })()}
      {showArrears && rules && (
        <div className="space-y-2.5 border-t border-[#dce2e8] pt-2.5 text-[13px]">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            <Field
              label="직전 보유자 취득일"
              type="date"
              value={rules.previousAcquired}
              onChange={(previousAcquired) => updateRules({ previousAcquired })}
            />
            {!arrears.length && (
              <Field
                label="직전 보유자 체납국세 인정 한도"
                type="money"
                value={rules.previousLimit}
                onChange={(previousLimit) => updateRules({ previousLimit })}
              />
            )}
          </div>
          {(data.ownershipTransferDate || arrears.length > 0) && (
            <div className="space-y-2 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-[13px] font-bold text-[#17365d]">직전 보유자 체납국세 내역</strong>
                  {taxLimit && (
                    <span className="rounded-[2px] border border-[#b9d9d7] bg-[#e2f2f1] px-2 py-0.5 text-xs font-semibold text-[#0d5c59]">
                      선행 권리 {taxLimit.earliest || '없음'} · 한도 {formatWon(taxLimit.amount)}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className={secondaryButton}
                  disabled={arrears.length >= 100}
                  onClick={() => updateRules({ arrears: [...arrears, { date: '', amount: '', source: '' }] })}
                >
                  + 체납세액 추가
                </button>
              </div>
              <p className="text-xs text-[#4b6086]">
                내역이 있으면 직접 입력한 한도 대신 가장 빠른 담보권 설정일 전 법정기일의 체납국세를 합산합니다. 직전 취득 이전 설정 권리가 있으면 0원입니다.
              </p>
              {arrears.map((r, i) => (
                <div key={i} className="grid items-end gap-2 md:grid-cols-[1fr_1fr_1fr_auto]">
                  <Field
                    label="체납국세 법정기일"
                    type="date"
                    value={r.date}
                    onChange={(date) => editArrears(i, { date })}
                  />
                  <Field label="체납액" type="money" value={r.amount} onChange={(amount) => editArrears(i, { amount })} />
                  <Field label="체납 자료 출처" value={r.source} onChange={(source) => editArrears(i, { source })} />
                  <button
                    type="button"
                    className={secondaryButton}
                    onClick={() => updateRules({ arrears: arrears.filter((_, k) => k !== i) })}
                  >
                    내역 삭제
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
type UpdateFact = (creditorId: string, claim: AuctionClaimV2, key: string, patch: Partial<Fact>) => void;
function taxOptions(catalog: Catalog, rules?: Rules) {
  function itemsFor(kind: TaxKind, selected?: string) {
    const values = taxList(catalog, kind, rules?.date || '');
    if (selected && !values.includes(selected)) values.push(selected);
    return values;
  }

  return itemsFor;
}
export function TaxRows({
  data,
  catalog,
  creditor,
  updateFact,
  addClaim,
  onSelectClaim,
  copyCommon,
  onDeleteClaim,
}: {
  data: AuctionCaseV2;
  catalog: Catalog;
  creditor: AuctionCreditorV2;
  updateFact: UpdateFact;
  addClaim: (c: AuctionCreditorV2, k: TaxKind) => void;
  copyCommon?: (source: AuctionClaimV2) => void;
  onSelectClaim?: (index: number) => void;
  onDeleteClaim?: (claimId: string) => void;
}) {
  const rules = data.rules;
  const effectiveDate = resolveRuleDate(data).date;
  const itemsFor = taxOptions(catalog, rules ? { ...rules, date: effectiveDate } : undefined);
  const taxClaims = creditor.claims.filter((c) => c.kind === 'nationalTax' || c.kind === 'localTax');
  return (
    <>
      {rules && taxClaims.length >= 2 && (
        <div className="space-y-2 rounded-[4px] border border-[#dce2e8] bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-[13px] font-bold text-[#17365d]">
              <span aria-hidden="true" className="text-[#137975]">▪</span>
              세액별 일괄 입력 표
            </h4>
            <div className="flex gap-1.5">
              <button type="button" className={secondaryButton} onClick={() => addClaim(creditor, 'nationalTax')}>
                + 국세 추가
              </button>
              <button type="button" className={secondaryButton} onClick={() => addClaim(creditor, 'localTax')}>
                + 지방세 추가
              </button>
            </div>
          </div>
          <p className="text-xs text-[#4b6086]">빈칸에 복사하면 같은 기관의 다른 세목에 납세자와 교부청구일만 채웁니다. 세목별로 내용이 같은지 확인하세요.</p>
          <div className="overflow-auto">
            <table className="ad-table text-left max-md:block md:whitespace-nowrap">
              <thead className="max-md:sr-only">
                <tr>
                  {['세목', '법정기일', '본세', '가산금', '압류일', '교부청구일', '분류', ...(onDeleteClaim ? [''] : [])].map(
                    (h, idx) => (
                      <th key={h || `action-${idx}`}>{h}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="max-md:block max-md:space-y-3">
                {creditor.claims.map(
                  (c, i) =>
                    (c.kind === 'nationalTax' || c.kind === 'localTax') && (
                      <tr key={c.id} className="max-md:grid max-md:grid-cols-1">
                        <td>
                          <span className="block font-semibold md:hidden">{i + 1}번 세목</span>
                          <select
                            className="max-md:w-full rounded-[3px] border border-[#bdc6d0] bg-white px-1.5 text-[13px]"
                            aria-label={i + 1 + '번 세목'}
                            value={c.facts.taxItem?.value || ''}
                            onChange={(e) =>
                              updateFact(creditor.id, c, 'taxItem', {
                                value: e.target.value,
                                status: e.target.value.trim() ? 'verified' : 'unknown',
                              })
                            }
                          >
                            <option value="">{effectiveDate ? '세목 선택' : '경매 일정 입력 필요'}</option>
                            {itemsFor(c.kind, c.facts.taxItem?.value).map((item) => (
                              <option key={item}>{item}</option>
                            ))}
                          </select>
                          {copyCommon && (c.facts.taxpayer?.value || c.facts.collectionRequestDate?.value) &&
                            <button type="button" className="ml-2 text-xs text-[#137975] underline"
                              title="이 기관의 다른 세목에서 비어 있는 납세자와 교부청구일만 채웁니다."
                              onClick={()=>copyCommon(c)}>빈칸에 복사</button>}
                          {onSelectClaim ? (
                            <button
                              type="button"
                              onClick={() => onSelectClaim(i)}
                              className="ml-1.5 text-xs font-medium text-[#137975] underline"
                            >
                              상세
                            </button>
                          ) : (
                            <a className="ml-1.5 text-xs font-medium text-[#137975] underline" href={'#claim-' + i}>
                              확인
                            </a>
                          )}
                        </td>
                        {[
                          'statutoryDate',
                          'taxPrincipal',
                          'surcharge',
                          'seizureDate',
                          'collectionRequestDate',
                        ].map((k) => {
                          const money = k === 'taxPrincipal' || k === 'surcharge';
                          return (
                            <td key={k}>
                              <span className="block md:hidden">{claimFields[c.kind].find(f => f.key === k)?.label}</span>
                              {money ? (
                                <div className="w-full whitespace-normal md:w-36">
                                  <MoneyInput ariaLabel={i + 1 + '번 ' + claimFields[c.kind].find(f=>f.key===k)?.label}
                                    value={c.facts[k]?.value || ''}
                                    onChange={(value)=>updateFact(creditor.id,c,k,{value})} />
                                </div>
                              ) : (
                                <input aria-label={i + 1 + '번 ' + claimFields[c.kind].find(f=>f.key===k)?.label}
                                  className="w-full md:w-32 rounded-[3px] border border-[#bdc6d0] bg-white px-1.5 text-[13px]"
                                  type="date" value={c.facts[k]?.value || ''}
                                  onChange={e=>updateFact(creditor.id,c,k,{value:e.target.value})} />
                              )}
                            </td>
                          );
                        })}
                        <td className="text-xs font-medium text-[#17365d]">
                          <span className="md:hidden">분류 </span>
                          {
                            {
                              unknown: '검토',
                              ordinary: '일반조세',
                              candidate:
                                c.facts.propertyTax?.status === 'verified'
                                  ? c.facts.propertyTax.value === 'yes'
                                    ? '당해세'
                                    : '일반조세'
                                  : '당해세 후보',
                            }[
                              classifyTax(
                                c.kind,
                                c.facts.taxItem?.value || '',
                                effectiveDate,
                                catalog,
                              )
                            ]
                          }
                        </td>
                        {onDeleteClaim && (
                          <td>
                            <button
                              type="button"
                              onClick={() => onDeleteClaim(c.id)}
                              className="min-h-0! text-xs font-medium text-rose-700 hover:underline"
                            >
                              삭제
                            </button>
                          </td>
                        )}
                      </tr>
                    ),
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
export function CaseFacts({
  data,
  catalog,
  creditor,
  claim,
  updateFact,
  fieldsOverride,
  leadingEssential,
  trailingEssential,
  onJumpToClaim,
  onChangeBuildingType,
  onClearLegacyClaimed,
}: {
  data: AuctionCaseV2;
  catalog: Catalog;
  creditor: AuctionCreditorV2;
  claim: AuctionClaimV2;
  updateFact: UpdateFact;
  fieldsOverride?: readonly FieldDefinition[];
  leadingEssential?: ReactNode;
  trailingEssential?: ReactNode;
  onJumpToClaim?: (creditorId: string, claimIndex: number) => void;
  onChangeBuildingType?: (buildingType: AuctionCaseV2['buildingType']) => void;
  onClearLegacyClaimed?: () => void;
}) {
  const rules = data.rules;
  const effectiveDate = resolveRuleDate(data).date;
  const itemsFor = taxOptions(catalog, rules ? { ...rules, date: effectiveDate } : undefined);
  const rawFields =
    fieldsOverride ??
    (data.editor === 'unified' ? intakeFields : claimFields)[claim.kind].filter((d) =>
      rules
        ? !['uniformLimits', 'smallThreshold', 'smallLimit', 'commercialLimit'].includes(d.key)
        : !['period', 'seizureKind', 'delayTitle', 'wageEvidence', 'employerConfirmed', 'residential'].includes(d.key),
    );
  const seizure = seizureContext(data,claim);
  const filteredFields = rawFields
    .filter((definition) => {
      if (seizureFields.some(f=>f.key===definition.key)) {
        if (claim.facts[definition.key]?.value) return true;
        if (!seizure.early && !seizure.entered) return false;
        if (definition.key==='requestedLater') return seizure.timely && Number(claim.facts.laterArrears?.value)>0;
      }
      if (claim.kind === 'nationalTax' || claim.kind === 'localTax') {
        if (definition.key === 'surchargeClaimed') return Number(claim.facts.surcharge?.value) > 0;
        if (definition.key === 'seizureDate') {
          const kindVal = claim.facts.seizureKind?.value || '';
          return kindVal === 'first' || kindVal === 'join' || !!claim.facts.seizureDate?.value;
        }
        if (definition.key === 'propertyTax') {
          const cls = classifyTax(claim.kind, claim.facts.taxItem?.value || '', effectiveDate, catalog);
          if (cls === 'ordinary' && !claim.facts.propertyTax?.value) return false;
        }
      }
      if (definition.key === 'fixedDateIssuer') return !!claim.facts.fixedDate?.value;
      if (definition.key === 'leaseExtinguished')
        return Boolean(claim.facts.leaseRegistrationDate?.value || claim.facts.leaseExtinguished?.value);
      if (definition.key === 'preservedUntilRegistration') {
        const hasPriorReq = Boolean(
          claim.facts.deliveryDate?.value ||
            claim.facts.moveInDate?.value ||
            claim.facts.businessApplicationDate?.value,
        );
        return Boolean(
          claim.facts.preservedUntilRegistration?.value ||
            (claim.facts.leaseRegistrationDate?.value && hasPriorReq),
        );
      }
      if (claim.kind === 'pledgeSubrogation') {
        const subType = claim.facts.subType?.value || '';
        if (['securedAmount', 'maximumAmount'].includes(definition.key))
          return subType === 'pledge' || Boolean(claim.facts[definition.key]?.value);
        if (['subrogatedAmount', 'subrogatedDate'].includes(definition.key))
          return subType === 'fullSubrogation' || subType === 'partialSubrogation' || Boolean(claim.facts[definition.key]?.value);
        if (definition.key === 'priorityAgreement')
          return subType === 'partialSubrogation' || Boolean(claim.facts.priorityAgreement?.value);
      }
      return true;
    })
    .map((definition) => {
      if (
        (claim.kind === 'housingTenant' || claim.kind === 'commercialTenant') &&
        ['possessionMaintained', 'registrationMaintained'].includes(definition.key) &&
        Boolean(claim.facts.leaseRegistrationDate?.value)
      ) {
        return { ...definition, label: `${definition.label} (선택)` };
      }
      if (claim.kind === 'pledgeSubrogation' && definition.key === 'parentClaimId') {
        const mortgages = data.creditors.flatMap((owner, ownerIndex) =>
          owner.claims
            .filter((q) => q.kind === 'mortgage')
            .map((q) => ({
              value: makeParentRef(owner.id, q.id),
              label: `${owner.name.trim() || `채권자 ${ownerIndex + 1}`} · ${q.facts.mortgageType?.value === 'ordinary' ? '저당권' : '근저당권'} (${q.facts.registrationDate?.value || '등기일 미입력'})`,
            })),
        );
        const currentParent = claim.facts.parentClaimId?.value || '';
        const options =
          currentParent && !mortgages.some((m) => m.value === currentParent)
            ? [{ value: '', label: '원 담보권 선택' }, ...mortgages, { value: currentParent, label: currentParent }]
            : [{ value: '', label: '원 담보권 선택' }, ...mortgages];
        return { ...definition, type: 'choice' as const, options };
      }
      return rules && definition.key === 'taxItem' && (claim.kind === 'nationalTax' || claim.kind === 'localTax')
        ? {
            ...definition,
            type: 'choice' as const,
            options: [
              { value: '', label: effectiveDate ? '세목 선택' : '경매 일정 입력 필요' },
              ...itemsFor(claim.kind, claim.facts.taxItem?.value).map((value) => ({ value, label: value })),
            ],
          }
        : definition;
    });

  const missingLabels = useContext(MissingLabels);
  const { essential, advanced } = splitEssentialAndAdvanced(claim.kind, filteredFields);
  const hasMissingInAdvanced = advanced.some((def) => missingLabels.includes(def.label));
  const hasValueInAdvanced = advanced.some((def) => Boolean(claim.facts[def.key]?.value?.trim()));
  const linkedParent =
    claim.kind === 'pledgeSubrogation' ? findParentMortgage(data, claim.facts.parentClaimId?.value || '') : undefined;
  const derivativeSubType = claim.kind === 'pledgeSubrogation' ? claim.facts.subType?.value || '' : '';
  const isTenant = claim.kind === 'housingTenant' || claim.kind === 'commercialTenant';
  const hasLeaseReg = isTenant && Boolean(claim.facts.leaseRegistrationDate?.value);
  const lateTenantDemand =
    isTenant &&
    Boolean(
      (claim.demandDate && data.demandDeadline && claim.demandDate > data.demandDeadline) ||
        claim.facts.leaseRegistrationDate?.status === 'notApplicable',
    );
  const rawDeposit = claim.facts.depositAmount?.value || '';
  const rawMonthly = claim.facts.monthlyRent?.value || '';
  const rawArrears = claim.facts.rentArrears?.value || '';
  const increaseAmounts = claim.events.filter((e) => e.kind === 'depositIncrease').map((e) => e.amount);
  const tenantAmountInvalid = isTenant && [rawDeposit, rawMonthly, rawArrears, ...increaseAmounts].some(invalidAmount);
  const depositBase = !tenantAmountInvalid ? BigInt(rawDeposit || 0) : 0n;
  const increaseTotal = !tenantAmountInvalid
    ? increaseAmounts.reduce((sum, amt) => sum + BigInt(amt || 0), 0n)
    : 0n;
  const totalDeposit = depositBase + increaseTotal;
  const monthlyRentAmt = !tenantAmountInvalid ? BigInt(rawMonthly || 0) : 0n;
  const rentArrearsAmt = !tenantAmountInvalid ? BigInt(rawArrears || 0) : 0n;
  const netDeposit = totalDeposit - rentArrearsAmt;
  const convertedDeposit = totalDeposit + monthlyRentAmt * monthlyRentMultiplier;
  const legacyValues = [claim.claimedPrincipal, claim.claimedInterest, claim.claimedCosts];
  const legacyInvalid = isTenant && legacyValues.some(invalidAmount);
  const legacyReported =
    isTenant && !legacyInvalid && legacyValues.some(Boolean)
      ? legacyValues.reduce((sum, x) => sum + BigInt(x || 0), 0n)
      : 0n;
  const showLegacyTenantBanner =
    isTenant &&
    (legacyInvalid ||
      (legacyReported > 0n &&
        (tenantAmountInvalid || legacyReported !== netDeposit || Boolean(claim.claimedInterest || claim.claimedCosts))));
  const commercialZone =
    claim.kind === 'commercialTenant' ? rules?.zone || region(data.location, effectiveDate, catalog) : '';
  const commercialBasis =
    claim.kind === 'commercialTenant' && rules ? limits(commercialZone, effectiveDate, false, catalog) : undefined;
  const hasHousingClaim =
    claim.kind === 'commercialTenant' &&
    data.creditors.some((c) => c.claims.some((q) => q.kind === 'housingTenant' || q.kind === 'jeonse'));
  const hasCommercialClaim =
    claim.kind === 'jeonse' &&
    data.creditors.some((c) => c.claims.some((q) => q.kind === 'commercialTenant'));
  const buildingTypeLabel =
    data.buildingType === 'housing'
      ? '주택'
      : data.buildingType === 'commercial'
        ? '상가건물'
        : data.buildingType === 'other'
          ? '기타'
          : '미확인';
  const jeonseEntry = claim.kind === 'jeonse' ? participation(data, claim) : undefined;
  const jeonseExtraValues = [claim.claimedInterest, claim.claimedCosts];
  const jeonseExtraInvalid = claim.kind === 'jeonse' && jeonseExtraValues.some(invalidAmount);
  const jeonseExtraTotal =
    claim.kind === 'jeonse' && !jeonseExtraInvalid && jeonseExtraValues.some(Boolean)
      ? jeonseExtraValues.reduce((sum, x) => sum + BigInt(x || 0), 0n)
      : 0n;
  const showJeonseLegacyExtraBanner =
    claim.kind === 'jeonse' && (jeonseExtraInvalid || jeonseExtraTotal > 0n);
  const isPublicCharge = claim.kind === 'publicCharge';
  const rawChargePrincipal = claim.facts.chargePrincipal?.value || '';
  const rawChargeSurcharge = claim.facts.surcharge?.value || '';
  const rawSeizedArrears = claim.facts.seizedArrears?.value || '';
  const rawLaterArrears = claim.facts.laterArrears?.value || '';
  const rawRequestedLater = claim.facts.requestedLater?.value || '';
  const chargeAmountInvalid =
    isPublicCharge &&
    [rawChargePrincipal, rawChargeSurcharge, rawSeizedArrears, rawLaterArrears, rawRequestedLater].some(invalidAmount);
  const chargePrincipalAmt = isPublicCharge && !chargeAmountInvalid ? BigInt(rawChargePrincipal || 0) : 0n;
  const chargeSurchargeAmt = isPublicCharge && !chargeAmountInvalid ? BigInt(rawChargeSurcharge || 0) : 0n;
  const chargeTotalAmt = chargePrincipalAmt + chargeSurchargeAmt;
  const chargeLegacyValues = [claim.claimedPrincipal, claim.claimedInterest, claim.claimedCosts];
  const chargeLegacyInvalid = isPublicCharge && chargeLegacyValues.some(invalidAmount);
  const chargeLegacyReported =
    isPublicCharge && !chargeLegacyInvalid && chargeLegacyValues.some(Boolean)
      ? chargeLegacyValues.reduce((sum, x) => sum + BigInt(x || 0), 0n)
      : 0n;
  const showChargeLegacyBanner =
    isPublicCharge &&
    (chargeLegacyInvalid || (chargeLegacyReported > 0n && (chargeAmountInvalid || chargeLegacyReported !== chargeTotalAmt)));
  const lateChargeCollection =
    isPublicCharge &&
    Boolean(
      (claim.facts.collectionRequestDate?.value &&
        data.demandDeadline &&
        claim.facts.collectionRequestDate.value > data.demandDeadline) ||
        claim.facts.seizureDate?.status === 'notApplicable',
    );
  const publicChargeCount = isPublicCharge
    ? data.creditors.reduce((n, c) => n + c.claims.filter((q) => q.kind === 'publicCharge').length, 0)
    : 0;

  const fieldDisplayLabel = (definition: FieldDefinition) => {
    if (isPublicCharge && seizure.split && definition.key === 'collectionRequestDate') {
      return '교부청구일 (선택)';
    }
    if (isTenant && hasLeaseReg) {
      if (definition.key === 'fixedDate') return `${definition.label} (선택)`;
      const hasAnyPrior = Boolean(
        claim.facts.deliveryDate?.value ||
          claim.facts.moveInDate?.value ||
          claim.facts.businessApplicationDate?.value,
      );
      if (
        !hasAnyPrior &&
        ['deliveryDate', 'moveInDate', 'businessApplicationDate'].includes(definition.key)
      ) {
        return `${definition.label} (선택)`;
      }
    }
    if (claim.kind !== 'pledgeSubrogation') return undefined;
    const key = definition.key;
    if (key === 'registrationDate') {
      if (derivativeSubType === 'pledge') return '질권 설정 부기등기일';
      if (derivativeSubType === 'fullSubrogation') return '전부 이전 부기등기일';
      if (derivativeSubType === 'partialSubrogation') return '일부 이전 부기등기일';
    }
    if (key === 'securedAmount' && derivativeSubType === 'pledge') return '질권 피담보채권액';
    if (key === 'maximumAmount' && derivativeSubType === 'pledge') return '질권 채권최고액 (선택)';
    if (key === 'subrogatedAmount' && derivativeSubType === 'fullSubrogation') return '대위변제액 (선택 · 참고용)';
    if (key === 'derivativeSeizure') {
      if (derivativeSubType === 'pledge') return '질권에 압류·가압류 경합';
      if (derivativeSubType === 'fullSubrogation' || derivativeSubType === 'partialSubrogation')
        return '대위권에 압류·가압류 경합';
    }
    return undefined;
  };
  const fieldNotApplicableLabel = (key: string) => {
    if (key === 'leaseRegistrationDate' && lateTenantDemand)
      return '임차권등기 없음 (종기 후 배당요구 · 배당 제외 확인)';
    if (key === 'seizureDate' && lateChargeCollection)
      return '압류등기 없음 (종기 후 교부청구 · 배당 제외 확인)';
    return undefined;
  };
  const fieldLabelAction = (key: string) => {
    const agencyName = creditor.name.trim();
    if (
      isPublicCharge &&
      key === 'agency' &&
      agencyName &&
      claim.facts.agency?.value.trim() !== agencyName
    ) {
      return (
        <button
          type="button"
          className="min-h-0! shrink-0 text-xs font-semibold text-[#137975] underline underline-offset-2 hover:text-[#0d5c59]"
          title={'채권자 기관명 사용 · ' + agencyName}
          aria-label={'채권자 기관명 사용 · ' + agencyName}
          onClick={() =>
            updateFact(creditor.id, claim, 'agency', {
              value: agencyName,
              status: 'verified',
              source: '채권자 기관명 사용',
            })
          }
        >
          기관명 사용
        </button>
      );
    }
    return undefined;
  };
  const derivativeMeta =
    derivativeSubType === 'pledge'
      ? {
          title: '근저당권부 질권 (민법 §348·§353)',
          desc: '원 담보권 배당액에서 질권자가 피담보채권액(채권최고액 한도)까지 먼저 수령하고, 남는 금액을 원 담보권자가 수령합니다.',
        }
      : derivativeSubType === 'partialSubrogation'
        ? {
            title: '일부대위 · 근저당권 일부 이전 (민법 §483)',
            desc: '원 채권자의 잔존 채권을 먼저 충당한 뒤 남는 금액을 대위변제액 한도 내에서 대위변제자가 수령합니다 (채권자 우선 원칙).',
          }
        : derivativeSubType === 'fullSubrogation'
          ? {
              title: '전부대위 · 근저당권 전부 이전 (민법 §481~§482)',
              desc: '원 담보권 배당액 전액을 대위변제자가 수령합니다. 별도 한도 없이 원 담보권 인정액 전체를 승계합니다.',
            }
          : {
              title: '질권 · 대위변제 유형 선택',
              desc: '질권(권리질권 · 질권자 우선 수령)과 대위변제(근저당권 이전 · 일부대위는 채권자 우선, 전부대위는 전액 승계)는 법적 성격과 배당 순서가 다릅니다.',
            };

  return (
    <div className="space-y-3">
      {showChargeLegacyBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          <span>
            이전 형식의 신고액({chargeLegacyInvalid ? '형식 오류' : formatWon(chargeLegacyReported)})이 원금·가산액 합계(
            {chargeAmountInvalid ? '확인 필요' : formatWon(chargeTotalAmt)})와 달라 계산이 보류됩니다.
          </span>
          {onClearLegacyClaimed && (
            <button
              type="button"
              className={`${secondaryButton} min-h-0! py-1! text-xs!`}
              onClick={onClearLegacyClaimed}
            >
              이전 신고액 비우기
            </button>
          )}
        </div>
      )}
      {isPublicCharge && (() => {
        const prefVal = claim.facts.hasPreference?.value || '';
        const dueDate = claim.facts.dueDate?.value || '';
        const seizureDate = claim.facts.seizureDate?.value || '';
        const seizedAmt = !chargeAmountInvalid ? BigInt(rawSeizedArrears || 0) : 0n;
        const laterAmt = !chargeAmountInvalid ? BigInt(rawLaterArrears || 0) : 0n;
        const reqLaterAmt = !chargeAmountInvalid ? BigInt(rawRequestedLater || 0) : 0n;
        const splitSumMismatch =
          seizure.split &&
          !chargeAmountInvalid &&
          (Boolean(rawSeizedArrears) || Boolean(rawLaterArrears)) &&
          seizedAmt + laterAmt !== chargeTotalAmt;
        const splitRecognized = seizure.split && !chargeAmountInvalid
          ? seizedAmt + (seizure.timely ? reqLaterAmt : 0n)
          : chargeTotalAmt;
        const dueAfterSeizure = Boolean(seizure.split && dueDate && seizureDate && dueDate > seizureDate);
        const dueAfterDeadline = Boolean(dueDate && data.demandDeadline && dueDate > data.demandDeadline);
        const seizureMissingDist = Boolean(seizureDate && !data.distributionDate);
        const seizureAfterDist = Boolean(seizureDate && data.distributionDate && seizureDate > data.distributionDate);
        const multiCharge = publicChargeCount >= 2;
        const hasWarning =
          chargeAmountInvalid ||
          prefVal === 'no' ||
          multiCharge ||
          splitSumMismatch ||
          dueAfterSeizure ||
          dueAfterDeadline ||
          seizureMissingDist ||
          seizureAfterDist;
        const boxClass = hasWarning
          ? 'border-amber-300 bg-amber-50/70 text-amber-950'
          : 'border-[#b9d9d7] bg-[#f8fafb] text-[#17365d]';
        return (
          <div className={`space-y-1 rounded-[4px] border px-3 py-2 text-xs leading-5 ${boxClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className={hasWarning ? 'text-amber-900' : 'text-[#0d5c59]'}>
                {chargeAmountInvalid
                  ? '공과금 · 금액 형식을 확인하세요'
                  : chargeTotalAmt > 0n
                    ? `청구 합계 ${formatWon(chargeTotalAmt)} (원금 ${formatWon(chargePrincipalAmt)} + 가산액 ${formatWon(chargeSurchargeAmt)})`
                    : '공과금·보험료 (근거법상 우선권 · 납부기한 기준 순위 비교)'}
              </strong>
              {seizure.early ? (
                <span className="rounded-[2px] border border-[#b9d9d7] bg-[#e2f2f1] px-1.5 py-0.5 text-[11px] font-semibold text-[#0d5c59]">
                  개시 전 압류
                </span>
              ) : (
                prefVal === 'yes' && (
                  <span className="rounded-[2px] border border-[#dce2e8] bg-white px-1.5 py-0.5 text-[11px] font-semibold text-[#17365d]">
                    우선변제 확인됨
                  </span>
                )
              )}
            </div>
            {seizure.split && !chargeAmountInvalid && (Boolean(rawSeizedArrears) || Boolean(rawLaterArrears)) && (
              <p className={splitSumMismatch ? 'font-medium text-amber-950' : 'text-[#4b6086]'}>
                {splitSumMismatch
                  ? `압류 당시 체납분(${formatWon(seizedAmt)}) + 추가 발생분(${formatWon(laterAmt)}) = ${formatWon(seizedAmt + laterAmt)}이 원금·가산액 합계(${formatWon(chargeTotalAmt)})와 다릅니다.`
                  : `선행 압류 인정 예정액 ${formatWon(splitRecognized)} (압류 당시 체납분 ${formatWon(seizedAmt)}${seizure.timely ? ` + 종기 내 추가 청구 ${formatWon(reqLaterAmt)}` : ' · 종기 내 추가 청구 없음'})`}
              </p>
            )}
            {prefVal === 'no' && (
              <p className="font-medium text-amber-950">
                우선변제 규정이 없는 공과금은 자동 배당 계산 대상이 아니므로 별도 검토가 필요합니다.
              </p>
            )}
            {multiCharge && (
              <p className="font-medium text-amber-950">
                사건 내 공과금이 {publicChargeCount}건입니다. 복수 공과금은 근거법별 상호 우선순위를 별도 검토해야 하므로 배당표 생성이 보류됩니다. 동일 기관의 세부 내역은 1단계 배당표 각주(별지)에 기재할 수 있습니다.
              </p>
            )}
            {seizureMissingDist && (
              <p className="font-medium text-amber-950">
                압류등기일이 입력되어 있습니다. 1단계에서 배당기일을 입력해야 압류 시점 검증이 완료됩니다.
              </p>
            )}
            {seizureAfterDist && (
              <p className="font-medium text-amber-950">
                압류등기일({seizureDate})이 배당기일({data.distributionDate}) 이후이므로 반영할 수 없습니다.
              </p>
            )}
            {dueAfterSeizure && (
              <p className="font-medium text-amber-950">
                납부기한({dueDate})이 압류등기일({seizureDate})보다 늦습니다. 압류 대상 체납분인지 확인하세요.
              </p>
            )}
            {dueAfterDeadline && (
              <p className="font-medium text-amber-950">
                납부기한({dueDate})이 배당요구 종기({data.demandDeadline}) 이후이므로 별도 검토가 필요합니다.
              </p>
            )}
          </div>
        );
      })()}
      {claim.kind === 'jeonse' && claim.facts.residential?.value !== 'no' && data.buildingType !== 'housing' && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          <span>
            {hasCommercialClaim
              ? `사건의 건물 유형이 '${buildingTypeLabel}'입니다. 주거용 전세권과 상가건물임차인이 함께 있는 복합건물은 자동 배당 계산을 지원하지 않으므로 별도 검토하세요.`
              : `사건의 건물 유형이 '주택'으로 설정되어 있지 않습니다 (현재: ${buildingTypeLabel}).`}
          </span>
          {!hasCommercialClaim && onChangeBuildingType && (
            <button
              type="button"
              className={`${secondaryButton} min-h-0! py-1! text-xs!`}
              onClick={() => onChangeBuildingType('housing')}
            >
              건물 유형을 &apos;주택&apos;으로 변경
            </button>
          )}
        </div>
      )}
      {showJeonseLegacyExtraBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          <span>
            이전 형식의 신고 이자·비용({jeonseExtraInvalid ? '형식 오류' : formatWon(jeonseExtraTotal)})이 남아 있어
            신고액 합계에 포함됩니다.
          </span>
          {onClearLegacyClaimed && (
            <button
              type="button"
              className={`${secondaryButton} min-h-0! py-1! text-xs!`}
              onClick={onClearLegacyClaimed}
            >
              이자·비용 비우기
            </button>
          )}
        </div>
      )}
      {claim.kind === 'jeonse' && (() => {
        const regDate = claim.facts.registrationDate?.value || '';
        const postOpening = Boolean(regDate && data.firstRegistrationDate && regDate >= data.firstRegistrationDate);
        const depositRaw = claim.facts.depositAmount?.value || '';
        const claimedRaw = claim.claimedPrincipal || '';
        const jeonseAmountInvalid =
          invalidAmount(depositRaw) || invalidAmount(claimedRaw) || jeonseExtraInvalid;
        const depositAmt = !jeonseAmountInvalid ? BigInt(depositRaw || 0) : 0n;
        const reportedAmt = !jeonseAmountInvalid
          ? BigInt(claimedRaw || 0) + jeonseExtraTotal
          : 0n;
        const admittedAmt =
          depositAmt > 0n && reportedAmt > 0n
            ? reportedAmt < depositAmt
              ? reportedAmt
              : depositAmt
            : depositAmt;
        const excessReported =
          depositAmt > 0n && reportedAmt > depositAmt ? reportedAmt - depositAmt : 0n;
        const resVal = claim.facts.residential?.value || '';
        const survivesVal = claim.facts.survivesSale?.value || '';
        const alsoVal = claim.facts.alsoTenant?.value || '';
        const scopeVal = claim.facts.propertyScope?.value || '';
        const junior = Boolean(jeonseEntry?.juniorJeonse);
        const seniorRef = jeonseEntry?.seniorRef;
        const lateSeniorDemand = Boolean(
          !junior && claim.demandDate && data.demandDeadline && claim.demandDate > data.demandDeadline,
        );
        const holdReason =
          postOpening ||
          resVal === 'no' ||
          survivesVal === 'yes' ||
          alsoVal === 'yes' ||
          scopeVal === '건물 일부' ||
          lateSeniorDemand ||
          jeonseAmountInvalid;
        const boxClass = holdReason
          ? 'border-amber-300 bg-amber-50/70 text-amber-950'
          : 'border-[#b9d9d7] bg-[#f8fafb] text-[#17365d]';
        const heading = postOpening
          ? '개시결정 이후 등기된 전세권 (별도 검토)'
          : junior && seniorRef
            ? `후순위 전세권 · 매각 소멸(당연배당) — 선순위 ${seniorRef.label}(${seniorRef.date}) 이후`
            : regDate
              ? '최선순위 전세권 · 종기 내 배당요구 시 소멸'
              : '주거용 전세권 (민사집행법 §91·§148)';
        const badge = postOpening
          ? '개시 후 등기'
          : junior
            ? '당연배당 · 배당요구 선택'
            : regDate
              ? '배당요구 필수'
              : '';
        return (
          <div className={`space-y-1 rounded-[4px] border px-3 py-2 text-xs leading-5 ${boxClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className={holdReason ? 'text-amber-900' : 'text-[#0d5c59]'}>{heading}</strong>
              {badge && (
                <span
                  className={`rounded-[2px] border px-1.5 py-0.5 text-[11px] font-semibold ${
                    postOpening
                      ? 'border-amber-400 bg-amber-100 text-amber-950'
                      : junior
                        ? 'border-[#b9d9d7] bg-[#e2f2f1] text-[#0d5c59]'
                        : 'border-[#dce2e8] bg-white text-[#17365d]'
                  }`}
                >
                  {badge}
                </span>
              )}
            </div>
            {jeonseAmountInvalid ? (
              <p className="font-medium text-red-700">전세금 또는 실제 신고액의 금액 형식을 확인하세요.</p>
            ) : depositAmt > 0n ? (
              <p className="text-[#4b6086]">
                배당기준액 <strong className="text-[#17365d]">{formatWon(admittedAmt)}</strong> (전세금{' '}
                {formatWon(depositAmt)}
                {reportedAmt > 0n ? ` · 실제 신고액 ${formatWon(reportedAmt)}` : ' · 신고액 미입력 시 전세금 적용'})
              </p>
            ) : (
              <p className="text-[#4b6086]">
                전세권 등기일을 입력하면 선순위 말소기준권리 대비 후순위(당연배당) 여부를 자동 판별합니다.
              </p>
            )}
            {excessReported > 0n && (
              <p className="text-amber-950">
                실제 신고액이 전세금을 {formatWon(excessReported)} 초과해 전세금 한도({formatWon(depositAmt)})까지만
                배당기준액에 산입됩니다.
              </p>
            )}
            {resVal === 'no' && (
              <p className="font-medium text-amber-950">
                비주거용 전세권은 자동 배당 계산을 지원하지 않으므로 별도 검토가 필요합니다.
              </p>
            )}
            {survivesVal === 'yes' && (
              <p className="font-medium text-amber-950">
                {junior
                  ? "선순위 말소기준권리 이후 설정된 후순위 전세권은 매각으로 당연 소멸합니다. '매수인 인수 여부'를 '아니오'로 확인하세요."
                  : '매수인이 인수하는 전세권은 배당 대상이 아닙니다.'}
              </p>
            )}
            {alsoVal === 'yes' && (
              <p className="font-medium text-amber-950">
                임차인 지위와 중첩된 전세권은 중복 배당 방지 및 순위 선택을 위해 별도 검토가 필요합니다.
              </p>
            )}
            {scopeVal === '부분 재원 확정' && (
              <p className="text-[#4b6086]">
                부분 전세권(재원 확정) · 1단계 매각대금에 해당 부분 배정액과 참가 채권만 입력하세요.
              </p>
            )}
            {scopeVal === '건물 일부' && (
              <p className="font-medium text-amber-950">
                부분 전세권의 해당 부분 배당재원이 미확정이므로 배당표 생성이 보류됩니다.
              </p>
            )}
          </div>
        );
      })()}
      {claim.kind === 'commercialTenant' && data.buildingType !== 'commercial' && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          <span>
            {hasHousingClaim
              ? `사건의 건물 유형이 '${buildingTypeLabel}'입니다. 주택임차권·전세권과 상가건물임차인이 함께 있는 복합건물은 자동 배당 계산을 지원하지 않으므로 별도 검토하세요.`
              : `사건의 건물 유형이 '상가건물'로 설정되어 있지 않습니다 (현재: ${buildingTypeLabel}).`}
          </span>
          {!hasHousingClaim && onChangeBuildingType && (
            <button
              type="button"
              className={`${secondaryButton} min-h-0! py-1! text-xs!`}
              onClick={() => onChangeBuildingType('commercial')}
            >
              건물 유형을 &apos;상가건물&apos;로 변경
            </button>
          )}
        </div>
      )}
      {showLegacyTenantBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          <span>
            이전 형식의 신고액({legacyInvalid ? '형식 오류' : formatWon(legacyReported)})이 입력된 보증금(
            {tenantAmountInvalid ? '확인 필요' : formatWon(netDeposit > 0n ? netDeposit : 0n)})과 달라 계산이 보류됩니다.
          </span>
          {onClearLegacyClaimed && (
            <button
              type="button"
              className={`${secondaryButton} min-h-0! py-1! text-xs!`}
              onClick={onClearLegacyClaimed}
            >
              이전 신고액 비우기
            </button>
          )}
        </div>
      )}
      {claim.kind === 'commercialTenant' && (() => {
        const hasAmount = !tenantAmountInvalid && (totalDeposit > 0n || monthlyRentAmt > 0n);
        const exceedsScope = Boolean(hasAmount && commercialBasis && convertedDeposit > commercialBasis.scope);
        const withinSmall = Boolean(hasAmount && commercialBasis && convertedDeposit <= commercialBasis.threshold);
        const badNet = !tenantAmountInvalid && totalDeposit > 0n && netDeposit <= 0n;
        const boxClass =
          tenantAmountInvalid || exceedsScope || badNet
            ? 'border-amber-300 bg-amber-50/70 text-amber-950'
            : 'border-[#b9d9d7] bg-[#f8fafb] text-[#17365d]';
        return (
          <div className={`space-y-1 rounded-[4px] border px-3 py-2 text-xs leading-5 ${boxClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className={exceedsScope || badNet || tenantAmountInvalid ? 'text-amber-900' : 'text-[#0d5c59]'}>
                {tenantAmountInvalid
                  ? '환산보증금 · 금액 형식을 확인하세요'
                  : hasAmount
                    ? `환산보증금 ${formatWon(convertedDeposit)} (보증금 ${formatWon(totalDeposit)} + 월 차임 ${formatWon(monthlyRentAmt)} × ${String(monthlyRentMultiplier)})`
                    : `상가 환산보증금 = 보증금 + (부가세 포함 월 차임 × ${String(monthlyRentMultiplier)})`}
              </strong>
              {hasAmount && commercialBasis && (
                <span
                  className={`rounded-[2px] border px-1.5 py-0.5 text-[11px] font-semibold ${
                    exceedsScope
                      ? 'border-amber-400 bg-amber-100 text-amber-950'
                      : withinSmall
                        ? 'border-[#b9d9d7] bg-[#e2f2f1] text-[#0d5c59]'
                        : 'border-[#dce2e8] bg-white text-[#17365d]'
                  }`}
                >
                  {exceedsScope
                    ? '적용 범위 초과'
                    : withinSmall
                      ? `소액임차인 범위 이내 · 한도 ${formatWon(commercialBasis.limit)}`
                      : '적용 범위 이내 (확정일자부)'}
                </span>
              )}
            </div>
            {commercialBasis ? (
              <p className="text-[#4b6086]">
                {commercialBasis.zone} 제{commercialBasis.band}지역 ({commercialBasis.since} 시행) · 적용 상한{' '}
                {formatWon(commercialBasis.scope)} · 소액 상한 {formatWon(commercialBasis.threshold)} · 최우선 한도{' '}
                {formatWon(commercialBasis.limit)}
              </p>
            ) : (
              <p className="text-[#4b6086]">
                {commercialZone && effectiveDate
                  ? `기준일 ${effectiveDate}에 해당하는 상가 보호 기준표가 미수록 상태입니다 (2019-04-02 시행표부터 지원).`
                  : '1단계에서 소재지(보호 지역)와 경매 일정을 입력하면 지역별 환산보증금 상한과 소액임차인 기준이 자동 비교됩니다.'}
              </p>
            )}
            {exceedsScope && (
              <p className="font-medium text-amber-950">
                환산보증금이 지역 적용 상한을 초과해 상가건물 임대차보호법상 우선변제권·최우선변제권 자동 계산 대상이 아닙니다. 대항력에 따른 매수인 인수 여부 또는 집행권원 기반 일반채권 참가를 별도 검토하세요.
              </p>
            )}
            {!tenantAmountInvalid && totalDeposit > 0n && (rentArrearsAmt > 0n || increaseTotal > 0n) && (
              <p className={badNet ? 'font-medium text-red-700' : 'text-[#4b6086]'}>
                {badNet
                  ? `연체 차임(${formatWon(rentArrearsAmt)})이 보증금(${formatWon(totalDeposit)}) 이상입니다. 보증금과 연체 차임을 확인하세요.`
                  : `배당 대상 보증금 ${formatWon(netDeposit)} (보증금 ${formatWon(totalDeposit)}${rentArrearsAmt > 0n ? ` − 연체 차임 ${formatWon(rentArrearsAmt)}` : ''} · 월 차임 환산액은 배당액에 미합산)`}
              </p>
            )}
          </div>
        );
      })()}
      {claim.kind === 'pledgeSubrogation' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] px-3 py-2 text-xs text-[#17365d]">
          <div className="min-w-0 space-y-0.5">
            <strong className="text-[#0d5c59]">{derivativeMeta.title}</strong>
            <p className="leading-5 text-[#4b6086]">{derivativeMeta.desc}</p>
          </div>
          {linkedParent && onJumpToClaim && (
            <button
              type="button"
              className={`${secondaryButton} min-h-0! py-1! text-xs!`}
              onClick={() => onJumpToClaim(linkedParent.creditor.id, linkedParent.claimIndex)}
            >
              원 담보권({linkedParent.creditor.name.trim() || '미입력'}) 보기 →
            </button>
          )}
        </div>
      )}
      {linkedParent && linkedParent.claim.facts.partialTransfer?.value !== 'yes' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
          <span>연결된 원 담보권의 &apos;일부 이전·질권 부기등기&apos;가 &apos;예&apos;로 설정되어 있지 않습니다.</span>
          <button
            type="button"
            className={`${secondaryButton} min-h-0! py-1! text-xs!`}
            onClick={() =>
              updateFact(linkedParent.creditor.id, linkedParent.claim, 'partialTransfer', {
                value: 'yes',
                status: 'verified',
              })
            }
          >
            원 담보권 &apos;예&apos;로 자동 변경
          </button>
        </div>
      )}
      {seizure.early && data.editor === 'unified' && (
        <p className="text-xs text-[#17365d]">
          개시 전 압류입니다. 교부청구가 없으면 교부청구일과 청구액을 비워 두세요. 종기 내 청구가 없거나 압류 당시 체납분도 함께 반영하려면 체납분과 추가 발생분을 구분하고 증빙을 입력하세요.
        </p>
      )}
      {(leadingEssential || essential.length > 0 || trailingEssential) && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {leadingEssential}
          {essential.map((definition) => (
            <FactField
              key={definition.key}
              definition={definition}
              displayLabel={fieldDisplayLabel(definition)}
              labelAction={fieldLabelAction(definition.key)}
              notApplicableLabel={fieldNotApplicableLabel(definition.key)}
              fact={claim.facts[definition.key]}
              onChange={(patch) => updateFact(creditor.id, claim, definition.key, patch)}
            />
          ))}
          {trailingEssential}
        </div>
      )}
      {advanced.length > 0 && (
        <details
          open={hasMissingInAdvanced || hasValueInAdvanced || undefined}
          className="rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] px-3 py-2"
        >
          <summary className="cursor-pointer text-xs font-medium text-[#4b6086]">
            추가 자료 및 예외 요건
          </summary>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {advanced.map((definition) => (
              <FactField
                key={definition.key}
                definition={definition}
                displayLabel={fieldDisplayLabel(definition)}
                notApplicableLabel={fieldNotApplicableLabel(definition.key)}
                fact={claim.facts[definition.key]}
                onChange={(patch) => updateFact(creditor.id, claim, definition.key, patch)}
              />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
