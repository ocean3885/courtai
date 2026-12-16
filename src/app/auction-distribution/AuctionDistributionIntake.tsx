'use client';

import { useLinkedCase } from './useLinkedCase';
import { practice } from '@/lib/auction/examples';
import { DistributionReport } from './DistributionReport';
import { exampleNames, type Example } from '@/lib/auction/rules';
import { intakeSave, readIntakeRecord, newIntake, type StoredReport } from '@/lib/auction/intake';
import { CaseBasis, CaseFacts, TaxRows, useCaseReview } from './CaseBasis';

import { useEffect, useEffectEvent, useState, useRef } from 'react';
import { CalculationGuide, CalculationInfo } from './CalculationInfo';
import { active as effective } from '@/lib/auction/standards';
import type { TaxRule } from '@/lib/tax-review';
import { visibleWageField, wageAmounts } from '@/lib/wage-review';
import { WageCard, UnsecuredCard } from './DistributionAnalysis';
import MortgageReview from './MortgageReview';

import { Field, SelectField, FactField, won, inputClass, secondaryButton } from './IntakeFields';

import { missingFields, newClaim } from '@/lib/auction-intake';
import Link from 'next/link';
import {
  claimEventKinds,
  claimFields,
  claimKinds,
  usesClaimReview,
  emptyAuctionCreditorV2,
  eventKinds,
  guidedEventKinds,
  type AuctionCaseV2,
  type AuctionClaimV2,
  type AuctionCreditorV2,
  type ClaimEvent,
  type ClaimKindV2,
  type Fact,
} from '@/lib/auction-distribution-v2';

type SavedCase = { id: number; title: string; court: string; version: string; editor?: string; updated_at: string };
export default function AuctionDistributionIntake() {
  const [data, setData] = useState<AuctionCaseV2>(newIntake);
  const review = useCaseReview(data);
  const { result, catalog, published, catalogError } = review;
  const [frozen, setFrozen] = useState<StoredReport | null>(null);
  const [savedRevision, setSavedRevision] = useState<number | null>(null);
  const [showReasons, setShowReasons] = useState(false);
  const example = data.rules?.sample || data.exampleNumber;
  const analysis = result.detailed;
  const unified = data.editor === 'unified';
  const detailedKind = (kind: ClaimKindV2) => unified && usesClaimReview(kind);
  const missing = (claim: AuctionClaimV2) => (detailedKind(claim.kind) ? missingFields(claim, data) : []);
  const eventsFor = (kind: ClaimKindV2) => (detailedKind(kind) ? claimEventKinds : guidedEventKinds)[kind];
  const taxRules: TaxRule[] =
    published && !catalogError
      ? catalog.entries.flatMap((e) =>
          (e.kind === 'nationalTax' || e.kind === 'localTax') && effective(e, data.rules?.date || '')
            ? [{ kind: e.kind, item: e.key, property: e.classification === 'candidate', revision: 'v' + catalog.revision }]
            : [],
        )
      : [];
  const [recordId, setRecordId] = useState<number | null>(null);
  const [savedCases, setSavedCases] = useState<SavedCase[]>([]);
  const [status, setStatus] = useState<'loading' | 'guest' | 'ready' | 'error'>('loading');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [draftKey, setDraftKey] = useState(0);
  // Immutable snapshots keep edits made during an in-flight request dirty.
  const [snapshot, setSnapshot] = useState(data);
  const dirty = data !== snapshot;
  const [lastSaved, setLastSaved] = useState('');
  const [failed, setFailed] = useState(false);
  const [switching, setSwitching] = useState(false);
  const lock = useRef(false);
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [incomplete, setIncomplete] = useState(false);
  const [sortDate, setSortDate] = useState(false);
  const [kind, setKind] = useState<ClaimKindV2>('housingTenant');
  const [auto, setAuto] = useState(true);
  const active = data.creditors.find((c) => c.id === selected) ?? data.creditors[0];
  const count = data.creditors.reduce((n, c) => n + c.claims.length, 0);
  const hasHousing = data.creditors.some((c) => c.claims.some((item) => item.kind === 'housingTenant'));
  const issues = (c: AuctionCreditorV2) =>
    !c.name.trim() ||
    !c.claims.length ||
    result.reviews.some((r) => data.creditors[r.creditorIndex] === c && r.issues.length > 0);
  const visible = data.creditors.filter(
    (c) =>
      (!incomplete || issues(c)) &&
      (!filter || c.claims.some((q) => q.kind === filter)) &&
      [c.name, ...c.claims.map((q) => claimKinds[q.kind])].join(' ').includes(search.trim()),
  );
  const earliest = (c: AuctionCreditorV2) =>
    c.claims
      .map((q) => q.facts.registrationDate?.value)
      .filter(Boolean)
      .sort()[0] || '9999-99-99';
  if (sortDate) visible.sort((a, b) => earliest(a).localeCompare(earliest(b)));
  function resetFilters() {
    setSearch('');
    setFilter('');
    setIncomplete(false);
  }
  function jump(id: string, index = -1, label = '') {
    setSelected(id);
    requestAnimationFrame(() => {
      const root = document.getElementById(index < 0 ? 'editor' : 'claim-' + index);
      const target = Array.from(root?.querySelectorAll('label') || [])
        .find((el) => el.textContent?.startsWith(label))
        ?.querySelector<HTMLElement>('input,select,textarea');
      target?.focus({ preventScroll: true });
      (target || root)?.scrollIntoView({ block: 'center' });
    });
  }
  function replaceDraft(next: AuctionCaseV2) {
    setDraftKey((k) => k + 1);
    setFrozen(null);
    setSavedRevision(null);
    setShowReasons(false);
    setData(next);
    setSnapshot(next);
    setSelected('');
    setKind('housingTenant');
    setSortDate(false);
    resetFilters();
    setLastSaved('');
    setFailed(false);
  }
  useEffect(() => {
    if (!dirty) return;
    function unload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function guard(event: MouseEvent) {
      const link = event.target instanceof Element && event.target.closest('a');
      if (!link || link.target === '_blank' || event.metaKey || event.ctrlKey || link.getAttribute('href')?.startsWith('#'))
        return;
      if (!window.confirm('저장되지 않은 변경사항이 있습니다. 페이지를 떠날까요?')) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', guard, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', guard, true);
    };
  }, [dirty]);
  const newFormat = !!data.rules && !!recordId && savedRevision === null;
  const preserve = newFormat || (!!data.rules && !!recordId && savedRevision !== null && savedRevision !== catalog.revision);
  const blocked = !!data.rules && (!published || !!catalogError);
  const autosave = useEffectEvent(() => saveCase());
  useEffect(() => {
    if (example || preserve || blocked || !auto || !dirty || busy || failed || status !== 'ready') return;
    const timer = setTimeout(() => autosave(), 3000);
    return () => clearTimeout(timer);
  }, [data, auto, dirty, busy, failed, status, example, preserve, blocked]);

  useEffect(() => {
    let active = true;
    fetch('/api/auction-distributions')
      .then(async (response) => {
        if (response.status === 401) {
          if (active) setStatus('guest');
          return;
        }
        if (!response.ok) throw new Error();
        const records: SavedCase[] = await response.json();
        if (active) {
          setSavedCases(records);
          setStatus('ready');
        }
      })
      .catch(() => {
        if (active) setStatus('error');
      });
    return () => {
      active = false;
    };
  }, []);

  function change(update: (current: AuctionCaseV2) => AuctionCaseV2) {
    setData(update);
    setFailed(false);
    setNotice('');
  }
  function updateCase<K extends keyof AuctionCaseV2>(key: K, value: AuctionCaseV2[K]) {
    change((current) => ({ ...current, [key]: value }));
  }
  function updateCreditor(creditorId: string, patch: Partial<AuctionCreditorV2>) {
    change((current) => ({
      ...current,
      creditors: current.creditors.map((creditor) => (creditor.id === creditorId ? { ...creditor, ...patch } : creditor)),
    }));
  }
  function updateClaim(creditorId: string, claimId: string, patch: Partial<AuctionClaimV2>) {
    change((current) => ({
      ...current,
      creditors: current.creditors.map((creditor) =>
        creditor.id !== creditorId
          ? creditor
          : {
              ...creditor,
              claims: creditor.claims.map((claim) => (claim.id === claimId ? { ...claim, ...patch } : claim)),
            },
      ),
    }));
  }
  function updateFact(creditorId: string, claim: AuctionClaimV2, key: string, patch: Partial<Fact>) {
    const existing = claim.facts[key] || { value: '', status: 'unknown', source: '' };
    updateClaim(creditorId, claim.id, { facts: { ...claim.facts, [key]: { ...existing, ...patch } } });
  }
  function changeKind(creditorId: string, claim: AuctionClaimV2, kind: ClaimKindV2) {
    if (kind === claim.kind) return;
    if (
      (Object.keys(claim.facts).length || claim.events.length) &&
      !window.confirm('권리 종류를 바꾸면 종류별 입력과 금액 내역이 초기화됩니다. 계속할까요?')
    )
      return;
    updateClaim(creditorId, claim.id, { kind, facts: {}, events: [] });
  }

  function addCreditor(template?: AuctionCreditorV2) {
    if (data.creditors.length >= 100) {
      setNotice('채권자는 최대 100명까지 저장할 수 있습니다.');
      return;
    }

    if (count + (template?.claims.length || 1) > 200) {
      setNotice('사건당 최대 200건입니다.');
      return;
    }
    const creditor = emptyAuctionCreditorV2(crypto.randomUUID());
    creditor.claims = template?.claims.length ? template.claims.map((q) => newClaim(data, q.kind)) : [newClaim(data, kind)];
    updateCase('creditors', [...data.creditors, creditor]);
    resetFilters();
    jump(creditor.id);
  }
  function addClaim(creditor: AuctionCreditorV2, requested: ClaimKindV2 = kind) {
    const total = data.creditors.reduce((sum, entry) => sum + entry.claims.length, 0);
    if (creditor.claims.length >= 30 || total >= 200) {
      setNotice('채권은 채권자당 30건, 사건당 200건까지 저장할 수 있습니다.');
      return;
    }
    updateCreditor(creditor.id, { claims: [...creditor.claims, newClaim(data, requested)] });

    jump(creditor.id, creditor.claims.length);
  }
  function canReplace(): boolean {
    return !dirty || window.confirm('저장하지 않은 입력이 있습니다. 다른 사건으로 이동할까요?');
  }
  function openExample(n: Example) {
    if (!canReplace()) return;
    replaceDraft(practice(n));
    setRecordId(null);
    setNotice('연습용 사례를 불러왔습니다. 변경 내용은 직접 저장할 수 있습니다.');
    requestAnimationFrame(() => document.getElementById('distribution-statement')?.scrollIntoView({ block: 'start' }));
  }
  function newCase() {
    if (!canReplace()) return;
    replaceDraft(newIntake());
    setRecordId(null);
    setNotice('새 사건을 입력합니다.');
  }
  async function loadCase(id: number) {
    if (!canReplace()) return;
    setBusy(true);
    setSwitching(true);
    setNotice('');
    try {
      const response = await fetch(`/api/auction-distributions/${id}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '사건을 불러오지 못했습니다.');
      const opened = readIntakeRecord(body.data);
      if (!opened) throw new Error('저장 형식이나 자료를 확인하세요. 현재 입력은 유지됩니다.');
      replaceDraft(opened.data);
      setFrozen(opened.report ?? null);
      setSavedRevision(opened.report ? (opened.report.catalogRevision ?? 1) : null);
      setRecordId(id);
      setNotice('사건을 불러왔습니다.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '사건을 불러오지 못했습니다.');
    } finally {
      setBusy(false);
      setSwitching(false);
    }
  }
  useLinkedCase(status === 'ready', savedCases, dirty || busy || recordId !== null, loadCase);

  async function saveCase() {
    const payload = intakeSave(data, published?.revision);
    if (!payload) {
      setFailed(true);
      const invalid = document.querySelector<HTMLElement>('input[aria-invalid="true"]');
      if (invalid) {
        const details = invalid.closest('details');
        if (details) details.open = true;
        invalid.focus({ preventScroll: true });
        invalid.scrollIntoView({ block: 'center' });
      }
      setNotice(blocked ? '관리자 기준표를 먼저 확인하세요.' : '날짜와 금액 형식을 확인하세요.');
      return;
    }
    lock.current = true;
    setBusy(true);
    setNotice('');
    try {
      const overwrite = recordId && !preserve;
      const response = await fetch(overwrite ? `/api/auction-distributions/${recordId}` : '/api/auction-distributions', {
        method: overwrite ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (response.status === 409 && body.catalog) review.setPublished(body.catalog);
      if (!response.ok) throw new Error(body.error || '저장하지 못했습니다.');
      setSavedRevision(data.rules ? catalog.revision : null);
      setFrozen(null);

      setRecordId(body.id);
      setSnapshot(data);
      setFailed(false);
      const now = new Date();
      setLastSaved(now.toLocaleTimeString('ko-KR'));
      setStatus('ready');
      setSavedCases((current) => [
        {
          id: body.id,
          title: data.caseNumber.trim() || data.propertyLabel.trim() || '경매배당 사건',
          court: data.court,
          version: String(payload.version),
          editor: data.editor ?? 'guided',
          updated_at: now.toISOString(),
        },
        ...current.filter((item) => item.id !== body.id),
      ]);
    } catch (error) {
      setFailed(true);
      setNotice(error instanceof Error ? error.message : '저장 실패');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function deleteCase(id: number) {
    if (!window.confirm('이 저장 사건을 삭제할까요? 삭제 후 복구할 수 없습니다.')) return;
    setBusy(true);
    setSwitching(true);
    setNotice('');
    try {
      const response = await fetch(`/api/auction-distributions/${id}`, { method: 'DELETE' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '삭제하지 못했습니다.');
      setSavedCases((current) => current.filter((item) => item.id !== id));
      if (recordId === id) {
        replaceDraft(newIntake());
        setRecordId(null);
      }
      setNotice('저장 사건을 삭제했습니다.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '삭제하지 못했습니다.');
    } finally {
      setBusy(false);
      setSwitching(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-7 px-4 py-7 md:px-7">
      <div>
        <h1 className="text-3xl font-bold">경매배당 자료 입력</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
          채권자별 권리와 증빙을 입력하면 아래 예상 배당표에 계산 결과가 표시됩니다. 실제 배당은 법원의 배당표를 확인하세요.
        </p>
        {published && !catalogError && <CalculationGuide rules={taxRules} db />}
        <details className="mt-3 rounded-lg border border-slate-200 p-3 text-sm">
          <summary className="cursor-pointer font-semibold text-teal-800">배당 길라잡이 연습 사례</summary>
          <p className="my-2 text-slate-600">
            사례를 열면 같은 입력란에 연습용 자료가 채워집니다. 사례는 자동 저장되지 않습니다.
          </p>
          <div className="flex flex-wrap gap-2">
            {([1, 2, 3, 4, 5, 6, '6b', 7] as const).map((n) => (
              <button
                key={n}
                type="button"
                disabled={busy}
                aria-pressed={example === n}
                className={secondaryButton}
                onClick={() => openExample(n)}
              >
                사례 {n} · {exampleNames[n]}
              </button>
            ))}
          </div>
        </details>
      </div>
      <div className="sticky top-[69px] z-20 flex flex-wrap items-center gap-2 border-y border-slate-200 bg-white/95 py-3 text-sm shadow-sm backdrop-blur">
        <strong className="max-w-44 truncate">{data.caseNumber || '새 사건'}</strong>
        <a className="text-blue-700" href="#creditors-heading">
          채권자 {data.creditors.length}
        </a>
        <a className="text-blue-700" href="#analysis">
          채권 분석 {result.issues.length + result.reviews.filter((r) => r.issues.length).length}건 검토
        </a>
        <a className="font-semibold text-teal-800" href="#distribution-statement" onClick={() => setShowReasons(false)}>
          예상 배당표
        </a>
        {hasHousing && (
          <a href="#housing" className="text-teal-700">
            임차인 기준
          </a>
        )}
        <span className="ml-auto text-xs" role="status">
          {failed
            ? '저장 실패'
            : busy
              ? '처리 중…'
              : dirty
                ? '미저장'
                : lastSaved
                  ? '저장됨 ' + lastSaved
                  : recordId
                    ? '불러옴'
                    : '초안'}
        </span>
        {status === 'ready' && !example && !preserve && (
          <label className="text-xs">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> 자동 저장
          </label>
        )}
        <div className="flex gap-2">
          <button type="button" className={secondaryButton} onClick={newCase} disabled={busy}>
            새 사건
          </button>
          <button
            type="button"
            className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            onClick={saveCase}
            disabled={busy || blocked || status === 'guest' || status === 'loading'}
          >
            {busy ? '처리 중…' : preserve ? '사본 저장' : failed ? '다시 저장' : recordId ? '수정 저장' : '초안 저장'}
          </button>
        </div>
        {notice && (
          <p role="status" className="mt-3 rounded-lg bg-white px-3 py-2 text-sm text-slate-700">
            {notice}
          </p>
        )}
      </div>
      <section className="rounded-xl bg-slate-50 p-4 text-sm">
        {status === 'loading' && <p className="mt-3 text-sm text-slate-500">저장 목록을 불러오는 중입니다.</p>}
        {status === 'guest' && (
          <p className="mt-3 text-sm text-slate-600">
            <Link href="/auth/login" className="text-blue-700 underline">
              로그인
            </Link>
            하면 사건을 저장할 수 있습니다. 비회원 입력은 이 화면에서만 유지됩니다.
          </p>
        )}
        {status === 'error' && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            저장 목록을 불러오지 못했습니다. 입력은 계속할 수 있습니다.
          </p>
        )}

        {status === 'ready' && !example && !preserve && (
          <p>자동 저장을 켜면 입력을 멈춘 뒤 3초 후 현재 사건에 저장합니다.</p>
        )}
        {newFormat && <p role="alert">이전 형식의 초안을 보존합니다. 현재 사건은 사본으로 저장하세요.</p>}
        {preserve && !newFormat && (
          <p role="alert">
            저장 당시 기준표 v{savedRevision}과 현재 기준표 v{catalog.revision}이 다릅니다. 원본을 유지하고 직접 사본을
            저장하세요.
          </p>
        )}
        <details>
          <summary className="cursor-pointer font-semibold">저장된 사건 {savedCases.length}건</summary>
          {status === 'ready' &&
            (savedCases.length ? (
              <ul className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                {savedCases.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <div>
                      <span className="font-semibold">{item.title}</span>
                      <span className="ml-2 text-slate-500">
                        {item.version === '3' ? '계산 저장본' : item.version === '2' ? '입력 초안' : '기존 단순 계산'}
                      </span>
                      {recordId === item.id && (
                        <span className="ml-2 text-blue-700">현재 사건{dirty ? ' · 미저장 변경' : ''}</span>
                      )}
                    </div>
                    <div className="flex gap-3">
                      {item.version === '2' || item.version === '3' ? (
                        <>
                          <button
                            type="button"
                            className="text-blue-700 underline"
                            disabled={busy}
                            onClick={() => loadCase(item.id)}
                          >
                            불러오기
                          </button>
                          <button
                            type="button"
                            className="text-red-700 underline"
                            disabled={busy}
                            onClick={() => deleteCase(item.id)}
                          >
                            삭제
                          </button>
                        </>
                      ) : (
                        <Link href="/auction-distribution/simple" className="text-blue-700 underline">
                          기존 단순 사건 열기
                        </Link>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-slate-500">저장된 경매배당 사건이 없습니다.</p>
            ))}
        </details>
      </section>
      <fieldset disabled={switching} className="min-w-0 space-y-6" key={draftKey}>
        <section className="rounded-xl border border-slate-200 p-5 md:p-6" aria-labelledby="case-heading">
          <h2 id="case-heading" className="text-xl font-bold">
            1. 사건과 부동산
          </h2>
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            <Field label="법원" value={data.court} onChange={(value) => updateCase('court', value)} />
            <Field label="사건번호" value={data.caseNumber} onChange={(value) => updateCase('caseNumber', value)} />
            <Field
              label="소재지"
              value={data.location}
              onChange={(value) =>
                change((current) => ({
                  ...current,
                  location: value,
                  priorityRegion: current.priorityRegion === 'manual' ? 'manual' : '',
                }))
              }
            />
            <SelectField
              label="건물 유형"
              value={data.buildingType}
              options={[
                { value: '', label: '미확인' },
                { value: 'housing', label: '주택' },
                { value: 'commercial', label: '상가건물' },
                { value: 'other', label: '기타' },
              ]}
              onChange={(value) => updateCase('buildingType', value as AuctionCaseV2['buildingType'])}
            />
            <Field label="채무자" value={data.debtorName} onChange={(value) => updateCase('debtorName', value)} />
            <Field
              label="매각대금"
              type="money"
              value={data.salePrice}
              onChange={(value) => updateCase('salePrice', value)}
            />
            <Field
              label="기타 배당재원"
              type="money"
              value={data.otherProceeds}
              onChange={(value) => updateCase('otherProceeds', value)}
            />
            <Field
              label="집행비용"
              type="money"
              value={data.enforcementCost}
              onChange={(value) => updateCase('enforcementCost', value)}
            />
          </div>
          <details className="mt-4 border-t pt-4">
            <summary className="cursor-pointer text-sm font-semibold">
              경매 일정 · 배당요구 종기 · 소유권 및 지분 상세
            </summary>
            <div className="mt-5 grid gap-4 md:grid-cols-3">
              <SelectField
                label="경매 종류"
                value={data.auctionType}
                options={[
                  { value: '', label: '미확인' },
                  { value: 'compulsory', label: '강제경매' },
                  { value: 'security', label: '담보권 실행' },
                ]}
                onChange={(value) => updateCase('auctionType', value as AuctionCaseV2['auctionType'])}
              />
              <Field
                label="경매신청인"
                value={data.applicantName}
                onChange={(value) => updateCase('applicantName', value)}
              />
              <Field
                label="부동산 표시"
                value={data.propertyLabel}
                onChange={(value) => updateCase('propertyLabel', value)}
              />
              <Field label="현재 소유자" value={data.ownerName} onChange={(value) => updateCase('ownerName', value)} />
              <Field
                label="첫 경매개시결정 등기일"
                type="date"
                value={data.firstRegistrationDate}
                onChange={(value) => updateCase('firstRegistrationDate', value)}
              />
              <Field
                label="배당요구 종기"
                type="date"
                value={data.demandDeadline}
                onChange={(value) => updateCase('demandDeadline', value)}
              />
              <Field
                label="매각대금 지급일"
                type="date"
                value={data.salePaymentDate}
                onChange={(value) => updateCase('salePaymentDate', value)}
              />
              <Field
                label="배당기일"
                type="date"
                value={data.distributionDate}
                onChange={(value) => updateCase('distributionDate', value)}
              />
              <SelectField
                label="공유지분 사건"
                value={data.coOwned}
                options={[
                  { value: '', label: '미확인' },
                  { value: 'yes', label: '예' },
                  { value: 'no', label: '아니오' },
                ]}
                onChange={(value) => updateCase('coOwned', value as AuctionCaseV2['coOwned'])}
              />
              {(data.coOwned === 'yes' || data.shareDetails) && (
                <Field
                  label="공유지분·지분별 소유자"
                  value={data.shareDetails}
                  onChange={(value) => updateCase('shareDetails', value)}
                />
              )}{' '}
              <Field
                label="전 소유자"
                value={data.previousOwnerName}
                onChange={(value) => updateCase('previousOwnerName', value)}
              />
              <Field
                label="소유권 이전일"
                type="date"
                value={data.ownershipTransferDate}
                onChange={(value) => updateCase('ownershipTransferDate', value)}
              />
            </div>
          </details>{' '}
        </section>
        <div id="housing" className="scroll-mt-44">
          <CaseBasis data={data} updateCase={updateCase} review={review} frozen={frozen} />
        </div>
        <section className="space-y-4" aria-labelledby="creditors-heading">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="creditors-heading" style={{ scrollMarginTop: 190 }} className="text-xl font-bold">
                2. 채권자와 권리·채권
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                새 권리의 채무자와 금액 산정일은 사건 채무자와 배당기일에서 가져옵니다. 조세는 세액 건별로 입력하세요.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-2 rounded-xl bg-blue-50 p-4">
            <SelectField
              label="추가할 권리 종류"
              value={kind}
              options={Object.entries(claimKinds).map(([value, label]) => ({ value, label }))}
              onChange={(v) => setKind(v as ClaimKindV2)}
            />
            <button
              type="button"
              className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-bold text-white"
              onClick={() => addCreditor()}
            >
              + 채권자 추가
            </button>
            {active && (
              <button type="button" className={secondaryButton} onClick={() => addClaim(active)}>
                + {active.name || '선택한 채권자'}에게 권리 추가
              </button>
            )}
          </div>
          {!data.creditors.length && (
            <p className="rounded-xl border border-dashed border-slate-300 px-5 py-7 text-center text-sm text-slate-500">
              채권자를 추가해 권리별 사실을 입력하세요.
            </p>
          )}

          {active && (
            <div className="grid items-start gap-4 xl:grid-cols-[270px_minmax(0,1fr)]">
              <aside className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm xl:sticky xl:top-44">
                <div className="flex justify-between font-bold">
                  채권자 {visible.length} / {data.creditors.length}
                  <button
                    type="button"
                    className="text-blue-700"
                    onClick={() => {
                      resetFilters();
                      setSortDate(false);
                    }}
                  >
                    초기화
                  </button>
                </div>
                <input
                  aria-label="채권자 검색"
                  className={inputClass}
                  placeholder="이름 또는 권리 검색"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <select
                  aria-label="권리별 필터"
                  className={inputClass}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="">모든 권리</option>
                  {Object.entries(claimKinds).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <div className="flex justify-between text-xs">
                  <label>
                    <input type="checkbox" checked={incomplete} onChange={(e) => setIncomplete(e.target.checked)} /> 입력
                    필요만
                  </label>
                  <label>
                    <input type="checkbox" checked={sortDate} onChange={(e) => setSortDate(e.target.checked)} /> 등기일순
                  </label>
                </div>
                <div className="max-h-56 space-y-2 overflow-auto xl:max-h-[calc(100vh-410px)]">
                  {!visible.length && <p>조건에 맞는 채권자가 없습니다.</p>}
                  {visible.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      aria-pressed={active === c}
                      onClick={() => jump(c.id)}
                      className={
                        'block w-full rounded-lg border p-3 text-left ' +
                        (c === active ? 'border-blue-600 bg-blue-50' : 'border-slate-200 bg-white')
                      }
                    >
                      <span className="float-right text-xs text-amber-800">{issues(c) ? '입력 필요' : ''}</span>
                      <strong className="break-all">{c.name || '채권자 ' + (data.creditors.indexOf(c) + 1)}</strong>
                      {c.claims.map((q) => {
                        const amount =
                          q.facts.depositAmount?.value ||
                          q.facts.collectionAmount?.value ||
                          q.facts.securedPrincipal?.value ||
                          analysis?.rows.find((r) => r.claim === q)?.wage?.principal?.toString() ||
                          q.claimedPrincipal;
                        const title =
                          q.kind === 'mortgage' && q.facts.mortgageType?.value
                            ? q.facts.mortgageType.value === 'maximum'
                              ? '근저당권 원금'
                              : '저당권 원금'
                            : claimKinds[q.kind];
                        return (
                          <span key={q.id} className="block break-words text-xs leading-5 text-slate-600">
                            {title} · {amount ? won(BigInt(amount)) : '금액 미입력'}
                          </span>
                        );
                      })}
                    </button>
                  ))}
                </div>
              </aside>
              <div id="editor" className="min-w-0 scroll-mt-48">
                {data.creditors.map(
                  (creditor, creditorIndex) =>
                    creditor === active && (
                      <article
                        key={creditor.id}
                        className="space-y-5 rounded-xl border border-slate-200 p-5 md:p-5"
                        aria-label={`${creditorIndex + 1}번째 채권자`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="text-lg font-bold">채권자 {creditorIndex + 1}</h3>
                          <button
                            type="button"
                            className="text-sm text-red-700 underline"
                            onClick={() => {
                              if (window.confirm('채권자와 그 채권을 삭제할까요?'))
                                updateCase(
                                  'creditors',
                                  data.creditors.filter((item) => item.id !== creditor.id),
                                );
                            }}
                          >
                            채권자 삭제
                          </button>
                        </div>
                        <div className="max-w-md">
                          <Field
                            label="채권자명 또는 기관명"
                            value={creditor.name}
                            maxLength={200}
                            onChange={(value) => updateCreditor(creditor.id, { name: value })}
                          />
                        </div>
                        <button
                          type="button"
                          className="text-sm text-blue-700 underline"
                          onClick={() => addCreditor(creditor)}
                        >
                          권리 구성만 복사해 새 채권자 등록
                        </button>
                        {result && (
                          <TaxRows
                            data={data}
                            catalog={catalog}
                            creditor={creditor}
                            updateFact={updateFact}
                            addClaim={addClaim}
                          />
                        )}{' '}
                        <div className="flex flex-wrap gap-2">
                          {creditor.claims.map((q, j) =>
                            missing(q).map((label) => (
                              <button
                                type="button"
                                key={q.id + label}
                                onClick={() => jump(creditor.id, j, label)}
                                className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-900"
                              >
                                권리 {j + 1} · {label} 확인 →
                              </button>
                            )),
                          )}
                        </div>
                        {creditor.claims.map((claim, claimIndex) => (
                          <div
                            id={'claim-' + claimIndex}
                            key={claim.id}
                            className="rounded-xl border border-blue-100 bg-blue-50/30 p-4 md:p-5"
                            aria-label={`${creditorIndex + 1}번째 채권자의 ${claimIndex + 1}번째 권리`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="font-bold">권리·채권 {claimIndex + 1}</h4>
                              <button
                                type="button"
                                className="text-sm text-red-700 underline"
                                onClick={() => {
                                  if (window.confirm('이 권리·채권의 입력을 삭제할까요?'))
                                    updateCreditor(creditor.id, {
                                      claims: creditor.claims.filter((item) => item.id !== claim.id),
                                    });
                                }}
                              >
                                권리 삭제
                              </button>
                            </div>
                            <div className="mt-4 grid gap-4 md:grid-cols-3">
                              <SelectField
                                label="권리 종류"
                                value={claim.kind}
                                options={Object.entries(claimKinds).map(([value, label]) => ({ value, label }))}
                                onChange={(value) => changeKind(creditor.id, claim, value as ClaimKindV2)}
                              />
                              {unified && (
                                <Field
                                  label="채권 식별번호 (중복 확인)"
                                  placeholder="같은 채권은 같은 번호"
                                  maxLength={100}
                                  value={claim.debtKey || ''}
                                  onChange={(debtKey) => updateClaim(creditor.id, claim.id, { debtKey })}
                                />
                              )}
                              <Field
                                label="채무자·납세자"
                                value={claim.debtorName}
                                maxLength={200}
                                onChange={(value) => updateClaim(creditor.id, claim.id, { debtorName: value })}
                              />
                              {claim.demandDate && (
                                <>
                                  {' '}
                                  <SelectField
                                    label="배당 참가 경로"
                                    value={claim.participationRoute}
                                    options={[
                                      { value: '', label: '미확인' },
                                      { value: 'auction', label: '경매신청' },
                                      { value: 'demand', label: '배당요구' },
                                      { value: 'registration', label: '선행 등기' },
                                      { value: 'other', label: '기타' },
                                    ]}
                                    onChange={(value) =>
                                      updateClaim(creditor.id, claim.id, {
                                        participationRoute: value as AuctionClaimV2['participationRoute'],
                                      })
                                    }
                                  />
                                  <Field
                                    label={claim.kind === 'wage' ? '신고 원금 (선택 · 대위 지급 전)' : '신고 원금'}
                                    type="money"
                                    value={claim.claimedPrincipal}
                                    onChange={(value) => updateClaim(creditor.id, claim.id, { claimedPrincipal: value })}
                                  />
                                  <Field
                                    label="금액 산정 기준일"
                                    type="date"
                                    value={claim.amountAsOf}
                                    onChange={(value) => updateClaim(creditor.id, claim.id, { amountAsOf: value })}
                                  />
                                  <Field
                                    label="배당요구일"
                                    type="date"
                                    value={claim.demandDate}
                                    onChange={(value) => updateClaim(creditor.id, claim.id, { demandDate: value })}
                                  />
                                </>
                              )}{' '}
                            </div>

                            <div className="mt-2 flex flex-wrap gap-3 text-xs text-blue-700">
                              {data.debtorName && data.debtorName.length <= 200 && data.debtorName !== claim.debtorName && (
                                <button
                                  type="button"
                                  onClick={() => updateClaim(creditor.id, claim.id, { debtorName: data.debtorName })}
                                >
                                  사건 채무자 가져오기
                                </button>
                              )}
                              {data.distributionDate && claim.amountAsOf !== data.distributionDate && (
                                <button
                                  type="button"
                                  onClick={() => updateClaim(creditor.id, claim.id, { amountAsOf: data.distributionDate })}
                                >
                                  배당기일을 산정일로 사용
                                </button>
                              )}
                              {claim.facts.depositAmount?.value &&
                                claim.claimedPrincipal !== claim.facts.depositAmount.value && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateClaim(creditor.id, claim.id, {
                                        claimedPrincipal: claim.facts.depositAmount.value,
                                      })
                                    }
                                  >
                                    {claim.claimedPrincipal ? '신고 원금과 다릅니다 · ' : ''}보증금을 신고 원금으로 가져오기
                                  </button>
                                )}
                            </div>
                            {!detailedKind(claim.kind) ? (
                              <>
                                {' '}
                                {unified && (
                                  <CalculationInfo kind={claim.kind} items={taxRules.filter((t) => t.kind === claim.kind)} />
                                )}
                                <CaseFacts
                                  data={data}
                                  catalog={catalog}
                                  creditor={creditor}
                                  claim={claim}
                                  updateFact={updateFact}
                                />
                              </>
                            ) : (
                              <>
                                {' '}
                                <CalculationInfo kind={claim.kind} row={analysis?.rows.find((r) => r.claim === claim)} />
                                {claim.kind === 'mortgage' ? (
                                  <MortgageReview
                                    data={data}
                                    claim={claim}
                                    update={(key, patch) => updateFact(creditor.id, claim, key, patch)}
                                  />
                                ) : (
                                  <div className="mt-5">
                                    <h5 className="font-semibold">{claimKinds[claim.kind]} 추가 항목</h5>

                                    {claim.kind === 'wage' && (
                                      <div className="mt-3 space-y-3 rounded-lg bg-blue-50 p-3 text-sm">
                                        <p>
                                          체불 임금등·사업주 확인서나 확정판결과 급여명세서 등으로 확인한 금액을 근로자별로
                                          입력하세요. 최우선분과 그 밖의 금액은 중복 없이 대위 지급 전 기준으로 구분하세요.
                                        </p>
                                        <p>
                                          공단 대지급금은 해당 근로자의 대위 지급액에만 기록하세요. 공단을 별도 채권자로 중복
                                          등록하지 마세요.
                                        </p>
                                        <div className="grid gap-3 md:grid-cols-3">
                                          {' '}
                                          <Field
                                            label="증빙 종류"
                                            value={claim.evidenceType}
                                            maxLength={200}
                                            onChange={(value) => updateClaim(creditor.id, claim.id, { evidenceType: value })}
                                            placeholder="등기사항증명서, 배당요구서 등"
                                          />
                                          <Field
                                            label="증빙 작성일"
                                            type="date"
                                            value={claim.evidenceDate}
                                            onChange={(value) => updateClaim(creditor.id, claim.id, { evidenceDate: value })}
                                          />
                                          <Field
                                            label="증빙 제출일"
                                            type="date"
                                            value={claim.evidenceSubmittedDate}
                                            onChange={(value) =>
                                              updateClaim(creditor.id, claim.id, { evidenceSubmittedDate: value })
                                            }
                                          />
                                        </div>
                                        <button
                                          type="button"
                                          className={secondaryButton}
                                          onClick={() => {
                                            const facts = { ...claim.facts };
                                            for (const key of wageAmounts)
                                              if (!facts[key]?.value)
                                                facts[key] = { value: '0', status: 'unknown', source: '' };
                                            updateClaim(creditor.id, claim.id, { facts });
                                          }}
                                        >
                                          비어 있는 임금 금액을 0원으로 입력
                                        </button>
                                      </div>
                                    )}
                                    <p className="mt-1 text-xs text-slate-600">
                                      각 항목의 확인 상태와 자료 출처를 함께 남기세요.
                                    </p>
                                    <div className="mt-3 grid gap-3 lg:grid-cols-2">
                                      {claimFields[claim.kind]
                                        .filter((def) => {
                                          if (claim.kind === 'wage') return visibleWageField(claim, def.key);
                                          if (claim.kind === 'general') {
                                            if (def.key === 'extension') return claim.facts.limited?.value === 'yes';
                                            if (['interestStart', 'interestEnd', 'interestRate'].includes(def.key))
                                              return (
                                                claim.facts.calculateInterest?.value === 'yes' ||
                                                !!claim.facts[def.key]?.value
                                              );
                                            if (['interestAllowed', 'costAllowed', 'calculateInterest'].includes(def.key))
                                              return claim.facts.principalOnly?.value !== 'yes';
                                          }
                                          if (claim.kind === 'provisional' && def.key === 'openingReceipt')
                                            return (
                                              !!data.firstRegistrationDate &&
                                              data.firstRegistrationDate === claim.facts.registrationDate?.value
                                            );
                                          return true;
                                        })

                                        .map((definition) => (
                                          <FactField
                                            key={definition.key}
                                            definition={definition}
                                            fact={claim.facts[definition.key]}
                                            onChange={(patch) => updateFact(creditor.id, claim, definition.key, patch)}
                                          />
                                        ))}
                                    </div>
                                  </div>
                                )}
                                {analysis && claim.kind === 'wage' && (
                                  <WageCard row={analysis.rows.find((r) => r.claim === claim)!} />
                                )}
                                {analysis && (claim.kind === 'general' || claim.kind === 'provisional') && (
                                  <UnsecuredCard row={analysis.rows.find((row) => row.claim === claim)!} />
                                )}
                              </>
                            )}
                            <details className="mt-4 rounded-lg border border-slate-200 bg-white p-3">
                              <summary className="cursor-pointer text-sm font-semibold">
                                이자 · 비용 · 신청 내역 · 증빙 및 메모 (금액 내역 {claim.events.length}건)
                              </summary>
                              <div className="mt-4 grid gap-4 md:grid-cols-3">
                                <Field
                                  label="신고 이자·지연손해금"
                                  type="money"
                                  value={claim.claimedInterest}
                                  onChange={(value) => updateClaim(creditor.id, claim.id, { claimedInterest: value })}
                                />
                                <Field
                                  label="신고 비용"
                                  type="money"
                                  value={claim.claimedCosts}
                                  onChange={(value) => updateClaim(creditor.id, claim.id, { claimedCosts: value })}
                                />
                                <Field
                                  label="최초 신청액"
                                  type="money"
                                  value={claim.initialRequestedAmount}
                                  onChange={(value) => updateClaim(creditor.id, claim.id, { initialRequestedAmount: value })}
                                />
                                <Field
                                  label="후속 채권계산서 금액"
                                  type="money"
                                  value={claim.laterStatementAmount}
                                  onChange={(value) => updateClaim(creditor.id, claim.id, { laterStatementAmount: value })}
                                />
                                <Field
                                  label="채권계산서 제출일"
                                  type="date"
                                  value={claim.laterStatementDate}
                                  onChange={(value) => updateClaim(creditor.id, claim.id, { laterStatementDate: value })}
                                />
                                <Field
                                  label="경매신청일"
                                  type="date"
                                  value={claim.auctionApplicationDate}
                                  onChange={(value) => updateClaim(creditor.id, claim.id, { auctionApplicationDate: value })}
                                />
                                <Field
                                  label="권리신고일"
                                  type="date"
                                  value={claim.rightReportDate}
                                  onChange={(value) => updateClaim(creditor.id, claim.id, { rightReportDate: value })}
                                />
                              </div>
                              <div className="mt-5 rounded-lg border border-slate-200 bg-white p-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <h5 className="font-semibold">시점별 금액 내역</h5>
                                    <p className="mt-1 text-xs text-slate-500">
                                      {!detailedKind(claim.kind)
                                        ? '증액 보증금은 새 확정일자와 증빙을 함께 기록하세요.'
                                        : claim.kind === 'mortgage'
                                          ? '추가 대출 잔존 원금은 실제 원금에 이미 포함된 금액입니다. 발생일을 기준으로 확정 후 잔액만 차감합니다.'
                                          : '보증금 증액, 임금 발생 기간, 대위변제 등은 건별로 기록합니다. 공통 신고액과 자동 합산하지 않습니다.'}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    className={secondaryButton}
                                    onClick={() => {
                                      if (claim.events.length >= 100) {
                                        setNotice('금액 내역은 채권당 100건까지 저장할 수 있습니다.');
                                        return;
                                      }
                                      updateClaim(creditor.id, claim.id, {
                                        events: [
                                          ...claim.events,
                                          {
                                            id: crypto.randomUUID(),
                                            kind: eventsFor(claim.kind)[0],
                                            amount: '',
                                            date: '',
                                            note: '',
                                            source: '',
                                          },
                                        ],
                                      });
                                    }}
                                  >
                                    + 내역 추가
                                  </button>
                                </div>
                                {claim.events.map((event, eventIndex) => (
                                  <div
                                    key={event.id}
                                    className="mt-3 grid gap-3 rounded-lg border border-slate-200 p-3 md:grid-cols-5"
                                    aria-label={`${eventIndex + 1}번째 금액 내역`}
                                  >
                                    <SelectField
                                      label="내역 종류"
                                      value={event.kind}
                                      options={eventsFor(claim.kind).map((value) => ({
                                        value,
                                        label: eventKinds[value],
                                      }))}
                                      onChange={(value) =>
                                        updateClaim(creditor.id, claim.id, {
                                          events: claim.events.map((item) =>
                                            item.id === event.id ? { ...item, kind: value as ClaimEvent['kind'] } : item,
                                          ),
                                        })
                                      }
                                    />
                                    <Field
                                      label="금액"
                                      type="money"
                                      value={event.amount}
                                      onChange={(value) =>
                                        updateClaim(creditor.id, claim.id, {
                                          events: claim.events.map((item) =>
                                            item.id === event.id ? { ...item, amount: value } : item,
                                          ),
                                        })
                                      }
                                    />
                                    <Field
                                      label="기준일"
                                      type="date"
                                      value={event.date}
                                      onChange={(value) =>
                                        updateClaim(creditor.id, claim.id, {
                                          events: claim.events.map((item) =>
                                            item.id === event.id ? { ...item, date: value } : item,
                                          ),
                                        })
                                      }
                                    />
                                    <Field
                                      label="내용"
                                      value={event.note}
                                      onChange={(value) =>
                                        updateClaim(creditor.id, claim.id, {
                                          events: claim.events.map((item) =>
                                            item.id === event.id ? { ...item, note: value } : item,
                                          ),
                                        })
                                      }
                                    />
                                    <div>
                                      <Field
                                        label="출처"
                                        value={event.source}
                                        onChange={(value) =>
                                          updateClaim(creditor.id, claim.id, {
                                            events: claim.events.map((item) =>
                                              item.id === event.id ? { ...item, source: value } : item,
                                            ),
                                          })
                                        }
                                      />
                                      <button
                                        type="button"
                                        className="mt-2 text-xs text-red-700 underline"
                                        onClick={() =>
                                          updateClaim(creditor.id, claim.id, {
                                            events: claim.events.filter((item) => item.id !== event.id),
                                          })
                                        }
                                      >
                                        내역 삭제
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                              <div className="mt-5 grid gap-4 md:grid-cols-3">
                                {(!unified || claim.kind !== 'wage') && (
                                  <>
                                    {' '}
                                    <Field
                                      label="증빙 종류"
                                      value={claim.evidenceType}
                                      maxLength={200}
                                      onChange={(value) => updateClaim(creditor.id, claim.id, { evidenceType: value })}
                                      placeholder="등기사항증명서, 배당요구서 등"
                                    />
                                    <Field
                                      label="증빙 작성일"
                                      type="date"
                                      value={claim.evidenceDate}
                                      onChange={(value) => updateClaim(creditor.id, claim.id, { evidenceDate: value })}
                                    />
                                    <Field
                                      label="증빙 제출일"
                                      type="date"
                                      value={claim.evidenceSubmittedDate}
                                      onChange={(value) =>
                                        updateClaim(creditor.id, claim.id, { evidenceSubmittedDate: value })
                                      }
                                    />
                                  </>
                                )}
                                <div className="md:col-span-3">
                                  <Field
                                    label="검토 메모"
                                    type="memo"
                                    maxLength={2000}
                                    value={claim.notes}
                                    onChange={(value) => updateClaim(creditor.id, claim.id, { notes: value })}
                                  />
                                </div>
                              </div>

                              {claim.evidenceType.trim() && (
                                <button
                                  type="button"
                                  className={secondaryButton}
                                  onClick={() => {
                                    const facts = Object.fromEntries(
                                      Object.entries(claim.facts).map(([key, f]) => [
                                        key,
                                        f.value && !f.source ? { ...f, source: claim.evidenceType } : f,
                                      ]),
                                    );
                                    updateClaim(creditor.id, claim.id, { facts });
                                  }}
                                >
                                  입력된 추가 항목의 빈 출처에 증빙 종류 일괄 적용
                                </button>
                              )}
                            </details>
                          </div>
                        ))}
                        <div className="flex flex-wrap items-end gap-2">
                          <SelectField
                            label="같은 채권자에게 추가"
                            value={kind}
                            options={Object.entries(claimKinds).map(([value, label]) => ({ value, label }))}
                            onChange={(v) => setKind(v as ClaimKindV2)}
                          />
                          <button type="button" className={secondaryButton} onClick={() => addClaim(creditor)}>
                            + 권리·채권 추가
                          </button>

                          {visible.includes(creditor) && visible.indexOf(creditor) < visible.length - 1 && (
                            <button
                              type="button"
                              className={secondaryButton}
                              onClick={() => jump(visible[visible.indexOf(creditor) + 1].id)}
                            >
                              다음 채권자 →
                            </button>
                          )}
                        </div>
                      </article>
                    ),
                )}
              </div>
            </div>
          )}
        </section>

        {result && (
          <section id="analysis" className="scroll-mt-48">
            <div id="distribution-statement" className="scroll-mt-48">
              {showReasons && (
                <button className={secondaryButton} onClick={() => setShowReasons(false)}>
                  배당표로 돌아가기
                </button>
              )}
              <DistributionReport
                data={data}
                result={result}
                showDraft={!showReasons}
                edit={(i) => jump(data.creditors[i].id)}
                navigate={(step) => {
                  setShowReasons(step === 2);
                  document
                    .getElementById(['case-heading', 'creditors-heading', 'analysis', 'analysis'][step])
                    ?.scrollIntoView({ block: 'center' });
                }}
              />
            </div>
          </section>
        )}
      </fieldset>{' '}
    </div>
  );
}
