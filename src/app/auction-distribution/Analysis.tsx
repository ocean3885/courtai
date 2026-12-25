import { useState } from 'react';
import { formatWon } from '@/lib/auction-distribution';
import type { AuctionCaseV2 } from '@/lib/auction-distribution-v2';
import type { AuctionReview } from '@/lib/auction/review';
import { derivativePayment } from '@/lib/auction/derivative';
import type { Draft } from '@/lib/auction/priority';
import { timeline } from '@/lib/auction/rules';

type AnalysisTab = 'draft' | 'timeline' | 'rank' | 'adjust' | 'verify';

const table = 'ad-table text-right whitespace-nowrap';

export function Analysis({data,result,draft,children}: {
  data:AuctionCaseV2; result:AuctionReview; draft:Draft; children:React.ReactNode;
}) {
  const [tab,select] = useState<AnalysisTab>('draft');
  const [focus,setFocus] = useState(0);
  const rows = draft.rows;
  const moves = draft.movements || [];
  const absorptionMoves = moves.filter(m => m.kind === '흡수');
  const taxMoves = moves.filter(m => m.kind === '압류선착');
  const subMoves = moves.filter(m => m.kind === '대신 변제');
  const otherMoves = moves.filter(m => m.kind !== '흡수' && m.kind !== '압류선착' && m.kind !== '대신 변제');

  const tabs: { key: AnalysisTab; label: string }[] = [
    { key: 'draft', label: '최종 배당표' },
    { key: 'timeline', label: '권리관계' },
    { key: 'rank', label: result.comparisons.length ? `순위분석 (${result.comparisons.length})` : '순위분석' },
    ...(moves.length > 0 ? [{ key: 'adjust' as const, label: `배당 조정 (${moves.length})` }] : []),
    { key: 'verify', label: '검산' },
  ];
  const activeTab: AnalysisTab = tab === 'adjust' && moves.length === 0 ? 'draft' : tab;

  const positivePayouts = (draft.payouts ?? []).filter(p => p.amount > 0n);
  const depositMap = new Map<string, bigint>();
  for (const r of rows) {
    if (r.settlement === 'deposit' && r.paid > 0n) {
      depositMap.set(r.name, (depositMap.get(r.name) ?? 0n) + r.paid);
    }
  }
  const depositPayouts = Array.from(depositMap.entries()).map(([name, amount]) => ({ name, amount }));
  const derivRows = rows.filter((r) => r.derivativeKind && r.derivativeName);
  const hasPayoutSection =
    positivePayouts.length > 0 || depositPayouts.length > 0 || subMoves.length > 0 || derivRows.length > 0;

  const total = draft.payouts?.reduce((sum,p) => sum + p.amount,0n) || 0n;
  const stages: readonly (readonly [string, bigint])[] = [
    ['전체 재원', result.proceeds],
    ['집행비용', result.cost],
    ['배당 가능액', result.available],
    ['최초 안분 합계', rows.reduce((s,r) => s + (r.initial ?? r.paid), 0n)],
    ...(moves.length > 0
      ? ([['흡수 후 합계', rows.reduce((s,r) => s + (r.afterAbsorption ?? r.paid), 0n)]] as const)
      : []),
    ['조정 후 배당액', draft.distributed],
    ['채권자 예상 지급액', total],
    ['예상 공탁액', draft.deposit ?? 0n],
    ['소유자 잉여금(예상)', draft.remainder],
    ['검산 차액', result.proceeds - result.cost - total - (draft.deposit ?? 0n) - draft.remainder],
  ];

  const moveBannerParts: string[] = [];
  if (absorptionMoves.length > 0) moveBannerParts.push(`흡수 ${absorptionMoves.length}건`);
  if (taxMoves.length > 0) moveBannerParts.push(`압류선착 조정 ${taxMoves.length}건`);
  if (subMoves.length > 0) moveBannerParts.push(`당해세 대신 변제 ${subMoves.length}건`);
  if (otherMoves.length > 0) moveBannerParts.push(`기타 조정 ${otherMoves.length}건`);

  if (!data.rules) return children;
  const selected = result.comparisons[focus];
  const deposits = rows.filter(p=>p.kind==='small' && p.unpaid && rows.some(r=>r.kind==='fixed' && r.claimKey===p.claimKey));

  const showAbsorptionCols = absorptionMoves.length > 0;
  const showTaxCols = taxMoves.length > 0 || otherMoves.length > 0;
  const showSubCol = subMoves.length > 0;
  const adjustHeaders = [
    '채권액',
    '최초 안분',
    ...(showAbsorptionCols ? ['흡수 증감', '흡수 후'] : []),
    ...(showTaxCols ? ['압류선착 증감'] : []),
    '산정 배당액',
    ...(showSubCol ? ['대신 변제'] : []),
  ];

  return <>
    <nav aria-label="배당 분석" className="flex flex-wrap gap-x-4 border-b border-[#dce2e8] auction-no-print">
      {tabs.map(({ key, label }) =>
        <button type="button" key={key} onClick={() => select(key)} aria-pressed={activeTab === key}
          className={'rounded-none! border-b-2 px-1.5 py-2 text-[13px] transition-colors '+(activeTab===key?'border-[#137975] font-bold text-[#0d5c59]':'border-transparent font-normal text-[#4b6086] hover:text-[#17365d]')}>{label}</button>)}
    </nav>
    {activeTab === 'draft' && <>
      {moveBannerParts.length > 0 && (
        <p className="rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-2 text-[13px] text-[#17365d]">
          {moveBannerParts.join(' · ')} · 세부 내역은 「배당 조정」 탭에서 확인할 수 있습니다.
        </p>
      )}
      {children}
      {deposits.map((p,i)=>{
        const totalDue = rows.filter(r=>r.claimKey===p.claimKey).reduce((sum,r)=>sum+r.unpaid,0n);
        return <p key={i} className="text-[13px] text-[#17365d]">{p.name} · 소액 부분 중 미배당액을 포함한 보증금 잔액은 대신 변제 전 {formatWon(totalDue)}입니다. 중복 합산을 피하기 위해 순위표는 분할 채권액을 표시합니다.</p>;
      })}
      {hasPayoutSection && (
        <>
          <h3 className="flex items-center gap-1.5 border-b border-[#4b6086] pb-1 text-sm font-bold text-[#17365d]">
            <span aria-hidden="true" className="text-[#137975]">▪</span>
            {depositPayouts.length > 0 ? '채권자 예상 지급액 · 공탁액' : '채권자 예상 지급액'}
          </h3>
          {subMoves.map((m,i)=><p key={i} className="rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1]/60 px-3 py-2 text-[13px] text-[#0d5c59]">{m.from} 변제분 → {m.to} · {formatWon(m.amount)}</p>)}
          {derivRows.map((r, i) => {
            const derivPaid = derivativePayment(r);
            const ownPaid = r.paid - derivPaid;
            const label = r.derivativeKind === 'pledge' ? '질권' : r.derivativeKind === 'fullSubrogation' ? '전부대위' : '일부대위';
            return (
              <p key={`deriv-${i}`} className="rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1]/60 px-3 py-2 text-[13px] text-[#0d5c59]">
                {r.name} ({label}) → {r.derivativeName} · {formatWon(derivPaid)} / 원 담보권자 · {formatWon(ownPaid)}
              </p>
            );
          })}
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {positivePayouts.map(p => (
              <div key={`pay-${p.name}`} className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#dce2e8] bg-white px-3 py-2 text-[13px]">
                <span className="flex items-center gap-1.5">
                  <span>{p.name}</span>
                  {depositPayouts.length > 0 && (
                    <span className="rounded-[2px] border border-[#b9d9d7] bg-[#e2f2f1] px-1.5 py-0.5 text-[10px] font-semibold text-[#0d5c59]">지급</span>
                  )}
                </span>
                <b className="text-[#0d5c59] tabular-nums">{formatWon(p.amount)}</b>
              </div>
            ))}
            {depositPayouts.map(d => (
              <div key={`dep-${d.name}`} className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-amber-200 bg-amber-50/50 px-3 py-2 text-[13px]">
                <span className="flex items-center gap-1.5">
                  <span>{d.name}</span>
                  <span className="rounded-[2px] border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">공탁</span>
                </span>
                <b className="text-amber-900 tabular-nums">{formatWon(d.amount)}</b>
              </div>
            ))}
          </div>
          <p className="text-xs text-[#4b6086]">동일 명칭은 합산됩니다. 동명이인은 구분하여 입력하세요. 공탁 및 인수 여부는 별도로 확인하세요.</p>
        </>
      )}
    </>}
    {activeTab === 'timeline' && <ol className="ml-2 border-l-2 border-[#137975] pl-4 text-[13px]">{timeline(data).map(([date,label],i)=>
      <li key={i} className="relative flex flex-wrap gap-x-6 py-2 before:absolute before:-left-[21px] before:top-3 before:size-2 before:rounded-full before:bg-[#137975]">
        <time className="font-semibold text-[#0d5c59] tabular-nums">{date}</time>{label}</li>)}</ol>}
    {activeTab === 'rank' && <>
      <p className="text-[13px] text-[#4b6086]">두 권리를 선택해 날짜와 판단 근거를 확인하세요. ＞는 왼쪽 우선, ＝는 안분 관계입니다.</p>
      {selected ? <div className="rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1]/60 p-3 text-[13px] leading-6 text-[#17365d]"><b className="text-[#0d5c59]">{selected.left} {selected.order===0?'＝':selected.order<0?'＞':'＜'} {selected.right}</b><p>{selected.reason}</p></div> : <p className="text-[13px] text-[#4b6086]">비교할 다른 권리가 없습니다.</p>}
      <div className="max-h-96 divide-y divide-[#dce2e8] overflow-auto rounded-[4px] border border-[#dce2e8]">{result.comparisons.map((c,i) =>
        <button type="button" key={i} onClick={()=>setFocus(i)} className={'grid w-full grid-cols-[1fr_2rem_1fr] rounded-none! px-3 py-2 text-left text-[13px] transition-colors '+(focus===i?'bg-[#e2f2f1]/70 font-semibold':'bg-white hover:bg-[#f4f6f8]')} aria-pressed={focus===i}>
          <span>{c.left}</span><b className="text-center text-[#137975]">{c.order===0?'＝':c.order<0?'＞':'＜'}</b><span>{c.right}</span>
        </button>)}</div>
    </>}
    {activeTab === 'adjust' && moves.length > 0 && <>
      <div className="overflow-x-auto rounded-[4px] border border-[#dce2e8]"><table className={table}>
        <thead><tr><th className="text-left">권리</th>{adjustHeaders.map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r,i)=>{
          const initial = r.initial ?? r.paid;
          const afterAbs = r.afterAbsorption ?? r.paid;
          const values: bigint[] = [
            r.claim,
            initial,
            ...(showAbsorptionCols ? [afterAbs - initial, afterAbs] : []),
            ...(showTaxCols ? [r.paid - (r.afterAbsorption ?? initial)] : []),
            r.paid,
            ...(showSubCol ? [r.substitute || 0n] : []),
          ];
          return <tr key={i}><td className="text-left">{r.name} · {r.label}</td>
            {values.map((amount,k)=><td key={k}>{formatWon(amount)}</td>)}</tr>;
        })}</tbody>
      </table></div>
      {moves.map((m,i)=><div key={i} className="rounded-[4px] border border-[#dce2e8] bg-white p-3 text-[13px] leading-6">
        <b className="text-[#0d5c59]">{i+1}. {m.kind} · {formatWon(m.amount)}</b><p>{m.from} → {m.to}</p><p className="text-xs text-[#4b6086]">{m.reason}</p>
      </div>)}
    </>}
    {activeTab === 'verify' && <><dl className="divide-y divide-[#dce2e8] rounded-[4px] border border-[#dce2e8] text-[13px]">{stages.map(([label,value])=>
      <div className="flex justify-between px-3 py-2 last:bg-[#e2f2f1]/70 last:font-bold last:text-[#0d5c59]" key={label}><dt>{label}</dt><dd className="font-semibold tabular-nums">{formatWon(value)}</dd></div>)}</dl>
      <p className="text-xs text-[#4b6086]">적용 기준일 {data.rules.date}</p></>}
  </>;
}
