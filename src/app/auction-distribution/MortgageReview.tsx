import { participation } from '@/lib/auction/participation';
import { derivativeKindLabel, linkedDerivatives, type DerivativeKind } from '@/lib/auction/derivative';
import type { AuctionCaseV2, AuctionClaimV2, Fact } from '@/lib/auction-distribution-v2';
import { visibleMortgageFields, mortgageValue } from '@/lib/mortgage-fields';
import type { ClaimRow } from '@/lib/auction/claims';
import { FactField, Field, secondaryButton, won } from './IntakeFields';

function money(value?: bigint) {
  return value === undefined ? '산정 대기' : won(value);
}

function derivativeSummary(claim: AuctionClaimV2) {
  const subType = claim.facts.subType?.value as DerivativeKind | '' | undefined;
  const label = subType ? derivativeKindLabel(subType) : '질권·대위 유형 미선택';
  const raw =
    subType === 'pledge'
      ? claim.facts.securedAmount?.value
      : claim.facts.subrogatedAmount?.value;
  const amountText = raw && /^\d{1,15}$/.test(raw) && BigInt(raw) > 0n
    ? won(BigInt(raw))
    : subType === 'fullSubrogation'
      ? '전액 승계'
      : '금액 미입력';
  return { label, amountText };
}

const coreKeys = [
  'registrationDate',
  'maximumAmount',
  'registeredPrincipal',
  'interestRegistered',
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
  onAddDerivative,
  onJumpToClaim,
}: {
  data: AuctionCaseV2;
  claim: AuctionClaimV2;
  preparedClaim?: AuctionClaimV2;
  assessment?: ClaimRow['mortgage'];
  update: (key: string, patch: Partial<Fact>) => void;
  updateClaim?: (patch: Partial<AuctionClaimV2>) => void;
  onAddDerivative?: (subType: DerivativeKind) => void;
  onJumpToClaim?: (creditorId: string, claimIndex: number) => void;
}) {
  const reviewClaim = preparedClaim ?? claim;
  const entry = participation(data, reviewClaim);
  const ordinary = mortgageValue(reviewClaim, 'mortgageType') === 'ordinary';
  const maximum = mortgageValue(reviewClaim, 'mortgageType') === 'maximum';
  const isOwnAuction = mortgageValue(reviewClaim, 'ownAuction') === 'yes';
  const sharedPool = (claim.poolLinks?.length ?? 0) > 1;
  const regDate = sharedPool
    ? (claim.poolLinks ?? []).map(link => link.registrationDate ?? '').sort().at(-1) ?? ''
    : mortgageValue(reviewClaim, 'registrationDate');
  const owner = data.creditors.find((c) =>
    c.claims.some((q) => q === reviewClaim || q === claim || q.id === claim.id),
  );
  const sameCreditorMortgageCount = owner ? owner.claims.filter((q) => q.kind === 'mortgage').length : 0;
  const hasSameDayOtherClaim = Boolean(
    regDate &&
      data.creditors.some((c) =>
        c.claims.some(
          (other) =>
            other !== reviewClaim &&
            other !== claim &&
            ['jeonse', 'mortgage', 'securityRegistration', 'provisional'].includes(other.kind) &&
            other.facts.registrationDate?.value === regDate,
        ),
      ),
  );
  const hasSameDayConflict = Boolean(
    regDate && ((data.firstRegistrationDate === regDate && !isOwnAuction) || hasSameDayOtherClaim),
  );
  const fields = visibleMortgageFields(reviewClaim, data.firstRegistrationDate, r?.excess, hasSameDayConflict)
    .filter(field => !sharedPool || !['registrationDate', 'registrationReceipt'].includes(field.key));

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
  const linked = owner ? linkedDerivatives(data, owner.id, claim.id) : [];
  const showDerivativeBlock = Boolean(claim.facts.partialTransfer?.value === 'yes' || linked.length > 0);

  return (
    <div className="space-y-3">
      {sameCreditorMortgageCount > 1 && (
        <p className="rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1]/50 px-3 py-2 text-xs leading-5 text-[#17365d]">
          같은 채권자의 담보권이 {sameCreditorMortgageCount}건 등록되어 있습니다. 설정등기일·접수번호가 다른 각 등기는 개별 열로 배당되므로 피담보원금이 중복되지 않게 나누어 입력하세요. 원금이 같은 별개 대출은 상단 ‘채권 식별번호’로 구분할 수 있습니다.
        </p>
      )}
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

      {/* 4-1. 연결된 질권 · 대위변제(이전) 부기등기 연동 */}
      {showDerivativeBlock && (
        <section className="space-y-2 rounded-[4px] border border-[#b9d9d7] bg-[#f4fbfa] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="flex items-center gap-1.5 text-[13px] font-bold text-[#0d5c59]">
              <span aria-hidden="true" className="text-[#137975]">▪</span>
              연결된 질권 · 대위변제(이전)
            </h5>
            {linked.length > 0 && (
              <span className="rounded-[3px] border border-[#b9d9d7] bg-white px-2 py-0.5 text-xs font-medium text-[#0d5c59]">
                연결 {linked.length}건
              </span>
            )}
          </div>
          {linked.length > 0 ? (
            <div className="space-y-1.5">
              {linked.map(({ creditor, claim: derivClaim }) => {
                const claimIndex = Math.max(0, creditor.claims.indexOf(derivClaim));
                const { label, amountText } = derivativeSummary(derivClaim);
                return (
                  <div
                    key={creditor.id + ':' + derivClaim.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-[#dce2e8] bg-white px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="mr-1.5 inline-block rounded-[2px] border border-[#b9d9d7] bg-[#e2f2f1] px-1.5 py-0.5 font-semibold text-[#0d5c59]">
                        {label}
                      </span>
                      <strong className="text-[#17365d]">{creditor.name.trim() || '이름 미입력'}</strong>
                      <span className="ml-1.5 text-[#4b6086]">· {amountText}</span>
                    </div>
                    {onJumpToClaim && (
                      <button
                        type="button"
                        className={secondaryButton + ' min-h-0! py-1! text-xs!'}
                        onClick={() => onJumpToClaim(creditor.id, claimIndex)}
                      >
                        편집 이동 →
                      </button>
                    )}
                  </div>
                );
              })}
              <p className="text-xs leading-5 text-[#4b6086]">
                {linked.length > 1
                  ? '동일 담보권에 복수의 질권·대위권이 연결되어 있어 개별 검토 대상입니다.'
                  : '질권은 질권자 우선 수령, 일부대위는 원 채권자 우선 충당, 전부대위는 대위변제자 전액 승계로 계산합니다.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs leading-5 text-[#17365d]">
                일부 이전 또는 질권 부기등기가 &apos;예&apos;로 선택되어 있습니다. 성격에 맞는 권리를 바로 추가해 연결하세요.
              </p>
              {onAddDerivative && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    className={secondaryButton}
                    onClick={() => onAddDerivative('pledge')}
                  >
                    + 질권자 추가
                  </button>
                  <button
                    type="button"
                    className={secondaryButton}
                    onClick={() => onAddDerivative('partialSubrogation')}
                  >
                    + 일부대위 추가
                  </button>
                  <button
                    type="button"
                    className={secondaryButton}
                    onClick={() => onAddDerivative('fullSubrogation')}
                  >
                    + 전부대위 추가
                  </button>
                </div>
              )}
              <p className="text-xs leading-5 text-[#4b6086]">
                질권(권리질권 · 질권자 우선 수령)과 대위변제(근저당권 이전 · 일부대위는 채권자 우선, 전부대위는 전액 승계)는 배당 순서가 다릅니다.
              </p>
            </div>
          )}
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
        <p className="font-medium text-[#17365d]">입력 채권 합계 {money(r.actual)}</p>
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
