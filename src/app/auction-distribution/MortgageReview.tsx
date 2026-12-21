import { participation } from '@/lib/auction/participation';
import type { AuctionCaseV2, AuctionClaimV2, Fact } from '@/lib/auction-distribution-v2';
import { visibleMortgageFields, mortgageValue } from '@/lib/mortgage-fields';
import type { ClaimRow } from '@/lib/auction/claims';
import { FactField, Field, won } from './IntakeFields';

function money(value?: bigint) {
  return value === undefined ? '산정 대기' : won(value);
}

const coreKeys = [
  'registrationDate',
  'maximumAmount',
  'registeredPrincipal',
  'securedPrincipal',
  'contractInterest',
  'delayInterest',
  'annualDelay',
  'ownAuction',
] as const;

const coreConditionalKeys = ['registrationReceipt', 'openingReceipt', 'demandFiled'] as const;

const auctionKeys = [
  'scope',
  'requestedPrincipal',
  'requestedInterest',
  'requestedDelay',
  'penaltyClaimed',
  'applicationScope',
] as const;

const excessKeys = [
  'sameDebtor',
  'thirdOwner',
  'excessClaimed',
  'competing',
  'extraBasis',
  'extraDemand',
] as const;

const exceptionKeys = [
  'mortgageType',
  'jointMortgage',
  'extinguished',
  'statementFiled',
  'partialTransfer',
  'penalty',
  'claimFixedDate',
  'fixedReason',
  'securedInterest',
] as const;

function pickFields(
  fields: ReturnType<typeof visibleMortgageFields>,
  keys: readonly string[],
) {
  return keys
    .map((key) => fields.find((f) => f.key === key))
    .filter((f): f is NonNullable<typeof f> => !!f);
}

export default function MortgageReview({
  data,
  claim,
  preparedClaim,
  assessment: r,
  update,
  updateClaim,
}: {
  data: AuctionCaseV2;
  claim: AuctionClaimV2;
  preparedClaim?: AuctionClaimV2;
  assessment?: ClaimRow['mortgage'];
  update: (key: string, patch: Partial<Fact>) => void;
  updateClaim?: (patch: Partial<AuctionClaimV2>) => void;
}) {
  const reviewClaim = preparedClaim ?? claim;
  const entry = participation(data, reviewClaim);
  const ordinary = mortgageValue(reviewClaim, 'mortgageType') === 'ordinary';
  const maximum = mortgageValue(reviewClaim, 'mortgageType') === 'maximum';
  const isOwnAuction = mortgageValue(reviewClaim, 'ownAuction') === 'yes';
  const regDate = mortgageValue(reviewClaim, 'registrationDate');
  const hasSameDayOtherClaim = Boolean(
    regDate &&
      data.creditors.some((owner) =>
        owner.claims.some(
          (other) =>
            other.id !== reviewClaim.id &&
            ['jeonse', 'mortgage', 'securityRegistration', 'provisional'].includes(other.kind) &&
            other.facts.registrationDate?.value === regDate,
        ),
      ),
  );
  const hasSameDayConflict = Boolean(
    regDate && ((data.firstRegistrationDate === regDate && !isOwnAuction) || hasSameDayOtherClaim),
  );
  const fields = visibleMortgageFields(reviewClaim, data.firstRegistrationDate, r?.excess, hasSameDayConflict);

  const coreFields = pickFields(fields, coreKeys);
  const coreConditionalFields = pickFields(fields, coreConditionalKeys);
  const auctionFields = pickFields(fields, auctionKeys);
  const excessFields = pickFields(fields, excessKeys);
  const exceptionFields = pickFields(fields, exceptionKeys);

  const isLaterRegistration = Boolean(
    !isOwnAuction && data.firstRegistrationDate && regDate && regDate >= data.firstRegistrationDate,
  );
  const showAuctionBlock = Boolean(isOwnAuction || claim.facts.scope?.value);
  const showExcessBlock = Boolean(!ordinary && r?.excess && r.excess > 0n);
  const showStatementDate = Boolean(claim.facts.statementFiled?.value === 'yes' || claim.laterStatementDate);
  const showLaterDemandDate = Boolean(
    updateClaim &&
      (isLaterRegistration || !entry.optional) &&
      (claim.demandDate || mortgageValue(reviewClaim, 'demandFiled') !== 'no'),
  );
  const showOptionalPriorDemandDate = Boolean(updateClaim && !isLaterRegistration && entry.optional);

  return (
    <div className="space-y-3">
      {/* 1. 핵심 기본 입력 */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {coreFields.map((definition) => (
          <FactField
            key={definition.key}
            definition={definition}
            fact={claim.facts[definition.key]}
            onChange={(patch) => update(definition.key, patch)}
          />
        ))}
        {updateClaim && showStatementDate && (
          <Field
            label="채권계산서 제출일"
            type="date"
            value={claim.laterStatementDate}
            onChange={(laterStatementDate) => updateClaim({ laterStatementDate })}
          />
        )}
        {coreConditionalFields.map((definition) => (
          <FactField
            key={definition.key}
            definition={definition}
            fact={claim.facts[definition.key]}
            onChange={(patch) => update(definition.key, patch)}
          />
        ))}
        {showLaterDemandDate && updateClaim && (
          <Field
            label="후행 등기 배당요구일"
            type="date"
            value={claim.demandDate}
            onChange={(demandDate) => updateClaim({ demandDate })}
          />
        )}
      </div>

      {/* 2. 경매신청 청구 범위 블록 */}
      {showAuctionBlock && (
        <section className="space-y-2.5 rounded-[4px] border border-[#b9d9d7] bg-[#f4fbfa] p-3">
          <h5 className="flex items-center gap-1.5 text-[13px] font-bold text-[#0d5c59]">
            <span aria-hidden="true" className="text-[#137975]">▪</span>
            경매신청 청구 범위
          </h5>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {updateClaim && (isOwnAuction || claim.auctionApplicationDate) && (
              <Field
                label="경매신청일"
                type="date"
                value={claim.auctionApplicationDate}
                onChange={(auctionApplicationDate) => updateClaim({ auctionApplicationDate })}
              />
            )}
            {auctionFields.map((definition) => (
              <FactField
                key={definition.key}
                definition={definition}
                fact={claim.facts[definition.key]}
                onChange={(patch) => update(definition.key, patch)}
              />
            ))}
            {updateClaim && isOwnAuction && claim.facts.scope?.value === 'fixed' && (
              <Field
                label="최초 신청액"
                type="money"
                value={claim.initialRequestedAmount}
                onChange={(initialRequestedAmount) => updateClaim({ initialRequestedAmount })}
              />
            )}
          </div>
        </section>
      )}

      {/* 3. 채권최고액 초과분 처리 블록 */}
      {showExcessBlock && r?.excess && (
        <section className="space-y-2.5 rounded-[4px] border border-amber-200 bg-amber-50/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="flex items-center gap-1.5 text-[13px] font-bold text-amber-950">
              <span aria-hidden="true" className="text-amber-700">▪</span>
              채권최고액 초과분 처리
            </h5>
            <span className="rounded-[3px] border border-amber-300 bg-white px-2 py-0.5 text-xs font-semibold text-amber-900 tabular-nums">
              초과분 {won(r.excess)}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {excessFields.map((definition) => (
              <FactField
                key={definition.key}
                definition={definition}
                fact={claim.facts[definition.key]}
                onChange={(patch) => update(definition.key, patch)}
              />
            ))}
          </div>
        </section>
      )}

      {/* 4. 예외·상세 설정 */}
      {(exceptionFields.length > 0 || updateClaim) && (
        <section className="space-y-2.5 rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] p-3">
          <h5 className="flex items-center gap-1.5 text-[13px] font-bold text-[#17365d]">
            <span aria-hidden="true" className="text-[#137975]">▪</span>
            유형·확정일·위약금·공동저당·기타 예외 설정
          </h5>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {exceptionFields.map((definition) => (
              <FactField
                key={definition.key}
                definition={definition}
                fact={claim.facts[definition.key]}
                onChange={(patch) => update(definition.key, patch)}
              />
            ))}
            {updateClaim && (claim.facts.statementFiled?.value === 'yes' || claim.laterStatementAmount) && (
              <Field
                label="채권계산서 금액 대조 (선택)"
                type="money"
                value={claim.laterStatementAmount}
                onChange={(laterStatementAmount) => updateClaim({ laterStatementAmount })}
              />
            )}
            {updateClaim && (
              <Field
                label="이자 산정 기준일 (미입력 시 배당기일)"
                type="date"
                value={claim.amountAsOf}
                onChange={(amountAsOf) => updateClaim({ amountAsOf })}
              />
            )}
            {showOptionalPriorDemandDate && updateClaim && (
              <Field
                label="배당요구일 (선택)"
                type="date"
                value={claim.demandDate}
                onChange={(demandDate) => updateClaim({ demandDate })}
              />
            )}
            {updateClaim && !isOwnAuction && claim.auctionApplicationDate && (
              <Field
                label="이전 신청일 (계산 제외)"
                type="date"
                value={claim.auctionApplicationDate}
                onChange={(auctionApplicationDate) => updateClaim({ auctionApplicationDate })}
              />
            )}
          </div>
        </section>
      )}
      {r && <section className="space-y-2.5 rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] p-3 text-[13px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="flex items-center gap-1.5 text-[13px] font-bold text-[#17365d]">
            <span aria-hidden="true" className="text-[#137975]">▪</span>
            담보권 배당 검토
          </h5>
          <span className={`rounded-[3px] border px-2 py-0.5 text-xs font-medium ${
            r.entry.status === 'candidate'
              ? 'border-[#b9d9d7] bg-[#e2f2f1] text-[#0d5c59]'
              : r.entry.status === 'review'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-[#dce2e8] bg-white text-[#4b6086]'
          }`}>
            {r.entry.status === 'excluded' ? '참가 경로 제외' : r.entry.status === 'review' ? '참가 검토 필요' : '참가 후보'}
          </span>
        </div>
        <p className="text-[#17365d]">{r.entry.reason}</p>
        <p className="text-xs text-[#4b6086]">
          순위 기준 등기일 {r.priorityDate || '미입력'} · 접수번호 {r.receipt || '미입력'}
          {maximum && <> · 피담보채권 확정일 {r.fixedDate ? r.fixedDate + ' · ' + r.fixedReason : '확인 필요'}</>}
        </p>
        <dl className="grid grid-cols-1 gap-2.5 min-[400px]:grid-cols-2 lg:grid-cols-4">
          {Object.entries({
            '입력 채권 합계': r.actual,
            '담보 범위 내 채권액 (최고액 적용 전)': r.collateral,
            '신청 범위 반영액': r.recognized,
            '담보 우선변제 한도 적용액': r.secured,
            ...(maximum
              ? { '확정 후 제외 원금': r.after, '최고액 초과분': r.excess, '청구 범위 내 초과분': r.claimedExcess }
              : {}),
          }).map(([label, value]) => (
            <div key={label} className="rounded-[3px] border border-[#dce2e8] bg-white px-2.5 py-1.5">
              <dt className="text-xs text-[#4b6086]">{label}</dt>
              <dd className="mt-0.5 font-semibold text-[#17365d] tabular-nums">{money(value)}</dd>
            </div>
          ))}
        </dl>
        {r.issues.length > 0 && (
          <ul className="list-disc space-y-1 rounded-[3px] border border-amber-200 bg-amber-50 py-2 pl-6 pr-3 text-xs text-amber-950">
            {r.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}
      </section>}
    </div>
  );
}
