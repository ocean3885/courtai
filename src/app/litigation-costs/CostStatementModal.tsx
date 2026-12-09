'use client';

import { Fragment, useState } from 'react';
import {
  type Cost,
  type Party,
  type Stage,
  stageLevel,
} from './caseInput';
import { reviewScopeValues } from './appealValues';
import { isNewAppealCounter } from './appealCounter';
import { money, type Amount, type ReviewedExpense } from './costReview';
import { calculateLitigationCosts, describeOrder, type LitigationCalculation } from './litigationCalculation';
import { unallocatedApplicationNotice } from './applicationCosts';
import { buildSettlementReport } from './settlementReport';
import {
  buildCourtFootnotes,
  buildStageExpenseRows,
  buildValueSummaryTable,
  formatCourtExpenseRemark,
  formatSubtotalRemarks,
  hasRespondentColumn,
  settlementSectionTitle,
  subjectParticle,
  type ValueSummaryTable,
} from './statementPresentation';

type Props = {
  parties: Party[];
  stages: Stage[];
  applicationCosts: Cost[];
  applicationCaseNumber?: string;
  label: (p: Party) => string;
  onClose: () => void;
  calculation?: LitigationCalculation;
};

function formatWon(n: bigint | number): string {
  return BigInt(n).toLocaleString('ko-KR');
}
const formatAppealWon = (value: string, selected: boolean): string =>
  !selected ? '0원' : /^\d{1,16}$/.test(value) ? `${formatWon(BigInt(value))}원` : '미입력';

function readableWon(amount: Amount): string {
  if (amount.d === BigInt(1)) return money(amount);
  const wholeWon = amount.n / amount.d;
  if (wholeWon === BigInt(0)) return amount.n < BigInt(0) ? '음수 · 1원 미만' : '1원 미만';
  return `약 ${wholeWon.toLocaleString('ko-KR')}원`;
}

function PrintableValueTable({ table }: { table: ValueSummaryTable }) {
  const cell = 'border border-black px-2 py-1';
  if (table.mode === 'parties') {
    return <div className="mt-3">
      <div className="mb-1 text-xs font-semibold">1) 소송목적의 값</div>
      <table className="w-full border-collapse border border-black text-xs" aria-label="소송목적의 값">
        <thead>
          <tr className="bg-slate-50">
            <th className={cell + ' text-left'}>당사자</th>
            {table.columns.map(col => (
              <th key={col.key} className={cell + ' text-right'}>{col.stageLabel} {col.claimLabel}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map(row => (
            <tr key={row.partyId}>
              <td className={cell}>{row.roleLabel} {row.partyName}</td>
              {row.cells.map((val, i) => (
                <td key={table.columns[i].key} className={cell + ' text-right tabular-nums'}>
                  {val === null ? '-' : formatWon(val)}
                </td>
              ))}
            </tr>
          ))}
          <tr className="bg-slate-50 font-bold">
            <td className={cell}>합계(소가)</td>
            {table.stageTotals.map((val, i) => (
              <td key={table.columns[i].key} className={cell + ' text-right tabular-nums'}>
                {val === null ? '확인 필요' : formatWon(val)}
              </td>
            ))}
          </tr>
          {table.showAllocationTotal && (
            <tr className="bg-slate-50 font-bold">
              <td className={cell}>합계(안분소가)</td>
              {table.allocationTotals.map((val, i) => (
                <td key={table.columns[i].key} className={cell + ' text-right tabular-nums'}>
                  {val === null ? '-' : formatWon(val)}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>;
  }

  return <div className="mt-3">
    <div className="mb-1 text-xs font-semibold">1) 소송목적의 값</div>
    <table className="w-full border-collapse border border-black text-xs" aria-label="소송목적의 값">
      <thead>
        <tr className="bg-slate-50">
          <th className={cell + ' text-left'}>구분</th>
          {table.columns.map(col => <th key={col.key} className={cell + ' text-right'}>{col.label}</th>)}
        </tr>
      </thead>
      <tbody>
        {table.rows.map(row => (
          <tr key={row.label} className={row.label.startsWith('합계') ? 'bg-slate-50 font-bold' : ''}>
            <td className={cell}>{row.label}</td>
            {row.cells.map((val, i) => (
              <td key={table.columns[i].key} className={cell + ' text-right tabular-nums'}>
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
}: Props) {
  const [caseNumberOverride, setCaseNumber] = useState<string | null>(null);
  const caseNumber = caseNumberOverride ?? applicationCaseNumber ?? '';
  const [isEditingCaseNumber, setIsEditingCaseNumber] = useState(false);

  const calculation = suppliedCalculation ?? calculateLitigationCosts(parties, stages, applicationCosts);
  if (!calculation.supported) return <div role="dialog" aria-label="계산 지원 범위 확인" className="fixed inset-0 z-50 bg-white p-6">
    <p role="alert">{calculation.errors.join(' ')}</p>
    <button type="button" onClick={onClose}>닫기</button>
  </div>;

  const { application, settlements, stageResults } = calculation;
  const applicants = parties.filter(p => p.group === '신청인');
  const respondents = parties.filter(p => p.group === '피신청인');
  const others = parties.filter(p => p.group === '신청외');
  const name = (id: string) => { const p = parties.find(p => p.id === id); return p ? label(p) : '당사자 확인 필요'; };
  const applicationBasisByCost = new Map<string, string[]>();
  for (const line of application.lines) {
    const entry = `${name(line.owner)} ↔ ${name(line.debtor)}: ${line.basis}`;
    const entries = applicationBasisByCost.get(line.costId);
    if (entries) entries.push(entry); else applicationBasisByCost.set(line.costId, [entry]);
  }

  const invalid = calculation.errors.length > 0;
  const printBlocked = invalid || !settlements.length || settlements.some(row => row.missing);
  const applicationUnallocated = Boolean(application.unallocatedRelations?.size);
  const twoColumns = hasRespondentColumn(calculation, parties);
  const stageRows = stageResults
    .map(result => ({ ...result, rows: buildStageExpenseRows(result.expenses, parties, twoColumns) }))
    .filter(result => result.rows.length > 0);
  const { mainSubtotalLines, grandTotalLines } = formatSubtotalRemarks(calculation, twoColumns);
  const valueTable = buildValueSummaryTable(stages, stageResults, parties, label);
  const report = buildSettlementReport(calculation);
  const footnotes = buildCourtFootnotes(stages, parties, calculation);

  const ownerNamesFor = (expense: ReviewedExpense) => {
    const isApp = applicants.some(p => expense.owners.includes(p.id));
    const sideCount = isApp ? applicants.length : respondents.length;
    if (sideCount <= 1 && expense.owners.length <= 1) return undefined;
    return expense.owners.map(name).join(', ');
  };

  const renderRemarks = (applicant?: ReviewedExpense, respondent?: ReviewedExpense, extraLines: string[] = [], isApplication = false) => {
    const items: string[] = [];
    if (applicant) {
      const text = formatCourtExpenseRemark(applicant, {
        sideTag: applicant && respondent ? '신청인' : undefined,
        ownerNames: ownerNamesFor(applicant),
        isApplication,
      });
      if (text) items.push(text);
    }
    if (respondent) {
      const text = formatCourtExpenseRemark(respondent, {
        sideTag: applicant && respondent ? '피신청인' : undefined,
        ownerNames: ownerNamesFor(respondent),
        isApplication,
      });
      if (text) items.push(text);
    }
    items.push(...extraLines);
    return items.map((line, i) => <div key={i}>{line}</div>);
  };

  const cell = 'border border-black p-1.5';
  const totalRow = (title: string, applicant: bigint, respondent: bigint, remarkLines: string[] = [], key = title) => (
    <tr key={key} className="bg-slate-50 font-bold">
      <td colSpan={2} className={cell}>{title}</td>
      {twoColumns ? <>
        <td className={cell + ' text-right tabular-nums'}>{invalid ? '확인 필요' : formatWon(applicant)}</td>
        <td className={cell + ' text-right tabular-nums'}>{invalid ? '확인 필요' : formatWon(respondent)}</td>
      </> : (
        <td className={cell + ' text-right tabular-nums'}>{invalid ? '확인 필요' : formatWon(applicant)}</td>
      )}
      <td className={cell + ' text-xs font-normal'}>
        {remarkLines.map((line, i) => <div key={i}>{line}</div>)}
      </td>
    </tr>
  );

  // 사건번호 모음
  const mainCaseNumbers = stages
    .flatMap((s) => [
      s.number?.trim() ? `${s.number.trim()}${s.counter ? '(본소)' : ''}` : '',
      s.counter && s.counterNumber?.trim() ? `${s.counterNumber.trim()}(반소)` : '',
    ])
    .filter(Boolean)
    .join(', ');

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4 md:p-6 overflow-y-auto">
      {/* 인쇄 스타일 */}
      <style>{`
        @media print {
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
          .no-print {
            display: none !important;
          }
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
            <span className="text-base font-bold text-slate-800">📄 소송비용계산서 양식 미리보기</span>
            <span className="rounded bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">법원 표준 서식</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              disabled={printBlocked}
              title={printBlocked ? '비용과 부담 주문의 입력을 완료하세요.' : undefined}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-sm font-semibold text-white shadow-xs hover:bg-blue-700 transition"
            >
              🖨️ PDF 인쇄 / 저장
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
          <span>인쇄 대화상자에서 대상 프린터를 <strong>&apos;PDF로 저장&apos;</strong>으로 선택하시면 실제 법원 소송비용계산서 PDF 파일로 다운로드됩니다.</span>
          <span className="text-slate-500 font-normal">A4 기준</span>
        </div>

        {/* 문서 본문 영역 (출력 대상) */}
        <div className="flex-1 overflow-y-auto bg-slate-100/50 p-3 sm:p-6 md:p-10">
          <div
            id="cost-statement-printable"
            className="mx-auto min-h-[297mm] max-w-[210mm] border border-slate-200 bg-white p-4 font-serif text-slate-900 shadow-sm sm:p-8 md:p-12"
            style={{ fontFamily: "'Batang', 'Apple SD Gothic Neo', serif" }}
          >
            {/* 1. 문서 제목 */}
            <div className="mb-8 text-center">
              <h1 className="pl-[0.25em] text-xl font-bold tracking-[0.25em] text-black sm:pl-[0.5em] sm:text-2xl sm:tracking-[0.5em]">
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
                      onBlur={() => setIsEditingCaseNumber(false)}
                      autoFocus
                    />
                  ) : (
                    <span
                      onClick={() => setIsEditingCaseNumber(true)}
                      className="cursor-pointer hover:bg-slate-100 px-1 py-0.5 rounded border border-dashed border-transparent hover:border-slate-300 no-print-border"
                      title="클릭하여 사건번호 변경"
                    >
                      {caseNumber || '사건번호 입력'}
                    </span>
                  )}
                </span>
              </div>

              <div>
                <span className="font-semibold">신청인 : </span>
                <span>
                  {applicants.map(label).join(', ') || '신청인'}
                  {mainCaseNumbers && ` (${mainCaseNumbers})`}
                </span>
              </div>

              {respondents.length > 0 && (
                <div>
                  <span className="font-semibold">피신청인 : </span>
                  <span>{respondents.map(label).join(', ')}</span>
                </div>
              )}

              {!!others.length && <div>신청외 : {others.map(label).join(', ')}</div>}

              {/* 심급별 소가 */}
              <div className="pt-1">
                {stageResults.map(({ stage: s, level: sLevel, mainValue: soga, counterValue: counterSoga, value: combined }, idx) => {
                  const scope = reviewScopeValues(s);
                  const printedLevel = { '1심': '제1심', '항소심': '제2심', '상고심': '제3심' }[sLevel];
                  return (
                    <span key={s.id} className="mr-3">
                      {printedLevel} {s.claimExpansions?.length && !isNewAppealCounter(s) ? '항소 입력 소가' : '소가'} : {combined === null ? '입력 확인 필요' : `${formatWon(combined)}원`}
                      {s.counter && (
                        <span className="text-xs text-slate-600">
                          {' '}(본소 {soga === null ? '미입력' : formatWon(soga)} / {isNewAppealCounter(s) ? '신규 반소' : '반소'} {counterSoga === null ? '미입력' : formatWon(counterSoga)}
                          {s.counterFeeMode && ` · ${s.counterFeeMode === '흡수' ? '흡수' : '합산'}`})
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
                      {isNewAppealCounter(s) && <span className="text-xs text-slate-600">
                        {' '}[신규 반소 소가 {counterSoga === null ? '미입력' : `${formatWon(counterSoga)}원`}
                        {s.appealCounterFiling?.number ? ` · ${s.appealCounterFiling.number}` : ''}]
                      </span>}
                      {s.claimExpansions?.map(expansion => <span key={expansion.id} className="text-xs text-slate-600">
                        {' '}[{expansion.claim} 청구확장 {formatAppealWon(expansion.before, true)} → {formatAppealWon(expansion.after, true)}]
                      </span>)}
                      {idx < stages.length - 1 && ', '}
                    </span>
                  );
                })}
              </div>

              {/* 소송비용부담 주문 bullet */}
              <div className="pt-1 space-y-0.5">
                {stages.map((s, idx) => {
                  const sLevel = stageLevel(s, idx);
                  const rules = s.rules || [];
                  return rules.map((r, rIdx) => {
                    const desc = sLevel + ' · ' + describeOrder(r, parties, label, s);
                    return (
                      <div key={`${s.id}-${rIdx}`} className="text-slate-800">
                        • &ldquo;{desc}&rdquo;
                      </div>
                    );
                  });
                })}
              </div>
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
                <table className="w-full min-w-[480px] border-collapse border border-black text-xs" aria-label="인정 비용 총액">
                  <thead>
                    <tr className="bg-slate-50">
                      <th rowSpan={twoColumns ? 2 : 1} className={cell}>심급</th>
                      <th rowSpan={twoColumns ? 2 : 1} className={cell}>비목</th>
                      {twoColumns ? (
                        <th colSpan={2} className={cell}>비용액</th>
                      ) : (
                        <th className={cell}>비용액</th>
                      )}
                      <th rowSpan={twoColumns ? 2 : 1} className={cell}>비고</th>
                    </tr>
                    {twoColumns && (
                      <tr className="bg-slate-50">
                        <th className={cell}>신청인</th>
                        <th className={cell}>피신청인</th>
                      </tr>
                    )}
                  </thead>
                  <tbody>
                    {stageRows.map(({ stage, level, rows, totals }) => <Fragment key={stage.id}>
                      {rows.map((row, index) => (
                        <tr key={`${stage.id}:${row.key}:${index}`}>
                          {index === 0 && <td rowSpan={rows.length} className={cell + ' text-center font-semibold'}>{level}</td>}
                          <td className={cell}>{row.label}</td>
                          {twoColumns ? <>
                            <td className={cell + ' text-right tabular-nums'}>{row.applicant ? formatWon(row.applicant.recognized) : ''}</td>
                            <td className={cell + ' text-right tabular-nums'}>{row.respondent ? formatWon(row.respondent.recognized) : ''}</td>
                          </> : (
                            <td className={cell + ' text-right tabular-nums'}>{formatWon((row.applicant ?? row.respondent)!.recognized)}</td>
                          )}
                          <td className={cell}>{renderRemarks(row.applicant, row.respondent)}</td>
                        </tr>
                      ))}
                      {totalRow(`${level} 소계`, totals.applicant, totals.respondent, [], `${stage.id}:subtotal`)}
                    </Fragment>)}
                    {stageRows.length > 0 && totalRow('본안비용소계', calculation.mainTotals.applicant, calculation.mainTotals.respondent, mainSubtotalLines)}
                    {application.expenses.map((expense, index) => (
                      <tr key={`app:${expense.cost.id}:${index}`}>
                        {index === 0 && (
                          <td rowSpan={application.expenses.length} className={cell + ' text-center font-semibold'}>소송비용<br />확정신청</td>
                        )}
                        <td className={cell}>{expense.cost.title || expense.cost.kind}</td>
                        <td className={cell + ' text-right tabular-nums'}>{formatWon(expense.recognized)}</td>
                        {twoColumns && <td className={cell + ' text-right'}>-</td>}
                        <td className={cell}>
                          {renderRemarks(expense, undefined, applicationBasisByCost.get(expense.cost.id) || [], true)}
                        </td>
                      </tr>
                    ))}
                    {application.expenses.length > 0 && totalRow('신청비용소계', calculation.applicationTotal, BigInt(0))}
                    {totalRow('합계', calculation.totals.applicant, calculation.totals.respondent, grandTotalLines)}
                  </tbody>
                </table>
              </div>
              {valueTable && <PrintableValueTable table={valueTable} />}
            </div>

            <div className="mb-8 space-y-4 border border-black bg-slate-50/40 p-4">
              <h2 className="text-base font-bold text-black">{settlementSectionTitle(parties, report, applicationUnallocated)}</h2>
              {applicationUnallocated && <p className="text-xs">{unallocatedApplicationNotice}</p>}
              {!settlements.length && <p className="text-sm">비용과 부담 주문의 입력을 확인하세요.</p>}
              {report.map(({ rows, formula }, index) => {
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
                return <div key={row.a.id + ':' + row.b.id} className="space-y-1">
                  <p className="text-sm font-bold text-black">
                    {statementText}
                    {row.applicationUnallocated && <span className="font-normal"> (미배분 신청비용 제외)</span>}
                  </p>
                  {formula && (
                    <p className="break-words pl-4 text-xs tabular-nums text-slate-800" aria-label="상환액 산식">= {formula}</p>
                  )}
                  <p className="pl-4 text-xs text-slate-600">
                    {row.applicationUnallocated ? '현재 산출액에서' : '최종 지급액에서만'} 1원 미만 버림
                    {row.discarded.n > BigInt(0) && ` · 절사액 ${readableWon(row.discarded)}`}
                  </p>
                </div>;
              })}
            </div>

            {/* 4. 각주 (Footnotes) */}
            {footnotes.length > 0 && (
              <div className="border-t border-slate-300 pt-3 text-[11px] text-slate-600 leading-relaxed space-y-1">
                {footnotes.map((note, idx) => <div key={idx}>{idx + 1}) {note}</div>)}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
