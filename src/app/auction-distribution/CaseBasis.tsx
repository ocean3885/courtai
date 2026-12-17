import { formatWon } from '@/lib/auction-distribution';
import { reviewDistribution } from '@/lib/auction/review';
import {
  classifyTax,
  limits,
  newRules,
  previousTaxLimit,
  region,
  type Rules,
} from '@/lib/auction/rules';
import { baseline, taxList, type Catalog, type TaxKind } from '@/lib/auction/standards';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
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
import { Field, FactField, MoneyInput, secondaryButton } from './IntakeFields';
import { splitEssentialAndAdvanced } from './claimGroups';
import { prepareCaseForReview } from './intakeDefaults';
import type { StoredReport } from '@/lib/auction/intake';
const unavailableCatalog: Catalog = {revision:0, entries:[]};

export function useCaseReview(data: AuctionCaseV2) {
  const enabled = !!data.rules;

  const [published, setPublished] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [reload, setReload] = useState(0);
  const catalog = !enabled ? baseline : published && !catalogError ? published : unavailableCatalog;
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    async function refresh() {
      try {
        const response = await fetch('/api/auction-standards', { cache: 'no-store' });
        if (!response.ok) throw new Error();
        const next: Catalog = await response.json();
        if (!active) return;
        setPublished((old) => (old && old.revision >= next.revision ? old : next));
        setCatalogError('');
      } catch {
        if (active) setCatalogError('최신 경매배당 기준표를 확인하지 못했습니다. 연결을 확인한 뒤 다시 조회하세요.');
      }
    }
    void refresh();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, [reload, enabled]);
  const prepared = useMemo(() => prepareCaseForReview(data), [data]);
  const result = useMemo(() => {
    const review = reviewDistribution(prepared, catalog);
    if (prepared.rules && (!published || catalogError)) {
      review.issues.unshift(catalogError || '기준표를 확인하고 있습니다.');
      review.draft = undefined;
    }
    return review;
  }, [prepared, catalog, published, catalogError]);

  return { prepared, result, catalog, published, catalogError, setPublished, retry: () => setReload((n) => n + 1) };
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
  const { published, catalog, catalogError, retry } = review;
  const rules = data.rules;
  const example = rules?.sample || data.exampleNumber;
  const arrears = rules?.arrears || [];
  const taxLimit = invalidAmount(rules?.previousLimit) || arrears.some(r => invalidAmount(r.amount))
    ? undefined : previousTaxLimit(data);
  const updateRules = (patch: Partial<Rules>) => updateCase('rules', { ...newRules(), ...rules, ...patch });
  function editArrears(i: number, update: Partial<(typeof arrears)[number]>) {
    updateRules({ arrears: arrears.map((r, k) => (k === i ? { ...r, ...update } : r)) });
  }
  const effectiveDate = rules?.date || '';
  const zone = rules?.zone || region(data.location, effectiveDate, catalog);
  const basis = published && !catalogError && rules && limits(zone, effectiveDate, data.buildingType === 'housing', catalog);

  const showNotices = section === 'all' || section === 'notices';
  const showRules = section === 'all' || section === 'rules';
  const showArrears = section === 'all' || section === 'arrears';

  return (
    <>
      {showNotices && rules && catalogError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <span>{catalogError}</span>
          <button type="button" className={secondaryButton} onClick={retry}>
            다시 조회
          </button>
        </div>
      )}
      {showNotices && example && (
        <p className="rounded-[4px] border border-[#b9d9d7] border-l-4 border-l-[#137975] bg-[#e2f2f1]/60 px-3 py-2 text-[13px] leading-5 text-[#17365d]">
          <strong className="text-[#0d5c59]">연습용 사례 {example} · </strong>
          {example === 1
            ? '순위 검증용으로 금액과 일부 날짜를 가정했습니다. 종기 후 지방세 추가분은 제외합니다.'
            : example === 3
              ? '주택가액을 배당 가능액과 같다고 가정한 연습용 사례입니다. 실제 사건에서는 주택가액의 범위를 확인하세요.'
              : example === '6b'
                ? '원문은 만원 단위로 반올림합니다. 여기서는 원 단위로 안분합니다.'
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
          const hasHousingTenant = data.buildingType === 'housing' || !!data.housingValue || data.creditors.some((c) => c.claims.some((q) => q.kind === 'housingTenant'));
          const showBasisBanner = Boolean(data.buildingType && data.buildingType !== 'other');
          if (published && !hasHousingTenant && !showBasisBanner) return null;
          return (
            <div className="space-y-2.5 border-t border-[#dce2e8] pt-2.5 text-[13px]">
              {!published && <p className="text-xs text-[#4b6086]">기준표 조회 중...</p>}
              {hasHousingTenant && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="min-w-0">
                    <Field
                      label={rules.sample ? '주택가액 (대지 포함 · 연습 초기값)' : '주택가액 (대지 포함)'}
                      type="money"
                      value={data.housingValue || ''}
                      onChange={(v) => updateCase('housingValue', v)}
                    />
                    <p className="mt-1 text-xs text-[#4b6086]">소액임차인 최우선변제 한도 검토 시 필요합니다.</p>
                    {data.salePrice && !invalidAmount(data.salePrice) && data.housingValue !== data.salePrice && (
                      <button
                        type="button"
                        className="mt-1 min-h-0! text-xs font-medium text-[#137975] underline"
                        onClick={() => updateCase('housingValue', data.salePrice)}
                      >
                        매각대금 {formatWon(BigInt(data.salePrice))} 적용
                      </button>
                    )}
                  </div>
                </div>
              )}
              {showBasisBanner && (
                <p className="rounded-[3px] border border-[#b9d9d7] bg-[#e2f2f1]/60 px-3 py-1.5 text-[13px] font-medium text-[#0d5c59]">
                  {basis
                    ? [
                        basis.zone + ' 제' + basis.band + '지역',
                        basis.since + ' 시행표',
                        basis.law,
                        '소액 상한 ' + formatWon(basis.threshold),
                        '최우선 한도 ' + formatWon(basis.limit),
                        basis.scope ? '상가 적용 한도 ' + formatWon(basis.scope) : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : '소재지와 법령 적용 기준일을 확인하세요. 해당 지역과 날짜의 소액임차인 보호 기준이 필요합니다.'}
                </p>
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
  const itemsFor = taxOptions(catalog, rules);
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
            <table className="ad-table whitespace-nowrap text-left">
              <thead>
                <tr>
                  {['세목', '법정기일', '본세', '가산금', '압류일', '교부청구일', '분류', ...(onDeleteClaim ? [''] : [])].map(
                    (h, idx) => (
                      <th key={h || `action-${idx}`}>{h}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {creditor.claims.map(
                  (c, i) =>
                    (c.kind === 'nationalTax' || c.kind === 'localTax') && (
                      <tr key={c.id}>
                        <td>
                          <select
                            className="rounded-[3px] border border-[#bdc6d0] bg-white px-1.5 text-[13px]"
                            aria-label={i + 1 + '번 세목'}
                            value={c.facts.taxItem?.value || ''}
                            onChange={(e) =>
                              updateFact(creditor.id, c, 'taxItem', {
                                value: e.target.value,
                                status: e.target.value.trim() ? 'verified' : 'unknown',
                              })
                            }
                          >
                            <option value="">{rules.date ? '세목 선택' : '적용 기준일 입력 필요'}</option>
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
                              {money ? (
                                <div className="w-36 whitespace-normal">
                                  <MoneyInput ariaLabel={i + 1 + '번 ' + claimFields[c.kind].find(f=>f.key===k)?.label}
                                    value={c.facts[k]?.value || ''}
                                    onChange={(value)=>updateFact(creditor.id,c,k,{value})} />
                                </div>
                              ) : (
                                <input aria-label={i + 1 + '번 ' + claimFields[c.kind].find(f=>f.key===k)?.label}
                                  className="w-32 rounded-[3px] border border-[#bdc6d0] bg-white px-1.5 text-[13px]"
                                  type="date" value={c.facts[k]?.value || ''}
                                  onChange={e=>updateFact(creditor.id,c,k,{value:e.target.value})} />
                              )}
                            </td>
                          );
                        })}
                        <td className="text-xs font-medium text-[#17365d]">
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
                                rules.date,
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
}: {
  data: AuctionCaseV2;
  catalog: Catalog;
  creditor: AuctionCreditorV2;
  claim: AuctionClaimV2;
  updateFact: UpdateFact;
  fieldsOverride?: readonly FieldDefinition[];
  leadingEssential?: ReactNode;
}) {
  const rules = data.rules;
  const effectiveDate = rules?.date || '';
  const itemsFor = taxOptions(catalog, rules ? { ...rules, date: effectiveDate } : undefined);
  const rawFields =
    fieldsOverride ??
    (data.editor === 'unified' ? intakeFields : claimFields)[claim.kind].filter((d) =>
      rules
        ? !['uniformLimits', 'smallThreshold', 'smallLimit', 'commercialLimit'].includes(d.key)
        : !['period', 'seizureKind', 'delayTitle', 'wageEvidence', 'employerConfirmed', 'residential'].includes(d.key),
    );
  const filteredFields = rawFields
    .filter((definition) => {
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
      if (['leaseExtinguished','preservedUntilRegistration'].includes(definition.key)) return !!claim.facts.leaseRegistrationDate?.value;
      return true;
    })
    .map((definition) =>
      rules && definition.key === 'taxItem' && (claim.kind === 'nationalTax' || claim.kind === 'localTax')
        ? {
            ...definition,
            type: 'choice' as const,
            options: [
              { value: '', label: effectiveDate ? '세목 선택' : '적용 기준일 입력 필요' },
              ...itemsFor(claim.kind, claim.facts.taxItem?.value).map((value) => ({ value, label: value })),
            ],
          }
        : definition,
    );

  const { essential, advanced } = splitEssentialAndAdvanced(claim.kind, filteredFields);

  return (
    <div className="space-y-3">
      {(leadingEssential || essential.length > 0) && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {leadingEssential}
          {essential.map((definition) => (
            <FactField
              key={definition.key}
              definition={definition}
              fact={claim.facts[definition.key]}
              onChange={(patch) => updateFact(creditor.id, claim, definition.key, patch)}
            />
          ))}
        </div>
      )}
      {advanced.length > 0 && (
        <details className="rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] px-3 py-2">
          <summary className="cursor-pointer text-xs font-medium text-[#4b6086]">
            추가 자료 및 예외 요건
          </summary>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {advanced.map((definition) => (
              <FactField
                key={definition.key}
                definition={definition}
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
