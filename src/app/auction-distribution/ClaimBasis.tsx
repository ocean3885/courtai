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
  const incoming = draft?.rows.find((part) => part.beneficiaryKey && part.beneficiaryKey === review?.key);
  const issue = invalid ? '금액 입력을 확인하세요.' : review?.issues[0] || (!review && result.issues[0]);
  const blocker =
    !draft &&
    !issue &&
    !review?.excluded &&
    (result.issues[0] || (result.reviews.some((r) => r.issues.length) && '다른 권리의 확인 사항이 남아 있습니다.'));
  return (
    <section
      aria-label="선택한 권리의 계산 결과"
      className="rounded border border-[#b9d9d7] bg-[#f1f9f8] px-3 py-2 text-xs leading-5 text-[#17365d]"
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
            {incoming?.substitute && <span>대신 변제 수령분 별도 {formatWon(incoming.substitute)}</span>}
            {rows?.some((p) => p.settlement === 'deposit' || p.substitute || p.agency || p.recipient) && (
              <span>공탁·수령인 구분은 배당표에서 확인하세요.</span>
            )}
          </>
        )}
      </div>
      {expanded && (
        <>
          <p className="mt-2 font-medium">
            {result.standard} · 적용 기준일 {date || '미입력'}
          </p>
          {!invalid && review && !review.issues.length && (
            <ul className="list-disc pl-4">
              {review.reasons.map((reason, i) => (
                <li key={i}>{reason}</li>
              ))}
              {rows?.map((p, i) => (
                <li key={'part' + i}>
                  {p.priority}순위 · {p.label} {p.date} · 채권액 {formatWon(p.claim)} · 배당액 {formatWon(p.paid)}
                  {p.settlement === 'deposit' && ' · 공탁'}
                  {p.substitute && ' · ' + p.beneficiary + '에게 대신 변제 ' + formatWon(p.substitute)}
                </li>
              ))}
            </ul>
          )}
          {children}
        </>
      )}
    </section>
  );
}
