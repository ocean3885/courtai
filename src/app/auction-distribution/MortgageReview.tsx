import type { AuctionCaseV2, AuctionClaimV2, Fact } from '@/lib/auction-distribution-v2';
import { visibleMortgageFields, mortgageValue } from '@/lib/mortgage-fields';
import { reviewMortgage } from '@/lib/mortgage-review';
import { FactField, won } from './IntakeFields';

function money(value?: bigint) {
  return value === undefined ? '산정 대기' : won(value);
}
export default function MortgageReview({
  data,
  claim,
  update,
}: {
  data: AuctionCaseV2;
  claim: AuctionClaimV2;
  update: (key: string, patch: Partial<Fact>) => void;
}) {
  const r = reviewMortgage(data, claim);
  const maximum = mortgageValue(claim, 'mortgageType') === 'maximum';
  const fields = visibleMortgageFields(claim, data.firstRegistrationDate, r.excess);
  const groups = [
    [
      '등기와 참가 요건',
      [
        'mortgageType',
        'registrationDate',
        'registrationReceipt',
        'openingReceipt',
        'extinguished',
        'ownAuction',
        'demandFiled',
        'statementFiled',
        'partialTransfer',
        'claimFixedDate',
        'fixedReason',
      ],
    ],
    ['경매신청서', ['scope', 'requestedPrincipal', 'applicationScope']],
    [
      '피담보채권과 청구 범위',
      [
        'maximumAmount',
        'registeredPrincipal',
        'securedPrincipal',
        'securedInterest',
        'contractInterest',
        'delayInterest',
        'annualDelay',
        'penalty',
        'requestedInterest',
        'requestedDelay',
        'penaltyClaimed',
      ],
    ],
    ['최고액 초과분', ['grantor', 'sameDebtor', 'thirdOwner', 'excessClaimed', 'competing', 'extraBasis', 'extraDemand']],
  ] as const;
  return (
    <div className="mt-5 space-y-5">
      <p className="text-sm leading-6 text-slate-600">
        이자와 손해금은 산정된 금액을 입력하세요. 금액이 없으면 0원을 입력합니다. 집행비용은 사건에서 한 번만 공제합니다.
        신청일과 최초 신청액은 아래 신청 내역에서 입력합니다.
      </p>
      {groups.map(([title, keys]) => {
        const items = fields.filter((f) => (keys as readonly string[]).includes(f.key));
        return (
          items.length > 0 && (
            <section key={title}>
              <h5 className="mb-2 font-semibold">{title}</h5>
              <div className="grid gap-3 lg:grid-cols-2">
                {items.map((definition) => (
                  <FactField
                    key={definition.key}
                    definition={definition}
                    fact={claim.facts[definition.key]}
                    onChange={(patch) => update(definition.key, patch)}
                  />
                ))}
              </div>
            </section>
          )
        );
      })}
      <section className="space-y-3 rounded-xl border border-blue-200 bg-white p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="font-bold">담보권 배당 검토</h5>
          <span className="rounded bg-slate-100 px-2 py-1">
            {r.entry.status === 'excluded' ? '참가 경로 제외' : r.entry.status === 'review' ? '참가 검토 필요' : '참가 후보'}
          </span>
        </div>
        <p>{r.entry.reason}</p>
        <p>
          순위 기준 등기일 {r.priorityDate || '미입력'} · 접수번호 {r.receipt || '미입력'}
        </p>
        {maximum && <p>피담보채권 확정일 {r.fixedDate ? r.fixedDate + ' · ' + r.fixedReason : '확인 필요'}</p>}
        <dl className="grid gap-3 sm:grid-cols-2">
          {Object.entries({
            '입력 채권 합계': r.actual,
            '담보 범위 내 채권액 (최고액 적용 전)': r.collateral,
            '신청 범위 반영액': r.recognized,
            '담보 우선변제 한도 적용액': r.secured,
            ...(maximum
              ? { '확정 후 제외 원금': r.after, '최고액 초과분': r.excess, '청구 범위 내 초과분': r.claimedExcess }
              : {}),
          }).map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-slate-600">{label}</dt>
              <dd className="font-semibold tabular-nums">{money(value)}</dd>
            </div>
          ))}
        </dl>
        <div className="rounded-lg bg-blue-50 p-3 text-blue-950" aria-live="polite">
          우선변제 후보액 <strong>{r.entry.status === 'candidate' ? money(r.candidate) : '보류'}</strong>
          <p className="mt-1 text-xs">입력값 기준 추정치입니다. 타 권리와의 순위 및 실제 배당재원은 반영 전입니다.</p>
        </div>
        {r.issues.length > 0 && (
          <ul className="list-disc space-y-1 rounded-lg bg-amber-50 py-3 pl-7 pr-3 text-amber-950">
            {r.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}
        <details>
          <summary className="cursor-pointer font-semibold">산정 방법과 근거</summary>
          <div className="mt-2 space-y-2 text-xs leading-5 text-slate-600">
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
