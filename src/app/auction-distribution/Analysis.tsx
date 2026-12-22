import { useState } from 'react';
import { formatWon } from '@/lib/auction-distribution';
import type { AuctionCaseV2 } from '@/lib/auction-distribution-v2';
import type { AuctionReview } from '@/lib/auction/review';
import { derivativePayment } from '@/lib/auction/derivative';
import type { Draft } from '@/lib/auction/priority';
import { timeline } from '@/lib/auction/rules';

const table = 'ad-table text-right whitespace-nowrap';
export function Analysis({data,result,draft,children}: {
  data:AuctionCaseV2; result:AuctionReview; draft:Draft; children:React.ReactNode;
}) {
  const [tab,select] = useState(0);
  const [focus,setFocus] = useState(0);
  const rows = draft.rows;
  const moves = draft.movements || [];
  const transfers = moves.filter(m => tab === 3 ? m.kind === '흡수' : m.kind !== '흡수');
  const total = draft.payouts?.reduce((sum,p) => sum + p.amount,0n) || 0n;
  const stages = [
    ['전체 재원',result.proceeds],['집행비용',result.cost],['배당 가능액',result.available],
    ['최초 안분 합계',rows.reduce((s,r) => s + (r.initial || 0n),0n)],
    ['흡수 후 합계',rows.reduce((s,r) => s + (r.afterAbsorption || 0n),0n)],
    ['조정 후 배당액',draft.distributed],['채권자 예상 지급액',total],['예상 공탁액',draft.deposit??0n],['소유자 잉여금(예상)',draft.remainder],
    ['검산 차액',result.proceeds-result.cost-total-(draft.deposit??0n)-draft.remainder],
  ] as const;
  if (!data.rules) return children;
  const selected = result.comparisons[focus];
  const deposits = rows.filter(p=>p.kind==='small' && p.unpaid && rows.some(r=>r.kind==='fixed' && r.claimKey===p.claimKey));
  return <>
    <nav aria-label="배당 분석" className="flex flex-wrap gap-x-4 border-b border-[#dce2e8] auction-no-print">
      {['최종 배당표','권리관계','순위분석','안분·흡수','조세조정','검산'].map((label,i) =>
        <button type="button" key={label} onClick={() => select(i)} aria-pressed={tab === i}
          className={'rounded-none! border-b-2 px-1.5 py-2 text-[13px] transition-colors '+(tab===i?'border-[#137975] font-bold text-[#0d5c59]':'border-transparent font-normal text-[#4b6086] hover:text-[#17365d]')}>{label}</button>)}
    </nav>
    {tab === 0 && <>
      {moves.length > 0 && <p className="rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-2 text-[13px] text-[#17365d]">흡수 {moves.filter(m=>m.kind==='흡수').length}건 · 조세 조정 {moves.filter(m=>m.kind!=='흡수').length}건 · 배당표에는 순위별 산정액을 표시합니다.</p>}
      {children}
      {deposits.map((p,i)=>{
        const totalDue = rows.filter(r=>r.claimKey===p.claimKey).reduce((sum,r)=>sum+r.unpaid,0n);
        return <p key={i} className="text-[13px] text-[#17365d]">{p.name} · 소액 부분 중 미배당액을 포함한 보증금 잔액은 대신 변제 전 {formatWon(totalDue)}입니다. 중복 합산을 피하기 위해 순위표는 분할 채권액을 표시합니다.</p>;
      })}
      <h3 className="flex items-center gap-1.5 border-b border-[#4b6086] pb-1 text-sm font-bold text-[#17365d]">
        <span aria-hidden="true" className="text-[#137975]">▪</span>채권자 예상 지급액
      </h3>
      {moves.filter(m=>m.kind==='대신 변제').map((m,i)=><p key={i} className="rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1]/60 px-3 py-2 text-[13px] text-[#0d5c59]">{m.from} 변제분 → {m.to} · {formatWon(m.amount)}</p>)}
      {rows.filter((r) => r.derivativeKind && r.derivativeName).map((r, i) => {
        const derivPaid = derivativePayment(r);
        const ownPaid = r.paid - derivPaid;
        const label = r.derivativeKind === 'pledge' ? '질권' : r.derivativeKind === 'fullSubrogation' ? '전부대위' : '일부대위';
        return (
          <p key={`deriv-${i}`} className="rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1]/60 px-3 py-2 text-[13px] text-[#0d5c59]">
            {r.name} ({label}) → {r.derivativeName} · {formatWon(derivPaid)} / 원 담보권자 · {formatWon(ownPaid)}
          </p>
        );
      })}
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{draft.payouts?.map(p=>
        <div key={p.name} className="flex flex-wrap justify-between gap-2 rounded-[4px] border border-[#dce2e8] bg-white px-3 py-2 text-[13px]"><span>{p.name}</span><b className="text-[#0d5c59] tabular-nums">{formatWon(p.amount)}</b></div>)}</div>
      <p className="text-xs text-[#4b6086]">동일 명칭은 합산됩니다. 동명이인은 구분하여 입력하세요. 공탁 및 인수 여부는 별도로 확인하세요.</p>
    </>}
    {tab===1 && <ol className="ml-2 border-l-2 border-[#137975] pl-4 text-[13px]">{timeline(data).map(([date,label],i)=>
      <li key={i} className="relative flex flex-wrap gap-x-6 py-2 before:absolute before:-left-[21px] before:top-3 before:size-2 before:rounded-full before:bg-[#137975]">
        <time className="font-semibold text-[#0d5c59] tabular-nums">{date}</time>{label}</li>)}</ol>}
    {tab===2 && <>
      <p className="text-[13px] text-[#4b6086]">두 권리를 선택해 날짜와 판단 근거를 확인하세요. ＞는 왼쪽 우선, ＝는 안분 관계입니다.</p>
      {selected ? <div className="rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1]/60 p-3 text-[13px] leading-6 text-[#17365d]"><b className="text-[#0d5c59]">{selected.left} {selected.order===0?'＝':selected.order<0?'＞':'＜'} {selected.right}</b><p>{selected.reason}</p></div> : <p className="text-[13px] text-[#4b6086]">비교할 다른 권리가 없습니다.</p>}
      <div className="max-h-96 divide-y divide-[#dce2e8] overflow-auto rounded-[4px] border border-[#dce2e8]">{result.comparisons.map((c,i) =>
        <button type="button" key={i} onClick={()=>setFocus(i)} className={'grid w-full grid-cols-[1fr_2rem_1fr] rounded-none! px-3 py-2 text-left text-[13px] transition-colors '+(focus===i?'bg-[#e2f2f1]/70 font-semibold':'bg-white hover:bg-[#f4f6f8]')} aria-pressed={focus===i}>
          <span>{c.left}</span><b className="text-center text-[#137975]">{c.order===0?'＝':c.order<0?'＞':'＜'}</b><span>{c.right}</span>
        </button>)}</div>
    </>}
    {(tab===3 || tab===4) && <>
      <div className="overflow-x-auto rounded-[4px] border border-[#dce2e8]"><table className={table}>
        <thead><tr><th className="text-left">권리</th>{(tab===3?['채권액','최초 안분','최초 부족액','흡수 증감','흡수 후']:['흡수 후','압류선착 증감','산정 배당액','대신 변제']).map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r,i)=><tr key={i}><td className="text-left">{r.name} · {r.label}</td>
          {(tab===3?[r.claim,r.initial!,r.claim-r.initial!,r.afterAbsorption!-r.initial!,r.afterAbsorption!]:
            [r.afterAbsorption!,r.paid-r.afterAbsorption!,r.paid,r.substitute||0n]).map((amount,k)=><td key={k}>{formatWon(amount)}</td>)}</tr>)}</tbody>
      </table></div>
      {transfers.length ? transfers.map((m,i)=><div key={i} className="rounded-[4px] border border-[#dce2e8] bg-white p-3 text-[13px] leading-6">
        <b className="text-[#0d5c59]">{i+1}. {m.kind} · {formatWon(m.amount)}</b><p>{m.from} → {m.to}</p><p className="text-xs text-[#4b6086]">{m.reason}</p>
      </div>) : <p className="text-[13px] text-[#4b6086]">해당하는 조정 내역이 없습니다.</p>}
    </>}
    {tab===5 && <><dl className="divide-y divide-[#dce2e8] rounded-[4px] border border-[#dce2e8] text-[13px]">{stages.map(([label,value])=>
      <div className="flex justify-between px-3 py-2 last:bg-[#e2f2f1]/70 last:font-bold last:text-[#0d5c59]" key={label}><dt>{label}</dt><dd className="font-semibold tabular-nums">{formatWon(value)}</dd></div>)}</dl>
      <p className="text-xs text-[#4b6086]">적용 기준일 {data.rules.date}</p></>}
  </>;
}
