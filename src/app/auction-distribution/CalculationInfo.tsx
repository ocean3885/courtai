import { claimKinds, type ClaimKindV2 } from '@/lib/auction-distribution-v2';
import type { ClaimRow as Row } from '@/lib/auction/claims';
import type { TaxRule } from '@/lib/tax-review';
import { formatWon as won } from '@/lib/auction-distribution';

import { guides } from '@/lib/auction/guides';
import { baseline, catalogLabel } from '@/lib/auction/standards';
import { ruleVersion } from '@/lib/auction/rules';

export function CalculationInfo({
  kind,
  row,
  id,
  items,
  expanded,
}: {
  expanded?: boolean;
  kind: ClaimKindV2;
  row?: Row;
  id?: string;
  items?: TaxRule[];
}) {
  const g = guides[kind];
  return (
    <details
      open={expanded}
      id={id}
      className="my-2 scroll-mt-40 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8]/70 px-3 py-2 text-[13px] leading-5 text-[#17365d]"
    >
      <summary className="cursor-pointer font-semibold text-[#17365d]">
        {claimKinds[kind]} · 계산 기준 {g ? 'v' + g.version : '자동 계산 미지원'}
      </summary>
      {g ? (
        <>
          <p className="my-1.5 text-xs text-[#4b6086]">
            {/^\d/.test(g.basis) && '배당 길라잡이 '}
            {g.basis}
          </p>
          <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[5.5rem_1fr]">
            {Object.entries({ '참가 요건': g.entry, '대상 금액': g.amount, '배당 순서': g.order, '확인 사항': g.check }).map(
              ([k, v]) => (
                <div className="contents" key={k}>
                  <dt className="font-semibold text-[#4b6086]">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ),
            )}
          </dl>
          {g.notes?.map((note) => (
            <p className="mt-2 text-xs leading-5 text-[#4b6086]" key={note}>
              {note}
            </p>
          ))}
          {!!items?.length && (
            <div className="mt-2 border-t border-[#dce2e8] pt-2">
              <p>
                당해세 가능 세목 ·{' '}
                {items
                  .filter((r) => r.property)
                  .map((r) => r.item)
                  .join(', ') || '없음'}
              </p>
              <p>
                비당해세 세목 ·{' '}
                {items
                  .filter((r) => !r.property)
                  .map((r) => r.item)
                  .join(', ') || '없음'}
              </p>
              <p className="text-xs text-[#4b6086]">
                당해세 가능 세목도 해당 매각 부동산에 부과된 금액만 당해세로 분류합니다.
              </p>
            </div>
          )}
        </>
      ) : (
        <p className="mt-1.5 text-[#4b6086]">입력과 저장만 지원합니다. 이 권리가 포함되면 전체 예상 배당표를 보류합니다.</p>
      )}
      {row && (
        <div className="mt-2 border-t border-[#dce2e8] pt-2">
          <strong className="text-[#0d5c59]">현재 입력에 적용한 판단</strong>
          {row.tax?.total !== undefined && row.tax.limit !== undefined && (
            <p>
              인정 대상 {won(row.tax.total)} · 청구 한도 {won(row.tax.limit)}
            </p>
          )}
          {row.tax?.rule && (
            <p>
              세목 기준 {row.tax.rule.revision} · {row.tax.item} ·{' '}
              {row.tax.rule.property ? '당해세 가능 세목' : '비당해세 세목'}
            </p>
          )}
          {row.parts.map((p, i) => (
            <p key={i}>
              {p.status === 'excluded'
                ? '제외'
                : p.status === 'review' || p.settlement === 'review'
                  ? '검토 필요'
                  : '참가 후보'}{' '}
              {p.rankDate} {p.amount !== undefined && won(p.amount)} · {p.reason}
            </p>
          ))}
        </div>
      )}
    </details>
  );
}
export function CalculationGuide({ rules, embedded = false }: { rules: TaxRule[]; embedded?: boolean }) {
  const body = (
    <>
      <p className={embedded ? 'leading-6 text-[#17365d]' : 'mt-2.5 leading-6 text-[#17365d]'}>
        {ruleVersion} · {catalogLabel(baseline)}. 채권별 버전은 계산 로직의 버전입니다. 법령 시행일과 구분하세요. 저장한
        사건도 열 때 현재 기준으로 다시 계산합니다. 배당재원은 매각대금과 기타 재원에서 집행비용을 뺀 금액입니다. 안분 시
        남은 원은 소수점 이하가 큰 순으로, 같으면 계산 목록 순으로 나눕니다.
      </p>
      <p className="my-2 text-xs text-[#4b6086]">
        세목 기준 출처 · 경매배당 기준표 ·{' '}
        {[...new Set(rules.map((r) => r.revision))].join(', ') || '적용 기준일을 확인하세요'}
      </p>
      {(Object.keys(claimKinds) as ClaimKindV2[]).map((k) => (
        <CalculationInfo key={k} kind={k} items={rules.filter((r) => r.kind === k)} />
      ))}
    </>
  );

  if (embedded) {
    return <div className="space-y-2 text-[13px]">{body}</div>;
  }

  return (
    <details className="mt-3 rounded-[4px] border border-[#dce2e8] bg-white p-3.5 text-[13px]">
      <summary className="cursor-pointer font-semibold text-[#17365d]">채권별 계산 기준과 적용 범위 보기</summary>
      {body}
    </details>
  );
}
