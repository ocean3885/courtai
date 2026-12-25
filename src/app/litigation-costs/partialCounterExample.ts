import type { LitigationCostCaseData } from '@/lib/litigation-cost-validation';
import type { Cost, Party, Rule, Stage } from './caseInput';

// 사례로 풀어보는 소송비용액 계산방법 (2023.12.15), 본소 및 일부반소 사례
export function partialCounterCase(): LitigationCostCaseData {
  const plaintiffs = ['a', 'b', 'c', 'd'];
  const defendants = ['A', 'B'];
  const ids = [...plaintiffs, ...defendants];
  const amounts = [102385183, 201321634, 4000000, 4000000, 311706817, 311706817];
  const parties: Party[] = ids.map((id, i) => ({ id, group: i < 4 ? '신청인' : '피신청인', name: '가나다라AB'[i] }));
  const rule = (id: string, left: string[], right: string[], claim: string, mode = '비율로 분담'): Rule => ({
    id, left: [...left], right: [...right], claim, scope: '소송총비용', mode, n: '3', d: '10', leftMethod: '균분', rightMethod: '균분',
  });
  let serial = 0;
  const cost = (kind: string, ids: string[], paid: number, claim?: Cost['claim'], refund = 0, title = ''): Cost => ({
    kind, ids: [...ids], claim, id: 'c' + ++serial, payer: ids[0], paid: String(paid), refund: String(refund),
    title, evidence: '', shared: ids.length > 1,
    method: kind === '변호사보수' || kind === '인지대' ? '안분' : '균분',
  });
  const stages = (['1심', '항소심'] as const).map((level, i): Stage => ({
    id: 's' + i, level, number: '', allocationByClaim: true, mainValueTarget: '신청인측', counter: '반소', value: '311706817',
    counterValue: '24257250', counterFeeMode: '합산',
    members: Object.fromEntries(ids.map((id, j) => [id, {
      number: String(j < 4 ? j + 1 : j - 3), counterRole: j === 4 ? '반소원고' : j < 2 ? '반소피고' : '',
      role: i ? '항소인 겸 피항소인' : j < 4 ? '원고' : '피고', value: String(amounts[j]),
    }])),
    partialCounter: { counterPlaintiffIds: ['A'], counterDefendantIds: ['a', 'b'] },
    allocateToClaimOpponents: true, allocateToCounterClaimOpponents: true,
    claimRelations: plaintiffs.map((plaintiffId, j) => ({
      id: 'main' + j, plaintiffId, defendantIds: [...defendants], common: true, amount: String(amounts[j]),
    })),
    counterClaimRelations: [{
      id: 'counter', plaintiffId: 'A', defendantIds: ['a', 'b'], amount: '24257250', common: true,
    }],
    ...(i ? { appealCounterMode: 'prior', appealValues: {
      main: { appellantSide: '양측', plaintiff: { partyIds: [...plaintiffs], amount: '153384692' },
        defendant: { partyIds: [...defendants], amount: '158322125' } },
      counter: { appellantSide: '원고', plaintiff: { partyIds: ['A'], amount: '24257250' },
        defendant: { partyIds: [], amount: '' } },
    } } : {}),
    orderInput: i ? 'entered' : 'inherit',
    rules: i ? [
      rule('r1', ['a', 'b'], ['A'], '본소와 반소'),
      rule('r2', ['a', 'b'], ['B'], '본소'),
      rule('r3', ['c', 'd'], defendants, '본소', '2측 전부 부담'),
    ] : [],
    costs: [
      cost('변호사보수', plaintiffs, 11759640, '공통'),
      cost('변호사보수', defendants, i ? 4050000 : 7150000, '공통'),
      ...(i ? [
        { ...cost('인지대', plaintiffs, 902400, '공통', 451200), stampEntry: 'appeal-total' as const },
        { ...cost('인지대', defendants, 1060100, '공통', 530050), stampEntry: 'appeal-total' as const },
        cost('송달료', defendants, 244800, '공통', 142118),
        cost('기타 비용', defendants, 700000, '본소', 0, '사실조회·검증비용'),
      ] : [
        { ...cost('인지대', plaintiffs, 1171600, '본소'), stampEntry: 'claim' as const },
        { ...cost('인지대', ['A'], 102600, '반소'), stampEntry: 'claim' as const },
        cost('송달료', plaintiffs, 135000, '본소', 104044),
        cost('송달료', ['A'], 141000, '반소', 108669),
        cost('기타 비용', plaintiffs, 1600000, '본소', 400000, '감정료'),
      ]),
    ],
  }));
  const applicationCosts = [cost('인지대', plaintiffs, 900), cost('송달료', plaintiffs, 26393)];
  return { schemaVersion: 1, court: '', caseNumber: '', applicationDate: '', parties, stages, applicationCosts };
}
