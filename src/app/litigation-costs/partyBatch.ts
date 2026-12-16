import { isApplicantSideParty, stageLevel, type Party, type Stage } from './caseInput';

export const partyLimit = 500; // validateLitigationCostCaseData list limit

export function sameGroup(a: Party, b: Party) {
  return a.group === b.group && (a.group !== '신청외' || isApplicantSideParty(a) === isApplicantSideParty(b));
}

export function partyNumber(party: Party, list: Party[]) {
  return String(list.filter(p => sameGroup(party, p)).findIndex(p => p.id === party.id) + 1);
}

// Preserve the order and IDs used by costs, claims and judgments. Only the display groups rows.
export function pasteParties(parties: Party[], stages: Stage[], start: Party, text: string, uid: () => string) {
  const rows = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  const group = parties.filter(p => sameGroup(p, start));
  const offset = group.findIndex(p => p.id === start.id);
  const next = [...parties];
  const first = stages.find((s, i) => stageLevel(s, i) === '1심');
  const members = { ...first?.members };
  let last = start.id;
  for (const [index, line] of rows.entries()) {
    const cells = line.split('\t').map(cell => cell.trim());
    const [name, number] = cells;
    if (!name || cells.length > 2 || (number && !/^\d+$/.test(number))) {
      return { error: (index + 1) + '행을 확인하세요. 이름 한 열 또는 이름과 1심 번호 두 열을 복사하세요.' };
    }
    const current = group[offset + index];
    if (current?.name.trim() && current.name !== name) {
      return { error: (offset + index + 1) + '번째 당사자명이 이미 있습니다. 빈 행에서 붙여넣으세요.' };
    }
    const party = current ? { ...current, name } : { ...start, id: uid(), name };
    if (current) next[parties.indexOf(current)] = party;
    else next.push(party);
    if (next.length > partyLimit) return { error: '당사자는 전체 500명까지 저장할 수 있습니다.' };
    const entry = members[party.id];
    if (number && (!first || (current && !entry))) return { error: '1심 참여자에게만 번호를 입력할 수 있습니다.' };
    if (number && entry?.number && !entry.numberIsDefault && entry.number !== number) {
      return { error: (index + 1) + '행의 1심 번호가 기존 입력과 다릅니다. 번호를 직접 수정하세요.' };
    }
    if (first && (!current || number)) {
      members[party.id] = {
        ...(entry ?? { role: '', value: '', counterRole: '' }),
        number: number || String(offset + index + 1), numberIsDefault: !number,
      };
    }
    last = party.id;
  }
  return { parties: next, stages: stages.map(s => s === first ? { ...s, members } : s), last, count: rows.length };
}
