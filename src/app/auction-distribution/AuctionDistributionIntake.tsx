'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  claimEventKinds, claimFields, claimKinds, emptyAuctionCaseV2, emptyAuctionClaimV2, emptyAuctionCreditorV2,
  eventKinds, validateAuctionCaseV2,
  type AuctionCaseV2, type AuctionClaimV2, type AuctionCreditorV2, type ClaimEvent,
  type ClaimKindV2, type Fact, type FieldDefinition,
} from '@/lib/auction-distribution-v2';

type SavedCase = { id: number; title: string; court: string; version: string; updated_at: string };
const inputClass = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600';
const secondaryButton = 'rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const moneyInput = (value: string) => value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 15);

function Field({ label, value, onChange, type = 'text', maxLength = 500, placeholder }: {
  label: string; value: string; onChange: (value: string) => void;
  type?: 'text' | 'date' | 'money' | 'memo'; maxLength?: number; placeholder?: string;
}) {
  const inputProps = {
    value,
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

export default function AuctionDistributionIntake() {
  const [data, setData] = useState<AuctionCaseV2>(emptyAuctionCaseV2);
  const [recordId, setRecordId] = useState<number | null>(null);
  const [savedCases, setSavedCases] = useState<SavedCase[]>([]);
  const [status, setStatus] = useState<'loading' | 'guest' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState('');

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
    change(current => ({ ...current, [key]: value }));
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
    updateClaim(creditorId, claim.id, { facts: { ...claim.facts, [key]: { ...existing, ...patch } } });
  }
  function changeKind(creditorId: string, claim: AuctionClaimV2, kind: ClaimKindV2) {
    if (kind === claim.kind) return;
    if ((Object.keys(claim.facts).length || claim.events.length) && !window.confirm('권리 종류를 바꾸면 종류별 입력과 금액 내역이 초기화됩니다. 계속할까요?')) return;
    updateClaim(creditorId, claim.id, { kind, facts: {}, events: [] });
  }
  function addCreditor() {
    if (data.creditors.length >= 100) { setNotice('채권자는 최대 100명까지 저장할 수 있습니다.'); return; }
    updateCase('creditors', [...data.creditors, emptyAuctionCreditorV2(crypto.randomUUID())]);
  }
  function addClaim(creditor: AuctionCreditorV2) {
    const total = data.creditors.reduce((sum, entry) => sum + entry.claims.length, 0);
    if (creditor.claims.length >= 30 || total >= 200) { setNotice('채권은 채권자당 30건, 사건당 200건까지 저장할 수 있습니다.'); return; }
    updateCreditor(creditor.id, { claims: [...creditor.claims, emptyAuctionClaimV2(crypto.randomUUID())] });
  }
  function canReplace(): boolean {
    return !dirty || window.confirm('저장하지 않은 입력이 있습니다. 다른 사건으로 이동할까요?');
  }
  function newCase() {
    if (!canReplace()) return;
    setData(emptyAuctionCaseV2()); setRecordId(null); setDirty(false); setNotice('새 사건을 입력합니다.');
  }
  async function loadCase(id: number) {
    if (!canReplace()) return;
    setBusy(true); setNotice('');
    try {
      const response = await fetch(`/api/auction-distributions/${id}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '사건을 불러오지 못했습니다.');
      if (!validateAuctionCaseV2(body.data)) throw new Error('새 입력 형식의 사건이 아닙니다. 기존 사건은 단순 배분 화면에서 열어주세요.');
      setData(body.data); setRecordId(id); setDirty(false); setNotice('사건을 불러왔습니다.');
    } catch (error) { setNotice(error instanceof Error ? error.message : '사건을 불러오지 못했습니다.'); }
    finally { setBusy(false); }
  }
  async function saveCase() {
    if (!validateAuctionCaseV2(data)) { setNotice('입력 형식을 확인하세요. 금액은 원 단위 정수로 입력해야 합니다.'); return; }
    setBusy(true); setNotice('');
    try {
      const response = await fetch(recordId ? `/api/auction-distributions/${recordId}` : '/api/auction-distributions', {
        method: recordId ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '저장하지 못했습니다.');
      setRecordId(body.id); setDirty(false); setNotice(body.message || '저장되었습니다.');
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
      if (recordId === id) { setData(emptyAuctionCaseV2()); setRecordId(null); setDirty(false); }
      setNotice('저장 사건을 삭제했습니다.');
    } catch (error) { setNotice(error instanceof Error ? error.message : '삭제하지 못했습니다.'); }
    finally { setBusy(false); }
  }

  return <div className="mx-auto max-w-7xl space-y-7 px-4 py-7 md:px-7">
    <div><h1 className="text-3xl font-bold">경매배당 자료 입력</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">채권 종류별 사실과 증빙을 기록합니다. 입력값으로 배당 참가 여부·순위·배당액을 자동 확정하지 않습니다.</p>
      <Link href="/auction-distribution/simple" onClick={event => { if (!canReplace()) event.preventDefault(); }} className="mt-2 inline-block text-sm font-semibold text-blue-700 underline">기존 단순 순위 배분 화면</Link>
    </div>

    <section className="rounded-xl border border-slate-200 bg-slate-50 p-5" aria-labelledby="saved-heading">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="saved-heading" className="text-lg font-bold">사건 관리</h2><p className="mt-1 text-sm text-slate-600">입력 중인 사건도 초안으로 저장할 수 있습니다.</p></div>
        <div className="flex gap-2"><button type="button" className={secondaryButton} onClick={newCase} disabled={busy}>새 사건</button>
          <button type="button" className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50" onClick={saveCase} disabled={busy || status === 'guest'}>{busy ? '처리 중…' : recordId ? '수정 저장' : '초안 저장'}</button></div></div>
      {notice && <p role="status" className="mt-3 rounded-lg bg-white px-3 py-2 text-sm text-slate-700">{notice}</p>}
      {status === 'loading' && <p className="mt-3 text-sm text-slate-500">저장 목록을 불러오는 중입니다.</p>}
      {status === 'guest' && <p className="mt-3 text-sm text-slate-600"><Link href="/auth/login" className="text-blue-700 underline">로그인</Link>하면 사건을 저장할 수 있습니다. 비회원 입력은 이 화면에서만 유지됩니다.</p>}
      {status === 'error' && <p role="alert" className="mt-3 text-sm text-red-700">저장 목록을 불러오지 못했습니다. 입력은 계속할 수 있습니다.</p>}
      {status === 'ready' && (savedCases.length ? <ul className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {savedCases.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
          <div><span className="font-semibold">{item.title}</span><span className="ml-2 text-slate-500">{item.version === '2' ? '상세 입력' : '기존 단순 계산'}</span>{recordId === item.id && <span className="ml-2 text-blue-700">현재 사건{dirty ? ' · 미저장 변경' : ''}</span>}</div>
          <div className="flex gap-3">{item.version === '2' ? <><button type="button" className="text-blue-700 underline" disabled={busy} onClick={() => loadCase(item.id)}>불러오기</button><button type="button" className="text-red-700 underline" disabled={busy} onClick={() => deleteCase(item.id)}>삭제</button></> : <Link href="/auction-distribution/simple" onClick={event => { if (!canReplace()) event.preventDefault(); }} className="text-blue-700 underline">단순 화면에서 열기</Link>}</div>
        </li>)}
      </ul> : <p className="mt-3 text-sm text-slate-500">저장된 경매배당 사건이 없습니다.</p>)}
    </section>

    <section className="rounded-xl border border-slate-200 p-5 md:p-6" aria-labelledby="case-heading">
      <h2 id="case-heading" className="text-xl font-bold">1. 사건과 부동산</h2>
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
    </section>

    <section className="space-y-4" aria-labelledby="creditors-heading"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="creditors-heading" className="text-xl font-bold">2. 채권자와 권리·채권</h2><p className="mt-1 text-sm text-slate-600">한 채권자에게 여러 권리·채권을 추가할 수 있습니다. 조세는 세액 건별로 입력하세요.</p></div>
      <button type="button" className={secondaryButton} onClick={addCreditor}>+ 채권자 추가</button></div>
      {!data.creditors.length && <p className="rounded-xl border border-dashed border-slate-300 px-5 py-7 text-center text-sm text-slate-500">채권자를 추가해 권리별 사실을 입력하세요.</p>}
      {data.creditors.map((creditor, creditorIndex) => <article key={creditor.id} className="space-y-5 rounded-xl border border-slate-200 p-5 md:p-6" aria-label={`${creditorIndex + 1}번째 채권자`}>
        <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-bold">채권자 {creditorIndex + 1}</h3><button type="button" className="text-sm text-red-700 underline" onClick={() => {
          if (window.confirm('채권자와 그 채권을 삭제할까요?')) updateCase('creditors', data.creditors.filter(item => item.id !== creditor.id));
        }}>채권자 삭제</button></div>
        <div className="max-w-md"><Field label="채권자명 또는 기관명" value={creditor.name} maxLength={200} onChange={value => updateCreditor(creditor.id, { name: value })} /></div>
        {creditor.claims.map((claim, claimIndex) => <div key={claim.id} className="rounded-xl border border-blue-100 bg-blue-50/30 p-4 md:p-5" aria-label={`${creditorIndex + 1}번째 채권자의 ${claimIndex + 1}번째 권리`}>
          <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-bold">권리·채권 {claimIndex + 1}</h4><button type="button" className="text-sm text-red-700 underline" onClick={() => {
            if (window.confirm('이 권리·채권의 입력을 삭제할까요?')) updateCreditor(creditor.id, { claims: creditor.claims.filter(item => item.id !== claim.id) });
          }}>권리 삭제</button></div>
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
          <div className="mt-5"><h5 className="font-semibold">{claimKinds[claim.kind]} 추가 항목</h5><p className="mt-1 text-xs text-slate-600">각 항목의 확인 상태와 자료 출처를 함께 남기세요.</p>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">{claimFields[claim.kind].map(definition => <FactField key={definition.key} definition={definition} fact={claim.facts[definition.key]}
              onChange={patch => updateFact(creditor.id, claim, definition.key, patch)} />)}</div></div>
          <div className="mt-5 rounded-lg border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h5 className="font-semibold">시점별 금액 내역</h5><p className="mt-1 text-xs text-slate-500">보증금 증액, 임금 발생 기간, 대위변제 등은 건별로 기록합니다. 공통 신고액과 자동 합산하지 않습니다.</p></div>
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
    </section>
    <section className="rounded-xl border border-blue-200 bg-blue-50 p-5 text-sm text-blue-950" aria-labelledby="review-heading"><h2 id="review-heading" className="text-lg font-bold">3. 입력 자료 검토</h2>
      <p className="mt-2 leading-6">이 단계에서는 입력 자료를 저장합니다. 배당 참가 자격, 우선순위, 최우선변제액과 최종 배당액은 아직 판정하지 않습니다. 확인되지 않은 항목은 미확인으로 유지됩니다.</p>
      <p className="mt-2">채권자 {data.creditors.length}명 · 권리·채권 {data.creditors.reduce((sum, entry) => sum + entry.claims.length, 0)}건{dirty ? ' · 미저장 변경 있음' : ''}</p>
    </section>
  </div>;
}
