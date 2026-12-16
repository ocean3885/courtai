'use client';

import { useEffect, useRef, useState } from 'react';
import { active, blankEntry, categories, entryId, firstDate, keyLabel, previousDay, revise, validDate,
  type Catalog, type Category, type Change, type Entry, type History } from '@/lib/auction/standards';

import type { ComparisonResult } from '@/lib/auction/legacy-standards';
type View = {comparison:ComparisonResult; catalog:Catalog; history:History[]};
const url = '/api/admin/auction-standards';
const button = 'rounded border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50';
const primary = 'rounded bg-[#137975] px-4 py-2 font-semibold text-white hover:bg-[#0d605e] disabled:opacity-50';
const control = 'mt-1 block w-full min-w-0 rounded border border-slate-300 bg-white px-2 py-2 font-normal text-slate-900';
const table = 'w-full text-left text-sm whitespace-nowrap [&_th]:bg-slate-100 [&_th]:font-medium [&_th]:px-3 [&_td]:px-3 [&_th]:py-3 [&_td]:py-3 [&_tr]:border-b [&_tr]:border-slate-200';
const won = (s:string) => (s ? Number(s).toLocaleString('ko-KR')+'원':'—');
const period = (e:Entry) => (e.since===firstDate?'최초 기준':e.since)+' ~ '+(e.until||'계속');
const taxLabel = (e:Entry) => e.classification==='candidate'?'당해세 후보':'일반조세';
function description(e:Entry) {
  if (e.kind==='region') return '주택 '+e.housing+'지역 · 상가 '+e.commercial+'지역';
  if (e.kind==='housing'||e.kind==='commercial') return [e.scope && '상가 '+won(e.scope),'소액 상한 '+won(e.threshold),'최우선 '+won(e.limit)].filter(Boolean).join(' · ');
  return taxLabel(e);
}
function day() {
  return new Date(Date.now()+9*3600000).toISOString().slice(0,10);
}

function EntryEditor({view,initial,cancel,saved}:{
  view:View; initial:Change; cancel:()=>void; saved:(v:View)=>void;
}) {
  const [change,setChange]=useState(initial);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const {entry:e,mode}=change;
  const importing=change.legacySource!==undefined;
  const original=view.catalog.entries.find(item=>entryId(item)===change.target);
  const amounts=e.kind==='housing'||e.kind==='commercial';
  const location=e.kind==='region';
  const modify=(patch:Partial<Entry>)=>setChange({...change,entry:{...e,...patch}});
  useEffect(()=>{dialog.current?.showModal();},[]);
  async function submit(event:React.FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const {delta}=revise(view.catalog,change);
      if (!window.confirm([categories[e.kind]+' · '+keyLabel(e),period(e),description(e),
        delta.closed?'종전 기준은 '+delta.closed.until+'까지 적용됩니다.':'',
        '저장 후 해당 기간의 계산에 반영됩니다. 저장할까요?'].filter(Boolean).join('\n'))) return;
      setBusy(true);
      const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(change)});
      const body=await response.json();
      if (!response.ok) throw new Error(body.error||'저장하지 못했습니다.');
      saved(body);
    } catch(err) {
      setError(err instanceof Error ? err.message : '저장하지 못했습니다.');
      setBusy(false);
    }
  }
  function moneyField(key:'threshold'|'limit'|'scope',label:string) {
    return <label>{label} (원)
      <input className={control} required inputMode="numeric" maxLength={15} pattern="[1-9][0-9]*" value={e[key]}
        onChange={event=>modify({[key]:event.target.value.replaceAll(',','')})}/>
      <span className="text-xs font-normal text-slate-500">{won(e[key])}</span></label>;
  }
  function group(kind:'housing'|'commercial') {
    const bands=[...new Set(view.catalog.entries.filter(r=>r.kind===kind).map(r=>r.key))].sort((a,b)=>Number(a)-Number(b));
    return <label>{kind==='housing'?'주택':'상가'} 지역군<select required className={control} value={e[kind]} onChange={event=>modify({[kind]:event.target.value})}>
      <option value="">선택</option>{bands.map(s=><option key={s} value={s}>제{s}지역</option>)}</select></label>;
  }
  return <dialog ref={dialog} aria-labelledby="editor-title" className="m-auto max-h-[92dvh] w-[min(94vw,620px)] overflow-y-auto rounded-xl bg-white text-[#17365d] shadow-xl backdrop:bg-slate-950/40"
    onCancel={event=>{event.preventDefault();if(!busy)cancel();}}>
    <form onSubmit={submit} className="space-y-4 p-5 md:p-6">
      <h2 id="editor-title" className="text-xl font-bold">{categories[e.kind]} · {{add:'기준 추가',edit:'기준 수정',amend:'복사하여 개정'}[mode]}</h2>
      {original && <div className="rounded bg-slate-50 p-3 text-sm leading-6"><b>{keyLabel(original)}</b>　{period(original)}<p>{description(original)}</p></div>}
      {importing&&<p className="text-sm text-teal-800">기존 자료 {change.legacySource} · 시행일과 근거 조문을 직접 확인하세요. 기존 자료는 유지됩니다.</p>}
      <fieldset disabled={busy} className="grid min-w-0 gap-4 text-sm font-medium sm:grid-cols-2">
        {!original && <label className="sm:col-span-2">{amounts?'지역 번호':location?'주소 앞부분':'세목명'}
          <input className={control} value={e.key} readOnly={importing} required maxLength={80} placeholder={amounts?'예) 2':location?'예) 경기도 고양시 덕양구':'세목 입력'}
            onChange={event=>modify({key:event.target.value})}/>
          {location && <span className="font-normal text-slate-600">입력한 주소로 시작하는 소재지에 적용합니다. 여러 주소가 맞으면 가장 상세한 주소가 우선합니다.</span>}
        </label>}
        <label>시행일<input className={control} type="date" required value={e.since} onChange={event=>modify({since:event.target.value})}/></label>
        <label>적용 종료일 (선택)<input className={control} type="date" value={e.until} onChange={event=>modify({until:event.target.value})}/></label>
        {mode==='amend' && <p className="sm:col-span-2 rounded bg-teal-50 p-3 font-normal text-teal-900">
          {validDate(e.since) && e.since>original!.since ? '종전 기준은 '+previousDay(e.since)+'까지 유지됩니다.' : '새 시행일 전날에 종전 기준이 자동 종료됩니다.'}</p>}
        {mode==='edit' && <p className="sm:col-span-2 text-amber-900">정정하면 같은 기간의 재계산에 반영됩니다. 시행일이 새로 생긴 경우 복사하여 개정하세요.</p>}
        {amounts ? <>{e.kind==='commercial' && moneyField('scope','환산보증금 적용 상한')}{moneyField('threshold','소액보증금 상한')}{moneyField('limit','최우선변제액')}</> :
          location ? <>{group('housing')}{group('commercial')}</> :
          <label className="sm:col-span-2">당해세 분류<select className={control} value={e.classification} disabled={importing} onChange={event=>modify({classification:event.target.value as Entry['classification']})}>
            <option value="candidate">당해세 후보 · 해당 재산 부과 확인 필요</option><option value="ordinary">일반조세</option>
          </select></label>}
        <label className="sm:col-span-2">근거 법령·조문<input className={control} required maxLength={300} value={e.law} onChange={event=>modify({law:event.target.value})}/></label>
        <label className="sm:col-span-2">변경 사유<textarea className={control} rows={2} required maxLength={500} value={change.reason} onChange={event=>setChange({...change,reason:event.target.value})}/></label>
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2"><button className={button} type="button" disabled={busy} onClick={cancel}>취소</button>
        <button className={primary} disabled={busy}>{busy?'저장 중…':'기준 저장'}</button></div>
    </form>
  </dialog>;
}

export default function Standards() {
  const [view,setView]=useState<View|null>(null);
  const [tab,setTab]=useState<Category|'history'|'legacy'>('housing');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [editing,setEditing]=useState<Change|null>(null);
  const [date,setDate]=useState('');
  const [search,setSearch]=useState('');
  const [today]=useState(day);
  useEffect(()=>{
    let active=true;
    fetch(url,{cache:'no-store'}).then(async response=>{
      const body=await response.json();
      if (!response.ok) throw new Error(body.error);
      if (active) setView(body);
    }).catch(err=>{if(active)setError(err.message || '기준 조회에 실패했습니다.');});
    return ()=>{active=false;};
  },[]);
  function edit(mode:Change['mode'],entry:Entry) {
    if(!view)return;
    setEditing({mode,revision:view.catalog.revision,target:entryId(entry),entry:mode==='amend'?{...entry,since:''}:entry,reason:''});
  }
  const list = (view?.catalog.entries || []).filter(e=>e.kind===tab && (!date || active(e,date)) &&
    [keyLabel(e),e.law,description(e)].join(' ').includes(search.trim()))
    .sort((a,b)=>b.since.localeCompare(a.since)||keyLabel(a).localeCompare(keyLabel(b),'ko',{numeric:true}));
  const amounts=tab==='housing'||tab==='commercial';
  return <div className="mx-auto max-w-7xl space-y-5 px-4 py-7 text-sm tabular-nums md:px-7">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold">경매배당 기준 관리</h1>
        <p className="mt-2 leading-6 text-slate-600">시행일과 종료일을 포함해 적용합니다. 새 개정은 기존 기준을 복사해 등록하세요.</p></div>
      {view && <span className="rounded bg-teal-50 px-3 py-2 font-medium text-teal-900">기준표 v{view.catalog.revision} · {today} 기준</span>}
    </header>
    <nav aria-label="기준 종류" className="flex flex-wrap gap-x-5 border-b border-slate-200">
      {Object.entries({...categories,legacy:'기존 자료 대조',history:'변경 이력'}).map(([key,label])=>
        <button key={key} aria-pressed={key===tab} className={'border-b-2 py-3 font-semibold '+(tab===key?'border-teal-700 text-teal-800':'border-transparent text-slate-600')}
          onClick={()=>{setTab(key as typeof tab);setSearch('');setDate('');setNotice('');}}>{label}</button>)}
    </nav>
    {notice && <p role="status" className="rounded bg-teal-50 p-3 text-teal-900">{notice}</p>}
    {error ? <p role="alert" className="text-red-700">{error}</p> : !view ? <p>기준표 조회 중…</p> :
      tab==='legacy' ? <section className="space-y-3">
        <h2 className="font-semibold">기존 주택·세목 자료와 기준표 v{view.catalog.revision} 대조</h2>
        <p>주택은 시행일·지역·금액을, 활성 세목은 세목명과 당해세 분류를 비교합니다. T1·T2는 시행일이 아닙니다. 기존 항목의 금액이나 기간이 다르면 별도 검토하세요.</p>
        {!!view.comparison.unavailable.length&&<p role="alert" className="text-amber-800">{view.comparison.unavailable.join(' · ')} 원본 테이블이 없어 해당 대조를 생략했습니다.</p>}
        <p>비교 대상 {view.comparison.rows.length}건 · 미등록 {view.comparison.rows.filter(r=>r.state==='missing').length}건 · 검토 필요 {view.comparison.rows.filter(r=>r.state==='review').length}건</p>
        <div className="overflow-x-auto"><table className={table}><thead><tr><th>종류 · 항목</th><th>기존 자료</th><th>관리자 기준</th><th>대조 결과</th></tr></thead>
        <tbody>{view.comparison.rows.map(({entry:e,source,state,current},i)=><tr key={i}>
          <td>{categories[e.kind]} · {keyLabel(e)}</td>
          <td>{e.since} {source}<br/>{description(e)}</td>
          <td>{current.map(row=><p key={entryId(row)}>{period(row)} · {description(row)}</p>)}</td>
          <td>{state==='missing'?<button className={button} onClick={()=>setEditing({mode:'add',revision:view.catalog.revision,target:'',legacySource:source,
            entry:{...e,law:''},reason:'기존 자료 이관 · '+source})}>미등록 · 확인 후 추가</button>:state==='same'?'일치':'검토 필요'}</td>
        </tr>)}</tbody></table></div>
      </section> : tab==='history' ? <section className="divide-y divide-slate-200">
        {view.history.map(h=><article key={h.revision} className="space-y-2 py-4">
          <p className="font-semibold">v{h.revision}　{h.delta && categories[h.delta.after.kind]+' · '+keyLabel(h.delta.after)}　{h.reason}</p>
          {h.delta && <>
            {h.delta.before && <p>변경 전　{period(h.delta.before)} · {description(h.delta.before)} · {h.delta.before.law}</p>}
            {h.delta.closed && <p>종전 기준 종료일　{h.delta.closed.until}</p>}
            <p className="text-teal-800">변경 후　{period(h.delta.after)} · {description(h.delta.after)} · {h.delta.after.law}</p>
          </>}
          <p className="text-xs text-slate-500">{h.actor_name} · {new Date(h.recorded_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} (한국 시간)</p>
        </article>)}
      </section> : <>
        <div className="flex flex-wrap items-center gap-3">
          <input className="w-44 rounded border border-slate-300 p-2" aria-label="기준 검색" placeholder="대상·법령 검색" value={search} onChange={event=>setSearch(event.target.value)}/>
          <label>적용일 <input className="rounded border border-slate-300 p-2" type="date" value={date} onChange={event=>setDate(event.target.value)}/></label>
          <button className={button} onClick={()=>setDate(today)}>오늘</button>
          <button className={button} onClick={()=>{setDate('');setSearch('');}}>전체 기간</button>
          <span className="text-slate-500">{list.length}건</span>
          <button className={primary+' ml-auto'} onClick={()=>edit('add',blankEntry(tab))}>+ 기준 추가</button>
        </div>
        <p className="text-xs leading-5 text-slate-600">{amounts?'지역별 소액보증금 상한과 최우선변제액을 원 단위로 관리합니다. 지역군에 속하는 시·군은 지역 분류에서 확인하세요.':
          tab==='region'?'주소 자동 분류는 상세 주소를 우선합니다. 직접 선택한 지역에는 해당 지역군 기준을 사용합니다.':
          '최초 기준은 이관 당시의 세목입니다. 당해세 후보도 해당 재산에 부과되었는지 사건별로 확인합니다.'}</p>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className={table} aria-label={categories[tab]}><thead><tr><th>상태</th><th>{amounts?'지역군':tab==='region'?'지역':'세목'}</th><th>적용 기간</th>
            {amounts?<>{tab==='commercial'&&<th className="text-right">환산보증금 상한</th>}<th className="text-right">소액보증금 상한</th><th className="text-right">최우선변제액</th></>:<th>분류</th>}
            <th>관리</th></tr></thead>
          <tbody>{list.map(e=><tr key={entryId(e)} className="hover:bg-slate-50">
            <td>{active(e,today)?<b className="text-teal-800">적용 중</b>:e.since>today?<span className="text-blue-700">예정</span>:<span className="text-slate-500">종료</span>}</td>
            <td className="font-semibold">{keyLabel(e)}</td>
            <td><p>{period(e)}</p><div className="mt-1 max-w-64 whitespace-normal text-xs text-slate-500">{e.law}</div></td>
            {amounts?<>{tab==='commercial'&&<td className="text-right">{won(e.scope)}</td>}<td className="text-right">{won(e.threshold)}</td><td className="text-right font-semibold">{won(e.limit)}</td></>:<td>{description(e)}</td>}
            <td><div className="flex gap-2"><button className={button} onClick={()=>edit('amend',e)}>복사</button>
              <button className={button} onClick={()=>edit('edit',e)}>수정</button></div></td>
          </tr>)}</tbody></table>
          {!list.length && <p className="p-6 text-center">해당 기간과 검색어에 맞는 기준이 없습니다.</p>}
        </div>
      </>}
    {view && editing && <EntryEditor view={view} initial={editing} cancel={()=>setEditing(null)}
      saved={next=>{setView(next);setEditing(null);setDate('');setSearch('');setNotice('기준표 v'+next.catalog.revision+' 저장 완료 · 변경 이력에서 이전 값과 비교할 수 있습니다.');}}/>}
  </div>;
}
