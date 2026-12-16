import type { AuctionCaseV2, AuctionClaimV2 } from '@/lib/auction-distribution-v2';
import { reviewTenant } from '@/lib/tenant-review';

export default function TenantReview({ data, claim }: { data: AuctionCaseV2; claim: AuctionClaimV2 }) {
  const r = reviewTenant(data, claim);
  return (
    <section className="mt-4 space-y-3 rounded-lg border border-teal-200 bg-teal-50 p-4 text-sm text-teal-950">
      <div className="flex flex-wrap justify-between gap-2">
        <strong>주택임차인 권리 검토</strong>
        <a href="#housing" className="underline">
          담보권별 예상액 보기 ↓
        </a>
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        {Object.entries({
          '인도·전입 완료일': r.completed,
          '대항력 발생 예상일': r.opposition,
          '우선변제 기준일': r.rankDate,
        }).map(([label, date]) => (
          <div key={label}>
            <dt className="text-xs text-teal-800">{label}</dt>
            <dd className="font-semibold">{date || '확인 필요'}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-1 rounded-lg bg-white p-3">
        {Object.entries({ '배당 참가': r.entry, '소액 최우선변제': r.small, '잔여 보증금 우선변제': r.residual }).map(
          ([key, d]) => (
            <p key={key}>
              <strong>{key}</strong> ·{' '}
              {d.status === 'candidate' ? '후보' : d.status === 'excluded' ? '해당 경로 제외' : '검토 필요'} — {d.reason}
            </p>
          ),
        )}
      </div>
      {r.notes.map((note) => (
        <p key={note} className="text-xs text-amber-900">
          {note}
        </p>
      ))}
      <details className="text-xs leading-5">
        <summary className="cursor-pointer">산정 근거 및 예외</summary>
        <p>
          주택임대차보호법 제3조·제3조의2·제3조의3·제8조 및 시행령 제10·11조. 인도와 전입을 모두 마친 다음 날 0시와 확정일자
          중 늦은 때를 비교합니다. 미리 확정일자를 받은 경우 다음 날 설정된 담보권보다 앞섭니다(대법원 98다50791).
        </p>
        <p>
          점유와 전입은 최종 배당요구 종기까지 유지했는지 입력하세요. 임차권등기로 종전 순위를 보전하는 경우에는 등기까지의
          유지 여부도 확인하세요. 증액·간접점유·법인 특례 등은 별도 검토가 필요합니다.
        </p>
      </details>
    </section>
  );
}
