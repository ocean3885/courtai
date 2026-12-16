import { Analysis } from './Analysis';
import type { AuctionCaseV2 } from '@/lib/auction-distribution-v2';
import { formatPercent, formatWon } from '@/lib/auction-distribution';
import type { AuctionReview } from '@/lib/auction/review';

const tableStyle = 'w-full text-sm text-left whitespace-nowrap [&_th]:bg-slate-100 [&_th]:font-medium [&_th]:px-3 [&_td]:px-3 [&_th]:py-3 [&_td]:py-3 [&_tr]:border-b [&_tr]:border-slate-200';

export function DistributionReport({ data, result, showDraft, edit, navigate }: {
  data: AuctionCaseV2; result: AuctionReview; showDraft: boolean; edit: (index: number) => void; navigate: (step: number) => void;
}) {
  const { issues, reviews, comparisons, draft, available } = result;
  const pending = reviews.filter(r => r.issues.length).length;
  const excluded = reviews.filter(r => r.excluded).length;
  return <section className="space-y-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-bold">{showDraft ? '배당표 초안' : '배당 참가 자격과 채권액'}</h2>
      {showDraft && draft
        ? <span className="rounded bg-teal-50 px-3 py-1 font-semibold text-teal-800">검산 완료 · 원 단위</span>
        : <p>참가 {reviews.length - pending - excluded}건　검토 {pending}건　제외 {excluded}건</p>}
    </div>
    {!draft && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 leading-6 text-amber-950">
      <strong>검토를 마치면 배당표를 작성할 수 있습니다.</strong>
      <ul className="mt-1 list-inside list-disc">
        {issues.map((message,i) => <li key={i}>{message}</li>)}
        {!!pending && <li>권리 {pending}건의 입력과 확인 상태를 검토하세요.</li>}
      </ul>
      <div className="mt-2 flex gap-4 font-semibold underline">
        <button onClick={() => navigate(0)}>사건정보 수정</button>
        <button onClick={() => navigate(1)}>권리 입력으로 이동</button>
      </div>
    </div>}
    {showDraft && draft ? <Analysis key={data.rules?.sample || data.caseNumber} data={data} result={result} draft={draft}>
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className={tableStyle} aria-label="배당표 초안">
          <thead><tr><th>순위</th><th>채권자</th><th>배당이유</th><th>기준일</th>
          {['배당채권액','배당액','배당비율','미배당액'].map(s => <th className="text-right" key={s}>{s}</th>)}</tr></thead>
          <tbody>{draft.rows.map((row,i) => <tr key={i}>
            <td>{row.priority}</td><td className="font-semibold">{row.name}</td><td>{row.label}{row.settlement==='deposit'?' · 공탁':''}</td><td>{row.date || '—'}</td>
            <td className="text-right">{formatWon(row.claim)}</td><td className="text-right font-bold text-teal-800">{formatWon(row.paid)}</td>
            <td className="text-right">{formatPercent(row.paid,row.claim)}</td><td className="text-right">{formatWon(row.unpaid)}</td>
          </tr>)}</tbody>
          <tfoot><tr className="bg-slate-50 font-bold"><td colSpan={4}>합계</td>
            <td className="text-right">{formatWon(draft.rows.reduce((sum,r) => sum + r.claim, 0n))}</td>
            <td className="text-right">{formatWon(draft.distributed)}</td><td></td>
            <td className="text-right">{formatWon(draft.rows.reduce((sum,r) => sum + r.unpaid, 0n))}</td>
          </tr></tfoot>
        </table>
      </div>
      <div className="rounded-lg bg-teal-50 p-4 leading-6 text-teal-950">
        <p className="font-bold">배당 가능액 {formatWon(available)} = 배당액 {formatWon(draft.distributed)} + 잔액 {formatWon(draft.remainder)}</p>
        <p>예상 지급액 {formatWon(draft.payout??draft.distributed)} · 예상 공탁액 {formatWon(draft.deposit??0n)}</p>
        <p>집행비용 {formatWon(result.cost)} 포함 총 재원 {formatWon(result.proceeds)} · 제외 {excluded}건</p>
        {draft.remainder > 0n && <p>잔액은 최고액 초과분과 잉여금 귀속 검토 후 처리하세요.</p>}
      </div>
      <p className="leading-6 text-slate-600">동순위는 배당채권액 비율로 안분합니다. 원 미만 잔액은 소수점 잔여분이 큰 순서, 같으면 계산 목록 순서로 배정합니다. 미배당액은 인정된 배당채권액 기준입니다. 지급·공탁 및 매수인 인수 여부는 별도로 확인하세요.</p>
      {reviews.some(r => r.reasons.some(s => s.includes('공탁') || s.includes('제외') || s.includes('미산입') || s.includes('1/2'))) &&
        <ul className="space-y-1 border-l-2 border-amber-500 pl-3 text-amber-900">
          {reviews.map((r,i) => <li key={i}>{r.reasons.filter(s => /공탁|제외|미산입|1\/2/.test(s)).map(s => <p key={s}>{r.name} · {s}</p>)}</li>)}
        </ul>}
      <button className="font-semibold text-teal-800 underline" onClick={() => navigate(2)}>참가·제외 사유 및 채권액 산정 근거 보기</button>
    </Analysis> : <>
      <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
        {reviews.map((r,i) => <article key={i} className="grid gap-3 px-4 py-4 lg:grid-cols-[1.1fr_2fr_1fr]">
          <div><button className="text-left font-bold underline underline-offset-4" onClick={() => edit(r.creditorIndex)}>{r.name} 수정</button>
          <p className="mt-1 text-slate-600">{r.title}</p></div>
          <div className="space-y-1">
            <strong className={r.issues.length ? 'text-amber-800' : r.excluded ? 'text-slate-600' : 'text-teal-800'}>
              {r.issues.length ? '검토 필요' : r.excluded ? '배당 제외' : '배당 참가'}</strong>
            {r.issues.map((s,j) => <p key={j} className="text-amber-900">{s}</p>)}
            {r.reasons.map(s => <p key={s} className="text-slate-600">{s}</p>)}
          </div>
          <div className="lg:text-right"><p>신고 {formatWon(r.reported)}</p><p className="mt-1 font-bold">인정 {r.issues.length ? '보류' : formatWon(r.admitted)}</p></div>
        </article>)}
      </div>
      <p className="leading-6 text-slate-600">민사집행법 제148조의 참가 경로를 기준으로 검토합니다. 신고액은 원금·이자·비용 합계이며 임차권은 연체차임 공제 후 금액, 조세·공과금은 상세 금액을 사용합니다.</p>
    </>}
    {(!data.rules || !draft || !showDraft) && !!comparisons.length && <details className="rounded-lg border border-slate-200 p-4">
      <summary className="cursor-pointer font-semibold">권리별 순위 비교 근거 · {comparisons.length}건</summary>
      <div className="mt-3 max-h-96 overflow-auto">{comparisons.slice(0,300).map((c,i) =>
        <div key={i} className="border-t border-slate-200 py-3">
          <p>{c.left} <b className="text-teal-800">{c.order === 0 ? '＝' : c.order < 0 ? '＞' : '＜'}</b> {c.right}</p>
          <p className="mt-1 text-slate-600">{c.reason}</p>
        </div>)}</div>
      {comparisons.length > 300 && <p>처음 300건을 표시합니다.</p>}
    </details>}
    <p className="text-xs leading-5 text-slate-500">단일 재단에 대한 검토용 초안입니다. 신청 범위와 당해세 해당 여부는 입력 자료에 따릅니다. {data.rules ? '지역·시기별 보호 한도와 경과규정, 조정 근거를 확인한 후 사용하세요.' : '기존 형식에서는 순환배당·압류선착 조정·당해세 대신 변제는 지원하지 않습니다.'}</p>
  </section>;
}
