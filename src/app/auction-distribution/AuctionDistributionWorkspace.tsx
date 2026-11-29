'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  calculateAuctionDistribution, emptyAuctionCase, emptyAuctionCreditor,
  formatPercent, formatWon, validateAuctionCaseData,
  type AuctionCaseData, type AuctionCreditor, type ClaimKind, type Participation,
  type ParticipationBasis,
} from '@/lib/auction-distribution';

type SavedCase = { id: number; title: string; court: string; version: string; updated_at: string };
const kindLabels: Record<ClaimKind, string> = {
  mortgage: '저당권·근저당권', tenant: '임차권', tax: '조세·공과금',
  wage: '임금채권', provisional: '가압류', general: '일반채권', other: '기타',
};
const participationLabels: Record<Participation, string> = {
  review: '검토 필요', included: '배당 참가', excluded: '배당 제외',
};
const basisLabels: Record<ParticipationBasis, string> = {
  demand: '배당요구', registered: '등기·권리', other: '기타',
};
const inputClass = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600';
const buttonClass = 'rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';

function TextField({ label, value, onChange, type = 'text', placeholder }: {
  label: string; value: string; onChange: (value: string) => void;
  type?: 'text' | 'date'; placeholder?: string;
}) {
  return <label className="block text-sm font-medium text-slate-700">{label}
    <input type={type} value={value} onChange={event => onChange(event.target.value)}
      placeholder={placeholder} className={inputClass} />
  </label>;
}

function MoneyField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="block text-sm font-medium text-slate-700">{label} <span className="font-normal text-slate-500">(원)</span>
    <input type="text" inputMode="numeric" value={value} onChange={event => onChange(event.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 15))}
      placeholder="0" className={inputClass} />
  </label>;
}

export default function AuctionDistributionWorkspace() {
  const [data, setData] = useState<AuctionCaseData>(emptyAuctionCase);
  const [recordId, setRecordId] = useState<number | null>(null);
  const [savedCases, setSavedCases] = useState<SavedCase[]>([]);
  const [savedStatus, setSavedStatus] = useState<'loading' | 'guest' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [dirty, setDirty] = useState(false);
  const result = useMemo(() => calculateAuctionDistribution(data), [data]);

  useEffect(() => {
    let active = true;
    fetch('/api/auction-distributions').then(async response => {
      if (response.status === 401) { if (active) setSavedStatus('guest'); return; }
      if (!response.ok) throw new Error();
      const records: SavedCase[] = await response.json();
      if (active) { setSavedCases(records.filter(item => item.version === '1')); setSavedStatus('ready'); }
    }).catch(() => { if (active) setSavedStatus('error'); });
    return () => { active = false; };
  }, []);

  function updateCase<K extends keyof AuctionCaseData>(key: K, value: AuctionCaseData[K]) {
    setData(current => ({ ...current, [key]: value }));
    setDirty(true);
    setNotice('');
  }
  function updateCreditor(id: string, change: Partial<AuctionCreditor>) {
    setData(current => ({ ...current, creditors: current.creditors.map(item => item.id === id
      ? { ...item, ...change, ...(change.priorityConfirmed === undefined ? { priorityConfirmed: false } : {}) }
      : item) }));
    setDirty(true);
    setNotice('');
  }
  function addCreditor() {
    if (data.creditors.length >= 200) { setNotice('채권자는 최대 200명까지 입력할 수 있습니다.'); return; }
    updateCase('creditors', [...data.creditors, emptyAuctionCreditor(crypto.randomUUID())]);
  }
  function canReplace(): boolean {
    return !dirty || window.confirm('저장하지 않은 입력이 있습니다. 다른 사건으로 이동할까요?');
  }
  function newCase() {
    if (!canReplace()) return;
    setData(emptyAuctionCase()); setRecordId(null); setDirty(false); setNotice('새 사건을 입력합니다.');
  }
  async function loadCase(id: number) {
    if (!canReplace()) return;
    setBusy(true); setNotice('');
    try {
      const response = await fetch(`/api/auction-distributions/${id}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '저장 자료를 불러오지 못했습니다.');
      if (!validateAuctionCaseData(body.data)) throw new Error('저장된 사건의 형식이 현재 버전과 맞지 않습니다.');
      setData(body.data); setRecordId(id); setDirty(false); setNotice('사건을 불러왔습니다.');
    } catch (error) { setNotice(error instanceof Error ? error.message : '사건을 불러오지 못했습니다.'); }
    finally { setBusy(false); }
  }
  async function saveCase() {
    if (!validateAuctionCaseData(data)) { setNotice('입력 형식을 확인하세요. 금액은 원 단위 정수로 입력해야 합니다.'); return; }
    setBusy(true); setNotice('');
    try {
      const response = await fetch(recordId ? `/api/auction-distributions/${recordId}` : '/api/auction-distributions', {
        method: recordId ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '저장하지 못했습니다.');
      setRecordId(body.id); setDirty(false); setNotice(body.message || '저장되었습니다.');
      const listResponse = await fetch('/api/auction-distributions');
      if (listResponse.ok) {
        const records: SavedCase[] = await listResponse.json();
        setSavedCases(records.filter(item => item.version === '1'));
        setSavedStatus('ready');
      }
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
      if (recordId === id) { setRecordId(null); setData(emptyAuctionCase()); setDirty(false); }
      setNotice('저장 사건을 삭제했습니다.');
    } catch (error) { setNotice(error instanceof Error ? error.message : '삭제하지 못했습니다.'); }
    finally { setBusy(false); }
  }

  return <div className="auction-workspace mx-auto max-w-7xl space-y-7 px-4 py-7 md:px-7">
    <style>{'@media print { @page { size: A4 landscape; margin: 10mm; } }'}</style>
    <div className="auction-editor">
      <h1 className="text-3xl font-bold text-slate-900">단순 순위 배분</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">기존 사건의 순위별 안분 계산 화면입니다. 복잡한 권리관계의 실제 배당액을 산정하지 않습니다. 새로운 사건은 <Link href="/auction-distribution" onClick={event => { if (!canReplace()) event.preventDefault(); }} className="font-semibold text-blue-700 underline">채권 종류별 자료 입력</Link>에서 작성하세요.</p>
    </div>

    <section className="auction-editor rounded-xl border border-slate-200 bg-slate-50 p-5" aria-labelledby="saved-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 id="saved-heading" className="text-lg font-bold">사건 관리</h2><p className="mt-1 text-sm text-slate-600">입력 중인 자료도 로그인 후 저장할 수 있습니다.</p></div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} onClick={newCase} disabled={busy}>새 사건</button>
          <button type="button" className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            onClick={saveCase} disabled={busy || savedStatus === 'guest'}>{busy ? '처리 중…' : recordId ? '수정 저장' : '사건 저장'}</button>
        </div>
      </div>
      {notice && <p role="status" className="mt-3 rounded-lg bg-white px-3 py-2 text-sm text-slate-700">{notice}</p>}
      {savedStatus === 'loading' && <p className="mt-3 text-sm text-slate-500">저장 목록을 불러오는 중입니다.</p>}
      {savedStatus === 'guest' && <p className="mt-3 text-sm text-slate-600"><Link href="/auth/login" className="font-semibold text-blue-700 underline">로그인</Link>하면 사건을 저장할 수 있습니다. 현재 입력은 이 화면에서만 유지됩니다.</p>}
      {savedStatus === 'error' && <p role="alert" className="mt-3 text-sm text-red-700">저장 목록을 불러오지 못했습니다. 입력과 계산은 계속 사용할 수 있습니다.</p>}
      {savedStatus === 'ready' && (savedCases.length
        ? <ul className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">{savedCases.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
          <div><span className="font-semibold">{item.title}</span><span className="ml-2 text-slate-500">{item.court}</span>
            {recordId === item.id && <span className="ml-2 text-blue-700">현재 사건{dirty ? ' · 미저장 변경' : ''}</span>}</div>
          <div className="flex gap-2"><button type="button" className="text-blue-700 underline disabled:opacity-50" disabled={busy} onClick={() => loadCase(item.id)}>불러오기</button>
            <button type="button" className="text-red-700 underline disabled:opacity-50" disabled={busy} onClick={() => deleteCase(item.id)}>삭제</button></div>
        </li>)}</ul>
        : <p className="mt-3 text-sm text-slate-500">저장된 경매배당 사건이 없습니다.</p>)}
    </section>

    <section className="auction-editor rounded-xl border border-slate-200 p-5 md:p-6" aria-labelledby="case-heading">
      <h2 id="case-heading" className="text-xl font-bold">1. 사건 및 배당재원</h2>
      <div className="mt-5 grid gap-4 md:grid-cols-3">
        <TextField label="법원" value={data.court} onChange={value => updateCase('court', value)} placeholder="예: 서울중앙지방법원" />
        <TextField label="사건번호" value={data.caseNumber} onChange={value => updateCase('caseNumber', value)} placeholder="예: 2026타경12345" />
        <TextField label="부동산 표시" value={data.propertyLabel} onChange={value => updateCase('propertyLabel', value)} placeholder="주소 또는 물건번호" />
        <MoneyField label="매각대금" value={data.salePrice} onChange={value => updateCase('salePrice', value)} />
        <MoneyField label="기타 배당재원" value={data.otherProceeds} onChange={value => updateCase('otherProceeds', value)} />
        <MoneyField label="집행비용" value={data.enforcementCost} onChange={value => updateCase('enforcementCost', value)} />
        <TextField label="첫 경매개시결정 등기일" type="date" value={data.firstRegistrationDate} onChange={value => updateCase('firstRegistrationDate', value)} />
        <TextField label="배당요구 종기" type="date" value={data.demandDeadline} onChange={value => updateCase('demandDeadline', value)} />
        <TextField label="배당기일" type="date" value={data.distributionDate} onChange={value => updateCase('distributionDate', value)} />
      </div>
      <p className="mt-4 rounded-lg bg-blue-50 px-4 py-3 text-sm text-blue-900">계산 재원 = 매각대금 + 기타 배당재원 − 집행비용. 날짜는 참가 여부 검토를 돕지만 모든 법적 요건을 자동 판정하지 않습니다.</p>
    </section>

    <section className="auction-editor space-y-4" aria-labelledby="creditors-heading">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 id="creditors-heading" className="text-xl font-bold">2. 채권자 및 순위 확인</h2><p className="mt-1 text-sm text-slate-600">작은 숫자가 먼저 배당됩니다. 같은 숫자는 동일 순위로 안분합니다.</p></div>
        <button type="button" className={buttonClass} onClick={addCreditor}>+ 채권자 추가</button></div>
      {!data.creditors.length && <p className="rounded-xl border border-dashed border-slate-300 px-5 py-7 text-center text-sm text-slate-500">채권자를 추가해 청구액과 배당 참가 근거를 입력하세요.</p>}
      {data.creditors.map((creditor, index) => <article key={creditor.id} className="rounded-xl border border-slate-200 p-5 md:p-6" aria-label={`${index + 1}번째 채권자`}>
        <div className="mb-4 flex items-center justify-between"><h3 className="font-bold">채권자 {index + 1}</h3><button type="button" className="text-sm font-medium text-red-700 underline" onClick={() => updateCase('creditors', data.creditors.filter(item => item.id !== creditor.id))}>삭제</button></div>
        <div className="grid gap-4 md:grid-cols-3">
          <TextField label="채권자명" value={creditor.name} onChange={value => updateCreditor(creditor.id, { name: value })} />
          <label className="block text-sm font-medium text-slate-700">권리 종류
            <select className={inputClass} value={creditor.kind} onChange={event => updateCreditor(creditor.id, { kind: event.target.value as ClaimKind, priorityConfirmed: false })}>
              {Object.entries(kindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
          <label className="block text-sm font-medium text-slate-700">배당 참가 여부
            <select className={inputClass} value={creditor.participation} onChange={event => updateCreditor(creditor.id, { participation: event.target.value as Participation, priorityConfirmed: false })}>
              {Object.entries(participationLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
          <MoneyField label="원금" value={creditor.principal} onChange={value => updateCreditor(creditor.id, { principal: value })} />
          <MoneyField label="이자" value={creditor.interest} onChange={value => updateCreditor(creditor.id, { interest: value })} />
          <MoneyField label="비용" value={creditor.costs} onChange={value => updateCreditor(creditor.id, { costs: value })} />
          <label className="block text-sm font-medium text-slate-700">참가 근거 유형
            <select className={inputClass} value={creditor.participationBasis} onChange={event => updateCreditor(creditor.id, { participationBasis: event.target.value as ParticipationBasis, priorityConfirmed: false })}>
              {Object.entries(basisLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
          <TextField label="배당요구일" type="date" value={creditor.demandDate} onChange={value => updateCreditor(creditor.id, { demandDate: value })} />
          <TextField label="등기·권리 기준일" type="date" value={creditor.rightDate} onChange={value => updateCreditor(creditor.id, { rightDate: value, priorityConfirmed: false })} />
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <TextField label="참가 또는 제외 근거" value={creditor.participationReason} onChange={value => updateCreditor(creditor.id, { participationReason: value })} placeholder="예: 종기 내 배당요구 접수" />
          <TextField label="배당순위 근거" value={creditor.priorityReason} onChange={value => updateCreditor(creditor.id, { priorityReason: value, priorityConfirmed: false })} placeholder="적용 자료·등기일 등을 적어주세요" />
        </div>
        {creditor.participation === 'included' && <div className="mt-4 flex flex-wrap items-end gap-5 rounded-lg bg-slate-50 p-4">
          <label className="block w-36 text-sm font-medium text-slate-700">배당순위 (1~99)
            <input type="text" inputMode="numeric" className={inputClass} value={creditor.priority}
              onChange={event => updateCreditor(creditor.id, { priority: event.target.value.replace(/\D/g, '').slice(0, 2) })} /></label>
          <label className="flex min-h-11 items-center gap-2 text-sm font-medium text-slate-700">
            <input type="checkbox" className="h-5 w-5 accent-blue-600" checked={creditor.priorityConfirmed}
              onChange={event => updateCreditor(creditor.id, { priorityConfirmed: event.target.checked })} />참가 여부와 순위 근거를 확인했습니다
          </label>
        </div>}
      </article>)}
    </section>

    <section className="rounded-xl border border-slate-200 p-5 md:p-6" aria-labelledby="result-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 id="result-heading" className="text-xl font-bold">3. 배당표 초안</h2><p className="mt-1 text-sm text-slate-600">확인된 순위에 따라 실시간 계산합니다. 법원이 확정한 배당표가 아닙니다.</p></div>
        <button type="button" className={`auction-no-print ${buttonClass}`} disabled={result.errors.length > 0} onClick={() => window.print()}>인쇄 / PDF 저장</button>
      </div>
      {!!result.errors.length && <div role="alert" className="auction-no-print mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <p className="font-semibold">계산 전 확인할 항목</p><ul className="mt-2 list-disc space-y-1 pl-5">{result.errors.map(message => <li key={message}>{message}</li>)}</ul>
      </div>}
      {!!result.warnings.length && <div role="status" className="auction-no-print mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
        <p className="font-semibold">추가 검토 권장</p><ul className="mt-2 list-disc space-y-1 pl-5">{result.warnings.map(message => <li key={message}>{message}</li>)}</ul>
      </div>}
      {!result.errors.length && <div className="mt-5">
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg bg-slate-50 p-4"><p className="text-sm text-slate-500">전체 재원</p><p className="mt-1 text-lg font-bold">{formatWon(result.proceeds)}</p></div>
          <div className="rounded-lg bg-slate-50 p-4"><p className="text-sm text-slate-500">집행비용</p><p className="mt-1 text-lg font-bold">{formatWon(result.enforcementCost)}</p></div>
          <div className="rounded-lg bg-slate-50 p-4"><p className="text-sm text-slate-500">배당 가능액</p><p className="mt-1 text-lg font-bold">{formatWon(result.available)}</p></div>
          <div className="rounded-lg bg-slate-50 p-4"><p className="text-sm text-slate-500">미배당 잔액</p><p className="mt-1 text-lg font-bold">{formatWon(result.remainder)}</p></div>
        </div>
        <p className="mb-4 text-sm text-slate-700">사건: {data.court || '법원 미입력'} · {data.caseNumber || '사건번호 미입력'} · {data.propertyLabel || '부동산 미입력'}</p>
        <div className="overflow-x-auto"><table className="w-full min-w-[900px] border-collapse text-left text-sm">
          <caption className="sr-only">채권자별 배당표 초안</caption>
          <thead className="border-y border-slate-300 bg-slate-50"><tr>{['순위', '채권자', '권리', '원금', '이자', '비용', '청구액', '배당액', '미배당액', '배당비율'].map(label => <th key={label} scope="col" className="px-3 py-3 font-semibold">{label}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-200">{result.rows.map(row => <tr key={row.id}>
            <td className="px-3 py-3">{row.priority}</td><td className="px-3 py-3 font-medium">{row.name}</td><td className="px-3 py-3">{kindLabels[row.kind]}</td>
            {[row.principal, row.interest, row.costs, row.claim, row.paid, row.unpaid].map((amount, index) => <td key={index} className="px-3 py-3 text-right tabular-nums">{formatWon(amount)}</td>)}
            <td className="px-3 py-3 text-right tabular-nums">{formatPercent(row.paid, row.claim)}</td>
          </tr>)}</tbody>
          <tfoot className="border-t-2 border-slate-300 font-bold"><tr><th scope="row" colSpan={7} className="px-3 py-3 text-right">배당액 합계</th><td className="px-3 py-3 text-right tabular-nums">{formatWon(result.distributed)}</td><td colSpan={2} /></tr></tfoot>
        </table></div>
        <div className="mt-5 rounded-lg border border-slate-200 p-4 text-sm text-slate-700">
          <h3 className="font-semibold">계산 근거</h3><p className="mt-2">집행비용을 먼저 반영하고, 확인된 순위가 빠른 채권부터 배당했습니다. 동일 순위에서 재원이 부족하면 청구액 비율로 안분하고 원 단위 잔액은 소수 부분이 큰 순서대로 배정했습니다.</p>
          <ul className="mt-3 list-disc space-y-1 pl-5">{result.rows.map(row => <li key={row.id}>{row.name} ({row.priority}순위): {row.priorityReason}</li>)}</ul>
          {data.creditors.some(item => item.participation === 'excluded') && <p className="mt-3">제외: {data.creditors.filter(item => item.participation === 'excluded').map(item => `${item.name || '이름 미입력'} (${item.participationReason})`).join(', ')}</p>}
        </div>
        <p className="mt-4 text-xs leading-5 text-slate-500">단일 배당재원을 순위별로 배분하는 검토용 초안입니다. 복수 부동산, 공동담보, 대위, 공탁·이의 등은 계산에 반영하지 않습니다. 실제 배당은 사건 기록과 법원의 배당표를 확인하세요.</p>
      </div>}
    </section>
    <p className="auction-editor text-xs text-slate-500">참고: <a className="underline" href="https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1031931371" target="_blank" rel="noreferrer">민사집행법 제148~150조</a> · <a className="underline" href="https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1013689451" target="_blank" rel="noreferrer">제53조</a></p>
  </div>;
}
