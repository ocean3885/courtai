import { substitutionFrom } from './standards/tax';
import { allocateRanks } from '../auction-distribution';
import { derivativePayment } from './derivative';
import { compare, type Comparison, type Draft, type Movement, type Part } from './priority';
import type { AuctionCaseV2 } from '../auction-distribution-v2';

const secured = (p: Part) => p.kind === 'mortgage' || p.kind === 'fixed';
const tax = (p: Part) => p.kind === 'tax' || p.kind === 'propertyTax';
const title = (p: Part) => [p.name,p.label,p.date].filter(Boolean).join(' · ');
const min = (a: bigint,b: bigint) => a < b ? a : b;
type Relation = [number | null, string];

function relation(a: Part, b: Part, all: Part[], transfer: string): Relation {
  const reverse = (): Relation => {
    const [order,reason] = relation(b,a,all,transfer);
    return [order === null ? null : -order, reason];
  };
  if (a.kind === 'firstWage') {
    if (b.kind === 'small' || b.kind === 'firstWage') return [0,'최우선 임금과 소액보증금 동순위'];
    if (secured(b) && b.date < transfer) return [1,'사용자 취득 전 담보권 우선 · 2002다65905'];
    return [-1,'최우선 임금 · 근로기준법 제38조 제2항'];
  }
  if (b.kind === 'firstWage') return reverse();
  // 한 보증금의 분할 구간을 동순위로 연결하면 중간 담보권과 가짜 순환이 생긴다.
  // splitTenants가 만든 구간은 뒤 구간일수록 대항할 수 있는 권리가 줄어든다.
  if (a.kind === 'small' && b.kind === 'small' && a.claimKey && a.claimKey === b.claimKey) {
    const coverage = (part: Part) => Object.values(part.against ?? {}).filter(Boolean).length;
    return [Math.sign(coverage(b) - coverage(a)), '동일 보증금 중 상대 담보권에 우선하는 구간부터 배정'];
  }
  if (a.kind === 'small' && secured(b) && a.against?.[b.date] === false)
    return [1,'담보권 취득 당시 보호 범위 밖 · 임대차보호법 시행령 부칙'];
  if (b.kind === 'small' && secured(a)) return reverse();
  if (tax(a) && secured(b) && b.date < transfer) {
    const wins = a.comprehensive || a.previousLimit;
    return [wins ? -1 : 1,wins ? '국세기본법 제35조 · 종부세 또는 직전 보유자 한도' : '이전 소유자 당시 권리 우선'];
  }
  if (tax(b) && secured(a) && a.date < transfer) return reverse();
  if (a.kind === 'wage') {
    if (b.kind === 'wage') return [0,'일반 임금 동순위'];
    const ahead = secured(b) || b.kind === 'small' || ((tax(b) || b.kind === 'charge') &&
      all.some(p => secured(p) && relation(b,p,all,transfer)[0] === -1));
    return [ahead ? 1 : -1,'일반 임금과 담보권 및 선순위 조세 · 근로기준법 제38조 제1항'];
  }
  if (b.kind === 'wage') return reverse();
  if (tax(a) && a.kind === b.kind) {
    // Tax dates only establish position relative to intervening securities.
    const above = (t: Part) => all.filter(p => secured(p) && relation(t,p,all,transfer)[0] === 1).length;
    return [Math.sign(above(a)-above(b)),'담보권과의 선후를 먼저 반영한 뒤 조세 간 압류선착 조정'];
  }
  if (a.kind === 'fixed' && b.kind === 'fixed' && a.date === b.date && a.claimKey === b.claimKey)
    return [0,'동일 임차권의 동일 기준일'];
  return compare(a,b);
}

// Ties have edges in both directions. Condense strongly connected groups
// before ranking so unrelated senior or junior claims never join a cycle.
function components(edges: number[][]) {
  const index = edges.map(() => -1), low = [...index], stack: number[] = [];
  const active = new Set<number>(), groups: number[][] = [];
  let n = 0;
  function visit(i: number) {
    low[i] = index[i] = n++;
    active.add(i); stack.push(i);
    edges[i].forEach((order,j) => {
      if (i === j || order > 0) return;
      if (index[j] < 0) { visit(j); low[i] = Math.min(low[i], low[j]); }
      else if (active.has(j)) low[i] = Math.min(low[i],index[j]);
    });
    if (low[i] !== index[i]) return;
    const group = [];
    let j;
    do {
      j = stack.pop()!;
      active.delete(j); group.push(j);
    } while (i !== j);
    groups.push(group);
  }
  edges.forEach((_,i) => { if (index[i] < 0) visit(i); });
  return groups.reverse();
}

const patterns = [
  ['propertyTax','mortgage','small'], ['charge','mortgage','tax'],
  ['mortgage','tax','provisional'], ['mortgage','tax','provisional','provisional'],
  ['mortgage','propertyTax','firstWage'],
];
function absorb(group: number[], parts: Part[], edges: number[][], moves: Movement[]) {
  if (group.every(i => group.every(j => !edges[i][j]))) return true;
  const signature = group.map(i => parts[i].kind).sort().join();
  const pattern = patterns.find(p => [...p].sort().join() === signature);
  if (!pattern) return false;
  const members = [...group].sort((i,j) => pattern.indexOf(parts[i].kind) - pattern.indexOf(parts[j].kind));
  // Fix both budgets at initial allocation. Amounts received are never reabsorbed.
  const capacity = parts.map(p => p.initial!);
  for (const i of members) {
    const receiver = parts[i];
    let need = receiver.claim - receiver.initial!;
    const donors = group.filter(j => edges[i][j] < 0);
    // Lowest-ranking sources first, with proportional deductions for tied attachments.
    while (need && donors.length) {
      const last = donors.filter(j => donors.every(k => edges[j][k] >= 0));
      if (!last.length) return false;
      const deductions = last.map(j => ({priority:1,claim:parts[j].claim,paid:0n,unpaid:parts[j].claim}));
      const budget = min(need,last.reduce((sum,j) => sum + capacity[j],0n));
      allocateRanks(deductions,budget);
      let left = budget;
      for (const [k,j] of last.entries()) {
        const amount = min(capacity[j], deductions[k].paid);
        capacity[j] -= amount;
        left -= amount;
        parts[j].paid -= amount;
        receiver.paid += amount;
        need -= amount;
        if (amount) moves.push({fromRow:j,toRow:i,kind:'흡수',from:title(parts[j]),to:title(receiver),amount,reason:'최초 미배당 한도 내 후순위 안분액 흡수'});
        donors.splice(donors.indexOf(j),1);
      }
      if (left) {
        const j = last.find(j => capacity[j] >= left);
        if (j === undefined) return false;
        parts[j].paid -= left; capacity[j] -= left; receiver.paid += left; need -= left;
        moves.push({fromRow:j,toRow:i,kind:'흡수',from:title(parts[j]),to:title(receiver),amount:left,reason:'동순위 재원 부족분 조정'});
      }
    }
  }
  return true;
}

function adjustTaxes(parts: Part[], moves: Movement[], issues: string[], data: AuctionCaseV2) {
  for (const kind of ['tax','propertyTax']) {
    const taxes = parts.filter(p => p.kind === kind);
    const first = taxes.filter(p => p.seizureKind === 'first');
    if (taxes.length <= 1) continue;
    if (first.length > 1 && first.some(p => p.name !== first[0].name || p.seizure !== first[0].seizure)
      || taxes.some(p => p.seizureKind === 'join' && (!first.length || p.seizure! <= first[0].seizure!))) {
      issues.push('최초 압류와 참가압류의 순서 및 유효 여부를 확인하세요.'); return;
    }
    const others = taxes.filter(p => p.seizureKind !== 'first');
    if (!first.length && new Set(others.map(p => p.priority)).size > 1 && others.some(p => p.paid < p.claim)) {
      issues.push('담보권 전후에 경합하는 미압류 조세의 안분 검토가 필요합니다.'); return;
    }
    if (first.length && others.filter(p => p.paid).length > 1 && first.some(p => p.paid < p.claim)) {
      issues.push('복수 후순위 조세 사이의 조정 비율을 검토하세요.'); return;
    }
    for (const winner of first) for (const donor of others) {
      const amount = min(winner.claim-winner.paid,donor.paid);
      if (amount <= 0n) continue;
      winner.paid += amount; donor.paid -= amount;
      moves.push({fromRow:parts.indexOf(donor),toRow:parts.indexOf(winner),kind:'압류선착',from:title(donor),to:title(winner),amount,reason:'최초 압류 '+winner.seizure+' · 국세기본법 제36조 / 지방세기본법 제73조'});
    }
  }
  // An unpaid slice of a small deposit remains part of the same housing
  // claim for substitution. Never duplicate that balance in rank totals.
  const balance = (p: Part) => p.claim - p.paid + parts
    .filter(q => q.claimKey === p.claimKey && q.kind === 'small')
    .reduce((sum,q) => sum + q.claim - q.paid,0n);
  const candidates = parts.filter(p => p.eligibleDate && balance(p) > 0n);
  const taxes = parts.filter(p => p.kind === 'propertyTax' && p.paid && candidates.some(c => c.eligibleDate! < p.date));
  if (!taxes.length) return;
  if (taxes.some(t=>t.reviewSubstitution)) {
    issues.push('새로 지정한 당해세 후보는 주택보증금 대신 변제 적용 여부를 별도 검토하세요.'); return;
  }
  if (taxes.length > 1 || candidates.filter(c => c.eligibleDate! < taxes[0].date).length > 1) {
    issues.push('여러 건의 대신 변제가 경합합니다. 수령 순서와 한도를 검토하세요.'); return;
  }
  const source = taxes[0], target = candidates.find(c => c.eligibleDate! < source.date)!;
  if (!data.rules?.approval || data.rules.approval < (source.national ? substitutionFrom.nationalTax : substitutionFrom.localTax)) {
    issues.push('당해세 대신 변제의 매각허가결정일과 경과규정을 확인하세요.'); return;
  }
  const amount = min(source.paid,balance(target));
  source.substitute = amount; source.beneficiary = target.name; source.beneficiaryKey = target.claimKey;
  moves.push({fromRow:parts.indexOf(source),toRow:parts.indexOf(target),kind:'대신 변제',from:title(source),to:target.name,amount,
    reason:(source.national ? '국세기본법 제35조 제7항' : '지방세기본법 제71조 제6항') + ' · 순위 유지, 미변제 보증금 한도'});
}

export function agencyPayment(p: Part) {
  if (!p.agency || !p.agencyName || p.settlement === 'deposit') return 0n;
  const workerShare = p.claim - p.agency;
  return p.paid > workerShare ? min(p.agency, p.paid - workerShare) : 0n;
}

export function settle(parts: Part[], available: bigint, issues: string[], comparisons: Comparison[], data: AuctionCaseV2): Draft | undefined {
  if (parts.length > 300) { issues.push('분할 후 300개 권리까지 계산할 수 있습니다.'); return; }
  if (parts.some(p => tax(p) && p.seizureKind === 'join' &&
      !parts.some(q => q.kind === p.kind && q.seizureKind === 'first'))) {
    issues.push('참가압류에 대응하는 최초 압류 내역을 확인하세요.'); return;
  }
  const moves: Movement[] = [], edges = parts.map(() => parts.map(() => 0));
  for (let i=0;i<parts.length;i++) for (let j=i+1;j<parts.length;j++) {
    const [order,reason] = relation(parts[i],parts[j],parts,data.ownershipTransferDate);
    const left = title(parts[i]), right = title(parts[j]);
    if (order === null) { issues.push(left+' / '+right+' · '+reason); return; }
    edges[i][j] = order; edges[j][i] = -order;
    comparisons.push({left,right,order,reason});
  }
  const groups = components(edges);
  groups.forEach((group,k) => group.forEach(i => { parts[i].priority = k+1; }));
  const remainder = allocateRanks(parts,available);
  parts.forEach(p => { p.initial = p.paid; });
  for (const group of groups) {
    if (!absorb(group,parts,edges,moves)) {
      issues.push('검증 범위 밖의 순환관계입니다. 흡수 순서 검토가 필요합니다.'); return;
    }
  }
  parts.forEach(p => { p.afterAbsorption = p.paid; });
  adjustTaxes(parts,moves,issues,data);
  if (issues.length) return;
  let deposit=0n;
  const totals = new Map<string,bigint>();
  const credit = (name: string,amount: bigint) => totals.set(name,(totals.get(name) || 0n)+amount);
  for (const p of parts) {
    p.unpaid = p.claim-p.paid;
    if (p.settlement==='deposit'){deposit+=p.paid;continue;}
    const agency = agencyPayment(p);
    const deriv = derivativePayment(p);
    if(agency)credit(p.agencyName!,agency);
    if(deriv)credit(p.derivativeName!,deriv);
    const ownAmount = p.paid-(p.substitute || 0n)-agency-deriv;
    if (!p.derivativeKind || p.derivativeKind !== 'fullSubrogation' || ownAmount > 0n) {
      credit(p.recipient || p.name, ownAmount);
    }
    if (p.beneficiary) credit(p.beneficiary,p.substitute!);
  }
  const payouts = Array.from(totals,([name,amount]) => ({name,amount}));
  const distributed = parts.reduce((sum,p) => sum+p.paid,0n);
  if (parts.some(p => p.unpaid < 0n || p.paid < (p.substitute || 0n)) ||
    payouts.reduce((sum,p) => sum+p.amount,0n) + deposit !== distributed ||
    parts.reduce((sum,p) => sum+p.afterAbsorption!,0n) !== distributed ||
    remainder < 0n || distributed + remainder !== available) {
    issues.push('배당·흡수·수령액 합계 또는 채권 한도 검산 실패'); return;
  }
  // Keep movement endpoints unambiguous even for identically labelled slices.
  const rows = [...parts].sort((a,b) => a.priority-b.priority);
  const positions = new Map(rows.map((row,index) => [row,index]));
  for (const move of moves) {
    move.fromRow = positions.get(parts[move.fromRow])!;
    move.toRow = positions.get(parts[move.toRow])!;
  }
  return { rows, remainder, distributed, deposit,payout:distributed-deposit, movements:moves, payouts };
}
