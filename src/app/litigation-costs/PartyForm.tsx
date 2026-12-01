'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ordinaryFeeFormula, ordinaryFeeLimit } from './ordinaryFee';
import { formatAmountInput, changeAmountInput } from './amountInput';

import {
  levels,
  stageLevel,
  isApplicantSideParty,
  type Level,
  type RecordedValue,
  type Rule,
  type Group,
  type PartySide,
  type AppellantSelection,
  type AppealClaimValues,
  type AppealValues,
  type Party,
  type Member,
  type Stage,
  type Cost,
  type CostClaim,
  type ClaimSplit,
} from './caseInput';
import { CostReview } from './CostReview';
import { RelationValueInput } from './RelationValueInput';
import { BurdenOrderSection } from './BurdenOrderSection';
import { ApplicationCostAllocation } from './ApplicationCostAllocation';
import {
  allocationMemberValue,
  counterEffectiveValue,
  inferredCostClaim,
  needsClaimAllocation,
  needsAppealPartAllocation,
  opponentAllocationGroups,
  resolveFeeBasisValue,
  stageEffectiveValue,
  stageMemberValue,
} from './costReview';
import { appealClaimValue, appealValueIssues } from './appealValues';

const roleOptionsByLevel: Record<Level, readonly string[]> = {
  '1심': ['원고', '피고'],
  항소심: ['항소인', '피항소인', '항소인 겸 피항소인'],
  상고심: ['상고인', '피상고인', '상고인 겸 피상고인'],
};
const mainPlaintiffRoleByLevel: Record<Level, string> = {
  '1심': '원고',
  항소심: '항소인',
  상고심: '상고인',
};
const mainDefendantRoleByLevel: Record<Level, string> = {
  '1심': '피고',
  항소심: '피항소인',
  상고심: '피상고인',
};
const splitOptions = ['균분', '안분'] as const;
const valueTargetLabels: Record<PartySide, string> = {
  신청인측: '신청인 측',
  피신청인측: '피신청인 측',
};
const initialParties: Party[] = [
  { id: 'a', name: '', group: '신청인' },
  { id: 'b', name: '', group: '피신청인' },
];
const member = (number = ''): Member => ({
  role: '', number, numberIsDefault: number ? true : undefined, value: '', counterRole: '',
});
const blankAppealClaim = (): AppealClaimValues => ({
  plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: [], amount: '' },
});
const partyNumber = (party: Party, list: Party[]): string => {
  const sameSideParties = list.filter((candidate) =>
    candidate.group === party.group &&
    (party.group !== '신청외' || isApplicantSideParty(candidate) === isApplicantSideParty(party))
  );
  return String(sameSideParties.findIndex((candidate) => candidate.id === party.id) + 1);
};
const inferFirstStagePlaintiffSide = (s: Stage, list: Party[]): PartySide | undefined => {
  const applicantRole = list.find((party) => party.group === '신청인' && s.members[party.id]?.role)?.id;
  const opponentRole = list.find((party) => party.group === '피신청인' && s.members[party.id]?.role)?.id;
  if (applicantRole) return s.members[applicantRole].role === '원고' ? '신청인측' : '피신청인측';
  if (opponentRole) return s.members[opponentRole].role === '원고' ? '피신청인측' : '신청인측';
  return undefined;
};
const appealRole = (party: Party, selection: AppellantSelection): string =>
  selection === '양측'
    ? '항소인 겸 피항소인'
    : isApplicantSideParty(party) === (selection === '신청인측') ? '항소인' : '피항소인';
const inferAppellantSelection = (s: Stage, list: Party[]): AppellantSelection | undefined => {
  const participants = list.filter((party) => s.members[party.id]?.role);
  if (!participants.length) return undefined;
  return (['신청인측', '피신청인측', '양측'] as const).find((selection) =>
    participants.every((party) => s.members[party.id].role === appealRole(party, selection))
  );
};
const stage = (id: string, level: Level = '1심'): Stage => ({
  id,
  level,
  valueMode: '합산',
  applicantValueMode: '합산',
  opponentValueMode: '합산',
  number: '',
  value: '',
  useIndividualValues: false,
  members: {},
  counter: '',
  counterValue: '',
  costs: [],
  rules: level === '1심' ? [defaultFirstOrder(id)] : [],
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
const button =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40';
type SavedLitigationCase = {
  id: number;
  title: string;
  court: string;
  case_number: string;
  application_date: string;
  updated_at: string;
};
const input =
  'mt-1 block h-11 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-blue-600 focus:outline-2 focus:outline-blue-600';
const stageCheckbox =
  'inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold';
const grid = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3';
const box = 'space-y-3 rounded-lg border border-slate-200 bg-white p-3.5 shadow-2xs';
const small = 'text-sm text-slate-600';

const natural = (v: string) => (/^\d{1,16}$/.test(v) ? BigInt(v) : null);
const won = (v: bigint) => v.toLocaleString('ko-KR') + '원';

function Field({
  label,
  value,
  change,
  numeric = false,
  claimValue = false,
  compact = false,
  disabled = false,
}: {
  label: string;
  value: string;
  change?: (v: string) => void;
  numeric?: boolean;
  claimValue?: boolean;
  compact?: boolean;
  disabled?: boolean;
}) {
  const isNumeric = numeric || claimValue;
  const parsed = isNumeric && value !== '' ? natural(value) : null;
  const invalid = !disabled && !!change && isNumeric && value !== '' && parsed === null;
  const fieldInput = compact ? input.replace('h-11', 'h-9').replace('py-2', 'py-1') : input;
  return (
    <label className={`block min-w-0 font-medium text-slate-800 ${compact ? 'text-xs' : 'text-sm'}`}>
      <span>{label}</span>
      <input
        className={isNumeric ? `${fieldInput} text-right tabular-nums read-only:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500` : fieldInput}
        value={isNumeric ? formatAmountInput(value) : value}
        aria-label={label}
        inputMode={isNumeric ? 'numeric' : 'text'}
        aria-invalid={invalid}
        disabled={disabled}
        readOnly={!change}
        onChange={change && ((e) => {
          if (isNumeric) {
            changeAmountInput(e.currentTarget, change);
          } else {
            const raw = e.currentTarget.value;
            change(raw);
          }
        })}
      />
      {invalid && (
        <span className="mt-1 block text-xs text-red-700">
          0 이상의 정수를 입력하세요 (최대 16자리).
        </span>
      )}
    </label>
  );
}
function Pick({
  label,
  value,
  options,
  names,
  change,
}: {
  label: string;
  value: string;
  options: readonly string[];
  names?: Record<string, string>;
  change: (v: string) => void;
}) {
  return (
    <label className="block text-sm font-medium text-slate-800">
      {label}
      <select className={input} aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        <option value="">선택</option>
        {options.map((x) => (
          <option key={x} value={x}>
            {names?.[x] || x}
          </option>
        ))}
      </select>
    </label>
  );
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
      className="group/section scroll-mt-20 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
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
  return Boolean(m.role || (m.number && !m.numberIsDefault) || m.value || m.counterValue || m.relationValues || m.counterRelationValues);
}

function hasStageData(s: Stage): boolean {
  return !!(
    s.number ||
    s.value ||
    s.counter ||
    s.costs.length ||
    s.rules.length || s.mainValues?.length || s.counterValues?.length || s.appealValues ||
    Object.values(s.members).some(memberHasEntries)
  );
}

export default function PartyForm() {
  const [court, setCourt] = useState('');
  const [caseNumber, setCaseNumber] = useState('');
  const [applicationDate, setApplicationDate] = useState('');
  const [parties, setParties] = useState<Party[]>(initialParties);
  const [stages, setStages] = useState<Stage[]>(() => [
    { ...stage('first', '1심'), members: { a: member('1'), b: member('1') } },
  ]);
  const [activeStageLevel, setActiveStageLevel] = useState<Level>('1심');
  const [showAllStages, setShowAllStages] = useState(false);
  const [applicationCosts, setApplicationCosts] = useState<Cost[]>([]);
  const [notification, setNotification] = useState({ message: '', autoDismiss: false });
  const notice = notification.message;
  const [savedCases, setSavedCases] = useState<SavedLitigationCase[]>([]);
  const [isLoadingSavedCases, setIsLoadingSavedCases] = useState(true);
  const [savedCasesError, setSavedCasesError] = useState('');
  const [recordId, setRecordId] = useState<number | null>(null);
  const [savedModalOpen, setSavedModalOpen] = useState(false);
  const [savedSearchQuery, setSavedSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingSaved, setIsLoadingSaved] = useState(false);
  const [caseRevision, setCaseRevision] = useState(0);
  const caseOperationPending = isSaving || isLoadingSaved || deletingId !== null;

  function setNotice(message: string, autoDismiss = false) {
    setNotification({ message, autoDismiss });
  }

  useEffect(() => {
    if (!notification.message || !notification.autoDismiss) return;
    const timer = setTimeout(() => setNotification({ message: '', autoDismiss: false }), 3000);
    return () => clearTimeout(timer);
  }, [notification]);

  useEffect(() => {
    let active = true;
    fetch('/api/litigation-costs')
      .then(async (response) => {
        if (response.status === 401) throw new Error('로그인 후 저장 자료를 불러올 수 있습니다.');
        if (!response.ok) throw new Error('저장 자료 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
        const cases: SavedLitigationCase[] = await response.json();
        if (active) setSavedCases(cases);
      })
      .catch((error: unknown) => {
        if (active) setSavedCasesError(error instanceof Error ? error.message : '저장 자료 목록을 불러오지 못했습니다.');
      })
      .finally(() => {
        if (active) setIsLoadingSavedCases(false);
      });
    return () => { active = false; };
  }, []);

  async function loadSavedCase(id: string) {
    if (caseOperationPending) return;
    setIsLoadingSaved(true);
    setNotice('');
    try {
      const response = await fetch(`/api/litigation-costs/${id}`);
      const result = await response.json();
      if (response.status === 401) throw new Error('로그인 후 저장 자료를 불러올 수 있습니다.');
      if (!response.ok) throw new Error(result.error || '저장 자료를 불러오지 못했습니다.');
      const data = result.data;
      const firstStage = data.stages[0];
      const level = firstStage ? stageLevel(firstStage, 0) : '1심';
      setCourt(data.court);
      setCaseNumber(data.caseNumber);
      setApplicationDate(data.applicationDate);
      setParties(data.parties);
      setStages(data.stages);
      setApplicationCosts(data.applicationCosts);
      setRecordId(result.id);
      setConfirmDeleteId(null);
      setSavedModalOpen(false);
      setShowAllStages(false);
      setActiveStageLevel(level);
      setCaseRevision((revision) => revision + 1);
      setNotice('저장 자료를 불러왔습니다.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '저장 자료를 불러오지 못했습니다.');
    } finally {
      setIsLoadingSaved(false);
    }
  }

  async function deleteSavedCase(targetId: number) {
    if (caseOperationPending) return;
    setDeletingId(targetId);
    setNotice('');
    try {
      const response = await fetch(`/api/litigation-costs/${targetId}`, { method: 'DELETE' });
      const result = await response.json();
      if (response.status === 401) throw new Error('로그인 후 삭제할 수 있습니다.');
      if (!response.ok) throw new Error(result.error || '삭제하지 못했습니다.');
      setSavedCases((old) => old.filter((item) => item.id !== targetId));
      setConfirmDeleteId(null);
      if (recordId === targetId) {
        resetCase();
        setNotice('불러온 저장 자료가 삭제되어 새 입력 화면으로 초기화되었습니다.');
      } else {
        setNotice(result.message || '저장 자료를 삭제했습니다.');
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingId(null);
    }
  }

  async function saveCurrentCase() {
    if (caseOperationPending) return;
    setIsSaving(true);
    setNotice('');
    const data = { court, caseNumber, applicationDate, parties,
      stages: stages.map(s => s.appealValues ? {
        ...s,
        value: stageEffectiveValue(s)?.toString() || '',
        counterValue: s.counter ? counterEffectiveValue(s)?.toString() || '' : '',
      } : s), applicationCosts };
    try {
      const response = await fetch(recordId ? `/api/litigation-costs/${recordId}` : '/api/litigation-costs', {
        method: recordId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      const result = await response.json();
      if (response.status === 401) throw new Error('로그인 후 저장할 수 있습니다.');
      if (!response.ok) throw new Error(result.error || '저장하지 못했습니다.');
      setRecordId(result.id);
      setConfirmDeleteId(null);
      setNotice(result.message || '저장되었습니다.', true);
      const listResponse = await fetch('/api/litigation-costs');
      if (listResponse.ok) {
        setSavedCases(await listResponse.json());
        setSavedCasesError('');
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '저장 중 오류가 발생했습니다.');
    } finally {
      setIsSaving(false);
    }
  }

  function resetCase() {
    setCourt('');
    setCaseNumber('');
    setApplicationDate('');
    setParties(initialParties.map((party) => ({ ...party })));
    setStages([{ ...stage('first', '1심'), members: { a: member('1'), b: member('1') } }]);
    setActiveStageLevel('1심');
    setShowAllStages(false);
    setApplicationCosts([]);
    setRecordId(null);
    setConfirmDeleteId(null);
    setCaseRevision((revision) => revision + 1);
  }

  function startNewCase() {
    if (caseOperationPending) return;
    resetCase();
    setNotice('새 자료를 입력합니다.');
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
  const currentActiveLevel: Level = presentLevels.includes(activeStageLevel)
    ? activeStageLevel
    : presentLevels[0] || '1심';
  const firstStage = stages.find((s, index) => stageLevel(s, index) === '1심');

  function patchStage(id: string, patch: Partial<Stage>) {
    setStages((old) => old.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function updateAppealValues(s: Stage, appealValues: AppealValues) {
    const main = appealClaimValue(appealValues.main);
    const counter = appealClaimValue(appealValues.counter);
    const appellantIds = new Set([appealValues.main, appealValues.counter].filter(Boolean)
      .flatMap(claim => [...claim!.plaintiff.partyIds, ...claim!.defendant.partyIds]));
    const members = Object.fromEntries(Object.entries(s.members).map(([id, value]) => {
      const party = parties.find(candidate => candidate.id === id);
      const oppositeAppeal = party && [...appellantIds].some(otherId => {
        const other = parties.find(candidate => candidate.id === otherId);
        return other && isApplicantSideParty(other) !== isApplicantSideParty(party);
      });
      const role = appellantIds.has(id)
        ? oppositeAppeal ? '항소인 겸 피항소인' : '항소인'
        : oppositeAppeal ? '피항소인' : '';
      return [id, { ...value, role }];
    }));
    patchStage(s.id, {
      appealValues,
      members,
      appellantSelection: undefined,
      ...(main === null ? {} : { value: String(main) }),
      ...(s.counter && counter !== null ? { counterValue: String(counter) } : {}),
    });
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

  const applyMainPartyDefaults = useCallback((s: Stage, sLevel: Level, mainValueTarget: PartySide): Stage['members'] => {
    const mainPlaintiffIsApplicant = mainValueTarget === '신청인측';
    const plaintiffRole = mainPlaintiffRoleByLevel[sLevel];
    const defendantRole = mainDefendantRoleByLevel[sLevel];

    return Object.fromEntries(Object.entries(s.members).map(([id, value]) => {
      const party = parties.find((candidate) => candidate.id === id);
      const isApplicant = party ? isApplicantSideParty(party) : false;
      const isMainPlaintiff = isApplicant === mainPlaintiffIsApplicant;
      return [id, {
        ...value,
        role: isMainPlaintiff ? plaintiffRole : defendantRole,
        counterRole: '',
      }];
    }));
  }, [parties]);

  useEffect(() => {
    setStages((current) => {
      let changed = false;
      const next = current.map((s, index) => {
        const level = stageLevel(s, index);
        const target = s.mainValueTarget || (level === '1심' ? inferFirstStagePlaintiffSide(s, parties) : undefined);
        if (!target || level === '항소심' || (level !== '1심' && !s.counter)) return s;
        const members = applyMainPartyDefaults(s, level, target);
        const hasChanges = s.mainValueTarget !== target ||
          Object.entries(members).some(([id, value]) => value.role !== s.members[id]?.role);
        if (!hasChanges) return s;
        changed = true;
        return { ...s, mainValueTarget: target, members };
      });
      return changed ? next : current;
    });
  }, [applyMainPartyDefaults, parties, stages]);

  function toggleStageLevel(lv: Level, checked: boolean) {
    if (checked) {
      if (presentLevels.includes(lv)) {
        setActiveStageLevel(lv);
        return;
      }
      setNotice('');
      setStages((old) => {
        const defaultMembers = lv === '1심'
          ? Object.fromEntries(parties.map((p) => [p.id, member(partyNumber(p, parties))]))
          : {};
        const next = stage(uid(), lv);
        const rules = next.rules.filter((order) =>
          [...order.left, ...order.right].every((id) => Object.hasOwn(defaultMembers, id))
        );
        return sortStagesByLevel([...old, { ...next, members: defaultMembers, rules }]);
      });
      setActiveStageLevel(lv);
      return;
    }
    const target = stages.find((s, i) => stageLevel(s, i) === lv);
    if (!target) return;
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
    setParties((old) => [...old, party]);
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
  }
  function partyLinks(s: Stage, id: string, removableOrder?: Rule) {
    return [
      ...(s.mainValues || []).flatMap((row, i) => row.ids.includes(id) ? [`공통소가 묶음 ${i + 1}`] : []),
      ...(s.counterValues || []).flatMap((row, i) => row.ids.includes(id) ? [`반소 소가 내역 ${i + 1}`] : []),
      ...s.costs.flatMap((c, i) => c.payer === id || c.ids.includes(id) ? [`비용 ${i + 1} (${c.title || c.kind})`] : []),
      ...s.rules.flatMap((r, i) => r !== removableOrder && [...r.left, ...r.right].includes(id) ? [`부담 주문 ${i + 1}`] : []),
      ...[s.appealValues?.main, s.appealValues?.counter].flatMap((claim, i) =>
        claim && [...claim.plaintiff.partyIds, ...claim.defendant.partyIds].includes(id)
          ? [`${i ? '반소' : '본소'} 항소 범위`] : []),
      ...(s.partialCounter?.counterPlaintiffIds.includes(id) || s.partialCounter?.counterDefendantIds.includes(id) ? ['일부반소 대상'] : []),
      ...parties.flatMap((party) => {
        const m = s.members[party.id];
        return Object.hasOwn(m?.relationValues || {}, id) || Object.hasOwn(m?.counterRelationValues || {}, id)
          ? [`${label(party)}의 관계별 소가`] : [];
      }),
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

  function isApplicantCost(c: Cost): boolean {
    if (c.side) return c.side === '신청인측';
    const firstOwner = (c.shared ? c.ids[0] : c.payer) || c.payer;
    const ownerParty = parties.find((p) => p.id === firstOwner);
    return !ownerParty || isApplicantSideParty(ownerParty);
  }

  function createSideStageCost(s: Stage, sideGroup: 'applicant' | 'opponent', kind: string): Cost {
    const sidePeople = parties.filter(
      (p) =>
        s.members[p.id] && (sideGroup === 'applicant' ? isApplicantSideParty(p) : !isApplicantSideParty(p))
    );
    const assignedFeeIds = new Set(s.costs.filter(c => c.kind === '변호사보수').flatMap(c => c.shared ? c.ids : [c.payer]));
    const available = sidePeople.filter(p => kind !== '변호사보수' || !assignedFeeIds.has(p.id));
    const target = available.length === 1 ? available[0].id : '';
    return {
      id: uid(),
      side: sideGroup === 'applicant' ? '신청인측' : '피신청인측',
      payer: target,
      kind,
      paid: '',
      refund: '0',
      shared: false,
      ids: target ? [target] : [],
      method: kind === '변호사보수' || kind === '인지대' ? '안분' : '균분',
      evidence: '',
      title: '',
    };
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

  function renderSidePartySection(s: Stage, sLevel: Level, sidePeople: Party[], isAppSide: boolean) {
    const sideTitle = isAppSide ? '신청인 측 당사자' : '피신청인 측 당사자';
    const hasMainValue = !s.counter
      ? sLevel !== '1심' || s.useIndividualValues !== false
      : s.mainValueTarget
        ? (s.mainValueTarget === '신청인측') === isAppSide
        : sLevel !== '1심';
    const hasCounterValue = Boolean(s.counter && s.mainValueTarget && !hasMainValue);
    const hasClaimValue = hasMainValue || hasCounterValue;
    const claimName = hasCounterValue ? '반소 당사자별 소가 · 비용 안분용'
      : s.counter ? '본소 당사자별 소가 · 비용 안분용' : '당사자별 소가 · 비용 안분용';
    const relationKey = hasCounterValue ? 'counterValueRelation' : isAppSide ? 'applicantValueRelation' : 'opponentValueRelation';
    const currentRelation = s[relationKey] ?? (hasCounterValue ? s.counterValueMode : isAppSide ? s.applicantValueMode : s.opponentValueMode) ?? s.valueMode ?? '합산';
    const bundleKey = hasCounterValue ? 'counterValues' : 'mainValues';
    const allBundles = s[bundleKey] || [];
    const sideBundles = hasClaimValue ? allBundles.filter((row) => isApplicantBundle(row) === isAppSide) : [];
    const individualValuesEnabled = hasClaimValue && (hasCounterValue ? s.useCounterIndividualValues === true : s.useIndividualValues !== false);
    const columnLayout = sLevel !== '상고심'
      ? 'min-w-[260px] grid-cols-[minmax(100px,1fr)_minmax(130px,1.5fr)]'
      : hasClaimValue
        ? 'min-w-[400px] grid-cols-[minmax(88px,1.1fr)_94px_56px_minmax(130px,1.5fr)]'
        : 'grid-cols-[minmax(88px,1fr)_94px_56px]';
    const compactControl =
      'block w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-2 focus:outline-blue-600';

    function addCommonBundle() {
      patchStage(s.id, {
        [bundleKey]: [...allBundles, { id: uid(), side: isAppSide ? '신청인측' : '피신청인측', ids: [], amount: '' }],
      });
    }

    function patchBundle(bundleId: string, patch: Partial<RecordedValue>) {
      patchStage(s.id, { [bundleKey]: allBundles.map((r) => (r.id === bundleId ? { ...r, ...patch } : r)) });
    }

    function removeBundle(bundleId: string) {
      patchStage(s.id, { [bundleKey]: allBundles.filter((r) => r.id !== bundleId) });
    }

    const changeMember = (partyId: string, patch: Partial<Member>) => {
      patchStage(s.id, {
        members: { ...s.members, [partyId]: { ...s.members[partyId], ...patch } },
      });
    };

    return (
      <div className="min-w-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`text-sm font-bold ${isAppSide ? 'text-blue-950' : 'text-slate-900'}`}>
            {sideTitle} ({sidePeople.length}명)
          </span>
          {individualValuesEnabled && sidePeople.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1">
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

        {individualValuesEnabled && sidePeople.length > 1 && <p className="text-xs text-slate-500">
          합산·흡수·기타는 당사자별·관계별 소가와 전체 소가의 관계를 기록합니다.
        </p>}
        {sidePeople.length === 0 ? (
          <p className={small}>참여 중인 {isAppSide ? '신청인' : '피신청인'}이 없습니다.</p>
        ) : sLevel === '1심' && !hasClaimValue ? null : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-2.5 shadow-2xs">
            {/* 컴팩트 1줄 표 헤더 */}
            <div
              className={`grid items-center gap-2 border-b border-slate-100 px-1 pb-1.5 text-xs font-semibold text-slate-500 ${columnLayout}`}
            >
              <span>당사자</span>
              {sLevel === '상고심' && <span>지위</span>}
              {sLevel === '상고심' && <span>번호</span>}
              {hasClaimValue && <span>{claimName} (원)</span>}
            </div>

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
                    {sLevel === '상고심' && <select
                      aria-label={label(p) + ' 지위'}
                      className={compactControl}
                      value={m.role}
                      onChange={(e) => changeMember(p.id, { role: e.target.value })}
                    >
                      <option value="">선택</option>
                      {roleOptionsByLevel[sLevel].map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>}
                    {sLevel === '상고심' && <input
                      aria-label={label(p) + ' 번호'}
                      inputMode="numeric"
                      placeholder="번호"
                      className={compactControl}
                      value={m.number}
                      onChange={(e) => {
                        const raw = e.target.value;
                        changeMember(p.id, {
                          number: /^[\d,\s]+$/.test(raw) ? raw.replace(/[,\s]/g, '') : raw,
                        });
                      }}
                    />}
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
                    ) : hasClaimValue && (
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
                        <RelationValueInput stage={s} party={p} parties={parties} counter={hasCounterValue}
                          enabled={individualValuesEnabled} label={label} change={patch => changeMember(p.id, patch)} />
                      </div>
                    )}
                    {([
                      ['relationValues', false],
                      ['counterRelationValues', true],
                    ] as const).map(([key, counter]) =>
                      m[key] && (bundle || !hasClaimValue || counter !== hasCounterValue) && (
                        <button key={key} type="button"
                          className="col-span-full justify-self-start rounded border border-slate-300 px-2 py-1 text-xs"
                          onClick={() => changeMember(p.id, { [key]: undefined })}>
                          {label(p)} {counter && '반소 '}관계별 입력 해제
                        </button>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 공통소가 묶음 목록 (`+ 공통소가 묶기` 클릭 시 추가됨) */}
        {sideBundles.map((row, idx) => {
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

  function costEditor(c: Cost, update: (patch: Partial<Cost>) => void, remove: () => void, s?: Stage) {
    const paid = natural(c.paid),
      refund = natural(c.refund);
    const net = paid !== null && refund !== null && paid >= refund ? paid - refund : null;
    const costIsApplicant = isApplicantCost(c);
    const eligible = s
      ? parties.filter(
          (p) => s.members[p.id] && (costIsApplicant ? isApplicantSideParty(p) : !isApplicantSideParty(p))
        )
      : parties.filter(p => p.group === '신청인');
    const owners = s ? (c.shared ? c.ids : [c.payer]).filter(Boolean) : eligible.map(p => p.id);
    const normalizedMethod = c.method === '소가 비율' ? '안분' : c.method;
    const weights = owners.map((id) => {
      if (normalizedMethod === '균분') return BigInt(1);
      const party = parties.find((p) => p.id === id);
      return s && party ? allocationMemberValue(s, party) : null;
    });
    const sum = weights.reduce<bigint>((total, w) => total + (w ?? BigInt(0)), BigInt(0));
    const feeBasis = s && c.kind === '변호사보수' ? resolveFeeBasisValue(c, s) : null;
    const feeLimit = feeBasis !== null ? ordinaryFeeLimit(feeBasis) : null;
    const separateClaims = Boolean(s?.counter && needsClaimAllocation(stages, stages.findIndex(v => v.id === s.id), owners));
    const directionalAppeal = Boolean(s?.counter && (needsAppealPartAllocation(stages, stages.findIndex(v => v.id === s.id), owners) || c.appealPart || c.appealSplit));
    const costClaim = s ? inferredCostClaim(c, s, parties) : undefined;
    const showClaim = Boolean(s?.counter && (c.kind === '변호사보수' || separateClaims ||
      (s.appealValues && c.kind === '인지대') || c.claim || c.claimSplit || c.mainRuleId || c.counterRuleId));
    const candidateRules =
      s?.rules.filter(
        (r) => owners.length && owners.every((id) => r.left.includes(id) || r.right.includes(id)) &&
          (!separateClaims || costClaim === '공통' || r.claim === costClaim || r.claim === '본소와 반소')
      ) || [];
    const opponentGroups = s ? opponentAllocationGroups(c, stages, stages.findIndex(v => v.id === s.id), parties) : [];
    const showOpponentAllocation = Boolean(c.opponentMethod || opponentGroups.some(g => g.ids.length > 1 && (g.multipleRules || g.laterOrder || s?.members[g.owner]?.relationValues || s?.members[g.owner]?.counterRelationValues)));
    const automaticMethods = new Set(opponentGroups.map(g => g.method));
    const automaticOpponentMethod = automaticMethods.size === 1 ? opponentGroups[0]?.method || '' : '';
    const allowsRefund =
      c.kind !== '변호사보수' &&
      (c.kind.endsWith('송달료') || c.kind === '인지대' || c.kind === '기타 비용' || c.refund !== '0');
    const hasDeliveryDetail = !s && (c.kind.includes('송달료') || Boolean(c.deliveryDetail));

    const otherFeeTakenIds = new Set(
      s && c.kind === '변호사보수'
        ? s.costs
            .filter((other) => other.id !== c.id && other.kind === '변호사보수')
            .flatMap((other) => (other.shared ? other.ids : [other.payer]).filter(Boolean))
        : []
    );

    const targetCounts = (['신청인', '피신청인', '신청외'] as const).map(group => {
      const count = eligible.filter(p => p.group === group && owners.includes(p.id)).length;
      return count ? group + ' ' + count + '명' : '';
    }).filter(Boolean).join(' + ');

    function setCostOwners(nextIds: string[]) {
      const ids = nextIds.filter(id => !otherFeeTakenIds.has(id));
      update({
        payer: ids[0] || '', shared: ids.length > 1, ids,
      });
    }

    function toggleOwnerParty(partyId: string) {
      if (otherFeeTakenIds.has(partyId)) return;
      if (owners.includes(partyId)) {
        if (eligible.length === 1) return;
        setCostOwners(owners.filter((id) => id !== partyId));
      } else {
        setCostOwners([...owners, partyId]);
      }
    }

    return (
      <div key={c.id} className={s ? box : 'min-w-0 space-y-2 rounded-lg border border-slate-200 bg-white p-3 shadow-2xs'}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-sm font-bold text-slate-900">{c.kind}</strong>
            {eligible.length === 1 && owners.length === 1 && (
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                {s ? '부담대상' : '비용 귀속자'} · {label(eligible[0])}
              </span>
            )}
            {c.paid !== '' && (
              <span className={small}>
                {net === null ? (
                  <span className="font-medium text-amber-800">금액 확인</span>
                ) : (
                  <span>
                    {c.kind === '변호사보수' ? '입력 보수' : '실지출'} <strong className="font-semibold text-slate-900">{won(net)}</strong>
                  </span>
                )}
              </span>
            )}
          </div>
          <button className={button} onClick={remove}>
            삭제
          </button>
        </div>

        {/* 해당 측 당사자가 2인 이상일 때만 당사자 선택 칩 & 기준 : [균분] [안분] 노출 */}
        {s && (eligible.length > 1 || owners.length === 0) && (
          <div className="rounded-md bg-slate-50 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-semibold text-slate-600">{s ? '부담대상' : '비용 귀속자'}</span>
                {eligible.map((p) => {
                  const selected = owners.includes(p.id);
                  const disabled = otherFeeTakenIds.has(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={disabled}
                      aria-pressed={selected}
                      title={disabled ? '같은 심급의 다른 변호사보수 항목에 이미 선택된 당사자입니다.' : undefined}
                      onClick={() => toggleOwnerParty(p.id)}
                      className={`rounded-md border px-2.5 py-1 text-sm transition-colors ${
                        selected
                          ? costIsApplicant
                            ? 'border-blue-600 bg-blue-700 font-semibold text-white'
                            : 'border-slate-800 bg-slate-900 font-semibold text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40'
                      }`}
                    >
                      {selected ? '✓ ' : ''}
                      {label(p)}
                    </button>
                  );
                })}
                {s && (
                  <button
                    type="button"
                    onClick={() => setCostOwners(eligible.map((p) => p.id))}
                    className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                  >
                    전원 선택
                  </button>
                )}
              </div>

              {s && owners.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-600">기준 :</span>
                  {splitOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={normalizedMethod === opt}
                      onClick={() => update({ method: opt })}
                      className={`rounded border px-2.5 py-1 text-sm font-medium ${
                        normalizedMethod === opt
                          ? 'border-blue-500 bg-blue-100 text-blue-950'
                          : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {opt === '균분' ? '균분(1/n)' : '소가 비율 안분'}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {s && owners.length > 1 && <p className="mt-2 text-sm font-semibold">{targetCounts}, 총 {owners.length}명{normalizedMethod === '균분' ? '에게 균분' : normalizedMethod === '안분' ? '에게 소가 비율 안분' : ' 선택'}</p>}
            {s && owners.length > 1 && normalizedMethod === '안분' && (
              <p className="mt-2 text-xs text-slate-600">
                {owners.map((id,i) => {
                  const m = s.members[id];
                  const who = [m?.role, m?.number, label(parties.find(p=>p.id===id)!)].filter(Boolean).join(' ');
                  return who + ' · ' + (weights[i] === null ? '기준 확인 필요' : won(weights[i]!));
                }).join(' / ')}
                {weights.some((w) => w === null) &&
                  ' · 안분 대상의 공통소가를 입력하거나 해당 청구의 당사자별 소가(비용 안분용)를 선택하세요.'}
                {weights.every(w=>w !== null) && !sum && ' · 기준 소가 합계 확인 필요'}
              </p>
            )}
          </div>
        )}

        {/* 송달료 세부 구성 (기발생 + 결정정본 + 모바일단문) */}
        <div className={hasDeliveryDetail ? 'grid items-end gap-2.5 sm:grid-cols-3' : undefined}>
        {hasDeliveryDetail && (
          <div className="contents">
            <span className="col-span-full text-xs font-semibold text-blue-950">송달료 세부 금액 · 합계 자동 계산</span>
            <div className="contents">
              <Field
                numeric
                label="기발생 송달료 (원)"
                compact
                value={c.deliveryDetail?.incurred || ''}
                change={(v) => {
                  const detail = {
                    incurred: v,
                    decision: c.deliveryDetail?.decision ?? '',
                    mobile: c.deliveryDetail?.mobile || '',
                  };
                  const total = BigInt(detail.incurred || '0') + BigInt(detail.decision || '0') + BigInt(detail.mobile || '0');
                  update({ deliveryDetail: detail, paid: total > 0n ? total.toString() : '' });
                }}
              />
              <Field
                numeric
                label="결정정본 송달료 (원)"
                compact
                value={c.deliveryDetail?.decision ?? ''}
                change={(v) => {
                  const detail = {
                    incurred: c.deliveryDetail?.incurred || '',
                    decision: v,
                    mobile: c.deliveryDetail?.mobile || '',
                  };
                  const total = BigInt(detail.incurred || '0') + BigInt(detail.decision || '0') + BigInt(detail.mobile || '0');
                  update({ deliveryDetail: detail, paid: total > 0n ? total.toString() : '' });
                }}
              />
              <Field
                numeric
                label="모바일단문 (원)"
                compact
                value={c.deliveryDetail?.mobile || ''}
                change={(v) => {
                  const detail = {
                    incurred: c.deliveryDetail?.incurred || '',
                    decision: c.deliveryDetail?.decision ?? '',
                    mobile: v,
                  };
                  const total = BigInt(detail.incurred || '0') + BigInt(detail.decision || '0') + BigInt(detail.mobile || '0');
                  update({ deliveryDetail: detail, paid: total > 0n ? total.toString() : '' });
                }}
              />
            </div>
          </div>
        )}

        <div
          className={
            hasDeliveryDetail
              ? 'contents'
              : c.kind === '변호사보수'
              ? 'grid gap-2.5'
              : c.kind === '기타 비용'
                ? 'grid gap-2.5 sm:grid-cols-3'
                : 'grid gap-2.5 sm:grid-cols-2'
          }
        >
          {c.kind === '기타 비용' && (
            <Field compact={!s} label="비용명" value={c.title} change={(title) => update({ title })} />
          )}
          {!hasDeliveryDetail && <Field
            numeric
            label={c.kind === '변호사보수' ? '변호사보수액 (원)' : '납부액 (원)'}
            compact={!s}
            value={c.paid}
            change={(paid) => update({ paid })}
          />}
          {allowsRefund && !hasDeliveryDetail && (
            <Field
              numeric
              label="환급액 (원)"
              compact={!s}
              value={c.refund}
              change={(refund) => update({ refund })}
            />
          )}
        </div>
        </div>

        {showClaim && (
          <div className="space-y-2 rounded-md border border-blue-100 bg-blue-50/40 p-3">
            <Pick
              label={c.kind === '변호사보수' ? '보수 대리 범위' : '비용 발생 범위'}
              value={costClaim || ''}
              options={['본소', '반소', '공통']}
              names={{ 공통: '본소·반소 공통' }}
              change={(value) => update({
                claim: (value || undefined) as CostClaim | undefined,
                claimSplit: undefined, appealPart: undefined, appealSplit: undefined,
                ruleId: undefined, mainRuleId: undefined, counterRuleId: undefined,
              })}
            />
            {c.kind === '인지대' && !c.claim && costClaim && (
              <p className="text-xs text-slate-600">제기한 측의 지위·소가 대상에 따라 {costClaim} 비용으로 연결했습니다. 다른 청구의 비용이면 변경하세요.</p>
            )}
            {!separateClaims && (c.claimSplit || c.mainRuleId || c.counterRuleId) && (
              <button type="button" className={button} onClick={() => update({ claimSplit: undefined, mainRuleId: undefined, counterRuleId: undefined })}>청구별 배분 설정 해제</button>
            )}
            {separateClaims && costClaim === '공통' && (
              <>
                <Pick
                  label="공통비용의 본소·반소 배분 기준"
                  value={c.claimSplit || (c.kind === '변호사보수' ? '소가 비율' : '균분')}
                  options={['소가 비율', '균분']}
                  change={(value) => update({ claimSplit: (value || undefined) as ClaimSplit | undefined })}
                />
                <p className="text-xs text-slate-600">본소·반소별 부담 주문을 적용하기 위한 구분입니다. 당사자 사이의 균분·안분과는 별도로 계산합니다.</p>
                {c.ruleId && <button type="button" className={button} onClick={() => update({ ruleId: undefined })}>기존 전액 부담 관계 해제</button>}
                {(['본소', '반소'] as const).map(claim => {
                  const key = claim === '본소' ? 'mainRuleId' : 'counterRuleId';
                  const candidates = candidateRules.filter(r => r.claim === claim || r.claim === '본소와 반소');
                  if (claim === '반소' && directionalAppeal) return null;
                  if (candidates.length <= 1 && !c[key]) return null;
                  return (
                    <label key={claim} className="block text-sm font-medium text-slate-800">
                      {claim} 부분의 부담 관계
                      <select className={input} value={c[key] || ''} onChange={e => update({ [key]: e.target.value || undefined, ruleId: undefined })}>
                        <option value="">해당 청구의 상대방별로 자동 적용</option>
                        {candidates.map(r => <option key={r.id} value={r.id}>관계 {s!.rules.indexOf(r) + 1}만 적용 · {r.right.concat(r.left).map(id => label(parties.find(p => p.id === id)!)).join(', ')}</option>)}
                      </select>
                    </label>
                  );
                })}
              </>
            )}
          </div>
        )}

        {s && directionalAppeal && (costClaim === '반소' || costClaim === '공통') && (
          <div className="space-y-2 rounded-md border border-blue-200 bg-blue-50/40 p-3">
            <Pick label="반소 비용 적용 불복 부분" value={c.appealPart || '공통'}
              options={['공통', '원고', '피고']}
              names={{ 공통: '반소 양측 불복분 공통', 원고: '반소 원고 불복분', 피고: '반소 피고 불복분' }}
              change={value => update({ appealPart: value === '공통' ? undefined : value as Cost['appealPart'], ruleId: undefined, counterRuleId: undefined })} />
            {(!c.appealPart || c.appealPart === '공통') && <Pick label="반소 공통비용의 불복 부분별 배분 기준"
              value={c.appealSplit || ''} options={['소가 비율', '균분']}
              change={value => update({ appealSplit: (value || undefined) as ClaimSplit | undefined })} />}
            <p className="text-xs text-slate-600">반소 원고·피고 불복 부분에 다른 부담 주문을 적용할 때 사용합니다. 변호사보수의 한도도 선택한 대리 범위의 소가로 계산합니다.</p>
            {(c.appealPart || c.appealSplit) && <button className={button} type="button"
              onClick={() => update({ appealPart: undefined, appealSplit: undefined })}>불복 부분별 비용 설정 해제</button>}
          </div>
        )}

        {s && c.kind === '변호사보수' && (
          <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
            <p className="text-sm font-semibold text-blue-950">소가 기준 보수 한도 계산</p>
            <p className="text-xs leading-relaxed text-slate-600">변호사보수의 소송비용 산입에 관한 규칙 별표 기준</p>
            {feeBasis !== null && feeLimit !== null ? (
              <div className="space-y-2 text-sm text-slate-800">
                <p className="break-words">
                  적용 소가 <strong className="tabular-nums">{won(feeBasis)}</strong>
                  <span className="ml-1 text-xs text-slate-600">
                    ({!s.counter ? '본소' : (c.claim || '공통') === '공통' ? `본소·반소 ${s.counterFeeMode}` : c.claim})
                  </span>
                </p>
                <p className="break-words text-xs leading-relaxed tabular-nums">
                  한도 계산식: {ordinaryFeeFormula(feeBasis)} = <strong>{won(feeLimit)}</strong>
                </p>
                {feeBasis <= BigInt(3000000) && <p className="text-xs text-slate-600">소가 300만원 이하 구간의 보수 한도는 30만원입니다.</p>}
                <div className="border-t border-blue-200 pt-2">
                  {net !== null ? (
                    <>
                      <p className="break-words text-xs leading-relaxed">입력 보수 {won(net)}와 규칙상 한도 {won(feeLimit)} 중 작은 금액 적용</p>
                      <p className="mt-1 font-semibold text-blue-950">소송비용 산입액 <span className="tabular-nums">{won(feeLimit < net ? feeLimit : net)}</span></p>
                    </>
                  ) : (
                    <p className="text-xs text-slate-600">변호사보수액을 입력하면 한도와 비교한 소송비용 산입액을 표시합니다.</p>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-slate-600">
                {!s.counter || c.claim === '본소'
                  ? '해당 심급의 본소 소가를 확인하세요.'
                  : c.claim === '반소'
                    ? '반소 전체 소가를 확인하세요.'
                    : '본소·반소 전체 소가와 합산·흡수 선택을 확인하세요.'}
                {' '}입력을 완료하면 보수 한도 계산식을 표시합니다.
              </p>
            )}
          </div>
        )}

        {s && !(separateClaims && costClaim === '공통') &&
          !(directionalAppeal && (costClaim === '반소' || costClaim === '공통')) &&
          (candidateRules.length > 1 || c.ruleId) && (
          <label className="block text-sm font-medium text-slate-800">
            비용의 부담 관계 적용
            <select
              className={input}
              value={c.ruleId || ''}
              onChange={(e) => update({ ruleId: e.target.value })}
            >
              <option value="">해당 상대방별로 자동 적용</option>
              {candidateRules.map((r) => (
                <option key={r.id} value={r.id}>
                  관계 {s.rules.indexOf(r) + 1}만 적용 ·{' '}
                  {r.left.map((id) => label(parties.find((p) => p.id === id)!)).join(', ')} /{' '}
                  {r.right.map((id) => label(parties.find((p) => p.id === id)!)).join(', ')}
                </option>
              ))}
            </select>
          </label>
        )}
        {s && showOpponentAllocation && (
          <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
            <Pick
              label="상대방 전체 비용 배분 기준"
              value={c.opponentMethod || automaticOpponentMethod}
              options={['균분', '안분']}
              names={{ 균분: '균분 — 전체 상대방 수 기준', 안분: '안분 — 관계별 소가 또는 상대방 소가 비율' }}
              change={value => update({ opponentMethod: (value || undefined) as Cost['opponentMethod'] })}
            />
            {opponentGroups.map((g, i) => (
              <p key={i} className="text-xs text-slate-700">
                {label(parties.find(p => p.id === g.owner)!)}의 {g.claim ? g.claim + ' ' : ''}비용 →{' '}
                {g.ids.map(id => label(parties.find(p => p.id === id)!)).join(', ')} · 전체 {g.ids.length}명
              </p>
            ))}
            <p className="text-xs text-slate-600">자기 측 비용 귀속 후 상대방 부담비율을 적용하고, 선택한 기준으로 전체 상대방에게 배분합니다. 중간 절사 없이 계산하며 최종 지급액에서만 1원 미만을 버립니다. 상소에 참여하지 않은 상대방의 몫도 원래 심급의 분모에 유지합니다.</p>
          </div>
        )}
        {!s && <div className="space-y-2 rounded-md border border-blue-200 bg-blue-50/40 p-3">
          <label className="inline-flex items-center gap-2 text-sm font-semibold text-blue-950">
            <input type="checkbox" checked={Boolean(c.application?.useManualAllocation)}
              onChange={e => update({ application: { opponentIds: c.application?.opponentIds || parties.filter(p => p.group === '피신청인').map(p => p.id),
                ...c.application, useManualAllocation: e.currentTarget.checked } })} />
            신청비용 부담률 직접 입력
          </label>
          {c.application?.useManualAllocation && <ApplicationCostAllocation manualOnly
            cost={{ ...c, payer: owners[0] || '', ids: owners, shared: owners.length > 1 }}
            parties={parties} label={label} update={update} />}
          {!c.application?.useManualAllocation && <p className="text-xs text-slate-600">판결 주문에서 부담률을 자동 적용합니다. 본소·반소 불복 부분별 주문이 서로 다르면 직접 입력을 선택하세요.</p>}
        </div>}
      </div>
    );
  }
  return (
    <div className="space-y-3.5">
      {/* 상단 고정 네비게이션 바 */}
      <div className="sticky top-16 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2.5 shadow-xs backdrop-blur">
        <nav aria-label="사건 입력 목차" className="flex flex-wrap gap-2">
          <a
            href="#cost-parties"
            className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50"
            onClick={() => {
              const target = document.getElementById('cost-parties');
              if (target instanceof HTMLDetailsElement) target.open = true;
            }}
          >
            사건·당사자
          </a>
          {stages.map((s, i) => {
            const lv = stageLevel(s, i);
            return (
              <a
                key={s.id}
                href={'#cost-stage-' + s.id}
                className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
                  !showAllStages && currentActiveLevel === lv
                    ? 'border-blue-400 bg-blue-50 text-blue-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50'
                }`}
                onClick={() => {
                  setActiveStageLevel(lv);
                  requestAnimationFrame(() => {
                    const target = document.getElementById('cost-stage-' + s.id);
                    if (target instanceof HTMLDetailsElement) target.open = true;
                  });
                }}
              >
                {lv}
              </a>
            );
          })}
          {[
            ['cost-application', '신청 비용'],
            ['cost-review', '검산'],
          ].map(([id, title]) => (
            <a
              key={id}
              href={'#' + id}
              className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50"
              onClick={() => {
                const target = document.getElementById(id);
                if (target instanceof HTMLDetailsElement) target.open = true;
              }}
            >
              {title}
            </a>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={button}
            disabled={caseOperationPending}
            onClick={() => {
              setSavedSearchQuery('');
              setConfirmDeleteId(null);
              setSavedModalOpen(true);
            }}
          >
            저장 자료 불러오기{savedCases.length > 0 ? ` (${savedCases.length})` : ''}
          </button>
          <button type="button" className={button} disabled={caseOperationPending} onClick={startNewCase}>새 자료</button>
          <button type="button" className={button} disabled={caseOperationPending} onClick={() => void saveCurrentCase()}>
            {isSaving ? '저장 중...' : recordId ? '수정 저장' : '저장'}
          </button>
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
      </div>

      {/* 저장 자료 불러오기 & 삭제 모달 */}
      {savedModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onKeyDown={(e) => {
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
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-base font-bold text-slate-900">저장 자료 불러오기</h3>
                <p className="text-xs text-slate-500">사건번호·법원명으로 검색해 불러오거나 불필요한 자료를 삭제할 수 있습니다.</p>
              </div>
              <button
                type="button"
                aria-label="저장 자료 모달 닫기"
                onClick={() => {
                  setSavedModalOpen(false);
                  setConfirmDeleteId(null);
                }}
                className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
              >
                ✕
              </button>
            </div>

            <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3">
              <input
                type="search"
                aria-label="저장 자료 검색"
                placeholder="사건번호, 법원명, 제목으로 검색..."
                value={savedSearchQuery}
                disabled={isLoadingSavedCases || Boolean(savedCasesError)}
                onChange={(e) => setSavedSearchQuery(e.target.value)}
                className="block h-10 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-2 focus:outline-blue-600"
              />
            </div>

            <div className="flex-1 overflow-y-auto p-4" aria-busy={isLoadingSavedCases}>
              {(() => {
                if (isLoadingSavedCases) {
                  return (
                    <p role="status" className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-8 text-sm text-slate-600">
                      <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-blue-600 motion-reduce:animate-none" />
                      저장 자료를 불러오는 중입니다.
                    </p>
                  );
                }
                if (savedCasesError) {
                  return (
                    <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-8 text-center text-sm text-red-700">
                      {savedCasesError}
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

                if (savedCases.length === 0) {
                  return (
                    <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-600">
                      저장된 소송비용액확정 자료가 없습니다.
                    </p>
                  );
                }
                if (filtered.length === 0) {
                  return (
                    <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-600">
                      &lsquo;{savedSearchQuery}&rsquo; 검색 결과가 없습니다.
                    </p>
                  );
                }

                return (
                  <div className="space-y-2">
                    {filtered.map((item) => {
                      const isCurrent = recordId === item.id;
                      const isConfirming = confirmDeleteId === item.id;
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
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3.5 transition-colors ${
                            isCurrent
                              ? 'border-blue-300 bg-blue-50/40'
                              : 'border-slate-200 bg-white hover:bg-slate-50/80'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="truncate text-sm font-bold text-slate-900">
                                {item.case_number || item.title || '소송비용액확정'}
                              </strong>
                              {item.case_number && item.title && item.title !== item.case_number && (
                                <span className="truncate text-xs text-slate-600">{item.title}</span>
                              )}
                              {isCurrent && (
                                <span className="rounded bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-900">
                                  현재 열림
                                </span>
                              )}
                            </div>
                            {subInfo && <p className="mt-0.5 text-xs text-slate-500">{subInfo}</p>}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  disabled={caseOperationPending}
                                  onClick={() => void deleteSavedCase(item.id)}
                                  className="rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40"
                                >
                                  {deletingId === item.id ? '삭제 중...' : '삭제 확인'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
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
                                  className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-blue-700 disabled:opacity-40"
                                >
                                  불러오기
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  className="rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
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

            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-500">
              <span>{isLoadingSavedCases ? '저장 자료 조회 중...' : savedCasesError ? '목록 조회 실패' : `총 ${savedCases.length}건 저장됨`}</span>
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
      )}

      {/* 1. 사건·당사자 (좌측: 신청인 / 우측: 피신청인 분리) */}
      <Section id="cost-parties" title="사건·당사자" open>
        <div className={grid}>
          <Field label="신청 법원" value={court} change={setCourt} />
          <Field label="신청사건번호" value={caseNumber} change={setCaseNumber} />
          <label className="block text-sm font-medium text-slate-800">
            신청일
            <input
              className={input}
              type="date"
              value={applicationDate}
              onChange={(e) => setApplicationDate(e.target.value)}
            />
          </label>
        </div>

        <div className="grid gap-3 border-t border-slate-100 pt-3.5 md:grid-cols-2">
          {/* 좌측: 신청인 (및 신청인측 신청외) */}
          <div className="min-w-0 space-y-2.5 rounded-lg border border-blue-200 bg-blue-50/30 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-blue-950">신청인 측</span>
              <div className="flex flex-wrap gap-1.5">
                <button className={button} onClick={() => addParty('신청인', '신청인측')}>
                  + 신청인 추가
                </button>
                <button className={button} onClick={() => addParty('신청외', '신청인측')}>
                  + 신청외 추가
                </button>
              </div>
            </div>
            {parties
              .filter((p) => isApplicantSideParty(p))
              .map((p) => (
                <div className="flex items-end gap-2" key={p.id}>
                  <div className="min-w-0 flex-1">
                    <Field
                      label={label({ ...p, name: '' }) + ' 이름'}
                      value={p.name}
                      change={(name) =>
                        setParties((old) => old.map((q) => (q.id === p.id ? { ...q, name } : q)))
                      }
                    />
                  </div>
                  {firstStage?.members[p.id] && (
                    <label className="w-20 shrink-0 text-xs font-medium text-slate-700">
                      1심 번호
                      <input
                        className={input}
                        aria-label={label(p) + ' 1심 번호'}
                        inputMode="numeric"
                        value={firstStage.members[p.id].number}
                        onChange={(e) => changeFirstStageNumber(p.id, e.target.value.replace(/[^\d]/g, ''))}
                      />
                    </label>
                  )}
                  {(p.group === '신청외' || parties.filter((q) => q.group === '신청인').length > 1) && (
                    <button className={button} aria-label={label(p) + ' 삭제'} onClick={() => dropParty(p)}>
                      삭제
                    </button>
                  )}
                </div>
              ))}
          </div>

          {/* 우측: 피신청인 (및 피신청인측 신청외) */}
          <div className="min-w-0 space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900">피신청인 측</span>
              <div className="flex flex-wrap gap-1.5">
                <button className={button} onClick={() => addParty('피신청인', '피신청인측')}>
                  + 피신청인 추가
                </button>
                <button className={button} onClick={() => addParty('신청외', '피신청인측')}>
                  + 신청외 추가
                </button>
              </div>
            </div>
            {parties
              .filter((p) => !isApplicantSideParty(p))
              .map((p) => (
                <div className="flex items-end gap-2" key={p.id}>
                  <div className="min-w-0 flex-1">
                    <Field
                      label={label({ ...p, name: '' }) + ' 이름'}
                      value={p.name}
                      change={(name) =>
                        setParties((old) => old.map((q) => (q.id === p.id ? { ...q, name } : q)))
                      }
                    />
                  </div>
                  {firstStage?.members[p.id] && (
                    <label className="w-20 shrink-0 text-xs font-medium text-slate-700">
                      1심 번호
                      <input
                        className={input}
                        aria-label={label(p) + ' 1심 번호'}
                        inputMode="numeric"
                        value={firstStage.members[p.id].number}
                        onChange={(e) => changeFirstStageNumber(p.id, e.target.value.replace(/[^\d]/g, ''))}
                      />
                    </label>
                  )}
                  {(p.group === '신청외' || parties.filter((q) => q.group === '피신청인').length > 1) && (
                    <button className={button} aria-label={label(p) + ' 삭제'} onClick={() => dropParty(p)}>
                      삭제
                    </button>
                  )}
                </div>
              ))}
          </div>
        </div>

        {(parties.length > 2 || stages.length > 1) && (
          <details className="rounded-lg border border-slate-200 bg-slate-50/40 px-3.5 py-2.5">
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">
              심급별 당사자 대조표 보기 ({parties.length}명 · {stages.length}개 심급)
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="p-2">확정신청 당사자</th>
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
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/40 px-4 py-3">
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
        {stages.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-slate-600">화면 표시:</span>
            {stages.map((s, i) => {
              const lv = stageLevel(s, i);
              const isSelected = !showAllStages && currentActiveLevel === lv;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setShowAllStages(false);
                    setActiveStageLevel(lv);
                  }}
                  className={`rounded-md border px-3 py-1.5 text-sm font-semibold ${
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {lv}만 보기
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShowAllStages((v) => !v)}
              className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
                showAllStages
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              {showAllStages ? '심급 탭으로 접기' : '전 심급 한눈에 펼치기'}
            </button>
          </div>
        )}
      </div>

      {stages.length === 0 && (
        <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">
          위 ‘포함할 본안 심급’에서 입력할 심급(1심 · 항소심 · 상고심)을 하나 이상 체크하세요.
        </p>
      )}

      {/* 3. 선택된 심급 카드 */}
      {stages.map((s, index) => {
        const sLevel = stageLevel(s, index);
        const isVisible = showAllStages || stages.length === 1 || currentActiveLevel === sLevel;
        if (!isVisible) return null;

        const hasDetailedAppeal = Boolean(s.appealValues && [s.appealValues.main, s.appealValues.counter]
          .some(claim => claim && (claim.plaintiff.partyIds.length || claim.defendant.partyIds.length)));
        const displayedValue = s.appealValues
          ? hasDetailedAppeal ? stageEffectiveValue(s)?.toString() || '' : '' : s.value;
        const useCalculatedCounterValue = s.useCounterIndividualValues === true;
        const displayedCounterValue = s.appealValues
          ? hasDetailedAppeal ? counterEffectiveValue(s)?.toString() || '' : '' : s.counterValue;
        const canEditMainIndividualValues = !s.counter || sLevel !== '1심' || Boolean(s.mainValueTarget);
        const counterTarget = s.mainValueTarget === '신청인측' ? '피신청인측' : '신청인측';
        const people = parties.filter((p) => s.members[p.id]);
        const applicantPeople = people.filter((p) => isApplicantSideParty(p));
        const opponentPeople = people.filter((p) => !isApplicantSideParty(p));
        const counterPlaintiffCandidates = s.mainValueTarget
          ? people.filter(p => isApplicantSideParty(p) !== (s.mainValueTarget === '신청인측')) : [];
        const counterDefendantCandidates = s.mainValueTarget
          ? people.filter(p => isApplicantSideParty(p) === (s.mainValueTarget === '신청인측')) : [];
        const applicantCosts = s.costs.filter((c) => isApplicantCost(c));
        const opponentCosts = s.costs.filter((c) => !isApplicantCost(c));
        const appellantSelection = s.appellantSelection ||
          (sLevel === '항소심' ? inferAppellantSelection(s, parties) : undefined);
        const hasAppealRoleExceptions = sLevel === '항소심' && people.some((p) =>
          s.members[p.id].role && (!appellantSelection || s.members[p.id].role !== appealRole(p, appellantSelection))
        );
        const showParticipantChecks = sLevel !== '1심' || stages.length > 1 || parties.length > 2;
        const assignedFeePartyIds = new Set(
          s.costs
            .filter((c) => c.kind === '변호사보수')
            .flatMap((c) => (c.shared ? c.ids : [c.payer]).filter(Boolean))
        );
        const allApplicantsFeeAssigned =
          applicantPeople.length > 0 && applicantPeople.every((p) => assignedFeePartyIds.has(p.id));
        const allOpponentsFeeAssigned =
          opponentPeople.length > 0 && opponentPeople.every((p) => assignedFeePartyIds.has(p.id));

        const changeMainPlaintiffSide = (target: string) => {
          if (target === '신청인측' || target === '피신청인측') {
            patchStage(s.id, {
              mainValueTarget: target,
              members: sLevel === '항소심'
                ? Object.fromEntries(Object.entries(s.members).map(([id, value]) => [id, { ...value, counterRole: '', ...(s.appealValues && s.mainValueTarget !== target ? { role: '' } : {}) }]))
                : applyMainPartyDefaults(s, sLevel, target),
              partialCounter: s.partialCounter && s.mainValueTarget !== target
                ? { counterPlaintiffIds: [], counterDefendantIds: [] } : s.partialCounter,
              ...(s.appealValues && s.mainValueTarget !== target ? {
                appealValues: { main: blankAppealClaim(), ...(s.counter ? { counter: blankAppealClaim() } : {}) },
              } : {}),
            });
          } else {
            patchStage(s.id, {
              mainValueTarget: undefined,
              ...(s.counter ? { useIndividualValues: false, useCounterIndividualValues: false } : {}),
              members: Object.fromEntries(Object.entries(s.members).map(([id, value]) =>
                [id, { ...value, ...(sLevel === '1심' || s.appealValues ? { role: '' } : {}), counterRole: '' }])),
              partialCounter: s.partialCounter ? { counterPlaintiffIds: [], counterDefendantIds: [] } : undefined,
              ...(s.appealValues ? { appealValues: { main: blankAppealClaim(), ...(s.counter ? { counter: blankAppealClaim() } : {}) } } : {}),
            });
          }
        };

        return (
          <Section id={'cost-stage-' + s.id} key={s.id} title={sLevel + ' · 참여자와 비용'} open>
            {sLevel !== '1심' && !people.length && (
              <p className={small}>{sLevel} 판결문에 기재된 참여 당사자를 선택하세요.</p>
            )}
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[200px] flex-1 sm:max-w-xs">
                <Field
                  label={sLevel + ' 사건번호'}
                  value={s.number}
                  change={(number) => patchStage(s.id, { number })}
                />
              </div>
              {(s.counter || s.appealValues) && sLevel !== '1심' && (
                <div className="min-w-[180px] flex-1 sm:max-w-xs">
                  <Pick
                    label="본소 원고 측"
                    value={s.mainValueTarget || ''}
                    options={['신청인측', '피신청인측']}
                    names={valueTargetLabels}
                    change={changeMainPlaintiffSide}
                  />
                </div>
              )}
              <div className="min-w-[220px] flex-1 sm:max-w-xs">
                <Field
                  claimValue
                  label={s.appealValues && s.counter ? '본소 항소심 소가 (원)' : s.counter ? '본소 전체 소가 (원)' : sLevel + ' 소가 (원)'}
                  value={displayedValue}
                  change={s.appealValues ? undefined : (value) => patchStage(s.id, { value })}
                />
              </div>
              {sLevel === '항소심' && !s.appealValues && (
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
              <label className={`${stageCheckbox} border-slate-300 bg-white text-slate-700 has-disabled:cursor-not-allowed has-disabled:text-slate-500`}>
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-blue-700"
                  checked={s.useIndividualValues !== false}
                  disabled={!canEditMainIndividualValues}
                  onChange={(e) => patchStage(s.id, { useIndividualValues: e.currentTarget.checked })}
                />
                당사자별 소가 · 비용 안분용
              </label>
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
                      (s.appealValues?.counter || s.rules.some((r) => r.claim) ||
                        s.partialCounter ||
                        s.counterValue ||
                        s.counterValues?.length ||
                        s.counterNumber ||
                        people.some((p) => s.members[p.id].counterValue) ||
                        s.costs.some(c => c.claim || c.claimSplit || c.mainRuleId || c.counterRuleId))
                    ) {
                      setNotice('청구별 항소 범위·일부반소 선택·반소 사건번호·소가·부담 관계·비용 구분 입력을 먼저 비운 뒤 반소 선택을 해제하세요.');
                      return;
                    }
                    setNotice('');
                    patchStage(s.id, checked
                      ? {
                          counter: '반소', counterFeeMode: '합산', useCounterIndividualValues: false,
                          ...(sLevel !== '1심' && !s.appealValues ? { mainValueTarget: undefined } : {}),
                          ...(s.appealValues ? { appealValues: { ...s.appealValues, counter: blankAppealClaim() } } : {}),
                        }
                      : {
                          counter: '', partialCounter: undefined, useCounterIndividualValues: false, counterFeeMode: undefined,
                          members: Object.fromEntries(Object.entries(s.members).map(([id, value]) => [id, { ...value, counterRole: '' }])),
                        });
                  }}
                />
                반소
              </label>
            </div>
            {sLevel === '항소심' && s.appealValues && <p className="text-xs text-slate-600">
              당사자별 소가는 여러 당사자 사이의 비용 안분에 사용합니다. 청구별 불복금액과 항소심 소가에는 더하지 않습니다.
            </p>}
            {sLevel === '항소심' && <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
              <label className="inline-flex items-center gap-2 text-sm font-semibold text-blue-950">
                <input type="checkbox" className="h-4 w-4 accent-blue-700" checked={Boolean(s.appealValues)}
                  onChange={e => {
                    if (e.currentTarget.checked) {
                      patchStage(s.id, {
                        mainValueTarget: s.mainValueTarget || firstStage?.mainValueTarget ||
                          (firstStage ? inferFirstStagePlaintiffSide(firstStage, parties) : undefined),
                        appealManualValues: { value: s.value, counterValue: s.counterValue },
                        appealValues: { main: blankAppealClaim(), ...(s.counter ? { counter: blankAppealClaim() } : {}) },
                      });
                    } else {
                      if (s.rules.some(rule => rule.appealPart)) {
                        setNotice('반소 불복 부분별 부담 주문을 먼저 정리하세요.');
                        return;
                      }
                      patchStage(s.id, { appealValues: undefined, appealManualValues: undefined,
                        value: s.appealManualValues?.value ?? s.value,
                        counterValue: s.appealManualValues?.counterValue ?? s.counterValue,
                        costs: s.costs.map(cost => ({ ...cost, appealPart: undefined, appealSplit: undefined })) });
                    }
                  }} />
                청구별 불복금액으로 항소심 소가 산정
              </label>
              {s.appealValues && <>
                <p className="text-xs text-slate-700">먼저 항소인을 선택하고 불복 금액을 입력하세요. 선택한 불복분의 합계가 해당 청구의 항소심 소가로 계산됩니다.</p>
                {s.mainValueTarget && <p className="text-xs font-medium text-blue-950">
                  본소 원고: {valueTargetLabels[s.mainValueTarget]} · 반소 원고: {valueTargetLabels[counterTarget]}
                </p>}
                {!s.mainValueTarget && <p role="alert" className="text-xs text-red-700">본소 원고 측을 먼저 선택하세요.</p>}
                <div className="grid gap-3 xl:grid-cols-2">
                {(['본소', ...(s.counter ? ['반소'] : [])] as const).map(claimName => {
                  const key = claimName === '본소' ? 'main' : 'counter';
                  const claim = s.appealValues![key];
                  if (!claim) return null;
                  const plaintiffIsApplicant = claimName === '본소'
                    ? s.mainValueTarget === '신청인측' : s.mainValueTarget === '피신청인측';
                  const total = appealClaimValue(claim);
                  const hasClaimAppellant = Boolean(claim.plaintiff.partyIds.length || claim.defendant.partyIds.length);
                  return <fieldset key={claimName} className="space-y-3 rounded-md border border-blue-200 bg-white p-3">
                    <legend className="px-1 text-sm font-bold text-slate-900">{claimName} 항소 범위</legend>
                    {(['원고', '피고'] as const).map(role => {
                      const partKey = role === '원고' ? 'plaintiff' : 'defendant';
                      const part = claim[partKey];
                      const roleIsApplicant = role === '원고' ? plaintiffIsApplicant : !plaintiffIsApplicant;
                      const choices = s.mainValueTarget ? people.filter(p => isApplicantSideParty(p) === roleIsApplicant) : [];
                      const changePart = (patch: Partial<typeof part>) => updateAppealValues(s, {
                        ...s.appealValues!, [key]: { ...claim, [partKey]: { ...part, ...patch } },
                      });
                      return <div key={role} className="grid gap-2 border-t border-slate-100 pt-2 sm:grid-cols-[minmax(0,1fr)_220px]">
                        <Checks title={`${claimName} ${role} 항소인`} choices={choices.map(p => ({ id: p.id, label: label(p) }))}
                          selected={part.partyIds} change={partyIds => changePart({ partyIds, ...(!partyIds.length ? { amount: '' } : {}) })} />
                        <Field claimValue label={`${claimName} ${role} 불복금액 (원)`} value={part.amount}
                          change={amount => changePart({ amount })} disabled={!part.partyIds.length} />
                        {!!part.partyIds.length && !part.amount && <p className="text-xs text-amber-800 sm:col-start-2">불복 금액을 입력하세요.</p>}
                      </div>;
                    })}
                    <p className="text-sm font-semibold text-blue-950" role="status">{claimName} 항소심 소가: {
                      !hasClaimAppellant ? hasDetailedAppeal ? '항소 없음 · 0원' : '항소인 선택 전'
                        : total === null ? '불복 금액 확인 필요' : won(total)}
                    </p>
                  </fieldset>;
                })}
                </div>
                {appealValueIssues(s, parties).map(issue => <p key={issue} role="alert" className="text-xs text-red-700">{issue}</p>)}
              </>}
            </div>}
            {!s.counter && !s.appealValues && (
              <p className="text-xs text-slate-600">전체 소가는 직접 입력하며 당사자별 소가와 별도로 유지합니다. 양측 변호사보수 한도는 심급 전체 소가로 계산합니다. 당사자별 소가는 비용 안분에 사용하고, 합산·흡수·기타는 전체 소가와의 관계만 기록합니다.</p>
            )}
            {s.counter && (
              <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
                <p className="text-sm text-slate-800" aria-live="polite">
                  <span className="font-semibold">반소 원고 측</span>{' '}
                  {s.mainValueTarget ? valueTargetLabels[counterTarget] : '본소 원고 측을 선택하세요.'}
                </p>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-[200px] flex-1 sm:max-w-xs">
                    <Field
                      label="반소 사건번호"
                      value={s.counterNumber || ''}
                      change={(counterNumber) => patchStage(s.id, { counterNumber })}
                    />
                  </div>
                  <div className="min-w-[220px] flex-1 sm:max-w-xs">
                    <Field
                      claimValue
                      label={s.appealValues ? '반소 항소심 소가 (원)' : '반소 전체 소가 (원)'}
                      value={displayedCounterValue}
                      change={s.appealValues ? undefined : (counterValue) => patchStage(s.id, { counterValue })}
                    />
                  </div>
                  <label className={`${stageCheckbox} border-slate-300 bg-white text-slate-700 has-disabled:cursor-not-allowed has-disabled:text-slate-500`}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-blue-700"
                      checked={useCalculatedCounterValue}
                      disabled={!s.mainValueTarget}
                      onChange={(e) => patchStage(s.id, { useCounterIndividualValues: e.currentTarget.checked })}
                    />
                    반소 당사자별 소가 · 비용 안분용
                  </label>
                  {(people.length > 2 || s.partialCounter) && (
                    <label className={`${stageCheckbox} border-slate-300 bg-white text-slate-700`}>
                      <input type="checkbox" className="h-4 w-4 accent-blue-700" checked={Boolean(s.partialCounter)}
                        onChange={(e) => patchStage(s.id, { partialCounter: e.currentTarget.checked
                          ? { counterPlaintiffIds: [], counterDefendantIds: [] } : undefined })} />
                      일부반소
                    </label>
                  )}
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
                    {(!s.partialCounter.counterPlaintiffIds.length || !s.partialCounter.counterDefendantIds.length) &&
                      <p className="text-xs text-amber-800">반소원고와 반소피고를 각각 한 명 이상 선택하세요.</p>}
                    {s.partialCounter.counterPlaintiffIds.length + s.partialCounter.counterDefendantIds.length === people.length &&
                      <p className="text-xs text-amber-800">모든 당사자가 반소에 참여한다면 일부반소 체크를 해제하세요.</p>}
                  </> : <p className="text-xs text-amber-800">먼저 본소 원고 측을 선택하세요.</p>}
                  <p className="text-xs text-slate-600">당사자 선택은 저장됩니다. 일부반소 상환액 계산과 PDF 인쇄는 계산 로직 연결 후 사용할 수 있습니다.</p>
                </div>}
                <fieldset className="min-w-0 space-y-3 rounded-lg border border-blue-200 bg-white p-3.5">
                  <legend className="px-1 text-sm font-semibold text-slate-900">보수 산정 시 본소·반소 소가 적용</legend>
                  <p className="text-xs text-slate-600">본소·반소를 함께 대리한 양측 보수에 적용합니다. 대리 범위가 다르면 각 보수 항목에서 지정하세요.</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(['합산', '흡수'] as const).map((mode) => (
                      <label
                        key={mode}
                        className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue-600 ${
                          s.counterFeeMode === mode
                            ? 'border-blue-600 bg-blue-50 text-blue-950'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`counter-fee-mode-${s.id}`}
                          value={mode}
                          checked={s.counterFeeMode === mode}
                          onChange={() => patchStage(s.id, { counterFeeMode: mode })}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-blue-700"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold">{mode}</span>
                          <span className="mt-0.5 block text-xs">{mode === '합산' ? '본소 소가 + 반소 소가' : '본소·반소 중 큰 소가'}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800" role="status" aria-live="polite" aria-atomic="true">
                    {(() => {
                      if (s.appealValues && appealValueIssues(s, parties).length)
                        return <p className="text-slate-600">청구별 항소 범위와 불복 금액을 완료하면 보수 한도를 계산합니다.</p>;
                      const main = stageEffectiveValue(s), counter = counterEffectiveValue(s);
                      const issues = [
                        main === null ? (s.value ? '본소 소가를 올바른 금액으로 입력하세요.' : '본소 소가를 입력하세요.') : '',
                        counter === null ? (s.counterValue ? '반소 전체 소가를 올바른 금액으로 입력하세요.' : '반소 전체 소가를 입력하세요.') : '',
                        !s.counterFeeMode ? '합산 또는 흡수를 선택하세요.' : '',
                      ].filter(Boolean);
                      if (main === null || counter === null || !s.counterFeeMode) {
                        return <div className="space-y-1 text-slate-600">{issues.map((issue) => <p key={issue}>{issue}</p>)}</div>;
                      }
                      const basis = s.counterFeeMode === '합산' ? main + counter : main > counter ? main : counter;
                      return (
                        <div className="space-y-3">
                          <p className="break-words text-xs leading-relaxed text-slate-600">
                            {s.counterFeeMode === '합산'
                              ? `본소 ${won(main)} + 반소 ${won(counter)} = ${won(basis)}`
                              : `본소 ${won(main)} · 반소 ${won(counter)} 중 큰 금액 = ${won(basis)}`}
                          </p>
                          <dl className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
                            <div className="min-w-0">
                              <dt className="text-xs text-slate-600">보수 산정에 적용할 소가</dt>
                              <dd className="mt-1 break-words font-semibold tabular-nums text-slate-900">{won(basis)}</dd>
                            </div>
                            <div className="min-w-0">
                              <dt className="text-xs text-slate-600">일반 본안 보수 한도</dt>
                              <dd className="mt-1 break-words font-bold tabular-nums text-blue-900">{won(ordinaryFeeLimit(basis))}</dd>
                            </div>
                          </dl>
                        </div>
                      );
                    })()}
                  </div>
                  <p className="text-xs leading-relaxed text-slate-500">인지대 입력액과 당사자별 소가·전체 소가의 구분은 바뀌지 않습니다.</p>
                </fieldset>
              </div>
            )}
            {showParticipantChecks && (
              <Checks
                title={sLevel + ' 참여 당사자'}
                choices={parties.map((p) => ({
                  id: p.id,
                  side: isApplicantSideParty(p) ? '신청인측' : '피신청인측',
                  label: label(p),
                }))}
                selected={people.map((p) => p.id)}
                change={(ids) => {
                  const removed = people.find((p) => !ids.includes(p.id));
                  if (removed) {
                    const id = removed.id;
                    const links = partyLinks(s, id);
                    const member = s.members[id];
                    const hasDetails = sLevel === '항소심'
                      ? Boolean(member.value || member.counterValue || member.relationValues || member.counterRelationValues)
                      : memberHasEntries(member);
                    if (links.length || hasDetails) {
                      setNotice(links.length ? `${label(removed)}: ${links.join(', ')}의 연결을 먼저 정리하세요.` : `${label(removed)}의 지위·번호·소가 입력을 먼저 정리하세요.`);
                      return;
                    }
                  }
                  setNotice('');
                  patchStage(s.id, {
                    members: Object.fromEntries(ids.map((id) => {
                      if (s.members[id]) return [id, s.members[id]];
                      const party = parties.find((candidate) => candidate.id === id);
                      const number = sLevel === '항소심' && party ? partyNumber(party, parties) : '';
                      const role = sLevel === '항소심' && !s.appealValues && party && appellantSelection
                        ? appealRole(party, appellantSelection) : '';
                      return [id, { ...member(number), role }];
                    })),
                  });
                }}
              />
            )}
            {sLevel === '항소심' && people.length > 0 && !s.appealValues && (
              <details className="rounded-lg border border-slate-200 bg-slate-50/40 px-3.5 py-2.5">
                <summary className="cursor-pointer text-sm font-semibold text-slate-700">
                  당사자별 항소심 지위 상세 설정
                  {hasAppealRoleExceptions && <span className="ml-2 text-amber-700">개별 지위 적용 중</span>}
                </summary>
                <p className="mt-2 text-xs text-slate-600">일부 당사자의 지위가 다를 때 개별로 수정하세요.</p>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {([
                    { side: '신청인 측', people: applicantPeople, className: 'border-blue-200 bg-blue-50/50 text-blue-950' },
                    { side: '피신청인 측', people: opponentPeople, className: 'border-slate-200 bg-white text-slate-900' },
                  ]).map((group) => (
                    <div key={group.side} className={`min-w-0 space-y-2 rounded-lg border p-3 ${group.className}`}>
                      <h4 className="text-sm font-bold">{group.side}</h4>
                      {group.people.length === 0 && <p className="text-xs text-slate-500">참여 당사자 없음</p>}
                      {group.people.map((p) => <label key={p.id} className="grid gap-1 text-xs font-medium sm:grid-cols-[minmax(0,1fr)_minmax(130px,1fr)] sm:items-center">
                        <span className="min-w-0 break-all text-sm text-slate-800">{label(p)}</span>
                        <select
                          className={input}
                          aria-label={label(p) + ' 지위'}
                          value={s.members[p.id].role}
                          onChange={(e) => patchStage(s.id, {
                            members: { ...s.members, [p.id]: { ...s.members[p.id], role: e.target.value } },
                          })}
                        >
                          <option value="">선택</option>
                          {roleOptionsByLevel.항소심.map((role) => <option key={role} value={role}>{role}</option>)}
                        </select>
                      </label>)}
                    </div>
                  ))}
                </div>
              </details>
            )}

            {/* 3-1 & 3-2 통합: 좌측(신청인 측 당사자 + 지출비용) / 우측(피신청인 측 당사자 + 지출비용) */}
            <div className="grid items-start gap-3.5 lg:grid-cols-2">
              {/* 좌측 컬럼: 신청인 측 */}
              <div className="min-w-0 space-y-3 rounded-xl border border-blue-200 bg-blue-50/20 p-3.5">
                {renderSidePartySection(s, sLevel, applicantPeople, true)}

                <div className="space-y-2.5 border-t border-blue-200/70 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-sm font-bold text-blue-950">
                      신청인 측 지출 비용 ({applicantCosts.length}건)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {['변호사보수', '인지대', '송달료', '기타 비용'].map((kind) => (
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
                  {applicantCosts.map((c) =>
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
                </div>
              </div>

              {/* 우측 컬럼: 피신청인 측 */}
              <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                {renderSidePartySection(s, sLevel, opponentPeople, false)}

                <div className="space-y-2.5 border-t border-slate-200 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-sm font-bold text-slate-900">
                      피신청인 측 지출 비용 ({opponentCosts.length}건)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {['변호사보수', '인지대', '송달료', '기타 비용'].map((kind) => (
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
                  {opponentCosts.map((c) =>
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
                </div>
              </div>
            </div>
          </Section>
        );
      })}

      {/* 3. 소송비용액확정신청 */}
      <div className="space-y-3.5">
        <Section id="cost-application" title="소송비용액확정신청" open>
          <p className="rounded-lg border border-blue-200 bg-blue-50/40 p-3 text-sm text-slate-700">기본값은 신청인·피신청인 균분과 판결 주문 부담률로 자동 계산합니다. 주문이 불복 부분별로 달라 자동 적용할 수 없으면 비용 항목에서 부담률을 직접 입력하세요.</p>
          <div className="flex flex-wrap gap-1.5">
            {['인지대', '송달료', '서기료', '서류 발급비', '기타 비용'].map(
              (kind) => (
                <button
                  key={kind}
                  className={button}
                  onClick={() => {
                    setApplicationCosts([...applicationCosts, createApplicationCost(kind)]);
                  }}
                >
                  + {kind}
                </button>
              )
            )}
          </div>
          <div className="space-y-3">
          {applicationCosts.map((c) =>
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

      {/* 4. 판결의 소송비용부담 주문 */}
      {stages.some(s => s.counter && s.partialCounter)
        ? <section id="cost-burden-orders" className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
            <h2 className="font-bold">판결의 소송비용부담 주문</h2>
            <p className="mt-2">일부반소의 당사자별 주문 연결은 아직 지원하지 않습니다. 선택한 반소 당사자는 저장할 수 있습니다.</p>
          </section>
        : <BurdenOrderSection
            key={caseRevision}
            stages={stages}
            parties={parties}
            label={label}
            onUpdateStageRules={(stageId, rules) => patchStage(stageId, { rules })}
          />}

      <CostReview
        parties={parties}
        stages={stages}
        applicationCosts={applicationCosts}
        applicationCaseNumber={caseNumber}
        label={label}
      />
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
