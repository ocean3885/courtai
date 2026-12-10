'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ordinaryFeeLimit } from './ordinaryFee';
import { formatAmountInput, changeAmountInput } from './amountInput';
import { Field, Pick, input, button, small } from './formControls';
import { CostEditor } from './CostEditor';
import { StampCostSection } from './StampCostSection';
import { AppealValueSection, openAppealAllocation } from './AppealValueSection';
import { expansionClaimKey, expansionParties } from './claimExpansions';

import {
  claimPlaintiffs, costOwnerIds,
  expenseInputId,
  inferFirstStagePlaintiffSide,
  levels,
  stageLevel,
  usesClaimRelations,
  isApplicantSideParty,
  isApplicantCost,
  type Level,
  type RecordedValue,
  type Rule,
  type Group,
  type PartySide,
  type AppealClaimValues,
  type AppealValues,
  type ClaimExpansion,
  type Party,
  type Member,
  type Stage,
  type Cost,
} from './caseInput';
import { CostReview } from './CostReview';
import { RelationValueInput } from './RelationValueInput';
import { ClaimRelationInput } from './ClaimRelationInput';
import { BurdenOrderSection } from './BurdenOrderSection';
import { ApplicationBurdenSection } from './ApplicationBurdenSection';
import { commonApplicationBasis } from './applicationCosts';
import { orderReferenceLinks } from './orderReferences';
import {
  combinePartyValues,
  counterEffectiveValue,
  stageClaimValueWithExpansion,
  stageEffectiveValue,
  stageMemberValue,
} from './costReview';
import { appealRole, appealValueIssues, inferAppellantSelection, reviewScopeKeys, reviewScopeValues, reviewTerms } from './appealValues';
import { isTotalStamp } from './stampCosts';
import { appealCounterFilingCandidates, appealCounterFilingIds, availableFeeParties, hasCounterAppeal, isNewAppealCounter } from './appealCounter';
import { useCaseDraft } from './useCaseDraft';
import { patchCaseStage, changeAppealValues, createStageCost } from './caseCommands';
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
const blankAppealClaim = (): AppealClaimValues => ({
  appellantSide: '미선택',
  plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: [], amount: '' },
});
const partyNumber = (party: Party, list: Party[]): string => {
  const sameSideParties = list.filter((candidate) =>
    candidate.group === party.group &&
    (party.group !== '신청외' || isApplicantSideParty(candidate) === isApplicantSideParty(party))
  );
  return String(sameSideParties.findIndex((candidate) => candidate.id === party.id) + 1);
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
  ...(level === '1심' ? { claimRelations: [] } : {}),
  members: {},
  counter: '',
  counterValue: '',
  costs: [],
  rules: [],
  orderInput: 'pending',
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
  'inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold';
const grid = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3';

const natural = (v: string) => (/^\d{1,16}$/.test(v) ? BigInt(v) : null);
const won = (v: bigint) => v.toLocaleString('ko-KR') + '원';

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
  return Boolean(m.role || (m.number && !m.numberIsDefault) || m.value || m.counterValue || m.relationValues || m.counterRelationValues);
}

function hasStageData(s: Stage): boolean {
  return !!(
    s.number ||
    s.value ||
    s.counter ||
    s.costs.length ||
    s.rules.length || s.omittedRules?.length || s.mainValues?.length || s.counterValues?.length || s.claimRelations?.length || s.claimExpansions?.length ||
    [reviewScopeValues(s), s[reviewScopeKeys(s).draft]].some(values => values && [values.main, values.counter].some(claim =>
      claim && (claim.plaintiff.partyIds.length || claim.defendant.partyIds.length || claim.plaintiff.amount || claim.defendant.amount))) ||
    Object.values(s.members).some(memberHasEntries)
  );
}

export default function PartyForm() {
  const { court, setCourt, caseNumber, setCaseNumber, applicationDate, setApplicationDate,
    parties, setParties, stages, setStages, activeStageLevel, setActiveStageLevel,
    showAllStages, setShowAllStages, applicationCosts, setApplicationCosts } = useCaseDraft(initialParties,
      () => [{ ...stage('first', '1심'), members: { a: member('1'), b: member('1') } }]);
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
  const omittedOrdersRef = useRef<Record<string, Rule[]>>({});
  const [mainSideChange, setMainSideChange] = useState<{ id: string; target: string } | null>(null);
  const [navigation, setNavigation] = useState<{ step: WorkflowStep; target?: string; fallback?: string }>({ step: 'cost-inputs' });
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
    if (!navigation.target) return;
    const target = document.getElementById(navigation.target) ||
      (navigation.fallback ? document.getElementById(navigation.fallback) : null) ||
      document.getElementById(navigation.step);
    if (!target) return;
    for (let details = target.closest('details'); details; details = details.parentElement?.closest('details') ?? null) {
      details.open = true;
    }
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  }, [navigation]);

  function goToStep(step: WorkflowStep, target: string = step, fallback?: string) {
    setNavigation({ step, target, fallback });
  }

  useEffect(() => {
    let active = true;
    listSavedCases()
      .then(cases => { if (active) setSavedCases(cases); })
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
      const result = await loadLitigationCase(id);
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
      setMainSideChange(null);
      goToStep('cost-inputs');
      omittedOrdersRef.current = {};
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
      const result = await deleteLitigationCase(targetId);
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
      stages: stages.map(s => reviewScopeValues(s) ? {
        ...s,
        value: stageEffectiveValue(s)?.toString() || '',
        counterValue: s.counter ? counterEffectiveValue(s)?.toString() || '' : '',
      } : s), applicationCosts };
    try {
      const result = await saveLitigationCase(recordId, data);
      setRecordId(result.id);
      setConfirmDeleteId(null);
      setNotice(result.message || '저장되었습니다.', true);
      try {
        setSavedCases(await listSavedCases());
        setSavedCasesError('');
      } catch (error) { setSavedCasesError(error instanceof Error ? error.message : '목록을 갱신하지 못했습니다.'); }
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
    goToStep('cost-inputs');
    omittedOrdersRef.current = {};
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
      setActiveStageLevel(lv);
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
      ...(s.claimExpansions || []).flatMap(expansion => expansion.partyId === id ? [`${expansion.claim} 청구확장`] : []),
      ...(s.claimRelations ?? []).flatMap((row, i) => claimPlaintiffs(row).includes(id) || row.defendantIds.includes(id)
        ? [`본소 청구 관계 ${i + 1}`] : []),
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

  function renderSidePartySection(s: Stage, sLevel: Level, sidePeople: Party[], isAppSide: boolean, claim?: '본소' | '반소') {
    const sideTitle = isAppSide ? '신청인 측 당사자' : '피신청인 측 당사자';
    const hasMainValue = claim ? claim === '본소' : !s.counter
      ? sLevel !== '1심' || s.useIndividualValues !== false
      : s.mainValueTarget
        ? (s.mainValueTarget === '신청인측') === isAppSide
        : sLevel !== '1심';
    const hasCounterValue = claim ? claim === '반소' : Boolean(s.counter && s.mainValueTarget && !hasMainValue);
    const hasClaimValue = hasMainValue || hasCounterValue;
    const claimName = hasCounterValue ? '반소 당사자별 소가 · 비용 안분용'
      : s.counter || claim ? '본소 당사자별 소가 · 비용 안분용' : '당사자별 소가 · 비용 안분용';
    const relationKey = hasCounterValue ? 'counterValueRelation' : isAppSide ? 'applicantValueRelation' : 'opponentValueRelation';
    const currentRelation = s[relationKey] ?? (hasCounterValue ? s.counterValueMode : isAppSide ? s.applicantValueMode : s.opponentValueMode) ?? s.valueMode ?? '합산';
    const bundleKey = hasCounterValue ? 'counterValues' : 'mainValues';
    const allBundles = s[bundleKey] || [];
    const sideBundles = hasClaimValue ? allBundles.filter((row) => isApplicantBundle(row) === isAppSide) : [];
    const individualValuesEnabled = hasClaimValue && (hasCounterValue ? s.useCounterIndividualValues === true : s.useIndividualValues !== false);
    const columnLayout = claim ? 'grid-cols-1' : 'min-w-[260px] grid-cols-[minmax(100px,1fr)_minmax(130px,1.5fr)]';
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
        ) : claim && sidePeople.length === 1 ? (() => {
          const singleParty = sidePeople[0];
          const singleMember = s.members[singleParty.id];
          const singleValue = (hasCounterValue ? singleMember?.counterValue : singleMember?.value) || '';
          const singleRelationKey = hasCounterValue ? 'counterRelationValues' : 'relationValues';
          const singleHasRelation = Boolean(singleMember?.[singleRelationKey]);
          const singleBundle = sideBundles.find((row) => row.ids.includes(singleParty.id));
          const hasLegacySingleValue = Boolean(singleValue || singleHasRelation || singleBundle);
          const singleParsed = singleValue !== '' ? natural(singleValue) : null;
          const legacySummaryParts = [
            singleValue ? (singleParsed !== null ? won(singleParsed) : singleValue) : '',
            singleBundle ? `공통소가 묶음${singleBundle.amount && natural(singleBundle.amount) !== null ? ` (${won(natural(singleBundle.amount)!)})` : ''}` : '',
            singleHasRelation ? '관계별 소가' : '',
          ].filter(Boolean);
          return (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-600">
              <p className="text-sm font-bold text-slate-900">{label(singleParty)}</p>
              <p>단독 당사자(안분 불필요) — 상대방 측 당사자별 소가만 입력하면 자동으로 배분됩니다.</p>
              {hasLegacySingleValue && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-2.5 py-2">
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
                            [singleRelationKey]: undefined,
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
        })() : sLevel === '1심' && !hasClaimValue ? null : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-2.5 shadow-2xs">
            {/* 컴팩트 1줄 표 헤더 */}
            <div
              className={`${claim ? 'hidden' : 'grid'} items-center gap-2 border-b border-slate-100 px-1 pb-1.5 text-xs font-semibold text-slate-500 ${columnLayout}`}
            >
              <span>당사자</span>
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
                      m[key] && (!claim || counter === hasCounterValue) && (bundle || !hasClaimValue || counter !== hasCounterValue) && (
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
        {!(claim && sidePeople.length === 1) && sideBundles.map((row, idx) => {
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

  function updateCostAllocation(stageId: string | undefined, costId: string, patch: Partial<Cost>) {
    if (stageId) {
      const stage = stages.find(s => s.id === stageId);
      if (stage) patchStage(stageId, { costs: stage.costs.map(cost => cost.id === costId ? { ...cost, ...patch } : cost) });
    } else {
      setApplicationCosts(costs => costs.map(cost => cost.id === costId ? { ...cost, ...patch } : cost));
    }
  }

  function goToExpense(stageId: string | undefined, costId: string) {
    const index = stages.findIndex(stage => stage.id === stageId);
    if (index >= 0) setActiveStageLevel(stageLevel(stages[index], index));
    goToStep('cost-inputs', expenseInputId(stageId, costId), stageId ? 'cost-stage-' + stageId : 'cost-application');
  }

  function costEditor(c: Cost, update: (patch: Partial<Cost>) => void, remove: () => void, s?: Stage) {
    return <CostEditor key={c.id} section="expense" cost={c} stage={s} parties={parties} stages={stages} label={label} update={update} remove={remove} />;
  }
  function renderStampCosts(s: Stage, side: PartySide) {
    return <StampCostSection section="expense" stage={s} stages={stages} parties={parties} side={side} label={label}
      onCostsChange={costs => patchStage(s.id, { costs })} />;
  }

  function renderCounterSettings(s: Stage, sLevel: Level) {
    if (isNewAppealCounter(s)) return null;
    const people = parties.filter(p => s.members[p.id]);
    const counterTarget = s.mainValueTarget === '신청인측' ? '피신청인측' : '신청인측';
    const useCalculatedCounterValue = s.useCounterIndividualValues === true;
    const displayedCounterValue = s.appealValues ? counterEffectiveValue(s)?.toString() || '' : s.counterValue;
    const counterPlaintiffCandidates = s.mainValueTarget
      ? people.filter(p => isApplicantSideParty(p) !== (s.mainValueTarget === '신청인측')) : [];
    const counterDefendantCandidates = s.mainValueTarget
      ? people.filter(p => isApplicantSideParty(p) === (s.mainValueTarget === '신청인측')) : [];
    return s.counter ? (
    <section aria-label="반소 설정" className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
      <p className="text-sm text-slate-800" aria-live="polite">
        <span className="font-semibold">반소 원고 측</span>{' '}
        {s.mainValueTarget ? valueTargetLabels[counterTarget] : '본소 원고 측을 선택하세요.'}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        {sLevel === '1심' && <><div className="min-w-[200px] flex-1 sm:max-w-xs">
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
        </label></>}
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
    </section>
    ) : null;
  }

  function renderCounterFeeSettings(s: Stage, level: Level) {
    if (!s.counter) return null;
    const emphasizeBasis = level !== '항소심';
    return (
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
        <div className={`rounded-lg border p-3 text-sm text-slate-800 ${emphasizeBasis ? 'border-blue-200 bg-blue-50/50' : 'border-slate-200 bg-slate-50'}`}
          role="status" aria-live="polite" aria-atomic="true">
          {(() => {
            if (reviewScopeValues(s) && appealValueIssues(s, parties).length)
              return <p className="text-slate-600">청구별 {reviewTerms(s).action} 범위와 불복 금액을 완료하면 보수 한도를 계산합니다.</p>;
            const main = stageClaimValueWithExpansion(s, '본소'), counter = stageClaimValueWithExpansion(s, '반소');
            if (s.claimExpansions?.length && (main === null || counter === null) &&
              stageEffectiveValue(s) !== null && counterEffectiveValue(s) !== null)
              return <p className="text-slate-600">청구확장의 변경 전·후 청구액을 확인하세요.</p>;
            const issues = [
              main === null ? (s.value ? '본소 소가를 올바른 금액으로 입력하세요.' : '본소 소가를 입력하세요.') : '',
              counter === null ? (s.counterValue ? '반소 전체 소가를 올바른 금액으로 입력하세요.' : '반소 전체 소가를 입력하세요.') : '',
              !s.counterFeeMode ? '합산 또는 흡수를 선택하세요.' : '',
            ].filter(Boolean);
            if (main === null || counter === null || !s.counterFeeMode) {
              return <div className="space-y-1 text-slate-600">{issues.map((issue) => <p key={issue}>{issue}</p>)}</div>;
            }
            const basis = combinePartyValues([main, counter], s.counterFeeMode);
            const calculation = s.counterFeeMode === '합산'
              ? `본소 ${won(main)} + 반소 ${won(counter)}`
              : `본소 ${won(main)} · 반소 ${won(counter)} 중 큰 금액`;
            return (
              <div className="space-y-3">
                <p className="break-words text-xs leading-relaxed text-slate-600">
                  {calculation}{!emphasizeBasis && ` = ${won(basis)}`}
                </p>
                <dl className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="text-xs text-slate-600">보수 산정에 적용할 소가</dt>
                    <dd className={`mt-1 break-words tabular-nums ${emphasizeBasis ? 'text-lg font-bold text-blue-950' : 'font-semibold text-slate-900'}`}>
                      {won(basis)}
                    </dd>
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
    <div className="space-y-3.5">
      {/* 상단 고정 네비게이션 바 */}
      <div className="sticky top-16 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2.5 shadow-xs backdrop-blur">
        <nav aria-label="소송비용 입력 흐름" className="flex flex-wrap gap-2">
          {workflowSteps.map(([id, title]) => <button key={id} type="button" onClick={() => goToStep(id)}
            aria-current={navigation.step === id ? 'step' : undefined}
            className={`rounded-md border px-3 py-1.5 text-sm font-semibold ${navigation.step === id
              ? 'border-blue-500 bg-blue-50 text-blue-950'
              : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50'}`}>{title}</button>)}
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

      <section id="cost-inputs" hidden={navigation.step !== 'cost-inputs'} tabIndex={-1} aria-labelledby="cost-inputs-title" className="scroll-mt-40 space-y-4">
        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4">
          <h2 id="cost-inputs-title" className="text-xl font-bold text-slate-900">① 사건·당사자·지출비용</h2>
          <p className="mt-1 text-sm text-slate-600">참여 당사자와 심급별 지출 내역을 입력하세요. 판결의 부담 기준은 ②에서 따로 정합니다. 작성 중에도 저장할 수 있습니다.</p>
        </div>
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

        const scopeKeys = reviewScopeKeys(s);
        const reviewValues = s[scopeKeys.values];
        const savedReviewValues = s[scopeKeys.draft];
        const upperStage = sLevel !== '1심';
        const { action, appellant } = reviewTerms(s);
        const showClaimRelations = usesClaimRelations(s);
        const canEditMainIndividualValues = !s.counter || sLevel !== '1심' || Boolean(s.mainValueTarget);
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
        const hasAvailableFeeParty = (people: Party[]) => isNewAppealCounter(s)
          ? (['본소', '반소'] as const).some(claim => availableFeeParties(s, people, claim).length > 0)
          : availableFeeParties(s, people).length > 0;
        const allApplicantsFeeAssigned = !hasAvailableFeeParty(applicantPeople);
        const allOpponentsFeeAssigned = !hasAvailableFeeParty(opponentPeople);

        const changeMainPlaintiffSide = (requestedTarget: string, confirmed = false) => {
          const target = requestedTarget || (sLevel !== '1심' ? firstPlaintiffSide : undefined) || '';
          if (s.claimRelations?.length && target !== s.mainValueTarget) {
            setNotice('원고 측을 변경하려면 입력한 본소 청구 관계를 먼저 정리하세요.');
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
          <Section id={'cost-stage-' + s.id} key={s.id} title={sLevel + ' · 참여자와 비용'} open>
            {sLevel !== '1심' && !people.length && (
              <p className={small}>{sLevel} 판결문에 기재된 참여 당사자를 선택하세요.</p>
            )}
            {showParticipantChecks && (
              <div className="space-y-2">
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
                      const hasDetails = upperStage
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
                        const number = upperStage && party ? partyNumber(party, parties) : '';
                        const role = sLevel === '항소심' && !reviewValues && party && appellantSelection
                          ? appealRole(party, appellantSelection) : '';
                        return [id, { ...member(number), role }];
                      })),
                    });
                  }}
                />
                {upperStage && <p className="text-xs leading-relaxed text-slate-600">
                  {sLevel}에 참여한 신청인·피신청인을 먼저 모두 선택하세요. 본소·반소 {action} 범위에는 여기서 선택한 당사자만 표시됩니다. 각 {action} 범위에서는 실제 {action}한 당사자를 선택하세요.
                </p>}
              </div>
            )}
            <div className="flex flex-wrap items-end gap-3">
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
              {!upperStage && !showClaimRelations && <label className={`${stageCheckbox} border-slate-300 bg-white text-slate-700 has-disabled:cursor-not-allowed has-disabled:text-slate-500`}>
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-blue-700"
                  checked={s.useIndividualValues !== false}
                  disabled={!canEditMainIndividualValues}
                  onChange={(e) => patchStage(s.id, { useIndividualValues: e.currentTarget.checked })}
                />
                당사자별 소가 · 비용 안분용
              </label>}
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
                          counter: '', partialCounter: undefined, useCounterIndividualValues: false, counterFeeMode: undefined,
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
            {upperStage && <AppealValueSection stage={s} parties={parties} caseRevision={caseRevision} label={label}
              patchStage={patch => patchStage(s.id, patch)}
              changeMode={detailed => changeAppealMode(s, detailed)}
              changeCounterMode={mode => changeAppealCounterMode(s, mode)}
              changeAppealValues={values => updateAppealValues(s, values)}
              changeExpansions={(claim, expansions) => updateClaimExpansions(s, claim, expansions)}
              renderPartyValues={(people, isApplicantSide, claim) => renderSidePartySection(s, sLevel, people, isApplicantSide, claim)}
              counterSettings={renderCounterSettings(s, sLevel)}
              counterFeeSettings={renderCounterFeeSettings(s, sLevel)} />}
            {(s.claimRelations?.length || showClaimRelations && (s.allocateToClaimOpponents || applicantPeople.length > 1 || opponentPeople.length > 1)) ? (
              <ClaimRelationInput stage={s} parties={people} label={label}
                changeScope={allocateToClaimOpponents => patchStage(s.id, { allocateToClaimOpponents })}
                change={claimRelations => patchStage(s.id, { claimRelations })} />
            ) : null}
            {!showClaimRelations && !s.counter && !reviewValues && (
              <p className="text-xs text-slate-600">전체 소가는 직접 입력하며 당사자별 소가와 별도로 유지합니다. 양측 변호사보수 한도는 심급 전체 소가로 계산합니다. 당사자별 소가는 비용 안분에 사용하고, 합산·흡수·기타는 전체 소가와의 관계만 기록합니다.</p>
            )}
            {!upperStage && <>
              {renderCounterSettings(s, sLevel)}
              {renderCounterFeeSettings(s, sLevel)}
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

            {upperStage && <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">지출 비용</h3>
              {people.length > 2 && <button type="button" className={button}
                onClick={() => openAppealAllocation(s)}>비용 안분 기준 설정</button>}
            </div>}
            {/* 3-1 & 3-2 통합: 좌측(신청인 측 당사자 + 지출비용) / 우측(피신청인 측 당사자 + 지출비용) */}
            <div className="grid items-start gap-3.5 lg:grid-cols-2">
              {/* 좌측 컬럼: 신청인 측 */}
              <div className="min-w-0 space-y-3 rounded-xl border border-blue-200 bg-blue-50/20 p-3.5">
                {!upperStage && !showClaimRelations && renderSidePartySection(s, sLevel, applicantPeople, true)}

                <div className="space-y-2.5 border-t border-blue-200/70 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-sm font-bold text-blue-950">
                      신청인 측 지출 비용 ({applicantCosts.length}건)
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
                  {applicantCosts.filter(c => c.kind !== '인지대').map((c) =>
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
                {!upperStage && !showClaimRelations && renderSidePartySection(s, sLevel, opponentPeople, false)}

                <div className="space-y-2.5 border-t border-slate-200 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-sm font-bold text-slate-900">
                      피신청인 측 지출 비용 ({opponentCosts.length}건)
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
                  {opponentCosts.filter(c => c.kind !== '인지대').map((c) =>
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
      <div className="space-y-3.5">
        <Section id="cost-application" title="소송비용액확정신청" open>
          <p className="rounded-lg border border-blue-200 bg-blue-50/40 p-3 text-sm text-slate-700">소송비용액확정신청에 지출한 비용을 입력하세요.</p>
          <div className="flex flex-wrap gap-1.5">
            {['인지대', '송달료', '서기료', '서류 발급비', '기타 비용'].map(
              (kind) => (
                <button
                  key={kind}
                  className={button}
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

        <div className="flex justify-end"><button type="button" className={button} onClick={() => goToStep('cost-orders')}>다음 · ② 부담주문 입력 →</button></div>
      </section>

      <section id="cost-orders" hidden={navigation.step !== 'cost-orders'} tabIndex={-1} aria-labelledby="cost-orders-title" className="scroll-mt-40 space-y-4">
        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4">
          <h2 id="cost-orders-title" className="text-xl font-bold text-slate-900">② 소송비용부담 주문</h2>
          <p className="mt-1 text-sm text-slate-600">각 판결의 주문을 입력하고 적용 당사자·청구·비용 범위를 지정하세요. 지출액을 다시 입력할 필요는 없습니다.</p>
        </div>
        {!stages.length && <p className="text-sm text-slate-600">①에서 본안 심급과 참여 당사자를 먼저 선택하세요.</p>}
        <BurdenOrderSection key={caseRevision} showSummary={false} stages={stages} parties={parties} label={label} omittedOrdersRef={omittedOrdersRef}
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
        <CostReview parties={parties} stages={stages} applicationCosts={applicationCosts}
          applicationCaseNumber={caseNumber} label={label} onUpdateCost={updateCostAllocation} onGoToExpense={goToExpense}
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
