import { CalculationInfo } from './CalculationInfo';
import { buildDistributionStatement } from '@/lib/distribution-statement';
import type { analyzeDistribution } from '@/lib/distribution-analysis';
import { claimKinds } from '@/lib/auction-distribution-v2';
import { won } from './IntakeFields';

type Result = ReturnType<typeof analyzeDistribution>;
type Row = Result['rows'][number];
const labels = {
  tax: '비당해세',
  propertyTax: '당해세',
  wageTop: '최우선 임금·퇴직급여·재해보상금',
  wageOther: '일반 근로관계채권',
  wageDelay: '임금 지연손해금',
  ordinary: '일반채권',
  attachment: '가압류 한도 내',
  secured: '담보권 우선변제',
  excess: '최고액 초과분',
  small: '최우선변제',
  lease: '잔여 보증금',
  unsupported: '별도 검토',
};
const status = { candidate: '참가 후보', excluded: '경로 제외', review: '검토 필요' };
const settlement = { pay: '지급 후보', deposit: '공탁 후보', review: '지급 보류' };
const amount = (n?: bigint) => (n === undefined ? '산정 대기' : won(n));

export function WageCard({ row }: { row: Row }) {
  const w = row.wage;
  if (!w) return null;
  return (
    <section className="space-y-1.5 rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] p-3 text-[13px]">
      <strong className="text-[#17365d]">임금채권 자동 검토</strong>
      <p className="text-[#17365d]">
        최우선 {amount(w.top)} · 그 밖의 근로관계채권 {amount(w.other)} · 지연손해금 {amount(w.delay)}
      </p>
      {row.parts.map((p) => (
        <p key={p.kind} className={p.status === 'candidate' ? 'text-[#0d5c59]' : 'text-amber-900'}>
          {status[p.status]} · {p.reason}
        </p>
      ))}
      <p className="text-xs leading-5 text-[#4b6086]">
        근로기준법 제38조, 근로자퇴직급여 보장법 제12조, 대법원 99마5143·2008다13623·2014다208378. 증빙의 구분 금액을
        사용하며 월별 내역은 합산하지 않습니다. 공단 대지급금은 근로자별 최우선 몫에서 잔여 채권을 먼저 충당한 뒤 배분합니다.
      </p>
    </section>
  );
}
export function UnsecuredCard({ row }: { row: Row }) {
  const result = row.unsecured;
  if (!result) return null;
  return (
    <section className="space-y-2 rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] p-3 text-[13px]">
      <strong className="text-[#17365d]">{row.claim.kind === 'general' ? '일반채권' : '가압류'} 자동 검토</strong>
      <p className="text-xs leading-5 text-[#4b6086]">
        원금 {amount(result.principal)} + 이자 {amount(result.interest)} + 비용 {amount(result.costs)} ={' '}
        {amount(result.total)}
      </p>
      {row.parts.map((p, i) => (
        <div
          key={i}
          className={
            'rounded-[3px] border p-2.5 ' +
            (p.status === 'candidate'
              ? 'border-[#b9d9d7] bg-[#e2f2f1]/70 text-[#0d5c59]'
              : 'border-amber-200 bg-amber-50 text-amber-950')
          }
        >
          <strong>
            {labels[p.kind]} · {amount(p.amount)}
          </strong>{' '}
          — {status[p.status]}
          {p.status !== 'excluded' && ' · ' + settlement[p.settlement]}
          <p className="mt-1 text-xs leading-5 text-[#17365d]">{p.reason}</p>
        </div>
      ))}
      {!row.duplicate &&
        result.relations.map((link, i) => (
          <p key={i} className="text-xs text-[#17365d]">
            {link.name} · {link.relation}
          </p>
        ))}
      <details>
        <summary className="cursor-pointer text-xs font-medium text-[#4b6086]">계산 기준과 입력 방법</summary>
        <p className="mt-1.5 text-xs leading-5 text-[#4b6086]">
          민사집행법 제88조·제148조, 배당 길라잡이 Ⅰ·Ⅱ. 이자·비용·신청일은 아래 상세 내역에 입력하세요. 별도 비용은
          집행비용과 중복되지 않게 입력합니다. 미확인 사실을 포함한 예상치입니다.
        </p>
        <p className="text-xs leading-5 text-[#4b6086]">
          {row.claim.kind === 'general'
            ? '일부 청구 시 최초 신청액은 청구 총액 한도입니다. 후속 총액 중 종기 내 적법하게 요구한 증가분만 분리합니다. 이자 계산은 단일 연이율 기준입니다. 변제나 이율 변경이 있으면 직접 계산한 금액을 입력하세요.'
            : '가압류 한도와 동일 채권의 집행권원 초과분을 분리합니다. 종기 후 제출은 한도를 늘리지 않습니다. 지급 증빙이 확인되지 않은 채권은 공탁 후보입니다. 민사집행법 제160조, 대법원 2003다27696·86다카2570 참고.'}
        </p>
      </details>
    </section>
  );
}

export default function DistributionAnalysis({
  analysis,
  jump,
}: {
  analysis: Result;
  jump: (id: string, index: number) => void;
}) {
  const { rows, fund, total, pending } = analysis;
  return (
    <section id="analysis" className="scroll-mt-40 space-y-3 rounded-[4px] border border-[#dce2e8] bg-white p-3.5 text-[13px]">
      <h2 className="flex items-center gap-1.5 border-b border-[#4b6086] pb-1 text-sm font-bold text-[#17365d]">
        <span aria-hidden="true" className="text-[#137975]">▪</span>
        3. 배당재원과 채권 분석
      </h2>
      <div className="grid gap-2.5 sm:grid-cols-3">
        {Object.entries({
          '배당 가능 재원': amount(fund.available),
          '참가 후보액 합계': won(total),
          '검토 필요': pending + '건 / ' + rows.length + '건',
        }).map(([k, v]) => (
          <div key={k} className="rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-2">
            <p className="text-xs font-medium text-[#4b6086]">{k}</p>
            <strong className="mt-0.5 block text-base font-bold text-[#17365d] tabular-nums">{v}</strong>
          </div>
        ))}
      </div>
      <p className="text-[#17365d]">{fund.reason || '매각대금과 기타 재원 합계 ' + amount(fund.gross) + ' − 집행비용 ' + amount(fund.cost)}</p>
      <p className="text-xs leading-5 text-[#4b6086]">
        참가 후보액에는 공탁 후보가 포함됩니다. 검토 중인 금액과 제외된 금액은 더하지 않습니다. 순위별 배분 전 금액이며 실제
        배당액과 다를 수 있습니다.
      </p>
      <div id="distribution-statement" className="min-w-0 scroll-mt-40">
        <DistributionStatement analysis={analysis} jump={jump} />
      </div>
      {rows.some((r) => r.duplicate) && (
        <p role="alert" className="rounded-[4px] border border-amber-200 bg-amber-50 p-3 text-amber-950">
          중복 가능성이 있는 채권은 합계를 보류했습니다. 동일한 채권은 하나의 권리에 통합하고, 별개의 채권에는 서로 다른 채권
          식별번호를 입력하세요.
        </p>
      )}
      {rows.map((row) => (
        <article key={row.key} className="space-y-2 border-t border-[#dce2e8] pt-3">
          <button
            type="button"
            className="text-left font-semibold text-[#137975] underline"
            onClick={() => jump(row.creditorId, row.index)}
          >
            {row.name} · {claimKinds[row.claim.kind]} #{row.index + 1} 수정
          </button>
          <CalculationInfo id={'calculation-' + row.key} kind={row.claim.kind} row={row} />
          {row.parts.map((p, i) => (
            <div key={i} className="rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {labels[p.kind]} {p.rankDate}
                </span>
                <span className={p.status === 'candidate' ? 'text-[#0d5c59]' : 'text-amber-900'}>
                  {status[p.status]}
                  {p.status !== 'excluded' && ' · ' + settlement[p.settlement]}
                </span>
                <strong className="tabular-nums">{amount(p.amount)}</strong>
              </div>
              <p className="mt-1 text-xs leading-5 text-[#4b6086]">{p.reason}</p>
            </div>
          ))}
        </article>
      ))}
    </section>
  );
}

function DistributionStatement({ analysis, jump }: { analysis: Result; jump: (id: string, index: number) => void }) {
  const plan = buildDistributionStatement(analysis);
  if (!plan.ok)
    return (
      <div className="rounded-lg bg-amber-50 p-4 text-amber-950">
        <strong>예상 배당 계산 보류</strong>
        <ul className="mt-2 list-disc pl-5">
          {plan.errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      </div>
    );
  const numbers = new Map(analysis.rows.map((r) => [r.creditorId, 0]));
  let number = 0;
  for (const id of numbers.keys()) numbers.set(id, ++number);
  const title = (row: Row) => row.name + ' (' + numbers.get(row.creditorId) + '-' + (row.index + 1) + ')';
  const names = new Map(
    plan.creditors.flatMap((group) =>
      group.items.flatMap((c) =>
        c.parts.map((p) => [p.id, title(c.row) + ' · ' + labels[p.kind] + (c.row.tax ? ' ' + c.row.tax.item : '')] as const),
      ),
    ),
  );
  return (
    <section className="space-y-3 rounded-[4px] border border-[#dce2e8] bg-white p-3.5">
      <h3 className="flex items-center gap-1.5 border-b border-[#4b6086] pb-1 text-sm font-bold text-[#17365d]">
        <span aria-hidden="true" className="text-[#137975]">▪</span>
        채권자별 예상 배당표
      </h3>
      <dl className="grid gap-2.5 rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1]/60 p-3 text-[#17365d] sm:grid-cols-3">
        {Object.entries({ '예상 지급액': plan.payout, '예상 공탁액': plan.deposit, '소유자 잉여금': plan.surplus }).map(
          ([title, n]) => (
            <div key={title}>
              <dt className="text-xs font-medium text-[#4b6086]">{title}</dt>
              <dd className="text-base font-bold text-[#0d5c59] tabular-nums">{won(n)}</dd>
            </div>
          ),
        )}
      </dl>
      {plan.creditors.length === 0 ? (
        <p className="text-[#4b6086]">배당에 참가하는 채권이 없습니다. 아래에서 제외 사유를 확인하세요.</p>
      ) : (
        <>
          <p className="text-xs leading-5 text-[#4b6086]">
            괄호 안 숫자는 채권자 번호와 권리 번호입니다. 이름을 누르면 입력 내역으로 이동합니다. 원금·이자·비용은 한도 적용
            전 내역이며, 배당비율은 공탁을 포함한 배당액을 참가채권액으로 나눈 값입니다.
          </p>
          <div
            role="region"
            aria-label="예상 배당표 가로 스크롤"
            tabIndex={0}
            className="overflow-x-auto rounded-[4px] border border-[#dce2e8]"
          >
            <table className="ad-table whitespace-nowrap text-right tabular-nums">
              <caption className="sr-only">채권자별 예상 배당표 (원)</caption>
              <thead>
                <tr>
                  {[
                    '채권자 · 채권 종류',
                    '배당순위·방식',
                    '원금·보증금·본세',
                    '이자·지연손해금·가산금',
                    '비용',
                    '위약금',
                    '참가채권액',
                    '배당액',
                    '배당비율',
                    '미배당액',
                    '지급 구분',
                  ].map((name, i) => (
                    <th scope="col" key={name} className={i === 0 ? 'sticky left-0 z-10 text-left' : ''}>
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              {plan.creditors.map((group) => (
                <tbody key={group.id}>
                  {group.items.map((c) => (
                    <tr key={c.row.key}>
                      <th scope="row" className="sticky left-0 bg-white text-left">
                        <button
                          className="block max-w-44 whitespace-normal break-all text-left font-semibold text-[#137975] underline"
                          type="button"
                          onClick={() => jump(c.row.creditorId, c.row.index)}
                        >
                          {c.agencyName ? c.agencyName + ' · ' + title(c.row) + ' 대위' : title(c.row)}
                        </button>
                        <span className="text-xs font-normal text-[#4b6086]">
                          {c.row.claim.kind === 'mortgage'
                            ? c.row.claim.facts.mortgageType?.value === 'maximum'
                              ? '근저당권'
                              : '저당권'
                            : claimKinds[c.row.claim.kind]}{' '}
                          {c.row.tax?.item}
                        </span>
                        <button
                          type="button"
                          className="block text-xs font-medium text-[#137975] underline"
                          aria-controls={'calculation-' + c.row.key}
                          onClick={() => {
                            const info = document.getElementById('calculation-' + c.row.key) as HTMLDetailsElement | null;
                            if (info) {
                              info.open = true;
                              info.querySelector('summary')?.focus({ preventScroll: true });
                              info.scrollIntoView({ block: 'start' });
                            }
                          }}
                        >
                          계산 기준 보기
                        </button>
                        <span className="block text-xs text-[#0d5c59] lg:hidden">
                          {c.parts[0].settlement === 'deposit' ? '공탁' : '지급'} {won(c.paid)}
                        </span>
                      </th>
                      <td className="text-left text-xs leading-5">
                        {c.parts.map((p) => (
                          <div key={p.id}>
                            {p.method}
                            {plan.transfers
                              .filter((t) => t.reason && (t.from === p.id || t.to === p.id))
                              .map((t, i) => (
                                <span key={i} className="block text-[#0d5c59]">
                                  {t.reason} {t.to === p.id ? '+' : '−'}
                                  {won(t.amount)}
                                </span>
                              ))}
                            {p.date && <span className="block text-[#4b6086]">{p.date}</span>}
                          </div>
                        ))}
                      </td>
                      {[c.principal, c.interest, c.costs, c.penalty].map((n, i) => (
                        <td key={i}>{n === undefined ? '—' : won(n)}</td>
                      ))}
                      <ResultCells entry={c} />
                      <td>{c.parts[0].settlement === 'deposit' ? '공탁' : '지급'}</td>
                    </tr>
                  ))}
                  {group.items.length > 1 && (
                    <tr className="bg-[#f4f6f8] font-semibold">
                      <th scope="row" colSpan={6} className="text-left">
                        {group.items[0].agencyName || group.items[0].row.name} 소계
                      </th>
                      <ResultCells entry={group} />
                      <td>
                        지급 {won(group.payout)} · 공탁 {won(group.deposit)}
                      </td>
                    </tr>
                  )}
                </tbody>
              ))}
              <tfoot>
                <tr>
                  <th scope="row" colSpan={6} className="text-left">
                    합계 · {plan.creditors.length}명
                  </th>
                  <ResultCells entry={plan.total} />
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-xs leading-5 text-[#4b6086]">
            ‘—’는 미입력 또는 해당 없는 항목입니다. 미배당액은 참가채권액 기준이며 배당에서 제외된 금액은 포함하지 않습니다.
            안분 후 흡수하는 권리는 서로의 선후관계에 따라 배당액이 달라져 일괄 순위를 표시하지 않습니다.
          </p>
          <details className="rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] p-3">
            <summary className="cursor-pointer font-semibold text-[#17365d]">
              순위별 계산 근거 · 안분·흡수 및 조정 내역 {plan.transfers.length}건
            </summary>
            {plan.rows.map((r) => (
              <div key={r.id} className="mt-2.5 border-t border-[#dce2e8] pt-2.5 text-[13px] leading-5">
                <strong>
                  {names.get(r.id)} · {r.method}
                </strong>
                <p>
                  {r.date && (
                    <>
                      기준일 {r.date} {r.midnight ? '0시' : r.receipt ? '접수 ' + r.receipt + '호' : ''} ·{' '}
                    </>
                  )}
                  참가액 {won(r.amount)} · 미배당 {won(r.unpaid)}
                </p>
                <p>
                  {r.poolBudget === 0n ? (
                    '재원 소진'
                  ) : r.poolBudget === r.poolTotal ? (
                    '전액 배당'
                  ) : (
                    <>
                      배분 재원 {won(r.poolBudget)} × {won(r.amount)} ÷ 그룹 합계 {won(r.poolTotal)}
                    </>
                  )}{' '}
                  → 최초 배분 {won(r.initial)}
                </p>
                {plan.splits.has(r.id) && (
                  <p className="font-semibold text-[#0d5c59]">
                    근로자 잔여분 우선 {won(plan.splits.get(r.id)!.worker)} · {plan.splits.get(r.id)!.name} 대위{' '}
                    {won(plan.splits.get(r.id)!.agency)}
                  </p>
                )}
                <p>
                  최초 배분 {won(r.initial)} + 받은 금액 {won(r.received)} − 이전한 금액 {won(r.surrendered)} ={' '}
                  <strong>
                    {r.settlement === 'deposit' ? '공탁' : '지급'} {won(r.paid)}
                  </strong>
                </p>
              </div>
            ))}
            {plan.transfers.length > 0 && (
              <div className="mt-2.5 border-t border-[#dce2e8] pt-2.5">
                <strong>배당액 조정 내역</strong>
                {plan.transfers.map((t, i) => (
                  <p key={i}>
                    {t.reason ?? '흡수'} · {names.get(t.from)} → {names.get(t.to)} · {won(t.amount)}
                  </p>
                ))}
              </div>
            )}
          </details>
        </>
      )}
      <p className="font-semibold text-[#17365d]">
        배당액 {won(plan.total.paid)} + 잉여금 {won(plan.surplus)} = 배당재원 {won(plan.available)}
      </p>
      <p className="text-xs leading-5 text-[#4b6086]">
        입력한 권리와 증빙 상태에 따른 예상치입니다. 안분 후 남는 원은 소수점 이하가 큰 순으로, 같으면 계산 목록 순으로
        배분합니다.
      </p>
    </section>
  );
}

function ResultCells({ entry }: { entry: { amount: bigint; paid: bigint; ratio: string; unpaid: bigint } }) {
  return (
    <>
      <td>{won(entry.amount)}</td>
      <td className="font-bold text-[#0d5c59]">{won(entry.paid)}</td>
      <td>{entry.ratio}</td>
      <td>{won(entry.unpaid)}</td>
    </>
  );
}
