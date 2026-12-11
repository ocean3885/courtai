'use client';

import { useMemo, useState } from 'react';
import { customFootnoteLimit, expenseInputId, statementTextLimit, type Cost, type Party, type Stage, type StatementNotes } from './caseInput';
import { money, type Amount } from './costReview';
import { calculateLitigationCosts, type LitigationCalculation } from './litigationCalculation';
import { reviewScopeValues } from './appealValues';
import { isNewAppealCounter } from './appealCounter';
import { unallocatedApplicationNotice } from './applicationCosts';
import { CostStatementModal } from './CostStatementModal';
import { buildSettlementReport } from './settlementReport';
import { buildStatementNotes, type StatementText } from './statementNotes';
import {
  allocationDetails, appliedOrderSummary, pairDetails,
  buildValueSummaryTable,
  settlementSectionTitle,
  type ValueSummaryTable,
} from './statementPresentation';

type Props = {
  parties: Party[];
  stages: Stage[];
  applicationCosts: Cost[];
  applicationCaseNumber?: string;
  label: (p: Party) => string;
  onGoToExpense: (stageId: string | undefined, costId: string) => void;
  onGoToOrders: () => void;
  onGoToApplication: () => void;
  onGoToApplicationBasis: () => void;
  statementNotes?: StatementNotes;
  onStatementNotesChange?: (notes: StatementNotes) => void;
  onStatementEditActive?: (active: boolean) => void;
};

const heading = 'mb-2 text-base font-bold text-slate-900';
const won = (amount: bigint) => `${amount.toLocaleString('ko-KR')}원`;
const num = (amount: bigint) => amount.toLocaleString('ko-KR');
const formatAppealWon = (value: string, selected: boolean): string =>
  !selected ? '0원' : /^\d{1,16}$/.test(value) ? won(BigInt(value)) : '미입력';

type Settlement = LitigationCalculation['settlements'][number];

function readableWon(amount: Amount): string {
  if (amount.d === BigInt(1)) return money(amount);
  const wholeWon = amount.n / amount.d;
  if (wholeWon === BigInt(0)) return amount.n < BigInt(0) ? '음수 · 1원 미만' : '1원 미만';
  return `약 ${wholeWon.toLocaleString('ko-KR')}원`;
}

function SettlementDetails({ rows, label, details }: { details: string[]; rows: Settlement[]; label: (p: Party) => string }) {
  const row = rows[0];
  const recipients = rows.map(item => label(item.receiver)).join(', ');
  return <details className="group text-left">
    <summary aria-label={rows.map(item => label(item.a) + ' · ' + label(item.b)).join(', ') + ' 계산 상세'} className="cursor-pointer whitespace-nowrap text-sm font-semibold text-blue-700 hover:text-blue-900">계산 상세</summary>
    {rows.length > 1 && <p className="mt-2 text-sm text-slate-600">아래 금액은 각 당사자 관계별 금액입니다.</p>}
    <ul className="mt-2 space-y-1 text-sm">{details.map((detail, i) => <li key={i}>{detail}</li>)}</ul>
    <dl className="mt-2 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
      <div><dt>A · 피신청인이 신청인에게 부담할 본안비용</dt><dd className="mt-1 break-all font-medium tabular-nums">{readableWon(row.forward)}</dd></div>
      <div><dt>B · 신청인이 피신청인에게 부담할 본안비용</dt><dd className="mt-1 break-all font-medium tabular-nums">{readableWon(row.reverse)}{row.respondentRecoveryExcluded && ' (판결 주문상 상환 없음)'}</dd></div>
      <div className="border-t border-slate-200 pt-2"><dt>본안 차액 · A − B (신청인 기준)</dt><dd className="mt-1 break-all tabular-nums">{readableWon(row.net)}</dd></div>
      <div><dt>C · 소송비용확정신청비용 중 {row.applicationUnallocated ? '산출된 부담액' : '피신청인 부담액'}</dt><dd className="mt-1 break-all tabular-nums">{readableWon(row.applicationAmount)}</dd></div>
      <div><dt>정산 차액 · A − B + C (신청인 기준)</dt><dd className="mt-1 break-all tabular-nums">{readableWon(row.combinedAmount)}{row.negative && ' (신청인 지급 방향)'}</dd></div>
      <div className="border-t border-slate-200 pt-2"><dt>{row.applicationUnallocated ? '현재 산출액에서' : '최종 지급액에서만'} 1원 미만 버림</dt><dd className="mt-1 break-all tabular-nums">{row.payable.n === BigInt(0) ? (row.applicationUnallocated ? '현재 산출액 0원' : '지급할 금액 없음') : `${label(row.payer)} → ${recipients} ${rows.length > 1 ? '각 ' : ''}${money(row.payable)}`} · 절사액 {readableWon(row.discarded)}</dd></div>
    </dl>
    <p className="mt-2 text-[13px] text-slate-500">중간 금액은 보기 쉽게 원 미만을 생략한 참고값입니다. 표시값끼리 계산하면 차이가 날 수 있으며, 실제 정산은 생략 전 정밀값으로 계산합니다.</p>
  </details>;
}

function ValueSummaryBlock({ table }: { table: ValueSummaryTable }) {
  if (table.mode === 'parties') {
    return <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-[460px] text-sm" aria-label="소송목적의 값">
        <thead className="bg-slate-50 text-slate-700">
          <tr>
            <th scope="col" className="border-b border-slate-200 px-3 py-1.5 text-left">당사자 · 비용 안분용 소가(원)</th>
            {table.columns.map(col => (
              <th key={col.key} scope="col" className="border-b border-l border-slate-200 px-3 py-1.5 text-right">
                {col.stageLabel} {col.claimLabel}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map(row => (
            <tr key={row.sideSummary ? `side:${row.partyId}` : `party:${row.partyId}`} className={row.sideSummary
              ? 'border-y border-slate-200 bg-slate-50 font-semibold'
              : 'border-b border-slate-100'}>
              <th scope="row" className={row.sideSummary
                ? 'px-3 py-1.5 text-left text-slate-900'
                : 'px-3 py-1.5 text-left font-medium text-slate-800'}>{row.partyName}</th>
              {row.cells.map((val, i) => (
                <td key={table.columns[i].key} className="border-l border-slate-100 px-3 py-1.5 text-right tabular-nums text-slate-700">
                  {val}
                </td>
              ))}
            </tr>
          ))}
          {table.claimTotals && <tr className="border-t text-right">
            <th scope="row" className="px-2 text-left">청구별 사건 소가</th>
            {table.claimTotals.map((value, i) => <td key={table.columns[i].key} className="px-2">
              {value === null ? '미입력' : value.toLocaleString('ko-KR')}
            </td>)}
          </tr>}
          <tr className="bg-slate-50 font-semibold text-slate-900">
            <th scope="row" className="px-3 py-1.5 text-left">{table.totalLabel}</th>
            {table.totals.map(total => <td key={total.key} colSpan={total.span} className="px-3 py-1.5 text-right tabular-nums">
              {total.amount === null ? '확인 필요' : total.amount.toLocaleString('ko-KR')}
              {total.direct && table.totalLabel === '심급 전체 소가' && ' (직접 입력)'}
            </td>)}
          </tr>
        </tbody>
      </table>
    </div>;
  }

  return <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
    <table className="w-full min-w-[460px] text-sm" aria-label="소송목적의 값">
      <thead className="bg-slate-50 text-slate-700">
        <tr>
          <th scope="col" className="border-b border-slate-200 px-3 py-1.5 text-left">구분</th>
          {table.columns.map(col => (
            <th key={col.key} scope="col" className="border-b border-l border-slate-200 px-3 py-1.5 text-right">{col.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map(row => (
          <tr key={row.label} className={row.label.startsWith('합계') ? 'bg-slate-50 font-semibold text-slate-900' : 'border-b border-slate-100'}>
            <th scope="row" className="px-3 py-1.5 text-left">{row.label}</th>
            {row.cells.map((val, i) => (
              <td key={table.columns[i].key} className="border-l border-slate-100 px-3 py-1.5 text-right tabular-nums">
                {val === null ? '—' : num(val)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>;
}

function StatementTextEditor({ title, initialText, requireText = false, onApply, onCancel, onReset, onHide, onDelete }: {
  title: string; initialText: string; requireText?: boolean;
  onApply: (text: string) => void; onCancel: () => void; onReset?: () => void; onHide?: () => void; onDelete?: () => void;
}) {
  const [draft, setDraft] = useState(initialText);
  const text = draft.trim();
  return <div className="space-y-2">
    <textarea aria-label={title} value={draft} onChange={event => setDraft(event.target.value)}
      autoFocus rows={4} maxLength={statementTextLimit} className="block w-full rounded-md border border-slate-300 bg-white p-2 text-sm text-slate-900" />
    <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
      <button type="button" onClick={() => onApply(text)} disabled={draft.length > statementTextLimit || (requireText && !text)}
        className="rounded-md bg-blue-700 px-2.5 py-1.5 text-white disabled:opacity-50">적용</button>
      <button type="button" onClick={onCancel} className="text-slate-700">취소</button>
      {onReset && <button type="button" onClick={onReset} className="text-blue-700">자동 문구로 되돌리기</button>}
      {onHide && <button type="button" onClick={onHide} className="text-slate-700">숨기기</button>}
      {onDelete && <button type="button" onClick={onDelete} className="text-red-700">삭제</button>}
    </div>
  </div>;
}

export function CostReview({ parties, stages, applicationCosts, applicationCaseNumber, label, onGoToExpense,
  onGoToOrders, onGoToApplication, onGoToApplicationBasis, statementNotes, onStatementNotesChange, onStatementEditActive }: Props) {
  const [showStatementModal, setShowStatementModal] = useState(false);
  const [editingNotes, setEditingNotes] = useState(false);
  const [activeEdit, setEditTarget] = useState<string | null>(null);
  const setActiveEdit = (id: string | null) => {
    setEditTarget(id);
    onStatementEditActive?.(id !== null);
  };
  const calculation = useMemo(() => calculateLitigationCosts(parties, stages, applicationCosts), [parties, stages, applicationCosts]);
  const statement = useMemo(() => buildStatementNotes(stages, parties, calculation, label, statementNotes),
    [stages, parties, calculation, label, statementNotes]);
  if (!calculation.supported) {
    return <section id="cost-review" aria-label="소송비용 계산 및 상환액 산출"
      className="scroll-mt-24 rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
      <h2 className="text-lg font-bold">소송비용 계산 및 상환액 산출</h2>
      {stages.some(stage => stage.counter && stage.partialCounter) && <p className="mt-2">일부반소 당사자 선택은 저장됩니다.</p>}
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {calculation.errors.map(error => <li key={error}>{error}</li>)}
      </ul>
    </section>;
  }
  const { main, application, settlements } = calculation;
  const applicationUnallocated = Boolean(application.unallocatedRelations?.size);
  const { lines, errors } = main;
  const issuesByError = new Map(main.expenseIssues.map(issue => [issue.errorIndex, issue]));
  const report = buildSettlementReport(calculation);
  const partyName = (id: string) => {
    const party = parties.find(p => p.id === id);
    return party ? label(party) : id;
  };
  const details = allocationDetails(calculation, partyName);
  const applicants = parties.filter(p => p.group === '신청인');
  const respondents = parties.filter(p => p.group === '피신청인');
  const others = parties.filter(p => p.group === '신청외');
  const hasExpenses = !!main.expenses.length || !!application.expenses.length;
  const { twoColumns, stageRows, applicationRows, footnotes, customFootnotes } = statement;
  const valueTable = buildValueSummaryTable(stages, calculation.stageResults, parties, label);

  const mainCaseNumbers = stages
    .flatMap(s => [
      s.number?.trim() ? `${s.number.trim()}${s.counter ? '(본소)' : ''}` : '',
      s.counter && s.counterNumber?.trim() ? `${s.counterNumber.trim()}(반소)` : '',
    ])
    .filter(Boolean)
    .join(', ');

  const updateOverride = (entry: StatementText, text?: string) => {
    const overrides = { ...statementNotes?.overrides };
    if (text === undefined || text === entry.automatic) delete overrides[entry.id];
    else overrides[entry.id] = { text, basis: entry.basis };
    onStatementNotesChange?.({ overrides, customFootnotes });
    setActiveEdit(null);
  };

  const updateCustomFootnotes = (notes: StatementNotes['customFootnotes']) => {
    onStatementNotesChange?.({ overrides: statementNotes?.overrides ?? {}, customFootnotes: notes });
    setActiveEdit(null);
  };
  const editButton = (id: string, title: string) => editingNotes && (
    <button type="button" aria-label={title + ' 편집'} disabled={activeEdit !== null} onClick={() => setActiveEdit(id)}
      className="mt-1 block text-xs font-semibold text-blue-700 disabled:text-slate-400">편집</button>
  );
  const renderStatementText = (entry: StatementText, title: string, isFootnote = false) => {
    if (editingNotes && activeEdit === entry.id) return <StatementTextEditor key={entry.id}
      title={title} initialText={entry.text} onCancel={() => setActiveEdit(null)}
      onApply={text => updateOverride(entry, text)} onReset={entry.edited ? () => updateOverride(entry) : undefined}
      onHide={isFootnote && entry.text ? () => updateOverride(entry, '') : undefined} />;
    return <>
      <div className="whitespace-pre-wrap break-words">{entry.text || (isFootnote ? '숨긴 주석' : '—')}</div>
      {entry.needsReview && <p className="mt-1 text-xs font-medium text-amber-800">산출 근거 변경 · 문구 확인 필요</p>}
      {editButton(entry.id, title)}
    </>;
  };

  const subtotalRow = (title: string, applicant: bigint, respondent: bigint, invalid: boolean, remark: StatementText) => (
    <tr key={remark.id} className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
      <th scope="row" colSpan={2} className="px-3 py-2 text-left">{title}</th>
      {twoColumns ? <>
        <td className="whitespace-nowrap border-l border-slate-200 px-3 py-2 text-right tabular-nums">{invalid ? '확인 필요' : won(applicant)}</td>
        <td className="whitespace-nowrap border-l border-slate-200 px-3 py-2 text-right tabular-nums">{invalid ? '확인 필요' : won(respondent)}</td>
      </> : (
        <td className="whitespace-nowrap border-l border-slate-200 px-3 py-2 text-right tabular-nums">{invalid ? '확인 필요' : won(applicant)}</td>
      )}
      <td className="border-l border-slate-200 px-3 py-2 text-sm font-normal text-slate-600">
        {renderStatementText(remark, title + ' 비고')}
      </td>
    </tr>
  );

  return (
    <section
      id="cost-review"
      className="scroll-mt-24 space-y-6 rounded-xl border border-slate-300 bg-white p-5 md:p-6 shadow-sm"
      aria-label="소송비용 계산 및 상환액 산출"
    >
      {/* 1. 메인 섹션 헤더 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">소송비용 계산 및 상환액 산출</h2>
          <p className="mt-1 text-sm text-slate-500">
            법원 소송비용계산서 실무 양식에 맞춰 인정 비용, 소가, 부담 주문, 상환액 산식을 한눈에 표시합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onStatementNotesChange && (
            <button type="button" aria-pressed={editingNotes} disabled={activeEdit !== null}
              onClick={() => setEditingNotes(open => !open)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">
              {editingNotes ? '비고·주석 편집 완료' : '비고·주석 편집'}
            </button>
          )}
          {(!!lines.length || !!application.lines.length) && (
            <button
              type="button"
              onClick={() => setShowStatementModal(true)}
              disabled={activeEdit !== null}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 shadow-xs hover:bg-blue-100 hover:text-blue-800 transition cursor-pointer disabled:opacity-50"
            >
              📄 소송비용계산서 양식 보기 / PDF 인쇄
            </button>
          )}
        </div>
      </div>
      {editingNotes && <p className="text-sm text-slate-600">항목에서 변경 내용을 적용한 뒤 상단의 저장 버튼으로 사건 자료에 저장하세요.</p>}

      {/* 2. 오류 및 안내 메시지 */}
      {!lines.length && !errors.length && !application.lines.length && (
        <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-600 text-center">
          본안 지출 비용과 재판부 부담 주문을 입력하면 당사자별 상환액과 상세 산식이 자동으로 산출됩니다.
        </p>
      )}

      {!!errors.length && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <h3 className="mb-2 text-sm font-bold text-amber-950">입력 확인 필요 ({errors.length}건)</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-amber-900">
            {errors.map((error, index) => {
              const expense = issuesByError.get(index);
              return <li key={index}>
                {error}
                {expense && <a className="ml-2 font-semibold underline" href={'#' + expenseInputId(expense.stageId, expense.costId)}
                  onClick={event => {
                    event.preventDefault();
                    onGoToExpense(expense.stageId, expense.costId);
                  }}>① 해당 비용 확인</a>}
              </li>;
            })}
          </ul>
          <button type="button" onClick={onGoToOrders} className="mt-2 text-sm font-semibold text-amber-900 underline">② 부담주문 확인</button>
        </div>
      )}

      {!!application.errors.length && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <h3 className="mb-2 text-sm font-bold text-amber-950">신청비용 입력 확인 필요</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-amber-900">
            {application.errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-amber-900 underline">
            <button type="button" onClick={onGoToApplication}>① 신청비용 확인</button>
            <button type="button" onClick={onGoToApplicationBasis}>② 신청비용 부담 기준 확인</button>
          </div>
        </div>
      )}

      {applicationUnallocated && <p role="status" className="rounded-lg bg-blue-50 p-3 text-sm text-slate-700">{unallocatedApplicationNotice}</p>}

      {/* 3. 실무 계산서 상단: 사건·당사자·소가·부담주문 요약 */}
      {(hasExpenses || !!settlements.length) && (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-800" aria-label="사건 및 부담주문 요약">
          {applicationCaseNumber?.trim() && (
            <div className="text-base font-bold text-slate-900">{applicationCaseNumber.trim()}</div>
          )}
          <div className="space-y-0.5 leading-relaxed">
            <div>
              <span className="font-semibold">신청인 : </span>
              <span>{applicants.map(label).join(', ') || '신청인'}{mainCaseNumbers && ` (${mainCaseNumbers})`}</span>
            </div>
            {respondents.length > 0 && (
              <div>
                <span className="font-semibold">피신청인 : </span>
                <span>{respondents.map(label).join(', ')}</span>
              </div>
            )}
            {others.length > 0 && (
              <div>
                <span className="font-semibold">신청외 : </span>
                <span>{others.map(label).join(', ')}</span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5 leading-relaxed">
            {calculation.stageResults.map(({ stage: s, level: sLevel, mainValue: soga, counterValue: counterSoga, value: combined }) => {
              const scope = reviewScopeValues(s);
              const printedLevel = { '1심': '제1심', '항소심': '제2심', '상고심': '제3심' }[sLevel];
              return (
                <span key={s.id}>
                  <span className="font-semibold">{printedLevel} {s.claimExpansions?.length && !isNewAppealCounter(s) ? '항소 입력 소가' : '소가'} :</span>{' '}
                  {combined === null ? '입력 확인 필요' : won(combined)}
                  {s.counter && (
                    <span className="text-slate-600">
                      {' '}(본소 {soga === null ? '미입력' : num(soga)} / {isNewAppealCounter(s) ? '신규 반소' : '반소'} {counterSoga === null ? '미입력' : num(counterSoga)}
                      {s.counterFeeMode && ` · ${s.counterFeeMode === '흡수' ? '흡수' : '합산'}`})
                    </span>
                  )}
                  {scope && (
                    <span className="text-slate-600">
                      {' '}[본소 원고 불복분 {formatAppealWon(scope.main.plaintiff.amount, !!scope.main.plaintiff.partyIds.length)} + 본소 피고 불복분 {formatAppealWon(scope.main.defendant.amount, !!scope.main.defendant.partyIds.length)}]
                    </span>
                  )}
                  {scope?.counter && (
                    <span className="text-slate-600">
                      {' '}[반소 원고 불복분 {formatAppealWon(scope.counter.plaintiff.amount, !!scope.counter.plaintiff.partyIds.length)} + 반소 피고 불복분 {formatAppealWon(scope.counter.defendant.amount, !!scope.counter.defendant.partyIds.length)}]
                    </span>
                  )}
                  {isNewAppealCounter(s) && (
                    <span className="text-slate-600">
                      {' '}[신규 반소 소가 {counterSoga === null ? '미입력' : won(counterSoga)}{s.appealCounterFiling?.number ? ` · ${s.appealCounterFiling.number}` : ''}]
                    </span>
                  )}
                  {s.claimExpansions?.map(expansion => (
                    <span key={expansion.id} className="text-slate-600">
                      {' '}[{expansion.claim} 청구확장 {formatAppealWon(expansion.before, true)} → {formatAppealWon(expansion.after, true)}]
                    </span>
                  ))}
                </span>
              );
            })}
          </div>
          {stages.some(s => s.rules.length > 0) && (
            <ul className="space-y-0.5 pt-1 text-slate-700">
              {appliedOrderSummary(stages, parties, label).map((summary, i) => <li key={i}>{summary}</li>)}
            </ul>
          )}
          {valueTable && <ValueSummaryBlock table={valueTable} />}
        </div>
      )}

      {/* 4. 1. 총 소송비용 표 */}
      {hasExpenses && <div className="space-y-2" aria-label="인정 비용 총액">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className={heading}>1. 총 소송비용 <span className="font-normal text-slate-500">(인정액 · 부담률 적용 전)</span></h3>
          <span className="text-sm text-slate-500">(단위 : 원, 원 미만 버림)</span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[780px] text-sm" aria-label="심급·비목별 인정 비용">
            <thead className="bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" rowSpan={twoColumns ? 2 : 1} className="px-3 py-2 text-left">심급</th>
                <th scope="col" rowSpan={twoColumns ? 2 : 1} className="border-l border-slate-200 px-3 py-2 text-left">비목</th>
                {twoColumns ? (
                  <th scope="colgroup" colSpan={2} className="border-l border-slate-200 px-3 py-1.5 text-center">비용액</th>
                ) : (
                  <th scope="col" className="border-l border-slate-200 px-3 py-2 text-right">비용액</th>
                )}
                <th scope="col" rowSpan={twoColumns ? 2 : 1} className="border-l border-slate-200 px-3 py-2 text-left">비고 (산출 근거)</th>
              </tr>
              {twoColumns && (
                <tr className="border-t border-slate-200">
                  <th scope="col" className="border-l border-slate-200 px-3 py-1.5 text-right">신청인</th>
                  <th scope="col" className="border-l border-slate-200 px-3 py-1.5 text-right">피신청인</th>
                </tr>
              )}
            </thead>
            <tbody>
              {stageRows.flatMap(({ stage, level, rows, totals, subtotal }) => [
                ...rows.map((row, index) => (
                  <tr key={`${stage.id}:${row.key}:${index}`} className="border-t border-slate-200 align-top">
                    {index === 0 && (
                      <th scope="rowgroup" rowSpan={rows.length} className="whitespace-nowrap px-3 py-2.5 text-left font-medium text-slate-700">
                        {level}
                      </th>
                    )}
                    <th scope="row" className="border-l border-slate-200 px-3 py-2.5 text-left font-medium text-slate-900">{row.label}</th>
                    {twoColumns ? <>
                      <td className="whitespace-nowrap border-l border-slate-200 px-3 py-2.5 text-right tabular-nums">
                        {row.applicant ? won(row.applicant.recognized) : '—'}
                      </td>
                      <td className="whitespace-nowrap border-l border-slate-200 px-3 py-2.5 text-right tabular-nums">
                        {row.respondent ? won(row.respondent.recognized) : '—'}
                      </td>
                    </> : (
                      <td className="whitespace-nowrap border-l border-slate-200 px-3 py-2.5 text-right tabular-nums">
                        {won((row.applicant ?? row.respondent)!.recognized)}
                      </td>
                    )}
                    <td className="min-w-[260px] max-w-[460px] break-words border-l border-slate-200 px-3 py-2.5 text-sm leading-relaxed text-slate-600">
                      {renderStatementText(row.remark, `${level} ${row.label} 비고`)}
                    </td>
                  </tr>
                )),
                subtotalRow(`${level} 소계`, totals.applicant, totals.respondent, false, subtotal),
              ])}
              {stageRows.length > 0 && subtotalRow('본안비용소계', calculation.mainTotals.applicant, calculation.mainTotals.respondent, false, statement.mainSubtotal)}
              {applicationRows.map(({ expense, remark }, index) => (
                <tr key={`app:${expense.cost.id}:${index}`} className="border-t border-slate-200 align-top">
                  {index === 0 && (
                    <th scope="rowgroup" rowSpan={application.expenses.length} className="whitespace-nowrap px-3 py-2.5 text-left font-medium text-slate-700">
                      소송비용<br />확정신청
                    </th>
                  )}
                  <th scope="row" className="border-l border-slate-200 px-3 py-2.5 text-left font-medium text-slate-900">
                    {expense.cost.title || expense.cost.kind}
                  </th>
                  <td className="whitespace-nowrap border-l border-slate-200 px-3 py-2.5 text-right tabular-nums">{won(expense.recognized)}</td>
                  {twoColumns && <td className="border-l border-slate-200 px-3 py-2.5 text-right text-slate-400">—</td>}
                  <td className="min-w-[260px] max-w-[460px] break-words border-l border-slate-200 px-3 py-2.5 text-sm leading-relaxed text-slate-600">
                    {renderStatementText(remark, `확정신청 ${expense.cost.title || expense.cost.kind} 비고`)}
                  </td>
                </tr>
              ))}
              {applicationRows.length > 0 && subtotalRow('신청비용소계', calculation.applicationTotal, 0n, false, statement.applicationSubtotal)}
              {subtotalRow('합계', calculation.totals.applicant, calculation.totals.respondent, errors.length > 0 || application.errors.length > 0, statement.grandTotal)}
            </tbody>
          </table>
        </div>
      </div>}

      {/* 5. 2. 상환하여야 할 소송비용액 */}
      {!!settlements.length && <div className="space-y-2.5" aria-label="최종 상환액 및 계산 내역">
        <h3 className={heading}>
          {settlementSectionTitle(parties, report, applicationUnallocated)}{' '}
          <span className="text-sm font-normal text-slate-500">(최종 상환액 및 계산 내역)</span>
        </h3>
        <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200">
          {report.map(({ rows, formula }, index) => {
            const row = rows[0];
            const marker = index < 14 ? '가나다라마바사아자차카타파하'[index] : String(index + 1);
            const recipients = rows.map(item => label(item.receiver)).join(', ');
            return <li key={row.a.id + ':' + row.b.id} className="min-w-0 space-y-2 p-3 sm:px-4">
              <h4 className="break-words text-base font-semibold leading-relaxed text-slate-900">
                {marker}. {row.missing
                  ? <>{label(row.b)} · {label(row.a)} <span className="text-amber-800">계산 미완료</span></>
                  : row.payable.n === BigInt(0)
                    ? <>{label(row.b)} · {label(row.a)} <span className="text-slate-600">{row.applicationUnallocated ? '현재 산출액 0원' : '지급할 금액 없음'}</span></>
                    : <>{label(row.payer)} → {recipients}에게 {rows.length > 1 ? '각 ' : ''}<strong className="tabular-nums text-blue-950">{money(row.payable)}</strong></>}
                {row.applicationUnallocated && ' · 미배분 신청비용 제외'}
              </h4>
              {row.missing && <p className="text-sm text-amber-800">{row.missing}</p>}
              {!row.missing && formula && (
                <p className="break-words rounded-md bg-slate-50 px-3 py-2 text-sm leading-relaxed tabular-nums text-slate-800" aria-label="상환액 산식">
                  상환액 산식 = {formula}
                </p>
              )}
              {!row.missing && <SettlementDetails rows={rows} label={label} details={pairDetails(details, rows)} />}
            </li>;
          })}
        </ol>
      </div>}

      {(editingNotes || footnotes.some(note => note.text || note.needsReview) || customFootnotes.length > 0) && (
        <section aria-label="주석" className="space-y-2 border-t border-slate-200 pt-3 text-[13px] leading-relaxed text-slate-600">
          <ol className="list-decimal space-y-2 pl-5">
            {footnotes.filter(note => note.text || note.needsReview || editingNotes).map((note, index) => (
              <li key={note.id}>{renderStatementText(note, `자동 주석 ${index + 1}`, true)}</li>
            ))}
            {customFootnotes.map((note, index) => {
              const id = 'custom:' + note.id;
              const title = `직접 작성한 주석 ${index + 1}`;
              return <li key={id}>{editingNotes && activeEdit === id ? (
                <StatementTextEditor title={title} initialText={note.text} requireText
                  onCancel={() => setActiveEdit(null)}
                  onApply={text => updateCustomFootnotes(customFootnotes.map(item => item.id === note.id ? { ...item, text } : item))}
                  onDelete={() => updateCustomFootnotes(customFootnotes.filter(item => item.id !== note.id))} />
              ) : <>
                <div className="whitespace-pre-wrap break-words">{note.text}</div>
                {editButton(id, title)}
              </>}</li>;
            })}
          </ol>
          {editingNotes && (activeEdit === 'new-footnote' ? (
            <StatementTextEditor title="새 주석" initialText="" requireText onCancel={() => setActiveEdit(null)}
              onApply={text => updateCustomFootnotes([...customFootnotes, { id: crypto.randomUUID(), text }])} />
          ) : customFootnotes.length < customFootnoteLimit && (
            <button type="button" disabled={activeEdit !== null} onClick={() => setActiveEdit('new-footnote')}
              className="font-semibold text-blue-700 disabled:text-slate-400">주석 추가</button>
          ))}
        </section>
      )}

      {/* PDF 인쇄 / 미리보기 모달 */}
      {showStatementModal && (
        <CostStatementModal
          parties={parties}
          stages={stages}
          applicationCosts={applicationCosts}
          applicationCaseNumber={applicationCaseNumber}
          label={label}
          onClose={() => setShowStatementModal(false)}
          calculation={calculation}
          statementNotes={statementNotes}
        />
      )}
    </section>
  );
}
