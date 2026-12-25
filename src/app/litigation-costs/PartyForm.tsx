'use client';

import Link from 'next/link';
import { createPortal } from 'react-dom';
import { PartyGrid } from './PartyGrid';
import { clearFootnoteLibraryCache } from './footnoteLibraryRepository';
import { partyLimit, partyNumber, pasteParties } from './partyBatch';
import type { ClipboardEvent } from 'react';
import { StageOverview } from './StageOverview';
import { suggestAmounts, individualPatch } from './allocationReuse';
import { PriorAllocation } from './PriorAllocation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { moveField, readBackup, workspaceSummary, type InputIssue } from './workspaceTools';
import type { LitigationCostCaseData } from '@/lib/litigation-cost-validation';
import { ordinaryFeeLimit } from './ordinaryFee';
import { formatAmountInput, changeAmountInput } from './amountInput';
import { Field, Pick, input, button, small } from './formControls';
import { CostEditor } from './CostEditor';
import { StampCostSection } from './StampCostSection';
import { AppealValueSection } from './AppealValueSection';
import { expansionClaimKey, expansionParties } from './claimExpansions';

import {
  claimPlaintiffs, costOwnerIds,
  expenseInputId,
  inferFirstStagePlaintiffSide,
  levels,
  stageLevel,
  isApplicantSideParty,
  sideValueRelation,
  isApplicantCost,
  type Level,
  type RecordedValue,
  type Rule,
  type Group,
  type PartySide,
  type AppealValues,
  type ClaimExpansion,
  type Party,
  type Member,
  type Stage,
  type StatementNotes,
  type Cost,
} from './caseInput';
import { CostReview } from './CostReview';
import { ClaimAllocationSection, allocationId, openStageAllocation } from './ClaimAllocationSection';
import { orderInputId } from './burdenOrders';
import { BurdenOrderSection } from './BurdenOrderSection';
import { ApplicationBurdenSection } from './ApplicationBurdenSection';
import { commonApplicationBasis } from './applicationCosts';
import { orderReferenceLinks } from './orderReferences';
import {
  combineCounterStageValue,
  counterEffectiveValue,
  expenseNet,
  stageClaimValueWithExpansion,
  stageEffectiveValue,
  stageMemberValue,
} from './costReview';
import { appealRole, appealValueIssues, inferAppellantSelection, reviewScopeKeys, reviewScopeValues, reviewTerms } from './appealValues';
import { isTotalStamp } from './stampCosts';
import { stageClaimStructure } from './relationValues';
import { appealCounterFilingCandidates, appealCounterFilingIds, availableFeeParties, hasCounterAppeal, isNewAppealCounter } from './appealCounter';
import { ExamplePicker } from './ExamplePicker';
import { blankAppealClaim, blankStage as stage, createExampleCase, findExamplePlaceholderWarnings } from './caseSetup';
import type { CaseExample } from './examples';
import { useCaseDraft } from './useCaseDraft';
import { patchCaseStage, changeAppealValues, createStageCost, copyExpenseSettings } from './caseCommands';
import { listSavedCases, loadLitigationCase, saveLitigationCase, deleteLitigationCase, type SavedLitigationCase } from './caseRepository';

const roleOptionsByLevel: Record<Level, readonly string[]> = {
  '1심': ['원고', '피고'],
  항소심: ['항소인', '피항소인', '항소인 겸 피항소인'],
  상고심: ['상고인', '피상고인', '상고인 겸 피상고인'],
};

const valueTargetLabels: Record<PartySide, string> = {
  신청인측: '신청인 측',
  피신청인측: '피신청인 측',
};
const workflowSteps = [
  ['cost-inputs', '① 사건·비용 입력'],
  ['cost-orders', '② 부담주문 입력'],
  ['cost-results', '③ 계산 결과'],
] as const;
type WorkflowStep = typeof workflowSteps[number][0];
const initialParties: Party[] = [
  { id: 'a', name: '', group: '신청인' },
  { id: 'b', name: '', group: '피신청인' },
];
const member = (number = ''): Member => ({
  role: '', number, numberIsDefault: number ? true : undefined, value: '', counterRole: '',
});
function defaultFirstOrder(stageId: string): Rule {
  return {
    id: stageId + '-default-order',
    left: ['a'],
    right: ['b'],
    mode: '2측 전부 부담',
    n: '1',
    d: '1',
    scope: '1심 비용',
    claim: '',
    leftMethod: '균분',
    rightMethod: '균분',
  };
}

function isDefaultFirstOrder(stageId: string, order: Rule) {
  const { left, right, ...defaults } = defaultFirstOrder(stageId);
  return left.length === order.left.length && left.every((id, index) => id === order.left[index]) &&
    right.length === order.right.length && right.every((id, index) => id === order.right[index]) &&
    (Object.keys(defaults) as (keyof typeof defaults)[]).every((key) => defaults[key] === order[key]);
}

const sortStagesByLevel = (list: Stage[]): Stage[] =>
  [...list].sort(
    (a, b) =>
      levels.indexOf(stageLevel(a, list.indexOf(a))) - levels.indexOf(stageLevel(b, list.indexOf(b)))
  );
const uid = () => crypto.randomUUID();
const stageCheckbox =
  'lc-stage-check inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold';

const natural = (v: string) => (/^\d{1,16}$/.test(v) ? BigInt(v) : null);
const won = (v: bigint) => v.toLocaleString('ko-KR') + '원';

function partyGroupRank(p: Party): number {
  if (p.group === '신청인') return 0;
  if (p.group === '신청외' && isApplicantSideParty(p)) return 1;
  if (p.group === '피신청인') return 2;
  return 3;
}

function insertPartyInGroupOrder(list: Party[], party: Party): Party[] {
  const rank = partyGroupRank(party);
  const idx = list.findIndex(item => partyGroupRank(item) > rank);
  if (idx === -1) return [...list, party];
  return [...list.slice(0, idx), party, ...list.slice(idx)];
}

function sortPartiesByGroup(list: Party[]): Party[] {
  return [...list].sort((a, b) => partyGroupRank(a) - partyGroupRank(b));
}

function PartyDirectory({ parties, stages, label, add, remove, rename, number, visit, applyBatch }: {
  parties: Party[]; stages: Stage[]; label: (p: Party) => string;
  add: (group: Group, side: PartySide) => string; remove: (p: Party) => void;
  rename: (id: string, value: string) => void; number: (id: string, value: string) => void;
  applyBatch: (parties: Party[], stages: Stage[]) => void;
  visit: (stage: Stage, level: Level) => void;
}) {
  const [selected, select] = useState('');
  const [query, search] = useState('');
  const [bulk, setBulk] = useState(false);
  const [feedback, setFeedback] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const focusId = useRef('');
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(''), 3500);
    return () => clearTimeout(timer);
  }, [feedback]);
  useEffect(() => {
    if (!focusId.current || !root.current) return;
    const field = bulk
      ? Array.from(root.current.querySelectorAll<HTMLInputElement>('input[data-party]')).find(el => el.dataset.party === focusId.current)
      : root.current.querySelector<HTMLInputElement>('.lc-person input');
    focusId.current = '';
    field?.focus();
    field?.select();
  }, [bulk, selected, parties]);

  function paste(e: ClipboardEvent, p: Party) {
    const text = e.clipboardData.getData('text/plain');
    if (!/[\r\n\t]/.test(text)) return;
    e.preventDefault();
    if (e.target instanceof HTMLInputElement && e.target.inputMode === 'numeric') {
      setFeedback('여러 행은 이름 칸에 붙여넣으세요.');
      return;
    }
    const result = pasteParties(parties, stages, p, text, uid);
    if ('error' in result) {
      setFeedback(result.error || '입력 내용을 확인하세요.');
      return;
    }
    applyBatch(result.parties, result.stages);
    setBulk(true);
    search('');
    select(result.last);
    focusId.current = result.last;
    setFeedback(result.count + '명 입력 완료');
  }
  const orderedParties = sortPartiesByGroup(parties);
  const matches = orderedParties.filter(p => label(p).includes(query.trim()));
  const party = matches.find(p => p.id === selected) || matches[0];
  const first = stages.find((s, i) => stageLevel(s, i) === '1심');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = list.current;
    const row = panel?.querySelector<HTMLButtonElement>('button[aria-pressed=true]');
    if (!row || !panel) return;
    const top = row.offsetTop - (panel.firstElementChild?.clientHeight || 0);
    if (top < panel.scrollTop) panel.scrollTop = top;
    else if (row.offsetTop + row.offsetHeight > panel.scrollTop + panel.clientHeight)
      panel.scrollTop = row.offsetTop + row.offsetHeight - panel.clientHeight;
  }, [party?.id, query, bulk]);
  const identity = (p: Party) => label({ ...p, name: '' });
  const create = (group: Group, side: PartySide) => {
    search('');
    setFeedback('');
    focusId.current = add(group, side);
    select(focusId.current);
  };
  const actions = <>
    <button type="button" aria-pressed={bulk} onClick={() => {
      setBulk(!bulk);
      setFeedback('');
      search('');
    }}>{bulk ? '개별 입력' : '일괄 입력'}</button>
    <button type="button" disabled={parties.length >= partyLimit} onClick={() => create('신청인', '신청인측')}>+ 신청인 추가</button>
    <button type="button" disabled={parties.length >= partyLimit} onClick={() => create('피신청인', '피신청인측')}>+ 피신청인 추가</button>
    <button type="button" disabled={parties.length >= partyLimit} onClick={() => create('신청외', '신청인측')}>+ 신청인 측 신청외</button>
    <button type="button" disabled={parties.length >= partyLimit} onClick={() => create('신청외', '피신청인측')}>+ 피신청인 측 신청외</button>
  </>;
  return <div ref={root}>
    {bulk ? <>
      <div className="lc-heading">
        <strong>당사자 일괄 입력 · {parties.length}명</strong>
        <div className="flex flex-wrap gap-1">{actions}</div>
      </div>
      <PartyGrid parties={orderedParties} first={first} label={label} rename={rename} number={number} paste={paste}
        remove={remove} edit={p => { select(p.id); setBulk(false); setFeedback(''); focusId.current = p.id; }} />
    </> : <div className="lc-directory">
    <div>
      <div className="lc-heading">
        <strong>당사자 목록 · {parties.length}명</strong>
        <input type="search" aria-label="당사자 검색" placeholder="구분 또는 이름 검색"
          value={query} onChange={e => search(e.target.value)} />
      </div>
      <div ref={list} className="lc-list">
        <div className="lc-columns"><span>구분 · 순번</span><span>당사자명</span><span>1심 지위</span></div>
        {matches.map(p => <button type="button" key={p.id} aria-label={label(p) + ' 선택'} aria-pressed={party?.id === p.id}
          onClick={() => select(p.id)}>
          <span>{identity(p)}</span><span>{p.name || '이름 미입력'}</span><span>{first?.members[p.id]?.role || '—'}</span>
        </button>)}
        {!matches.length && <p className="p-2">검색 결과가 없습니다.</p>}
      </div>
    </div>
    <div>
      <div className="lc-heading">
        <strong>당사자 정보 입력</strong>
        <div className="flex flex-wrap gap-1">
          {actions}
        </div>
      </div>
      {party ? <>
        <div className="lc-person" key={party.id} onPaste={e => paste(e, party)}>
          <Field label={identity(party) + ' 이름'} value={party.name}
            change={name => { select(party.id); search(''); rename(party.id, name); }} />
          {first?.members[party.id] && <label className="lc-field"><span>1심 번호</span>
            <input aria-label={label(party) + ' 1심 번호'} inputMode="numeric"
              value={first.members[party.id].number}
              onChange={e => number(party.id, e.target.value.replace(/[^0-9]/g, ''))} />
          </label>}
          {(party.group === '신청외' || parties.filter(p => p.group === party.group).length > 1) &&
            <button type="button" className="text-red-700" aria-label={label(party) + ' 삭제'} onClick={() => remove(party)}>삭제</button>}
        </div>
        <div className="lc-roles"><span>참여 심급</span>
          {stages.map((stage, i) => {
            const level = stageLevel(stage, i);
            const member = stage.members[party.id];
            return <button type="button" key={stage.id} onClick={() => visit(stage, level)}>
              {level} · {member ? member.role || '지위 미입력' : '미참여'} ↗
            </button>;
          })}
          {!stages.length && <span>아래에서 본안 심급을 선택하세요.</span>}
        </div>
      </> : <p className="p-2">목록에서 당사자를 선택하거나 새로 추가하세요.</p>}
    </div>
    </div>}
    {feedback && <p className="lc-batch-message" role="status">{feedback}</p>}
  </div>;
}

function expenseSummary(costs: Cost[]) {
  if (!costs.length) return '';
  try {
    return ' · 실지출 ' + won(costs.reduce((total, cost) => total + expenseNet(cost), 0n));
  } catch {
    return ' · 금액 확인';
  }
}

function stageSummary(stage: Stage) {
  const claims = stage.counter ? ['본소', '반소'] as const : ['본소'] as const;
  return claims.map(claim => {
    const amount = stageClaimValueWithExpansion(stage, claim);
    return amount === null ? '' : ` · ${claim} 소가 ${won(amount)}`;
  }).join('') + expenseSummary(stage.costs);
}

function ExpenseActions() {
  return <>{[true, false].map(expand => (
    <button key={String(expand)} type="button" className={button} onClick={e => {
      const root = e.currentTarget.closest('details[id^="cost-stage-"], #cost-application');
      root?.querySelectorAll<HTMLDetailsElement>('.lc-expenses .lc-fold, #cost-application .lc-fold').forEach(fold => {
        if (expand) fold.open = true;
        else if (!fold.dataset.warning && !fold.dataset.incomplete) fold.open = false;
      });
    }}>{expand ? '비용 모두 펼치기' : '비용 접기'}</button>
  ))}</>;
}

function Section({
  id,
  title,
  children,
  open,
}: {
  id: string;
  title: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details
      id={id}
      open={open}
      tabIndex={-1}
      className="group/section scroll-mt-40 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-lg font-bold text-slate-900 marker:hidden [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <span className="text-sm font-medium text-slate-500 group-open/section:text-blue-700">
          <span className="group-open/section:hidden">펼치기 ▼</span>
          <span className="hidden group-open/section:inline">접기 ▲</span>
        </span>
      </summary>
      <div className="mt-3.5 space-y-3.5 border-t border-slate-100 pt-3.5">{children}</div>
    </details>
  );
}
type CheckChoice = {
  id: string;
  label: string;
  side?: PartySide;
  disabled?: boolean;
  title?: string;
};

function Checks({
  title,
  choices,
  selected,
  change,
}: {
  title: string;
  choices: CheckChoice[];
  selected: string[];
  change: (ids: string[]) => void;
}) {
  const renderChip = (p: CheckChoice) => (
    <label
      key={p.id}
      title={p.title}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm ${
        p.disabled
          ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 opacity-60'
          : selected.includes(p.id)
            ? 'cursor-pointer border-blue-400 bg-blue-50 font-semibold text-blue-950'
            : 'cursor-pointer border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
      }`}
    >
      <input
        type="checkbox"
        className="accent-blue-700"
        disabled={p.disabled}
        checked={selected.includes(p.id)}
        onChange={(e) => {
          if (p.disabled) return;
          change(e.target.checked ? [...selected, p.id] : selected.filter((id) => id !== p.id));
        }}
      />{' '}
      {p.label}
    </label>
  );

  const hasSideGrouping = choices.some((c) => c.side !== undefined);
  const applicantChoices = hasSideGrouping ? choices.filter((c) => c.side === '신청인측') : [];
  const opponentChoices = hasSideGrouping ? choices.filter((c) => c.side !== '신청인측') : [];

  return (
    <fieldset>
      <legend className="text-sm font-semibold text-slate-800">{title}</legend>
      {hasSideGrouping && applicantChoices.length > 0 && opponentChoices.length > 0 ? (
        <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
          <div className="rounded-lg border border-blue-200/80 bg-blue-50/35 p-2.5">
            <span className="mb-1.5 block text-xs font-bold text-blue-950">신청인 측</span>
            <div className="flex flex-wrap gap-1.5">{applicantChoices.map(renderChip)}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white/80 p-2.5">
            <span className="mb-1.5 block text-xs font-bold text-slate-800">피신청인 측</span>
            <div className="flex flex-wrap gap-1.5">{opponentChoices.map(renderChip)}</div>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">{choices.map(renderChip)}</div>
      )}
    </fieldset>
  );
}

function memberHasEntries(m: Member) {
  return Boolean(m.role || (m.number && !m.numberIsDefault) || m.value || m.counterValue);
}

function hasStageData(s: Stage): boolean {
  return !!(
    s.number ||
    s.value ||
    s.counter ||
    s.costs.length ||
    s.rules.length || s.omittedRules?.length || s.mainValues?.length || s.counterValues?.length || s.claimRelations?.length || s.counterClaimRelations?.length || s.claimExpansions?.length ||
    [reviewScopeValues(s), s[reviewScopeKeys(s).draft]].some(values => values && [values.main, values.counter].some(claim =>
      claim && (claim.plaintiff.partyIds.length || claim.defendant.partyIds.length || claim.plaintiff.amount || claim.defendant.amount))) ||
    Object.values(s.members).some(memberHasEntries)
  );
}

function syncCaseQuery(caseId: number | null) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.delete('example');
  if (caseId !== null) url.searchParams.set('id', String(caseId));
  else url.searchParams.delete('id');
  window.history.replaceState(null, '', url);
}

function isValidCaseIdParam(value?: string): value is string {
  return Boolean(value && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0);
}

export default function PartyForm({
  account = 'guest',
  example,
  initialCaseId,
  onSelectExample,
}: {
  account?: string;
  example?: CaseExample;
  initialCaseId?: string;
  onSelectExample?: (next: CaseExample) => void;
} = {}) {
  const sample = useMemo(() => example?.create(), [example]);
  const { court, setCourt, caseNumber, setCaseNumber, applicationDate, setApplicationDate,
    parties, setParties, stages, setStages, pane, setPane,
    positions, applicationCosts, setApplicationCosts } = useCaseDraft(sample?.parties ?? initialParties,
      () => sample?.stages ?? [{ ...stage('first', '1심'), members: { a: member('1'), b: member('1') } }], sample?.applicationCosts);
  const [notification, setNotification] = useState({ message: '', autoDismiss: false });
  const notice = notification.message;
  const [savedCases, setSavedCases] = useState<SavedLitigationCase[]>([]);
  const [isLoadingSavedCases, setIsLoadingSavedCases] = useState(false);
  const [savedCasesError, setSavedCasesError] = useState('');
  const savedCasesRequestRef = useRef(0);
  const [recordId, setRecordId] = useState<number | null>(null);
  const [savedModalOpen, setSavedModalOpen] = useState(false);
  const [savedSearchQuery, setSavedSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [loadingCaseId, setLoadingCaseId] = useState<number | null>(null);
  const isLoadingSaved = loadingCaseId !== null;
  const [isLoadingInitial, setIsLoadingInitial] = useState(() => !example && isValidCaseIdParam(initialCaseId));
  const loadedInitialIdRef = useRef<string | null>(null);
  const [caseRevision, setCaseRevision] = useState(0);
  const omittedOrdersRef = useRef<Record<string, Rule[]>>({});
  const [mainSideChange, setMainSideChange] = useState<{ id: string; target: string } | null>(null);
  const [navigation, setNavigation] = useState<{ step: WorkflowStep; target?: string; fallback?: string; restore?: number; relation?: InputIssue['relation'] }>({ step: 'cost-inputs' });
  const [statementNotes, setStatementNotes] = useState<StatementNotes>();
  const saveQueue = useRef<Promise<number | null> | null>(null);
  const caseOperationPending = isSaving || isLoadingSaved || isLoadingInitial || deletingId !== null;

  const [showIssues, setShowIssues] = useState(false);
  const [preview, setPreview] = useState(false);
  const summary = useMemo(() => workspaceSummary(parties, stages, applicationCosts), [parties, stages, applicationCosts]);
  const snapshot = useMemo(() => JSON.stringify({ court, caseNumber, applicationDate, parties, stages, applicationCosts, statementNotes }),
    [court, caseNumber, applicationDate, parties, stages, applicationCosts, statementNotes]);
  const [baseline, setBaseline] = useState(snapshot);
  const dirty = baseline !== snapshot;
  const orderWarnings = summary.issues.filter(issue => issue.target === 'order' || issue.target === 'basis').length;
  const backupKey = 'court-easy:litigation:tab:v1:' + account + (example ? ':' + example.id : '');
  const [backup, setBackup] = useState<ReturnType<typeof readBackup> | null>(null);
  const [storage, setStorage] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [written, setWritten] = useState('');
  const [activeExample, setActiveExample] = useState<CaseExample | undefined>(example);
  const prevExampleIdRef = useRef<string | undefined>(example?.id);

  useEffect(() => {
    if (!dirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      try {
        const saved = sessionStorage.getItem(backupKey);
        if (saved) setBackup(readBackup(saved));
        setStorage('ready');
      } catch { setStorage('failed'); }
    });
    return () => { live = false; };
  }, [backupKey]);

  useEffect(() => {
    if (storage !== 'ready' || backup) return;
    const write = () => {
      try {
        if (dirty) sessionStorage.setItem(backupKey, JSON.stringify({ savedAt: Date.now(), data: JSON.parse(snapshot) }));
        else sessionStorage.removeItem(backupKey);
        setWritten(snapshot);
      } catch { setStorage('failed'); }
    };
    const timer = window.setTimeout(write, dirty ? 400 : 0);
    window.addEventListener('pagehide', write);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', write);
    };
  }, [storage, backup, dirty, snapshot, backupKey]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        if (preview) setPreview(false);
        else if (savedModalOpen) { setSavedModalOpen(false); setConfirmDeleteId(null); }
        else setShowIssues(false);
        return;
      }
      if (document.querySelector('[role="dialog"]') || preview || savedModalOpen) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !event.altKey && !event.shiftKey) {
        if (account === 'guest') return;
        event.preventDefault();
        if (!event.repeat) document.getElementById('lc-save')?.click();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [preview, savedModalOpen, account]);

  useEffect(() => {
    clearFootnoteLibraryCache();
  }, [account]);

  function inspect(issue: InputIssue) {
    setShowIssues(false);
    if (issue.target === 'order' || issue.target === 'basis') {
      const stageTarget = issue.stageId ? 'lc-orders-' + issue.stageId : 'cost-orders';
      goToStep('cost-orders', issue.target === 'basis' ? 'application-burden'
        : issue.stageId && issue.ruleId ? orderInputId(issue.stageId, issue.ruleId) : stageTarget, stageTarget);
    } else if (issue.costId) goToExpense(issue.stageId, issue.costId);
    else if (issue.target === 'application') goToStep('cost-inputs', 'cost-application');
    else {
      if (issue.stageId && issue.relation) {
        goToStep('cost-inputs', allocationId(issue.stageId, issue.relation.claim), 'cost-stage-' + issue.stageId, issue.relation);
      } else goToStep('cost-inputs', issue.stageId ? 'cost-stage-' + issue.stageId : 'cost-inputs');
    }
  }

  function canReplace() {
    return !dirty || typeof window === 'undefined' || window.confirm('저장하지 않은 현재 입력을 버리고 진행할까요?');
  }

  function setNotice(message: string, autoDismiss = true) {
    setNotification({ message, autoDismiss: Boolean(message) && autoDismiss });
  }

  useEffect(() => {
    if (!notification.message || !notification.autoDismiss) return;
    const delay = notification.message.length > 35 ? 5000 : 3000;
    const timer = setTimeout(() => setNotification({ message: '', autoDismiss: false }), delay);
    return () => clearTimeout(timer);
  }, [notification]);

  useEffect(() => {
    if (!navigation.target) return;
    if (navigation.restore !== undefined) {
      document.getElementById(navigation.step)?.focus({ preventScroll: true });
      window.scrollTo(0, navigation.restore);
      return;
    }
    const target = document.getElementById(navigation.target) ||
      (navigation.fallback ? document.getElementById(navigation.fallback) : null) ||
      document.getElementById(navigation.step);
    if (!target) return;
    for (let details = target.closest('details'); details; details = details.parentElement?.closest('details') ?? null) {
      details.open = true;
    }
    const relation = navigation.relation;
    if (relation) {
      const row = Array.from(target.querySelectorAll<HTMLElement>('[data-relation]'))
        .find(node => node.dataset.relation === relation.id);
      const field = row?.matches('input') ? row : row?.querySelector<HTMLElement>(
        relation.field === 'amount' ? 'input[inputmode=numeric]' : '[data-side=' + relation.field + '] input'
      );
      const location = field ?? target.querySelector<HTMLElement>('.lc-fold > summary') ?? target;
      for (let parent = location.closest('details'); parent; parent = parent.parentElement?.closest('details') ?? null)
        parent.open = true;
      location.focus({ preventScroll: true });
      location.scrollIntoView({ block: 'center', inline: 'nearest' });
      return;
    }
    if (navigation.target !== navigation.step) {
      target.classList.add('lc-locate');
      window.setTimeout(() => target.classList.remove('lc-locate'), 1800);
    }
    const fields = target.id.startsWith('cost-expense-') ? Array.from(target.querySelectorAll<HTMLInputElement>(
      'input:not([readonly], [disabled], [type=checkbox], [type=radio])'
    )).filter(input => input.getClientRects().length) : [];
    const field = fields.find(input => input.getAttribute('aria-invalid') === 'true')
      ?? fields.find(input => !input.value && input.inputMode === 'numeric')
      ?? fields.find(input => !input.value);
    (field || target).focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  }, [navigation]);

  function goToStep(step: WorkflowStep, target: string = step, fallback?: string, relation?: InputIssue['relation']) {
    const changing = step !== navigation.step;
    if (changing && typeof window !== 'undefined') positions.current[navigation.step] = window.scrollY;
    if (step === 'cost-inputs' && target !== step) {
      const section = fallback ?? target;
      if (section === 'cost-application') setPane('application');
      else if (section.startsWith('cost-stage-')) setPane(section.slice('cost-stage-'.length));
    }
    setShowIssues(false);
    setNavigation({ step, target, fallback, relation,
      restore: changing && target === step ? positions.current[step] : undefined });
  }

  function selectPane(id: string) {
    setPane(id);
    goToStep('cost-inputs', id === 'all' ? 'cost-inputs' : id === 'application' ? 'cost-application'
      : id === 'basic' || id === 'people' ? 'cost-parties' : 'cost-stage-' + id);
  }

  function refreshSavedCases() {
    const requestId = ++savedCasesRequestRef.current;
    setSavedCasesError('');
    setIsLoadingSavedCases(true);
    listSavedCases()
      .then((cases) => {
        if (savedCasesRequestRef.current === requestId) {
          setSavedCases(cases);
        }
      })
      .catch((error: unknown) => {
        if (savedCasesRequestRef.current === requestId) {
          setSavedCasesError(error instanceof Error ? error.message : '저장 자료 목록을 불러오지 못했습니다.');
        }
      })
      .finally(() => {
        if (savedCasesRequestRef.current === requestId) {
          setIsLoadingSavedCases(false);
        }
      });
  }

  function openSavedModal() {
    setSavedSearchQuery('');
    setConfirmDeleteId(null);
    setSavedModalOpen(true);
    refreshSavedCases();
  }

  const applyCase = useCallback((data: LitigationCostCaseData, id: number | null) => {
    setCourt(data.court);
    setCaseNumber(data.caseNumber);
    setApplicationDate(data.applicationDate);
    setParties(data.parties);
    setStages(data.stages);
    setApplicationCosts(data.applicationCosts);
    setStatementNotes(data.statementNotes);
    setRecordId(id);
    setConfirmDeleteId(null);
    setSavedModalOpen(false);
    positions.current = {};
    setPane('all');
    setMainSideChange(null);
    setShowIssues(false);
    setNavigation({ step: 'cost-inputs', target: 'cost-inputs' });
    omittedOrdersRef.current = {};
    setCaseRevision((revision) => revision + 1);
    setBaseline(id === null ? '' : JSON.stringify({
      court: data.court, caseNumber: data.caseNumber, applicationDate: data.applicationDate,
      parties: data.parties, stages: data.stages, applicationCosts: data.applicationCosts, statementNotes: data.statementNotes,
    }));
  }, [
    positions,
    setApplicationCosts,
    setApplicationDate,
    setCaseNumber,
    setCourt,
    setPane,
    setParties,
    setStages,
  ]);

  useEffect(() => {
    const nextId = example?.id;
    if (nextId && nextId !== prevExampleIdRef.current) {
      prevExampleIdRef.current = nextId;
      const data = example.create();
      setActiveExample(example);
      applyCase(data, null);
      setNavigation({ step: 'cost-inputs' });
      setNotification({ message: `예시 ${example.no} · ${example.title}을(를) 열었습니다.`, autoDismiss: true });
    } else if (!nextId) {
      prevExampleIdRef.current = undefined;
    }
  }, [example, applyCase]);

  useEffect(() => {
    if (!initialCaseId || example) return;
    if (!isValidCaseIdParam(initialCaseId)) {
      queueMicrotask(() => {
        setNotification({ message: '유효하지 않은 저장 자료 번호입니다.', autoDismiss: true });
      });
      return;
    }
    if (loadedInitialIdRef.current === initialCaseId) return;
    loadedInitialIdRef.current = initialCaseId;
    let active = true;
    let loaded = false;
    loadLitigationCase(initialCaseId)
      .then((result) => {
        if (!active) return;
        loaded = true;
        setActiveExample(undefined);
        applyCase(result.data, result.id);
        setBackup(null);
        setNotification({ message: '저장 자료를 불러왔습니다.', autoDismiss: true });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setNotification({
          message: error instanceof Error ? error.message : '저장 자료를 불러오지 못했습니다.',
          autoDismiss: true,
        });
      })
      .finally(() => {
        if (active) setIsLoadingInitial(false);
      });
    return () => {
      active = false;
      if (!loaded) loadedInitialIdRef.current = null;
    };
  }, [initialCaseId, example, applyCase]);

  async function loadSavedCase(id: string) {
    if (caseOperationPending || !canReplace()) return;
    setLoadingCaseId(Number(id));
    setSavedCasesError('');
    setNotice('');
    try {
      const result = await loadLitigationCase(id);
      const data = result.data;
      setActiveExample(undefined);
      syncCaseQuery(result.id);
      loadedInitialIdRef.current = String(result.id);
      applyCase(data, result.id);
      setBackup(null);
      setNotice('저장 자료를 불러왔습니다.');
    } catch (error) {
      const msg = error instanceof Error ? error.message : '저장 자료를 불러오지 못했습니다.';
      if (savedModalOpen) setSavedCasesError(msg);
      else setNotice(msg);
    } finally {
      setLoadingCaseId(null);
    }
  }

  async function deleteSavedCase(targetId: number) {
    if (caseOperationPending) return;
    setDeletingId(targetId);
    setSavedCasesError('');
    setNotice('');
    try {
      const result = await deleteLitigationCase(targetId);
      setSavedCases((old) => old.filter((item) => item.id !== targetId));
      setConfirmDeleteId(null);
      if (recordId === targetId) {
        loadedInitialIdRef.current = null;
        resetCase();
        syncCaseQuery(null);
        setNotice('불러온 저장 자료가 삭제되어 새 입력 화면으로 초기화되었습니다.');
      } else {
        setNotice(result.message || '저장 자료를 삭제했습니다.');
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : '삭제 중 오류가 발생했습니다.';
      setConfirmDeleteId(null);
      if (savedModalOpen) setSavedCasesError(msg);
      else setNotice(msg);
    } finally {
      setDeletingId(null);
    }
  }

  async function saveCurrentCase(editedNotes?: StatementNotes) {
    const previousSave = saveQueue.current;
    if (isLoadingSaved || deletingId !== null || (!editedNotes && (previousSave || caseOperationPending))) return;
    if (!editedNotes && activeExample && recordId === null) {
      const warnings = findExamplePlaceholderWarnings(activeExample, { parties, stages, applicationCosts });
      if (warnings.length > 0 && typeof window !== 'undefined' &&
          !window.confirm(`예시 기본값(${warnings.join(', ')})이 그대로 남아 있습니다. 이대로 내 사건으로 저장할까요?`)) {
        return;
      }
    }
    const hadExample = Boolean(activeExample);
    setIsSaving(true);
    setNotice('');
    const data = { court, caseNumber, applicationDate, parties,
      stages: stages.map(s => reviewScopeValues(s) ? {
        ...s,
        value: stageEffectiveValue(s)?.toString() || '',
        counterValue: s.counter ? counterEffectiveValue(s)?.toString() || '' : '',
      } : s), applicationCosts, statementNotes: editedNotes ?? statementNotes };
    let saveSucceeded = false;
    const save = (previousSave ?? Promise.resolve(recordId)).then(async id => {
      try {
        const result = await saveLitigationCase(id, data);
        setRecordId(result.id);
        setBaseline(editedNotes ? JSON.stringify({ ...JSON.parse(snapshot), statementNotes: editedNotes }) : snapshot);
        setConfirmDeleteId(null);
        saveSucceeded = true;
        return result.id;
      } catch (error) {
        if (saveQueue.current === save) {
          setNotice(error instanceof Error ? error.message : '저장 중 오류가 발생했습니다.');
        }
        return id;
      }
    });
    saveQueue.current = save;
    await save;
    if (saveQueue.current !== save) return;
    if (saveSucceeded) {
      if (hadExample) {
        setActiveExample(undefined);
        const nextId = await save;
        if (nextId !== null) {
          loadedInitialIdRef.current = String(nextId);
          syncCaseQuery(nextId);
        } else {
          syncCaseQuery(null);
        }
      }
      setNotice(editedNotes ? '비고·주석을 저장했습니다.' : '저장되었습니다.', true);
    }
    saveQueue.current = null;
    setIsSaving(false);
  }

  function saveStatementNotes(notes: StatementNotes) {
    setStatementNotes(notes);
    if (account === 'guest' || (activeExample && recordId === null)) return;
    void saveCurrentCase(notes);
  }

  function resetCase() {
    const empty = { court: '', caseNumber: '', applicationDate: '', parties: initialParties.map(p => ({ ...p })),
      stages: [{ ...stage('first', '1심'), members: { a: member('1'), b: member('1') } }], applicationCosts: [] };
    applyCase({ schemaVersion: 1, ...empty }, null);
    setBaseline(JSON.stringify(empty));
  }

  function startNewCase() {
    if (caseOperationPending || !canReplace()) return;
    setActiveExample(undefined);
    loadedInitialIdRef.current = null;
    syncCaseQuery(null);
    resetCase();
    setNotice('새 자료를 입력합니다.');
  }

  function selectExample(next: CaseExample): boolean {
    if (caseOperationPending || !canReplace()) return false;
    if (onSelectExample) {
      onSelectExample(next);
      return true;
    }
    const data = next.create();
    setActiveExample(next);
    applyCase(data, null);
    setBaseline(JSON.stringify({
      court: '', caseNumber: '', applicationDate: '',
      parties: data.parties, stages: data.stages, applicationCosts: data.applicationCosts,
    }));
    setNotice(`예시 ${next.no} · ${next.title}을 불러왔습니다.`, true);
    return true;
  }

  const label = (p: Party) => {
    const bucket = parties.filter(
      (q) => q.group === p.group && (p.group !== '신청외' || isApplicantSideParty(q) === isApplicantSideParty(p))
    );
    const groupText =
      p.group === '신청외' ? (isApplicantSideParty(p) ? '신청인측 신청외' : '피신청인측 신청외') : p.group;
    return [groupText, bucket.findIndex((q) => q.id === p.id) + 1, p.name].filter(Boolean).join(' ');
  };
  const presentLevels = stages.map((s, i) => stageLevel(s, i));
  const panes = [
    ['all', '전체'], ['basic', '기본사항'], ['people', '당사자'],
    ...stages.map((stage, i) => [stage.id, stageLevel(stage, i)]), ['application', '신청비용'],
  ];
  const paneIndex = panes.findIndex(([id]) => id === pane);
  const previousPane = paneIndex > 1 ? panes[paneIndex - 1] : undefined;
  const nextPane = paneIndex > 0 ? panes[paneIndex + 1] : undefined;
  const firstStage = stages.find((s, index) => stageLevel(s, index) === '1심');
  const firstPlaintiffSide = firstStage && (firstStage.mainValueTarget || inferFirstStagePlaintiffSide(firstStage, parties));

  function patchStage(id: string, patch: Partial<Stage>) {
    const current = stages.find(stage => stage.id === id);
    if (current && patch.appealCounterFiling) {
      const savedPayers = current.costs.filter(cost => cost.stampEntry === 'counter-filing').flatMap(costOwnerIds);
      if (savedPayers.some(payer => !patch.appealCounterFiling!.plaintiffIds.includes(payer))) {
        setNotice('신규 반소 인지대에 연결된 납부 내역을 먼저 정리하세요.');
        return;
      }
    }
    if (current?.claimExpansions?.length) {
      const next = { ...current, ...patch };
      if (next.claimExpansions?.some(expansion => expansion.partyId &&
        !expansionParties(next, parties, expansion.claim).some(party => party.id === expansion.partyId))) {
        setNotice('청구확장에 연결된 당사자를 먼저 정리하세요. 기존 금액은 유지했습니다.');
        return;
      }
    }
    if (patch.costs) {
      const removed = current?.costs.filter(cost => !patch.costs!.some(next => next.id === cost.id)) || [];
      const links = removed.flatMap(cost => orderReferenceLinks(stages, 'cost', cost.id));
      if (links.length) {
        setNotice(`${[...new Set(links)].join(', ')}에서 해당 비용의 지정 범위를 먼저 해제하세요.`);
        return;
      }
    }
    setStages((old) => patchCaseStage(old, id, patch));
  }

  function updateAppealValues(s: Stage, appealValues: AppealValues) {
    patchStage(s.id, changeAppealValues(s, appealValues, parties));
  }

  function updateClaimExpansions(s: Stage, claim: ClaimExpansion['claim'], expansions: ClaimExpansion[]) {
    const key = expansionClaimKey(claim);
    patchStage(s.id, { claimExpansions: expansions, costs: s.costs.map(cost => {
      const feeValues = cost.expansionFeeValues, allocationValues = cost.expansionAllocationValues;
      if (feeValues?.[key] === undefined && allocationValues?.[key] === undefined) return cost;
      return { ...cost,
        expansionFeeValues: feeValues && { ...feeValues, [key]: undefined },
        expansionAllocationValues: allocationValues && { ...allocationValues, [key]: undefined },
      };
    }) });
  }

  function changeFirstStageNumber(partyId: string, number: string) {
    if (!firstStage) return;
    patchStage(firstStage.id, {
      members: {
        ...firstStage.members,
        [partyId]: { ...firstStage.members[partyId], number, numberIsDefault: false },
      },
    });
  }

  const applyFirstStagePartyDefaults = useCallback((s: Stage, mainValueTarget: PartySide): Stage['members'] => {
    const mainPlaintiffIsApplicant = mainValueTarget === '신청인측';

    return Object.fromEntries(Object.entries(s.members).map(([id, value]) => {
      const party = parties.find((candidate) => candidate.id === id);
      const isApplicant = party ? isApplicantSideParty(party) : false;
      const isMainPlaintiff = isApplicant === mainPlaintiffIsApplicant;
      return [id, {
        ...value,
        role: isMainPlaintiff ? '원고' : '피고',
        counterRole: '',
      }];
    }));
  }, [parties]);

  useEffect(() => {
    setStages((current) => {
      let changed = false;
      const next = current.map((s, index) => {
        const level = stageLevel(s, index);
        if (level !== '1심') {
          if (s.mainValueTarget || !firstPlaintiffSide || !(s.counter || reviewScopeValues(s) || s.claimExpansions?.length)) return s;
          changed = true;
          return { ...s, mainValueTarget: firstPlaintiffSide };
        }
        const target = s.mainValueTarget || inferFirstStagePlaintiffSide(s, parties);
        if (!target) return s;
        const members = applyFirstStagePartyDefaults(s, target);
        const hasChanges = s.mainValueTarget !== target ||
          Object.entries(members).some(([id, value]) => value.role !== s.members[id]?.role);
        if (!hasChanges) return s;
        changed = true;
        return { ...s, mainValueTarget: target, members };
      });
      return changed ? next : current;
    });
  }, [applyFirstStagePartyDefaults, firstPlaintiffSide, parties, stages, setStages]);

  function toggleStageLevel(lv: Level, checked: boolean) {
    if (checked) {
      if (presentLevels.includes(lv)) return;
      setNotice('');
      setStages((old) => {
        const defaultMembers = lv === '1심'
          ? Object.fromEntries(parties.map((p) => [p.id, member(partyNumber(p, parties))]))
          : {};
        const next = stage(uid(), lv);
        if (lv !== '1심') next.mainValueTarget = firstPlaintiffSide;
        if (lv !== '1심') {
          const { values, manual } = reviewScopeKeys(next);
          next[values] = { main: blankAppealClaim() };
          next.allocationByClaim = true;
          next[manual] = { value: '', counterValue: '' };
        }
        const rules = next.rules.filter((order) =>
          [...order.left, ...order.right].every((id) => Object.hasOwn(defaultMembers, id))
        );
        return sortStagesByLevel([...old, { ...next, members: defaultMembers, rules }]);
      });
      return;
    }
    const target = stages.find((s, i) => stageLevel(s, i) === lv);
    if (!target) return;
    const orderLinks = orderReferenceLinks(stages, 'stage', target.id);
    if (orderLinks.length) {
      setNotice(`${orderLinks.join(', ')}에서 해당 심급의 지정 범위를 먼저 해제하세요.`);
      return;
    }
    if (hasStageData(target)) {
      setNotice(`${lv}에 입력된 사건번호·참여자 지위·비용·부담 관계를 먼저 비운 뒤 심급 선택을 해제하세요.`);
      return;
    }
    setNotice('');
    setStages((old) => old.filter((s) => s.id !== target.id));
  }

  function addParty(group: Group, partySide?: PartySide) {
    const id = uid();
    const resolvedSide: PartySide = partySide ?? (group === '신청인' ? '신청인측' : '피신청인측');
    const party = { id, group, side: resolvedSide, name: '' } satisfies Party;
    const number = partyNumber(party, parties.concat(party));
    setNotice('');
    setParties((old) => insertPartyInGroupOrder(old, party));
    setStages((old) =>
      old.map((s, i) => {
        if (stageLevel(s, i) !== '1심') return s;
        const existingParty = parties.find((candidate) =>
          candidate.group === group &&
          (group !== '신청외' || isApplicantSideParty(candidate) === (resolvedSide === '신청인측')) &&
          s.members[candidate.id]?.role
        );
        const role = existingParty ? s.members[existingParty.id].role :
          s.mainValueTarget
            ? (resolvedSide === s.mainValueTarget ? '원고' : '피고') : '';
        return { ...s, members: { ...s.members, [id]: { ...member(number), role } } };
      })
    );
    return id;
  }
  function partyLinks(s: Stage, id: string, removableOrder?: Rule) {
    return [
      ...(s.claimExpansions || []).flatMap(expansion => expansion.partyId === id ? [`${expansion.claim} 청구확장`] : []),
      ...(s.claimRelations ?? []).flatMap((row, i) =>
        claimPlaintiffs(row).includes(id) || row.defendantIds.includes(id) ? [`본소 청구 관계 ${i + 1}`] : []),
      ...(s.counterClaimRelations ?? []).flatMap((row, i) =>
        claimPlaintiffs(row).includes(id) || row.defendantIds.includes(id) ? [`반소 청구 관계 ${i + 1}`] : []),
      ...(s.mainValues || []).flatMap((row, i) => row.ids.includes(id) ? [`공통소가 묶음 ${i + 1}`] : []),
      ...(s.counterValues || []).flatMap((row, i) => row.ids.includes(id) ? [`반소 소가 내역 ${i + 1}`] : []),
      ...s.costs.flatMap((c, i) => c.payer === id || c.ids.includes(id) ? [`비용 ${i + 1} (${c.title || c.kind})`] : []),
      ...[...s.rules, ...(s.omittedRules || [])].flatMap((r, i) => r !== removableOrder &&
        [...r.left, ...r.right, ...Object.keys(r.leftWeights || {}), ...Object.keys(r.rightWeights || {})].includes(id) ? [`부담 주문 ${i + 1}`] : []),
      ...(appealCounterFilingIds(s.appealCounterFiling).includes(id) ? ['신규 반소 대상'] : []),
      ...[s[reviewScopeKeys(s).values], s[reviewScopeKeys(s).draft]].flatMap(values => [values?.main, values?.counter]).flatMap((claim, i) =>
        claim && [...claim.plaintiff.partyIds, ...claim.defendant.partyIds].includes(id)
          ? [`${i % 2 ? '반소' : '본소'} ${reviewTerms(s).action} 범위${i > 1 ? ' 보관 입력' : ''}`] : []),
      ...(s.partialCounter?.counterPlaintiffIds.includes(id) || s.partialCounter?.counterDefendantIds.includes(id) ? ['일부반소 대상'] : []),
    ];
  }

  function dropParty(p: Party) {
    const firstStage = stages.find((s, i) => stageLevel(s, i) === '1심');
    const firstOrder = firstStage?.rules[0];
    const removableOrder = firstStage?.rules.length === 1 &&
      firstOrder &&
      isDefaultFirstOrder(firstStage.id, firstOrder) &&
      (firstOrder.left.includes(p.id) || firstOrder.right.includes(p.id)) &&
      stages.every((s) => s.costs.length === 0) &&
      applicationCosts.length === 0
      ? firstOrder
      : undefined;

    const links = stages.flatMap((s, index) => {
      const entries = partyLinks(s, p.id, removableOrder);
      const participant = s.members[p.id];
      if (participant && memberHasEntries(participant)) entries.push('당사자 지위·번호·소가 입력');
      return entries.map((entry) => `${stageLevel(s, index)} ${entry}`);
    });
    for (const [index, cost] of applicationCosts.entries()) {
      if (cost.payer === p.id || cost.ids.includes(p.id) || cost.application?.opponentIds.includes(p.id) ||
        Object.hasOwn(cost.application?.ownerWeights || {}, p.id) ||
        Object.hasOwn(cost.application?.opponentWeights || {}, p.id) ||
        Object.hasOwn(cost.application?.rates || {}, p.id) ||
        Object.values(cost.application?.rates || {}).some((rates) => Object.hasOwn(rates, p.id))) {
        links.push(`신청비용 ${index + 1} (${cost.title || cost.kind})`);
      }
    }
    if (links.length) {
      setNotice(`${label(p)}: ${links.join(', ')}의 연결을 먼저 정리하세요.`);
      return;
    }
    setNotice('');
    setParties((old) => old.filter((q) => q.id !== p.id));
    setStages((old) =>
      old.map((s) => ({
        ...s,
        members: Object.fromEntries(Object.entries(s.members).filter(([id]) => id !== p.id)),
        rules: s.rules.filter((order) => order !== removableOrder),
      }))
    );
  }

  function createSideStageCost(s: Stage, side: 'applicant' | 'opponent', kind: string): Cost {
    return createStageCost(s, parties, side, kind, uid());
  }

  function createApplicationCost(kind: string): Cost {
    const applicantIds = parties.filter(p => p.group === '신청인').map((p) => p.id);
    const opponentIds = parties.filter(p => p.group === '피신청인').map(p => p.id);
    const firstId = applicantIds[0] || '';
    return {
      id: uid(),
      application: { opponentIds },
      payer: firstId,
      kind,
      deliveryDetail: kind === '송달료' ? { incurred: '', decision: '', mobile: '' } : undefined,
      paid: '',
      refund: '0',
      shared: applicantIds.length > 1,
      ids: applicantIds,
      method: '균분',
      evidence: '',
      title: '',
    };
  }

  function formatPartyTargetsShort(ids: string[]): string {
    const selectedParties = parties.filter((p) => ids.includes(p.id));
    if (selectedParties.length === 0) return '';
    const grouped = new Map<string, number[]>();
    for (const p of selectedParties) {
      const bucket = parties.filter(
        (q) => q.group === p.group && (p.group !== '신청외' || isApplicantSideParty(q) === isApplicantSideParty(p))
      );
      const groupText =
        p.group === '신청외' ? (isApplicantSideParty(p) ? '신청인측 신청외' : '피신청인측 신청외') : p.group;
      const idx = bucket.findIndex((q) => q.id === p.id) + 1;
      grouped.set(groupText, [...(grouped.get(groupText) || []), idx]);
    }
    return Array.from(grouped.entries())
      .map(([g, nums]) => `${g} ${nums.join(',')}`)
      .join(' · ');
  }

  function isApplicantBundle(row: RecordedValue): boolean {
    if (row.side) return row.side === '신청인측';
    const firstParty = parties.find((p) => row.ids.includes(p.id));
    return firstParty ? isApplicantSideParty(firstParty) : true;
  }

  function renderSidePartySection(s: Stage, _sLevel: Level, sidePeople: Party[], isAppSide: boolean, claim: '본소' | '반소') {
    const sideTitle = isAppSide ? '신청인 측 당사자' : '피신청인 측 당사자';
    const hasCounterValue = claim === '반소';
    const claimName = hasCounterValue ? '반소 당사자별 소가 · 비용 안분용' : '본소 당사자별 소가 · 비용 안분용';
    const relationKey = hasCounterValue ? 'counterValueRelation' : isAppSide ? 'applicantValueRelation' : 'opponentValueRelation';
    const currentRelation = sideValueRelation(s, isAppSide, hasCounterValue);
    const bundleKey = hasCounterValue ? 'counterValues' : 'mainValues';
    const allBundles = s[bundleKey] || [];
    const sideBundles = allBundles.filter((row) => isApplicantBundle(row) === isAppSide);
    const individualValuesEnabled = hasCounterValue ? s.useCounterIndividualValues === true : s.useIndividualValues !== false;
    const suggestion = individualValuesEnabled && !sideBundles.length
      ? suggestAmounts(s, claim, sidePeople, stageClaimValueWithExpansion(s, claim)) : undefined;
    const columnLayout = 'grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(140px,190px)]';
    const compactControl =
      'block w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-2 focus:outline-blue-600';

    function addCommonBundle() {
      patchStage(s.id, {
        [bundleKey]: [...allBundles, { id: uid(), side: isAppSide ? '신청인측' : '피신청인측', ids: [], amount: '' }],
      });
    }

    function patchBundle(bundleId: string, patch: Partial<RecordedValue>) {
      patchStage(s.id, { ...(claim ? { allocationByClaim: true } : {}), [bundleKey]: allBundles.map((r) => (r.id === bundleId ? { ...r, ...patch } : r)) });
    }

    function removeBundle(bundleId: string) {
      patchStage(s.id, { [bundleKey]: allBundles.filter((r) => r.id !== bundleId) });
    }

    const changeMember = (partyId: string, patch: Partial<Member>) => {
      patchStage(s.id, {
        ...(claim ? { allocationByClaim: true } : {}),
        members: { ...s.members, [partyId]: { ...s.members[partyId], ...patch } },
      });
    };

    return (
      <div className="min-w-0 space-y-2.5">
        {sidePeople.length !== 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`text-sm font-bold ${isAppSide ? 'text-blue-950' : 'text-slate-900'}`}>
              {sideTitle} ({sidePeople.length}명)
            </span>
            {individualValuesEnabled && sidePeople.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1" title="합산·흡수·기타는 당사자별·관계별 소가와 전체 소가의 관계를 기록합니다.">
                  {(['합산', '흡수', '기타'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={currentRelation === m}
                      onClick={() => patchStage(s.id, { [relationKey]: m })}
                      className={`rounded border px-2 py-0.5 text-xs font-medium ${
                        currentRelation === m
                          ? isAppSide
                            ? 'border-blue-600 bg-blue-700 text-white'
                            : 'border-slate-800 bg-slate-900 text-white'
                          : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={addCommonBundle}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  {hasCounterValue ? '+ 반소 공통소가 묶기' : '+ 공통소가 묶기'}
                </button>
              </div>
            )}
          </div>
        )}
        {suggestion && <div className="lc-fill-values">
          <button type="button" className={button}
            aria-label={claim + ' ' + sideTitle + ' ' + suggestion.action}
            onClick={() => patchStage(s.id, individualPatch(s, claim, suggestion.values))}>
            {suggestion.action}
          </button>
          <span>빈칸 {suggestion.values.size}명 · 1인당 {won(suggestion.base)}
            {suggestion.extra > 0 && ` (위에서 ${suggestion.extra}명은 1원씩 추가)`}</span>
        </div>}
        {sidePeople.length === 0 ? (
          <p className={small}>참여 중인 {isAppSide ? '신청인' : '피신청인'}이 없습니다.</p>
        ) : sidePeople.length === 1 ? (() => {
          const singleParty = sidePeople[0];
          const singleMember = s.members[singleParty.id];
          const singleValue = (hasCounterValue ? singleMember?.counterValue : singleMember?.value) || '';
          const singleBundle = sideBundles.find((row) => row.ids.includes(singleParty.id));
          const hasLegacySingleValue = Boolean(singleValue || singleBundle);
          const singleParsed = singleValue !== '' ? natural(singleValue) : null;
          const legacySummaryParts = [
            singleValue ? (singleParsed !== null ? won(singleParsed) : singleValue) : '',
            singleBundle ? `공통소가 묶음${singleBundle.amount && natural(singleBundle.amount) !== null ? ` (${won(natural(singleBundle.amount)!)})` : ''}` : '',
          ].filter(Boolean);
          return (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border border-slate-200 bg-white/80 px-2.5 py-1.5 text-xs text-slate-600">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className={`font-bold ${isAppSide ? 'text-blue-950' : 'text-slate-900'}`}>{sideTitle}</span>
                <span className="font-semibold text-slate-900">{label(singleParty)}</span>
                <span>· 단독 당사자(안분 불필요)</span>
              </div>
              {hasLegacySingleValue && (
                <div className="flex flex-wrap items-center gap-2">
                  <span>보관된 입력: {legacySummaryParts.join(' · ')}</span>
                  <button
                    type="button"
                    className={button}
                    onClick={() =>
                      patchStage(s.id, {
                        allocationByClaim: true,
                        members: {
                          ...s.members,
                          [singleParty.id]: {
                            ...s.members[singleParty.id],
                            [hasCounterValue ? 'counterValue' : 'value']: '',
                          },
                        },
                        ...(singleBundle ? { [bundleKey]: allBundles.filter((r) => r.id !== singleBundle.id) } : {}),
                      })
                    }
                  >
                    입력 비우기
                  </button>
                </div>
              )}
            </div>
          );
        })() : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-2.5 shadow-2xs">
            {/* 당사자 1인 1줄 행 */}
            <div className="divide-y divide-slate-100">
              {sidePeople.map((p) => {
                const m = s.members[p.id];
                const bundle = sideBundles.find((row) => row.ids.includes(p.id));
                const bundleShort = bundle ? formatPartyTargetsShort(bundle.ids) : '';
                const bundleValue = bundle ? stageMemberValue(s, p.id, hasCounterValue) : null;
                const value = hasCounterValue ? m.counterValue || '' : m.value;
                return (
                  <div
                    key={p.id}
                    className={`grid items-center gap-2 py-1.5 ${columnLayout}`}
                  >
                    <span className="line-clamp-2 min-w-0 whitespace-normal break-all px-1 text-sm font-bold leading-5 text-slate-900" title={label(p)}>
                      {label(p)}
                    </span>
                    {bundle ? (
                      <div
                        title={`${bundleShort} 공통 소가로 묶여 있습니다.`}
                        className={`flex items-center justify-between gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold ${
                          isAppSide
                            ? 'border-blue-200 bg-blue-50/70 text-blue-950'
                            : 'border-slate-300 bg-slate-100 text-slate-800'
                        }`}
                      >
                        <span className="truncate">{bundleShort} 공통</span>
                        <span className="shrink-0 tabular-nums text-blue-700">
                          {bundleValue !== null ? won(bundleValue) : '아래 입력'}
                        </span>
                      </div>
                    ) : (
                      <div>
                        <input
                          aria-label={label(p) + ` ${claimName} (원)`}
                          inputMode="numeric"
                          placeholder="안분 기준 소가 입력"
                          disabled={!individualValuesEnabled}
                          aria-invalid={individualValuesEnabled && value !== '' && natural(value) === null}
                          className={`${compactControl} text-right tabular-nums disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500`}
                          value={formatAmountInput(value)}
                          onChange={(e) => changeAmountInput(e.currentTarget, (amount) =>
                            changeMember(p.id, hasCounterValue ? { counterValue: amount } : { value: amount })
                          )}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 공통소가 묶음 목록 (`+ 공통소가 묶기` 클릭 시 추가됨) */}
        {sidePeople.length > 1 && sideBundles.map((row, idx) => {
          const otherBundledIds = new Set(
            sideBundles.filter((other) => other.id !== row.id).flatMap((other) => other.ids)
          );
          const targetShort = formatPartyTargetsShort(row.ids);
          const amountLabel = [targetShort, hasCounterValue ? '반소 공통 소가 (원)' : '공통 소가 (원)'].filter(Boolean).join(' ');
          return (
            <div
              key={row.id}
              className={`space-y-2 rounded-lg border bg-white p-2.5 shadow-2xs ${
                isAppSide ? 'border-blue-200' : 'border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-0.5 text-xs font-bold text-slate-700">
                    {hasCounterValue ? '반소 공통소가 묶음' : '공통소가 묶음'} {idx + 1}:
                  </span>
                  {sidePeople.map((p) => {
                    const selected = row.ids.includes(p.id);
                    const disabled = otherBundledIds.has(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={disabled}
                        aria-pressed={selected}
                        title={disabled ? '이미 다른 공통소가 묶음에 포함된 당사자입니다.' : undefined}
                        onClick={() => {
                          if (disabled) return;
                          const nextIds = selected
                            ? row.ids.filter((id) => id !== p.id)
                            : [...row.ids, p.id];
                          patchBundle(row.id, { ids: nextIds });
                        }}
                        className={`rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                          selected
                            ? isAppSide
                              ? 'border-blue-600 bg-blue-700 font-semibold text-white'
                              : 'border-slate-800 bg-slate-900 font-semibold text-white'
                            : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40'
                        }`}
                      >
                        {selected ? '✓ ' : ''}
                        {label(p)}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => removeBundle(row.id)}
                  className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  묶음 해제
                </button>
              </div>
              <Field
                claimValue
                label={amountLabel}
                value={row.amount}
                change={(amount) => patchBundle(row.id, { amount })}
              />
            </div>
          );
        })}
      </div>
    );
  }

  function goToExpense(stageId: string | undefined, costId: string) {
    goToStep('cost-inputs', expenseInputId(stageId, costId), stageId ? 'cost-stage-' + stageId : 'cost-application');
  }

  function costEditor(c: Cost, update: (patch: Partial<Cost>) => void, remove: () => void, s?: Stage) {
    return <CostEditor issues={summary.issues} key={c.id} cost={c} stage={s} parties={parties} stages={stages} label={label} update={update} remove={remove}
      onOpenAllocation={s ? claim => openStageAllocation(s, claim) : undefined} />;
  }
  function renderStampCosts(s: Stage, side: PartySide) {
    return <StampCostSection issues={summary.issues} stage={s} stages={stages} parties={parties} side={side} label={label}
      onCostsChange={costs => patchStage(s.id, { costs })} />;
  }

  function renderCounterSettings(s: Stage, sLevel: Level) {
    if (isNewAppealCounter(s)) return null;
    const people = parties.filter(p => s.members[p.id]);
    const structures = s.counter && s.partialCounter && s.mainValueTarget
      ? (['본소', '반소'] as const).map(claim => ({ claim, ...stageClaimStructure(s, parties, claim) })) : [];
    const counterTarget = s.mainValueTarget === '신청인측' ? '피신청인측' : '신청인측';
    const displayedCounterValue = s.appealValues ? counterEffectiveValue(s)?.toString() || '' : s.counterValue;
    const counterPlaintiffCandidates = s.mainValueTarget
      ? people.filter(p => isApplicantSideParty(p) !== (s.mainValueTarget === '신청인측')) : [];
    const counterDefendantCandidates = s.mainValueTarget
      ? people.filter(p => isApplicantSideParty(p) === (s.mainValueTarget === '신청인측')) : [];
    return s.counter ? (
    <section aria-label="반소 설정" className={sLevel === '1심' ? 'space-y-3 rounded-lg border border-blue-200 bg-blue-50/40 p-3' : 'space-y-2 rounded-lg border border-slate-200 bg-white/80 px-3 py-2'}>
      <div className={sLevel === '1심' ? 'space-y-3' : 'flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5'}>
        <p className="text-sm text-slate-800" aria-live="polite">
          <span className="font-semibold">반소 원고 측</span>{' '}
          {s.mainValueTarget ? valueTargetLabels[counterTarget] : '본소 원고 측을 선택하세요.'}
        </p>
        <div className={sLevel === '1심' ? 'lc-stage-fields' : 'flex flex-wrap items-center gap-2'}>
          {sLevel === '1심' && <>
            <Field
              label="반소 사건번호"
              value={s.counterNumber || ''}
              change={(counterNumber) => patchStage(s.id, { counterNumber })}
            />
            <Field
              claimValue
              label={s.appealValues ? '반소 항소심 소가 (원)' : '반소 전체 소가 (원)'}
              value={displayedCounterValue}
              change={s.appealValues ? undefined : (counterValue) => patchStage(s.id, { counterValue })}
            />
          </>}
          {(people.length > 2 || s.partialCounter) && (
            <label className={`${stageCheckbox} border-slate-300 bg-white text-slate-700`}>
              <input type="checkbox" className="h-4 w-4 accent-blue-700" checked={Boolean(s.partialCounter)}
                onChange={(e) => patchStage(s.id, { partialCounter: e.currentTarget.checked
                  ? { counterPlaintiffIds: [], counterDefendantIds: [] } : undefined })} />
              일부반소
            </label>
          )}
        </div>
      </div>
      {s.partialCounter && <div className="space-y-3 rounded-lg border border-blue-200 bg-white p-3">
        {s.mainValueTarget ? <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Checks title="반소원고(본소 피고 중 선택)"
              choices={counterPlaintiffCandidates.map(p => ({ id: p.id, label: label(p) }))}
              selected={s.partialCounter.counterPlaintiffIds}
              change={(counterPlaintiffIds) => patchStage(s.id, { partialCounter: { ...s.partialCounter!, counterPlaintiffIds } })} />
            <Checks title="반소피고(본소 원고 중 선택)"
              choices={counterDefendantCandidates.map(p => ({ id: p.id, label: label(p) }))}
              selected={s.partialCounter.counterDefendantIds}
              change={(counterDefendantIds) => patchStage(s.id, { partialCounter: { ...s.partialCounter!, counterDefendantIds } })} />
          </div>
          <p aria-live="polite" className="text-sm text-slate-700">
            {structures.map(({ claim, pairs, groups, explicit, issue }) => issue ||
              `${claim} ${explicit ? '청구 ' + groups.length + '건 · ' : '선택 당사자 기준 '}관계 ${pairs.length}개`).join(' / ')}
          </p>
          {(!s.partialCounter.counterPlaintiffIds.length || !s.partialCounter.counterDefendantIds.length) &&
            <p className="text-xs text-amber-800">반소원고와 반소피고를 각각 한 명 이상 선택하세요.</p>}
          {s.partialCounter.counterPlaintiffIds.length + s.partialCounter.counterDefendantIds.length === people.length &&
            <p className="text-xs text-amber-800">모든 당사자가 반소에 참여한다면 일부반소 체크를 해제하세요.</p>}
        </> : <p className="text-xs text-amber-800">먼저 본소 원고 측을 선택하세요.</p>}
        <p className="text-xs text-slate-600">일부반소는 화면에서 상환액을 확인할 수 있습니다. 계산서에는 각 방향의 합계에서 10원 미만을 버린 후 상계한 금액이 표시됩니다.</p>
      </div>}
    </section>
    ) : null;
  }

  function renderCounterFeeSettings(s: Stage, level: Level) {
    if (!s.counter) return null;
    const emphasizeBasis = level !== '항소심';
    return (
      <fieldset className="min-w-0 space-y-2 rounded-lg border border-blue-200 bg-white px-3 py-2.5">
        <legend className="px-1 text-sm font-semibold text-slate-900">보수 산정 시 본소·반소 소가 적용</legend>
        <div className="flex flex-wrap items-center gap-2">
          {(['합산', '흡수', '직접 입력'] as const).map((mode) => (
            <label
              key={mode}
              className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue-600 ${
                s.counterFeeMode === mode
                  ? 'border-blue-600 bg-blue-50 font-semibold text-blue-950'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <input
                type="radio"
                name={`counter-fee-mode-${s.id}`}
                value={mode}
                checked={s.counterFeeMode === mode}
                onChange={() => patchStage(s.id, { counterFeeMode: mode })}
                className="h-4 w-4 shrink-0 accent-blue-700"
              />
              <span>{mode}</span>
              <span className="text-xs font-normal text-slate-500">
                ({mode === '합산' ? '본소+반소' : mode === '흡수' ? '큰 소가' : '직접 산정'})
              </span>
            </label>
          ))}
        </div>
        {s.counterFeeMode === '직접 입력' && (
          <Field
            numeric
            label="전체 소가 (원)"
            value={s.counterCombinedValue || ''}
            change={(counterCombinedValue) => patchStage(s.id, { counterCombinedValue })}
          />
        )}
        <div className={`rounded-lg border px-3 py-1.5 text-xs text-slate-800 ${emphasizeBasis ? 'border-blue-200 bg-blue-50/50' : 'border-slate-200 bg-slate-50'}`}
          role="status" aria-live="polite" aria-atomic="true">
          {(() => {
            if (s.counterFeeMode !== '직접 입력' && reviewScopeValues(s) && appealValueIssues(s, parties).length)
              return <p className="text-slate-600">청구별 {reviewTerms(s).action} 범위와 불복 금액을 완료하면 보수 한도를 계산합니다.</p>;
            const main = stageClaimValueWithExpansion(s, '본소'), counter = stageClaimValueWithExpansion(s, '반소');
            if (s.counterFeeMode !== '직접 입력' && s.claimExpansions?.length && (main === null || counter === null) &&
              stageEffectiveValue(s) !== null && counterEffectiveValue(s) !== null)
              return <p className="text-slate-600">청구확장의 변경 전·후 청구액을 확인하세요.</p>;
            const basis = combineCounterStageValue(s, main, counter);
            const issues = s.counterFeeMode === '직접 입력'
              ? [basis === null ? (s.counterCombinedValue ? '전체 소가를 올바른 금액으로 입력하세요.' : '전체 소가를 입력하세요.') : ''].filter(Boolean)
              : [
                  main === null ? (s.value ? '본소 소가를 올바른 금액으로 입력하세요.' : '본소 소가를 입력하세요.') : '',
                  counter === null ? (s.counterValue ? '반소 전체 소가를 올바른 금액으로 입력하세요.' : '반소 전체 소가를 입력하세요.') : '',
                  !s.counterFeeMode ? '합산, 흡수 또는 직접 입력을 선택하세요.' : '',
                ].filter(Boolean);
            if (basis === null || !s.counterFeeMode) {
              return <div className="space-y-0.5 text-slate-600">{issues.map((issue) => <p key={issue}>{issue}</p>)}</div>;
            }
            return (
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="inline-flex items-baseline gap-1.5">
                  <span>보수 산정에 적용할 소가</span>
                  <strong className={`tabular-nums ${emphasizeBasis ? 'text-sm text-blue-950' : 'text-slate-900'}`}>{won(basis)}</strong>
                </span>
                <span className="inline-flex items-baseline gap-1.5">
                  <span>일반 본안 보수 한도</span>
                  <strong className="tabular-nums text-blue-900">{won(ordinaryFeeLimit(basis))}</strong>
                </span>
              </div>
            );
          })()}
        </div>
      </fieldset>
    );
  }

  function changeAppealCounterMode(s: Stage, mode: 'prior' | 'new') {
    if ((s.appealCounterMode || 'prior') === mode) return;
    const counterAppeal = s.appealValues?.counter || s.appealValuesDraft?.counter;
    const hasCounterAppellants = Boolean(counterAppeal?.plaintiff.partyIds.length || counterAppeal?.defendant.partyIds.length);
    const linkedCosts = s.costs.some(cost => cost.claim === '반소' || cost.counterRuleId || cost.appealPart ||
      !/^0*$/.test(cost.stampAllocation?.amounts?.counter || '') ||
      isTotalStamp(cost) && (hasCounterAppellants || (!s.appealValues && hasCounterAppeal(s))));
    if (linkedCosts || [...s.rules, ...(s.omittedRules || [])].some(rule => rule.claim === '반소' || rule.appealPart) ||
      s.claimExpansions?.some(expansion => expansion.claim === '반소') || (mode === 'new' && s.partialCounter)) {
      setNotice('기존 유형에 연결된 반소 비용·부담 주문·청구확장 또는 일부반소 설정을 먼저 정리하세요.');
      return;
    }

    const singleParty = (role: 'plaintiff' | 'defendant') => {
      const candidates = appealCounterFilingCandidates(s, parties, role);
      return candidates.length === 1 ? [candidates[0].id] : [];
    };
    const next = { ...s, appealCounterMode: mode,
      ...(mode === 'new' && !s.appealCounterFiling ? { appealCounterFiling: {
        plaintiffIds: singleParty('plaintiff'), defendantIds: singleParty('defendant'), value: '', number: '',
      } } : {}) };
    const withCounter = (scope: AppealValues) => mode === 'prior' && !scope.counter
      ? { ...scope, counter: blankAppealClaim() } : scope;
    setNotice('');
    patchStage(s.id, { appealCounterMode: mode, appealCounterFiling: next.appealCounterFiling,
      ...(s.appealValues ? changeAppealValues(next, withCounter(s.appealValues), parties) : {}),
      ...(!s.appealValues && !s.appellantSelection && s.appealValuesDraft
        ? { members: changeAppealValues(next, withCounter(s.appealValuesDraft), parties).members } : {}),
      ...(s.appealValuesDraft ? { appealValuesDraft: withCounter(s.appealValuesDraft) } : {}),
    });
  }

  function changeAppealMode(s: Stage, detailed: boolean) {
    setNotice('');
    const { values, draft, manual } = reviewScopeKeys(s);
    if (detailed) {
      const scope = s[draft] || { main: blankAppealClaim() };
      const nextScope = hasCounterAppeal(s) && !scope.counter ? { ...scope, counter: blankAppealClaim() } : scope;
      const next = { ...s, mainValueTarget: s.mainValueTarget || firstPlaintiffSide };
      const roles = s.level === '상고심' ? Object.fromEntries(Object.entries(s.members).map(([id, value]) => [id, value.role])) : undefined;
      patchStage(s.id, { ...changeAppealValues(next, nextScope, parties), mainValueTarget: next.mainValueTarget,
        [draft]: undefined, [manual]: { value: s.value, counterValue: s.counterValue, ...(roles && { roles }) } });
      return;
    }
    if (s.costs.some(cost => isTotalStamp(cost) || cost.stampEntry === 'appeal' || cost.stampEntry === 'cassation' || cost.appealPart || cost.appealSplit) ||
      s.rules.some(rule => rule.appealPart)) {
      setNotice(`${reviewTerms(s).action}범위에 연결된 인지대 또는 불복 부분별 부담 주문이 있습니다. 연결된 내역을 먼저 정리한 뒤 소가 직접 입력으로 변경하세요.`);
      return;
    }
    const saved = s[manual];
    const roles = s.level === '상고심' ? s.cassationManualValues?.roles ?? {} : undefined;
    patchStage(s.id, { [values]: undefined, [draft]: s[values],
      value: saved?.value ?? s.value,
      counterValue: saved?.counterValue ?? s.counterValue,
      ...(roles && { members: Object.fromEntries(Object.entries(s.members).map(([id, value]) => [id, { ...value, role: roles[id] || '' }])) }) });
  }

  return (
    <div className="space-y-3.5" onKeyDown={e => {
      if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey ||
          !(e.target instanceof HTMLInputElement) || e.target.closest('[role="dialog"]')) return;
      moveField(e.target, e.shiftKey);
    }} onFocus={e => {
      if (e.target instanceof HTMLInputElement && e.target.inputMode === 'numeric' && !e.target.readOnly &&
          e.target.classList.contains('tabular-nums')) e.target.select();
    }}>
      {/* 상단 고정 네비게이션 바 */}
      <div className="lc-toolbar sticky top-14 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2.5 shadow-xs backdrop-blur">
        <nav aria-label="소송비용 입력 흐름" className="flex flex-wrap gap-2">
          {workflowSteps.map(([id, title]) => <button key={id} type="button" onClick={() => goToStep(id)}
            aria-description={id === 'cost-orders' && orderWarnings ? `입력 확인 ${orderWarnings}건` : undefined}
            aria-current={navigation.step === id ? 'step' : undefined}
            className={`rounded-md border px-3 py-1.5 text-sm font-semibold ${navigation.step === id
              ? 'border-blue-500 bg-blue-50 text-blue-950'
              : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50'}`}>{title}{id === 'cost-orders' && orderWarnings > 0 &&
                <span className="lc-count" aria-hidden="true" data-count={orderWarnings} />}</button>)}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <ExamplePicker practice={Boolean(activeExample)} onSelect={selectExample} />
          {account !== 'guest' && (
            <button
              type="button"
              className={button}
              disabled={caseOperationPending}
              onClick={openSavedModal}
            >
              불러오기
            </button>
          )}
          <button type="button" className={button} disabled={caseOperationPending} onClick={startNewCase}>새 사건</button>
          {account !== 'guest' && (
            <button id="lc-save" type="button" aria-keyshortcuts="Control+S Meta+S" className="lc-primary" disabled={caseOperationPending}
              onClick={() => void saveCurrentCase()}>
              {isSaving ? '저장 중...' : recordId ? '수정 저장' : '저장'}
            </button>
          )}
          {recordId !== null && (
            confirmDeleteId === recordId && !savedModalOpen ? (
              <div className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1">
                <span className="text-xs font-semibold text-red-900">삭제할까요?</span>
                <button
                  type="button"
                  disabled={caseOperationPending}
                  onClick={() => void deleteSavedCase(recordId)}
                  className="rounded bg-red-600 px-2 py-0.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40"
                >
                  {deletingId === recordId ? '삭제 중...' : '삭제 확인'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  취소
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(recordId)}
                className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 transition-colors hover:bg-red-50"
              >
                삭제
              </button>
            )
          )}
        </div>
        {navigation.step === 'cost-inputs' && <nav className="lc-subnav" aria-label="입력 구역">
          {panes.map(([id, name]) => {
            const count = summary.issues.filter(issue => issue.target === 'input' && issue.stageId === id ||
              id === 'application' && issue.target === 'application').length;
            return <button type="button" key={id} aria-pressed={pane === id}
              onClick={() => selectPane(id)}>{name}{count > 0 && <span className="lc-count">! {count}</span>}</button>;
          })}
        </nav>}
      </div>
      {account === 'guest' && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] px-3 py-1.5 text-xs text-[#4b6086]">
          <span>
            <Link href="/auth/login" className="font-semibold text-[#137975] underline">로그인</Link>
            하면 사건을 저장할 수 있습니다. 비회원 입력은 이 화면에서만 유지됩니다.
          </span>
        </div>
      )}
      <details className="lc-progress">
        <summary>진행 현황 · 당사자 {parties.length}명 · 심급 {stages.length}개 · 비용 {stages.reduce((n, s) => n + s.costs.length, applicationCosts.length)}건
          {' · '}{summary.issues.length ? `확인 필요 ${summary.issues.length}건` : summary.ready ? '계산 가능' : '입력 중'}</summary>
        <div>
          <button type="button" onClick={() => selectPane('basic')}>기본사항 · {court && caseNumber && applicationDate ? '입력됨' : '입력 확인'}</button>
          <button type="button" onClick={() => selectPane('people')}>당사자명 · {parties.filter(p => p.name.trim()).length}/{parties.length}명</button>
          {stages.map((s, i) => <button type="button" key={s.id} onClick={() => selectPane(s.id)}>
            {stageLevel(s, i)} · {Object.keys(s.members).length}명 · 비용 {s.costs.length}건</button>)}
          <button type="button" onClick={() => selectPane('application')}>신청비용 · {applicationCosts.length}건</button>
          <button type="button" onClick={() => goToStep('cost-orders')}>부담주문 · {stages.reduce((n, s) => n + s.rules.length, 0)}건 · 상급심 적용 {stages.filter(s => s.orderInput === 'inherit').length}개 심급</button>
          {summary.issues.length > 0 && <button type="button" onClick={() => setShowIssues(true)}>확인 항목 펼치기</button>}
        </div>
      </details>
      {activeExample ? <details className="lc-guide" open>
        <summary>예시 {activeExample.no} · {activeExample.title} · 사건 해설</summary>
        <ol>
          <li><strong>부담주문 예문</strong>{activeExample.order}</li>
          <li><strong>입력 핵심</strong>{activeExample.tip}</li>
          <li><strong>상환액 합계</strong>예시 원본 {activeExample.original.toLocaleString('ko-KR')}원
            {' · '}현재 {summary.payableTotal === null ? '입력 확인 필요' : won(summary.payableTotal)}
            {summary.payableTotal !== null && summary.payableTotal !== BigInt(activeExample.original) &&
              ` (원본 대비 ${summary.payableTotal > BigInt(activeExample.original) ? '+' : ''}${won(summary.payableTotal - BigInt(activeExample.original))})`}
          </li>
        </ol>
        <p>예시 내용을 바로 수정해 내 사건으로 저장할 수 있습니다. 구조와 부담주문만 남기고 새로 입력하려면 ‘금액·이름 비우기’를 누르세요.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => goToStep('cost-results')}>계산 결과 보기</button>
          <button type="button" className={button} onClick={() => {
            if (dirty && !window.confirm('현재 수정한 내용을 지우고 예시의 구조·주문만 남길까요?')) return;
            const cleared = createExampleCase(activeExample, { costs: true, orders: true, names: false, amounts: false });
            applyCase(cleared, null);
            setBaseline(JSON.stringify({
              court: '', caseNumber: '', applicationDate: '',
              parties: cleared.parties, stages: cleared.stages, applicationCosts: cleared.applicationCosts,
            }));
            selectPane('basic');
            setNotice('예시의 당사자명과 금액을 비웠습니다. 사건에 맞게 입력해 주세요.', true);
          }}>금액·이름 비우기</button>
          <button type="button" className={button} onClick={() => {
            if (dirty && !window.confirm('예시에서 수정한 내용을 지우고 처음 값으로 돌아갈까요?')) return;
            const data = activeExample.create();
            applyCase(data, null);
            setBaseline(JSON.stringify({
              court: '', caseNumber: '', applicationDate: '',
              parties: data.parties, stages: data.stages, applicationCosts: data.applicationCosts,
            }));
            setNotice('예시를 처음 값으로 되돌렸습니다.', true);
          }}>예시 초기화</button>
        </div>
      </details> : <details className="lc-guide">
        <summary>복잡사건 입력 안내 · 본소와 일부반소</summary>
        <ol>
          <li><strong>① 사건·비용 입력</strong> 1심 원고를 지정한 뒤, 반소가 제기된 심급에서 반소와 일부반소를 선택합니다. 반소에 참여하는 당사자만 체크하세요. 항소심에서는 기존 반소에 대한 불복과 신규 반소를 구분하세요.</li>
          <li><strong>청구와 비용</strong> 공동 지급을 구하는 청구는 상대방을 한 행에 묶어 소가를 한 번만 입력합니다. 본소나 반소에만 든 비용은 발생 범위를 지정하고 공통비용은 배분 기준을 확인하세요.</li>
          <li><strong>② 부담주문 입력</strong> 판결에 따라 심급과 청구 범위, 당사자, 부담률을 지정합니다. 신청비용에 적용할 주문이 여러 개이면 주문을 지정하거나 부담률을 직접 입력하세요.</li>
          <li><strong>③ 계산 결과</strong> 당사자별 산식과 지급 방향을 확인합니다. 일부반소 사건은 신청비용을 포함한 양쪽 합계에서 각각 10원 미만을 버린 뒤 상계합니다.</li>
        </ol>
      </details>}
      {isLoadingInitial && (
        <p role="status" className="lc-recovery">
          <span aria-hidden="true" className="mr-1.5 inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#c7dfdd] border-t-[#137975] align-middle motion-reduce:animate-none" />
          저장 자료를 불러오는 중입니다...
        </p>
      )}
      {storage === 'failed' && <p role="status" className="lc-recovery">
        이 탭의 임시 자료를 읽거나 저장하지 못했습니다. 화면을 닫기 전에 계정에 저장하세요.
      </p>}
      {backup && <div className="lc-recovery" role="status">
        <strong>이 탭에 임시 저장된 입력이 있습니다.</strong>
        <span>{new Date(backup.savedAt).toLocaleString('ko-KR')} · 선택 전까지 자동저장 일시 중지</span>
        <button type="button" className="lc-primary" disabled={caseOperationPending} onClick={() => {
          if (!canReplace()) return;
          applyCase(backup.data, null);
          setBackup(null);
          setNotice('사본으로 복구했습니다. 저장하면 새 사건으로 등록됩니다.');
        }}>사본 복구</button>
        <button type="button" className={button} onClick={() => {
          if (!window.confirm('이 탭의 임시 자료를 삭제할까요?')) return;
          try { sessionStorage.removeItem(backupKey); setBackup(null); }
          catch { setStorage('failed'); }
        }}>임시 자료 삭제</button>
      </div>}

      {/* 저장 자료 불러오기 & 삭제 모달 */}
      {savedModalOpen && (() => {
        const savedModal = (
        <div
          className="lc-modal-open fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => {
            setSavedModalOpen(false);
            setConfirmDeleteId(null);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Escape') {
              setSavedModalOpen(false);
              setConfirmDeleteId(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="저장 자료 불러오기"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-[4px] border border-[#dce2e8] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#dce2e8] bg-[#f4f6f8] px-5 py-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-[15px] font-bold text-[#17365d]">저장 자료 불러오기</h3>
                  {isLoadingSavedCases && savedCases.length > 0 && (
                    <span className="text-xs text-[#4b6086]">갱신 중...</span>
                  )}
                </div>
                <p className="text-xs text-[#4b6086]">사건번호·법원명으로 검색해 불러오거나 불필요한 자료를 삭제할 수 있습니다.</p>
              </div>
              <button
                type="button"
                aria-label="저장 자료 모달 닫기"
                onClick={() => {
                  setSavedModalOpen(false);
                  setConfirmDeleteId(null);
                }}
                className="rounded-[3px] p-1.5 text-[#4b6086] transition hover:bg-[#e2e8f0] hover:text-[#17365d]"
              >
                ✕
              </button>
            </div>

            <div className="border-b border-[#dce2e8] bg-[#f4f6f8]/60 px-5 py-3">
              <input
                type="search"
                aria-label="저장 자료 검색"
                placeholder="사건번호, 법원명, 제목으로 검색..."
                value={savedSearchQuery}
                disabled={isLoadingSavedCases && savedCases.length === 0}
                onChange={(e) => setSavedSearchQuery(e.target.value)}
                className="block h-10 w-full rounded-[3px] border border-[#bdc6d0] bg-white px-3.5 text-sm text-[#17365d] placeholder:text-[#8b9bb4] focus:border-[#137975] focus:outline-none focus:ring-2 focus:ring-[#e2f2f1]"
              />
            </div>

            {savedCasesError && (
              <div role="alert" className="flex items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-5 py-2.5 text-xs text-red-700">
                <span>{savedCasesError}</span>
                <button
                  type="button"
                  onClick={refreshSavedCases}
                  className="shrink-0 rounded-[3px] border border-red-200 bg-white px-2.5 py-1 font-medium text-red-700 hover:bg-red-100"
                >
                  다시 시도
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4" aria-busy={isLoadingSavedCases}>
              {(() => {
                if (isLoadingSavedCases && savedCases.length === 0) {
                  return (
                    <p role="status" className="flex items-center justify-center gap-2 rounded-[4px] border border-[#dce2e8] bg-[#f4f6f8] p-8 text-sm text-[#4b6086]">
                      <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-[#c7dfdd] border-t-[#137975] motion-reduce:animate-none" />
                      저장 자료를 불러오는 중입니다.
                    </p>
                  );
                }
                const q = savedSearchQuery.trim().toLowerCase();
                const filtered = q
                  ? savedCases.filter((item) =>
                      [item.title, item.case_number, item.court, item.application_date]
                        .filter(Boolean)
                        .some((v) => v.toLowerCase().includes(q))
                    )
                  : savedCases;

                if (savedCases.length === 0 && !savedCasesError) {
                  return (
                    <p className="rounded-[4px] border border-dashed border-[#bdc6d0] bg-[#f4f6f8]/60 p-8 text-center text-sm text-[#4b6086]">
                      저장된 소송비용액확정 자료가 없습니다.
                    </p>
                  );
                }
                if (savedCases.length > 0 && filtered.length === 0) {
                  return (
                    <p className="rounded-[4px] border border-dashed border-[#bdc6d0] bg-[#f4f6f8]/60 p-8 text-center text-sm text-[#4b6086]">
                      &lsquo;{savedSearchQuery}&rsquo; 검색 결과가 없습니다.
                    </p>
                  );
                }
                if (filtered.length === 0) {
                  return null;
                }

                return (
                  <div className="space-y-2">
                    {filtered.map((item) => {
                      const isCurrent = recordId === item.id;
                      const isConfirming = confirmDeleteId === item.id;
                      const isLoadingThis = loadingCaseId === item.id;
                      const updatedText = item.updated_at
                        ? new Date(item.updated_at).toLocaleDateString('ko-KR')
                        : '';
                      const subInfo = [
                        item.court,
                        item.application_date ? `신청일 ${item.application_date}` : '',
                        updatedText ? `수정 ${updatedText}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      return (
                        <div
                          key={item.id}
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-[4px] border p-3.5 transition-colors ${
                            isCurrent
                              ? 'border-[#137975] bg-[#e2f2f1]/30'
                              : 'border-[#dce2e8] bg-white hover:border-[#137975] hover:bg-[#e2f2f1]/40'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="truncate text-sm font-bold text-[#17365d]">
                                {item.case_number || item.title || '소송비용액확정'}
                              </strong>
                              {item.case_number && item.title && item.title !== item.case_number && (
                                <span className="truncate text-xs text-[#4b6086]">{item.title}</span>
                              )}
                              {isCurrent && (
                                <span className="rounded-[3px] bg-[#137975] px-1.5 py-0.5 text-[11px] font-semibold text-white">
                                  현재 열림
                                </span>
                              )}
                            </div>
                            {subInfo && <p className="mt-0.5 text-xs text-[#4b6086] tabular-nums">{subInfo}</p>}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  disabled={caseOperationPending}
                                  onClick={() => void deleteSavedCase(item.id)}
                                  className="rounded-[3px] bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40"
                                >
                                  {deletingId === item.id ? '삭제 중...' : '삭제 확인'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#17365d] hover:bg-[#f4f6f8]"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={caseOperationPending}
                                  onClick={() => void loadSavedCase(String(item.id))}
                                  className="rounded-[3px] bg-[#137975] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0d605e] disabled:opacity-40"
                                >
                                  {isLoadingThis ? '불러오는 중...' : '불러오기'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  className="rounded-[3px] border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                                >
                                  삭제
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            <div className="flex items-center justify-between border-t border-[#dce2e8] bg-[#f4f6f8] px-5 py-3 text-xs text-[#4b6086]">
              <span>
                {isLoadingSavedCases && savedCases.length === 0
                  ? '저장 자료 조회 중...'
                  : savedCasesError && savedCases.length === 0
                    ? '목록 조회 실패'
                    : `총 ${savedCases.length}건 저장됨`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSavedModalOpen(false);
                  setConfirmDeleteId(null);
                }}
                className={button}
              >
                닫기
              </button>
            </div>
          </div>
        </div>
        );
        return typeof document !== 'undefined' ? createPortal(savedModal, document.body) : savedModal;
      })()}

      <section id="cost-inputs" hidden={navigation.step !== 'cost-inputs'} tabIndex={-1} aria-labelledby="cost-inputs-title"
        data-pane={stages.some(s => s.id === pane) ? 'stage' : pane} className="scroll-mt-40 space-y-4">
        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4">
          <h2 id="cost-inputs-title" className="text-xl font-bold text-slate-900">① 사건·당사자·지출비용</h2>
          <p className="mt-1 text-sm text-slate-600">참여 당사자와 심급별 지출 내역을 입력하세요. 판결의 부담 기준은 ②에서 따로 정합니다.{!example && account !== 'guest' && ' 작성 중에도 저장할 수 있습니다.'}</p>
        </div>
      {/* 1. 사건·당사자 */}
      <Section id="cost-parties" title="사건·당사자" open>
        <div className="lc-case">
          <Field label="신청 법원" value={court} change={setCourt} />
          <Field label="신청사건번호" value={caseNumber} change={setCaseNumber} />
          <label className="lc-field">
            <span>신청일</span>
            <input
              className={input}
              type="date"
              value={applicationDate}
              onChange={(e) => setApplicationDate(e.target.value)}
            />
          </label>
        </div>

        <PartyDirectory key={caseRevision} parties={parties} stages={stages} label={label}
          applyBatch={(next, nextStages) => { setNotice(''); setParties(next); setStages(nextStages); }}
          add={addParty} remove={dropParty} number={changeFirstStageNumber}
          rename={(id, name) => setParties(old => old.map(p => p.id === id ? { ...p, name } : p))}
          visit={stage => selectPane(stage.id)} />

        {(parties.length > 2 || stages.length > 1) && (
          <details className="rounded-lg border border-slate-200 bg-slate-50/40 px-3.5 py-2.5">
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">
              심급별 당사자 대조표 보기 ({parties.length}명 · {stages.length}개 심급)
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="p-2">소송비용확정신청 당사자</th>
                    {stages.map((s, i) => (
                      <th className="p-2" key={s.id}>
                        {stageLevel(s, i)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parties.map((p) => (
                    <tr key={p.id}>
                      <th className="p-2 font-medium text-slate-900">{label(p)}</th>
                      {stages.map((s) => {
                        const m = s.members[p.id];
                        const counterParty = !s.partialCounter ||
                          s.partialCounter.counterPlaintiffIds.includes(p.id) || s.partialCounter.counterDefendantIds.includes(p.id);
                        const derivedCounterRole = s.counter && counterParty && s.mainValueTarget
                          ? ((s.mainValueTarget === '신청인측') === isApplicantSideParty(p) ? '반소피고' : '반소원고')
                          : s.counter && !s.partialCounter ? m?.counterRole : '';
                        return (
                          <td key={s.id} className="p-2 text-slate-700">
                            {m
                              ? [m.role || '지위 미입력', m.number, derivedCounterRole].filter(Boolean).join(' ')
                              : '참여 미선택'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </Section>

      {/* 2. 본안 심급 선택 및 탭 전환 바 */}
      <div className="lc-stages flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-sm font-bold text-slate-800">포함할 본안 심급:</span>
          {levels.map((lv) => {
            const checked = presentLevels.includes(lv);
            return (
              <label
                key={lv}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-sm font-semibold transition-colors ${
                  checked
                    ? 'border-blue-600 bg-blue-700 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-white"
                  checked={checked}
                  onChange={(e) => toggleStageLevel(lv, e.target.checked)}
                />
                {lv}
              </label>
            );
          })}
        </div>
      </div>

      {stages.length === 0 && (pane === 'basic' || pane === 'all') && (
        <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">
          위 ‘포함할 본안 심급’에서 입력할 심급(1심 · 항소심 · 상고심)을 하나 이상 체크하세요.
        </p>
      )}

      {/* 3. 선택된 심급 카드 */}
      {stages.map((s, index) => {
        const sLevel = stageLevel(s, index);
        if (pane !== 'all' && pane !== s.id) return null;

        const scopeKeys = reviewScopeKeys(s);
        const reviewValues = s[scopeKeys.values];
        const savedReviewValues = s[scopeKeys.draft];
        const upperStage = sLevel !== '1심';
        const previous = stages.find((item, i) => stageLevel(item, i) === (sLevel === '상고심' ? '항소심' : '1심'));
        const { action, appellant } = reviewTerms(s);
        const people = parties.filter((p) => s.members[p.id]);
        const applicantPeople = people.filter((p) => isApplicantSideParty(p));
        const opponentPeople = people.filter((p) => !isApplicantSideParty(p));
        const applicantCosts = s.costs.filter((c) => isApplicantCost(c, parties));
        const opponentCosts = s.costs.filter((c) => !isApplicantCost(c, parties));
        const appellantSelection = s.appellantSelection ||
          (sLevel === '항소심' ? inferAppellantSelection(s, parties) : undefined);
        const hasAppealRoleExceptions = sLevel === '항소심' && people.some((p) =>
          s.members[p.id].role && (!appellantSelection || s.members[p.id].role !== appealRole(p, appellantSelection))
        );
        const showParticipantChecks = sLevel !== '1심' || stages.length > 1 || parties.length > 2;
        const changeParticipants = (ids: string[], bulk = false) => {
          // Check all removals before replacing members so a blocked bulk action is atomic.
          for (const removed of people.filter(p => !ids.includes(p.id))) {
            const links = partyLinks(s, removed.id);
            const entry = s.members[removed.id];
            const automaticRole = sLevel === '1심' && s.mainValueTarget
              ? (isApplicantSideParty(removed) === (s.mainValueTarget === '신청인측') ? '원고' : '피고')
              : sLevel === '항소심' && !reviewValues && appellantSelection ? appealRole(removed, appellantSelection) : '';
            const manualDetails = bulk && (entry.counterRole || (entry.number && !entry.numberIsDefault) ||
              (entry.role && entry.role !== automaticRole));
            const hasDetails = upperStage || bulk ? entry.value || entry.counterValue || manualDetails : memberHasEntries(entry);
            if (links.length || hasDetails) {
              setNotice(links.length ? `${label(removed)}: ${links.join(', ')}의 연결을 먼저 정리하세요.` :
                `${label(removed)}의 지위·번호·소가 입력을 먼저 확인하세요.`);
              return;
            }
          }
          setNotice('');
          patchStage(s.id, {
            members: Object.fromEntries(parties.filter(p => ids.includes(p.id)).map(p => {
              if (s.members[p.id]) return [p.id, s.members[p.id]];
              const role = sLevel === '항소심' && !reviewValues && appellantSelection
                ? appealRole(p, appellantSelection) : '';
              return [p.id, { ...member(partyNumber(p, parties)), role }];
            })),
          });
        };
        const prior = upperStage ? previous ?? stages[index - 1] : undefined;
        const missingPrior = prior ? parties.filter(p => prior.members[p.id] && !s.members[p.id]) : [];
        const hasAvailableFeeParty = (people: Party[]) => isNewAppealCounter(s)
          ? (['본소', '반소'] as const).some(claim => availableFeeParties(s, people, claim).length > 0)
          : availableFeeParties(s, people).length > 0;
        const allApplicantsFeeAssigned = !hasAvailableFeeParty(applicantPeople);
        const allOpponentsFeeAssigned = !hasAvailableFeeParty(opponentPeople);

        const changeMainPlaintiffSide = (requestedTarget: string, confirmed = false) => {
          const target = requestedTarget || (sLevel !== '1심' ? firstPlaintiffSide : undefined) || '';
          if ((s.claimRelations?.length || s.counterClaimRelations?.length) && target !== s.mainValueTarget) {
            setNotice('원고 측을 변경하려면 입력한 청구 관계별 소가표를 먼저 정리하세요.');
            return;
          }
          if (s.mainValueTarget !== target && appealCounterFilingIds(s.appealCounterFiling).length) {
            setNotice('본소 원고 측을 변경하려면 신규 반소 제기자와 상대방 선택을 먼저 해제하세요.');
            return;
          }
          setNotice('');
          const hasAppealInput = [s[scopeKeys.values], savedReviewValues].some(values => values &&
            [values.main, values.counter].some(claim => claim &&
              (claim.plaintiff.partyIds.length || claim.defendant.partyIds.length || claim.plaintiff.amount || claim.defendant.amount)));
          if (upperStage && s.mainValueTarget !== target && hasAppealInput && !confirmed) {
            setMainSideChange({ id: s.id, target });
            return;
          }
          setMainSideChange(null);
          if (target === '신청인측' || target === '피신청인측') {
            patchStage(s.id, {
              mainValueTarget: target,
              ...(s.mainValueTarget !== target ? { [scopeKeys.draft]: undefined } : {}),
              members: sLevel === '1심'
                ? applyFirstStagePartyDefaults(s, target)
                : Object.fromEntries(Object.entries(s.members).map(([id, value]) => [id, { ...value, counterRole: '', ...(reviewValues && s.mainValueTarget !== target ? { role: '' } : {}) }])),
              partialCounter: s.partialCounter && s.mainValueTarget !== target
                ? { counterPlaintiffIds: [], counterDefendantIds: [] } : s.partialCounter,
              ...(reviewValues && s.mainValueTarget !== target ? {
                [scopeKeys.values]: { main: blankAppealClaim(), ...(hasCounterAppeal(s) ? { counter: blankAppealClaim() } : {}) },
              } : {}),
            });
          } else {
            patchStage(s.id, {
              mainValueTarget: undefined, [scopeKeys.draft]: undefined,
              ...(s.counter ? { useIndividualValues: false, useCounterIndividualValues: false } : {}),
              members: Object.fromEntries(Object.entries(s.members).map(([id, value]) =>
                [id, { ...value, ...(sLevel === '1심' || reviewValues ? { role: '' } : {}), counterRole: '' }])),
              partialCounter: s.partialCounter ? { counterPlaintiffIds: [], counterDefendantIds: [] } : undefined,
              ...(reviewValues ? { [scopeKeys.values]: { main: blankAppealClaim(), ...(hasCounterAppeal(s) ? { counter: blankAppealClaim() } : {}) } } : {}),
            });
          }
        };

        return (
          <Section id={'cost-stage-' + s.id} key={caseRevision + ':' + s.id} title={sLevel + ' · 참여자와 비용' + stageSummary(s)} open>
            {sLevel !== '1심' && !people.length && (
              <p className={small}>{sLevel} 판결문에 기재된 참여 당사자를 선택하세요.</p>
            )}
            {showParticipantChecks && (
              <div className="space-y-2">
                <div className="lc-heading">
                  <strong>{sLevel} 참여 {people.length} / {parties.length}명</strong>
                  <div className="flex flex-wrap gap-1">
                    {prior && <button type="button" disabled={!missingPrior.length}
                      title="현재 참여자는 유지하고 이전 심급 참여자 중 빠진 사람만 추가합니다."
                      onClick={() => changeParticipants([...people, ...missingPrior].map(p => p.id))}>
                      {stageLevel(prior, stages.indexOf(prior))} 참여자 가져오기
                    </button>}
                    <button type="button" disabled={people.length === parties.length}
                      onClick={() => changeParticipants(parties.map(p => p.id))}>전체 선택</button>
                    <button type="button" disabled={!people.length}
                      onClick={() => changeParticipants([], true)}>전체 해제</button>
                  </div>
                </div>
                <Checks
                  title={sLevel + ' 참여 당사자'}
                  choices={parties.map((p) => ({
                    id: p.id,
                    side: isApplicantSideParty(p) ? '신청인측' : '피신청인측',
                    label: label(p),
                  }))}
                  selected={people.map((p) => p.id)}
                  change={changeParticipants}
                />
                {upperStage && <p className="text-xs leading-relaxed text-slate-600">
                  {sLevel}에 참여한 신청인·피신청인을 먼저 모두 선택하세요. 본소·반소 {action} 범위에는 여기서 선택한 당사자만 표시됩니다. 각 {action} 범위에서는 실제 {action}한 당사자를 선택하세요.
                </p>}
              </div>
            )}
            <div className="lc-stage-fields">
              <div className="min-w-[200px] flex-1 sm:max-w-xs">
                <Field
                  label={sLevel + ' 사건번호'}
                  value={s.number}
                  change={(number) => patchStage(s.id, { number })}
                />
              </div>
              {upperStage && (s.counter || reviewValues || s.claimExpansions?.length) && (
                <div className="min-w-[180px] flex-1 sm:max-w-xs">
                  {firstPlaintiffSide && (!s.mainValueTarget || s.mainValueTarget === firstPlaintiffSide) ? (
                    <p className="py-2 text-sm text-slate-700">
                      본소 원고 측: <strong>{valueTargetLabels[firstPlaintiffSide]}</strong> (1심 기준)
                    </p>
                  ) : <Pick
                    label="본소 원고 측"
                    value={s.mainValueTarget || ''}
                    options={['신청인측', '피신청인측']}
                    names={valueTargetLabels}
                    change={changeMainPlaintiffSide}
                  />}
                </div>
              )}
              {!upperStage && <div className="min-w-[220px] flex-1 sm:max-w-xs">
                <Field
                  claimValue
                  label={reviewValues && s.counter ? '본소 항소심 소가 (원)' : s.counter ? '본소 전체 소가 (원)' : sLevel + ' 소가 (원)'}
                  value={s.value}
                  change={reviewValues ? undefined : (value) => patchStage(s.id, { value })}
                />
              </div>}
              {sLevel === '항소심' && !reviewValues && (
                <div className="min-w-[180px] flex-1 sm:max-w-xs">
                  <Pick
                    label="항소인 선택"
                    value={appellantSelection || ''}
                    options={['신청인측', '피신청인측', '양측']}
                    names={{ 신청인측: '신청인', 피신청인측: '피신청인', 양측: '양측' }}
                    change={(target) => {
                      const selection = target === '신청인측' || target === '피신청인측' || target === '양측'
                        ? target : undefined;
                      patchStage(s.id, {
                        appellantSelection: selection,
                        members: Object.fromEntries(Object.entries(s.members).map(([id, value]) => {
                          const party = parties.find((candidate) => candidate.id === id);
                          return [id, { ...value, role: selection && party ? appealRole(party, selection) : '' }];
                        })),
                      });
                    }}
                  />
                </div>
              )}
              {sLevel === '1심' && (
                <div className="min-w-[180px] flex-1 sm:max-w-xs">
                  <Pick
                    label="1심 원고 선택"
                    value={s.mainValueTarget || inferFirstStagePlaintiffSide(s, parties) || ''}
                    options={['신청인측', '피신청인측']}
                    names={{ 신청인측: '신청인', 피신청인측: '피신청인' }}
                    change={changeMainPlaintiffSide}
                  />
                </div>
              )}
              <label
                className={`${stageCheckbox} transition-colors ${
                  s.counter
                    ? 'border-blue-600 bg-blue-50 text-blue-950'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-blue-700"
                  checked={Boolean(s.counter)}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    if (
                      !checked &&
                      (reviewValues?.counter && (reviewValues.counter.plaintiff.partyIds.length || reviewValues.counter.defendant.partyIds.length || reviewValues.counter.plaintiff.amount || reviewValues.counter.defendant.amount) ||
                        savedReviewValues?.counter && (savedReviewValues.counter.plaintiff.partyIds.length || savedReviewValues.counter.defendant.partyIds.length || savedReviewValues.counter.plaintiff.amount || savedReviewValues.counter.defendant.amount) || s.rules.some((r) => r.claim) ||
                        s.partialCounter ||
                        (s.appealCounterFiling?.value || s.appealCounterFiling?.number) ||
                        (s.appealValues?.counter && (s.appealValues.counter.plaintiff.partyIds.length ||
                          s.appealValues.counter.defendant.partyIds.length || s.appealValues.counter.plaintiff.amount || s.appealValues.counter.defendant.amount)) ||
                        (reviewValues ? s.counterValue && s.counterValue !== '0' : s.counterValue) ||
                        s.counterValues?.length ||
                        s.counterClaimRelations?.length ||
                        s.claimExpansions?.some(expansion => expansion.claim === '반소') ||
                        s.counterNumber ||
                        people.some((p) => s.members[p.id].counterValue) ||
                        s.costs.some(c => c.claim || c.claimSplit || c.mainRuleId || c.counterRuleId))
                    ) {
                      setNotice(`청구별 ${action} 범위·일부반소 선택·반소 사건번호·소가·부담 관계·비용 구분 입력을 먼저 비운 뒤 반소 선택을 해제하세요.`);
                      return;
                    }
                    setNotice('');
                    patchStage(s.id, checked
                      ? {
                          counter: '반소', counterFeeMode: '합산', useCounterIndividualValues: false,
                          ...(sLevel === '항소심' ? { appealCounterMode: 'pending' } : {}),
                          ...(sLevel !== '1심' && !s.mainValueTarget ? { mainValueTarget: firstPlaintiffSide } : {}),
                          ...(reviewValues ? { [scopeKeys.values]: { ...reviewValues, counter: blankAppealClaim() } } : {}),
                          ...(savedReviewValues ? { [scopeKeys.draft]: { ...savedReviewValues, counter: blankAppealClaim() } } : {}),
                        }
                      : {
                          counter: '', partialCounter: undefined, useCounterIndividualValues: false, counterFeeMode: undefined, counterCombinedValue: undefined,
                          useCounterClaimRelations: undefined, counterClaimRelations: undefined, allocateToCounterClaimOpponents: undefined,
                          appealCounterMode: undefined, appealCounterFiling: undefined,
                          ...(reviewValues ? { [scopeKeys.values]: { main: reviewValues.main } } : {}),
                          ...(savedReviewValues ? { [scopeKeys.draft]: { main: savedReviewValues.main } } : {}),
                          members: Object.fromEntries(Object.entries(s.members).map(([id, value]) => [id, { ...value, counterRole: '' }])),
                        });
                  }}
                />
                반소
              </label>
            </div>
            {mainSideChange?.id === s.id && <div role="alert" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <p>본소 원고 측을 변경하면 본소·반소의 {appellant} 선택과 불복금액(보관 입력 포함)이 초기화됩니다. 비용 안분용 소가와 지출 비용은 유지됩니다.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} onClick={() => changeMainPlaintiffSide(mainSideChange.target, true)}>본소 원고 측 변경</button>
                <button type="button" className={button} onClick={() => setMainSideChange(null)}>취소</button>
              </div>
            </div>}
            {upperStage && previous && (['본소', '반소'] as const).map(claim =>
              <PriorAllocation key={`${caseRevision}-${previous.id}-${s.id}-${claim}`} source={previous}
                stage={s} parties={parties} label={label} claim={claim} patch={patch => patchStage(s.id, patch)} />)}
            {upperStage && <AppealValueSection stage={s} parties={parties} caseRevision={caseRevision} label={label}
              patchStage={patch => patchStage(s.id, patch)}
              changeMode={detailed => changeAppealMode(s, detailed)}
              changeCounterMode={mode => changeAppealCounterMode(s, mode)}
              changeAppealValues={values => updateAppealValues(s, values)}
              changeExpansions={(claim, expansions) => updateClaimExpansions(s, claim, expansions)}
              renderPartyValues={(people, isApplicantSide, claim) => renderSidePartySection(s, sLevel, people, isApplicantSide, claim)}
              counterSettings={renderCounterSettings(s, sLevel)}
              counterFeeSettings={renderCounterFeeSettings(s, sLevel)} />}
            {!upperStage && <>
              {renderCounterSettings(s, sLevel)}
              {renderCounterFeeSettings(s, sLevel)}
              <ClaimAllocationSection
                stage={s}
                level={sLevel}
                claim="본소"
                parties={people}
                label={label}
                patchStage={patch => patchStage(s.id, patch)}
                renderPartyValues={(sidePeople, isApplicantSide, claim) => renderSidePartySection(s, sLevel, sidePeople, isApplicantSide, claim)}
              />
              {Boolean(s.counter) && (
                <ClaimAllocationSection
                  stage={s}
                  level={sLevel}
                  claim="반소"
                  parties={people}
                  label={label}
                  patchStage={patch => patchStage(s.id, patch)}
                  renderPartyValues={(sidePeople, isApplicantSide, claim) => renderSidePartySection(s, sLevel, sidePeople, isApplicantSide, claim)}
                />
              )}
              {!s.counter && (
                <p className="text-xs text-slate-600">전체 소가는 직접 입력하며 비용 안분용 소가와 별도로 유지합니다. 양측 변호사보수 한도는 심급 전체 소가로 계산합니다.</p>
              )}
            </>}
            {people.length > 0 && (sLevel === '상고심' || sLevel === '항소심' && !reviewValues) && (
              <details className="rounded-lg border border-slate-200 bg-slate-50/40 px-3.5 py-2.5">
                <summary className="cursor-pointer text-sm font-semibold text-slate-700">
                  당사자별 {sLevel} 지위 상세 설정{sLevel === '상고심' && ' · 번호'}
                  {hasAppealRoleExceptions && <span className="ml-2 text-amber-700">개별 지위 적용 중</span>}
                </summary>
                <p className="mt-2 text-xs text-slate-600">{reviewValues ? "상고 범위에 따라 지위를 자동으로 표시합니다." : "일부 당사자의 지위가 다를 때 개별로 수정하세요."}</p>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {([
                    { side: '신청인 측', people: applicantPeople, className: 'border-blue-200 bg-blue-50/50 text-blue-950' },
                    { side: '피신청인 측', people: opponentPeople, className: 'border-slate-200 bg-white text-slate-900' },
                  ]).map((group) => (
                    <div key={group.side} className={`min-w-0 space-y-2 rounded-lg border p-3 ${group.className}`}>
                      <h4 className="text-sm font-bold">{group.side}</h4>
                      {group.people.length === 0 && <p className="text-xs text-slate-500">참여 당사자 없음</p>}
                      {group.people.map((p) => <div key={p.id} className="space-y-1">
                        <label className="grid gap-1 text-xs font-medium sm:grid-cols-[minmax(0,1fr)_minmax(130px,1fr)] sm:items-center">
                        <span className="min-w-0 break-all text-sm text-slate-800">{label(p)}</span>
                        {reviewValues ? <span className="text-slate-700">{s.members[p.id].role || '—'}</span> : <select
                          className={input}
                          aria-label={label(p) + ' 지위'}
                          value={s.members[p.id].role}
                          onChange={(e) => patchStage(s.id, {
                            members: { ...s.members, [p.id]: { ...s.members[p.id], role: e.target.value } },
                          })}
                        >
                          <option value="">선택</option>
                          {roleOptionsByLevel[sLevel].map((role) => <option key={role} value={role}>{role}</option>)}
                        </select>}
                        </label>
                        {sLevel === '상고심' && <Field label={label(p) + ' 번호'} value={s.members[p.id].number}
                          change={number => patchStage(s.id, { members: { ...s.members, [p.id]: { ...s.members[p.id],
                            number: /^[\d,\s]+$/.test(number) ? number.replace(/[,\s]/g, '') : number, numberIsDefault: false,
                          } } })} />}
                      </div>)}
                    </div>
                  ))}
                </div>
              </details>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">지출 비용 · 실지출액</h3>
              <div className="flex flex-wrap gap-1">
                {people.length > 2 && <button type="button" className={button}
                  onClick={() => openStageAllocation(s)}>비용 안분 기준 설정</button>}
                {s.costs.length > 0 && <ExpenseActions />}
              </div>
            </div>
            <StageOverview stage={s} parties={parties} label={label} level={sLevel}
              onEdit={id => goToExpense(s.id, id)}
              onCopy={source => {
                const copy = copyExpenseSettings(source, uid());
                if (!copy || s.costs.length >= 500) return;
                patchStage(s.id, { costs: [...s.costs, copy] });
                goToExpense(s.id, copy.id);
                setNotice('귀속자와 배분 설정을 복사했습니다. 새 비용의 금액을 입력하세요.', true);
              }} />
            {/* 3-1 & 3-2 통합: 좌측(신청인 측 지출비용) / 우측(피신청인 측 지출비용) */}
            <div className="lc-expenses grid items-start gap-3.5 lg:grid-cols-2">
              {/* 좌측 컬럼: 신청인 측 */}
              <div className="min-w-0 space-y-3 rounded-xl border border-blue-200 bg-blue-50/20 p-3.5">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-sm font-bold text-blue-950">
                      신청인 측 지출 비용 ({applicantCosts.length}건){expenseSummary(applicantCosts)}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {['변호사보수', '송달료', '기타 비용'].map((kind) => (
                        <button
                          className={button}
                          key={kind}
                          disabled={
                            applicantPeople.length === 0 ||
                            (kind === '변호사보수' && allApplicantsFeeAssigned)
                          }
                          onClick={() =>
                            patchStage(s.id, {
                              costs: [...s.costs, createSideStageCost(s, 'applicant', kind)],
                            })
                          }
                        >
                          + {kind}
                        </button>
                      ))}
                    </div>
                  </div>
                  {[...applicantCosts.filter(c => c.kind !== '인지대')].reverse().map((c) =>
                    costEditor(
                      c,
                      (patch) =>
                        patchStage(s.id, {
                          costs: s.costs.map((v) => (v.id === c.id ? { ...v, ...patch } : v)),
                        }),
                      () => patchStage(s.id, { costs: s.costs.filter((v) => v.id !== c.id) }),
                      s
                    )
                  )}
                  {renderStampCosts(s, '신청인측')}
                </div>
              </div>

              {/* 우측 컬럼: 피신청인 측 */}
              <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-sm font-bold text-slate-900">
                      피신청인 측 지출 비용 ({opponentCosts.length}건){expenseSummary(opponentCosts)}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {['변호사보수', '송달료', '기타 비용'].map((kind) => (
                        <button
                          className={button}
                          key={kind}
                          disabled={
                            opponentPeople.length === 0 ||
                            (kind === '변호사보수' && allOpponentsFeeAssigned)
                          }
                          onClick={() =>
                            patchStage(s.id, {
                              costs: [...s.costs, createSideStageCost(s, 'opponent', kind)],
                            })
                          }
                        >
                          + {kind}
                        </button>
                      ))}
                    </div>
                  </div>
                  {[...opponentCosts.filter(c => c.kind !== '인지대')].reverse().map((c) =>
                    costEditor(
                      c,
                      (patch) =>
                        patchStage(s.id, {
                          costs: s.costs.map((v) => (v.id === c.id ? { ...v, ...patch } : v)),
                        }),
                      () => patchStage(s.id, { costs: s.costs.filter((v) => v.id !== c.id) }),
                      s
                    )
                  )}
                  {renderStampCosts(s, '피신청인측')}
                </div>
              </div>
            </div>
          </Section>
        );
      })}

      {/* 3. 소송비용액확정신청 */}
      <div className="lc-application space-y-3.5">
        <Section key={caseRevision} id="cost-application" title={'소송비용액확정신청' + expenseSummary(applicationCosts)} open>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-600">소송비용액확정신청에 지출한 비용을 입력하세요.</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {applicationCosts.length > 0 && <ExpenseActions />}
              {['인지대', '송달료', '서기료', '서류 발급비', '기타 비용'].map(
                (kind) => (
                  <button
                    key={kind}
                    type="button"
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    onClick={() => {
                      const cost = createApplicationCost(kind);
                      setApplicationCosts(current => [...current, { ...cost, ...commonApplicationBasis(current) }]);
                    }}
                  >
                    + {kind}
                  </button>
                )
              )}
            </div>
          </div>
          <div className="grid gap-2.5 lg:grid-cols-2">
          {[...applicationCosts].reverse().map((c) =>
            costEditor(
              c,
              (patch) =>
                setApplicationCosts(
                  applicationCosts.map((v) => (v.id === c.id ? { ...v, ...patch } : v))
                ),
              () => setApplicationCosts(applicationCosts.filter((v) => v.id !== c.id))
            )
          )}
          </div>
        </Section>

      </div>

        <div className="flex flex-wrap justify-end gap-2">
          {previousPane && <button type="button" className={button} onClick={() => selectPane(previousPane[0])}>← 이전 · {previousPane[1]}</button>}
          {nextPane
            ? <button type="button" className={button} onClick={() => selectPane(nextPane[0])}>다음 · {nextPane[1]} 입력 →</button>
            : <button type="button" className={button} onClick={() => goToStep('cost-orders')}>다음 · ② 부담주문 입력 →</button>}
        </div>
      </section>

      <section id="cost-orders" hidden={navigation.step !== 'cost-orders'} tabIndex={-1} aria-labelledby="cost-orders-title" className="scroll-mt-40 space-y-4">
        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4">
          <h2 id="cost-orders-title" className="text-xl font-bold text-slate-900">② 소송비용부담 주문</h2>
          <p className="mt-1 text-sm text-slate-600">각 판결의 주문을 입력하고 적용 당사자·청구·비용 범위를 지정하세요. 지출액을 다시 입력할 필요는 없습니다.</p>
        </div>
        {!stages.length && <p className="text-sm text-slate-600">①에서 본안 심급과 참여 당사자를 먼저 선택하세요.</p>}
        <BurdenOrderSection applicationCosts={applicationCosts} key={caseRevision} showSummary={false} stages={stages} parties={parties} label={label} omittedOrdersRef={omittedOrdersRef}
          locate={navigation.step === 'cost-orders' ? target => goToStep('cost-orders', target) : undefined}
          onUpdateStageRules={(stageId, rules, orderInput, omittedRules) => patchStage(stageId, {
            rules, orderInput: orderInput || (rules.length ? 'entered' : 'pending'),
            ...(omittedRules !== undefined ? { omittedRules } : {}),
          })} />
        {navigation.step === 'cost-orders' && <ApplicationBurdenSection costs={applicationCosts} stages={stages} parties={parties} label={label}
          onUpdateBasis={patch => setApplicationCosts(costs => costs.map(cost => ({ ...cost, ...patch })))} />}
        <div className="flex flex-wrap justify-between gap-2">
          <button type="button" className={button} onClick={() => goToStep('cost-inputs')}>← ① 사건·비용 입력</button>
          <button type="button" className={button} onClick={() => goToStep('cost-results')}>③ 계산 결과 확인 →</button>
        </div>
      </section>

      {navigation.step === 'cost-results' && <section id="cost-results" tabIndex={-1} aria-labelledby="cost-results-title" className="scroll-mt-40 space-y-4">
        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4">
          <h2 id="cost-results-title" className="text-xl font-bold text-slate-900">③ 계산 결과</h2>
        </div>
        <CostReview preview={preview} onPreviewChange={setPreview} parties={parties} stages={stages} applicationCosts={applicationCosts}
          calculation={summary.calculation}
          applicationCourt={court} applicationCaseNumber={caseNumber} label={label} onGoToExpense={goToExpense}
          isGuest={account === 'guest'}
          statementNotes={statementNotes} onStatementNotesChange={example ? undefined : saveStatementNotes}
          onGoToOrders={() => goToStep('cost-orders')} onGoToApplication={() => goToStep('cost-inputs', 'cost-application')}
          onGoToApplicationBasis={() => goToStep('cost-orders', 'application-burden')} />
        {stages.some(stage => stage.rules.length > 0) && <details className="rounded-xl border border-slate-200 bg-white p-4">
          <summary className="cursor-pointer text-sm font-semibold text-slate-800">당사자 관계별 최종 적용 주문</summary>
          <div className="mt-3"><BurdenOrderSection summaryOnly stages={stages} parties={parties} label={label}
            onUpdateStageRules={() => {}} /></div>
        </details>}
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs font-semibold text-blue-700 underline">
          <button type="button" onClick={() => goToStep('cost-inputs')}>← ① 사건·비용 수정</button>
          <button type="button" onClick={() => goToStep('cost-orders')}>← ② 부담주문 수정</button>
        </div>
      </section>}
      <div className="lc-bottom" aria-label="지출 합계 및 사건 작업" role="region">
        {showIssues && <div id="lc-issues" className="lc-issues">
          <div className="flex items-center justify-between"><strong>입력 확인 · {summary.issues.length}건</strong>
            <button type="button" onClick={() => setShowIssues(false)}>닫기</button></div>
          {summary.issues.map((issue, i) => <button type="button" key={i} onClick={() => inspect(issue)}>
            <span>{issue.message}{issue.relation && issue.relation.costIds.length > 1 && ` (관련 비용 ${issue.relation.costIds.length}건)`}</span><u>{issue.target === 'order' ? '부담주문' : issue.target === 'basis' ? '신청비용 기준' : '입력 위치'} 이동</u>
          </button>)}
        </div>}
        <div className="lc-balance">
          <div className="lc-totals" title="납부액에서 환급액을 뺀 금액입니다. 신청비용은 신청인 측에 포함하며 보수 한도와 부담 비율 적용 전입니다.">
            <span>실지출{summary.partial ? ' (미완성 제외)' : ''}</span>
            <span>신청인 측 <b>{won(summary.totals.applicant)}</b></span>
            <span>피신청인 측 <b>{won(summary.totals.opponent)}</b></span>
          </div>
          <div className="lc-actions">
            <span title="임시 자료는 이 탭에서만 복구할 수 있습니다. 계정에 보관하려면 저장하세요.">
              {isSaving ? '저장 중' : !dirty ? recordId ? '저장 완료' : activeExample ? '예시 불러옴' : '새 자료' :
                storage === 'failed' ? '미저장 · 임시저장 불가' : backup ? '미저장 · 복구 대기' :
                written === snapshot ? '미저장 · 탭 임시보관' : '미저장'}
            </span>
            {summary.issues.length > 0 && <button type="button" className="lc-warning" aria-controls="lc-issues" aria-expanded={showIssues}
              onClick={() => setShowIssues(!showIssues)}>입력 확인 {summary.issues.length}건</button>}
          </div>
        </div>
      </div>
      {notice && (
        <div
          role="status"
          className="sticky bottom-3 z-20 flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950 shadow-md"
        >
          <span>{notice}</span>
          <button
            type="button"
            className="shrink-0 rounded border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            onClick={() => setNotice('')}
          >
            닫기
          </button>
        </div>
      )}
    </div>
  );
}
