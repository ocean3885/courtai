import { useState, type ReactNode } from 'react';
import { claimFields, type AuctionCaseV2, type AuctionClaimV2, type ClaimEvent, type Fact } from '@/lib/auction-distribution-v2';
import { formatWon } from '@/lib/auction-distribution';
import { reviewWage } from '@/lib/wage-review';
import { FactField, Field, SelectField, dangerButton, secondaryButton } from './IntakeFields';
import { invalidAmount } from './inputGuide';

const group = 'grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3';
const panel = 'space-y-2.5 rounded border border-[#dce2e8] bg-[#f8fafb] p-2.5';
const hint = 'text-xs leading-5 text-[#4b6086]';
const toggle = 'flex min-h-11 cursor-pointer items-center gap-1.5 text-[13px] font-medium md:min-h-7 pointer-coarse:min-h-11';
const agencyKeys = ['subrogatedAmount', 'subrogatedBy', 'agencyProof', 'paymentDate'];
const delayKeys = ['delayDamages', 'delayTitle'];
const registrationKeys = ['registrationDate', 'faceAmount', 'paymentProof'];
const legacyAmountFields = [
  ['claimedPrincipal', '신고 원금'],
  ['claimedInterest', '신고 이자'],
  ['claimedCosts', '신고 비용'],
  ['initialRequestedAmount', '최초 신청액'],
  ['laterStatementAmount', '후속 채권계산서 금액'],
] as const;
const amount = (n?: bigint) => (n === undefined ? '금액 확인 필요' : formatWon(n));

export function WageFields({ data, claim, prepared, assessment, optionalDemand, update, change, addWorker }: {
  data: AuctionCaseV2;
  claim: AuctionClaimV2;
  prepared: AuctionClaimV2;
  assessment?: ReturnType<typeof reviewWage>;
  optionalDemand: boolean;
  update: (key: string, patch: Partial<Fact>) => void;
  change: (patch: Partial<AuctionClaimV2>) => void;
  addWorker: () => void;
}) {
  const value = (key: string) => claim.facts[key]?.value ?? '';
  const paymentEvents = claim.events.filter(e => e.kind === 'subrogation');
  const hasData = (keys: string[]) => keys.some(key => !!value(key) && value(key) !== '0');
  const hasAgencyData =
    hasData(['subrogatedAmount', 'agencyProof', 'paymentDate']) ||
    (!!value('subrogatedBy').trim() && value('subrogatedBy').trim() !== '근로복지공단') ||
    paymentEvents.length > 0;
  const [agencyOpen, setAgencyOpen] = useState(() => hasAgencyData);
  const [delayOpen, setDelayOpen] = useState(() => hasData(delayKeys));
  const registered = claim.participationRoute === 'registration';
  const { top, principal, other, agency, delay } = assessment ?? reviewWage(data, prepared);
  const owner = data.ownerName.trim();
  const employer = value('employerName').trim();
  const regDate = value('registrationDate');
  const faceAmountRaw = value('faceAmount');
  const faceAmount = faceAmountRaw && !invalidAmount(faceAmountRaw) ? BigInt(faceAmountRaw) : undefined;
  const paymentDate = value('paymentDate');
  const hireDate = value('hireDate');
  const retirementDate = value('retirementDate');
  const hasAmountError = top === undefined || other === undefined || principal === undefined;
  const earlyDemand = !!(claim.demandDate && data.firstRegistrationDate && claim.demandDate < data.firstRegistrationDate);
  const lateDemand = !!(claim.demandDate && data.demandDeadline && claim.demandDate > data.demandDeadline);
  const timelyDemand = !!(claim.demandDate && data.demandDeadline && !earlyDemand && !lateDemand);
  const paymentTotal = paymentEvents.some(e => invalidAmount(e.amount))
    ? undefined
    : paymentEvents.reduce((sum, e) => sum + BigInt(e.amount || 0), 0n);
  const legacyEntries = legacyAmountFields.filter(([key]) => !!claim[key]);

  const field = (key: string, displayLabel?: string, labelAction?: ReactNode) => {
    const definition = claimFields.wage.find(f => f.key === key)!;
    return (
      <FactField
        displayLabel={displayLabel}
        labelAction={labelAction}
        definition={definition}
        fact={claim.facts[key]}
        onChange={patch => update(key, patch)}
      />
    );
  };

  function clearGroup(keys: string[], prompt: string, patch: Partial<AuctionClaimV2> = {}, shouldConfirm?: boolean) {
    const needsConfirm = shouldConfirm ?? (hasData(keys) || (keys === agencyKeys && paymentEvents.length > 0));
    if (needsConfirm && !window.confirm(prompt)) return false;
    const facts = { ...claim.facts };
    for (const key of keys) delete facts[key];
    change({ ...patch, facts });
    return true;
  }
  function editPayment(id: string, patch: Partial<ClaimEvent>) {
    change({ events: claim.events.map(e => (e.id === id ? { ...e, ...patch } : e)) });
  }

  const ownerAction = owner ? (
    <button
      type="button"
      className="min-h-0! shrink-0 text-xs font-semibold text-[#137975] underline underline-offset-2 hover:text-[#0d5c59]"
      title={'현재 소유자 이름 사용 · ' + owner}
      aria-label={'현재 소유자 이름 사용 · ' + owner}
      onClick={() => {
        const hasChecks = !!(value('employerProperty') || value('workerProof'));
        const message = hasChecks
          ? '사업주명을 현재 소유자 이름으로 변경할까요? 사업주 소유 재산 확인과 소명 확인은 다시 선택해야 합니다.'
          : '사업주명을 현재 소유자 이름으로 변경할까요?';
        if (!employer || employer === owner || window.confirm(message))
          update('employerName', { value: owner, source: '현재 소유자 이름 불러오기' });
      }}
    >
      소유자명 사용
    </button>
  ) : undefined;

  return (
    <div className="min-w-0 space-y-3 text-sm" data-wage-form="">
      {legacyEntries.length > 0 && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
          <p className="min-w-0">
            <strong>이전 형식의 신고액이 남아 있습니다:</strong>{' '}
            {legacyEntries
              .map(([key, label]) => `${label} ${invalidAmount(claim[key]) ? claim[key] : formatWon(BigInt(claim[key]))}`)
              .join(' · ')}
            . 임금 항목 합계와 다르면 배당 계산이 보류됩니다.
          </p>
          <button
            type="button"
            className={secondaryButton + ' min-h-0! py-1! text-xs!'}
            onClick={() =>
              change({
                claimedPrincipal: '',
                claimedInterest: '',
                claimedCosts: '',
                initialRequestedAmount: '',
                laterStatementAmount: '',
              })
            }
          >
            이전 신고액 비우기
          </button>
        </div>
      )}

      {/* 1. 사업주 및 배당 참가 정보 */}
      <div className={group}>
        <div className="min-w-0">
          {field('employerName', undefined, ownerAction)}
          {!owner && !employer && (
            <p className={hint}>사건정보에 현재 소유자를 입력하면 이름을 바로 불러올 수 있습니다.</p>
          )}
          {owner && employer && owner !== employer && (
            <p role="status" className="mt-0.5 text-xs text-amber-900">
              현재 소유자({owner})와 사업주명이 다릅니다. 동일인 여부와 소유 관계를 확인하세요.
            </p>
          )}
        </div>
        <SelectField
          label="배당 참가 경로"
          value={claim.participationRoute || 'demand'}
          options={[
            { value: 'demand', label: '배당요구' },
            { value: 'registration', label: '개시결정 등기 전 임금 가압류' },
          ]}
          onChange={v => {
            if (v === 'registration') change({ participationRoute: 'registration' });
            else
              clearGroup(
                registrationKeys,
                '선행 가압류의 등기일·청구액·지급 증빙을 지우고 배당요구로 바꿀까요?',
                { participationRoute: 'demand' },
              );
          }}
        />
        <div className="min-w-0">
          <Field
            type="date"
            label={optionalDemand ? '배당요구일 (선택)' : '배당요구일'}
            value={claim.demandDate}
            onChange={demandDate => change({ demandDate })}
          />
          <p className={hint}>
            종기 {data.demandDeadline || '미입력'}
            {earlyDemand && (
              <span role="alert" className="font-semibold text-red-700">
                {' '}· 개시결정 등기 전 요구 (날짜 확인)
              </span>
            )}
            {!earlyDemand && lateDemand && (
              <span role="alert" className="font-semibold text-amber-900">
                {' '}· 종기 후 요구
              </span>
            )}
            {timelyDemand && (
              <span className="font-medium text-[#0d5c59]"> · 종기 내 요구</span>
            )}
          </p>
        </div>
      </div>

      {registered && (
        <div className={panel}>
          <div className={group}>
            <div className="min-w-0">
              {field('registrationDate')}
              <p className={hint}>개시결정 등기일 {data.firstRegistrationDate || '미입력'}</p>
            </div>
            {field('faceAmount')}
            {field('paymentProof')}
          </div>
          {regDate && data.firstRegistrationDate && regDate >= data.firstRegistrationDate && (
            <p role="alert" className="text-xs font-medium text-red-700">
              가압류 등기일이 첫 개시결정 등기일({data.firstRegistrationDate}) 이후입니다. 선행 가압류로 인정되지 않습니다.
            </p>
          )}
          {principal !== undefined && faceAmount !== undefined && faceAmount > 0n && principal > faceAmount && (
            <p role="alert" className="text-xs font-medium text-amber-900">
              임금 원금 합계({amount(principal)})가 가압류 청구액({amount(faceAmount)})을 {amount(principal - faceAmount)} 초과합니다. 초과분의 별도 배당요구 근거를 확인하세요.
            </p>
          )}
          <p className={hint}>
            개시결정 등기 전 가압류가 확인되면 실제 배당요구를 한 경우에만 요구일을 입력하세요. 지급 증빙이 없으면 공탁으로 검토합니다.
          </p>
          {(agencyOpen || delayOpen) && (
            <p role="status" className="text-xs text-amber-900">
              선행 가압류에 대지급금이나 지연손해금이 있으면 별도 배당요구 범위를 검토해야 합니다.
            </p>
          )}
        </div>
      )}

      {/* 2. 임금채권 원금 (최우선변제 3종 + 일반 우선변제 + 실시간 합계) */}
      <div className="space-y-2.5 rounded border border-[#dce2e8] bg-[#f8fafb]/60 p-2.5" data-field-label="임금채권 원금">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span className="text-xs font-bold text-[#0d5c59]">최우선변제 대상 (소액임차인과 동순위)</span>
          <span className="text-[11px] text-[#4b6086]">빈칸은 0원 계산 · 대지급금 지급 전 전체 체불액 입력</span>
        </div>
        <div className={group}>
          {field('lastThreeMonths')}
          {field('lastThreeYearsRetirement')}
          {field('injuryCompensation')}
        </div>
        <div className="grid min-w-0 grid-cols-1 items-end gap-2.5 border-t border-[#dce2e8] pt-2.5 sm:grid-cols-2 lg:grid-cols-3">
          <div className="min-w-0">
            {field('otherWages')}
            <p className="mt-0.5 text-[11px] leading-4 text-[#4b6086]">일반 우선변제 대상 · 위 최우선 항목과 중복 제외</p>
          </div>
          <div
            className={`min-w-0 space-y-1 rounded border px-3 py-2 text-[13px] tabular-nums sm:col-span-1 lg:col-span-2 ${
              hasAmountError
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-[#b9d9d7] bg-[#f1f9f8] text-[#17365d]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <span>최우선변제 {amount(top)}</span>
              <span>일반 우선변제 {amount(other)}</span>
              <strong className={hasAmountError ? 'text-red-700' : 'text-[#0d5c59]'}>
                원금 합계 {amount(principal)}
              </strong>
            </div>
            {!hasAmountError && principal === 0n && (
              <p role="status" className="text-xs text-amber-900">
                임금·퇴직급여·재해보상금 등 원금 항목을 하나 이상 입력하세요.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* 3. 증빙 및 소명 확인 */}
      <div className="space-y-2.5">
        <div className={group}>
          <div className="min-w-0 lg:col-span-2">
            <Field
              label="증빙 종류"
              maxLength={200}
              suggestions={['체불 임금등·사업주 확인서', '확정판결', '지급명령', '급여명세서']}
              placeholder="목록 선택 또는 직접 입력"
              value={claim.evidenceType}
              onChange={evidenceType => change({ evidenceType })}
            />
          </div>
          <div className="min-w-0">
            <Field
              label="증빙 제출일"
              type="date"
              value={claim.evidenceSubmittedDate}
              onChange={evidenceSubmittedDate => change({ evidenceSubmittedDate })}
            />
            {claim.evidenceSubmittedDate && data.distributionDate && claim.evidenceSubmittedDate > data.distributionDate && (
              <p role="alert" className="mt-0.5 text-xs font-medium text-red-700">
                증빙 제출일이 배당기일({data.distributionDate}) 이후입니다.
              </p>
            )}
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="min-w-0">
            {field('employerProperty')}
            {data.coOwned === 'yes' && (
              <p role="status" className="mt-0.5 text-xs text-amber-900">
                사건이 공유지분으로 설정되어 있어 매각 지분과 사용자 소유 범위를 함께 확인해야 합니다.
              </p>
            )}
          </div>
          <div className="min-w-0">{field('workerProof')}</div>
        </div>
      </div>

      {/* 4. 선택 항목 (대지급금 · 지연손해금) — 토글 바로 아래 패널 표시 */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <label className={toggle}>
            <input
              type="checkbox"
              checked={agencyOpen}
              onChange={e => {
                if (e.target.checked) {
                  setAgencyOpen(true);
                  if (!value('subrogatedBy')) update('subrogatedBy', { value: '근로복지공단' });
                } else if (
                  clearGroup(
                    agencyKeys,
                    '대지급금 입력과 시점별 대위변제 내역을 모두 삭제할까요?',
                    { events: claim.events.filter(item => item.kind !== 'subrogation') },
                    hasAgencyData,
                  )
                ) {
                  setAgencyOpen(false);
                }
              }}
            />
            근로복지공단 대지급금 있음
          </label>
          <label className={toggle}>
            <input
              type="checkbox"
              checked={delayOpen}
              onChange={e => {
                if (e.target.checked) setDelayOpen(true);
                else if (clearGroup(delayKeys, '지연손해금과 집행권원 확인 내용을 삭제할까요?')) setDelayOpen(false);
              }}
            />
            지연손해금 청구 있음
          </label>
        </div>

        {agencyOpen && (
          <div className={panel}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="text-xs font-bold text-[#17365d]">근로복지공단 대지급금</h4>
              <p className="text-[11px] text-[#4b6086]">
                위 임금액에는 공단 지급 전 전체 체불액을 입력하고, 공단을 별도 채권자로 중복 등록하지 마세요.
              </p>
            </div>
            <div className={group}>
              {field('subrogatedAmount')}
              {field('subrogatedBy')}
              <div className="min-w-0">
                {field('paymentDate')}
                <p className={hint}>
                  배당기일 {data.distributionDate || '미입력'}
                  {paymentDate && data.distributionDate && paymentDate > data.distributionDate && (
                    <span role="alert" className="font-semibold text-red-700">
                      {' '}· 배당기일 이후 지급
                    </span>
                  )}
                </p>
              </div>
              <div className="col-span-full">{field('agencyProof')}</div>
            </div>
            {!data.distributionDate && (
              <p role="status" className="text-xs text-amber-900">
                대지급금 대위 반영을 위해 사건정보에 배당기일을 입력하세요.
              </p>
            )}
            {value('subrogatedBy') && !value('subrogatedBy').replace(/\s/g, '').startsWith('근로복지공단') && (
              <p role="status" className="text-xs text-amber-900">
                현재 근로복지공단 대지급금만 자동 계산합니다.
              </p>
            )}
            {agency === 0n && (
              <p role="status" className="text-xs text-amber-900">
                지급액을 입력해야 공단 대위분이 반영됩니다.
              </p>
            )}
            {agency !== undefined && agency > 0n && top !== undefined && (
              agency > top ? (
                <p role="alert" className="text-xs font-medium text-red-700">
                  지급액이 최우선변제 대상액을 {amount(agency - top)} 초과했습니다.
                </p>
              ) : (
                <div className="rounded border border-[#b9d9d7] bg-white px-3 py-2 text-[13px] leading-6 tabular-nums">
                  <strong className="text-xs text-[#0d5c59]">대지급금 반영 후 원금 구분</strong>
                  <p>근로자 최우선 잔액 {amount(top - agency)} · 공단 대위채권 {amount(agency)}</p>
                  <p>
                    근로자 잔여 원금{' '}
                    {principal === undefined || other === undefined ? '확인 필요' : amount(principal - agency)} (일반 우선분 포함)
                  </p>
                  <p className={hint}>실제 배당액은 배당재원과 순위에 따라 달라집니다.</p>
                </div>
              )
            )}
            <details open={paymentEvents.length > 0}>
              <summary className="cursor-pointer text-[13px] font-medium text-[#17365d]">
                시점별 대위변제 내역 (선택) · {paymentEvents.length}건
              </summary>
              <p className={hint}>지급액과 대조하는 자료입니다. 입력한 내역은 원금에 더하지 않습니다.</p>
              {paymentEvents.map((event, i) => (
                <div key={event.id} className="my-2 space-y-2 rounded border border-[#dce2e8] bg-white p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#17365d]">{i + 1}회차 대위변제</span>
                    <button
                      type="button"
                      className={dangerButton + ' min-h-0! px-2! py-0.5! text-xs!'}
                      onClick={() => change({ events: claim.events.filter(item => item.id !== event.id) })}
                    >
                      {i + 1}회차 삭제
                    </button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Field label="지급일" type="date" value={event.date} onChange={date => editPayment(event.id, { date })} />
                    <Field label="회차별 지급액" type="money" value={event.amount} onChange={v => editPayment(event.id, { amount: v })} />
                    <Field label="내용" type="memo" value={event.note} onChange={note => editPayment(event.id, { note })} />
                    <Field label="출처" value={event.source} onChange={source => editPayment(event.id, { source })} />
                  </div>
                </div>
              ))}
              {paymentEvents.length > 0 && (
                <p className={hint}>
                  내역 합계 {amount(paymentTotal)}
                  {paymentTotal !== undefined && paymentTotal !== agency && (
                    <strong role="alert" className="ml-2 text-amber-900">
                      대지급금 지급액과 일치하지 않습니다.
                    </strong>
                  )}
                </p>
              )}
              <button
                className={secondaryButton + ' mt-1.5'}
                type="button"
                disabled={claim.events.length >= 100}
                onClick={() =>
                  change({
                    events: [
                      ...claim.events,
                      { id: crypto.randomUUID(), kind: 'subrogation', amount: '', date: '', note: '', source: '' },
                    ],
                  })
                }
              >
                + 대위변제 내역 추가
              </button>
            </details>
          </div>
        )}

        {delayOpen && (
          <div className={panel}>
            <h4 className="text-xs font-bold text-[#17365d]">지연손해금</h4>
            <div className={group}>
              {field('delayDamages')}
              <div className="min-w-0 sm:col-span-1 lg:col-span-2">{field('delayTitle')}</div>
            </div>
            <p className={hint}>
              {delay === 0n
                ? '금액을 입력해야 반영됩니다.'
                : value('delayTitle') === 'no'
                  ? '일반채권 참가 근거가 없어 지연손해금은 제외됩니다.'
                  : '참가 요건을 충족하면 일반채권으로 안분합니다.'}
            </p>
          </div>
        )}
      </div>

      {/* 5. 추가 증빙·근무기간 및 동일 사업주 근로자 추가 */}
      <details
        className="rounded border border-[#dce2e8] bg-[#f8fafb] px-3 py-2"
        open={!!(claim.evidenceDate || hireDate || retirementDate || value('employerOwnerRelation'))}
      >
        <summary className="cursor-pointer text-xs font-medium text-[#17365d]">추가 증빙 및 근무기간 (선택)</summary>
        <div className={group + ' mt-2.5'}>
          <Field
            label="증빙 작성일"
            type="date"
            value={claim.evidenceDate}
            onChange={evidenceDate => change({ evidenceDate })}
          />
          {field('hireDate')}
          {field('retirementDate')}
          {value('employerOwnerRelation') && field('employerOwnerRelation')}
        </div>
        {claim.evidenceDate && claim.evidenceSubmittedDate && claim.evidenceDate > claim.evidenceSubmittedDate && (
          <p role="alert" className="mt-1.5 text-xs font-medium text-red-700">
            증빙 작성일이 증빙 제출일({claim.evidenceSubmittedDate})보다 늦습니다.
          </p>
        )}
        {hireDate && retirementDate && hireDate > retirementDate && (
          <p role="alert" className="mt-1.5 text-xs font-medium text-red-700">
            입사일이 퇴직일({retirementDate})보다 늦습니다.
          </p>
        )}
        <p className={hint + ' mt-1.5'}>
          근무기간으로 우선변제 금액을 자동 산정하지 않습니다. 사업주와 소유자의 관계는 아래 시점별 금액 변동 · 검토 메모에 기록하세요.
        </p>
      </details>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#dce2e8] pt-2.5">
        <p className={hint}>
          {employer
            ? '사업주명과 사업주 소유 재산 확인만 이어받아 새 근로자를 추가합니다.'
            : '사업주명을 먼저 입력하면 동일 사업주 근로자를 바로 추가할 수 있습니다.'}
        </p>
        <button type="button" className={secondaryButton} disabled={!employer} onClick={addWorker}>
          + 동일 사업주 근로자 추가
        </button>
      </div>
    </div>
  );
}
