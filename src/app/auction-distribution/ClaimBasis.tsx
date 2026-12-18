import { agencyPayment } from '@/lib/auction/settle';
import type { ReactNode } from 'react';
import type { AuctionReview } from '@/lib/auction/review';
import { formatWon } from '@/lib/auction-distribution';

type Props = {
  result: AuctionReview;
  review?: AuctionReview['reviews'][number];
  date?: string;
  expanded: boolean;
  invalid: boolean;
  children?: ReactNode;
};

export function ClaimBasis({ result, review, date, expanded, invalid, children }: Props) {
  const draft = invalid ? undefined : result.draft;
  const rows = draft?.rows.filter((part) => part.claimKey === review?.key);
  const paid = rows?.reduce((sum, part) => sum + part.paid, 0n);
  const incoming = draft?.rows.reduce((sum, part) =>
    part.beneficiaryKey && part.beneficiaryKey === review?.key && part.settlement !== 'deposit'
      ? sum + (part.substitute ?? 0n) : sum, 0n) ?? 0n;
  const deductions = { '공탁': 0n, '대신 변제': 0n, '공단 지급': 0n, '대위자 지급': 0n };
  for (const part of rows ?? []) {
    if (part.settlement === 'deposit') {
      deductions['공탁'] += part.paid;
      continue;
    }
    const agency = agencyPayment(part);
    deductions['공단 지급'] += agency;
    deductions['대신 변제'] += part.substitute ?? 0n;
    if (part.recipient && part.recipient !== part.name) {
      deductions['대위자 지급'] += part.paid - agency - (part.substitute ?? 0n);
    }
  }
  const adjustments = Object.entries(deductions).filter(([, amount]) => amount > 0n);
  const received = paid === undefined ? undefined :
    adjustments.reduce((sum, [, amount]) => sum - amount, paid + incoming);
  const issue = invalid ? '금액 입력을 확인하세요.' : review?.issues[0] || (!review && result.issues[0]);
  const blocker =
    !draft &&
    !issue &&
    !review?.excluded &&
    (result.issues[0] || (result.reviews.some((r) => r.issues.length) && '다른 권리의 확인 사항이 남아 있습니다.'));
  return (
    <section
      aria-label="선택한 권리의 계산 결과"
      className="rounded border border-[#b9d9d7] bg-[#f1f9f8] px-3 py-2 text-[13px] leading-5 text-[#17365d]"
    >
      <div aria-live="polite" className="flex flex-wrap items-center gap-x-4">
        {issue || !review ? (
          <span className="text-amber-900">산정 보류 · {issue || '입력 자료를 확인하세요.'}</span>
        ) : review.excluded ? (
          <span>배당 제외 · {review.reasons[0]}</span>
        ) : (
          <>
            <span>
              인정 채권액 <strong>{formatWon(review.admitted)}</strong>
            </span>
            <strong className="text-[#0d5c59]">예상 배당액 {paid === undefined ? '보류' : formatWon(paid)}</strong>
            {blocker && <span className="text-amber-900">{blocker}</span>}
            {received !== undefined && (
              <strong className="text-[#0d5c59]">이 채권의 예상 총수령액 {formatWon(received)}</strong>
            )}
          </>
        )}
      </div>
      {expanded && (
        <>
          <div className="mt-2 border-t border-[#b9d9d7] pt-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <strong>{issue || !review ? '입력 확인' : '산정 내역'}</strong>
              <span className="text-xs text-[#4b6086]">적용 기준일 {date || '미입력'}</span>
            </div>
            {paid !== undefined && received !== undefined && (incoming > 0n || adjustments.length > 0) && (
              <p className="my-2 rounded bg-white px-3 py-2">
                배당액 {formatWon(paid)}
                {incoming > 0n && ` + 대신 변제 수령분 ${formatWon(incoming)}`}
                {adjustments.map(([label, amount]) => ` − ${label} ${formatWon(amount)}`)}
                <strong> = {formatWon(received)}</strong>
              </p>
            )}
            {!invalid && review && (
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {(review.issues.length ? review.issues.slice(1) : review.reasons.slice(review.excluded ? 1 : 0))
                  .map((reason, i) => <li key={i}>{reason}</li>)}
              </ul>
            )}
            {!review?.issues.length && rows?.map((p, i) => (
              <div key={i} className="mt-2 border-l-2 border-[#137975] pl-2">
                <p className="font-semibold">{p.priority}순위 · {p.label} {p.date && `· 순위일 ${p.date}`}</p>
                <p>
                  채권액 {formatWon(p.claim)} · <strong>배당액 {formatWon(p.paid)}</strong>
                  {p.settlement === 'deposit' && ' · 공탁'}
                </p>
                {p.initial !== undefined && p.initial !== p.paid && (
                  <p>최초 배정액 {formatWon(p.initial)} {p.paid > p.initial ? '+' : '−'} 조정액{' '}
                    {formatWon(p.paid > p.initial ? p.paid - p.initial : p.initial - p.paid)} = {formatWon(p.paid)}</p>
                )}
                {p.recipient && <p>수령인 {p.recipient}</p>}
                {agencyPayment(p) > 0n && <p>{p.agencyName} 지급분 {formatWon(agencyPayment(p))}</p>}
                {!!p.substitute && <p>{p.beneficiary}에게 대신 변제 {formatWon(p.substitute)}</p>}
              </div>
            ))}
          </div>
          {children}
        </>
      )}
    </section>
  );
}
