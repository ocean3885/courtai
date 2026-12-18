'use client';

import { useState } from 'react';
import {
  caseExampleCategories,
  searchCaseExamples,
  type CaseInputExample,
} from '../examples';

function showDialog(dialog: HTMLDialogElement | null) {
  if (dialog && !dialog.open) {
    dialog.showModal();
  }
}

export function CaseExamplePicker({
  practice,
  onSelect,
}: {
  practice: boolean;
  onSelect?: (example: CaseInputExample) => boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 rounded-[3px] border border-[#137975] bg-white px-2.5 text-[13px] font-semibold text-[#0d5c59] transition-colors hover:bg-[#e2f2f1]"
      >
        {practice ? '다른 예시' : '예시'}
      </button>
      <CaseExampleDialog
        open={open}
        practice={practice}
        onSelect={onSelect}
        close={() => setOpen(false)}
      />
    </>
  );
}

function CaseExampleDialog({
  open,
  practice,
  onSelect,
  close,
}: {
  open: boolean;
  practice: boolean;
  onSelect?: (example: CaseInputExample) => boolean;
  close: () => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('전체');

  if (!open) return null;

  const rows = searchCaseExamples(query, category);

  return (
    <dialog
      ref={showDialog}
      onClose={close}
      onClick={e => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      role="dialog"
      aria-labelledby="case-example-title"
      className="m-auto flex max-h-[90dvh] w-[min(840px,96vw)] max-w-[96vw] flex-col overflow-hidden rounded-[5px] border border-[#4b6086] bg-white p-0 text-[13px] text-[#17365d] backdrop:bg-[#142c48]/40"
    >
      <header className="flex items-center justify-between bg-[#e5f2f1] px-3.5 py-2.5 text-[16px] font-bold text-[#17365d]">
        <h2 id="case-example-title">개인회생 서류 작성 예시</h2>
        <button
          type="button"
          aria-label="닫기"
          onClick={e => e.currentTarget.closest('dialog')?.close()}
          className="rounded-[3px] px-2 py-0.5 text-sm font-medium text-[#17365d] hover:bg-[#d2eae8]"
        >
          ✕
        </button>
      </header>

      <div className="flex gap-1.5 px-3.5 pt-2.5">
        <input
          type="search"
          aria-label="예시 검색"
          placeholder="사례명, 채권 유형 또는 소득형태 검색"
          value={query}
          onChange={e => setQuery(e.target.value)}
          className="min-w-0 flex-1 rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 py-1 text-sm text-[#17365d] focus:border-[#137975] focus:outline-none"
        />
        <button
          type="button"
          onClick={() => {
            setQuery('');
            setCategory('전체');
          }}
          className="rounded-[3px] border border-[#bdc6d0] bg-white px-2.5 text-[13px] font-medium text-[#17365d] hover:border-[#137975] hover:bg-[#e2f2f1]"
        >
          초기화
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5 px-3.5 py-2.5" role="group" aria-label="사례 유형">
        {['전체', ...caseExampleCategories].map(name => {
          const active = category === name;
          return (
            <button
              type="button"
              key={name}
              aria-pressed={active}
              onClick={() => setCategory(name)}
              className={`rounded-[3px] border px-2.5 py-1 text-[13px] font-medium transition-colors ${
                active
                  ? 'border-[#137975] bg-[#137975] text-white'
                  : 'border-[#bdc6d0] bg-white text-[#17365d] hover:border-[#137975] hover:bg-[#e2f2f1]'
              }`}
            >
              {name}
            </button>
          );
        })}
      </div>

      <div
        className="mx-3.5 mb-3 flex-1 overflow-auto overscroll-contain border border-[#dce2e8]"
        key={category + query}
      >
        <div
          className="sticky top-0 hidden grid-cols-[44px_1fr_84px_100px_68px] items-center border-b border-[#dce2e8] bg-[#506581] px-1 py-2 text-center font-semibold text-white sm:grid"
          aria-hidden="true"
        >
          <span>번호</span>
          <span className="text-left">사례명 · 핵심 구성</span>
          <span>소득형태</span>
          <span>채권자</span>
          <span>난이도</span>
        </div>

        {rows.map(row => (
          <a
            key={row.id}
            href={`/case-input?example=${row.id}`}
            target={practice ? undefined : '_blank'}
            rel={practice ? undefined : 'noopener noreferrer'}
            onClick={e => {
              const dialog = e.currentTarget.closest('dialog');
              if (!practice) {
                dialog?.close();
                return;
              }
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                dialog?.close();
                return;
              }
              if (onSelect) {
                e.preventDefault();
                if (onSelect(row)) dialog?.close();
              }
            }}
            className="grid grid-cols-[36px_1fr_auto] items-center gap-x-2 gap-y-1 border-b border-[#dce2e8] px-2 py-2 text-[#17365d] transition-colors hover:bg-[#e2f2f1] focus-visible:bg-[#e2f2f1] focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-[#137975] sm:grid-cols-[44px_1fr_84px_100px_68px] sm:gap-0 sm:px-1 sm:text-center"
          >
            <span className="text-center font-semibold tabular-nums">{row.no}</span>
            <span className="col-span-2 text-left sm:col-span-1">
              <b className="block font-semibold text-[#17365d]">{row.title}</b>
              <small className="mt-0.5 block text-[12px] text-[#465c74]">{row.summary}</small>
            </span>
            <span className="col-start-2 text-xs text-[#4b6086] sm:col-start-auto sm:text-[13px] sm:text-[#17365d]">
              {row.incomeLabel}
            </span>
            <span className="text-xs text-[#4b6086] sm:text-[13px] sm:text-[#17365d]">
              {row.creditorSummary}
            </span>
            <span className="hidden text-[13px] sm:inline">
              {practice ? row.difficulty : `${row.difficulty} ↗`}
            </span>
          </a>
        ))}

        {!rows.length && (
          <p className="p-5 text-center text-[#4b6086]">
            일치하는 예시가 없습니다. 다른 검색어나 유형을 선택하세요.
          </p>
        )}
      </div>

      <footer className="bg-[#e5f2f1] px-3.5 py-2 text-[13px] text-[#17365d]">
        <b aria-live="polite">{rows.length}건</b> ·{' '}
        {practice
          ? '선택하면 현재 탭에서 다른 예시로 전환됩니다. 저장 없이 문서 미리보기를 확인하거나 수정해 내 사건으로 저장할 수 있습니다.'
          : '선택하면 새 탭에 예시가 입력됩니다. 저장 없이 문서 미리보기를 확인하거나 수정해 내 사건으로 저장할 수 있습니다.'}
      </footer>
    </dialog>
  );
}
