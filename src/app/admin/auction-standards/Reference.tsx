import { formatWon } from '@/lib/auction-distribution';
import { practice } from '@/lib/auction/examples';
import { exampleNames, lessonNumber, lessonOrder } from '@/lib/auction/rules';
import { reviewDistribution } from '@/lib/auction/review';
import { expectedPayments } from '@/lib/auction/verification';
import {
  active,
  baseline,
  categories,
  entryId,
  firstDate,
  keyLabel,
  previousDay,
  type Entry,
} from '@/lib/auction/standards';
import { substitutionFrom } from '@/lib/auction/standards/tax';

function value(e: Entry) {
  if (e.kind === 'region') return '주택 ' + e.housing + '지역 · 상가 ' + e.commercial + '지역';
  if (e.kind === 'nationalTax' || e.kind === 'localTax')
    return e.classification === 'candidate' ? '당해세 후보' : '일반조세';
  return [e.threshold, e.limit, e.scope]
    .filter(Boolean)
    .map((v) => formatWon(BigInt(v)))
    .join(' / ');
}

export function Revisions() {
  const rows = baseline.entries.filter((e) => e.since !== firstDate);
  const dates = [...new Set([...rows.map((e) => e.since), ...Object.values(substitutionFrom)])].sort().reverse();
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold text-[#17365d]">시행일별 적용 기준과 변경 내역</h2>
      <p className="text-xs text-slate-600">
        금액은 소액 상한 / 최우선변제 한도 / 상가 적용 상한 순입니다. 최초 수록일 이전의 기준은 별도 확인이 필요합니다.
      </p>
      {dates.map((date) => (
        <details key={date} className="rounded border border-slate-200 px-3 py-2">
          <summary className="cursor-pointer font-medium">
            {date} · {Array.from(new Set(rows.filter((e) => e.since === date).map((e) => categories[e.kind]))).join(' · ')}
            {Object.entries(substitutionFrom)
              .filter(([, from]) => from === date)
              .map(([k]) => (
                <span key={k}>
                  {k === 'nationalTax' ? '국세' : '지방세'} · 주택보증금 대신 변제 검토 시작 (매각허가결정일 기준)
                </span>
              ))}
          </summary>
          {rows
            .filter((e) => e.since === date)
            .map((e) => {
              const before = baseline.entries.find(
                (r) => r.kind === e.kind && r.key === e.key && active(r, previousDay(date)),
              );
              return (
                <p key={entryId(e)} className="mt-2 text-xs leading-5">
                  {categories[e.kind]} · {keyLabel(e)} · {before ? value(before) + ' → ' : '최초 수록 · '}
                  {value(e)}
                </p>
              );
            })}
        </details>
      ))}
    </section>
  );
}

export function Verification() {
  const checks = lessonOrder.map(id => {
    const expected = expectedPayments.find(([key]) => key === id)?.[1] ?? [];
    const { draft, issues, reviews } = reviewDistribution(practice(id));
    const matches = id === 120 ? !draft && issues.some(issue => issue.includes('접수번호')) :
      draft?.rows.length === expected.length && draft.rows.every((r, i) => r.paid === BigInt(expected[i]));
    return { id, expected, draft, matches, issues: [...issues, ...reviews.flatMap((r) => r.issues)] };
  });
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold text-[#17365d]">
        연습 사례 · 예상 결과 일치 {checks.filter((c) => c.matches).length}/{checks.length}건
      </h2>
      <p className="text-xs text-slate-600">
        가정값이 포함된 연습 입력을 현재 기준으로 계산해 배당표 각 행의 기대액과 대조합니다. 실제 수령액과 법령의 유효성은
        별도 확인이 필요합니다.
      </p>
      {checks.map(({ id, expected, draft, matches, issues }) => (
        <details key={id} className="rounded border border-slate-200 px-3 py-2">
          <summary className="cursor-pointer font-medium">
            사례 {lessonNumber(id)} · {exampleNames[id]}{' '}
            <span className={matches ? 'text-teal-800' : 'text-red-700'}>{matches ? '일치' : '확인 필요'}</span>
          </summary>
          {id === 120 && <p>예상 결과 · 등기 접수번호 확인 전까지 산정 보류</p>}
          {id === 3 && (
            <p className="mt-2">주택가액과 배당 가능액을 모두 5,000만원으로 가정해 한도 2,500만원을 적용합니다.</p>
          )}
          {issues.map((issue, i) => (
            <p key={i}>{issue}</p>
          ))}
          {Array.from({ length: Math.max(expected.length, draft?.rows.length ?? 0) }, (_, i) => {
            const row = draft?.rows[i];
            return (
              <p key={i} className="mt-2 text-xs">
                {row ? row.name + ' · ' + row.label : '배당표 행 없음'} · 기대액{' '}
                {expected[i] === undefined ? '없음' : formatWon(BigInt(expected[i]))} · 계산액{' '}
                {row ? formatWon(row.paid) : '없음'}
              </p>
            );
          })}
        </details>
      ))}
    </section>
  );
}
