import type { LitigationCostCaseData } from '@/lib/litigation-cost-validation';
import { levels, type Cost, type Party, type Rule, type Stage } from './caseInput';

const plaintiff = ['a'];
const defendant = ['A'];
const won = 30000000;

function expense(id: string, owners: string[], paid: number, kind = '변호사보수', options: Partial<Cost> = {}): Cost {
  return { id, kind, ids: [...owners], payer: owners[0], paid: String(paid), refund: '0', shared: owners.length > 1,
    method: '균분', title: '', evidence: '', ...options };
}

function order(id: string, left: string[], right: string[], scope: string, n = 0, claim = ''): Rule {
  return { id, left: [...left], right: [...right], scope, claim, leftMethod: '균분', rightMethod: '균분',
    mode: n === 0 ? '2측 전부 부담' : n === 10 ? '1측 전부 부담' : '비율로 분담', n: String(n), d: '10' };
}

function instance(index: number, left = plaintiff, right = defendant): Stage {
  return {
    id: 's' + index, level: levels[index], number: '', value: String(won), mainValueTarget: '신청인측',
    counter: '', counterValue: '', allocationByClaim: true, useIndividualValues: false,
    members: Object.fromEntries([left, right].flatMap((ids, side) => ids.map((id, i) => [id, {
      number: String(i + 1), role: index ? '' : side ? '피고' : '원고', value: '', counterRole: '',
    }]))),
    orderInput: 'entered', rules: [order('r' + index, left, right, levels[index] + ' 비용')],
    costs: [expense('fee' + index, left, 1800000, '변호사보수', { opponentMethod: '균분' })],
  };
}

// Every factory returns a fresh practice draft without real case numbers or names.
function draft(...stages: Stage[]): LitigationCostCaseData {
  const parties = Object.keys(stages[0].members).map((id): Party => ({
    id, name: id === 'a' ? '가' : id === 'b' ? '나' : id,
    group: id === id.toLowerCase() ? '신청인' : '피신청인',
  }));
  return { schemaVersion: 1, court: '', caseNumber: '', applicationDate: '', parties, stages, applicationCosts: [] };
}

export function basic(kind: 'win' | 'loss' | 'ratio' | 'small' | 'offset') {
  const s = instance(0);
  if (kind === 'loss') {
    s.mainValueTarget = '피신청인측';
    s.members.a.role = '피고';
    s.members.A.role = '원고';
  }
  if (kind === 'small') s.value = '2000000';
  if (kind === 'ratio' || kind === 'offset') s.rules = [order('r0', plaintiff, defendant, '1심 비용', 3)];
  if (kind === 'offset') s.costs.push(expense('other', defendant, 1000000));
  s.costs.push(expense('delivery', plaintiff, 60000, '송달료', { refund: '20000' }));
  const data = draft(s);
  data.applicationCosts.push(expense('application', plaintiff, 1000, '인지대'));
  return data;
}

export function multiple(kind: 'equal' | 'ratio' | 'matrix' | 'outside') {
  if (kind === 'equal') return draft(instance(0, plaintiff, ['A', 'B', 'C']));
  const s = instance(0, ['a', 'b'], kind === 'matrix' ? ['A', 'B'] : defendant);
  s.useIndividualValues = true;
  s.members.a.value = '10000000';
  s.members.b.value = '20000000';
  s.costs[0].method = '안분';
  if (kind === 'matrix') {
    s.useClaimRelations = true;
    s.allocateToClaimOpponents = true;
    s.claimRelations = [
      { id: 'm1', plaintiffId: 'a', defendantIds: ['A'], amount: '10000000' },
      { id: 'm2', plaintiffId: 'b', defendantIds: ['A'], amount: '5000000' },
      { id: 'm3', plaintiffId: 'b', defendantIds: ['B'], amount: '15000000' },
    ];
    s.costs[0].opponentMethod = '안분';
  }
  const data = draft(s);
  if (kind === 'outside') data.parties[1] = { id: 'b', name: '나', group: '신청외', side: '신청인측' };
  return data;
}

export function counter(kind: 'sum' | 'absorb' | 'separate' | 'ratio') {
  const s = instance(0);
  s.counter = '반소';
  s.counterValue = '10000000';
  s.counterFeeMode = kind === 'absorb' ? '흡수' : '합산';
  s.members.a.counterRole = '반소피고';
  s.members.A.counterRole = '반소원고';
  if (kind === 'sum' || kind === 'absorb') {
    s.rules[0].claim = '본소와 반소';
    s.costs = [expense('fee', plaintiff, 4000000, '변호사보수', { claim: '공통', claimSplit: '소가 비율' })];
  } else {
    s.rules = [order('rm', plaintiff, defendant, '1심 비용', kind === 'separate' ? 10 : 3, '본소'),
      order('rc', plaintiff, defendant, '1심 비용', kind === 'separate' ? 0 : 6, '반소')];
    s.costs = [expense('fee', plaintiff, 2000000, '변호사보수', { claim: '공통', claimSplit: '소가 비율' }),
      expense('delivery', defendant, 40000, '송달료', { claim: '본소' })];
  }
  return draft(s);
}

export function appeal(kind: 'single' | 'both' | 'partial' | 'new' | 'total' | 'final' | 'later') {
  const first = instance(0, plaintiff, kind === 'partial' ? ['A', 'B'] : defendant);
  const second = instance(1);
  const both = kind === 'both';
  const byPlaintiff = kind === 'single' || both;
  if (byPlaintiff) first.rules[0] = order('r0', plaintiff, defendant, '1심 비용', 5);
  second.value = both ? '30000000' : '15000000';
  second.appealValues = { main: {
    appellantSide: both ? '양측' : byPlaintiff ? '원고' : '피고',
    plaintiff: byPlaintiff ? { partyIds: ['a'], amount: '15000000' } : { partyIds: [], amount: '' },
    defendant: !byPlaintiff || both ? { partyIds: ['A'], amount: '15000000' } : { partyIds: [], amount: '' },
  } };
  second.members.a.role = both ? '항소인 겸 피항소인' : byPlaintiff ? '항소인' : '피항소인';
  second.members.A.role = both ? '항소인 겸 피항소인' : byPlaintiff ? '피항소인' : '항소인';
  for (const owner of both ? ['a', 'A'] : [byPlaintiff ? 'a' : 'A']) {
    second.costs.push(expense('stamp' + owner, [owner], 108700, '인지대', { stampEntry: 'appeal-total', claim: '공통' }));
  }
  if (both) second.rules[0] = order('r1', plaintiff, defendant, '항소심 비용', 5);
  if (kind === 'new') {
    second.counter = '반소';
    second.counterFeeMode = '합산';
    second.appealCounterMode = 'new';
    second.appealCounterFiling = { plaintiffIds: ['A'], defendantIds: ['a'], value: '5000000', number: '' };
    second.costs[0].claim = '공통';
    second.costs[0].claimSplit = '소가 비율';
    second.costs.push(expense('filing', defendant, 25000, '인지대', { stampEntry: 'counter-filing', claim: '반소' }));
    second.rules[0].claim = '본소와 반소';
  }
  if (kind === 'total') {
    first.rules = [];
    first.orderInput = 'inherit';
    second.rules = [order('r1', plaintiff, defendant, '소송총비용', 2)];
  }
  if (kind !== 'final' && kind !== 'later') return draft(first, second);
  const last = instance(2);
  last.value = second.value;
  last.cassationValues = structuredClone(second.appealValues);
  last.members.a.role = '피상고인';
  last.members.A.role = '상고인';
  last.costs.push(expense('finalStamp', defendant, 145000, '인지대', { stampEntry: 'cassation-total', claim: '공통' }));
  if (kind === 'later') first.rules[0].mode = '각자 부담';
  else { first.rules = []; first.orderInput = 'inherit'; }
  second.rules = [];
  second.orderInput = 'inherit';
  last.rules = [order('r2', plaintiff, defendant, kind === 'later' ? '항소 이후 총비용' : '소송총비용', 4)];
  return draft(first, second, last);
}
