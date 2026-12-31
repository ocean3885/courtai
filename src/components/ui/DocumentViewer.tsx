'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Zoom only the screen preview. The print stylesheet always restores the original document. */
export function DocumentViewer({ children }: { children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);
  const paperWidth = 794;
  useEffect(() => {
    const measure = () => {
      setWidth(viewport.current?.clientWidth || 0);
      setHeight(content.current?.offsetHeight || 0);
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (viewport.current) observer.observe(viewport.current);
    if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, []);
  const paddingX = width >= 640 ? 32 : 16;
  const fit = width > 0 ? Math.min(1, Math.max(0.1, (width - paddingX) / paperWidth)) : 1;
  const scale = zoom ?? fit;
  return (
    <section className="document-viewer min-w-0 overflow-hidden rounded-[4px] border border-[#dce2e8] bg-[#edf1f5]" aria-label="문서 미리보기">
      <div className="flex flex-col gap-1.5 border-b border-[#dce2e8] bg-[#f4f6f8] px-2.5 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-3 print:hidden" role="group" aria-label="문서 확대 및 축소">
        <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
          <button type="button" className="viewer-button" onClick={() => setZoom(null)} aria-pressed={zoom === null}>
            <span className="hidden sm:inline">화면에 </span>맞춤
          </button>
          <button type="button" className="viewer-button" aria-label="문서 축소" onClick={() => setZoom(Math.max(0.25, scale - 0.1))} disabled={scale <= 0.25}>−</button>
          <output className="min-w-10 text-center text-[13px] font-semibold text-[#17365d] tabular-nums" aria-live="polite">{Math.round(scale * 100)}%</output>
          <button type="button" className="viewer-button" aria-label="문서 확대" onClick={() => setZoom(Math.min(1.5, scale + 0.1))} disabled={scale >= 1.5}>+</button>
          <button type="button" className="viewer-button" onClick={() => setZoom(1)} aria-pressed={zoom === 1}>100%</button>
        </div>
        <p className="text-[11px] leading-snug text-[#4b6086] sm:text-xs">작게 보이면 확대하세요. 확대 후 문서를 좌우로 밀어 확인할 수 있습니다.</p>
      </div>
      <div ref={viewport} className="document-viewport overflow-auto p-2 sm:p-4" tabIndex={0} aria-label="확대된 문서 이동 영역">
        <div className={`document-scaled-space relative mx-auto ${height ? 'overflow-hidden' : ''}`} style={{ width: paperWidth * scale, height: height ? height * scale : undefined }}>
          <div ref={content} className="document-scaled-content flow-root origin-top-left bg-white ring-1 ring-[#dce2e8]" style={{ width: paperWidth, transform: `scale(${scale})` }}>
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}
