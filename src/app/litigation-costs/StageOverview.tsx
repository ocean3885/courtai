import { costOwnerIds, costOwnership, isApplicantCost, usesClaimRelations, type Cost, type Level, type Party, type Stage } from './caseInput';
import { allocationSums, type Claim } from './allocationReuse';
import { stageClaimRelations } from './relationValues';
import { expenseNet, inferredCostAppealPart, inferredCostClaim, resolveFeeBasisValue, stageClaimValueWithExpansion } from './costReview';
import { stampCostLabel } from './stampCosts';

const won = (amount: bigint | null) => amount === null ? '확인 필요' : amount.toLocaleString('ko-KR') + '원';

function allocationMode(stage: Stage, claim: Claim) {
  if (usesClaimRelations(stage, claim)) return '청구 관계별 ' + stageClaimRelations(stage, claim).length + '건';
  const individual = claim === '반소' ? stage.useCounterIndividualValues : stage.useIndividualValues !== false;
  return individual ? '당사자별 소가' : '소가 안분 미사용';
}

type Props = {
  stage: Stage;
  parties: Party[];
  level: Level;
  label: (p: Party) => string;
  onEdit: (id: string) => void;
  onCopy: (cost: Cost) => void;
};

export function StageOverview({ stage, parties, level, label, onEdit, onCopy }: Props) {
  const claims: Claim[] = stage.counter ? ['본소', '반소'] : ['본소'];
  const people = new Map(parties.map(p => [p.id, label(p)]));
  const costs = stage.costs;
  const totals = [0n, 0n];
  let incomplete = 0;
  const rows = costs.map(cost => {
    const side = isApplicantCost(cost, parties) ? 0 : 1;
    let net = null;
    try {
      net = expenseNet(cost);
      totals[side] += net;
    } catch { incomplete++; }
    const claim = inferredCostClaim(cost, stage, parties);
    const part = inferredCostAppealPart(cost, stage);
    const name = cost.kind === '인지대' ? stampCostLabel(cost, stage, claim, part) : cost.title || cost.kind;
    const owners = costOwnerIds(cost).map(id => people.get(id) || '당사자 확인');
    const ownership = costOwnership(cost);
    const method = ownership.type === 'shared' && owners.length > 1 ? ownership.method || '선택 필요' : '';
    const copyable = cost.kind === '기타 비용' || cost.kind === '송달료';
    return <tr key={cost.id}>
      <th scope="row">{name}</th>
      <td>{owners.join(', ') || (side ? '피신청인 측 미선택' : '신청인 측 미선택')}</td>
      <td>{claim || '확인 필요'}{part && part !== '공통' && ' · ' + part + ' 불복분'}
        {cost.kind === '변호사보수' && <small>보수 산정 소가 {won(resolveFeeBasisValue(cost, stage))}</small>}
      </td>
      <td>{method && '귀속 ' + method + ' · '}상대방 {cost.opponentMethod || '자동'}
        {(cost.ruleId || cost.mainRuleId || cost.counterRuleId) && <small>부담주문 직접 지정</small>}
        {cost.claimSplit && <small>본소·반소 {cost.claimSplit}</small>}
        {cost.appealSplit && <small>불복분 {cost.appealSplit}</small>}
      </td>
      <td className="text-right whitespace-nowrap">{won(net)}</td>
      <td className="whitespace-nowrap">
        <button type="button" onClick={() => onEdit(cost.id)}>입력 위치</button>
        {copyable && <button type="button" disabled={costs.length >= 500}
          title="금액과 증빙을 비우고 같은 비용 유형과 배분 설정으로 새 항목을 만듭니다."
          onClick={() => onCopy(cost)}>설정 복제</button>}
      </td>
    </tr>;
  });
  return <details className="lc-overview">
    <summary>{level} 소가·지출비용 확인표 · {costs.length}건
      {stage.counter && stage.counterFeeMode && ' · 본소·반소 보수 ' + stage.counterFeeMode}
      {incomplete > 0 && <span> · 금액 확인 {incomplete}건</span>}
    </summary>
    <div className="lc-values">
      {claims.map(claim => <div key={claim}>
        <strong>{claim} 전체 소가 {won(stageClaimValueWithExpansion(stage, claim))}</strong>
        <span>{allocationMode(stage, claim)}</span>
        {allocationSums(stage, parties, claim).map(({ title, total }) => <span key={title}>{title} {won(total)}</span>)}
      </div>)}
    </div>
    {costs.length > 0 && <>
      <div className="overflow-x-auto">
        <table aria-label={level + ' 지출비용 요약'}>
          <thead><tr><th>비용명</th><th>귀속자</th><th>청구 범위</th><th>비용별 배분</th><th>실지출액</th><th>관리</th></tr></thead>
          <tbody>{rows}</tbody>
          <tfoot><tr><th scope="row">{incomplete ? '입력액 소계' : '실지출 합계'}</th>
            <td colSpan={3}>신청인 측 {won(totals[0])} · 피신청인 측 {won(totals[1])}</td>
            <td className="text-right whitespace-nowrap">{won(totals[0] + totals[1])}</td><td /></tr></tfoot>
        </table>
      </div>
      <p>실지출액은 납부액에서 환급액을 뺀 금액입니다. {incomplete > 0 && '금액 확인이 필요한 항목은 소계에서 제외했습니다. '}
        송달료와 기타 비용은 금액·증빙을 제외한 설정만 복제합니다.</p>
    </>}
  </details>;
}
