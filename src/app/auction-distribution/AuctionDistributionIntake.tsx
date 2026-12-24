'use client';

import './workspace.css';
import { PoolFields, PoolLinks } from './PoolFields';
import { DistributionPreview } from './DistributionPreview';
import { initialExtraFund, shareGuide, sumFunds, syncOtherProceeds } from './caseForm';
import { fundDifference, fundLabels } from './distributionSheet';
import { useAuth } from '@/components/auth/AuthProvider';
import { useLinkedCase } from './useLinkedCase';
import { applications, participation } from '@/lib/auction/participation';
import { seizureFields } from '@/lib/auction/seizure';
import { practice } from '@/lib/auction/examples';
import { DistributionReport } from './DistributionReport';
import { LessonList, LessonReview } from './Practice';
import { lessonNumber, newRules, region, zones, type Example } from '@/lib/auction/rules';
import { claimList, copyClaim, nextWorker, removeClaim, renameClaim, taxItem } from './claimEditor';
import {
  derivativeKindLabel,
  findParentMortgage,
  linkedDerivatives,
  makeParentRef,
  type DerivativeKind,
} from '@/lib/auction/derivative';
import { SurplusFields } from './SurplusFields';
import { intakeSave, readIntakeRecord, newIntake, stripSample, type StoredReport } from '@/lib/auction/intake';
import { CaseBasis, CaseFacts, TaxRows, useCaseReview } from './CaseBasis';

import { resolveRuleDate } from '@/lib/auction/prepare';
import { supportedClaimKinds } from './intakeDefaults';
import { useEffect, useMemo, useState, useRef } from 'react';
import { CalculationGuide } from './CalculationInfo';
import { active as effective } from '@/lib/auction/standards';
import type { TaxRule } from '@/lib/tax-review';
import { WageFields } from './WageFields';
import MortgageReview from './MortgageReview';

import {
  Field,
  FactField,
  SelectField,
  won,
  inputClass,
  secondaryButton,
  primaryButton,
  dangerButton,
} from './IntakeFields';

import { claimPosition, copyTaxFields, amountLabel, badClaimAmounts, caseGuide, claimGuide, invalidAmount } from './inputGuide';
import { MissingLabels } from './IntakeFields';
import { newClaim } from '@/lib/auction-intake';
import Link from 'next/link';
import {
  claimEventKinds,
  claimFields,
  distributionNotesLimit,
  propertyLabelLimit,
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

import {
  collectDistributionDateOptions,
  filterAndSortSavedCases,
  UNSET_DISTRIBUTION_DATE,
  type SavedCase,
  type SavedCaseSort,
} from './savedCasesFilter';

type StepTab = 'case' | 'creditors' | 'report';

const quickAddKinds: readonly { kind: ClaimKindV2; label: string }[] = [
  { kind: 'mortgage', label: '근저당' },
  { kind: 'housingTenant', label: '주택임차' },
  { kind: 'nationalTax', label: '국세' },
  { kind: 'localTax', label: '지방세' },
  { kind: 'provisional', label: '가압류' },
  { kind: 'general', label: '일반채권' },
  { kind: 'wage', label: '임금' },
];
const extraAddKinds: readonly ClaimKindV2[] = [
  'securityRegistration',
  'pledgeSubrogation',
  'commercialTenant',
  'jeonse',
  'publicCharge',
];

export default function AuctionDistributionIntake() {
  const { user: authUser } = useAuth();
  const [extraFund, setExtraFund] = useState<string>('');
  const [sameOwner, setSameOwner] = useState(false);
  const [data, setData] = useState<AuctionCaseV2>(newIntake);
  const review = useCaseReview(data);
  const { prepared, result, catalog } = review;
  const [frozen, setFrozen] = useState<StoredReport | null>(null);
  const [savedRevision, setSavedRevision] = useState<number | null>(null);
  const [showReasons, setShowReasons] = useState(false);

  const [step, setStep] = useState<StepTab>('case');
  const [activeClaimIdx, setActiveClaimIdx] = useState(0);
  const [showPreview, setShowPreview] = useState(false);
  const difference = fundDifference(data);
  const excessDetails = difference < 0n;
  const details = fundLabels.map((_, i) => data.fundDetails?.[i] ?? '');
  function editFunds(fundDetails: string[], extra = extraFund) {
    setExtraFund(extra);
    change((c) => ({
      ...c,
      fundDetails,
      otherProceeds: sumFunds(fundDetails, extra),
    }));
  }
  const [showLoadModal, setShowLoadModal] = useState(false);
  const [showExampleModal, setShowExampleModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [loadSearch, setLoadSearch] = useState('');
  const [loadDateFilter, setLoadDateFilter] = useState('');
  const [loadSort, setLoadSort] = useState<SavedCaseSort>('updated');

  const example = data.rules?.sample || data.exampleNumber;

  const unified = data.editor === 'unified';
  const detailedKind = (kind: ClaimKindV2) => unified && usesClaimReview(kind);

  const eventsFor = (kind: ClaimKindV2) => (detailedKind(kind) ? claimEventKinds : guidedEventKinds)[kind];
  const taxRules: TaxRule[] = catalog.entries.flatMap((e) =>
    (e.kind === 'nationalTax' || e.kind === 'localTax') && effective(e, prepared.rules?.date || '')
      ? [{ kind: e.kind, item: e.key, property: e.classification === 'candidate', revision: 'v' + catalog.revision }]
      : [],
  );

  const [recordId, setRecordId] = useState<number | null>(null);
  const [savedCases, setSavedCases] = useState<SavedCase[]>([]);
  const [status, setStatus] = useState<'loading' | 'guest' | 'ready' | 'error'>(authUser ? 'loading' : 'guest');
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
  const [showListFilter, setShowListFilter] = useState(false);

  const applicants = applications(data);
  const active = data.creditors.find((c) => c.id === selected) ?? data.creditors[0];
  const activeCreditorIndex = active ? data.creditors.indexOf(active) : -1;
  const currentClaimIdx = active ? Math.min(activeClaimIdx, Math.max(0, active.claims.length - 1)) : 0;
  const activeClaim = active?.claims[currentClaimIdx];
  const preparedCreditor = activeCreditorIndex >= 0 ? prepared.creditors[activeCreditorIndex] : undefined;
  const preparedClaim = preparedCreditor?.claims[currentClaimIdx];
  const activeRow = result.detailed?.find(row => row.claim === preparedClaim);
  const count = data.creditors.reduce((n, c) => n + c.claims.length, 0);
  const effectiveDate = resolveRuleDate(data).date;
  const selectedZone = data.rules?.zone || region(data.location, effectiveDate, review.catalog) || '';
  const zoneOptions = [
    { value: '', label: '선택하세요' },
    ...zones
      .filter(([id]) => id !== '')
      .map(([value, label]) => ({
        value,
        label: value === 'dense' ? '과밀억제권역 (서울 제외 · 수원·성남·부천·인천 일부 등)' : label,
      })),
    ...(selectedZone && !zones.some(([id]) => id === selectedZone)
      ? [{ value: selectedZone, label: data.location || selectedZone }]
      : []),
  ];

  const reviewsByKey = new Map(result.reviews.map(r=>[r.key,r]));
  const recipients = data.surplusRecipients ?? [];
  const shares = shareGuide(recipients);
  const staleShare = data.coOwned === 'no' && !!data.shareDetails.trim();
  const caseMissing = [
    ...caseGuide(data,[...result.issues,...result.reviews.flatMap(r=>r.issues)]),
    ...(staleShare ? ['공유지분 내역'] : []),
    ...(data.coOwned === 'yes' ? ['공유지분 여부'] : []),
    ...(excessDetails ? ['기타 배당재원 명세 초과'] : []),
    ...shares.issues,
  ];
  const caseMoneyError = [data.salePrice,data.otherProceeds,data.enforcementCost,extraFund,...details,
    data.rules?.previousLimit,...(data.rules?.arrears||[]).map(r=>r.amount),
    ...(data.distributionPools?.pools.flatMap(pool => [pool.ratio, pool.salePrice, pool.otherProceeds, pool.enforcementCost]) ?? []),
  ].some(invalidAmount);
  const reviewIssuesCount = result.issues.length + result.reviews.filter(r => r.issues.length).length +
    Number(excessDetails || caseMoneyError);
  const checks = data.creditors.map((creditor,i)=>creditor.claims.map((claim,j)=>{
    const row=reviewsByKey.get(JSON.stringify([creditor.id,claim.id]));
    const errors=badClaimAmounts(claim,unified);
    const missing=row?.excluded ? [] : claimGuide(prepared.creditors[i].claims[j],prepared,catalog);
    if (data.distributionPools && !claim.poolLinks?.length) missing.unshift('배당 대상 물건');
    if (row?.issues.some(t=>t.includes('채권 식별번호')) && !claim.debtKey?.trim()) missing.unshift('채권 식별번호 (중복 구분용)');
    const status=errors.length?'금액 오류':row?.excluded && !row.issues.length?'제외':
      missing.length?'미입력 '+missing.length+'건':!row||row.issues.length?'검토 필요':'✓ 완료';
    const needsInput = !!errors.length || !!missing.length || !row || !!row.issues.length;
    return {missing,errors,status,needsInput,creditor,index:j};
  }));
  const firstMoneyError=checks.flat().find(q=>q.errors.length);
  const moneyError=caseMoneyError||!!firstMoneyError;
  const rows = claimList(data.creditors);
  const current = rows.find(r => r.owner === active && r.index === currentClaimIdx);
  const visible = rows.filter(({owner, claim, index, ownerIndex, title}) =>
    (!incomplete || !owner.name.trim() || checks[ownerIndex][index].needsInput) &&
    (!filter || claim.kind === filter) &&
    [owner.name, title, claimKinds[claim.kind]].join(' ').includes(search.trim()));
  if (sortDate) visible.sort((a,b) =>
    (a.claim.facts.registrationDate?.value || '9999-99-99').localeCompare(b.claim.facts.registrationDate?.value || '9999-99-99'));
  const position = current ? visible.indexOf(current) : -1;
  const nextRow = position >= 0 ? visible[position + 1] : undefined;
  const names = [...new Set(data.creditors.filter(c => c !== active).map(c => c.name.trim()).filter(Boolean))];

  function resetFilters() {
    setSearch('');
    setFilter('');
    setIncomplete(false);
  }

  function focusInput(root:HTMLElement|null,label:string) {
    if(!root)return;
    const boxes=Array.from(root.querySelectorAll<HTMLElement>('[data-field-label]'));
    const box=label ? (boxes.find(el=>el.dataset.fieldLabel===label) || boxes.find(el=>el.dataset.fieldLabel?.startsWith(label))) : undefined;
    const target=label==='금액 오류' ? root.querySelector<HTMLElement>('input[aria-invalid="true"][inputmode="numeric"]') :
      box?.querySelector<HTMLElement>('[data-fact-control], input, select, textarea, button');
    for(let el=target?.parentElement;el;el=el.parentElement)if(el.tagName==='DETAILS')el.setAttribute('open','');
    target?.focus({preventScroll:true});
    (target||root).scrollIntoView({block:'center'});
  }
  function jump(id: string, index = -1, label = '') {
    setStep('creditors');
    setSelected(id);
    setActiveClaimIdx(index >= 0 ? index : 0);
    requestAnimationFrame(()=>focusInput(document.getElementById(index<0?'editor':'claim-'+index),label));
  }
  function jumpCase(label:string) {
    setStep('case');
    const target = label === '기타 배당재원 명세 초과'
      ? fundLabels[details.findIndex((v) => !!v && v !== '0')] || fundLabels[0] :
      label === '잉여금 지분 합계' ? '귀속자 1 분자' :
      label === '현재 소유자' && sameOwner ? '채무자' :
      label === '금액 오류' && !details.some(invalidAmount) && !invalidAmount(extraFund) && invalidAmount(data.otherProceeds)
        ? fundLabels[details.findIndex((v) => !!v && v !== '0')] || '기타(미분류)' : label;
    requestAnimationFrame(()=>focusInput(document.getElementById('case-fields'),target));
  }

  function syncOwnerPools(current: AuctionCaseV2, nextOwnerName: string) {
    if (!current.distributionPools) return undefined;
    const prevOwner = current.ownerName.trim();
    const nextOwner = nextOwnerName.trim();
    return {
      ...current.distributionPools,
      pools: current.distributionPools.pools.map((pool) => {
        const rec = pool.recipient.trim();
        const role = pool.recipientRole.trim();
        if (pool.ownerType === 'guarantor' || role === '물상보증인') return pool;
        if (!rec || (rec === prevOwner && (!role || role === '소유자'))) {
          return { ...pool, recipient: nextOwner, recipientRole: nextOwner ? '소유자' : '' };
        }
        return pool;
      }),
    };
  }

  function replaceDraft(next: AuctionCaseV2) {
    setDraftKey((k) => k + 1);
    setFrozen(null);
    setSavedRevision(null);
    setShowReasons(false);
    setExtraFund(initialExtraFund(next.otherProceeds, next.fundDetails));
    setSameOwner(false);
    setData(next);
    setSnapshot(next);
    setSelected('');
    setActiveClaimIdx(0);
    setSortDate(false);
    setShowListFilter(false);
    resetFilters();
    setLastSaved('');
    setFailed(false);
  }

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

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

  useEffect(() => {
    if (!authUser) {
      setSavedCases([]);
      setStatus('guest');
      return;
    }
    let activeFlag = true;
    setStatus('loading');
    fetch('/api/auction-distributions')
      .then(async (response) => {
        if (response.status === 401) {
          if (activeFlag) setStatus('guest');
          return;
        }
        if (!response.ok) throw new Error();
        const records: SavedCase[] = await response.json();
        if (activeFlag) {
          setSavedCases(records);
          setStatus('ready');
        }
      })
      .catch(() => {
        if (activeFlag) setStatus('error');
      });
    return () => {
      activeFlag = false;
    };
  }, [authUser]);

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
    const nextStatus =
      patch.status ?? (patch.value !== undefined ? (patch.value.trim() ? 'verified' : 'unknown') : existing.status);
    const facts = { ...claim.facts, [key]: { ...existing, ...patch, status: nextStatus } };
    if (
      claim.kind === 'wage' &&
      key === 'employerName' &&
      patch.value !== undefined &&
      existing.value.trim() &&
      existing.value.trim() !== patch.value.trim() &&
      (patch.source === '현재 소유자 이름 불러오기' || !patch.value.trim())
    ) {
      const hadChecks = !!(facts.employerProperty?.value || facts.workerProof?.value);
      delete facts.employerProperty;
      delete facts.workerProof;
      if (hadChecks) {
        setNotice('사업주명이 변경되어 사업주 소유 재산 확인과 소명 확인을 초기화했습니다. 다시 확인하세요.');
      }
    }
    if (key === 'principalOnly' && patch.value === 'yes') {
      for (const k of ['calculateInterest','interestAllowed','costAllowed']) delete facts[k];
    }
    if (key === 'taxItem' && existing.value !== patch.value) delete facts.propertyTax;
    if ((claim.kind === 'nationalTax' || claim.kind === 'localTax') && key === 'seizureDate' && patch.value !== undefined) {
      const nextDate = patch.value.trim();
      const curKind = facts.seizureKind?.value || '';
      if (nextDate && (curKind === '' || curKind === 'none')) {
        facts.seizureKind = { value: 'first', status: 'verified', source: '' };
      } else if (!nextDate && (curKind === 'first' || curKind === 'join')) {
        facts.seizureKind = { value: 'none', status: 'verified', source: '' };
      }
    }
    if ((claim.kind === 'nationalTax' || claim.kind === 'localTax') && key === 'seizureKind' && patch.value === 'none') {
      delete facts.seizureDate;
      for (const sf of seizureFields) delete facts[sf.key];
    }
    if (
      ['publicCharge', 'nationalTax', 'localTax'].includes(claim.kind) &&
      key === 'seizureDate' &&
      patch.value !== undefined &&
      !patch.value.trim() &&
      patch.status !== 'notApplicable'
    ) {
      for (const sf of seizureFields) delete facts[sf.key];
    }
    if (claim.kind === 'commercialTenant' && key === 'fixedDate' && patch.value !== undefined) {
      if (!patch.value.trim()) {
        delete facts.fixedDateIssuer;
      } else if (!facts.fixedDateIssuer?.value?.trim()) {
        facts.fixedDateIssuer = { value: '관할 세무서', status: 'verified', source: '' };
      }
    }
    if (
      (claim.kind === 'commercialTenant' || claim.kind === 'housingTenant') &&
      key === 'leaseRegistrationDate' &&
      patch.value !== undefined &&
      !patch.value.trim() &&
      patch.status !== 'notApplicable'
    ) {
      delete facts.leaseExtinguished;
      delete facts.preservedUntilRegistration;
    }
    if (claim.kind === 'pledgeSubrogation' && key === 'parentClaimId' && patch.value) {
      const parent = findParentMortgage(data, patch.value);
      const shouldSyncParent = parent && parent.claim.facts.partialTransfer?.value !== 'yes';
      change((current) => ({
        ...current,
        creditors: current.creditors.map((creditor) => ({
          ...creditor,
          claims: creditor.claims.map((item) => {
            if (creditor.id === creditorId && item.id === claim.id) {
              return { ...item, facts };
            }
            if (
              shouldSyncParent &&
              creditor.id === parent.creditor.id &&
              item.id === parent.claim.id &&
              item.facts.partialTransfer?.value !== 'yes'
            ) {
              const prevTransfer = item.facts.partialTransfer || { value: '', status: 'unknown' as const, source: '' };
              return {
                ...item,
                facts: {
                  ...item.facts,
                  partialTransfer: { ...prevTransfer, value: 'yes', status: 'verified' },
                },
              };
            }
            return item;
          }),
        })),
      }));
      if (shouldSyncParent) {
        setNotice('연결된 원 담보권의 일부 이전·질권 부기등기 여부를 "예"로 자동 반영했습니다.');
      }
      return;
    }
    if (claim.kind === 'mortgage' && key === 'ownAuction' && patch.value !== undefined) {
      updateClaim(creditorId, claim.id, { facts, participationRoute: patch.value === 'yes' ? 'auction' : '' });
      return;
    }
    updateClaim(creditorId, claim.id, { facts });
  }
  function changeKind(creditorId: string, claim: AuctionClaimV2, nextKind: ClaimKindV2) {
    if (nextKind === claim.kind) return;
    if (linkedDerivatives(data, creditorId, claim.id).length) {
      setNotice('연결된 질권·대위권의 원채권을 먼저 변경하세요.');
      return;
    }
    if (
      (Object.keys(claim.facts).length || claim.events.length || claim.claimedPrincipal || claim.demandDate || claim.notes || claim.evidenceType || claim.attachmentCaseNumber || claim.titleCaseNumber || claim.debtKey || claim.claimedInterest || claim.claimedCosts || claim.auctionApplicationDate || claim.initialRequestedAmount || claim.laterStatementAmount || claim.laterStatementDate || claim.evidenceSubmittedDate || claim.evidenceDate || claim.participationRoute) &&
      !window.confirm('권리 종류를 바꾸면 권리 입력값과 금액 내역이 초기화됩니다. 메모는 유지됩니다. 계속할까요?')
    )
      return;
    updateClaim(creditorId, claim.id, { ...newClaim(data, nextKind), id: claim.id, debtKey: undefined, attachmentCaseNumber: undefined, titleCaseNumber: undefined, notes: claim.notes,
      poolLinks: (claim.poolLinks?.length ?? 0) <= 1 ? claim.poolLinks?.map(({ poolId }) => ({ poolId })) : undefined,
      poolTaxMode: undefined });
  }

  function addIndependentClaim(requestedKind: ClaimKindV2, source?: AuctionClaimV2, employerSource?: AuctionClaimV2) {
    if (data.creditors.length >= 100) {
      setNotice('독립 채권과 세목 묶음은 최대 100개까지 저장할 수 있습니다.');
      return;
    }

    if (count >= 200) {
      setNotice('사건당 최대 200건입니다.');
      return;
    }
    const creditor = emptyAuctionCreditorV2(crypto.randomUUID());
    creditor.name = source ? active.name : '';
    const fresh = source ? copyClaim(source) : newClaim(data, requestedKind);
    creditor.claims = [employerSource ? nextWorker(fresh, employerSource) : fresh];
    updateCase('creditors', [...data.creditors, creditor]);
    if (source) setNotice('새 채권으로 복사했습니다. 금액·날짜와 채권 식별번호, 원채권 연결을 확인하세요.');
    resetFilters();
    setStep('creditors');
    setSelected(creditor.id);
    setActiveClaimIdx(0);
    requestAnimationFrame(() => {
      const nameInput = document.getElementById('creditor-name-input');
      nameInput?.focus({ preventScroll: true });
      nameInput?.scrollIntoView({ block: 'nearest' });
    });
  }
  function addDerivativeClaim(parentCreditorId: string, parentClaim: AuctionClaimV2, subType: DerivativeKind) {
    if (data.creditors.length >= 100) {
      setNotice('독립 채권과 세목 묶음은 최대 100개까지 저장할 수 있습니다.');
      return;
    }
    if (count >= 200) {
      setNotice('사건당 최대 200건입니다.');
      return;
    }
    const preset = (value: string) => ({ value, status: 'verified' as const, source: '' });
    const creditor = emptyAuctionCreditorV2(crypto.randomUUID());
    const fresh = newClaim(data, 'pledgeSubrogation');
    fresh.facts = {
      ...fresh.facts,
      parentClaimId: preset(makeParentRef(parentCreditorId, parentClaim.id)),
      subType: preset(subType),
      derivativeSeizure: preset('no'),
      ...(subType === 'partialSubrogation' ? { priorityAgreement: preset('no') } : {}),
    };
    creditor.claims = [fresh];
    const nextCreditors = [
      ...data.creditors.map((entry) =>
        entry.id !== parentCreditorId
          ? entry
          : {
              ...entry,
              claims: entry.claims.map((item) =>
                item.id !== parentClaim.id || item.facts.partialTransfer?.value === 'yes'
                  ? item
                  : {
                      ...item,
                      facts: {
                        ...item.facts,
                        partialTransfer: {
                          ...(item.facts.partialTransfer || { value: '', status: 'unknown' as const, source: '' }),
                          value: 'yes',
                          status: 'verified' as const,
                        },
                      },
                    },
              ),
            },
      ),
      creditor,
    ];
    updateCase('creditors', nextCreditors);
    setNotice(`${derivativeKindLabel(subType)} 항목을 원 담보권에 연결해 추가했습니다.`);
    resetFilters();
    setStep('creditors');
    setSelected(creditor.id);
    setActiveClaimIdx(0);
    requestAnimationFrame(() => {
      const nameInput = document.getElementById('creditor-name-input');
      nameInput?.focus({ preventScroll: true });
      nameInput?.scrollIntoView({ block: 'nearest' });
    });
  }
  function deleteEntry(claim: AuctionClaimV2) {
    if (linkedDerivatives(data, active.id, claim.id).length) {
      setNotice('연결된 질권·대위권의 원채권을 변경하거나 해당 권리를 먼저 삭제하세요.');
      return;
    }
    if (!window.confirm((active.name || '선택한 채권자') + '의 ' + (claim.facts.taxItem?.value || claimKinds[claim.kind]) + ' 한 건을 삭제할까요?')) return;
    const remaining = removeClaim(data.creditors, active, claim.id);
    const list = claimList(remaining);
    const keep = list.find(r => r.claim === activeClaim);
    const target = keep ?? list.find(r => r.owner.id === active.id && r.index === currentClaimIdx)
      ?? list[Math.min((current?.number ?? 1) - 1, list.length - 1)];
    updateCase('creditors', remaining);
    setSelected(target?.owner.id ?? '');
    setActiveClaimIdx(target?.index ?? 0);
    resetFilters();
  }

  function addClaim(creditor: AuctionCreditorV2, requested: ClaimKindV2 = 'housingTenant') {
    const total = data.creditors.reduce((sum, entry) => sum + entry.claims.length, 0);
    if (creditor.claims.length >= 30 || total >= 200) {
      setNotice('채권은 한 묶음당 30건, 사건당 200건까지 저장할 수 있습니다.');
      return;
    }
    updateCreditor(creditor.id, { claims: [...creditor.claims, newClaim(data, requested)] });
    resetFilters();
    jump(creditor.id, creditor.claims.length);
  }
  function canReplace(): boolean {
    return !dirty || window.confirm('저장하지 않은 입력이 있습니다. 다른 사건으로 이동할까요?');
  }
  function openExample(n: Example) {
    if (!canReplace()) return;
    replaceDraft(practice(n));
    setRecordId(null);
    setShowExampleModal(false);
    setStep('report');
    setNotice('연습용 사례를 불러왔습니다. 변경 내용은 직접 저장할 수 있습니다.');
  }
  function newCase() {
    if (!canReplace()) return;
    replaceDraft(newIntake());
    setRecordId(null);
    setStep('case');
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
      replaceDraft(stripSample(opened.data));
      setFrozen(opened.report ?? null);
      setSavedRevision(opened.report ? (opened.report.catalogRevision ?? 1) : null);
      setRecordId(id);
      setShowLoadModal(false);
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
    if (moneyError) return;
    const badShare = recipients.findIndex(r => [r.shareNumerator,r.shareDenominator].some(v => v && !/^[1-9]\d{0,9}$/.test(v)));
    if (badShare >= 0) {
      setNotice('지분에 0으로 시작하지 않는 양의 정수를 입력하세요.');
      jumpCase(shares.entries[badShare].prefix + ' ' + shares.entries[badShare].field);
      return;
    }
    const toSave = stripSample(data);
    const payload = intakeSave(toSave, catalog.revision);
    if (!payload) {
      setFailed(true);
      const invalid = document.querySelector<HTMLElement>('input[aria-invalid="true"]');
      if (invalid) {
        const details = invalid.closest('details');
        if (details) details.open = true;
        invalid.focus({ preventScroll: true });
        invalid.scrollIntoView({ block: 'center' });
      }
      setNotice('날짜와 금액 형식을 확인하세요.');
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
      if (!response.ok) throw new Error(body.error || '저장하지 못했습니다.');
      setSavedRevision(toSave.rules ? catalog.revision : null);
      setFrozen(null);

      setRecordId(body.id);
      setData((current) => (current === data ? toSave : stripSample(current)));
      setSnapshot(toSave);
      setFailed(false);
      const now = new Date();
      setLastSaved(now.toLocaleTimeString('ko-KR'));
      setStatus('ready');
      setSavedCases((current) => [
        {
          id: body.id,
          title: toSave.caseNumber.trim() || toSave.location.trim() || toSave.propertyLabel.trim() || '경매배당 사건',
          court: toSave.court,
          version: String(payload.version),
          editor: toSave.editor ?? 'guided',
          distribution_date: toSave.distributionDate || null,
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

  const distributionDateOptions = useMemo(() => collectDistributionDateOptions(savedCases), [savedCases]);
  const hasLoadFilter = Boolean(loadSearch.trim() || loadDateFilter);
  const filteredSaved = useMemo(
    () =>
      filterAndSortSavedCases(savedCases, {
        search: loadSearch,
        distributionDate: loadDateFilter,
        sort: loadSort,
      }),
    [savedCases, loadSearch, loadDateFilter, loadSort],
  );

  const statusLabel = failed
    ? '저장 실패'
    : busy
      ? '처리 중…'
      : dirty
        ? '미저장'
        : lastSaved
          ? '저장됨 ' + lastSaved
          : recordId
            ? '불러옴'
            : '초안';

  const statusBadgeClass = failed
    ? 'border-red-200 bg-red-50 text-red-700'
    : dirty
      ? 'border-amber-200 bg-amber-50 text-amber-800'
      : 'border-[#dce2e8] bg-[#f4f6f8] text-[#4b6086]';

  const ownershipOpen = !!(
    data.previousOwnerName ||
    data.ownershipTransferDate ||
    data.rules?.arrears?.length || data.rules?.previousAcquired || data.rules?.previousLimit
  );

  return (
    <div className="auction-workspace w-full px-4 py-3 text-[#17365d] md:px-6">
      {showPreview && result.draft && !excessDetails && !caseMoneyError
        ? <DistributionPreview data={prepared} result={result} onClose={() => setShowPreview(false)} />
        : <style>{'@media print { @page { size: A4 landscape; margin: 10mm; } }'}</style>}

      {/* 상단 2단 sticky 툴바 + 폴더형 3단계 탭 */}
      <div className="auction-no-print md:sticky md:top-14 z-20 mb-3 overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white/95 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h1 className="whitespace-nowrap border-l-4 border-[#137975] pl-2 text-[18px] font-bold tracking-tight text-[#17365d]">
              경매배당 계산
            </h1>
            <span className="max-w-48 truncate rounded-[3px] border border-[#dce2e8] bg-[#f4f6f8] px-2 py-0.5 text-xs font-medium text-[#17365d]">
              {data.caseNumber.trim() || '새 사건'}
            </span>
            <span role="status" className={`rounded-[3px] border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass}`}>
              {statusLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" className={secondaryButton} onClick={() => setShowGuideModal(true)}>
              계산 기준
            </button>
            <button type="button" className={secondaryButton} onClick={() => setShowExampleModal(true)} disabled={busy}>
              연습 사례{example ? ` (${lessonNumber(example)})` : ''}
            </button>
            {status !== 'guest' && (
              <>
                <button
                  type="button"
                  className={secondaryButton}
                  onClick={() => {
                    setLoadSearch('');
                    setShowLoadModal(true);
                  }}
                  disabled={busy || status === 'loading'}
                >
                  불러오기
                </button>
                <button
                  type="button"
                  className={primaryButton}
                  onClick={saveCase}
                  disabled={busy || moneyError || status === 'loading'}
                >
                  {busy ? '처리 중…' : preserve ? '사본 저장' : failed ? '다시 저장' : recordId ? '수정 저장' : '저장'}
                </button>
              </>
            )}
            <button type="button" className={secondaryButton} onClick={newCase} disabled={busy}>
              새 사건
            </button>
          </div>
        </div>

        {/* 좌측 정렬 폴더형 3단계 탭 */}
        <div
          className="grid grid-cols-3 items-stretch gap-1 border-t sm:flex sm:flex-wrap sm:items-end border-[#dce2e8] bg-[#f4f6f8] px-1 pt-1.5 sm:px-3"
          aria-label="경매배당 작업 단계"
        >
          <button
            type="button"
            aria-current={step === 'case' ? 'step' : undefined}
            onClick={() => setStep('case')}
            className={`min-w-0 rounded-t-[3px]! rounded-b-none! border px-1 py-1 sm:whitespace-nowrap sm:px-4 text-[13px] transition-colors ${
              step === 'case'
                ? '-mb-px border-[#4b6086] border-b-white bg-white font-bold text-[#17365d] shadow-[inset_0_2px_0_0_#137975]'
                : 'border-[#dce2e8] border-b-transparent bg-[#edf1f5] font-normal text-[#4b6086] hover:bg-white hover:text-[#17365d]'
            }`}
          >
            ① 사건<span className="max-sm:sr-only">·기준 설정</span>
          </button>
          <button
            type="button"
            aria-current={step === 'creditors' ? 'step' : undefined}
            onClick={() => setStep('creditors')}
            className={`min-w-0 rounded-t-[3px]! rounded-b-none! border px-1 py-1 sm:whitespace-nowrap sm:px-4 text-[13px] transition-colors ${
              step === 'creditors'
                ? '-mb-px border-[#4b6086] border-b-white bg-white font-bold text-[#17365d] shadow-[inset_0_2px_0_0_#137975]'
                : 'border-[#dce2e8] border-b-transparent bg-[#edf1f5] font-normal text-[#4b6086] hover:bg-white hover:text-[#17365d]'
            }`}
          >
            ② 채권 입력 ({count})
          </button>
          <button
            type="button"
            aria-current={step === 'report' ? 'step' : undefined}
            onClick={() => setStep('report')}
            className={`inline-flex flex-wrap items-center justify-center gap-1 min-w-0 rounded-t-[3px]! rounded-b-none! border px-1 py-1 sm:whitespace-nowrap sm:px-4 text-[13px] transition-colors ${
              step === 'report'
                ? '-mb-px border-[#4b6086] border-b-white bg-white font-bold text-[#17365d] shadow-[inset_0_2px_0_0_#137975]'
                : 'border-[#dce2e8] border-b-transparent bg-[#edf1f5] font-normal text-[#4b6086] hover:bg-white hover:text-[#17365d]'
            }`}
          >
            <span>③ 배당표<span className="max-sm:sr-only">·분석 결과</span></span>
            {reviewIssuesCount > 0 ? (
              <span className="rounded-[2px] border border-amber-300 bg-amber-50 px-1.5 text-[11px] font-semibold text-amber-800">
                검토 {reviewIssuesCount}건
              </span>
            ) : (
              result.draft && (
                <span className="rounded-[2px] border border-[#b9d9d7] bg-[#e2f2f1] px-1.5 text-[11px] font-semibold text-[#0d5c59]">
                  완료
                </span>
              )
            )}
          </button>
        </div>
      </div>

      {/* 알림 및 상태 안내 바 */}
      {notice && (
        <div
          role="status"
          className="auction-no-print mb-3 rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1]/70 px-3 py-1.5 text-[13px] font-normal text-[#0d5c59]"
        >
          {notice}
        </div>
      )}
      {status === 'guest' && (
        <div className="auction-no-print mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-1.5 text-xs text-[#4b6086]">
          <span>
            <Link href="/auth/login" className="font-semibold text-[#137975] underline">
              로그인
            </Link>
            하면 사건을 저장할 수 있습니다. 비회원 입력은 이 화면에서만 유지됩니다.
          </span>
        </div>
      )}
      {status === 'error' && (
        <p role="alert" className="auction-no-print mb-3 rounded-[4px] border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
          저장 목록을 불러오지 못했습니다. 입력은 계속할 수 있습니다.
        </p>
      )}
      {newFormat && (
        <p role="alert" className="auction-no-print mb-3 rounded-[4px] border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          이전 형식의 초안을 보존합니다. 현재 사건은 사본으로 저장하세요.
        </p>
      )}
      {preserve && !newFormat && (
        <p role="alert" className="auction-no-print mb-3 rounded-[4px] border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          저장 당시 기준표 v{savedRevision}과 현재 기준표 v{catalog.revision}이 다릅니다. 원본을 유지하고 직접 사본을 저장하세요.
        </p>
      )}

      {moneyError && <div role="alert" className="mb-3 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
        금액 형식을 수정해야 저장하고 배당표를 작성할 수 있습니다.{' '}
        <button type="button" className="font-bold underline" onClick={()=>{
          if(caseMoneyError)jumpCase('금액 오류');
          else if(firstMoneyError){resetFilters();jump(firstMoneyError.creditor.id,firstMoneyError.index,'금액 오류')}
        }}>오류 위치로 이동</button>
      </div>}
      <fieldset disabled={switching} className="min-w-0 space-y-3" key={draftKey}>
        {/* STEP 1: 사건·기준 설정 */}
        {applicants.mismatch && (
          <div role="status" className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            경매신청 채권자와 신청 권리의 명의가 일치하지 않습니다. 사건정보의 이름과 각 권리의 신청 여부를 확인하세요.
            <button type="button" className="ml-2 underline" onClick={() => jumpCase('경매신청 채권자')}>사건정보 확인</button>
          </div>
        )}
        {step === 'case' && (
          <MissingLabels.Provider value={caseMissing}>
          <div id="case-fields" className="max-w-5xl space-y-3">
            {!!caseMissing.length && <div className="flex flex-wrap items-center gap-2 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
              <strong>확인이 필요한 항목 {caseMissing.length}건</strong>
              {caseMissing.map(label=><button key={label} type="button" className="underline" onClick={()=>jumpCase(label)}>{label} →</button>)}
            </div>}
            <CaseBasis data={data} updateCase={updateCase} review={review} frozen={frozen} section="notices" />

            <section className="space-y-2.5 rounded-[4px] border border-[#dce2e8] bg-white p-3.5" aria-labelledby="case-heading">
              <h2 id="case-heading" className="flex items-center gap-1.5 border-b border-[#4b6086] pb-1 text-sm font-bold text-[#17365d]">
                <span aria-hidden="true" className="text-[#137975]">▪</span>
                1. 사건 기본정보
              </h2>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="사건번호" value={data.caseNumber} onChange={(value) => updateCase('caseNumber', value)} />
                <SelectField label="경매 종류" value={data.auctionType} options={[
                  {value:'',label:'선택'}, {value:'security',label:'부동산임의경매'}, {value:'compulsory',label:'부동산강제경매'}, {value:'formal',label:'청산을 위한 형식적 경매'},
                ]} onChange={v => updateCase('auctionType', v as AuctionCaseV2['auctionType'])} />
                <Field label="법원" value={data.court} onChange={v => updateCase('court', v)} />
                <Field label="담당계" placeholder="경매5계" maxLength={20} value={data.auctionDivision ?? ''} onChange={v => updateCase('auctionDivision', v)} />
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">

                <Field label="채무자" value={data.debtorName} onChange={debtorName =>
                  change(c => {
                    const nextOwnerName = sameOwner ? debtorName : c.ownerName;
                    return {
                      ...c,
                      debtorName,
                      ownerName: nextOwnerName,
                      ...(sameOwner ? { distributionPools: syncOwnerPools(c, nextOwnerName) } : {}),
                    };
                  })} />
                <div className="min-w-0">
                  <fieldset className="min-w-0 disabled:opacity-70" disabled={sameOwner}>
                    <Field label="현재 소유자" value={data.ownerName} onChange={ownerName =>
                      change(c => ({ ...c, ownerName, distributionPools: syncOwnerPools(c, ownerName) }))} />
                  </fieldset>
                  <label className="mt-1 flex items-center gap-1.5 text-xs">
                    <input type="checkbox" checked={sameOwner} onChange={e => {
                      const linked = e.target.checked;
                      if (linked && data.ownerName && data.ownerName !== data.debtorName &&
                        !window.confirm('현재 소유자 이름을 채무자 이름으로 바꿀까요?')) return;
                      setSameOwner(linked);
                      if (linked) change(c => ({ ...c, ownerName: c.debtorName, distributionPools: syncOwnerPools(c, c.debtorName) }));
                    }} />
                    채무자와 동일
                  </label>
                </div>
                <Field label={data.auctionType === 'formal' ? '경매 신청인' : '경매신청 채권자'} maxLength={500} value={data.applicantName} onChange={(v) => updateCase('applicantName', v)} />
                <SelectField label="공유지분 여부" value={data.coOwned}
                  options={[{value:'',label:'미확인'},{value:'no',label:'단독 소유'},{value:'yes',label:'공유지분 매각 · 별도 검토'}]}
                  onChange={v => {
                    if (v === 'no' && data.shareDetails.trim() && !window.confirm('기존 공유지분 내역을 삭제하고 단독 소유로 변경할까요?')) return;
                    change(c => ({ ...c, coOwned: v as AuctionCaseV2['coOwned'], shareDetails: v === 'no' ? '' : c.shareDetails }));
                  }} />
                {(data.coOwned === 'yes' || data.shareDetails) && <Field type="memo" label="공유지분 내역" value={data.shareDetails}
                  onChange={(v) => updateCase('shareDetails', v)} />}
                {data.coOwned === 'yes' && <p role="status" className="col-span-full text-sm text-amber-900">
                  공유지분 매각은 자동 배당표 생성을 지원하지 않습니다. 단독 소유 재산의 잉여금을 여러 명에게 나눌 때는 아래 잉여금 배분 설정을 사용하세요.
                </p>}
                {staleShare && <p className="col-span-full text-sm text-amber-900">단독 소유라면 공유지분 내역을 지워 주세요.</p>}
              </div>
              <div className="space-y-1 text-xs leading-5 text-[#4b6086]">
                <p>
                  {data.auctionType === 'formal'
                    ? '형식적 경매의 신청인은 채권 목록에 별도로 지정하지 않습니다. 잉여금 귀속은 아래 매각물건별 배당 또는 잉여금 배분 설정에서 지정하세요.'
                    : '신청 채권자가 여러 명이면 쉼표로 구분하세요. 신청에 사용한 권리는 채권별로 지정하세요.'}
                </p>
                {applicants.entries.map(({owner,claim,index}) => (
                  <button type="button" key={JSON.stringify([owner.id,claim.id])}
                    className="mr-3 text-[#137975] underline" onClick={() => { resetFilters(); jump(owner.id,index); }}>
                    {owner.name || '이름 미입력'} · {index+1}. {claimKinds[claim.kind]} · {claim.auctionApplicationDate || '신청일 미입력'} 수정
                  </button>
                ))}
                {applicants.entries.length>0 && !data.applicantName.trim() &&
                  <button type="button" className="text-[#137975] underline" onClick={() =>
                    updateCase('applicantName', [...new Set(applicants.entries.map(e=>e.owner.name.trim()).filter(Boolean))].join(', '))}>
                    신청 권리에서 이름 가져오기
                  </button>}
              </div>
            </section>
            <section className="scroll-mt-40 space-y-2.5 rounded-[4px] border border-[#dce2e8] bg-white p-3.5">
              <h2 className="flex items-center gap-1.5 border-b border-[#4b6086] pb-1 text-sm font-bold text-[#17365d]">
                <span aria-hidden="true" className="text-[#137975]">▪</span>
                2. 배당재원
              </h2>
              {data.creditors.some(c => c.claims.some(q => q.kind === 'jeonse' && q.facts.propertyScope?.value === '부분 재원 확정')) && (
                <p className="text-xs text-[#17365d]">
                  부분 전세권 사건입니다. 매각대금에는 해당 부분에 배정된 금액을 입력하고 그 재원에 참가하는 채권만 등록하세요. 이미 공제한 비용은 다시 입력하지 마세요.
                </p>
              )}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <Field
                  label="매각대금"
                  type="money"
                  value={data.salePrice}
                  onChange={(value) => updateCase('salePrice', value)}
                />
                <Field
                  label="집행비용 (빈칸=0원)"
                  type="money"
                  value={data.enforcementCost}
                  onChange={(value) => updateCase('enforcementCost', value)}
                />
                <div className="flex flex-col justify-center rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1]/70 px-3 py-1.5">
                  <span className="text-xs font-medium text-[#4b6086]">실제 배당할 금액</span>
                  <strong className="mt-0.5 text-base font-bold text-[#0d5c59] tabular-nums">
                    {moneyError || !data.salePrice || result.proceeds === 0n ? '확인 필요' : won(result.available)}
                  </strong>
                </div>
              </div>
              <div className="space-y-2 rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#17365d]">
                    기타 배당재원{' '}
                    <span className="font-normal text-[#4b6086]">(선택 · 빈칸=0원 · 자동 합산)</span>
                  </span>
                  <span className="text-xs font-semibold text-[#17365d] tabular-nums">
                    합계{' '}
                    {invalidAmount(data.otherProceeds) || details.some(invalidAmount) || invalidAmount(extraFund)
                      ? '확인 필요'
                      : won(BigInt(data.otherProceeds || '0'))}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {fundLabels.map((label, i) => (
                    <Field
                      key={label}
                      type="money"
                      label={label}
                      value={details[i]}
                      onChange={(v) => editFunds(details.map((amount, j) => (i === j ? v : amount)))}
                    />
                  ))}
                  <Field
                    label="기타(미분류)"
                    type="money"
                    value={extraFund}
                    onChange={(v) => editFunds(details, v)}
                  />
                </div>
                {!details.some(invalidAmount) && !invalidAmount(extraFund) && invalidAmount(data.otherProceeds) && (
                  <p role="alert" className="text-xs text-red-700">
                    합계가 15자리를 넘습니다. 세부 금액을 줄여 주세요.
                  </p>
                )}
                {excessDetails && !caseMoneyError && (
                  <p role="alert" className="text-xs text-red-700">
                    세부 금액이 저장된 합계를 {won(-difference)} 초과했습니다. 금액을 다시 확인하세요.
                  </p>
                )}
              </div>
              {unified && (
                <PoolFields
                  data={data}
                  onSyncTotals={(totals) => {
                    const synced = syncOtherProceeds(data.fundDetails, totals.otherProceeds);
                    setExtraFund(synced.extraFund);
                    change((current) => ({ ...current, ...totals, fundDetails: synced.fundDetails }));
                  }}
                  change={(distributionPools) =>
                    change((current) => ({
                      ...current,
                      distributionPools,
                      creditors: distributionPools
                        ? current.creditors
                        : current.creditors.map((creditor) => ({
                            ...creditor,
                            claims: creditor.claims.map((claim) => ({
                              ...claim,
                              poolLinks: undefined,
                              poolTaxMode: undefined,
                            })),
                          })),
                    }))
                  }
                />
              )}
            </section>
            <section className="scroll-mt-40 space-y-2.5 rounded-[4px] border border-[#dce2e8] bg-white p-3.5">
              <h2 className="flex items-center gap-1.5 border-b border-[#4b6086] pb-1 text-sm font-bold text-[#17365d]">
                <span aria-hidden="true" className="text-[#137975]">▪</span>
                3. 경매 일정
              </h2>

              <p className="text-xs text-[#4b6086]">개시결정 등기일과 배당요구 종기는 필수입니다. 나머지 날짜가 필요한 경우 상단에 안내합니다.</p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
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
                {data.rules && (
                  <Field label="매각허가결정일" type="date" value={data.rules.approval}
                    onChange={(approval) => updateCase('rules', {...data.rules!, approval})} />
                )}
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
              </div>
            </section>
            <section id="housing" className="scroll-mt-40 space-y-2.5 rounded-[4px] border border-[#dce2e8] bg-white p-3.5">
              <h2 className="flex items-center gap-1.5 border-b border-[#4b6086] pb-1 text-sm font-bold text-[#17365d]">
                <span aria-hidden="true" className="text-[#137975]">▪</span>
                4. 임차인 보호 기준
              </h2>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
                <SelectField
                  label="소재지 (보호 지역)"
                  value={selectedZone}
                  options={zoneOptions}
                  onChange={(zone) => {
                    const zoneLabel = zones.find(([id]) => id === zone)?.[1] ?? '';
                    change((current) => ({
                      ...current,
                      location: zone ? zoneLabel : '',
                      rules: { ...newRules(), ...current.rules, zone },
                    }));
                  }}
                />
              </div>
              <CaseBasis data={data} updateCase={updateCase} review={review} frozen={frozen} section="rules" />
            </section>
            {data.distributionPools && recipients.length === 0 ? (
              <div className="rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] px-3.5 py-2.5 text-xs leading-5 text-[#4b6086]">
                <strong className="text-[#17365d]">잉여금 배분 설정</strong> · 매각물건별 배당 사용 중입니다. 각 물건 카드의 ‘잉여금 귀속자’(
                {data.distributionPools.pools
                  .map((pool, i) => `${pool.label || `물건 ${i + 1}`}: ${pool.recipient || '미입력'}`)
                  .join(' · ')}
                )가 적용됩니다.
              </div>
            ) : (
              <SurplusFields rows={recipients} guide={shares}
                onChange={rows => updateCase('surplusRecipients', rows.length ? rows : undefined)} />
            )}
            <details
              open={ownershipOpen}
              className="case-extra rounded-[4px] border border-[#dce2e8] bg-white p-3.5"
            >
              <summary className="cursor-pointer text-sm font-bold text-[#17365d]">
                소유권 이전 및 전 소유자 체납국세 <span>{ownershipOpen
                  ? [data.previousOwnerName, data.ownershipTransferDate, data.rules?.arrears?.length && '체납 ' + data.rules.arrears.length + '건'].filter(Boolean).join(' · ') || '입력 중'
                  : '선택'}</span>
              </summary>
              <div className="mt-3 space-y-2.5">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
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
                <CaseBasis data={data} updateCase={updateCase} review={review} frozen={frozen} section="arrears" />
              </div>
            </details>

            <details
              open={Boolean(data.propertyLabel.trim() || data.distributionNotes?.trim()) || undefined}
              className="case-extra rounded border border-[#dce2e8] bg-white p-3.5"
            >
              <summary className="cursor-pointer text-sm font-bold text-[#17365d]">배당표 출력정보 · 부동산 표시 및 각주 <span>{[data.propertyLabel.trim() && '부동산 표시 입력됨', data.distributionNotes?.trim() && '각주 입력됨'].filter(Boolean).join(' · ') || '선택'}</span></summary>
              <div className="mt-3">
                <Field type="memo" rows={6} maxLength={propertyLabelLimit} label="부동산의 표시 (별지)" placeholder="물건별 소재지, 지번, 면적, 건물 내역 등을 입력하세요." value={data.propertyLabel} onChange={v => updateCase('propertyLabel', v)} />
              </div>
              <div className="mt-3">
                <Field
                  type="memo"
                  label="배당표 각주 · 통지 메모 (별지 · 선택)"
                  placeholder="예) 2026.04.29. 서민금융진흥원, 잉여금 채권가압류, 13,163,822원 통지 접수 / 공과금 세부 내역 등"
                  rows={4}
                  maxLength={distributionNotesLimit}
                  value={data.distributionNotes ?? ''}
                  onChange={v => updateCase('distributionNotes', v)}
                />
                <p className="mt-1 text-xs text-[#4b6086]">
                  배당액 계산에는 영향을 주지 않으며, 배당표 미리보기와 HWPX의 배당표 보충 명세 별지에 그대로 출력됩니다.
                </p>
              </div>
            </details>

            <nav className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-2" aria-label="입력 단계 이동">
              <p className="text-[13px] font-normal text-[#4b6086]">1/3 · 사건과 배당재원 입력</p>
              <button
                type="button"
                className={primaryButton}
                onClick={() => {
                  setStep('creditors');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                다음: ② 채권 입력 →
              </button>
            </nav>
          </div>
          </MissingLabels.Provider>
        )}

        {/* STEP 2: 채권 입력 */}
        {step === 'creditors' &&
          (() => {
            const filterActive =
              showListFilter || count >= 6 || Boolean(search || filter || incomplete || sortDate);
            const activeReview = active && activeClaim
              ? reviewsByKey.get(JSON.stringify([active.id,activeClaim.id]))
              : undefined;
            const wageForm = unified && activeClaim?.kind === 'wage';
            const activeIssues = wageForm && activeRow?.wage
              ? [...new Set((activeReview?.issues ?? []).flatMap(issue =>
                  issue === activeRow.wage?.issues.join(' · ') ? activeRow.wage.issues : [issue]))]
              : activeReview?.issues;
            const eventRows = activeClaim?.events.filter(e => !wageForm || e.kind !== 'subrogation') ?? [];
            const missingLabels = checks[activeCreditorIndex]?.[currentClaimIdx]?.missing ?? [];
            const showDebtKey=activeClaim?.debtKey || (active?.claims.length ?? 0)>1 ||
              activeIssues?.some(issue=>issue.includes('식별번호')) ||
              (active?.name.trim() && data.creditors.some(c=>c!==active&&c.name.trim()===active.name.trim()));
            const entry = activeReview?.entry ?? (activeClaim && participation(prepared, activeClaim));
            const demandField = active && activeClaim && entry && (
              <Field label={entry.optional ? '배당요구일 (선택)' : activeClaim.kind === 'provisional' ? '가압류 배당요구일' : '배당요구일'}
                type="date" value={activeClaim.demandDate}
                onChange={(demandDate) => updateClaim(active.id, activeClaim.id, { demandDate })} />
            );
            const isLaterProvisional = Boolean(
              activeClaim?.kind === 'provisional' &&
                data.firstRegistrationDate &&
                (activeClaim.facts.registrationDate?.value || '') >= data.firstRegistrationDate,
            );
            const isConvertedProvisional = Boolean(
              activeClaim?.kind === 'provisional' && activeClaim.facts.convertedToExecution?.value === 'yes',
            );
            const isLateConverted = Boolean(
              isConvertedProvisional &&
                activeClaim?.auctionApplicationDate &&
                data.demandDeadline &&
                activeClaim.auctionApplicationDate > data.demandDeadline,
            );
            const showProvisionalDemand = Boolean(
              activeClaim?.kind === 'provisional' &&
                (activeClaim.demandDate ||
                  (isLaterProvisional &&
                    (!isConvertedProvisional || isLateConverted) &&
                    activeClaim.facts.demandFiled?.value !== 'no')),
            );
            const showProvisionalClaimed = Boolean(
              unified &&
                activeClaim?.kind === 'provisional' &&
                (isConvertedProvisional ||
                  activeClaim.facts.reported?.value === 'yes' ||
                  activeClaim.claimedPrincipal ||
                  activeClaim.claimedInterest ||
                  activeClaim.claimedCosts),
            );
            const leadingEssential =
              active && activeClaim ? (
                <>
                  {!unified && activeClaim.kind === 'mortgage' && demandField}
                  {!unified && ['mortgage','provisional'].includes(activeClaim.kind) && (entry?.application || activeClaim.auctionApplicationDate) &&
                    <Field label="경매신청일" type="date" value={activeClaim.auctionApplicationDate}
                      onChange={auctionApplicationDate => updateClaim(active.id,activeClaim.id,{auctionApplicationDate})} />}
                  {['housingTenant','commercialTenant','jeonse'].includes(activeClaim.kind) && demandField}
                  {activeClaim.kind === 'general' && (
                    <>
                      <SelectField
                        label="참가 경로"
                        value={activeClaim.participationRoute || 'demand'}
                        options={[
                          { value: 'demand', label: '배당요구' },
                          { value: 'auction', label: '경매신청' },
                        ]}
                        onChange={(value) =>
                          updateClaim(active.id, activeClaim.id, {
                            participationRoute: value as AuctionClaimV2['participationRoute'],
                          })
                        }
                      />
                      {activeClaim.participationRoute === 'auction' ? (
                        <>
                          <Field
                            label={entry?.application ? '경매신청일' : '이전 신청일 (계산 제외)'}
                            type="date"
                            value={activeClaim.auctionApplicationDate}
                            onChange={(auctionApplicationDate) =>
                              updateClaim(active.id, activeClaim.id, { auctionApplicationDate })
                            }
                          />
                          {activeClaim.demandDate && demandField}
                        </>
                      ) : (
                        <>
                          {demandField}
                          {activeClaim.auctionApplicationDate && (
                            <Field
                              label="이전 신청일 (계산 제외)"
                              type="date"
                              value={activeClaim.auctionApplicationDate}
                              onChange={(auctionApplicationDate) =>
                                updateClaim(active.id, activeClaim.id, { auctionApplicationDate })
                              }
                            />
                          )}
                        </>
                      )}
                      <Field
                        label="신고 원금"
                        type="money"
                        value={activeClaim.claimedPrincipal}
                        onChange={(value) =>
                          updateClaim(active.id, activeClaim.id, { claimedPrincipal: value })
                        }
                      />
                      {(activeClaim.facts.principalOnly?.value !== 'yes' ||
                        activeClaim.claimedInterest ||
                        activeClaim.claimedCosts) && (
                        <>
                          <Field
                            label={
                              activeClaim.facts.calculateInterest?.value === 'yes'
                                ? '신고 이자 (빈칸=자동 계산)'
                                : '신고 이자 (선택)'
                            }
                            type="money"
                            value={activeClaim.claimedInterest}
                            onChange={(value) =>
                              updateClaim(active.id, activeClaim.id, { claimedInterest: value })
                            }
                          />
                          <Field
                            label="신고 비용 (선택)"
                            type="money"
                            value={activeClaim.claimedCosts}
                            onChange={(value) =>
                              updateClaim(active.id, activeClaim.id, { claimedCosts: value })
                            }
                          />
                        </>
                      )}
                    </>
                  )}
                </>
              ) : null;

            const trailingEssential =
              active && activeClaim && (activeClaim.kind === 'securityRegistration' || activeClaim.kind === 'jeonse') ? (
                <Field
                  label={
                    activeClaim.kind === 'jeonse'
                      ? '실제 신고액 (미입력 시 전세금)'
                      : '실제 신고액 (미입력 시 피담보채권액)'
                  }
                  type="money"
                  value={activeClaim.claimedPrincipal}
                  onChange={(claimedPrincipal) =>
                    updateClaim(active.id, activeClaim.id, { claimedPrincipal })
                  }
                />
              ) : null;

            return (
              <div className="space-y-3">
                {!!caseMissing.length && <div className="flex flex-wrap items-center gap-2 text-xs text-amber-900">
                  <strong>사건정보 확인</strong>
                  {caseMissing.map(label=><button key={label} type="button" className="underline" onClick={()=>jumpCase(label)}>{label} →</button>)}
                </div>}
                {data.creditors.length === 0 ? (
                  <div className="rounded-[4px] border border-dashed border-[#bdc6d0] bg-[#f4f6f8]/60 p-8 text-center">
                    <p className="mb-3 text-sm text-[#4b6086]">
                      채권 종류를 선택해 첫 번째 채권을 추가하세요.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {quickAddKinds.map((item) => (
                        <button
                          key={item.kind}
                          type="button"
                          className={primaryButton}
                          onClick={() => addIndependentClaim(item.kind)}
                        >
                          + {item.label}
                        </button>
                      ))}
                      {extraAddKinds.map((value) => (
                        <button
                          key={value}
                          type="button"
                          className={secondaryButton}
                          onClick={() => addIndependentClaim(value)}
                        >
                          + {claimKinds[value]}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[270px_minmax(0,1fr)]">
                  {/* 좌측 채권자 사이드 패널 */}
                  <aside className="space-y-2 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] p-2.5 text-[13px] xl:sticky xl:top-40">
                    <div className="space-y-1.5 border-b border-[#dce2e8] pb-2">
                      <h3 className="text-[13px] font-bold text-[#17365d]">채권 추가</h3>
                      <p className="text-xs leading-5 text-[#4b6086]">같은 채권자도 채권별로 추가하세요. 이름을 다시 선택해도 별도로 등록됩니다.</p>
                      <div className="grid grid-cols-2 gap-1">
                        {quickAddKinds.map((item) => (
                          <button
                            key={item.kind}
                            type="button"
                            onClick={() => addIndependentClaim(item.kind)}
                            className="min-h-0! rounded-[3px] border border-[#bdc6d0] bg-white px-2 py-1 text-left text-xs font-medium text-[#17365d] hover:border-[#137975] hover:bg-[#e2f2f1]/60"
                          >
                            + {item.label}
                          </button>
                        ))}
                        <select
                          aria-label="기타 채권 추가"
                          value=""
                          onChange={(e) => {
                            if (e.target.value) addIndependentClaim(e.target.value as ClaimKindV2);
                          }}
                          className={`${inputClass} min-h-0! py-1! text-xs!`}
                        >
                          <option value="">+ 기타 권리</option>
                          {extraAddKinds.map((value) => (
                            <option key={value} value={value}>
                              {claimKinds[value]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs font-bold text-[#17365d]">
                      <span>
                        채권 {visible.length}
                        {visible.length !== count ? ` / ${count}건` : '건'}
                      </span>
                      <div className="flex items-center gap-2">
                        {count < 6 && (
                          <button
                            type="button"
                            className="min-h-0! px-1 text-xs font-medium text-[#4b6086] hover:text-[#17365d]"
                            onClick={() => setShowListFilter((v) => !v)}
                          >
                            {filterActive ? '필터 접기' : '검색·필터'}
                          </button>
                        )}
                        {(search || filter || incomplete || sortDate) && (
                          <button
                            type="button"
                            className="min-h-0! px-1 text-xs font-medium text-[#137975] underline"
                            onClick={() => {
                              resetFilters();
                              setSortDate(false);
                            }}
                          >
                            초기화
                          </button>
                        )}
                      </div>
                    </div>

                    {filterActive && (
                      <div className="space-y-1.5 border-b border-[#dce2e8] pb-2">
                        <input
                          aria-label="채권 검색"
                          className={`${inputClass} text-[13px]!`}
                          placeholder="채권자명·채권 종류·세목 검색"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                        />
                        <select
                          aria-label="채권 종류 필터"
                          className={`${inputClass} text-[13px]!`}
                          value={filter}
                          onChange={(e) => setFilter(e.target.value)}
                        >
                          <option value="">모든 채권</option>
                          {supportedClaimKinds.map((value) => (
                            <option key={value} value={value}>
                              {claimKinds[value]}
                            </option>
                          ))}
                        </select>
                        <div className="flex justify-between text-xs text-[#4b6086]">
                          <label className="flex cursor-pointer items-center gap-1">
                            <input type="checkbox" checked={incomplete} onChange={(e) => setIncomplete(e.target.checked)} />
                            <span>입력 필요만</span>
                          </label>
                          <label className="flex cursor-pointer items-center gap-1">
                            <input type="checkbox" checked={sortDate} onChange={(e) => setSortDate(e.target.checked)} />
                            <span>등기일순</span>
                          </label>
                        </div>
                      </div>
                    )}

                    <div className="max-h-60 space-y-1.5 overflow-auto xl:max-h-[calc(100vh-330px)]">
                      {!visible.length && <p className="py-2 text-center text-xs text-[#4b6086]">조건에 맞는 채권이 없습니다.</p>}
                      {visible.map(row => {
                        const {owner, claim, index, ownerIndex} = row;
                        const check = checks[ownerIndex][index];
                        const value = amountLabel(claim);
                        const derivType = claim.kind === 'pledgeSubrogation'
                          ? (claim.facts.subType?.value as DerivativeKind | '' | undefined)
                          : undefined;
                        const title = claim.kind === 'mortgage' && claim.facts.mortgageType?.value
                          ? (claim.facts.mortgageType.value === 'maximum' ? '근저당권 원금' : '저당권 원금')
                          : derivType
                            ? derivativeKindLabel(derivType)
                            : row.title;
                        const unnamedLabel = claim.kind === 'wage'
                          ? '근로자명 미입력'
                          : claim.kind === 'commercialTenant' || claim.kind === 'housingTenant'
                            ? '임차인명 미입력'
                            : claim.kind === 'jeonse'
                              ? '전세권자명 미입력'
                              : claim.kind === 'publicCharge'
                                ? '기관명 미입력'
                                : derivType === 'pledge'
                                  ? '질권자명 미입력'
                                  : derivType === 'fullSubrogation' || derivType === 'partialSubrogation'
                                    ? '대위변제자명 미입력'
                                    : '채권자명 미입력';
                        return (
                          <button type="button" key={row.key} aria-pressed={row === current}
                            onClick={() => {
                              setSelected(owner.id);
                              setActiveClaimIdx(index);
                            }}
                            className={`block w-full rounded-[3px] border px-2.5 py-2 text-left transition-colors ${
                              row === current ? 'border-[#137975] bg-[#e2f2f1]/70 shadow-[inset_3px_0_0_0_#137975]'
                              : 'border-[#dce2e8] bg-white hover:border-[#4b6086]'
                            }`}>
                            <span className={`float-right text-[11px] ${owner.name.trim() && !check.needsInput ? 'text-teal-800' : 'text-amber-800'}`}>
                              {owner.name.trim() ? check.status : '이름 필요'}
                            </span>
                            <strong className="block break-all text-[13px] text-[#17365d]">
                              {row.number}. {owner.name || unnamedLabel}
                            </strong>
                            <span className="block break-all text-xs leading-5 text-[#4b6086]">
                              {title} · {check.errors.length || (claim.kind !== 'wage' && invalidAmount(value)) ? '금액 확인' : value ? won(BigInt(value)) : derivType === 'fullSubrogation' ? '전액 승계' : '금액 미입력'}
                            </span>
                            {data.distributionPools && (() => {
                              const poolLabels = (claim.poolLinks ?? []).map(
                                (link) =>
                                  data.distributionPools!.pools.find((p) => p.id === link.poolId)?.label || '이름 미입력',
                              );
                              return poolLabels.length > 0 ? (
                                <span className="mt-0.5 inline-block rounded-[2px] border border-[#b9d9d7] bg-[#e2f2f1] px-1.5 py-0 text-[11px] font-medium text-[#0d5c59]">
                                  {poolLabels.length === 1 ? poolLabels[0] : `${poolLabels[0]} 외 ${poolLabels.length - 1}`}
                                </span>
                              ) : (
                                <span className="mt-0.5 inline-block rounded-[2px] border border-amber-200 bg-amber-50 px-1.5 py-0 text-[11px] font-medium text-amber-900">
                                  물건 미연결
                                </span>
                              );
                            })()}
                          </button>
                        );
                      })}
                    </div>
                  </aside>

                  {/* 우측 채권자 상세 편집기 */}
                  <div id="editor" className="min-w-0 scroll-mt-40 space-y-2.5">
                    {active && (
                      <article className="space-y-2.5" aria-label={`${current?.number}번째 채권`}>
                        {/* 통합 채권자·권리 헤더 바 */}
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-2">
                          <div className="flex min-w-0 basis-full flex-wrap items-center gap-2 lg:flex-1">
                            <span className="rounded-[3px] bg-[#e2f2f1] px-2 py-0.5 text-xs font-bold text-[#0d5c59]">
                              채권 {current?.number}
                            </span>
                            <input
                              id="creditor-name-input" list="case-creditor-names" autoComplete="off"
                              type="text"
                              aria-label={
                                activeClaim?.kind === 'wage'
                                  ? '근로자명'
                                  : activeClaim?.kind === 'commercialTenant'
                                    ? '상가 임차인명'
                                    : activeClaim?.kind === 'housingTenant'
                                      ? '주택 임차인명'
                                      : activeClaim?.kind === 'jeonse'
                                        ? '전세권자명'
                                        : activeClaim?.kind === 'publicCharge'
                                          ? '공과금 기관명'
                                          : activeClaim?.kind === 'pledgeSubrogation'
                                            ? activeClaim.facts.subType?.value === 'pledge'
                                              ? '질권자명'
                                              : activeClaim.facts.subType?.value === 'fullSubrogation' ||
                                                  activeClaim.facts.subType?.value === 'partialSubrogation'
                                                ? '대위변제자명'
                                                : '질권자 또는 대위변제자명'
                                            : '채권자명 또는 기관명'
                              }
                              placeholder={
                                activeClaim?.kind === 'wage'
                                  ? '근로자명 (예: 김근로)'
                                  : activeClaim?.kind === 'commercialTenant'
                                    ? '상가 임차인명 (예: (주)대한상사, 김임차)'
                                    : activeClaim?.kind === 'housingTenant'
                                      ? '임차인명 (예: 김임차)'
                                      : activeClaim?.kind === 'jeonse'
                                        ? '전세권자명 (예: 김전세)'
                                        : activeClaim?.kind === 'publicCharge'
                                          ? '공과금 기관명 (예: 국민건강보험공단, 근로복지공단)'
                                          : activeClaim?.kind === 'pledgeSubrogation'
                                            ? activeClaim.facts.subType?.value === 'pledge'
                                              ? '질권자명 (예: OO저축은행)'
                                              : activeClaim.facts.subType?.value === 'fullSubrogation' ||
                                                  activeClaim.facts.subType?.value === 'partialSubrogation'
                                                ? '대위변제자명 (예: 주택도시보증공사)'
                                                : '질권자 또는 대위변제자명'
                                            : '채권자명 또는 기관명 (예: 국민은행, 김임차)'
                              }
                              maxLength={200}
                              value={active.name}
                              onChange={(e) => {
                                const renamed = renameClaim(data.creditors, active, currentClaimIdx, e.target.value);
                                if (!renamed) return setNotice('채권을 분리할 수 없습니다. 채권 수와 세목 묶음을 확인하세요.');
                                updateCase('creditors', renamed.creditors);
                                setSelected(renamed.id);
                                setActiveClaimIdx(renamed.index);
                              }}
                              className={`${inputClass} flex-1 basis-40 font-medium sm:max-w-xs`}
                            />
                            <datalist id="case-creditor-names">
                              {names.map(name => <option key={name} value={name} />)}
                            </datalist>
                            {activeClaim && (
                              <select
                                aria-label="권리 종류"
                                value={activeClaim.kind}
                                onChange={(e) => changeKind(active.id, activeClaim, e.target.value as ClaimKindV2)}
                                className={`${inputClass} sm:w-auto! text-[13px]! font-medium`}
                              >
                                {(supportedClaimKinds.includes(activeClaim.kind)
                                  ? supportedClaimKinds
                                  : [...supportedClaimKinds, activeClaim.kind]
                                ).map((value) => (
                                  <option key={value} value={value}>
                                    {claimKinds[value]}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                          <div className="flex w-full flex-wrap items-center gap-1.5 lg:w-auto">
                            {missingLabels.length > 0 && (
                              <button
                                type="button"
                                title={missingLabels.join(', ')}
                                onClick={() => jump(active.id, currentClaimIdx, missingLabels[0])}
                                className="min-h-0! rounded-[3px] border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
                              >
                                미입력 {missingLabels.length}건 · {missingLabels[0]} →
                              </button>
                            )}
                            {activeClaim && <>
                              <button type="button" className={secondaryButton}
                                onClick={() => addIndependentClaim(activeClaim.kind, activeClaim)}>채권 복사</button>
                              <button type="button" className={dangerButton}
                                onClick={() => deleteEntry(activeClaim)}>채권 삭제</button>
                            </>}
                          </div>
                        </div>

                        {activeClaim && taxItem(activeClaim) && active.claims.filter(taxItem).length > 1 && (
                          <p className="text-xs text-[#4b6086]">기관명은 이 세목 묶음에 함께 적용됩니다. 복사와 삭제는 선택한 세목에만 적용됩니다.</p>
                        )}
                        {activeClaim && taxItem(activeClaim) && (
                          <TaxRows
                            data={prepared}
                            catalog={catalog}
                            creditor={active}
                            updateFact={updateFact}
                            addClaim={addClaim}
                            copyCommon={(source)=>{
                              const {claims,copied}=copyTaxFields(active.claims,source);
                              if(copied)updateCreditor(active.id,{claims});
                              setNotice(copied ? '빈칸 '+copied+'곳에 복사했습니다. 세목별로 확인하세요.' : '복사할 빈칸이 없습니다.');
                            }}
                            onSelectClaim={(index) => setActiveClaimIdx(index)}
                            onDeleteClaim={claimId => {
                              const item = active.claims.find(q => q.id === claimId);
                              if (item) deleteEntry(item);
                            }}
                          />
                        )}

                        <div>
                          {activeClaim && (
                            <div
                              key={current?.key}
                              id={'claim-' + currentClaimIdx}
                              className="space-y-3 rounded-[4px] border border-[#dce2e8] bg-white p-3.5"
                              aria-label={`채권 ${current?.number} 상세 입력`}
                            >
                              <MissingLabels.Provider value={missingLabels}>
                              {data.distributionPools && <PoolLinks config={data.distributionPools} claim={activeClaim}
                                change={patch => {
                                  updateClaim(active.id, activeClaim.id, patch);
                                  if (activeClaim.kind === 'mortgage' && data.distributionPools?.jointConfirmed)
                                    updateCase('distributionPools', { ...data.distributionPools, jointConfirmed: false });
                                }}
                                confirm={jointConfirmed => updateCase('distributionPools', { ...data.distributionPools!, jointConfirmed })} />}

                              {activeReview?.excluded && <p className="text-xs text-amber-900">배당 제외 · {activeReview.reasons[0]}</p>}
                              {entry && !wageForm && (activeClaim.poolLinks?.length ?? 0) < 2 && <div className="rounded border border-[#b9d9d7] bg-[#f1f9f8] px-3 py-2 text-xs leading-5 text-[#17365d]">
                                <strong>{entry.registered && !entry.application && activeReview && !activeReview.issues.length && !activeReview.excluded ? '당연배당 · ' : '참가 근거 · '}{entry.basis}</strong>
                                {entry.explanation && <span> · {entry.explanation}</span>}
                                {entry.record && (!entry.optional || !entry.record.endsWith('미입력')) && <p>{entry.record}</p>}
                                {entry.optional && !entry.publicDebt && <p>실제 배당요구를 한 경우에만 요구일을 입력하세요. {entry.late && '종기 후 요구만으로 기존 인정 범위가 늘어나지 않습니다.'}</p>}
                                {!entry.optional && entry.basis === '배당요구' && <p>배당요구 종기 {data.demandDeadline || '미입력'} · 종기 내 요구 여부를 확인하세요.</p>}
                              </div>}
                              {!!missingLabels.length && <div className="flex flex-wrap gap-x-3 gap-y-1 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                                <strong>미입력 항목</strong>
                                {missingLabels.map(label=><button key={label} type="button" className="underline"
                                  onClick={()=>jump(active.id,currentClaimIdx,label)}>{label} →</button>)}
                              </div>}
                              {unified && !wageForm && <p className="text-xs text-[#4b6086]">* 표시된 항목을 확인하세요. 선택 금액인 이자·비용·가산금·연체차임 등은 빈칸을 0원으로 계산합니다.</p>}
                              {unified && showDebtKey && <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                                <Field label="채권 식별번호 (중복 구분용)" maxLength={100} value={activeClaim.debtKey || ''}
                                  onChange={(debtKey) => updateClaim(active.id, activeClaim.id, { debtKey })} />
                                <p className="self-end text-xs text-[#4b6086] sm:col-span-2">
                                  동일 채무인지 먼저 확인하세요. 서로 다른 채권만 다른 번호로 구분하세요.
                                </p>
                              </div>}
                              {wageForm && preparedClaim ? (
                                <WageFields key={activeClaim.id} data={prepared} claim={activeClaim} prepared={preparedClaim}
                                  assessment={activeRow?.wage}
                                  optionalDemand={!!entry?.optional}
                                  update={(key,patch) => updateFact(active.id,activeClaim,key,patch)}
                                  change={patch => updateClaim(active.id,activeClaim.id,patch)}
                                  addWorker={() => addIndependentClaim('wage', undefined, activeClaim)} />
                              ) : detailedKind(activeClaim.kind) && activeClaim.kind === 'mortgage' ? (
                                <MortgageReview
                                  data={prepared}
                                  claim={activeClaim}
                                  assessment={(activeClaim.poolLinks?.length ?? 0) > 1 ? undefined : activeRow?.mortgage}
                                  preparedClaim={preparedClaim}
                                  update={(key, patch) => updateFact(active.id, activeClaim, key, patch)}
                                  updateClaim={(patch) => updateClaim(active.id, activeClaim.id, patch)}
                                  onAddDerivative={(subType) => addDerivativeClaim(active.id, activeClaim, subType)}
                                  onJumpToClaim={(creditorId, claimIndex) => jump(creditorId, claimIndex)}
                                />
                              ) : (
                                <div className="space-y-3">
                                  {detailedKind(activeClaim.kind) ? (
                                    (() => {
                                      const evalClaim = preparedClaim ?? activeClaim;
                                      const defs = claimFields[activeClaim.kind].filter((def) => {
                                        if (activeClaim.kind === 'general') {
                                          if (['interestRate', 'interestStart', 'interestEnd', 'extension'].includes(def.key))
                                            return false;
                                          if (def.key === 'calculateInterest')
                                            return evalClaim.facts.principalOnly?.value !== 'yes';
                                          if (def.key === 'interestAllowed')
                                            return (
                                              evalClaim.facts.principalOnly?.value !== 'yes' &&
                                              (Number(activeClaim.claimedInterest) > 0 ||
                                                evalClaim.facts.calculateInterest?.value === 'yes' ||
                                                !!activeClaim.facts.interestAllowed?.value)
                                            );
                                          if (def.key === 'costAllowed')
                                            return (
                                              evalClaim.facts.principalOnly?.value !== 'yes' &&
                                              (Number(activeClaim.claimedCosts) > 0 ||
                                                !!activeClaim.facts.costAllowed?.value)
                                            );
                                        }
                                        if (activeClaim.kind === 'provisional') {
                                          const regDate = activeClaim.facts.registrationDate?.value || '';
                                          const hasSameDayConflict = Boolean(
                                            regDate &&
                                              (data.firstRegistrationDate === regDate ||
                                                data.creditors.some((owner) =>
                                                  owner.claims.some(
                                                    (other) =>
                                                      other.id !== activeClaim.id &&
                                                      ['jeonse', 'mortgage', 'securityRegistration', 'provisional'].includes(other.kind) &&
                                                      other.facts.registrationDate?.value === regDate,
                                                  ),
                                                )),
                                          );
                                          const submitted = activeClaim.facts.titleSubmittedDate?.value || '';
                                          if (def.key === 'demandFiled')
                                            return (
                                              !!activeClaim.facts.demandFiled?.value ||
                                              (isLaterProvisional && (!isConvertedProvisional || isLateConverted))
                                            );
                                          if (def.key === 'openingReceipt')
                                            return !!data.firstRegistrationDate && data.firstRegistrationDate === regDate;
                                          if (def.key === 'registrationReceipt')
                                            return !!activeClaim.facts.registrationReceipt?.value || hasSameDayConflict;
                                          if (def.key === 'titleSubmittedDate')
                                            return !isConvertedProvisional || !!submitted;
                                          if (def.key === 'titleObtainedDate' || def.key === 'paymentProof')
                                            return (
                                              (!isConvertedProvisional && !!submitted) ||
                                              !!activeClaim.facts[def.key]?.value ||
                                              activeClaim.facts.titleAttached?.value === 'yes'
                                            );
                                          if (def.key === 'titleAttached')
                                            return (
                                              !!activeClaim.facts.titleAttached?.value ||
                                              (!isConvertedProvisional &&
                                                !!submitted &&
                                                (!data.demandDeadline || submitted <= data.demandDeadline))
                                            );
                                          if (def.key === 'depositStatus')
                                            return !!activeClaim.facts.depositStatus?.value;
                                        }
                                        return true;
                                      });
                                      return (
                                        <CaseFacts
                                          data={prepared}
                                          catalog={catalog}
                                          creditor={active}
                                          claim={activeClaim}
                                          fieldsOverride={defs}
                                          leadingEssential={leadingEssential}
                                          trailingEssential={trailingEssential}
                                          updateFact={updateFact}
                                          onJumpToClaim={(creditorId, claimIndex) => jump(creditorId, claimIndex)}
                                        />
                                      );
                                    })()
                                  ) : (
                                    <CaseFacts
                                      data={prepared}
                                      catalog={catalog}
                                      creditor={active}
                                      claim={activeClaim}
                                      leadingEssential={leadingEssential}
                                      trailingEssential={trailingEssential}
                                      updateFact={updateFact}
                                      onJumpToClaim={(creditorId, claimIndex) => jump(creditorId, claimIndex)}
                                      onChangeBuildingType={(buildingType) => updateCase('buildingType', buildingType)}
                                      onClearLegacyClaimed={() =>
                                        updateClaim(
                                          active.id,
                                          activeClaim.id,
                                          activeClaim.kind === 'jeonse'
                                            ? { claimedInterest: '', claimedCosts: '' }
                                            : {
                                                claimedPrincipal: '',
                                                claimedInterest: '',
                                                claimedCosts: '',
                                              },
                                        )
                                      }
                                    />
                                  )}
                                  {unified &&
                                    activeClaim.kind === 'general' &&
                                    (activeClaim.evidenceSubmittedDate ||
                                      (activeClaim.participationRoute !== 'auction' &&
                                        activeClaim.demandDate &&
                                        (activeClaim.facts.titleObtainedDate?.value || '') > activeClaim.demandDate)) && (
                                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                                        <Field
                                          label="집행권원 보완서류 제출일"
                                          type="date"
                                          value={activeClaim.evidenceSubmittedDate}
                                          onChange={(evidenceSubmittedDate) =>
                                            updateClaim(active.id, activeClaim.id, { evidenceSubmittedDate })
                                          }
                                        />
                                      </div>
                                    )}
                                  {activeClaim.kind === 'general' &&
                                    activeClaim.facts.principalOnly?.value !== 'yes' &&
                                    (activeClaim.facts.calculateInterest?.value === 'yes' ||
                                      !!activeClaim.facts.interestRate?.value ||
                                      !!activeClaim.facts.interestStart?.value ||
                                      !!activeClaim.facts.interestEnd?.value) && (
                                      <section className="space-y-2.5 rounded-[4px] border border-[#b9d9d7] bg-[#f4fbfa] p-3">
                                        <h5 className="flex items-center gap-1.5 text-[13px] font-bold text-[#0d5c59]">
                                          <span aria-hidden="true" className="text-[#137975]">▪</span>
                                          연이율 이자 자동 계산
                                        </h5>
                                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                                          {(['interestRate', 'interestStart', 'interestEnd'] as const).map((key) => {
                                            const def = claimFields.general.find((f) => f.key === key);
                                            if (!def) return null;
                                            return (
                                              <FactField
                                                key={key}
                                                definition={def}
                                                fact={activeClaim.facts[key]}
                                                onChange={(patch) => updateFact(active.id, activeClaim, key, patch)}
                                              />
                                            );
                                          })}
                                        </div>
                                      </section>
                                    )}
                                  {activeClaim.kind === 'general' &&
                                    (activeClaim.facts.limited?.value === 'yes' ||
                                      activeClaim.initialRequestedAmount ||
                                      activeClaim.laterStatementAmount ||
                                      activeClaim.laterStatementDate) && (
                                      <section className="space-y-2.5 rounded-[4px] border border-amber-200 bg-amber-50/40 p-3">
                                        <h5 className="flex items-center gap-1.5 text-[13px] font-bold text-amber-950">
                                          <span aria-hidden="true" className="text-amber-700">▪</span>
                                          한정 청구 · 추가 배당요구
                                        </h5>
                                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                                          <Field
                                            label="최초 신청액"
                                            type="money"
                                            value={activeClaim.initialRequestedAmount}
                                            onChange={(value) =>
                                              updateClaim(active.id, activeClaim.id, { initialRequestedAmount: value })
                                            }
                                          />
                                          {(activeClaim.participationRoute === 'auction' ||
                                            !!activeClaim.facts.extension?.value ||
                                            !!activeClaim.laterStatementAmount ||
                                            !!activeClaim.laterStatementDate) &&
                                            (() => {
                                              const extDef = claimFields.general.find((f) => f.key === 'extension');
                                              return extDef ? (
                                                <FactField
                                                  definition={extDef}
                                                  fact={activeClaim.facts.extension}
                                                  onChange={(patch) => updateFact(active.id, activeClaim, 'extension', patch)}
                                                />
                                              ) : null;
                                            })()}
                                          {(activeClaim.facts.extension?.value === 'yes' ||
                                            activeClaim.laterStatementAmount ||
                                            activeClaim.laterStatementDate) && (
                                            <>
                                              <Field
                                                label="후속 채권계산서 금액"
                                                type="money"
                                                value={activeClaim.laterStatementAmount}
                                                onChange={(value) =>
                                                  updateClaim(active.id, activeClaim.id, { laterStatementAmount: value })
                                                }
                                              />
                                              <Field
                                                label="채권계산서 제출일"
                                                type="date"
                                                value={activeClaim.laterStatementDate}
                                                onChange={(value) =>
                                                  updateClaim(active.id, activeClaim.id, { laterStatementDate: value })
                                                }
                                              />
                                            </>
                                          )}
                                        </div>
                                      </section>
                                    )}
                                  {showProvisionalDemand && demandField && (
                                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                                      {demandField}
                                    </div>
                                  )}
                                  {isConvertedProvisional && (
                                    <section className="space-y-2.5 rounded-[4px] border border-[#b9d9d7] bg-[#f4fbfa] p-3">
                                      <h5 className="flex items-center gap-1.5 text-[13px] font-bold text-[#0d5c59]">
                                        <span aria-hidden="true" className="text-[#137975]">▪</span>
                                        본압류 이전 정보
                                      </h5>
                                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                                        <Field
                                          label="본압류 이전일 (경매신청일)"
                                          type="date"
                                          value={activeClaim.auctionApplicationDate}
                                          onChange={(auctionApplicationDate) =>
                                            updateClaim(active.id, activeClaim.id, { auctionApplicationDate })
                                          }
                                        />
                                      </div>
                                      <p className="text-xs leading-5 text-[#4b6086]">
                                        본압류 이전은 확정 집행권원에 기한 집행으로 보아 직접 지급으로 계산합니다. 배당요구 종기 내 이전이고 실제 신고액이 가압류 청구금액을 초과하면 초과분은 일반채권(후순위)으로 분리됩니다. 같은 채권을 일반채권으로 중복 입력하지 마세요.
                                      </p>
                                    </section>
                                  )}
                                  {showProvisionalClaimed && (
                                    <section className="space-y-2.5 rounded-[4px] border border-[#b9d9d7] bg-[#f4fbfa] p-3">
                                      <h5 className="flex items-center gap-1.5 text-[13px] font-bold text-[#0d5c59]">
                                        <span aria-hidden="true" className="text-[#137975]">▪</span>
                                        신고 채권액
                                      </h5>
                                      {isConvertedProvisional && activeClaim.facts.reported?.value === 'no' && (
                                        <p className="text-xs text-[#4b6086]">
                                          비워 두면 가압류 청구금액을 그대로 적용합니다. 초과분(이자 등)을 반영하려면 실제 신고 원금을 입력하세요.
                                        </p>
                                      )}
                                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                                        <Field
                                          label={
                                            isConvertedProvisional && activeClaim.facts.reported?.value === 'no'
                                              ? '실제 신고 원금 (선택)'
                                              : '실제 신고 원금'
                                          }
                                          type="money"
                                          value={activeClaim.claimedPrincipal}
                                          onChange={(claimedPrincipal) =>
                                            updateClaim(active.id, activeClaim.id, { claimedPrincipal })
                                          }
                                        />
                                        <Field
                                          label="신고 이자 (선택)"
                                          type="money"
                                          value={activeClaim.claimedInterest}
                                          onChange={(claimedInterest) =>
                                            updateClaim(active.id, activeClaim.id, { claimedInterest })
                                          }
                                        />
                                        <Field
                                          label="신고 비용 (선택)"
                                          type="money"
                                          value={activeClaim.claimedCosts}
                                          onChange={(claimedCosts) =>
                                            updateClaim(active.id, activeClaim.id, { claimedCosts })
                                          }
                                        />
                                      </div>
                                    </section>
                                  )}
                                  {(activeClaim.kind === 'nationalTax' || activeClaim.kind === 'localTax') &&
                                    active.claims.filter((c) => c.kind === 'nationalTax' || c.kind === 'localTax').length === 1 && (
                                      <div className="flex justify-end">
                                        <button
                                          type="button"
                                          className="min-h-0! text-xs font-medium text-[#137975] underline"
                                          onClick={() => addClaim(active, activeClaim.kind)}
                                        >
                                          + 같은 기관에 {claimKinds[activeClaim.kind]} 세목 추가 (일괄 입력 표로 전환)
                                        </button>
                                      </div>
                                    )}
                                </div>
                              )}

                              {activeRow?.unsecured && (
                                <p className="text-[13px] font-medium text-[#17365d]">
                                  원금·이자·비용 합계 {activeRow.unsecured.total === undefined ? '입력 확인 필요' : won(activeRow.unsecured.total)}
                                </p>
                              )}
                              {activeClaim.kind === 'provisional' && (
                                <section className="space-y-2 rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] p-3">
                                  <h5 className="flex items-center gap-1.5 text-[13px] font-bold text-[#17365d]">
                                    <span aria-hidden="true" className="text-[#137975]">▪</span>
                                    배당표 표시용 사건번호 (선택)
                                  </h5>
                                  <p className="text-xs text-[#4b6086]">법원명과 사건번호를 함께 입력하세요. 배당이유에만 표시되며 배당순위나 본압류 이행 판단에는 사용하지 않습니다.</p>
                                  <div className="grid min-w-0 gap-2.5 sm:grid-cols-2">
                                    <Field label="가압류 사건번호 (선택)" maxLength={100} placeholder="예) 대전지법 2024카단1234"
                                      value={activeClaim.attachmentCaseNumber ?? ''}
                                      onChange={attachmentCaseNumber => updateClaim(active.id, activeClaim.id, { attachmentCaseNumber })} />
                                    <Field label="집행권원 사건번호 (선택)" maxLength={100} placeholder="예) 대전지법 2024차전1234"
                                      value={activeClaim.titleCaseNumber ?? ''}
                                      onChange={titleCaseNumber => updateClaim(active.id, activeClaim.id, { titleCaseNumber })} />
                                  </div>
                                </section>
                              )}
                              {activeClaim.kind === 'general' && (
                                <section className="space-y-2 rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] p-3">
                                  <h5 className="flex items-center gap-1.5 text-[13px] font-bold text-[#17365d]">
                                    <span aria-hidden="true" className="text-[#137975]">▪</span>
                                    배당표 표시용 사건번호 (선택)
                                  </h5>
                                  <p className="text-xs text-[#4b6086]">법원명과 사건번호를 함께 입력하세요. 배당이유에만 표시되며 배당순위 판단에는 사용하지 않습니다.</p>
                                  <div className={`grid min-w-0 gap-2.5 ${activeClaim.attachmentCaseNumber ? 'sm:grid-cols-2' : 'sm:grid-cols-1'}`}>
                                    <Field label="집행권원 사건번호 (선택)" maxLength={100} placeholder="예) 대전지법 2024차전1234"
                                      value={activeClaim.titleCaseNumber ?? ''}
                                      onChange={titleCaseNumber => updateClaim(active.id, activeClaim.id, { titleCaseNumber })} />
                                    {activeClaim.attachmentCaseNumber && (
                                      <Field label="가압류 사건번호 (선택)" maxLength={100} placeholder="예) 대전지법 2024카단1234"
                                        value={activeClaim.attachmentCaseNumber}
                                        onChange={attachmentCaseNumber => updateClaim(active.id, activeClaim.id, { attachmentCaseNumber })} />
                                    )}
                                  </div>
                                </section>
                              )}
                              </MissingLabels.Provider>
                              {!!activeIssues?.length && (
                                <details open={wageForm && !missingLabels.length} className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                  <summary className="cursor-pointer font-medium">이 권리 확인 사항 {activeIssues.length}건{!wageForm && ' · ' + activeIssues[0]}</summary>
                                  <ul className="mt-2 list-disc space-y-1 pl-4">
                                    {activeIssues.map((issue, i) => <li key={i}>{issue}</li>)}
                                  </ul>
                                </details>
                              )}
                              {/* 시점별 금액 변동 · 검토 메모 (기본 접힘) */}
                              <details
                                open={
                                  eventRows.length > 0 ||
                                  !!activeClaim.notes.trim()
                                }
                                className="rounded-[4px] border border-[#dce2e8] bg-[#f8fafb] px-3 py-2"
                              >
                                <summary className="cursor-pointer text-xs font-medium text-[#4b6086]">
                                  시점별 금액 변동 · 검토 메모 (변동 내역 {eventRows.length}건)
                                </summary>
                            <div className="mt-3 space-y-3">
                              <div className="rounded-[4px] border border-[#dce2e8] bg-white p-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <h5 className="text-[13px] font-bold text-[#17365d]">시점별 금액 내역</h5>
                                    <p className="mt-0.5 text-xs text-[#4b6086]">
                                      {wageForm ? '임금 발생 기간 등 참고 자료입니다. 원금에 합산하지 않습니다. 대위변제 내역은 대지급금 영역에 입력하세요.' : !detailedKind(activeClaim.kind)
                                        ? '증액 보증금은 새 확정일자와 증빙을 함께 기록하세요.'
                                        : activeClaim.kind === 'mortgage'
                                          ? '추가 대출 잔존 원금은 실제 원금에 이미 포함된 금액입니다. 발생일을 기준으로 확정 후 잔액만 차감합니다.'
                                          : '보증금 증액, 임금 발생 기간, 대위변제 등은 건별로 기록합니다. 공통 신고액과 자동 합산하지 않습니다.'}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    className={secondaryButton}
                                    onClick={() => {
                                      if (activeClaim.events.length >= 100) {
                                        setNotice('금액 내역은 채권당 100건까지 저장할 수 있습니다.');
                                        return;
                                      }
                                      updateClaim(active.id, activeClaim.id, {
                                        events: [
                                          ...activeClaim.events,
                                          {
                                            id: crypto.randomUUID(),
                                            kind: eventsFor(activeClaim.kind)[0],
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
                                {eventRows.map((event, eventIndex) => (
                                  <div
                                    key={event.id}
                                    className="mt-2.5 grid gap-2 rounded-[3px] border border-[#dce2e8] bg-[#f8fafb] p-2.5 md:grid-cols-3"
                                    aria-label={`${eventIndex + 1}번째 금액 내역`}
                                  >
                                    <SelectField
                                      label="내역 종류"
                                      value={event.kind}
                                      options={eventsFor(activeClaim.kind).filter(k => !wageForm || k !== 'subrogation').map((value) => ({
                                        value,
                                        label: eventKinds[value],
                                      }))}
                                      onChange={(value) =>
                                        updateClaim(active.id, activeClaim.id, {
                                          events: activeClaim.events.map((item) =>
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
                                        updateClaim(active.id, activeClaim.id, {
                                          events: activeClaim.events.map((item) =>
                                            item.id === event.id ? { ...item, amount: value } : item,
                                          ),
                                        })
                                      }
                                    />
                                    <Field
                                      label={event.kind === 'depositIncrease' ? '증액분 확정일자' : '기준일'}
                                      type="date"
                                      value={event.date}
                                      onChange={(value) =>
                                        updateClaim(active.id, activeClaim.id, {
                                          events: activeClaim.events.map((item) =>
                                            item.id === event.id ? { ...item, date: value } : item,
                                          ),
                                        })
                                      }
                                    />
                                    <Field
                                      label="내용"
                                      type="memo"
                                      value={event.note}
                                      onChange={(value) =>
                                        updateClaim(active.id, activeClaim.id, {
                                          events: activeClaim.events.map((item) =>
                                            item.id === event.id ? { ...item, note: value } : item,
                                          ),
                                        })
                                      }
                                    />
                                    <div className="flex flex-col justify-between gap-1.5">
                                      <Field
                                        label={event.kind === 'depositIncrease' ? '증빙 출처 (필수)' : '출처'}
                                        placeholder={event.kind === 'depositIncrease' ? '예) 변경계약서·확정일자부' : undefined}
                                        value={event.source}
                                        onChange={(value) =>
                                          updateClaim(active.id, activeClaim.id, {
                                            events: activeClaim.events.map((item) =>
                                              item.id === event.id ? { ...item, source: value } : item,
                                            ),
                                          })
                                        }
                                      />
                                      <button
                                        type="button"
                                        className="min-h-0! self-end text-xs font-medium text-red-700 underline"
                                        onClick={() =>
                                          updateClaim(active.id, activeClaim.id, {
                                            events: activeClaim.events.filter((item) => item.id !== event.id),
                                          })
                                        }
                                      >
                                        내역 삭제
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>

                              <Field
                                label="검토 메모"
                                type="memo"
                                maxLength={2000}
                                value={activeClaim.notes}
                                onChange={(value) => updateClaim(active.id, activeClaim.id, { notes: value })}
                              />
                            </div>
                          </details>
                        </div>
                      )}
                    </div>
                      </article>
                    )}
                  </div>
                </div>
                )}

            <nav className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-2" aria-label="입력 단계 이동">
              <button
                type="button"
                className={secondaryButton}
                onClick={() => {
                  setStep('case');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                ← ① 사건·기준 설정
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {nextRow && (
                  <button
                    type="button"
                    className={secondaryButton}
                    onClick={() => jump(nextRow.owner.id, nextRow.index)}
                  >
                    다음 채권 →
                  </button>
                )}
                <button
                  type="button"
                  className={primaryButton}
                  onClick={() => {
                    setStep('report');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                >
                  다음: ③ 배당표·분석 결과 →
                </button>
              </div>
            </nav>
          </div>
            );
          })()}

        {/* STEP 3: 배당표·분석 결과 */}
        {step === 'report' && (caseMoneyError || excessDetails) && (
          <div role="alert" className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            배당표를 확인하려면 사건 금액을 먼저 수정하세요.
            <button type="button" className="ml-2 underline"
              onClick={() => jumpCase(caseMoneyError ? '금액 오류' : '기타 배당재원 명세 초과')}>입력 위치로 이동</button>
          </div>
        )}
        {step === 'report' && result && !caseMoneyError && !excessDetails && (
          <div id="analysis" className="scroll-mt-40 space-y-3">
            <div id="distribution-statement" className="scroll-mt-40 space-y-2.5">
              {showReasons && (
                <button type="button" className={`${secondaryButton} auction-no-print`} onClick={() => setShowReasons(false)}>
                  ← 배당표로 돌아가기
                </button>
              )}
              {example && !showReasons && (
                <LessonReview id={example} />
              )}
              <DistributionReport
                data={prepared}
                result={result}
                showDraft={!showReasons}
                edit={(i,key) => {
                  const c=data.creditors[i];
                  const j=claimPosition(c,key);
                  resetFilters();
                  jump(c.id,j,checks[i]?.[j]?.missing[0]);
                }}
                navigate={(targetStep) => {
                  if (targetStep === 0) setStep('case');
                  else if (targetStep === 1) setStep('creditors');
                  else setShowReasons(true);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            </div>

            <nav className="auction-no-print flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-2" aria-label="입력 단계 이동">
              <button
                type="button"
                className={secondaryButton}
                onClick={() => {
                  setStep('creditors');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                ← ② 채권 입력
              </button>
              {!result.draft && <span className="text-xs text-amber-900">
                배당표 계산을 완료하면 미리볼 수 있습니다.
              </span>}
              <button type="button" className={primaryButton} disabled={!result.draft} onClick={() => setShowPreview(true)}>
                배당표 미리보기
              </button>
            </nav>
          </div>
        )}
      </fieldset>

      {/* 모달 1: 저장된 사건 불러오기 */}
      {showLoadModal && (
        <div className="auction-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white shadow-xl">
            <div className="border-b border-[#dce2e8] bg-[#f4f6f8] px-4 py-3">
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-[15px] font-bold text-[#17365d]">
                  저장된 사건 불러오기 (
                  {hasLoadFilter ? `${filteredSaved.length}건 / 전체 ${savedCases.length}건` : `${savedCases.length}건`})
                </h3>
                <button
                  type="button"
                  onClick={() => setShowLoadModal(false)}
                  aria-label="닫기"
                  className="rounded-[3px] p-1 text-[#4b6086] hover:bg-[#e2e8f0] hover:text-[#17365d]"
                >
                  ✕
                </button>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  placeholder="사건명, 법원 또는 배당기일 검색"
                  value={loadSearch}
                  onChange={(e) => setLoadSearch(e.target.value)}
                  className={`${inputClass} sm:flex-1`}
                />
                <select
                  aria-label="배당기일 필터"
                  value={loadDateFilter}
                  onChange={(e) => setLoadDateFilter(e.target.value)}
                  className={`${inputClass} sm:w-48`}
                >
                  <option value="">전체 배당기일</option>
                  {distributionDateOptions.dates.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.value} ({option.count}건)
                    </option>
                  ))}
                  {distributionDateOptions.unsetCount > 0 && (
                    <option value={UNSET_DISTRIBUTION_DATE}>
                      배당기일 미입력 ({distributionDateOptions.unsetCount}건)
                    </option>
                  )}
                </select>
                <select
                  aria-label="사건 정렬"
                  value={loadSort}
                  onChange={(e) => setLoadSort(e.target.value as SavedCaseSort)}
                  className={`${inputClass} sm:w-36`}
                >
                  <option value="updated">최근 수정순</option>
                  <option value="dateDesc">배당기일 최신순</option>
                  <option value="dateAsc">배당기일 빠른순</option>
                </select>
                {hasLoadFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setLoadSearch('');
                      setLoadDateFilter('');
                    }}
                    className={`${secondaryButton} shrink-0`}
                  >
                    초기화
                  </button>
                )}
              </div>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-4">
              {filteredSaved.length === 0 ? (
                <div className="py-8 text-center text-sm text-[#4b6086]">
                  <p>{savedCases.length === 0 ? '저장된 경매배당 사건이 없습니다.' : '조건에 맞는 저장 사건이 없습니다.'}</p>
                  {hasLoadFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setLoadSearch('');
                        setLoadDateFilter('');
                      }}
                      className={`${secondaryButton} mt-3`}
                    >
                      필터 초기화
                    </button>
                  )}
                </div>
              ) : (
                filteredSaved.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#dce2e8] bg-white px-3 py-2 text-[13px] hover:border-[#137975] hover:bg-[#f0f8f8]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#17365d]">{item.title}</span>
                        {recordId === item.id && (
                          <span className="rounded-[2px] border border-[#b9d9d7] bg-[#e2f2f1] px-1.5 text-[11px] font-semibold text-[#0d5c59]">
                            현재 사건{dirty ? ' · 미저장 변경' : ''}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#4b6086]">
                        배당기일 {item.distribution_date || '미입력'} · {item.court || '법원 미입력'} ·{' '}
                        {item.version === '3' ? '계산 저장본' : item.version === '2' ? '입력 초안' : '구형(지원 종료)'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {(item.version === '2' || item.version === '3') && (
                        <button type="button" className={secondaryButton} disabled={busy} onClick={() => loadCase(item.id)}>
                          불러오기
                        </button>
                      )}
                      <button type="button" className={dangerButton} disabled={busy} onClick={() => deleteCase(item.id)}>
                        삭제
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 모달 2: 연습 사례 선택 */}
      {showExampleModal && (
        <div className="auction-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[80vh] w-full max-w-3xl flex-col overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#dce2e8] bg-[#f4f6f8] px-4 py-3">
              <h3 className="text-[15px] font-bold text-[#17365d]">경매배당 연습 사례</h3>
              <button
                type="button"
                onClick={() => setShowExampleModal(false)}
                aria-label="닫기"
                className="rounded-[3px] p-1 text-[#4b6086] hover:bg-[#e2e8f0] hover:text-[#17365d]"
              >
                ✕
              </button>
            </div>
            <LessonList active={example} busy={busy} open={openExample} />
          </div>
        </div>
      )}

      {/* 모달 3: 채권별 계산 기준 */}
      {showGuideModal && (
        <div className="auction-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#dce2e8] bg-[#f4f6f8] px-4 py-3">
              <h3 className="text-[15px] font-bold text-[#17365d]">경매배당 계산 기준</h3>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="닫기"
                className="rounded-[3px] p-1 text-[#4b6086] hover:bg-[#e2e8f0] hover:text-[#17365d]"
              >
                ✕
              </button>
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain">
              <CalculationGuide rules={taxRules} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
