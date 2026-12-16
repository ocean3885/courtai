import { formatWon } from '@/lib/auction-distribution';
import { reviewDistribution } from '@/lib/auction/review';
import {
  classifyTax,
  limits,
  newRules,
  previousTaxLimit,
  region,
  ruleVersion,
  zones,
  type Rules,
} from '@/lib/auction/rules';
import { baseline, catalogLabel, taxList, type Catalog, type TaxKind } from '@/lib/auction/standards';
import { useEffect, useMemo, useState } from 'react';
import {
  type AuctionCaseV2,
  type AuctionClaimV2,
  type AuctionCreditorV2,
  type Fact,
  guidedFields as claimFields,
  intakeFields,
  claimKinds,
} from '@/lib/auction-distribution-v2';
import { Field, SelectField, FactField, secondaryButton } from './IntakeFields';
import type { StoredReport } from '@/lib/auction/intake';
const moneyInput = (value: string) =>
  value
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '')
    .slice(0, 15);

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
  const result = useMemo(() => {
    const review = reviewDistribution(data, catalog);
    if (data.rules && (!published || catalogError)) {
      review.issues.unshift(catalogError || '기준표를 확인하고 있습니다.');
      review.draft = undefined;
    }
    return review;
  }, [data, catalog, published, catalogError]);

  return { result, catalog, published, catalogError, setPublished, retry: () => setReload((n) => n + 1) };
}
type Review = ReturnType<typeof useCaseReview>;
export function CaseBasis({
  data,
  review,
  updateCase,
  frozen,
}: {
  data: AuctionCaseV2;
  review: Review;
  updateCase: <K extends keyof AuctionCaseV2>(key: K, value: AuctionCaseV2[K]) => void;
  frozen: StoredReport | null;
}) {
  const { published, catalog, catalogError, retry } = review;
  const rules = data.rules;
  const example = rules?.sample || data.exampleNumber;
  const arrears = rules?.arrears || [];
  const taxLimit = previousTaxLimit(data);
  function editArrears(i: number, update: Partial<(typeof arrears)[number]>) {
    updateRules({ arrears: arrears.map((r, k) => (k === i ? { ...r, ...update } : r)) });
  }
  const zone = rules?.zone || region(data.location, rules?.date, catalog);
  const basis = published && !catalogError && rules && limits(zone, rules.date, data.buildingType === 'housing', catalog);
  const updateRules = (patch: Partial<Rules>) => updateCase('rules', { ...newRules(), ...rules, ...patch });
  return (
    <>
      {rules && catalogError && (
        <p role="alert" className="bg-amber-50 p-3 text-sm text-amber-900">
          {catalogError}{' '}
          <button className="underline" onClick={retry}>
            다시 조회
          </button>
        </p>
      )}
      {example && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
          <strong>연습용 사례 {example} · </strong>
          {example === 1
            ? '순위 검증용으로 금액과 일부 날짜를 가정했습니다. 종기 후 지방세 추가분은 제외합니다.'
            : example === 3
              ? '주택가액을 배당 가능액과 같다고 가정한 연습용 사례입니다. 실제 사건에서는 주택가액의 범위를 확인하세요.'
              : example === '6b'
                ? '원문은 만원 단위로 반올림합니다. 여기서는 원 단위로 안분합니다.'
                : '자료에 없는 상세 날짜·세목·증빙 조건은 예제용으로 가정했습니다.'}
        </p>
      )}
      {frozen && (
        <details className="rounded border border-slate-200 p-3 text-sm">
          <summary className="cursor-pointer">저장 당시 결과 · {frozen.ruleVersion}</summary>
          <p className="my-2">현재 화면은 입력값을 다시 계산합니다. 아래는 불러온 시점의 저장본입니다.</p>
          {frozen.draft ? (
            <>
              <b>배당액 {formatWon(BigInt(frozen.draft.distributed))}</b>
              {frozen.draft.payouts?.map((p) => (
                <p key={p.name}>
                  {p.name}　{formatWon(BigInt(p.amount))}
                </p>
              ))}
            </>
          ) : (
            '검토 중 저장한 사건입니다.'
          )}
        </details>
      )}
      {rules && (
        <div className="mt-4 space-y-3 rounded-md bg-slate-50 p-4 text-sm">
          <h3 className="font-semibold">
            {ruleVersion} · {published ? catalogLabel(catalog) : '기준표 조회 중'}
          </h3>
          <p className="text-slate-600">
            사건 기준일과 상대 담보권 취득일 각각에 맞춰 기준표를 조회합니다. 주소 자동 분류는 상세 주소부터 적용하며, 직접
            선택한 지역이 우선합니다. 법령과 부칙을 확인하세요.
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            {data.creditors.some((c) => c.claims.some((q) => q.kind === 'housingTenant')) && (
              <Field
                label={rules.sample ? '주택가액 (대지 포함 · 연습용 초기값은 매각대금)' : '주택가액 (대지 포함)'}
                type="money"
                value={data.housingValue || ''}
                onChange={(v) => updateCase('housingValue', v)}
              />
            )}
            <Field label="적용 기준일" type="date" value={rules.date} onChange={(date) => updateRules({ date })} />
            <Field
              label="매각허가결정일"
              type="date"
              value={rules.approval}
              onChange={(approval) => updateRules({ approval })}
            />
            <SelectField
              label="보호 지역 구분"
              value={rules.zone}
              options={zones.map(([value, label]) => ({ value, label }))}
              onChange={(zone) => updateRules({ zone })}
            />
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
            <Field label="법령·경과규정 확인 근거" value={rules.source} onChange={(source) => updateRules({ source })} />
          </div>
          {(data.ownershipTransferDate || arrears.length > 0) && (
            <div className="space-y-2 border-t border-slate-200 pt-3">
              <div className="flex flex-wrap items-center gap-3">
                <b>직전 보유자 체납국세</b>
                <button
                  className={secondaryButton}
                  disabled={arrears.length >= 100}
                  onClick={() => updateRules({ arrears: [...arrears, { date: '', amount: '', source: '' }] })}
                >
                  + 체납세액 추가
                </button>
              </div>
              <p>
                내역이 있으면 직접 입력한 한도 대신 가장 빠른 담보권 설정일 전 법정기일의 체납국세를 합산합니다. 직전 취득
                이전 설정 권리가 있으면 0원입니다.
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
                    className={secondaryButton}
                    onClick={() => updateRules({ arrears: arrears.filter((_, k) => k !== i) })}
                  >
                    내역 삭제
                  </button>
                </div>
              ))}
              {taxLimit && (
                <b className="text-teal-800">
                  선행 권리 {taxLimit.earliest || '없음'} · 한도 {formatWon(taxLimit.amount)}
                </b>
              )}
            </div>
          )}
          {data.buildingType && data.buildingType !== 'other' && (
            <p className="font-medium text-teal-800">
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
                : '소재지와 적용 기준일을 입력하세요. 자동 분류가 어려운 지역은 직접 지정하세요.'}
            </p>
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
}: {
  data: AuctionCaseV2;
  catalog: Catalog;
  creditor: AuctionCreditorV2;
  updateFact: UpdateFact;
  addClaim: (c: AuctionCreditorV2, k: TaxKind) => void;
}) {
  const rules = data.rules;
  const itemsFor = taxOptions(catalog, rules);
  return (
    <>
      {rules && creditor.claims.some((c) => c.kind === 'nationalTax' || c.kind === 'localTax') && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b>세액별 내역</b>
            <div className="flex gap-2">
              <button className={secondaryButton} onClick={() => addClaim(creditor, 'nationalTax')}>
                + 국세 추가
              </button>
              <button className={secondaryButton} onClick={() => addClaim(creditor, 'localTax')}>
                + 지방세 추가
              </button>
            </div>
          </div>
          <div className="overflow-auto">
            <table className="w-full whitespace-nowrap text-left text-sm [&_th]:bg-slate-100 [&_th]:p-2 [&_td]:p-2">
              <thead>
                <tr>
                  {['세목', '귀속연월', '법정기일', '본세', '가산금', '압류일', '교부청구일', '분류'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {creditor.claims.map(
                  (c, i) =>
                    (c.kind === 'nationalTax' || c.kind === 'localTax') && (
                      <tr key={c.id}>
                        <td>
                          <select
                            className="border"
                            aria-label={i + 1 + '번 세목'}
                            value={c.facts.taxItem?.value || ''}
                            onChange={(e) =>
                              updateFact(creditor.id, c, 'taxItem', { value: e.target.value, status: 'unknown' })
                            }
                          >
                            <option value="">세목 선택</option>
                            {itemsFor(c.kind, c.facts.taxItem?.value).map((item) => (
                              <option key={item}>{item}</option>
                            ))}
                          </select>
                          <a className="ml-2 text-teal-800 underline" href={'#claim-' + i}>
                            확인
                          </a>
                        </td>
                        {[
                          'period',
                          'statutoryDate',
                          'taxPrincipal',
                          'surcharge',
                          'seizureDate',
                          'collectionRequestDate',
                        ].map((k) => {
                          const money = k === 'taxPrincipal' || k === 'surcharge';
                          return (
                            <td key={k}>
                              <input
                                aria-label={i + 1 + '번 ' + claimFields[c.kind].find((f) => f.key === k)?.label}
                                className="w-32 border"
                                type={money ? 'text' : k === 'period' ? 'month' : 'date'}
                                value={c.facts[k]?.value || ''}
                                onChange={(e) =>
                                  updateFact(creditor.id, c, k, {
                                    value: money ? moneyInput(e.target.value) : e.target.value,
                                    status: 'unknown',
                                  })
                                }
                              />
                            </td>
                          );
                        })}
                        <td>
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
                            }[classifyTax(c.kind, c.facts.taxItem?.value || '', rules.date, catalog)]
                          }
                        </td>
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
}: {
  data: AuctionCaseV2;
  catalog: Catalog;
  creditor: AuctionCreditorV2;
  claim: AuctionClaimV2;
  updateFact: UpdateFact;
}) {
  const rules = data.rules;
  const itemsFor = taxOptions(catalog, rules);
  return (
    <div className="mt-5">
      <h5 className="font-semibold">{claimKinds[claim.kind]} 추가 항목</h5>
      <p className="mt-1 text-xs text-slate-600">
        각 항목의 확인 상태와 자료 출처를 함께 남기세요. 필수 금액이 없으면 0원을 입력하세요.
      </p>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {(data.editor === 'unified' ? intakeFields : claimFields)[claim.kind]
          .filter((d) =>
            rules
              ? !['uniformLimits', 'smallThreshold', 'smallLimit', 'commercialLimit'].includes(d.key)
              : !['period', 'seizureKind', 'delayTitle', 'wageEvidence', 'employerConfirmed', 'residential'].includes(d.key),
          )
          .map((definition) => (
            <FactField
              key={definition.key}
              definition={
                rules && definition.key === 'taxItem' && (claim.kind === 'nationalTax' || claim.kind === 'localTax')
                  ? {
                      ...definition,
                      type: 'choice',
                      options: [
                        { value: '', label: '세목 선택' },
                        ...itemsFor(claim.kind, claim.facts.taxItem?.value).map((value) => ({ value, label: value })),
                      ],
                    }
                  : definition
              }
              fact={claim.facts[definition.key]}
              onChange={(patch) => updateFact(creditor.id, claim, definition.key, patch)}
            />
          ))}
      </div>
    </div>
  );
}
