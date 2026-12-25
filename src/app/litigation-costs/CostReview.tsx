'use client';

import { useMemo, useState } from 'react';
import { customFootnoteLimit, expenseInputId, isApplicantSideParty, statementTextLimit, type Cost, type Party, type Stage, type StatementNotes } from './caseInput';
import { money, type Amount } from './costReview';
import { hasPartialCounter } from './calculationSupport';
import { calculateLitigationCosts, type LitigationCalculation } from './litigationCalculation';
import { reviewScopeValues } from './appealValues';
import { isNewAppealCounter } from './appealCounter';
import { unallocatedApplicationNotice } from './applicationCosts';
import { CostStatementModal } from './CostStatementModal';
import { FootnoteLibraryModal, type FootnoteLibraryModalInitialView } from './FootnoteLibraryModal';
import { buildSettlementReport, type FormulaParts } from './settlementReport';
import { buildStatementNotes, type StatementText } from './statementNotes';
import {
  buildAppliedOrderSummary,
  buildSettlementDetailGroups,
  buildValueSummaryTable,
  formatStatementCaseNumbers,
  groupValueSummaryColumns,
  settlementSectionTitle,
  type AppliedOrderSummaryRow,
  type SettlementDetailGroup,
  type ValueSummaryTable,
} from './statementPresentation';

type Props = {
  preview?: boolean;
  onPreviewChange?: (open: boolean) => void;
  parties: Party[];
  stages: Stage[];
  applicationCosts: Cost[];
  applicationCourt?: string;
  applicationCaseNumber?: string;
  label: (p: Party) => string;
  onGoToExpense: (stageId: string | undefined, costId: string) => void;
  onGoToOrders: () => void;
  onGoToApplication: () => void;
  onGoToApplicationBasis: () => void;
  statementNotes?: StatementNotes;
  onStatementNotesChange?: (notes: StatementNotes) => void;
  isGuest?: boolean;
  calculation?: LitigationCalculation;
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

function SettlementFormulaBlock({ formula, parts }: { formula: string; parts?: FormulaParts }) {
  if (!parts) {
    return (
      <p className="break-words rounded-md border border-slate-200/80 bg-slate-50 px-3 py-2 text-sm leading-relaxed tabular-nums text-slate-800" aria-label="상환액 산식">
        상환액 산식 = {formula}
      </p>
    );
  }
  const hasMultipleParts = Number(Boolean(parts.forward)) + Number(Boolean(parts.reverse)) + Number(Boolean(parts.application)) > 1;
  const reverseText = parts.reverse ? ` − ${parts.reverse.includes(' + ') ? `(${parts.reverse})` : parts.reverse}` : '';
  const applicationText = parts.application ? ` + ${parts.application}` : '';

  return (
    <div className="rounded-md border border-slate-200/80 bg-slate-50 px-3 py-2 text-sm leading-relaxed tabular-nums" aria-label="상환액 산식">
      <span className="font-medium text-slate-600">상환액 산식 = </span>
      {parts.negative && <span className="font-medium text-slate-700">−(</span>}
      <span className={`${hasMultipleParts ? 'mt-0.5 block pl-2' : ''} break-words text-slate-800`}>{parts.forward || '0'}</span>
      {reverseText && (
        <span className={`${hasMultipleParts ? 'mt-0.5 block pl-2' : ''} break-words text-rose-800`}>{reverseText}</span>
      )}
      {applicationText && (
        <span className={`${hasMultipleParts ? 'mt-0.5 block pl-2' : ''} break-words text-blue-800`}>{applicationText}</span>
      )}
      {parts.negative && <span className="font-medium text-slate-700">)</span>}
    </div>
  );
}

const groupStyles: Record<SettlementDetailGroup['id'], { header: string; badge: string; subtotal: string }> = {
  forward: {
    header: 'bg-slate-100/80 text-slate-800',
    badge: 'bg-slate-700 text-white',
    subtotal: 'bg-slate-50 text-slate-900',
  },
  reverse: {
    header: 'bg-rose-50/80 text-rose-950',
    badge: 'bg-rose-700 text-white',
    subtotal: 'bg-rose-50/50 text-rose-950',
  },
  application: {
    header: 'bg-blue-50/80 text-blue-950',
    badge: 'bg-blue-700 text-white',
    subtotal: 'bg-blue-50/40 text-blue-950',
  },
};

function SettlementDetails({ rows, label, groups }: { groups: SettlementDetailGroup[]; rows: Settlement[]; label: (p: Party) => string }) {
  const row = rows[0];
  const recipients = rows.map(item => label(item.receiver)).join(', ');
  return <details className="group text-left">
    <summary aria-label={rows.map(item => label(item.a) + ' · ' + label(item.b)).join(', ') + ' 계산 상세'} className="cursor-pointer whitespace-nowrap text-sm font-semibold text-blue-700 hover:text-blue-900">계산 상세</summary>
    {rows.length > 1 && <p className="mt-2 text-sm text-slate-600">아래 금액은 각 당사자 관계별 금액입니다.</p>}
    {groups.length > 0 && (
      <div className="mt-2.5 space-y-3">
        {groups.map(group => {
          const style = groupStyles[group.id];
          return (
            <div key={group.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className={`flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-1.5 text-xs ${style.header}`}>
                <div className="flex items-center gap-1.5 font-semibold">
                  <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-bold ${style.badge}`}>
                    {group.code} ({group.sign})
                  </span>
                  <span>{group.title}</span>
                </div>
                <span className="text-slate-600">{group.direction}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-xs">
                  <thead className="bg-slate-50/80 text-slate-600">
                    <tr>
                      <th scope="col" className="border-b border-slate-200 px-3 py-1.5 text-left font-semibold">심급 · 비목</th>
                      <th scope="col" className="border-b border-l border-slate-200 px-3 py-1.5 text-right font-semibold whitespace-nowrap">산입액</th>
                      <th scope="col" className="border-b border-l border-slate-200 px-3 py-1.5 text-left font-semibold">배분 · 귀속 / 근거</th>
                      <th scope="col" className="border-b border-l border-slate-200 px-3 py-1.5 text-right font-semibold whitespace-nowrap">부담률</th>
                      <th scope="col" className="border-b border-l border-slate-200 px-3 py-1.5 text-right font-semibold whitespace-nowrap">산출액(참고)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.items.map(item => (
                      <tr key={item.key} className="border-b border-slate-100 align-top hover:bg-slate-50/50">
                        <th scope="row" className="px-3 py-2 text-left font-medium text-slate-800">
                          <span className="mr-1.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">{item.stage}</span>
                          <span>{item.kind}</span>
                        </th>
                        <td className="border-l border-slate-100 px-3 py-2 text-right tabular-nums whitespace-nowrap text-slate-700">
                          {won(item.inputAmount)}
                        </td>
                        <td className="border-l border-slate-100 px-3 py-2 text-slate-600">
                          {item.allocationParts.length > 0 && (
                            <div className="space-y-0.5 text-slate-700">
                              {item.allocationParts.map((part, idx) => (
                                <div key={idx} className="tabular-nums">{part}</div>
                              ))}
                            </div>
                          )}
                          <div className={item.allocationParts.length > 0 ? 'mt-0.5 text-[11px] text-slate-400' : 'text-slate-600'}>
                            {item.orderBasis}
                          </div>
                        </td>
                        <td className="border-l border-slate-100 px-3 py-2 text-right font-medium tabular-nums whitespace-nowrap text-slate-800">
                          <span className="sr-only">부담률 </span>{item.burdenRate}
                        </td>
                        <td className="border-l border-slate-100 px-3 py-2 text-right font-semibold tabular-nums whitespace-nowrap text-slate-900">
                          {readableWon(item.amount)}
                        </td>
                      </tr>
                    ))}
                    <tr className={`border-t border-slate-200 font-semibold ${style.subtotal}`}>
                      <th scope="row" colSpan={4} className="px-3 py-1.5 text-left">
                        {group.code} 소계
                      </th>
                      <td className="border-l border-slate-200 px-3 py-1.5 text-right tabular-nums whitespace-nowrap">
                        {readableWon(group.subtotal)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>
    )}
    <dl className="mt-3 space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5"><dt>A · 피신청인이 신청인에게 부담할 본안비용</dt><dd className="break-all font-medium tabular-nums text-slate-900">{readableWon(row.forward)}</dd></div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5"><dt>B · 신청인이 피신청인에게 부담할 본안비용</dt><dd className="break-all font-medium tabular-nums text-rose-900">{readableWon(row.reverse)}{row.respondentRecoveryExcluded ? ' (판결 주문상 상환 없음)' : row.respondentAssumedZero ? ' (미입력 · 0원 반영)' : ''}</dd></div>
      {!row.offset && <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-t border-slate-200 pt-1.5"><dt>본안 차액 · A − B (신청인 기준)</dt><dd className="break-all font-medium tabular-nums text-slate-900">{readableWon(row.net)}</dd></div>}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5"><dt>C · 소송비용확정신청비용 중 {row.applicationUnallocated ? '산출된 부담액' : '피신청인 부담액'}</dt><dd className="break-all font-medium tabular-nums text-blue-900">{readableWon(row.applicationAmount)}</dd></div>
      {row.offset ? <>
        <div className="flex justify-between"><dt>A + C · 10원 미만 버림</dt><dd>{money(row.offset.forward)}</dd></div>
        <div className="flex justify-between"><dt>B · 10원 미만 버림</dt><dd>{money(row.offset.reverse)}</dd></div>
        <div className="flex justify-between border-t pt-1 font-semibold"><dt>상계 후 차액 (신청인 기준)</dt><dd>{money(row.combinedAmount)}</dd></div>
      </> : <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5"><dt>정산 차액 · A − B + C (신청인 기준)</dt><dd className="break-all font-semibold tabular-nums text-slate-900">{readableWon(row.combinedAmount)}{row.negative && ' (신청인 지급 방향)'}</dd></div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-t border-slate-200 pt-1.5"><dt>{row.applicationUnallocated ? '현재 산출액에서' : '최종 지급액에서만'} 1원 미만 버림</dt><dd className="break-all font-semibold tabular-nums text-slate-900">{row.payable.n === BigInt(0) ? (row.applicationUnallocated ? '현재 산출액 0원' : '지급할 금액 없음') : `${label(row.payer)} → ${recipients} ${rows.length > 1 ? '각 ' : ''}${money(row.payable)}`} · 절사액 {readableWon(row.discarded)}</dd></div>
      </>}
    </dl>
    <p className="mt-2 text-[13px] text-slate-500">중간 금액은 보기 쉽게 원 미만을 생략한 참고값입니다. 표시값끼리 계산하면 차이가 날 수 있으며, 실제 정산은 생략 전 정밀값으로 계산합니다.</p>
  </details>;
}

function AppliedOrdersBlock({ rows }: { rows: AppliedOrderSummaryRow[] }) {
  if (!rows.length) return null;
  return (
    <div className="mt-3">
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700">적용 부담주문</span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[540px] border-collapse text-sm" aria-label="적용 부담주문">
          <thead className="bg-slate-100/80 text-slate-700">
            <tr>
              <th scope="col" className="border-b border-slate-200 px-3 py-1.5 text-left text-xs font-semibold whitespace-nowrap">적용 비용</th>
              <th scope="col" className="border-b border-l border-slate-200 px-3 py-1.5 text-left text-xs font-semibold">당사자</th>
              <th scope="col" className="border-b border-l border-slate-200 px-3 py-1.5 text-left text-xs font-semibold whitespace-nowrap">근거 주문</th>
              <th scope="col" className="border-b border-l border-slate-200 px-3 py-1.5 text-right text-xs font-semibold whitespace-nowrap">부담 비율</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.key} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50/50">
                <th scope="row" className="px-3 py-2 text-left font-medium text-slate-900 whitespace-nowrap">
                  {row.target}
                </th>
                <td className="border-l border-slate-100 px-3 py-2 text-slate-800">
                  <span>{row.leftParties}</span>
                  <span className="mx-1.5 text-slate-400" aria-hidden="true">↔</span>
                  <span className="sr-only"> ↔ </span>
                  <span>{row.rightParties}</span>
                </td>
                <td className="border-l border-slate-100 px-3 py-2 text-slate-700 whitespace-nowrap">
                  <span>{row.orderSource}</span>
                  {row.orderScope && (
                    <span className={`ml-1.5 inline-block rounded border px-1.5 py-0.5 align-middle text-[11px] font-medium ${
                      row.orderScope === '소송총비용' || row.orderScope === '항소 이후 총비용'
                        ? 'border-blue-200 bg-blue-50 text-blue-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}>
                      {row.orderScope}
                    </span>
                  )}
                </td>
                <td className="border-l border-slate-100 px-3 py-2 text-right tabular-nums">
                  {row.applicantRate !== undefined && row.opponentRate !== undefined ? (
                    <span className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 whitespace-nowrap">
                      <span className={row.applicantRate === '0%' ? 'text-xs text-slate-400' : 'text-slate-700'}>
                        신청인 측 <strong className={row.applicantRate === '0%' ? 'font-normal' : 'font-semibold text-slate-900'}>{row.applicantRate}</strong>
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="sr-only"> · </span>
                      <span className={row.opponentRate === '0%' ? 'text-xs text-slate-400' : 'text-slate-700'}>
                        피신청인 측 <strong className={row.opponentRate === '0%' ? 'font-normal' : 'font-semibold text-slate-900'}>{row.opponentRate}</strong>
                      </span>
                    </span>
                  ) : row.burdenText === '각자 부담' ? (
                    <span className="inline-block rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-600">각자 부담</span>
                  ) : (
                    <span className="text-xs text-slate-700">{row.burdenText}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function renderSideSummaryCell(val: string) {
  if (val === '—' || val === '단독') {
    return <span className="text-xs font-normal text-slate-400">{val}</span>;
  }
  const sep = val.indexOf(' · ');
  if (sep !== -1) {
    const tag = val.slice(0, sep);
    const detail = val.slice(sep + 3);
    const detailClass = detail === '미입력'
      ? 'text-xs font-medium text-amber-700'
      : detail === '별도 산정'
        ? 'text-xs font-medium text-slate-500'
        : 'font-semibold tabular-nums text-slate-900';
    return (
      <span className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
        <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-600">{tag}</span>
        <span className="sr-only"> · </span>
        <span className={detailClass}>{detail}</span>
      </span>
    );
  }
  return <span className="text-xs font-medium text-slate-600">{val}</span>;
}

function partyCellClass(val: string) {
  if (/^-?[\d,]+$/.test(val)) return 'tabular-nums text-slate-800';
  if (val === '미입력') return 'text-xs font-medium text-amber-700';
  if (val === '—') return 'text-slate-400';
  return 'text-xs text-slate-500';
}

function ValueSummaryBlock({ table, parties }: { table: ValueSummaryTable; parties: Party[] }) {
  if (table.mode === 'parties') {
    const partyById = new Map(parties.map(p => [p.id, p]));
    const applicantSummaryRow = table.rows.find(r => r.sideSummary && r.partyId === 'applicant');
    const respondentSummaryRow = table.rows.find(r => r.sideSummary && r.partyId === 'respondent');
    const applicantRows = table.rows.filter(
      r => !r.sideSummary && partyById.has(r.partyId) && isApplicantSideParty(partyById.get(r.partyId)!),
    );
    const respondentRows = table.rows.filter(
      r => !r.sideSummary && partyById.has(r.partyId) && !isApplicantSideParty(partyById.get(r.partyId)!),
    );
    const commonClaimRows = table.rows.filter(r => !r.sideSummary && !partyById.has(r.partyId));
    const isAbsentCell = (val: string) => val.endsWith(' 미참여');
    const showSectionHeader = table.columns.length > 1;
    const rawGroups = groupValueSummaryColumns(table);
    const stageGroups = rawGroups.reduce<{
      nextIndex: number;
      items: (typeof rawGroups[number] & { startIndex: number })[];
    }>(
      (acc, group) => ({
        nextIndex: acc.nextIndex + group.cols.length,
        items: [...acc.items, { ...group, startIndex: acc.nextIndex }],
      }),
      { nextIndex: 0, items: [] },
    ).items;

    return <div className="mt-3">
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700">당사자별 소가</span>
        <span className="text-xs text-slate-500">(단위: 원)</span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="lc-party-values-table w-full min-w-[520px] border-collapse text-sm" aria-label="소송목적의 값">
          <colgroup>
            <col className="w-[30%]" />
            <col className="w-[20%]" />
            <col className="w-[30%]" />
            <col className="w-[20%]" />
          </colgroup>
          <thead className="bg-slate-100/80 text-slate-700">
            <tr>
              <th scope="col" className="border-b border-slate-200 px-3 py-2 text-left font-semibold">신청인 측</th>
              <th scope="col" className="border-b border-l border-slate-200 px-3 py-2 text-right font-semibold">소가</th>
              <th scope="col" className="lc-party-values-split border-b border-slate-200 px-3 py-2 text-left font-semibold">피신청인 측</th>
              <th scope="col" className="border-b border-l border-slate-200 px-3 py-2 text-right font-semibold">소가</th>
            </tr>
          </thead>
          <tbody>
            {stageGroups.flatMap(group => {
              const sectionNodes = group.cols.flatMap((col, localIdx) => {
                const colIndex = group.startIndex + localIdx;
                const appSummary = applicantSummaryRow?.cells[colIndex] ?? '—';
                const respSummary = respondentSummaryRow?.cells[colIndex] ?? '—';
                const hasSideSummaryRow = appSummary !== '—' || respSummary !== '—';
                const activeLeft = applicantRows.filter(r => !isAbsentCell(r.cells[colIndex]));
                const activeRight = respondentRows.filter(r => !isAbsentCell(r.cells[colIndex]));
                const absentGroups = new Map<string, string[]>();
                for (const row of [...applicantRows, ...respondentRows]) {
                  const val = row.cells[colIndex];
                  if (!isAbsentCell(val)) continue;
                  const names = absentGroups.get(val) ?? [];
                  names.push(row.partyName);
                  absentGroups.set(val, names);
                }
                const sectionCommon = commonClaimRows.filter(r => r.partyId.startsWith(`${col.key}:`));
                const rowCount = Math.max(activeLeft.length, activeRight.length);
                const bandTitle = col.claimLabel === '소가' ? col.stageLabel : `${col.stageLabel} · ${col.claimLabel}`;
                const claimTotal = table.claimTotals ? table.claimTotals[colIndex] : undefined;
                const hasNoteRow = sectionCommon.length > 0 || absentGroups.size > 0;

                return [
                  showSectionHeader && (
                    <tr key={`${col.key}:head`} className="lc-party-values-band border-t-2 border-slate-300 bg-slate-100/90 text-slate-800">
                      <th scope="colgroup" colSpan={4} className="px-3 py-1.5 text-left">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{bandTitle}</span>
                          {table.claimTotals ? (
                            <span className="text-xs font-medium text-slate-600 tabular-nums">
                              청구별 사건 소가{' '}
                              {claimTotal === null || claimTotal === undefined ? (
                                <span className="font-semibold text-amber-700">미입력</span>
                              ) : (
                                <strong className="font-semibold text-slate-900">{claimTotal.toLocaleString('ko-KR')}</strong>
                              )}
                            </span>
                          ) : group.total.span === 1 ? (
                            <span className="text-xs font-medium text-slate-600 tabular-nums">
                              {table.totalLabel}
                              {group.total.direct && table.totalLabel === '심급 전체 소가' && (
                                <span className="ml-1.5 inline-block rounded border border-slate-300/80 bg-white px-1.5 py-0.5 align-middle text-[11px] font-medium text-slate-600">
                                  직접 입력
                                </span>
                              )}{' '}
                              {group.total.amount === null ? (
                                <span className="font-semibold text-amber-700">확인 필요</span>
                              ) : (
                                <strong className="font-semibold text-slate-900">{group.total.amount.toLocaleString('ko-KR')}</strong>
                              )}
                            </span>
                          ) : null}
                        </div>
                      </th>
                    </tr>
                  ),
                  ...Array.from({ length: rowCount }, (_, idx) => {
                    const left = activeLeft[idx];
                    const right = activeRight[idx];
                    const leftVal = left ? left.cells[colIndex] : '';
                    const rightVal = right ? right.cells[colIndex] : '';
                    return (
                      <tr key={`${col.key}:row:${idx}`} className="border-b border-slate-100 hover:bg-slate-50/50">
                        <th scope="row" className="px-3 py-1.5 text-left font-medium text-slate-800">{left?.partyName ?? ''}</th>
                        <td className={`border-l border-slate-100 px-3 py-1.5 text-right ${left ? partyCellClass(leftVal) : ''}`}>{leftVal}</td>
                        <th scope="row" className="lc-party-values-split px-3 py-1.5 text-left font-medium text-slate-800">{right?.partyName ?? ''}</th>
                        <td className={`border-l border-slate-100 px-3 py-1.5 text-right ${right ? partyCellClass(rightVal) : ''}`}>{rightVal}</td>
                      </tr>
                    );
                  }),
                  hasSideSummaryRow && (
                    <tr key={`${col.key}:side`} className="border-t border-slate-200 bg-slate-50/90">
                      <th scope="row" className="px-3 py-1.5 text-left text-xs font-bold text-slate-700">소계</th>
                      <td className="border-l border-slate-200/80 px-3 py-1.5 text-right">{renderSideSummaryCell(appSummary)}</td>
                      <th scope="row" className="lc-party-values-split px-3 py-1.5 text-left text-xs font-bold text-slate-700">소계</th>
                      <td className="border-l border-slate-200/80 px-3 py-1.5 text-right">{renderSideSummaryCell(respSummary)}</td>
                    </tr>
                  ),
                  hasNoteRow && (
                    <tr key={`${col.key}:note`} className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-600">
                      <td colSpan={4} className="px-3 py-1.5 text-left">
                        <div className="space-y-1">
                          {sectionCommon.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-slate-700">공통 청구</span>
                              {sectionCommon.map(row => {
                                const cleanName = row.partyName.replace(/\s*\(공통 청구\)$/, '');
                                return (
                                  <span
                                    key={row.partyId}
                                    className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700"
                                  >
                                    <span>{cleanName}</span>
                                    <strong className="font-semibold tabular-nums text-slate-900">{row.cells[colIndex]}</strong>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                          {absentGroups.size > 0 && (
                            <div className="text-xs text-slate-500">
                              {[...absentGroups.entries()].map(([status, names]) => `${status}: ${names.join(', ')}`).join(' · ')}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  ),
                ];
              });

              const showSingleTotal = table.columns.length === 1;
              const showGroupTotal =
                table.columns.length > 1 &&
                (group.total.span > 1 ||
                  (group.total.span === 1 &&
                    Boolean(table.claimTotals) &&
                    group.total.amount !== table.claimTotals![group.startIndex]));

              if (showSingleTotal) {
                sectionNodes.push(
                  <tr key={`${group.total.key}:total`} className="border-t-2 border-slate-300 bg-slate-100/90 font-bold text-slate-900">
                    <td colSpan={4} className="px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {table.totalLabel}
                          {group.total.direct && table.totalLabel === '심급 전체 소가' && (
                            <span className="ml-1.5 inline-block rounded border border-slate-300/80 bg-white px-1.5 py-0.5 align-middle text-[11px] font-medium text-slate-600">
                              직접 입력
                            </span>
                          )}
                        </span>
                        <span className={group.total.amount === null ? 'text-xs font-semibold text-amber-700' : 'tabular-nums'}>
                          {group.total.amount === null ? '확인 필요' : group.total.amount.toLocaleString('ko-KR')}
                        </span>
                      </div>
                    </td>
                  </tr>,
                );
              } else if (showGroupTotal) {
                sectionNodes.push(
                  <tr key={`${group.total.key}:total`} className="border-t border-slate-300 bg-slate-100/90 font-bold text-slate-900">
                    <td colSpan={4} className="px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {group.stageLabel} 전체 소가
                          {group.total.combineMode && (
                            <span className="ml-1.5 inline-block rounded border border-slate-300/80 bg-white px-1.5 py-0.5 align-middle text-[11px] font-medium text-slate-600">
                              {group.total.combineMode}
                            </span>
                          )}
                          {group.total.direct && (
                            <span className="ml-1.5 inline-block rounded border border-slate-300/80 bg-white px-1.5 py-0.5 align-middle text-[11px] font-medium text-slate-600">
                              직접 입력
                            </span>
                          )}
                        </span>
                        <span className={group.total.amount === null ? 'text-xs font-semibold text-amber-700' : 'tabular-nums'}>
                          {group.total.amount === null ? '확인 필요' : group.total.amount.toLocaleString('ko-KR')}
                        </span>
                      </div>
                    </td>
                  </tr>,
                );
              }

              return sectionNodes;
            })}
          </tbody>
        </table>
      </div>
    </div>;
  }

  return <div className="mt-3">
    <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
      <span className="text-xs font-semibold text-slate-700">소송목적의 값</span>
      <span className="text-xs text-slate-500">(단위: 원)</span>
    </div>
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[460px] border-collapse text-sm" aria-label="소송목적의 값">
        <thead className="bg-slate-100/80 text-slate-700">
          <tr>
            <th scope="col" className="border-b border-slate-200 px-3 py-2 text-left font-semibold">구분</th>
            {table.columns.map(col => (
              <th key={col.key} scope="col" className="border-b border-l border-slate-200 px-3 py-2 text-right font-semibold">{col.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map(row => {
            const isTotal = row.label.startsWith('합계');
            return (
              <tr key={row.label} className={isTotal ? 'border-t-2 border-slate-300 bg-slate-100/90 font-bold text-slate-900' : 'border-b border-slate-100'}>
                <th scope="row" className={`px-3 ${isTotal ? 'py-2' : 'py-1.5'} text-left`}>{row.label}</th>
                {row.cells.map((val, i) => (
                  <td key={table.columns[i].key} className={`border-l ${isTotal ? 'border-slate-200 py-2' : 'border-slate-100 py-1.5'} px-3 text-right tabular-nums ${val === null ? 'text-slate-400' : ''}`}>
                    {val === null ? '—' : num(val)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  </div>;
}

function StatementTextEditor({ title, initialText, requireText = false, onApply, onCancel, onReset, onDelete, onSaveToLibrary }: {
  title: string; initialText: string; requireText?: boolean;
  onApply: (text: string) => void; onCancel: () => void; onReset?: () => void; onDelete?: () => void;
  onSaveToLibrary?: (text: string) => void;
}) {
  const [draft, setDraft] = useState(initialText);
  const trimmed = draft.trim();
  const canApply = draft.length <= statementTextLimit && (!requireText || Boolean(trimmed));
  const submit = () => {
    if (!canApply) {
      onCancel();
      return;
    }
    if (draft === initialText) onCancel();
    else onApply(trimmed);
  };
  return <div className="space-y-2 px-3 py-2" onBlur={event => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    submit();
  }}>
    <textarea aria-label={title} value={draft} onChange={event => setDraft(event.target.value)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
      autoFocus rows={3} maxLength={statementTextLimit} className="block w-full rounded-md border border-blue-400 bg-white p-2 text-sm text-slate-900" />
    <div onMouseDown={event => event.preventDefault()}
      className="flex flex-wrap items-center gap-2 text-xs font-semibold">
      <button type="button" disabled={!canApply} onClick={submit}
        className="lc-primary rounded px-2.5 py-1 text-white disabled:opacity-50">확인</button>
      <button type="button" onClick={onCancel}
        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50">취소</button>
      {onSaveToLibrary && <button type="button" disabled={!trimmed} onClick={() => onSaveToLibrary(trimmed)}
        className="rounded border border-emerald-600/40 bg-emerald-50 px-2.5 py-1 text-emerald-800 hover:bg-emerald-100 disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400">라이브러리 추가</button>}
      {onReset && <button type="button" onClick={onReset} className="ml-auto text-blue-700">자동 문구로 되돌리기</button>}
      {onDelete && <button type="button" onClick={onDelete} className={onReset ? 'text-red-700' : 'ml-auto text-red-700'}>삭제</button>}
    </div>
  </div>;
}

export function CostReview({ preview, onPreviewChange, parties, stages, applicationCosts, applicationCourt, applicationCaseNumber, label, onGoToExpense,
  onGoToOrders, onGoToApplication, onGoToApplicationBasis, statementNotes, onStatementNotesChange, isGuest = false, calculation: suppliedCalculation }: Props) {
  const [localPreview, setLocalPreview] = useState(false);
  const showStatementModal = preview ?? localPreview;
  const setShowStatementModal = onPreviewChange ?? setLocalPreview;
  const [activeEdit, setActiveEdit] = useState<string | null>(null);
  const [footnoteLibraryModal, setFootnoteLibraryModal] = useState<FootnoteLibraryModalInitialView | null>(null);
  const calculation = useMemo(
    () => suppliedCalculation ?? calculateLitigationCosts(parties, stages, applicationCosts),
    [suppliedCalculation, parties, stages, applicationCosts],
  );
  const statement = useMemo(() => buildStatementNotes(parties, calculation, label, statementNotes),
    [parties, calculation, label, statementNotes]);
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
  const partial = hasPartialCounter(stages);
  const { main, application, settlements } = calculation;
  const applicationUnallocated = Boolean(application.unallocatedRelations?.size);
  const { lines, errors } = main;
  const issuesByError = new Map(main.expenseIssues.map(issue => [issue.errorIndex, issue]));
  const report = buildSettlementReport(calculation);
  const applicants = parties.filter(p => p.group === '신청인');
  const respondents = parties.filter(p => p.group === '피신청인');
  const others = parties.filter(p => p.group === '신청외');
  const hasExpenses = !!main.expenses.length || !!application.expenses.length;
  const { twoColumns, stageRows, applicationRows, customFootnotes } = statement;
  const valueTable = buildValueSummaryTable(stages, calculation.stageResults, parties, label);

  const mainCaseNumbers = formatStatementCaseNumbers(stages);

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
  const editableText = (id: string, title: string, text: string, fillCell = false) => onStatementNotesChange ? (
    <button type="button" aria-label={title + ' 편집'} onClick={() => setActiveEdit(id)}
      className={`block min-h-8 w-full cursor-text whitespace-pre-wrap break-words rounded-sm px-3 py-2 text-left hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500 ${fillCell ? 'after:absolute after:inset-0' : ''}`}>
      {text}
    </button>
  ) : <div className="whitespace-pre-wrap break-words px-3 py-2">{text}</div>;
  const renderStatementText = (entry: StatementText, title: string) => {
    if (activeEdit === entry.id) return <StatementTextEditor key={entry.id}
      title={title} initialText={entry.text} onCancel={() => setActiveEdit(null)}
      onApply={text => updateOverride(entry, text)} onReset={entry.edited ? () => updateOverride(entry) : undefined} />;
    return <>
      {editableText(entry.id, title, entry.text || '—', true)}
      {entry.needsReview && <p className="px-3 pb-1 text-xs font-medium text-amber-800">산출 근거 변경 · 문구 확인 필요</p>}
    </>;
  };

  const subtotalRow = (title: string, applicant: bigint, respondent: bigint, invalid: boolean, remark: StatementText) => (
    <tr key={remark.id} className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
      <th scope="row" colSpan={2} className="w-px whitespace-nowrap px-3 py-2 text-left">{title}</th>
      {twoColumns ? <>
        <td className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-2 text-right tabular-nums">{invalid ? '확인 필요' : won(applicant)}</td>
        <td className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-2 text-right tabular-nums">{invalid ? '확인 필요' : won(respondent)}</td>
      </> : (
        <td className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-2 text-right tabular-nums">{invalid ? '확인 필요' : won(applicant)}</td>
      )}
      <td className="relative w-full border-l border-slate-200 p-0 text-sm font-normal text-slate-600">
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
          {(!!lines.length || !!application.lines.length) && (
            <button
              type="button"
              onClick={() => setShowStatementModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 shadow-xs hover:bg-blue-100 hover:text-blue-800 transition cursor-pointer disabled:opacity-50"
            >
              소송비용계산서 미리보기
            </button>
          )}
        </div>
      </div>

      {hasExpenses && <div className="lc-report" aria-label="인정 비용 요약">
        <div><span>신청인 측 인정액</span><strong>{won(calculation.totals.applicant)}</strong></div>
        <div><span>피신청인 측 인정액</span><strong>{won(calculation.totals.respondent)}</strong></div>
        <div><span>인정액 합계 · 부담률 적용 전</span><strong>{won(calculation.totals.applicant + calculation.totals.respondent)}</strong></div>
        <div>{calculation.errors.length || settlements.some(row => row.missing) ? '확인 필요 · 일부 내역 제외' :
          applicationUnallocated ? '신청비용 미배분' : '계산 완료'}
          {!!settlements.length && <button type="button" className="underline" onClick={() =>
            document.getElementById('lc-settlements')?.scrollIntoView({ block: 'start' })}>상환액 보기 ↓</button>}
        </div>
      </div>}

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
                  <span className="font-semibold">{printedLevel} 소가 :</span>{' '}
                  {combined === null ? '입력 확인 필요' : won(combined)}
                  {s.counter && (
                    <span className="text-slate-600">
                      {' '}(본소 {soga === null ? '미입력' : num(soga)} / {isNewAppealCounter(s) ? '신규 반소' : '반소'} {counterSoga === null ? '미입력' : num(counterSoga)}
                      {s.counterFeeMode && ` · ${s.counterFeeMode}`})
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
            <AppliedOrdersBlock rows={buildAppliedOrderSummary(stages, parties, label)} />
          )}
          {valueTable && <ValueSummaryBlock table={valueTable} parties={parties} />}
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
                <th scope="col" rowSpan={twoColumns ? 2 : 1} className="w-px whitespace-nowrap px-3 py-2 text-left">심급</th>
                <th scope="col" rowSpan={twoColumns ? 2 : 1} className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-2 text-left">비목</th>
                {twoColumns ? (
                  <th scope="colgroup" colSpan={2} className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-1.5 text-center">비용액</th>
                ) : (
                  <th scope="col" className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-2 text-right">비용액</th>
                )}
                <th scope="col" rowSpan={twoColumns ? 2 : 1} className="w-full whitespace-nowrap border-l border-slate-200 px-3 py-2 text-left">비고 (산출 근거)</th>
              </tr>
              {twoColumns && (
                <tr className="border-t border-slate-200">
                  <th scope="col" className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-1.5 text-right">신청인</th>
                  <th scope="col" className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-1.5 text-right">피신청인</th>
                </tr>
              )}
            </thead>
            <tbody>
              {stageRows.flatMap(({ stage, level, rows, totals, subtotal }) => [
                ...rows.map((row, index) => (
                  <tr key={`${stage.id}:${row.key}:${index}`} className="border-t border-slate-200 align-top">
                    {index === 0 && (
                      <th scope="rowgroup" rowSpan={rows.length} className="w-px whitespace-nowrap px-3 py-2.5 text-left font-medium text-slate-700">
                        {level}
                      </th>
                    )}
                    <th scope="row" className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-2.5 text-left font-medium text-slate-900">{row.label}</th>
                    {twoColumns ? <>
                      <td className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-2.5 text-right tabular-nums">
                        {row.applicant ? won(row.applicant.recognized) : '—'}
                      </td>
                      <td className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-2.5 text-right tabular-nums">
                        {row.respondent ? won(row.respondent.recognized) : '—'}
                      </td>
                    </> : (
                      <td className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-2.5 text-right tabular-nums">
                        {won((row.applicant ?? row.respondent)!.recognized)}
                      </td>
                    )}
                    <td className="relative w-full min-w-[260px] break-words border-l border-slate-200 p-0 text-sm leading-relaxed text-slate-600">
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
                    <th scope="rowgroup" rowSpan={application.expenses.length} className="w-px whitespace-nowrap px-3 py-2.5 text-left font-medium text-slate-700">
                      소송비용<br />확정신청
                    </th>
                  )}
                  <th scope="row" className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-2.5 text-left font-medium text-slate-900">
                    {expense.cost.title || expense.cost.kind}
                  </th>
                  <td className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-2.5 text-right tabular-nums">{won(expense.recognized)}</td>
                  {twoColumns && <td className="w-px whitespace-nowrap border-l border-slate-200 px-3 py-2.5 text-right text-slate-400">—</td>}
                  <td className="relative w-full min-w-[260px] break-words border-l border-slate-200 p-0 text-sm leading-relaxed text-slate-600">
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
      {!!settlements.length && <div id="lc-settlements" className="space-y-2.5 scroll-mt-40" aria-label="최종 상환액 및 계산 내역">
        <h3 className={heading}>
          {settlementSectionTitle(parties, report, applicationUnallocated)}{' '}
          <span className="text-sm font-normal text-slate-500">(최종 상환액 및 계산 내역)</span>
        </h3>
        {partial && <p className="text-sm text-slate-700">{calculation.roundingDescription}</p>}
        {settlements.some(row => !row.missing && row.respondentAssumedZero) && (
          <p role="status" className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <strong className="font-semibold text-slate-800">피신청인 지출 비용 미입력 (0원 반영)</strong> · 상계할 비용이 있으면 ① 단계에서 입력하세요.
          </p>
        )}
        <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200">
          {report.map(({ rows, formula, formulaParts }, index) => {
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
              {!row.missing && formula && <SettlementFormulaBlock formula={formula} parts={formulaParts} />}
              {!row.missing && <SettlementDetails rows={rows} label={label} groups={buildSettlementDetailGroups(calculation, rows, label)} />}
            </li>;
          })}
        </ol>
      </div>}

      {(onStatementNotesChange || customFootnotes.length > 0) && (
        <section aria-label="주석" className="space-y-2 border-t border-slate-200 pt-3 text-[13px] leading-relaxed text-slate-600">
          {customFootnotes.length > 0 && (
            <ol className="list-decimal space-y-2 pl-5">
              {customFootnotes.map((note, index) => {
                const id = 'custom:' + note.id;
                const title = `직접 작성한 주석 ${index + 1}`;
                return <li key={id}>{activeEdit === id ? (
                  <StatementTextEditor title={title} initialText={note.text} requireText
                    onCancel={() => setActiveEdit(null)}
                    onApply={text => updateCustomFootnotes(customFootnotes.map(item => item.id === note.id ? { ...item, text } : item))}
                    onSaveToLibrary={isGuest ? undefined : text => {
                      updateCustomFootnotes(customFootnotes.map(item => item.id === note.id ? { ...item, text } : item));
                      setFootnoteLibraryModal({ mode: 'create', content: text, autoInsert: false });
                    }}
                    onDelete={() => updateCustomFootnotes(customFootnotes.filter(item => item.id !== note.id))} />
                ) : editableText(id, title, note.text)}</li>;
              })}
            </ol>
          )}
          {onStatementNotesChange && (activeEdit === 'new-footnote' ? (
            <StatementTextEditor title="새 주석" initialText="" requireText onCancel={() => setActiveEdit(null)}
              onApply={text => updateCustomFootnotes([...customFootnotes, { id: crypto.randomUUID(), text }])}
              onSaveToLibrary={isGuest ? undefined : text => {
                setActiveEdit(null);
                setFootnoteLibraryModal({ mode: 'create', content: text, autoInsert: true });
              }} />
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              {customFootnotes.length < customFootnoteLimit && (
                <button type="button" onClick={() => setActiveEdit('new-footnote')}
                  className="font-semibold text-blue-700 disabled:text-slate-400">주석 추가</button>
              )}
              <button type="button" onClick={() => setFootnoteLibraryModal({ mode: 'browse' })}
                className="font-semibold text-emerald-700 hover:text-emerald-900">라이브러리에서 찾기</button>
            </div>
          ))}
        </section>
      )}

      {footnoteLibraryModal && onStatementNotesChange && (
        <FootnoteLibraryModal
          initialView={footnoteLibraryModal}
          isGuest={isGuest}
          existingTexts={customFootnotes.map(note => note.text.trim()).filter(Boolean)}
          canInsertMore={customFootnoteLimit > customFootnotes.length}
          onInsert={text => updateCustomFootnotes([...customFootnotes, { id: crypto.randomUUID(), text }])}
          onClose={() => setFootnoteLibraryModal(null)}
        />
      )}

      {/* PDF 인쇄 / 미리보기 모달 */}
      {showStatementModal && (
        <CostStatementModal
          parties={parties}
          stages={stages}
          applicationCosts={applicationCosts}
          applicationCourt={applicationCourt}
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
