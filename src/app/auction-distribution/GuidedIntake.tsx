'use client';

import { useLinkedCase } from './useLinkedCase';

import { formatWon } from '@/lib/auction-distribution';
import { reviewDistribution } from '@/lib/auction/review';
import { classifyTax, exampleNames, limits, newRules, previousTaxLimit, region, ruleVersion, zones, type Example, type Rules } from '@/lib/auction/rules';
import { baseline, catalogLabel, taxList, type Catalog, type TaxKind } from '@/lib/auction/standards';
import { practice } from '@/lib/auction/examples';
import { DistributionReport } from './DistributionReport';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  guidedEventKinds as claimEventKinds, guidedFields as claimFields, claimKinds, emptyGuidedCase, emptyAuctionClaimV2, emptyAuctionCreditorV2,
  eventKinds, validateGuidedCase as validateAuctionCaseV2,
  type AuctionCaseV2, type AuctionClaimV2, type AuctionCreditorV2, type ClaimEvent,
  type ClaimKindV2, type Fact, type FieldDefinition,
} from '@/lib/auction-distribution-v2';

const fresh = (): AuctionCaseV2 => ({...emptyGuidedCase(),rules:newRules()});
type Frozen = {ruleVersion:string; catalogRevision?:number; draft?:{distributed:string; payouts?:{name:string;amount:string}[]}};
type SavedCase = { id: number; title: string; court: string; version: string; editor?: string; updated_at: string };
const inputClass = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600';
const primaryButton = 'bg-[#137975] hover:bg-[#0d605e] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const steps = ['사건정보', '채권자·권리', '참가·채권액 검토', '배당표 초안'];
const secondaryButton = 'rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const moneyInput = (value: string) => value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 15);

function Field({ label, value, onChange, type = 'text', maxLength = 500, placeholder }: {
  label: string; value: string; onChange: (value: string) => void;
  type?: 'text' | 'date' | 'money' | 'memo'; maxLength?: number; placeholder?: string;
}) {
  const inputProps = {
    value: type === 'money' && value ? Number(value).toLocaleString('ko-KR') : value,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(type === 'money' ? moneyInput(event.target.value) : event.target.value),
    className: inputClass,
    placeholder,
    maxLength,
  };
  return <label className="block text-sm font-medium text-slate-700">{label}{type === 'money' && <span className="font-normal text-slate-500"> (원)</span>}
    {type === 'memo'
      ? <textarea {...inputProps} rows={2} />
      : <input {...inputProps} type={type === 'money' ? 'text' : type} inputMode={type === 'money' ? 'numeric' : undefined} />}
  </label>;
}

function SelectField({ label, value, options, onChange }: {
  label: string; value: string; options: readonly { value: string; label: string }[]; onChange: (value: string) => void;
}) {
  return <label className="block text-sm font-medium text-slate-700">{label}
    <select className={inputClass} value={value} onChange={event => onChange(event.target.value)}>
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>;
}

function FactField({ definition, fact, onChange }: {
  definition: FieldDefinition; fact: Fact | undefined; onChange: (change: Partial<Fact>) => void;
}) {
  const current = fact || { value: '', status: 'unknown', source: '' };
  return <div className="rounded-lg border border-slate-200 bg-white p-3">
    {definition.type === 'choice'
      ? <SelectField label={definition.label} value={current.value} options={definition.options || []} onChange={value => onChange({ value, status: 'unknown' })} />
      : <Field label={definition.label} value={current.value} type={definition.type} maxLength={definition.type === 'money' ? 15 : definition.type === 'date' ? 10 : 1000}
          onChange={value => onChange({ value, status: 'unknown' })} />}
    {definition.hint && <p className="mt-1 text-xs text-slate-500">{definition.hint}</p>}
    {current.value && <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs font-medium text-teal-800">
      <input type="checkbox" checked={current.status === 'verified'} onChange={e => onChange({ status: e.target.checked ? 'verified' : 'unknown' })} />자료 확인
    </label>}
    {definition.key === 'fixedDate' && !current.value && <label className="mt-2 flex items-center gap-2 text-xs">
      <input type="checkbox" checked={current.status === 'notApplicable'} onChange={e => onChange({ status: e.target.checked ? 'notApplicable' : 'unknown' })} />확정일자 없음
    </label>}
    <details className="mt-2 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600">
      <summary className="cursor-pointer font-medium">확인 상태: {current.status === 'verified' ? '확인' : current.status === 'notApplicable' ? '해당 없음' : '미확인'} · 출처</summary>
      <div className="mt-2 grid gap-2 pb-2 sm:grid-cols-2">
      <SelectField label={`${definition.label} 확인 상태`} value={current.status} options={[
        { value: 'unknown', label: '미확인' }, { value: 'verified', label: '확인' }, { value: 'notApplicable', label: '해당 없음' },
      ]} onChange={value => onChange({ status: value as Fact['status'] })} />
      <Field label={`${definition.label} 출처`} value={current.source} maxLength={500} onChange={source => onChange({ source })} placeholder="등기사항증명서, 채권계산서 등" />
      </div>
    </details>
  </div>;
}

export default function GuidedIntake() {
  const [data, setData] = useState<AuctionCaseV2>(fresh);
  const [recordId, setRecordId] = useState<number | null>(null);
  const [savedCases, setSavedCases] = useState<SavedCase[]>([]);
  const [status, setStatus] = useState<'loading' | 'guest' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState('');

  const [step, setStep] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [frozen,setFrozen] = useState<Frozen|null>(null);
  const [published,setPublished] = useState<Catalog|null>(null);
  const [catalogError,setCatalogError] = useState('');
  const [reload,setReload] = useState(0);
  const [savedRevision,setSavedRevision] = useState<number|null>(null);
  const catalog = published || baseline;
  const preserve = !!data.rules && !!recordId && savedRevision !== null && savedRevision !== catalog.revision;
  const rules = data.rules;
  useEffect(()=>{
    let active=true;
    async function refresh() {
      try {
        const response=await fetch('/api/auction-standards',{cache:'no-store'});
        if (!response.ok) throw new Error();
        const next:Catalog=await response.json();
        if (!active) return;
        setPublished(old => old && old.revision>=next.revision ? old : next);
        setCatalogError('');
      } catch {
        if (active) setCatalogError('최신 경매배당 기준표를 확인하지 못했습니다. 연결을 확인한 뒤 다시 조회하세요.');
      }
    }
    void refresh();
    window.addEventListener('focus',refresh);
    return ()=>{active=false;window.removeEventListener('focus',refresh);};
  },[reload]);
  function itemsFor(kind:TaxKind,selected?:string) {
    const values=taxList(catalog,kind,rules?.date || '9999-12-31');
    if (selected && !values.includes(selected)) values.push(selected);
    return values;
  }
  const example = rules?.sample || data.exampleNumber;
  const arrears = rules?.arrears || [];
  const taxLimit = previousTaxLimit(data);
  function editArrears(i: number, update: Partial<typeof arrears[number]>) {
    updateRules({arrears:arrears.map((r,k)=>k===i?{...r,...update}:r)});
  }
  const zone = rules?.zone || region(data.location,rules?.date,catalog);
  const basis = rules && limits(zone,rules.date,data.buildingType==='housing',catalog);
  const updateRules = (patch:Partial<Rules>) => updateCase('rules',{...newRules(),...rules,...patch});
  const result = useMemo(() => {
    const review = reviewDistribution(data,catalog);
    if (data.rules && (!published || catalogError)) {
      review.issues.unshift(catalogError || '기준표를 확인하고 있습니다.');
      review.draft=undefined;
    }
    return review;
  }, [data,catalog,published,catalogError]);
  const pending = result.reviews.filter(r => r.issues.length).length;
  const active = Math.min(activeIndex, data.creditors.length - 1);
  const currentReviews = result.reviews.filter(r => r.creditorIndex === active);
  function navigate(next: number) {
    setStep(next);
    window.scrollTo({ top: 0 });
  }
  function openExample(number: Example) {
    if (!canReplace()) return;
    setFrozen(null); setData(practice(number)); setRecordId(null); setDirty(false); setNotice('');
    setActiveIndex(0); navigate(3);
  }

  useEffect(() => {
    let active = true;
    fetch('/api/auction-distributions').then(async response => {
      if (response.status === 401) { if (active) setStatus('guest'); return; }
      if (!response.ok) throw new Error();
      const records: SavedCase[] = await response.json();
      if (active) { setSavedCases(records); setStatus('ready'); }
    }).catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, []);

  function change(update: (current: AuctionCaseV2) => AuctionCaseV2) {
    setData(update);
    setDirty(true);
    setNotice('');
  }
  function updateCase<K extends keyof AuctionCaseV2>(key: K, value: AuctionCaseV2[K]) {
    change(current => {
      if (key !== 'location' && key !== 'buildingType') return { ...current, [key]: value };
      return {
        ...current, [key]: value,
        creditors: current.creditors.map(creditor => ({
          ...creditor, claims: creditor.claims.map(claim => {
            if (!claim.facts.uniformLimits) return claim;
            const uniformLimits: Fact = { ...claim.facts.uniformLimits, status: 'unknown' };
            return { ...claim, facts: { ...claim.facts, uniformLimits } };
          }),
        })),
      };
    });
  }
  function updateCreditor(creditorId: string, patch: Partial<AuctionCreditorV2>) {
    change(current => ({ ...current, creditors: current.creditors.map(creditor => creditor.id === creditorId ? { ...creditor, ...patch } : creditor) }));
  }
  function updateClaim(creditorId: string, claimId: string, patch: Partial<AuctionClaimV2>) {
    change(current => ({ ...current, creditors: current.creditors.map(creditor => creditor.id !== creditorId ? creditor : {
      ...creditor, claims: creditor.claims.map(claim => claim.id === claimId ? { ...claim, ...patch } : claim),
    }) }));
  }
  function updateFact(creditorId: string, claim: AuctionClaimV2, key: string, patch: Partial<Fact>) {
    const existing = claim.facts[key] || { value: '', status: 'unknown', source: '' };
    const facts = { ...claim.facts, [key]: { ...existing, ...patch } };
    if (key === 'taxItem' && patch.value !== undefined) delete facts.propertyTax;
    updateClaim(creditorId, claim.id, { facts });
  }
  function changeKind(creditorId: string, claim: AuctionClaimV2, kind: ClaimKindV2) {
    if (kind === claim.kind) return;
    if ((Object.keys(claim.facts).length || claim.events.length) && !window.confirm('권리 종류를 바꾸면 종류별 입력과 금액 내역이 초기화됩니다. 계속할까요?')) return;
    updateClaim(creditorId, claim.id, { kind, facts: {}, events: [] });
  }
  function addCreditor() {
    if (data.creditors.reduce((n, c) => n + c.claims.length, 0) >= 200) { setNotice('사건당 최대 200건까지 저장할 수 있습니다.'); return; }
    if (data.creditors.length >= 100) { setNotice('채권자는 최대 100명까지 저장할 수 있습니다.'); return; }
    const creditor = emptyAuctionCreditorV2(crypto.randomUUID());
    creditor.claims.push(emptyAuctionClaimV2(crypto.randomUUID()));
    setActiveIndex(data.creditors.length);
    updateCase('creditors', [...data.creditors, creditor]);
  }
  function addClaim(creditor: AuctionCreditorV2, kind: ClaimKindV2 = 'general') {
    const total = data.creditors.reduce((sum, entry) => sum + entry.claims.length, 0);
    if (creditor.claims.length >= 30 || total >= 200) { setNotice('채권은 채권자당 30건, 사건당 200건까지 저장할 수 있습니다.'); return; }
    updateCreditor(creditor.id, { claims: [...creditor.claims, emptyAuctionClaimV2(crypto.randomUUID(),kind)] });
  }
  function canReplace(): boolean {
    return !dirty || window.confirm('저장하지 않은 입력이 있습니다. 다른 사건으로 이동할까요?');
  }
  function newCase() {
    if (!canReplace()) return;
    setActiveIndex(0); setStep(0); setFrozen(null); setData(fresh()); setRecordId(null); setDirty(false); setNotice('새 사건을 입력합니다.');
  }
  async function loadCase(id: number) {
    if (!canReplace()) return;
    setBusy(true); setNotice('');
    try {
      const response = await fetch(`/api/auction-distributions/${id}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '사건을 불러오지 못했습니다.');
      const input = body.data?.version === 3 ? body.data.input : body.data;
      if (!validateAuctionCaseV2(input)) throw new Error('단계별 입력 형식과 다릅니다. 실시간 입력 또는 단순 배분 화면에서 열어주세요.');
      setActiveIndex(0); setStep(0); setFrozen(body.data.version === 3 ? body.data.snapshot : null); setSavedRevision(body.data.version===3 ? body.data.snapshot?.catalogRevision || 1 : null); setData(input); setRecordId(id); setDirty(false); setNotice('사건을 불러왔습니다.');
    } catch (error) { setNotice(error instanceof Error ? error.message : '사건을 불러오지 못했습니다.'); }
    finally { setBusy(false); }
  }
  useLinkedCase(status === 'ready', savedCases, dirty || busy || recordId !== null, loadCase);

  async function saveCase() {
    if (!validateAuctionCaseV2(data)) { setNotice('입력 형식을 확인하세요. 금액은 원 단위 정수로 입력해야 합니다.'); return; }
    setBusy(true); setNotice('');
    try {
      const overwrite=recordId && !preserve;
      const response = await fetch(overwrite ? `/api/auction-distributions/${recordId}` : '/api/auction-distributions', {
        method: overwrite ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rules ? {version:3,input:data,catalogRevision:catalog.revision} : {...data,editor:'guided'}),
      });
      const body = await response.json();
      if (response.status===409 && body.catalog) setPublished(body.catalog);
      if (!response.ok) throw new Error(body.error || '저장하지 못했습니다.');
      setSavedRevision(rules ? catalog.revision : null);
      setFrozen(null); setRecordId(body.id); setDirty(false); setNotice(body.message || '저장되었습니다.');
      const listResponse = await fetch('/api/auction-distributions');
      if (listResponse.ok) { setSavedCases(await listResponse.json()); setStatus('ready'); }
    } catch (error) { setNotice(error instanceof Error ? error.message : '저장하지 못했습니다.'); }
    finally { setBusy(false); }
  }
  async function deleteCase(id: number) {
    if (!window.confirm('이 저장 사건을 삭제할까요? 삭제 후 복구할 수 없습니다.')) return;
    setBusy(true); setNotice('');
    try {
      const response = await fetch(`/api/auction-distributions/${id}`, { method: 'DELETE' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '삭제하지 못했습니다.');
      setSavedCases(current => current.filter(item => item.id !== id));
      if (recordId === id) { setActiveIndex(0); setStep(0); setFrozen(null); setData(fresh()); setRecordId(null); setDirty(false); }
      setNotice('저장 사건을 삭제했습니다.');
    } catch (error) { setNotice(error instanceof Error ? error.message : '삭제하지 못했습니다.'); }
    finally { setBusy(false); }
  }

  return <div className="case-workspace mx-auto max-w-7xl space-y-5 px-4 py-6 md:px-7">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold">경매배당</h1>
        <p className="mt-1 text-sm text-slate-600">단계별 계산은 관리자 기준표를 적용하며, 저장 시 배당표와 계산 근거를 함께 보관합니다.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/auction-distribution/live" onClick={event => { if (!canReplace()) event.preventDefault(); }} className="mr-2 text-sm text-teal-800 underline">실시간 입력 · 자동저장</Link>
        <Link href="/auction-distribution/simple" onClick={event => { if (!canReplace()) event.preventDefault(); }} className="mr-2 text-sm text-teal-800 underline">단순 순위 배분</Link>
        <button className={secondaryButton} onClick={newCase} disabled={busy}>새 사건</button>
        <button className={primaryButton} onClick={saveCase} disabled={busy || status === 'guest' || (!!rules && (!published || !!catalogError))}>{busy ? '처리 중…' : preserve ? '새 기준으로 사본 저장' : recordId ? '수정 저장' : '초안 저장'}</button>
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">예제 불러오기</span>
        {([1,2,3,4,5,6,'6b',7] as const).map(n => <button key={n} disabled={busy}
          className={'rounded border px-2 py-1.5 text-xs font-medium '+ (example === n ? 'border-teal-600 bg-teal-50 text-teal-900':'border-slate-200 hover:bg-slate-50')}
          onClick={() => openExample(n)}>사례 {n} · {exampleNames[n]}</button>)}
      </div>
      {status === 'guest' && <p className="text-xs text-slate-600"><Link href="/auth/login" className="text-teal-800 underline">로그인</Link>하면 입력을 저장할 수 있습니다.</p>}
      {status === 'loading' && <p>저장 사건 조회 중…</p>}
    </div>
    {rules && catalogError && <p role="alert" className="bg-amber-50 p-3 text-sm text-amber-900">{catalogError} <button className="underline" onClick={()=>setReload(n=>n+1)}>다시 조회</button></p>}
    {preserve && <p className="rounded bg-amber-50 p-3 text-sm text-amber-950">저장 당시 기준표 v{savedRevision}과 현재 기준표 v{catalog.revision}이 다릅니다. 현재 결과는 새 기준으로 계산했으며 저장하면 원본을 유지한 채 사본을 만듭니다.</p>}
    <section aria-label="사건 관리">
      {notice && <p role="status" className="mt-3 rounded-lg bg-white px-3 py-2 text-sm text-slate-700">{notice}</p>}
      {status === 'error' && <p role="alert" className="mt-3 text-sm text-red-700">저장 목록을 불러오지 못했습니다. 입력은 계속할 수 있습니다.</p>}
      {status === 'ready' && <details className="text-sm"><summary className="cursor-pointer">저장 사건 {savedCases.length}건 · 불러오기</summary>{savedCases.length ? <ul className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {savedCases.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
          <div><span className="font-semibold">{item.title}</span><span className="ml-2 text-slate-500">{item.editor === 'live' ? '실시간 입력' : item.version === '3' ? '계산 저장본' : item.version === '2' ? '상세 입력' : '기존 단순 계산'}</span>{recordId === item.id && <span className="ml-2 text-blue-700">현재 사건{dirty ? ' · 미저장 변경' : ''}</span>}</div>
          <div className="flex gap-3">{item.editor === 'live' ? <Link href={`/auction-distribution/live?case=${item.id}`} onClick={event => { if (!canReplace()) event.preventDefault(); }} className="mr-2 text-sm text-teal-800 underline">실시간 입력에서 열기</Link> : item.version !== '1' ? <><button type="button" className="text-blue-700 underline" disabled={busy} onClick={() => loadCase(item.id)}>불러오기</button><button type="button" className="text-red-700 underline" disabled={busy} onClick={() => deleteCase(item.id)}>삭제</button></> : <Link href="/auction-distribution/simple" onClick={event => { if (!canReplace()) event.preventDefault(); }} className="text-blue-700 underline">단순 화면에서 열기</Link>}</div>
        </li>)}
      </ul> : <p className="mt-3 text-sm text-slate-500">저장된 경매배당 사건이 없습니다.</p>}</details>}
    </section>

    <section className="rounded-lg bg-[#17365d] p-5 text-white" aria-label="배당재단">
      <div className="flex flex-wrap justify-between gap-2 border-b border-white/20 pb-3 text-sm">
        <strong>{data.caseNumber || data.propertyLabel || '새 경매 사건'}{dirty && ' · 미저장'}</strong>
        <span>채권자 {data.creditors.length}명　권리 {result.reviews.length}건　검토 {pending + result.issues.length}건</span>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[['매각대금', data.salePrice], ['기타 배당재원', data.otherProceeds], ['집행비용', data.enforcementCost], ['배당 가능액', data.salePrice && data.enforcementCost && data.otherProceeds && result.cost <= result.proceeds ? String(result.available) : '']].map(([label,value],i) =>
          <div key={label}><div className="text-xs text-slate-200">{label}</div>
            <div className={'mt-1 break-all text-base font-semibold xl:text-xl ' + (i === 3 ? 'text-teal-200' : '')}>{value ? formatWon(BigInt(value)) : '—'}</div></div>)}
      </div>
    </section>
    {example && <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
      <strong>연습용 사례 {example} · </strong>{example === 1 ?
        '순위 검증용으로 금액과 일부 날짜를 가정했습니다. 종기 후 지방세 추가분은 제외합니다.' :
        example === 3 ? '원문 표는 임차인에게 3,000만원을 배정합니다. 초기값에서는 본문의 주택가액 1/2 한도를 적용해 2,500만원을 배정합니다.' :
        example === '6b' ? '원문은 만원 단위로 반올림합니다. 여기서는 원 단위로 안분합니다.' :
        '자료에 없는 상세 날짜·세목·증빙 조건은 예제용으로 가정했습니다.'}
    </p>}
    {frozen && <details className="rounded border border-slate-200 p-3 text-sm"><summary className="cursor-pointer">저장 당시 결과 · {frozen.ruleVersion}</summary>
      <p className="my-2">현재 화면은 입력값을 다시 계산합니다. 아래는 불러온 시점의 저장본입니다.</p>
      {frozen.draft ? <><b>배당액 {formatWon(BigInt(frozen.draft.distributed))}</b>
      {frozen.draft.payouts?.map(p=><p key={p.name}>{p.name}　{formatWon(BigInt(p.amount))}</p>)}</> : '검토 중 저장한 사건입니다.'}</details>}
    {!rules && <button className={secondaryButton} onClick={()=>{setRecordId(null);updateRules({});setNotice('기존 사건을 보존하고 새 형식의 사본을 만듭니다.');navigate(0);}}>2차 계산 형식으로 복사</button>}
    <nav className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-slate-200 bg-slate-200 sm:grid-cols-4" aria-label="배당 작업 단계">
      {steps.map((label,i) => <button key={label} aria-current={step === i ? 'step' : undefined}
        className={'px-2 py-3 text-sm font-semibold ' + (step === i ? 'bg-[#137975] text-white' : 'bg-slate-50 hover:bg-teal-50')}
        onClick={() => navigate(i)}>{i+1}. {label}</button>)}
    </nav>
    <fieldset className="min-w-0" disabled={busy}>
    {step === 0 && <section className="rounded-xl border border-slate-200 p-5 md:p-6" aria-labelledby="case-heading">
      <h2 id="case-heading" className="text-xl font-bold">사건과 부동산</h2>
      <p className="mt-2 text-sm text-slate-600">계산에 필요한 항목은 개시결정 등기일, 배당요구 종기, 매각대금, 기타 재원, 집행비용, 공유지분 여부입니다. 단독 소유의 단일 물건을 기준으로 합니다.</p>
      {rules && <div className="mt-4 space-y-3 rounded-md bg-slate-50 p-4 text-sm">
        <h3 className="font-semibold">{ruleVersion} · {published ? catalogLabel(catalog) : '기준표 조회 중'}</h3>
        <p className="text-slate-600">사건 기준일과 상대 담보권 취득일 각각에 맞춰 기준표를 조회합니다. 주소 자동 분류는 상세 주소부터 적용하며, 직접 선택한 지역이 우선합니다. 법령과 부칙을 확인하세요.</p>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="적용 기준일" type="date" value={rules.date} onChange={date=>updateRules({date})}/>
          <Field label="매각허가결정일" type="date" value={rules.approval} onChange={approval=>updateRules({approval})}/>
          <SelectField label="보호 지역 구분" value={rules.zone} options={zones.map(([value,label])=>({value,label}))} onChange={zone=>updateRules({zone})}/>
          <Field label="직전 보유자 취득일" type="date" value={rules.previousAcquired} onChange={previousAcquired=>updateRules({previousAcquired})}/>
          {!arrears.length && <Field label="직전 보유자 체납국세 인정 한도" type="money" value={rules.previousLimit} onChange={previousLimit=>updateRules({previousLimit})}/>}
          <Field label="법령·경과규정 확인 근거" value={rules.source} onChange={source=>updateRules({source})}/>
        </div>
        { (data.ownershipTransferDate || arrears.length>0) && <div className="space-y-2 border-t border-slate-200 pt-3">
          <div className="flex flex-wrap items-center gap-3"><b>직전 보유자 체납국세</b>
            <button className={secondaryButton} disabled={arrears.length>=100} onClick={()=>updateRules({arrears:[...arrears,{date:'',amount:'',source:''}]})}>+ 체납세액 추가</button>
          </div>
          <p>내역이 있으면 직접 입력한 한도 대신 가장 빠른 담보권 설정일 전 법정기일의 체납국세를 합산합니다. 직전 취득 이전 설정 권리가 있으면 0원입니다.</p>
          {arrears.map((r,i)=><div key={i} className="grid items-end gap-2 md:grid-cols-[1fr_1fr_1fr_auto]">
            <Field label="체납국세 법정기일" type="date" value={r.date} onChange={date=>editArrears(i,{date})}/>
            <Field label="체납액" type="money" value={r.amount} onChange={amount=>editArrears(i,{amount})}/>
            <Field label="체납 자료 출처" value={r.source} onChange={source=>editArrears(i,{source})}/>
            <button className={secondaryButton} onClick={()=>updateRules({arrears:arrears.filter((_,k)=>k!==i)})}>내역 삭제</button>
          </div>)}
          {taxLimit && <b className="text-teal-800">선행 권리 {taxLimit.earliest || '없음'} · 한도 {formatWon(taxLimit.amount)}</b>}
        </div>}
        {data.buildingType && data.buildingType!=='other' && <p className="font-medium text-teal-800">{basis ?
          [basis.zone+' 제'+basis.band+'지역',basis.since+' 시행표',basis.law,'소액 상한 '+formatWon(basis.threshold),'최우선 한도 '+formatWon(basis.limit),basis.scope?'상가 적용 한도 '+formatWon(basis.scope):''].filter(Boolean).join(' · ') :
          '소재지와 적용 기준일을 입력하세요. 자동 분류가 어려운 지역은 직접 지정하세요.'}</p>}
      </div>}
      <div className="mt-5 grid gap-4 md:grid-cols-3">
        <Field label="법원" value={data.court} onChange={value => updateCase('court', value)} />
        <Field label="사건번호" value={data.caseNumber} onChange={value => updateCase('caseNumber', value)} />
        <SelectField label="경매 종류" value={data.auctionType} options={[{ value: '', label: '미확인' }, { value: 'compulsory', label: '강제경매' }, { value: 'security', label: '담보권 실행' }]} onChange={value => updateCase('auctionType', value as AuctionCaseV2['auctionType'])} />
        <Field label="경매신청인" value={data.applicantName} onChange={value => updateCase('applicantName', value)} />
        <Field label="부동산 표시" value={data.propertyLabel} onChange={value => updateCase('propertyLabel', value)} />
        <Field label="소재지" value={data.location} onChange={value => updateCase('location', value)} />
        <SelectField label="건물 유형" value={data.buildingType} options={[{ value: '', label: '미확인' }, { value: 'housing', label: '주택' }, { value: 'commercial', label: '상가건물' }, { value: 'other', label: '기타' }]} onChange={value => updateCase('buildingType', value as AuctionCaseV2['buildingType'])} />
        <Field label="현재 소유자" value={data.ownerName} onChange={value => updateCase('ownerName', value)} />
        <Field label="채무자" value={data.debtorName} onChange={value => updateCase('debtorName', value)} />
        <Field label="첫 경매개시결정 등기일" type="date" value={data.firstRegistrationDate} onChange={value => updateCase('firstRegistrationDate', value)} />
        <Field label="배당요구 종기" type="date" value={data.demandDeadline} onChange={value => updateCase('demandDeadline', value)} />
        <Field label="매각대금 지급일" type="date" value={data.salePaymentDate} onChange={value => updateCase('salePaymentDate', value)} />
        <Field label="배당기일" type="date" value={data.distributionDate} onChange={value => updateCase('distributionDate', value)} />
        <Field label="매각대금" type="money" value={data.salePrice} onChange={value => updateCase('salePrice', value)} />
        <Field label="기타 배당재원" type="money" value={data.otherProceeds} onChange={value => updateCase('otherProceeds', value)} />
        <Field label="집행비용" type="money" value={data.enforcementCost} onChange={value => updateCase('enforcementCost', value)} />
        <SelectField label="공유지분 사건" value={data.coOwned} options={[{ value: '', label: '미확인' }, { value: 'yes', label: '예' }, { value: 'no', label: '아니오' }]} onChange={value => updateCase('coOwned', value as AuctionCaseV2['coOwned'])} />
        <Field label="공유지분·지분별 소유자" value={data.shareDetails} onChange={value => updateCase('shareDetails', value)} />
        <Field label="전 소유자" value={data.previousOwnerName} onChange={value => updateCase('previousOwnerName', value)} />
        <Field label="소유권 이전일" type="date" value={data.ownershipTransferDate} onChange={value => updateCase('ownershipTransferDate', value)} />
      </div>
    </section>}

    {step === 1 && <section className="space-y-4" aria-labelledby="creditors-heading"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="creditors-heading" className="text-xl font-bold">채권자와 권리·채권</h2><p className="mt-1 text-sm text-slate-600">조세는 세액별로 입력하고, 확인한 상세 항목은 자료 확인을 선택하세요. 이자와 비용을 비우면 0원으로 계산합니다.</p></div>
      <button type="button" className={secondaryButton} onClick={addCreditor}>+ 채권자 추가</button></div>
      {!data.creditors.length && <p className="rounded-xl border border-dashed border-slate-300 px-5 py-7 text-center text-sm text-slate-500">채권자를 추가해 권리별 사실을 입력하세요.</p>}
      <div className="flex flex-wrap gap-2">{data.creditors.map((c,i) =>
        <button key={c.id} aria-pressed={active === i} onClick={() => setActiveIndex(i)}
          className={active === i ? primaryButton : secondaryButton}>{c.name || '채권자 ' + (i+1)} · {c.claims.length}건</button>)}</div>
      {data.creditors.map((creditor, creditorIndex) => creditorIndex === active && <article key={creditor.id} className="space-y-5 rounded-xl border border-slate-200 p-5 md:p-6" aria-label={`${creditorIndex + 1}번째 채권자`}>
        <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-bold">채권자 {creditorIndex + 1}</h3><button type="button" className="text-sm text-red-700 underline" onClick={() => {
          if (window.confirm('채권자와 그 채권을 삭제할까요?')) updateCase('creditors', data.creditors.filter(item => item.id !== creditor.id));
        }}>채권자 삭제</button></div>
        <div className="max-w-md"><Field label="채권자명 또는 기관명" value={creditor.name} maxLength={200} onChange={value => updateCreditor(creditor.id, { name: value })} /></div>
        {rules && creditor.claims.some(c=>c.kind==='nationalTax'||c.kind==='localTax') && <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2"><b>세액별 내역</b><div className="flex gap-2">
          <button className={secondaryButton} onClick={()=>addClaim(creditor,'nationalTax')}>+ 국세 추가</button>
          <button className={secondaryButton} onClick={()=>addClaim(creditor,'localTax')}>+ 지방세 추가</button></div></div>
          <div className="overflow-auto"><table className="w-full whitespace-nowrap text-left text-sm [&_th]:bg-slate-100 [&_th]:p-2 [&_td]:p-2"><thead><tr>
            {['세목','귀속연월','법정기일','본세','가산금','압류일','교부청구일','분류'].map(h=><th key={h}>{h}</th>)}</tr></thead>
            <tbody>{creditor.claims.map((c,i)=> (c.kind==='nationalTax'||c.kind==='localTax') && <tr key={c.id}>
              <td><select className="border" aria-label={i+1+'번 세목'} value={c.facts.taxItem?.value || ''} onChange={e=>updateFact(creditor.id,c,'taxItem',{value:e.target.value,status:'unknown'})}>
                <option value="">세목 선택</option>{itemsFor(c.kind,c.facts.taxItem?.value).map(item=><option key={item}>{item}</option>)}</select>
                <a className="ml-2 text-teal-800 underline" href={'#tax-'+i}>확인</a></td>
              {['period','statutoryDate','taxPrincipal','surcharge','seizureDate','collectionRequestDate'].map(k=>{
                const money = k==='taxPrincipal'||k==='surcharge';
                return <td key={k}><input aria-label={i+1+'번 '+claimFields[c.kind].find(f=>f.key===k)?.label}
                  className="w-32 border" type={money?'text':k==='period'?'month':'date'} value={c.facts[k]?.value || ''}
                  onChange={e=>updateFact(creditor.id,c,k,{value:money?moneyInput(e.target.value):e.target.value,status:'unknown'})}/></td>;
              })}
              <td>{{unknown:'검토',ordinary:'일반조세',candidate:c.facts.propertyTax?.status==='verified'?(c.facts.propertyTax.value==='yes'?'당해세':'일반조세'):'당해세 후보'}[classifyTax(c.kind,c.facts.taxItem?.value||'',rules.date,catalog)]}</td>
            </tr>)}</tbody></table></div>
        </div>}
        {creditor.claims.map((claim, claimIndex) => <div id={'tax-'+claimIndex} key={claim.id} className="scroll-mt-20 rounded-xl border border-blue-100 bg-blue-50/30 p-4 md:p-5" aria-label={`${creditorIndex + 1}번째 채권자의 ${claimIndex + 1}번째 권리`}>
          <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-bold">권리·채권 {claimIndex + 1}</h4><button type="button" className="text-sm text-red-700 underline" onClick={() => {
            if (window.confirm('이 권리·채권의 입력을 삭제할까요?')) updateCreditor(creditor.id, { claims: creditor.claims.filter(item => item.id !== claim.id) });
          }}>권리 삭제</button></div>
          {currentReviews[claimIndex]?.issues.length > 0 &&
            <p className="mt-3 text-sm leading-6 text-amber-900">{currentReviews[claimIndex].issues.join(' · ')}</p>}
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <SelectField label="권리 종류" value={claim.kind} options={Object.entries(claimKinds).map(([value, label]) => ({ value, label }))} onChange={value => changeKind(creditor.id, claim, value as ClaimKindV2)} />
            <Field label="채무자·납세자" value={claim.debtorName} maxLength={200} onChange={value => updateClaim(creditor.id, claim.id, { debtorName: value })} />
            <SelectField label="배당 참가 경로" value={claim.participationRoute} options={[{ value: '', label: '미확인' }, { value: 'auction', label: '경매신청' }, { value: 'demand', label: '배당요구' }, { value: 'registration', label: '선행 등기' }, { value: 'other', label: '기타' }]} onChange={value => updateClaim(creditor.id, claim.id, { participationRoute: value as AuctionClaimV2['participationRoute'] })} />
            <Field label="신고 원금" type="money" value={claim.claimedPrincipal} onChange={value => updateClaim(creditor.id, claim.id, { claimedPrincipal: value })} />
            <Field label="신고 이자·지연손해금" type="money" value={claim.claimedInterest} onChange={value => updateClaim(creditor.id, claim.id, { claimedInterest: value })} />
            <Field label="신고 비용" type="money" value={claim.claimedCosts} onChange={value => updateClaim(creditor.id, claim.id, { claimedCosts: value })} />
            <Field label="금액 산정 기준일" type="date" value={claim.amountAsOf} onChange={value => updateClaim(creditor.id, claim.id, { amountAsOf: value })} />
            <Field label="최초 신청액" type="money" value={claim.initialRequestedAmount} onChange={value => updateClaim(creditor.id, claim.id, { initialRequestedAmount: value })} />
            <Field label="후속 채권계산서 금액" type="money" value={claim.laterStatementAmount} onChange={value => updateClaim(creditor.id, claim.id, { laterStatementAmount: value })} />
            <Field label="채권계산서 제출일" type="date" value={claim.laterStatementDate} onChange={value => updateClaim(creditor.id, claim.id, { laterStatementDate: value })} />
            <Field label="경매신청일" type="date" value={claim.auctionApplicationDate} onChange={value => updateClaim(creditor.id, claim.id, { auctionApplicationDate: value })} />
            <Field label="배당요구일" type="date" value={claim.demandDate} onChange={value => updateClaim(creditor.id, claim.id, { demandDate: value })} />
            <Field label="권리신고일" type="date" value={claim.rightReportDate} onChange={value => updateClaim(creditor.id, claim.id, { rightReportDate: value })} />
          </div>
          <div className="mt-5"><h5 className="font-semibold">{claimKinds[claim.kind]} 추가 항목</h5><p className="mt-1 text-xs text-slate-600">각 항목의 확인 상태와 자료 출처를 함께 남기세요. 필수 금액이 없으면 0원을 입력하세요.</p>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">{claimFields[claim.kind].filter(d=>rules ?
              !['uniformLimits','smallThreshold','smallLimit','commercialLimit'].includes(d.key) :
              !['period','seizureKind','delayTitle','wageEvidence','employerConfirmed','residential'].includes(d.key))
              .map(definition => <FactField key={definition.key} definition={rules && definition.key==='taxItem' && (claim.kind==='nationalTax'||claim.kind==='localTax') ?
                {...definition,type:'choice',options:[{value:'',label:'세목 선택'},...itemsFor(claim.kind,claim.facts.taxItem?.value).map(value=>({value,label:value}))]} : definition} fact={claim.facts[definition.key]}
              onChange={patch => updateFact(creditor.id, claim, definition.key, patch)} />)}</div></div>
          <div className="mt-5 rounded-lg border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h5 className="font-semibold">시점별 금액 내역</h5><p className="mt-1 text-xs text-slate-500">보증금 증액은 최초 보증금에 더합니다. 증액분의 새 확정일자와 출처를 기록하세요. 그 밖의 변동은 개별 검토합니다.</p></div>
            <button type="button" className={secondaryButton} onClick={() => {
              if (claim.events.length >= 100) { setNotice('금액 내역은 채권당 100건까지 저장할 수 있습니다.'); return; }
              updateClaim(creditor.id, claim.id, { events: [...claim.events, { id: crypto.randomUUID(), kind: claimEventKinds[claim.kind][0], amount: '', date: '', note: '', source: '' }] });
            }}>+ 내역 추가</button></div>
            {claim.events.map((event, eventIndex) => <div key={event.id} className="mt-3 grid gap-3 rounded-lg border border-slate-200 p-3 md:grid-cols-5" aria-label={`${eventIndex + 1}번째 금액 내역`}>
              <SelectField label="내역 종류" value={event.kind} options={claimEventKinds[claim.kind].map(value => ({ value, label: eventKinds[value] }))} onChange={value => updateClaim(creditor.id, claim.id, { events: claim.events.map(item => item.id === event.id ? { ...item, kind: value as ClaimEvent['kind'] } : item) })} />
              <Field label="금액" type="money" value={event.amount} onChange={value => updateClaim(creditor.id, claim.id, { events: claim.events.map(item => item.id === event.id ? { ...item, amount: value } : item) })} />
              <Field label="기준일" type="date" value={event.date} onChange={value => updateClaim(creditor.id, claim.id, { events: claim.events.map(item => item.id === event.id ? { ...item, date: value } : item) })} />
              <Field label="내용" value={event.note} onChange={value => updateClaim(creditor.id, claim.id, { events: claim.events.map(item => item.id === event.id ? { ...item, note: value } : item) })} />
              <div><Field label="출처" value={event.source} onChange={value => updateClaim(creditor.id, claim.id, { events: claim.events.map(item => item.id === event.id ? { ...item, source: value } : item) })} /><button type="button" className="mt-2 text-xs text-red-700 underline" onClick={() => updateClaim(creditor.id, claim.id, { events: claim.events.filter(item => item.id !== event.id) })}>내역 삭제</button></div>
            </div>)}
          </div>
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            <Field label="증빙 종류" value={claim.evidenceType} maxLength={200} onChange={value => updateClaim(creditor.id, claim.id, { evidenceType: value })} placeholder="등기사항증명서, 배당요구서 등" />
            <Field label="증빙 작성일" type="date" value={claim.evidenceDate} onChange={value => updateClaim(creditor.id, claim.id, { evidenceDate: value })} />
            <Field label="증빙 제출일" type="date" value={claim.evidenceSubmittedDate} onChange={value => updateClaim(creditor.id, claim.id, { evidenceSubmittedDate: value })} />
            <div className="md:col-span-3"><Field label="검토 메모" type="memo" maxLength={2000} value={claim.notes} onChange={value => updateClaim(creditor.id, claim.id, { notes: value })} /></div>
          </div>
        </div>)}
        <button type="button" className={secondaryButton} onClick={() => addClaim(creditor)}>+ 권리·채권 추가</button>
      </article>)}
    </section>}
    {step >= 2 && <DistributionReport data={data} result={result} showDraft={step === 3} navigate={navigate}
      edit={index => { setActiveIndex(index); navigate(1); }} />}
    </fieldset>
    <div className="flex flex-wrap justify-between gap-3 border-t border-slate-200 pt-4">
      {step > 0 ? <button className={secondaryButton} onClick={() => navigate(step-1)}>← {steps[step-1]}</button> : <span />}
      {step < 3 && <button className={primaryButton} onClick={() => navigate(step+1)}>{step === 2 ? '배당 계산' : steps[step+1]} →</button>}
    </div>
  </div>;
}
