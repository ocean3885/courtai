'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DocumentViewer } from '@/components/ui/DocumentViewer';
import type { AuctionCaseV2 } from '@/lib/auction-distribution-v2';
import type { AuctionReview } from '@/lib/auction/review';
import { CHAR_PR, HWPX_BODY_WIDTH, PARA_PR } from '@/lib/hwpx-builder';
import { distributionHwpx, distributionPages, sheetPageNumbers, type DistributionSheetMode, type SheetPage } from './distributionSheet';
import { surplusNotice } from './distributionEntries';
import './distributionPreview.css';

export function DistributionPaper({page}: {page: SheetPage}) {
  if (!('table' in page)) return <div className="ad-annex">
    <h3>{page.title}</h3>
    <div className="text-right">{page.reference}</div>
    <div className="ad-annex-content">{page.lines.join('\n')}</div>
  </div>;
  return <>
    <table aria-label="배당표">
      <colgroup>{page.table.columnWidths.map((w,i) => <col key={i} style={{width:w/HWPX_BODY_WIDTH*100+'%'}} />)}</colgroup>
      <tbody>{page.table.rows.map((r,i) => {
        const isHeaderRow = !page.isContinuation && i === 0;
        const isSignRow = Boolean(page.hasSignature) && i === page.table.rows.length - 1;
        const isBandSep = r.cells.length === 1 && r.cells[0].colSpan === 5 && !r.cells[0].text && !r.cells[0].paragraphs;
        const rowClass = isHeaderRow ? 'ad-header-row' : isSignRow ? 'ad-sign-row' : isBandSep ? 'ad-band-sep' : undefined;
        return <tr key={i} className={rowClass} style={{height:(r.height ?? 0)/100+'pt'}}>
          {r.cells.map((cell,j) => <td key={j} colSpan={cell.colSpan} rowSpan={cell.rowSpan}
            className={cell.paraPr === PARA_PR.TABLE_RIGHT ? 'ad-number' : cell.paraPr === PARA_PR.TABLE_CENTER ? '' : 'text-left'}
            style={{
              fontSize: cell.charPr === CHAR_PR.TABLE_REMARK ? '8.5pt' : cell.charPr === CHAR_PR.TABLE_TEXT ? '9.5pt' : undefined,
              fontWeight: (cell.charPr === CHAR_PR.META_BOLD || cell.charPr === CHAR_PR.TABLE_BOLD) ? 700 : undefined,
            }}>
            {cell.paragraphs ? cell.paragraphs.map((p,k) => <div key={k}>{p.text}</div>) : cell.colSpan === 3 && cell.text?.trimStart().startsWith('금')
              ? <div className="ad-fund"><span>금</span><span>{cell.text.trim().slice(1).trim()}</span></div>
              : cell.text}
          </td>)}
        </tr>;
      })}</tbody>
    </table>
    {page.footnotes && page.footnotes.length > 0 && (
      <div className="ad-footnotes">
        {page.footnotes.map((note, idx) => (
          <p key={idx}>{idx + 1}) {note}</p>
        ))}
      </div>
    )}
  </>;
}

export function DistributionPreview({data,result,onClose}: {
  data: AuctionCaseV2; result: AuctionReview; onClose: () => void;
}) {
  const [sheetMode, setSheetMode] = useState<DistributionSheetMode>('unified');
  const pages = useMemo(
    () => distributionPages(data, result, undefined, undefined, { multiPoolMode: sheetMode }),
    [data, result, sheetMode],
  );
  const pageInfo = useMemo(() => sheetPageNumbers(pages), [pages]);
  const excludedZeroCount = result.draft ? result.draft.rows.filter((row) => row.paid === 0n).length : 0;
  const root = useRef<HTMLDivElement>(null);
  const [error,setError] = useState('');
  useEffect(() => {
    const previous = document.activeElement;
    const siblings = Array.from(document.body.children).filter((el): el is HTMLElement =>
      el instanceof HTMLElement && el !== root.current && !el.inert);
    siblings.forEach(el => { el.inert = true; });
    root.current?.focus();
    return () => {
      siblings.forEach(el => { el.inert = false; });
      if (previous instanceof HTMLElement) previous.focus({preventScroll:true});
    };
  }, []);
  function download() {
    try {
      const bytes = distributionHwpx(pages);
      const blob = new Blob([new Uint8Array(bytes)], {type:'application/hwp+zip'});
      const link = document.createElement('a');
      link.download = (data.caseNumber.trim().replace(/[\\/:*?"<>|]/g,'_').slice(0,60) || '경매') + '_배당표.hwpx';
      link.href = URL.createObjectURL(blob);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setError('');
    } catch {
      setError('HWPX 파일을 만들지 못했습니다. 입력값을 확인한 뒤 다시 시도하세요.');
    }
  }
  return createPortal(<div className="ad-preview" role="dialog" aria-modal="true" aria-label="배당표 미리보기"
    ref={root} tabIndex={-1} onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
    <style>{'@media print { @page { size: A4 portrait; margin: 0; } }'}</style>
    <div className="ad-actions print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-bold">배당표 미리보기 <span className="text-xs font-normal">총 {pageInfo.total}쪽</span></h2>
        {result.pools && (
          <div className="ad-mode-toggle" role="group" aria-label="다물건 배당표 보기 방식">
            <button
              type="button"
              className="viewer-button"
              aria-pressed={sheetMode === 'unified'}
              onClick={() => setSheetMode('unified')}
            >
              통합 배당표
            </button>
            <button
              type="button"
              className="viewer-button"
              aria-pressed={sheetMode === 'perPool'}
              onClick={() => setSheetMode('perPool')}
            >
              물건별 배당표
            </button>
          </div>
        )}
        <button type="button" className="viewer-button ad-primary-action" onClick={download}>HWPX 다운로드</button>
        <button type="button" className="viewer-button" onClick={() => window.print()}>인쇄</button>
        <button type="button" className="viewer-button" onClick={onClose}>닫기</button>
      </div>
      <p className="mt-1 text-xs">
        {result.pools && sheetMode === 'unified'
          ? '다물건 통합 배당표(법원 양식)로 표시 중입니다. 물건별 세부 내역은 「물건별 배당표」 또는 보충 명세에서 확인할 수 있습니다.'
          : '입력 자료로 만든 검토용 초안입니다. 법원·담당계·부동산 표시는 ① 사건·기준에서 입력할 수 있습니다.'}
      </p>
      {excludedZeroCount > 0 && (
        <p className="mt-1 text-xs text-[#4b6086]">
          배당액이 없는 후순위 채권자 {excludedZeroCount}건은 배당표에서 제외했습니다.
        </p>
      )}
      {result.draft && result.draft.remainder > 0n && <p className="mt-1 text-xs text-amber-900">{result.pools ? '잉여금은 각 재원에 지정한 귀속자별로 표시합니다.' : surplusNotice}</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
    <DocumentViewer>{pages.map((page,i) => <article className="ad-paper" key={i}>
      <DistributionPaper page={page}/>
      {pageInfo.labels[i] && <div className="ad-page-number">{pageInfo.labels[i]}</div>}
    </article>)}</DocumentViewer>
  </div>,document.body);
}
