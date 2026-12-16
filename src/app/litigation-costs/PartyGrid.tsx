import type { ClipboardEvent, KeyboardEvent } from 'react';
import { isApplicantSideParty, type Party, type Stage } from './caseInput';

export function PartyGrid({ parties, first, label, rename, number, paste, edit, remove }: {
  parties: Party[];
  first?: Stage;
  label: (p: Party) => string;
  rename: (id: string, value: string) => void;
  number: (id: string, value: string) => void;
  paste: (e: ClipboardEvent, party: Party) => void;
  edit: (party: Party) => void;
  remove: (party: Party) => void;
}) {
  const group = (p: Party) => p.group === '신청인' ? 0 : p.group === '피신청인' ? 1 : isApplicantSideParty(p) ? 2 : 3;
  const ordered = [...parties].sort((a, b) => group(a) - group(b));

  function move(e: KeyboardEvent<HTMLTableElement>) {
    const field = e.target;
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey ||
        !(field instanceof HTMLInputElement)) return;
    e.preventDefault();
    e.stopPropagation();
    const fields = Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>('input[data-col="' + field.dataset.col + '"]'));
    const next = fields[fields.indexOf(field) + (e.shiftKey ? -1 : 1)];
    next?.focus();
    next?.select();
  }

  return <>
    <p className="my-2 text-xs">Enter로 아래 행, Shift + Enter로 위 행 이동 · 빈 이름 칸에 같은 구분의 이름 한 열 또는 이름과 1심 번호 두 열을 붙여넣으세요. 부족한 행은 자동 추가됩니다.</p>
    <div className="lc-party-grid">
      <table aria-label="당사자 일괄 입력" onKeyDown={move}>
        <thead><tr><th>구분 · 순번</th><th>당사자명</th>{first && <><th>1심 번호</th><th>1심 지위</th></>}<th>관리</th></tr></thead>
        <tbody>{ordered.map(p => {
          const identity = label({ ...p, name: '' });
          const member = first?.members[p.id];
          return <tr key={p.id}>
            <th scope="row">{identity}</th>
            <td><input data-col="name" data-party={p.id} aria-label={identity + ' 이름'} value={p.name}
              onChange={e => rename(p.id, e.currentTarget.value)} onPaste={e => paste(e, p)} /></td>
            {first && <>
              <td>{member ? <input data-col="number" inputMode="numeric" aria-label={label(p) + ' 1심 번호'}
                value={member.number} onChange={e => number(p.id, e.currentTarget.value.replace(/\D/g, ''))}
                onPaste={e => {
                  if (/[\r\n\t]/.test(e.clipboardData.getData('text/plain'))) paste(e, p);
                }} /> : '미참여'}</td>
              <td>{member?.role || '—'}</td>
            </>}
            <td><button type="button" aria-label={label(p) + ' 상세'} onClick={() => edit(p)}>상세</button>
              {(p.group === '신청외' || parties.filter(q => q.group === p.group).length > 1) &&
                <button type="button" aria-label={label(p) + ' 삭제'} onClick={() => remove(p)}>삭제</button>}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </>;
}
