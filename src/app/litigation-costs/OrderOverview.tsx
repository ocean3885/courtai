import { stageLevel, type Stage, type Party } from './caseInput';
import { judgmentSides, orderDescription, orderIssues, orderScopeIssues, orderInputId } from './burdenOrders';
import { orderCoverage } from './orderCoverage';
import { isExpansionStampOrder } from './claimExpansions';

type Props = {
  stages: Stage[];
  parties: Party[];
  label: (p: Party) => string;
  unsupported: string[];
  locate: (target: string) => void;
};

export function OrderOverview({ stages, parties, label, unsupported, locate }: Props) {
  const names = new Map(parties.map(p => [p.id, label(p)]));
  const targets = (ids: string[]) => ids.map(id => names.get(id) || '당사자 확인').join(', ') || '미선택';
  const coverage = unsupported.length ? null : orderCoverage(stages, parties);
  const level = (i: number) => stageLevel(stages[i], i);
  const count = stages.reduce((n, s) => n + s.rules.length, 0);
  return <div className="lc-order-overview">
    <div className="lc-heading">
      <strong>부담주문 요약 · {count}건</strong>
      <span>주문을 선택하면 해당 입력란이 열립니다.</span>
    </div>
    <div className="overflow-x-auto">
      <table aria-label="심급별 부담주문 요약">
        <thead><tr><th>주문</th><th>신청인 측 ↔ 상대방 측</th><th>적용 범위</th><th>부담 방식</th><th>입력 상태</th></tr></thead>
        <tbody>{stages.map((s, i) => {
          const sides = judgmentSides(stages, s, parties);
          const inherited = s.orderInput === 'inherit';
          if (!s.rules.length) return <tr key={s.id}>
            <th scope="row"><button type="button" onClick={() => locate('lc-orders-' + s.id)}>{level(i)} 설정</button></th>
            <td colSpan={3}>{inherited ? '상급심 주문 적용 · 종전 주문 생략' : '판결문에 따라 주문을 확인하고 반영하세요.'}</td>
            <td>{inherited ? '생략' : '미입력'}</td>
          </tr>;
          return s.rules.map((r, j) => {
            const issues = [...orderIssues(s, r, parties), ...orderScopeIssues(r, stages)];
            const expansion = isExpansionStampOrder(s, r);
            const limited = !expansion && (r.scope === '선택 비용' || r.targetStageIds || r.targetCostIds) ||
              r.leftLiability || r.rightLiability || r.mode === '원문만 기록';
            const name = level(i) + ' 주문 ' + (j + 1);
            return <tr key={orderInputId(s.id, r.id)}>
              <th scope="row"><button type="button" onClick={() => locate(orderInputId(s.id, r.id))}>{name}</button></th>
              <td>{targets(r.left)} ↔ {targets(r.right)}</td>
              <td>{[expansion ? '청구확장 인지대' : r.scope, r.claim || (s.counter ? '청구 미선택' : '본소'),
                r.appealPart && r.appealPart + ' 불복분'].filter(Boolean).join(' · ')}</td>
              <td>{orderDescription(r, sides)}</td>
              <td>{issues.length ? <button type="button" className="lc-order-warning" title={issues.join(' ')}
                onClick={() => locate(orderInputId(s.id, r.id))}>{issues.some(m => m.includes('중복')) ? '중복 확인' : '입력 확인'}</button>
                : limited ? '기록 전용' : '입력됨'}</td>
            </tr>;
          });
        })}</tbody>
      </table>
    </div>
    <div className="lc-coverage">
      <strong>비용 발생 심급별 적용 관계</strong>
      {coverage?.groups.map(({ index, claim, sources, total, missing }) =>
        <div key={index + claim}>
          <button type="button" onClick={() => locate('lc-orders-' + stages[index].id)}>{level(index)} {claim}</button>
          {total ? <span>{total - missing.length}/{total}관계 · {sources.length ? sources.map(level).join('·') + ' 주문 적용' : '적용 주문 확인'}</span>
            : <span className="lc-order-warning">참여자·청구 관계 확인</span>}
          {missing.length > 0 && <details className="lc-order-warning">
            <summary>미지정 {missing.length}관계 확인</summary>
            <p>별도 청구로 제외한 관계인지 판결문과 대조하세요.</p>
            {missing.slice(0, 20).map(([a, b], i) => <p key={i}>{label(a)} ↔ {label(b)}</p>)}
            {missing.length > 20 && <p>외 {missing.length - 20}관계</p>}
          </details>}
        </div>)}
    </div>
    {(coverage?.issues ?? unsupported).map(message => <p key={message} className="lc-order-warning">{message}</p>)}
  </div>;
}
