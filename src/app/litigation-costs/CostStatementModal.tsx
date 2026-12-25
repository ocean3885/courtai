'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  type Cost,
  type Party,
  type Stage,
  type StatementNotes,
} from './caseInput';
import { reviewScopeValues } from './appealValues';
import { isNewAppealCounter } from './appealCounter';
import { money } from './costReview';
import { hasPartialCounter } from './calculationSupport';
import { calculateLitigationCosts, type LitigationCalculation } from './litigationCalculation';
import { unallocatedApplicationNotice } from './applicationCosts';
import { buildSettlementReport, type FormulaParts } from './settlementReport';
import { buildCostStatementHwpx, costStatementHwpxFilename } from './costStatementHwpx';
import { buildStatementNotes, type StatementText } from './statementNotes';
import {
  buildStatementBurdenLines,
  buildValueSummaryTable,
  formatStatementApplicantLabel,
  formatStatementCaseNumbers,
  groupValueSummaryColumns,
  offsetSummary, partialPartySummary, partialStatementIssue,
  settlementSectionTitle,
  subjectParticle,
  type ValueSummaryTable,
} from './statementPresentation';

type Props = {
  parties: Party[];
  stages: Stage[];
  applicationCosts: Cost[];
  applicationCourt?: string;
  applicationCaseNumber?: string;
  label: (p: Party) => string;
  onClose: () => void;
  calculation?: LitigationCalculation;
  statementNotes?: StatementNotes;
};

function formatWon(n: bigint | number): string {
  return BigInt(n).toLocaleString('ko-KR');
}
const formatAppealWon = (value: string, selected: boolean): string =>
  !selected ? '0원' : /^\d{1,16}$/.test(value) ? `${formatWon(BigInt(value))}원` : '미입력';

function PrintableSettlementFormula({ formula, parts }: { formula: string; parts?: FormulaParts }) {
  if (!parts) {
    return <p className="break-words pl-4 text-xs tabular-nums text-slate-800" aria-label="상환액 산식">= {formula}</p>;
  }
  const hasMultipleParts = Number(Boolean(parts.forward)) + Number(Boolean(parts.reverse)) + Number(Boolean(parts.application)) > 1;
  const reverseText = parts.reverse ? ` − ${parts.reverse.includes(' + ') ? `(${parts.reverse})` : parts.reverse}` : '';
  const applicationText = parts.application ? ` + ${parts.application}` : '';
  return (
    <div className="pl-4 text-xs leading-relaxed tabular-nums text-slate-800" aria-label="상환액 산식">
      <span>= </span>
      {parts.negative && <span>−(</span>}
      <span className={hasMultipleParts ? 'block pl-2 break-words' : 'break-words'}>{parts.forward || '0'}</span>
      {reverseText && <span className={hasMultipleParts ? 'block pl-2 break-words' : 'break-words'}>{reverseText}</span>}
      {applicationText && <span className={hasMultipleParts ? 'block pl-2 break-words' : 'break-words'}>{applicationText}</span>}
      {parts.negative && <span>)</span>}
    </div>
  );
}

function PrintableValueTable({ table }: { table: ValueSummaryTable }) {
  const cell = 'border border-black px-2 py-1';
  if (table.mode === 'parties') {
    const stageGroups = groupValueSummaryColumns(table);
    const hasGroupedHeader = stageGroups.some(group => group.total.span > 1);
    return <div className="mt-3">
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold">1) 소송목적의 값</span>
        <span className="text-[11px] text-slate-600">(단위: 원)</span>
      </div>
      <table className="w-full border-collapse border border-black text-xs" aria-label="소송목적의 값">
        <thead>
          {hasGroupedHeader ? <>
            <tr className="bg-slate-50">
              <th scope="col" rowSpan={2} className={cell + ' whitespace-nowrap text-left align-middle'}>구분</th>
              {stageGroups.map(group => group.total.span === 1 ? (
                <th key={group.cols[0].key} scope="col" rowSpan={2} className={cell + ' whitespace-nowrap text-right align-middle'}>
                  {group.cols[0].stageLabel} {group.cols[0].claimLabel}
                </th>
              ) : (
                <th key={group.total.key} scope="colgroup" colSpan={group.total.span} className={cell + ' whitespace-nowrap text-center'}>
                  {group.stageLabel}
                </th>
              ))}
            </tr>
            <tr className="bg-slate-50">
              {stageGroups.flatMap(group => group.total.span > 1 ? group.cols.map(col => (
                <th key={col.key} scope="col" className={cell + ' whitespace-nowrap text-right font-semibold'}>
                  {col.claimLabel}
                </th>
              )) : [])}
            </tr>
          </> : (
            <tr className="bg-slate-50">
              <th scope="col" className={cell + ' whitespace-nowrap text-left'}>구분</th>
              {table.columns.map(col => (
                <th key={col.key} scope="col" className={cell + ' whitespace-nowrap text-right'}>{col.stageLabel} {col.claimLabel}</th>
              ))}
            </tr>
          )}
        </thead>
        <tbody>
          {table.rows.map(row => (
            <tr key={row.sideSummary ? `side:${row.partyId}` : `party:${row.partyId}`}
              className={row.sideSummary ? 'bg-slate-100/80 font-bold' : undefined}>
              <th scope="row" className={`${cell} whitespace-nowrap text-left ${row.sideSummary ? '' : row.indented ? 'pl-5 font-normal' : 'font-normal'}`}>{row.partyName}</th>
              {row.cells.map((val, i) => {
                const muted = !row.sideSummary && !/^-?[\d,]+$/.test(val) && val !== '미입력';
                const sideMuted = row.sideSummary && (val === '—' || val === '단독');
                return (
                  <td key={table.columns[i].key} className={`${cell} whitespace-nowrap text-right tabular-nums ${muted || sideMuted ? 'font-normal text-slate-500' : ''}`}>
                    {val}
                  </td>
                );
              })}
            </tr>
          ))}
          {table.claimTotals && <tr className="border-t-2 border-black bg-slate-50/70">
            <th scope="row" className={cell + ' whitespace-nowrap text-left font-semibold'}>청구별 사건 소가</th>
            {table.claimTotals.map((value, i) => <td key={table.columns[i].key} className={cell + ' whitespace-nowrap text-right tabular-nums'}>
              {value === null ? '미입력' : value.toLocaleString('ko-KR')}
            </td>)}
          </tr>}
          <tr className={`${table.claimTotals ? '' : 'border-t-2 border-black '}bg-slate-100/90 font-bold`}>
            <th scope="row" className={cell + ' whitespace-nowrap text-left'}>{table.totalLabel}</th>
            {table.totals.map(total => (
              <td key={total.key} colSpan={total.span} className={`${cell} whitespace-nowrap tabular-nums ${total.span > 1 ? 'text-center' : 'text-right'}`}>
                {total.direct && table.totalLabel === '심급 전체 소가' && <span className="mr-1 text-[10px] font-normal text-slate-600">(직접 입력)</span>}
                {total.span > 1 && total.combineMode && <span className="mr-1 text-[10px] font-normal text-slate-600">[{total.combineMode}]</span>}
                {total.amount === null ? '확인 필요' : total.amount.toLocaleString('ko-KR')}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>;
  }

  return <div className="mt-3">
    <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
      <span className="font-semibold">1) 소송목적의 값</span>
      <span className="text-[11px] text-slate-600">(단위: 원)</span>
    </div>
    <table className="w-full border-collapse border border-black text-xs" aria-label="소송목적의 값">
      <thead>
        <tr className="bg-slate-50">
          <th scope="col" className={cell + ' whitespace-nowrap text-left'}>구분</th>
          {table.columns.map(col => <th key={col.key} scope="col" className={cell + ' whitespace-nowrap text-right'}>{col.label}</th>)}
        </tr>
      </thead>
      <tbody>
        {table.rows.map(row => (
          <tr key={row.label} className={row.label.startsWith('합계') ? 'border-t-2 border-black bg-slate-100/90 font-bold' : ''}>
            <td className={cell + ' whitespace-nowrap'}>{row.label}</td>
            {row.cells.map((val, i) => (
              <td key={table.columns[i].key} className={cell + ' whitespace-nowrap text-right tabular-nums'}>
                {val === null ? '-' : formatWon(val)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>;
}

export function CostStatementModal({
  parties,
  stages,
  applicationCosts,
  applicationCaseNumber,
  label,
  onClose,
  calculation: suppliedCalculation,
  statementNotes,
}: Props) {
  const [caseNumberOverride, setCaseNumber] = useState<string | null>(null);
  const caseNumber = caseNumberOverride ?? applicationCaseNumber ?? '';
  const [zoom, setZoom] = useState(100);
  const [isEditingCaseNumber, setIsEditingCaseNumber] = useState(false);
  const [hwpxError, setHwpxError] = useState('');
  const modalRootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    const siblings = Array.from(document.body.children).filter((el): el is HTMLElement =>
      el instanceof HTMLElement && el !== modalRootRef.current && !el.inert);
    siblings.forEach(el => { el.inert = true; });
    modalRootRef.current?.focus();
    return () => {
      siblings.forEach(el => { el.inert = false; });
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.key !== 'Escape') return;
      if (isEditingCaseNumber) {
        event.preventDefault();
        setIsEditingCaseNumber(false);
        return;
      }
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isEditingCaseNumber, onClose]);

  const portal = (node: React.ReactElement) =>
    typeof document !== 'undefined' ? createPortal(node, document.body) : node;

  const calculation = suppliedCalculation ?? calculateLitigationCosts(parties, stages, applicationCosts);
  const issue = partialStatementIssue(stages, calculation);
  const partial = hasPartialCounter(stages);
  if (!calculation.supported || issue) return portal(<div
    ref={modalRootRef}
    tabIndex={-1}
    role="dialog"
    aria-modal="true"
    aria-label="계산 지원 범위 확인"
    className="lc-modal-open fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 outline-none"
    onClick={e => { if (e.target === e.currentTarget) onClose(); }}
  >
    <div className="w-full max-w-lg space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
      <p role="alert" className="text-sm text-slate-800">{issue || calculation.errors.join(' ')}</p>
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">닫기</button>
      </div>
    </div>
  </div>);

  const { application, settlements, stageResults } = calculation;
  const applicants = parties.filter(p => p.group === '신청인');
  const invalid = calculation.errors.length > 0;
  const printBlocked = invalid || !settlements.length || settlements.some(row => row.missing);
  const applicationUnallocated = Boolean(application.unallocatedRelations?.size);
  const statement = buildStatementNotes(parties, calculation, label, statementNotes);
  const { twoColumns, stageRows, applicationRows } = statement;
  const valueTable = buildValueSummaryTable(stages, stageResults, parties, label);
  const report = buildSettlementReport(calculation);
  const footnotes = statement.customFootnotes.map(note => ({ ...note, id: 'custom:' + note.id }));
  const renderRemarks = (remark: StatementText) => <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{remark.text}</div>;

  const cell = 'border border-black p-1.5';
  const fixedCell = cell + ' w-px whitespace-nowrap';
  const amountCell = fixedCell + ' text-right tabular-nums';
  const remarkCell = cell + ' w-full align-top';
  const totalRow = (title: string, applicant: bigint, respondent: bigint, remark: StatementText) => (
    <tr key={remark.id} className="bg-slate-50 font-bold">
      <td colSpan={2} className={fixedCell}>{title}</td>
      {twoColumns ? <>
        <td className={amountCell}>{invalid ? '확인 필요' : formatWon(applicant)}</td>
        <td className={amountCell}>{invalid ? '확인 필요' : formatWon(respondent)}</td>
      </> : (
        <td className={amountCell}>{invalid ? '확인 필요' : formatWon(applicant)}</td>
      )}
      <td className={remarkCell + ' text-xs font-normal'}>
        {renderRemarks(remark)}
      </td>
    </tr>
  );

  // 사건번호, 신청인 및 소송비용부담 표기
  const mainCaseNumbers = formatStatementCaseNumbers(stages);
  const statementApplicantLabel = formatStatementApplicantLabel(stages, parties, label);
  const burdenLines = buildStatementBurdenLines(stages, parties, label);

  const missing = [
    !caseNumber.trim() && '신청사건번호',
    ...stages.filter(stage => !stage.number?.trim()).map(stage => (stage.level || '본안') + ' 사건번호'),
    parties.some(party => !party.name.trim()) && '당사자명',
  ].filter(Boolean);

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadHwpx = () => {
    try {
      const bytes = buildCostStatementHwpx({
        parties,
        stages,
        applicationCosts,
        caseNumber,
        label,
        calculation,
        statementNotes,
      });
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const blob = new Blob([buffer], { type: 'application/hwp+zip' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = costStatementHwpxFilename(caseNumber, applicants[0] ? label(applicants[0]) : '');
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setHwpxError('');
    } catch {
      setHwpxError('HWPX 파일을 만들지 못했습니다. 입력값을 확인한 뒤 다시 시도하세요.');
    }
  };

  return portal(
    <div
      ref={modalRootRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="소송비용계산서 미리보기"
      className="lc-print lc-modal-open fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4 md:p-6 overflow-y-auto outline-none"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      {/* 인쇄 스타일 */}
      <style>{`
        @media print {
          html, body {
            background: white !important;
          }
          body * {
            visibility: hidden;
          }
          body *:not(:has(#cost-statement-printable)):not(#cost-statement-printable):not(#cost-statement-printable *) {
            display: none !important;
          }
          body *:has(#cost-statement-printable) {
            display: block !important;
            position: static !important;
            overflow: visible !important;
            max-height: none !important;
            height: auto !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
          }
          #cost-statement-printable, #cost-statement-printable * {
            visibility: visible;
          }
          #cost-statement-printable .overflow-x-auto {
            overflow: visible !important;
          }
          #cost-statement-printable thead {
            display: table-header-group;
          }
          #cost-statement-printable h2,
          #cost-statement-printable h3 {
            break-after: avoid;
          }
          #cost-statement-printable .lc-settlement-item,
          #cost-statement-printable .lc-footnote-item {
            break-inside: avoid;
          }
          #cost-statement-printable {
            position: static;
            width: auto;
            max-width: none;
            min-height: 0;
            margin: 0;
            padding: 0;
            background: white !important;
            color: black !important;
            box-shadow: none !important;
            border: none !important;
          }
          #cost-statement-printable [aria-label="소송목적의 값"] :is(th, td) {
            white-space: normal !important;
            word-break: keep-all;
            font-size: 11px;
            padding: 3px 5px;
          }
          .no-print {
            display: none !important;
          }
          #cost-statement-printable:has(.offset-section) [aria-label="인정 비용 총액"] :is(td, th) {
            padding-block: 4px;
          }
          #cost-statement-printable .partial-values {
            break-inside: avoid;
          }
          #cost-statement-printable .partial-values :is(td, th) {
            padding-block: 2px;
          }
          #cost-statement-printable .offset-section {
            padding: 0;
            border: 0;
          }
          #cost-statement-printable .offset-section :is(h2, p:not(.offset-group p)) {
            break-after: avoid;
          }
          #cost-statement-printable .offset-group p {
            line-height: 1.4;
          }
          #cost-statement-printable .offset-group,
          #cost-statement-printable .offset-group p,
          #cost-statement-printable tr {
            break-inside: avoid;
          }
          @page {
            size: A4;
            margin: 10mm;
          }
        }
      `}</style>

      <div className="relative w-full max-w-4xl max-h-[94vh] flex flex-col rounded-xl bg-white shadow-2xl overflow-hidden border border-slate-300">
        {/* 상단 툴바 (화면 전용) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-bold text-slate-800">소송비용계산서 미리보기</span>
            <span className="rounded bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">법원 표준 서식</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label>배율 <select value={zoom} onChange={e => setZoom(Number(e.target.value))}>
              {[75, 90, 100, 125, 150].map(value => <option key={value} value={value}>{value}%</option>)}
            </select></label>
            <button
              type="button"
              onClick={handleDownloadHwpx}
              disabled={printBlocked}
              title={printBlocked ? '비용과 부담 주문의 입력을 완료하세요.' : undefined}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#137975] bg-[#137975] px-3.5 py-1.5 text-sm font-semibold text-white shadow-xs hover:bg-[#0d5c59] transition disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-300"
            >
              HWPX 저장
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={printBlocked}
              title={printBlocked ? '비용과 부담 주문의 입력을 완료하세요.' : undefined}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-semibold text-slate-800 shadow-xs hover:bg-slate-100 transition disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              인쇄
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 transition"
            >
              닫기
            </button>
          </div>
        </div>

        {/* 안내 배너 (화면 전용) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-1.5 border-b border-blue-100 bg-blue-50/70 px-4 py-2 text-xs text-blue-900">
          <span><strong>HWPX 저장</strong>으로 한글 문서 파일을 바로 내려받거나, 인쇄 대화상자에서 대상 프린터를 <strong>&apos;PDF로 저장&apos;</strong>으로 선택하시면 PDF 파일로 다운로드됩니다.</span>
          <span className="text-slate-500 font-normal">A4 기준</span>
        </div>
        {missing.length > 0 && <p role="status" className="no-print border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
          출력 전 확인 · 미입력 항목은 {missing.join(', ')}입니다. 비워 둔 채로 인쇄하거나 HWPX로 저장할 수 있습니다.
        </p>}
        {printBlocked && <p role="status" className="no-print border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
          미리보기 전용입니다. 비용과 부담주문의 입력 오류를 해결하면 인쇄와 HWPX 저장이 가능합니다.
        </p>}
        {statement.needsReview && <p role="status" className="no-print border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          산출 근거가 바뀐 편집 문구가 있습니다. 계산 결과 화면에서 해당 문구를 확인할 수 있습니다.
        </p>}
        {hwpxError && <p role="alert" className="no-print border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {hwpxError}
        </p>}

        {/* 문서 본문 영역 (출력 대상) */}
        <div className="lc-paper flex-1 overflow-auto bg-slate-100/50 p-3 sm:p-6 md:p-10"
          style={{ '--lc-zoom': zoom / 100 } as React.CSSProperties}>
          <div
            id="cost-statement-printable"
            className="mx-auto min-h-[297mm] max-w-[210mm] border border-slate-200 bg-white p-4 font-serif text-slate-900 shadow-sm sm:p-8 md:p-12"
            style={{ fontFamily: "'Batang', 'Apple SD Gothic Neo', serif" }}
          >
            {/* 1. 문서 제목 */}
            <div className="mb-8 text-center">
              <h1 className="pl-[0.25em] text-2xl font-bold tracking-[0.25em] text-black sm:pl-[0.5em] sm:text-[26px] sm:tracking-[0.5em]">
                소 송 비 용 계 산 서
              </h1>
            </div>

            {/* 2. 사건 및 당사자 정보 */}
            <div className="space-y-1.5 text-sm leading-relaxed mb-6">
              <div className="flex items-baseline gap-2">
                <span className="font-bold">
                  {isEditingCaseNumber ? (
                    <input
                      type="text"
                      className="border border-blue-500 rounded px-1.5 py-0.5 text-sm font-serif"
                      value={caseNumber}
                      onChange={(e) => setCaseNumber(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setIsEditingCaseNumber(false);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          setIsEditingCaseNumber(false);
                        }
                      }}
                      onBlur={() => setIsEditingCaseNumber(false)}
                      autoFocus
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsEditingCaseNumber(true)}
                      className="cursor-pointer hover:bg-slate-100 px-1 py-0.5 rounded border border-dashed border-transparent hover:border-slate-300 font-bold text-left"
                      title="클릭하여 사건번호 변경"
                    >
                      {caseNumber || <span className="no-print">사건번호 입력</span>}
                    </button>
                  )}
                </span>
              </div>

              <div>
                <span className="font-semibold">신청인 : </span>
                <span>
                  {statementApplicantLabel}
                  {mainCaseNumbers && ` (${mainCaseNumbers})`}
                </span>
              </div>

              {/* 심급별 소가 */}
              <div className="space-y-0.5 pt-1">
                {stageResults.map(({ stage: s, level: sLevel, mainValue: soga, counterValue: counterSoga, value: combined }) => {
                  const scope = reviewScopeValues(s);
                  const printedLevel = { '1심': '제1심', '항소심': '제2심', '상고심': '제3심' }[sLevel];
                  return (
                    <div key={s.id}>
                      {printedLevel} 소가 : {combined === null ? '입력 확인 필요' : `${formatWon(combined)}원`}
                      {s.counter && (
                        <span className="text-xs text-slate-600">
                          {' '}(본소 {soga === null ? '미입력' : formatWon(soga)} / {isNewAppealCounter(s) ? '신규 반소' : '반소'} {counterSoga === null ? '미입력' : formatWon(counterSoga)}
                          {s.counterFeeMode && ` · ${s.counterFeeMode}`})
                        </span>
                      )}
                      {scope && <span className="text-xs text-slate-600">
                        {' '}[본소 원고 불복분 {formatAppealWon(scope.main.plaintiff.amount, !!scope.main.plaintiff.partyIds.length)}
                        {' '}+ 본소 피고 불복분 {formatAppealWon(scope.main.defendant.amount, !!scope.main.defendant.partyIds.length)}]
                      </span>}
                      {scope?.counter && <span className="text-xs text-slate-600">
                        {' '}[반소 원고 불복분 {formatAppealWon(scope.counter.plaintiff.amount, !!scope.counter.plaintiff.partyIds.length)}
                        {' '}+ 반소 피고 불복분 {formatAppealWon(scope.counter.defendant.amount, !!scope.counter.defendant.partyIds.length)}]
                      </span>}
                      {s.partialCounter && <div className="text-xs">{partialPartySummary(s, parties, label)}</div>}
                      {isNewAppealCounter(s) && <span className="text-xs text-slate-600">
                        {' '}[신규 반소 소가 {counterSoga === null ? '미입력' : `${formatWon(counterSoga)}원`}
                        {s.appealCounterFiling?.number ? ` · ${s.appealCounterFiling.number}` : ''}]
                      </span>}
                      {s.claimExpansions?.map(expansion => <span key={expansion.id} className="text-xs text-slate-600">
                        {' '}[{expansion.claim} 청구확장 {formatAppealWon(expansion.before, true)} → {formatAppealWon(expansion.after, true)}]
                      </span>)}
                    </div>
                  );
                })}
              </div>

              {burdenLines.length > 0 && (
                <ul aria-label="소송비용부담" className="space-y-0.5 pt-1 text-xs leading-relaxed text-slate-800">
                  {burdenLines.map((line, idx) => (
                    <li key={idx}>▶ {line}</li>
                  ))}
                </ul>
              )}
            </div>

            {!!calculation.errors.length && <div role="alert" className="mb-4 border border-amber-400 p-3 text-sm">
              <p>입력 확인 필요</p>
              {calculation.errors.map((error, index) => <p key={index}>{error}</p>)}
            </div>}

            <div className="mb-6">
              <div className="mb-1 flex items-baseline justify-between">
                <h2 className="font-bold text-sm">1. 총 소송비용</h2>
                <span className="text-xs">(단위 : 원, 원 미만 버림)</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse border border-black text-xs" aria-label="인정 비용 총액">
                  <thead>
                    <tr className="bg-slate-50">
                      <th rowSpan={twoColumns ? 2 : 1} className={fixedCell + ' text-center'}>심급</th>
                      <th rowSpan={twoColumns ? 2 : 1} className={fixedCell + ' text-center'}>비목</th>
                      {twoColumns ? (
                        <th colSpan={2} className={fixedCell + ' text-center'}>비용액</th>
                      ) : (
                        <th className={fixedCell + ' text-center'}>비용액</th>
                      )}
                      <th rowSpan={twoColumns ? 2 : 1} className={cell + ' w-full text-center whitespace-nowrap'}>비고</th>
                    </tr>
                    {twoColumns && (
                      <tr className="bg-slate-50">
                        <th className={fixedCell + ' text-center'}>신청인</th>
                        <th className={fixedCell + ' text-center'}>피신청인</th>
                      </tr>
                    )}
                  </thead>
                  <tbody>
                    {stageRows.map(({ stage, level, rows, totals, subtotal }) => <Fragment key={stage.id}>
                      {rows.map((row, index) => (
                        <tr key={`${stage.id}:${row.key}:${index}`}>
                          {index === 0 && <td rowSpan={rows.length} className={fixedCell + ' text-center font-semibold'}>{level}</td>}
                          <td className={fixedCell}>{row.label}</td>
                          {twoColumns ? <>
                            <td className={amountCell}>{row.applicant ? formatWon(row.applicant.recognized) : ''}</td>
                            <td className={amountCell}>{row.respondent ? formatWon(row.respondent.recognized) : ''}</td>
                          </> : (
                            <td className={amountCell}>{formatWon((row.applicant ?? row.respondent)!.recognized)}</td>
                          )}
                          <td className={remarkCell}>{renderRemarks(row.remark)}</td>
                        </tr>
                      ))}
                      {totalRow(`${level} 소계`, totals.applicant, totals.respondent, subtotal)}
                    </Fragment>)}
                    {stageRows.length > 0 && totalRow('본안비용소계', calculation.mainTotals.applicant, calculation.mainTotals.respondent, statement.mainSubtotal)}
                    {applicationRows.map(({ expense, remark }, index) => (
                      <tr key={`app:${expense.cost.id}:${index}`}>
                        {index === 0 && (
                          <td rowSpan={application.expenses.length} className={fixedCell + ' text-center font-semibold'}>소송비용<br />확정신청</td>
                        )}
                        <td className={fixedCell}>{expense.cost.title || expense.cost.kind}</td>
                        <td className={amountCell}>{formatWon(expense.recognized)}</td>
                        {twoColumns && <td className={amountCell}>-</td>}
                        <td className={remarkCell}>
                          {renderRemarks(remark)}
                        </td>
                      </tr>
                    ))}
                    {applicationRows.length > 0 && totalRow('신청비용소계', calculation.applicationTotal, 0n, statement.applicationSubtotal)}
                    {totalRow('합계', calculation.totals.applicant, calculation.totals.respondent, statement.grandTotal)}
                  </tbody>
                </table>
              </div>
              {valueTable && (partial
                ? <div className="partial-values"><PrintableValueTable table={valueTable} /></div>
                : <PrintableValueTable table={valueTable} />)}
            </div>

            <div className={`mb-8 space-y-4 border border-black bg-slate-50/40 p-4 ${partial ? 'offset-section' : ''}`}>
              <h2 className="text-base font-bold text-black">{settlementSectionTitle(parties, report, applicationUnallocated)}</h2>
              {partial && <p className="text-xs">{calculation.roundingDescription}</p>}
              {applicationUnallocated && <p className="text-xs">{unallocatedApplicationNotice}</p>}
              {!settlements.length && <p className="text-sm">비용과 부담 주문의 입력을 확인하세요.</p>}
              {report.map(({ rows, formula, formulaParts, directions }, index) => {
                const row = rows[0];
                const marker = index < 14 ? '가나다라마바사아자차카타파하'[index] : String(index + 1);
                const recipients = rows.map(item => label(item.receiver)).join(', ');
                if (row.missing) {
                  return <div key={row.a.id + ':' + row.b.id} className="space-y-1">
                    <h3 className="text-sm font-bold">{label(row.a)} ↔ {label(row.b)}</h3>
                    <p className="text-sm">최종 정산액 입력 확인 필요: {row.missing}</p>
                  </div>;
                }
                const singlePair = report.length === 1 && rows.length === 1;
                const payerName = label(row.payer);
                const prefix = singlePair ? '' : `${marker}. `;
                const statementText = row.payable.n === BigInt(0)
                  ? `${prefix}${payerName}${subjectParticle(payerName)} ${recipients}에게 상환하여야 할 소송비용액 없음 (금 0원)`
                  : singlePair
                    ? `${payerName}${subjectParticle(payerName)} ${recipients}에게 상환하여야 할 소송비용액 금 ${money(row.payable)}`
                    : `${prefix}${payerName}${subjectParticle(payerName)} ${recipients}에게 ${rows.length > 1 ? '각 ' : ''}상환하여야 할 소송비용액 금 ${money(row.payable)}`;
                return <div key={row.a.id + ':' + row.b.id} className={directions ? 'lc-settlement-item offset-group space-y-1' : 'lc-settlement-item space-y-1'}>
                  <p className="text-sm font-bold text-black">
                    {statementText}
                    {row.applicationUnallocated && <span className="font-normal"> (미배분 신청비용 제외)</span>}
                  </p>
                  {directions ? <div className="space-y-1 break-words pl-4 text-xs leading-relaxed tabular-nums" aria-label="상환액 산식">
                    {directions.map(({ title, terms }) => <div key={title}>
                      <p className="font-bold">{title}</p>
                      {terms.map((term, i) => <p key={i} className="pl-3">{term}</p>)}
                    </div>)}
                    <p className="border-t border-slate-300 pt-1 font-semibold">{offsetSummary(row)}</p>
                  </div> : formula && <PrintableSettlementFormula formula={formula} parts={formulaParts} />}
                </div>;
              })}
            </div>

            {/* 4. 각주 (Footnotes) */}
            {footnotes.length > 0 && (
              <div className="border-t border-slate-300 pt-3 text-[11px] text-slate-600 leading-relaxed space-y-1">
                {footnotes.map((note, idx) => <div key={note.id} className="lc-footnote-item whitespace-pre-wrap break-words">{idx + 1}) {note.text}</div>)}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
