import type { AuctionCaseV2, AuctionClaimV2, Fact } from '@/lib/auction-distribution-v2';
import { visibleMortgageFields, mortgageValue } from '@/lib/mortgage-fields';
import { reviewMortgage } from '@/lib/mortgage-review';
import { FactField, Field, won } from './IntakeFields';

function money(value?: bigint) {
  return value === undefined ? '산정 대기' : won(value);
}

const essentialKeys = [
  'mortgageType',
  'registrationDate',
  'registrationReceipt',
  'maximumAmount',
  'registeredPrincipal',
  'securedPrincipal',
  'contractInterest',
  'delayInterest',
  'annualDelay',
  'extinguished', 'ownAuction', 'statementFiled', 'partialTransfer', 'scope', 'requestedPrincipal', 'demandFiled',
] as const;

export default function MortgageReview({
  data,
  claim,
  preparedClaim,
  update,
  updateClaim,
}: {
  data: AuctionCaseV2;
  claim: AuctionClaimV2;
  preparedClaim?: AuctionClaimV2;
  update: (key: string, patch: Partial<Fact>) => void;
  updateClaim?: (patch: Partial<AuctionClaimV2>) => void;
}) {
  const reviewClaim = preparedClaim ?? claim;
  const r = reviewMortgage(data, reviewClaim);
  const maximum = mortgageValue(reviewClaim, 'mortgageType') === 'maximum';
  const fields = visibleMortgageFields(reviewClaim, data.firstRegistrationDate, r.excess);

  const essentialFields = essentialKeys
    .map((key) => fields.find((f) => f.key === key))
    .filter((f): f is NonNullable<typeof f> => !!f);

  const exceptionFields = fields.filter(
    (f) =>
      !(essentialKeys as readonly string[]).includes(f.key),
  );

  const isOwnAuction = mortgageValue(reviewClaim, 'ownAuction') === 'yes';
  const hasExceptionData = !!(
    isOwnAuction ||
    claim.auctionApplicationDate ||
    claim.demandDate ||
    Number(claim.facts.penalty?.value || 0) > 0 ||
    claim.facts.claimFixedDate?.value ||
    (r.excess && r.excess > 0n)
  );

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {essentialFields.map((definition) => {
          const factValue = claim.facts[definition.key];
          return (
            <FactField
              key={definition.key}
              definition={definition}
              fact={factValue}
              onChange={(patch) => update(definition.key, patch)}
            />
          );
        })}
        {updateClaim && (claim.facts.statementFiled?.value === 'yes' || claim.laterStatementAmount) &&
          <Field label="채권계산서 금액 (선택)" type="money" value={claim.laterStatementAmount}
            onChange={(laterStatementAmount) => updateClaim({laterStatementAmount})} />}
        {updateClaim && <Field label="이자 산정 기준일" type="date" value={claim.amountAsOf}
          onChange={(amountAsOf) => updateClaim({amountAsOf})} />}
        {updateClaim && (claim.facts.statementFiled?.value === 'yes' || claim.laterStatementDate) &&
          <Field label="채권계산서 제출일" type="date" value={claim.laterStatementDate}
            onChange={(laterStatementDate) => updateClaim({laterStatementDate})} />}
        {updateClaim && isOwnAuction && claim.facts.scope?.value === 'fixed' &&
          <Field label="최초 신청액" type="money" value={claim.initialRequestedAmount}
            onChange={(initialRequestedAmount) => updateClaim({initialRequestedAmount})} />}
      </div>

      {(exceptionFields.length > 0 || updateClaim) && (
        <details
          open={hasExceptionData}
          className="rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] p-2.5"
        >
          <summary className="cursor-pointer text-[13px] font-medium text-[#4b6086]">
            경매신청·후행등기·위약금·최고액 초과분 (예외 설정)
          </summary>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {updateClaim && isOwnAuction && (
              <Field
                label="경매신청일"
                type="date"
                value={claim.auctionApplicationDate}
                onChange={(value) => updateClaim({ auctionApplicationDate: value })}
              />
            )}
            {updateClaim && !isOwnAuction && (
              <Field
                label="후행 등기 배당요구일"
                type="date"
                value={claim.demandDate}
                onChange={(value) => updateClaim({ demandDate: value })}
              />
            )}
            {exceptionFields.map((definition) => (
              <FactField
                key={definition.key}
                definition={definition}
                fact={claim.facts[definition.key]}
                onChange={(patch) => update(definition.key, patch)}
              />
            ))}
          </div>
        </details>
      )}
      <section className="space-y-2.5 rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] p-3 text-[13px]">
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
        <dl className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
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
        <div className="rounded-[3px] border border-[#b9d9d7] bg-[#e2f2f1]/70 px-3 py-2 text-[#0d5c59]" aria-live="polite">
          우선변제 후보액 <strong className="text-sm font-bold">{r.entry.status === 'candidate' ? money(r.candidate) : '보류'}</strong>
          <p className="mt-0.5 text-xs text-[#17365d]">입력값 기준 추정치입니다. 타 권리와의 순위 및 실제 배당재원은 반영 전입니다.</p>
        </div>
        {r.issues.length > 0 && (
          <ul className="list-disc space-y-1 rounded-[3px] border border-amber-200 bg-amber-50 py-2 pl-6 pr-3 text-xs text-amber-950">
            {r.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}
        <details>
          <summary className="cursor-pointer text-xs font-semibold text-[#4b6086]">산정 방법과 근거</summary>
          <div className="mt-2 space-y-1.5 text-xs leading-5 text-[#4b6086]">
            <p>
              민사집행법 제88조·제148조·제268조에 따라 등기와 신청·요구 시점을 비교합니다. 종기 내 제출 자료의 적법성은 별도
              확인하세요.
            </p>
            {maximum ? (
              <>
                <p>
                  원금에서 확정 후 추가 대출 잔액을 빼고 약정이자·지연손해금·위약금을 더합니다. 직접 신청 시 신청일, 타인
                  신청 시 매각대금 완납일을 기준으로 별도 확정사유를 검토합니다. 대법원 87다카545, 99다26085.
                </p>
                <p>
                  신청 범위 반영액과 채권최고액 중 적은 금액을 적용합니다. 최고액 초과분은 신청 제한 전 담보채권액에서
                  산출하며 자동 합산하지 않습니다. 대법원 2001다47986, 92다1896, 97다28216.
                </p>
              </>
            ) : (
              <p>
                민법 제360조에 따라 등기 원금 범위와 지연배상 1년분 제한을 반영합니다. 위약금과 이자의 담보 범위는 입력한
                인정액을 사용합니다.
              </p>
            )}
            <p>
              일부 청구 시 신청 원금과 명시된 부대채권에 한정합니다. 특정 총액은 최초 신청액으로 제한합니다. 대법원
              92다50270, 2007다14933. 교재 Ⅱ-1, Ⅱ-4 참고.
            </p>
          </div>
        </details>
      </section>
    </div>
  );
}
