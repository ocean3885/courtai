'use client';

import { useState } from 'react';
import { categories, difficulties, examples, searchExamples, type CaseExample, type ExampleDifficulty } from './examples';
import { button } from './formControls';

function show(dialog: HTMLDialogElement | null) {
  dialog?.showModal();
}

export function ExamplePicker({
  practice = false,
  onSelect,
}: {
  practice?: boolean;
  onSelect?: (example: CaseExample) => boolean;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="lc-example-link" aria-haspopup="dialog" aria-pressed={practice} onClick={() => setOpen(true)}>
      예시
    </button>
    <ExampleDialog open={open} onSelect={onSelect} close={() => setOpen(false)} />
  </>;
}

function ExampleDialog({
  open,
  onSelect,
  close,
}: {
  open: boolean;
  onSelect?: (example: CaseExample) => boolean;
  close: () => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('전체');
  const [difficulty, setDifficulty] = useState<ExampleDifficulty | '전체'>('전체');
  const handleClose = () => {
    setQuery('');
    setCategory('전체');
    setDifficulty('전체');
    close();
  };
  if (!open) return null;
  const rows = searchExamples(query, category, difficulty);
  return (
    <dialog
      ref={show}
      onClose={handleClose}
      onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
      aria-labelledby="example-title"
      className="lc-examples"
    >
      <header>
        <h2 id="example-title">소송비용액확정 예시</h2>
        <button type="button" aria-label="닫기" onClick={e => e.currentTarget.closest('dialog')?.close()}>✕</button>
      </header>
      <div className="lc-search">
        <input type="search" aria-label="예시 검색" placeholder="사례명 또는 판결 주문 검색" value={query}
          onChange={e => setQuery(e.target.value)} />
        <button type="button" className={button} onClick={() => { setQuery(''); setCategory('전체'); setDifficulty('전체'); }}>초기화</button>
      </div>
      <div className="lc-categories" role="group" aria-label="사례 유형 및 난이도">
        {['전체', ...categories].map(name => {
          const count = name === '전체' ? examples.length : examples.filter(row => row.category === name).length;
          return <button type="button" key={name} className={button}
            aria-pressed={category === name} onClick={() => setCategory(name)}>{name} ({count})</button>;
        })}
        <span className="lc-filter-sep" aria-hidden="true" />
        {difficulties.map(level => <button type="button" key={level} className="lc-diff-btn" data-level={level}
          aria-pressed={difficulty === level}
          onClick={() => setDifficulty(prev => prev === level ? '전체' : level)}>{level}</button>)}
      </div>
      <div className="lc-example-list" key={category + difficulty + query}>
        <div className="lc-example-row lc-example-head" aria-hidden="true">
          <span>번호</span><span>사례명 · 판결 주문</span><span>심급</span><span>원고 / 피고</span><span>난이도</span>
        </div>
        {rows.map(row => (
          <a
            className="lc-example-row"
            key={row.id}
            href={`/litigation-costs?example=${row.id}`}
            onClick={e => {
              const dialog = e.currentTarget.closest('dialog');
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                dialog?.close();
                return;
              }
              if (onSelect) {
                e.preventDefault();
                if (onSelect(row)) dialog?.close();
              } else {
                dialog?.close();
              }
            }}
          >
            <span>{row.no}</span>
            <span><b>{row.title}</b><small>{row.order}</small></span>
            <span>{row.level}</span><span>{row.sides}</span>
            <span><span className="lc-diff" data-level={row.difficulty}>{row.difficulty}</span></span>
          </a>
        ))}
        {!rows.length && <p className="p-5 text-center">일치하는 예시가 없습니다. 다른 검색어나 유형을 선택하세요.</p>}
      </div>
      <footer>
        <b aria-live="polite">{rows.length}건</b> · 선택하면 현재 탭에 예시가 입력됩니다. 바로 수정해 내 사건으로 저장할 수 있습니다.
      </footer>
    </dialog>
  );
}
