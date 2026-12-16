import { claimKinds, type ClaimKindV2 } from '@/lib/auction-distribution-v2';
import type { analyzeDistribution } from '@/lib/distribution-analysis';
import type { TaxRule } from '@/lib/tax-review';
import { won } from './IntakeFields';

type Guide = { version: string; basis: string; entry: string; amount: string; order: string; check: string };
const tax = {
  version: '5.1',
  entry:
    '개시결정 등기 전 압류에 포함된 세액 또는 종기 내 교부청구한 세액을 확인합니다. 압류 후 새로 발생한 세액은 별도 청구가 필요합니다.',
  amount: '본세와 청구 범위에 포함한 가산금의 합계에 해당 건의 청구액 한도를 적용합니다. 세목과 법정기일별로 나눕니다.',
  order:
    '당해세를 구분하고 비당해세는 법정기일과 담보권·임차권 순위일을 비교합니다. 같은 날은 조세가 앞섭니다. 최초 압류는 같은 분류의 조세 몫에서만 조정합니다. 주택 특례 적용 시 확정일자보다 법정기일이 늦은 당해세 배당액에서 미배당 보증금까지 대신 변제합니다.',
  check:
    '법정기일과 특례 적용 여부는 직접 확인합니다. 납세담보, 전 소유자 체납액 한도, 복합 안분·흡수와 특례 경합은 별도 검토합니다.',
};
const guides: Partial<Record<ClaimKindV2, Guide>> = {
  general: {
    version: '1.1',
    basis: '7~10쪽 · 민사집행법 제88조·제148조',
    entry: '집행권원과 배당요구 또는 경매신청의 시기·청구 범위를 확인합니다.',
    amount:
      '원금에 인정 이자와 비용을 더합니다. 자동 이자는 원금 × 연이율 × 양 끝 날짜를 포함한 일수 ÷ 365로 계산해 원 미만을 버립니다.',
    order: '우선권 배당 후 남은 금액을 일반채권액 비율로 나눕니다.',
    check: '중간 변제·이율 변경은 직접 산정합니다. 일부 청구는 종기 내 확장 여부를 확인합니다.',
  },
  provisional: {
    version: '2.1',
    basis: '8~10쪽 · 민사집행법 제148조·제160조',
    entry: '첫 경매개시결정 등기 전 가압류 또는 종기 내 배당요구를 확인합니다.',
    amount: '가압류 청구액 한도를 적용하고 종기 내 동일 채권의 집행권원이 제출된 경우 초과분을 따로 검토합니다.',
    order: '선행 가압류의 안분액은 후행 담보권이 흡수하지 않습니다. 지급 증빙이 부족하면 공탁 후보입니다.',
    check: '본압류 이전, 권리 변동, 같은 날 접수번호를 확인합니다.',
  },
  mortgage: {
    version: '2.1',
    basis: '10~16쪽 · 민법 제357조·제360조',
    entry: '설정등기와 경매신청·배당요구, 매각으로 소멸하는지 확인합니다.',
    amount:
      '담보 범위와 신청 범위를 대조합니다. 근저당권은 채권최고액으로 제한하고 초과분은 별도 참가 근거나 잉여금 충당 요건을 검토합니다.',
    order: '설정등기일과 접수번호를 비교합니다. 선행 가압류가 있으면 안분 후 후순위 몫에서 부족액을 흡수합니다.',
    check: '일부 이전·질권, 확정일과 추가 대출, 일반 저당권의 지연손해금 범위를 확인합니다.',
  },
  housingTenant: {
    version: '2.1',
    basis: '17~24쪽 · 주택임대차보호법 제3조의2·제8조, 시행령 제10·11조',
    entry: '인도·전입, 유지 여부와 배당요구 또는 임차권등기를 확인합니다.',
    amount: '지역·기준일별 소액 요건과 주택가액 한도를 적용합니다. 보증금에서 최우선 대상액을 뺀 잔액만 별도로 산정합니다.',
    order:
      '소액 최우선분은 최우선 임금과 동순위입니다. 잔액은 대항력 발생일과 확정일자 중 늦은 날 또는 임차권등기 기준으로 비교합니다.',
    check: '담보권별 한도가 다르거나 가정 합산액의 귀속이 불명확하면 보류합니다. 임차인 검토에서 적용 판본을 확인하세요.',
  },
  wage: {
    version: '4.1',
    basis: '25~28쪽 · 근로기준법 제38조, 근로자퇴직급여 보장법 제12조',
    entry: '사용자 소유 재산, 근로관계 소명, 종기 내 요구 또는 선행 임금 가압류를 확인합니다.',
    amount: '증빙상 최종 3개월 임금·3년 퇴직급여·재해보상금을 합산합니다. 일반 근로관계채권과 지연손해금은 분리합니다.',
    order:
      '최우선분은 소액임차인과 안분합니다. 공단 대지급 시 해당 근로자 잔액을 먼저 충당합니다. 기타 근로채권은 담보권 다음, 적법한 지연손해금은 일반 안분입니다.',
    check: '월별 급여 기록에서 보호액을 자동 추정하지 않습니다. 공단을 중복 등록하지 마세요.',
  },
  nationalTax: { ...tax, basis: '28~34·39~41쪽 · 국세기본법 제35·36조, 대법원 2005두9088' },
  localTax: {
    ...tax,
    version: '5.2',
    check:
      '부동산 경매에서 지역자원시설세는 소방분, 지방교육세는 재산세분만 당해세 후보입니다. 매각 물건에 부과된 금액을 확인하세요. ' +
      tax.check,
    basis: '28~34·39~41쪽 · 지방세기본법 제71·73조, 대법원 2005두9088',
  },
};
type Row = ReturnType<typeof analyzeDistribution>['rows'][number];
export function CalculationInfo({ kind, row, id, items }: { kind: ClaimKindV2; row?: Row; id?: string; items?: TaxRule[] }) {
  const g = guides[kind];
  return (
    <details id={id} className="scroll-mt-48 my-2 rounded-lg border border-blue-100 bg-blue-50/50 p-3 text-sm leading-6">
      <summary className="cursor-pointer font-semibold text-blue-900">
        {claimKinds[kind]} · 계산 기준 {g ? 'v' + g.version : '자동 계산 미지원'}
      </summary>
      {g ? (
        <>
          <p className="my-2 text-xs text-slate-600">경매계장을 위한 배당 길라잡이 {g.basis}</p>
          <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[6rem_1fr]">
            {Object.entries({ '참가 요건': g.entry, '대상 금액': g.amount, '배당 순서': g.order, '확인 사항': g.check }).map(
              ([k, v]) => (
                <div className="contents" key={k}>
                  <dt className="font-semibold">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ),
            )}
          </dl>
          {!!items?.length && (
            <div className="mt-2 border-t border-blue-100 pt-2">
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
              <p>당해세 가능 세목도 해당 매각 부동산에 부과된 금액만 당해세로 분류합니다.</p>
            </div>
          )}
        </>
      ) : (
        <p>입력과 저장만 지원합니다. 이 권리가 포함되면 전체 예상 배당표를 보류합니다.</p>
      )}
      {row && (
        <div className="mt-2 border-t border-blue-100 pt-2">
          <strong>현재 입력에 적용한 판단</strong>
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
export function CalculationGuide({ rules, db }: { rules: TaxRule[]; db: boolean }) {
  return (
    <details className="mt-3 rounded-xl border border-blue-200 bg-white p-4 text-sm">
      <summary className="cursor-pointer font-semibold text-blue-900">채권별 계산 기준과 적용 범위 보기</summary>
      <p className="mt-3 leading-6">
        현재 프로그램의 계산 버전입니다. 법령 시행일과 구분하세요. 저장한 사건도 열 때 현재 기준으로 다시 계산합니다.
        배당재원은 매각대금과 기타 재원에서 집행비용을 뺀 금액입니다. 안분 시 남은 원은 소수점 이하가 큰 순으로, 같으면 계산
        목록 순으로 나눕니다.
      </p>
      <p className="my-2 text-slate-600">
        세목 기준 출처 · {db ? '기준관리 DB' : '내장 매뉴얼 기준'} ·{' '}
        {[...new Set(rules.map((r) => r.revision))].join(', ') || '등록 없음'}
      </p>
      {(Object.keys(claimKinds) as ClaimKindV2[]).map((k) => (
        <CalculationInfo key={k} kind={k} items={rules.filter((r) => r.kind === k)} />
      ))}
    </details>
  );
}
