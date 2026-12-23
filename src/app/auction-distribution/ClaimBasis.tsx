import { agencyPayment } from '@/lib/auction/settle';
import { derivativeKindLabel, derivativePayment } from '@/lib/auction/derivative';
import type { AuctionReview } from '@/lib/auction/review';
import type { Part } from '@/lib/auction/priority';
import { formatWon, formatPercent } from '@/lib/auction-distribution';

type Props = {
  result: AuctionReview;
  review?: AuctionReview['reviews'][number];
  date?: string;
  expanded: boolean;
  invalid: boolean;
  selected?: Part;
};

function RankBasis({ part, result }: { part: Part; result: AuctionReview }) {
  const title = (p: Part) => [p.name,p.label,p.date].filter(Boolean).join(' · ');
  const label = title(part);
  const all = result.draft!.rows;
  const prior = all.filter(p => p.priority < part.priority);
  const peers = all.filter(p => p.priority === part.priority);
  const total = peers.reduce((sum,p) => sum+p.claim,0n);
  const available = result.available - prior.reduce((sum,p) => sum+(p.initial ?? p.paid),0n);
  // Comparison captions can coincide for two claims. Never guess which one a caption refers to.
  const comparisons = all.filter(p => title(p) === label).length === 1
    ? result.comparisons.filter(c => c.left === label || c.right === label) : [];
  return <div className="space-y-1 border-l-2 border-[#137975] pl-2">
    <p className="font-semibold">{part.priority}순위 · {part.label} {part.date && '· 순위일 ' + part.date}</p>
    <p>{prior.length ? '앞 순위 ' + prior.length + '건에 최초 배정 후' : '첫 배당 순위'} · 이 순위의 배당 재원 {formatWon(available)}</p>
    {comparisons.length > 0 && <details>
      <summary className="cursor-pointer text-[#137975]">다른 권리와 순위를 비교한 근거 {comparisons.length}건</summary>
      <ul className="list-disc pl-4">{comparisons.map((c,i) => <li key={i}>
        {c.left === label ? c.right : c.left} · {(c.left === label ? c.order : -c.order) < 0 ? '이 채권 우선' : c.order === 0 ? '동순위' : '상대 채권 우선'} · {c.reason}
      </li>)}</ul>
    </details>}
    {peers.length > 1 && available < total && <p>
      최초 안분 · {formatWon(available)} × {formatWon(part.claim)} ÷ 같은 순위 채권 합계 {formatWon(total)}
      {' '}→ {formatWon(part.initial ?? part.paid)} (원 단위 배정)
    </p>}
    {part.initial !== undefined && part.initial !== part.paid && <p>
      최초 배정액 {formatWon(part.initial)} {part.paid > part.initial ? '+' : '−'} 조정액{' '}
      {formatWon(part.paid > part.initial ? part.paid - part.initial : part.initial - part.paid)} = {formatWon(part.paid)}
    </p>}
    <p>채권액 {formatWon(part.claim)} · <strong>배당액 {formatWon(part.paid)}</strong> · 배당비율 {formatPercent(part.paid,part.claim)}
      {part.settlement === 'deposit' && ' · 공탁'}</p>
    {part.recipient && <p>수령인 {part.recipient}</p>}
    {agencyPayment(part) > 0n && <p>{part.agencyName} 지급분 {formatWon(agencyPayment(part))}</p>}
    {!!part.substitute && <p>{part.beneficiary}에게 대신 변제 {formatWon(part.substitute)}</p>}
    {part.derivativeKind && part.settlement !== 'deposit' && <p>{part.derivativeName} · {derivativeKindLabel(part.derivativeKind)} 수령액 {formatWon(derivativePayment(part))}</p>}
  </div>;
}

export function ClaimBasis({ result, review, date, expanded, invalid, selected }: Props) {
  const draft = invalid ? undefined : result.draft;
  const rows = draft?.rows.filter(p => p.claimKey === review?.key);
  const parent = review && draft?.rows.find(p => p.derivativeClaimKey === review.key);
  const paid = rows?.reduce((sum, part) => sum + part.paid, 0n);
  const incoming = draft?.rows.reduce((sum, part) =>
    part.beneficiaryKey && part.beneficiaryKey === review?.key && part.settlement !== 'deposit'
      ? sum + (part.substitute ?? 0n) : sum, 0n) ?? 0n;
  const deductions = { '공탁': 0n, '대신 변제': 0n, '공단 지급': 0n, '대위자 지급': 0n, '질권자 지급': 0n };
  for (const part of rows ?? []) {
    if (part.settlement === 'deposit') {
      deductions['공탁'] += part.paid;
      continue;
    }
    const agency = agencyPayment(part);
    const linked = derivativePayment(part);
    deductions['공단 지급'] += agency;
    deductions['대신 변제'] += part.substitute ?? 0n;
    deductions[part.derivativeKind === 'pledge' ? '질권자 지급' : '대위자 지급'] += linked;
    if (part.recipient && part.recipient !== part.name) {
      deductions['대위자 지급'] += part.paid - agency - linked - (part.substitute ?? 0n);
    }
  }
  const adjustments = Object.entries(deductions).filter(([, amount]) => amount > 0n);
  const received = paid === undefined ? undefined :
    adjustments.reduce((sum, [, amount]) => sum - amount, paid + incoming);
  if (invalid || !review || review.issues.length) return <p>산정 보류 · {invalid ? '금액 입력을 확인하세요.' : review?.issues[0] || '입력 자료를 확인하세요.'}</p>;
  if (review.excluded) return <p>배당 제외 · {review.reasons[0]}</p>;
  if (parent) return <div className="space-y-1">
    <p>{parent.name}의 담보권 배당액 {formatWon(parent.paid)}에서 분배합니다.</p>
    <p>{review.reasons.join(' · ')}</p>
    <strong>{review.name} 예상 총수령액 {formatWon(parent.settlement === 'deposit' ? 0n : derivativePayment(parent))}</strong>
  </div>;

  const detail = result.detailed?.find(r => JSON.stringify([r.creditorId,r.claimId]) === review.key);
  const mortgage = detail?.mortgage;
  const unsecured = detail?.unsecured;
  const wage = detail?.wage;
  const maximum = detail?.claim.facts.maximumAmount?.value;
  const registeredPrincipal = detail?.claim.facts.registeredPrincipal?.value;
  const entry = review.entry;
  const record = entry.optional && entry.record.endsWith('미입력') ? '' : entry.record;
  const reasons = [...new Set(review.reasons.filter(s => s !== entry.record && s !== entry.basis))];
  return <section aria-label="채권별 계산 근거" className="space-y-3 rounded border border-[#b9d9d7] bg-[#f1f9f8] p-3 text-left text-[13px] leading-5 text-[#17365d]">
    <div className="flex flex-wrap justify-between gap-2">
      <strong>{review.name} · {review.title}</strong>
      <span className="text-xs">적용 기준일 {date || '미입력'}</span>
    </div>
    {expanded && <>
      <div>
        <h4 className="font-bold">① 채권액 산정</h4>
        <p>{entry.registered && !entry.application && '당연배당 · '}{[entry.basis,entry.explanation,record].filter(Boolean).join(' · ')}</p>
        {detail?.claim.facts.reported?.value !== 'no' && <p>신고액 {formatWon(review.reported)}</p>}
        {unsecured && unsecured.principal !== undefined && unsecured.interest !== undefined && unsecured.costs !== undefined &&
          <p>원금 {formatWon(unsecured.principal)} + 이자 {formatWon(unsecured.interest)} + 비용 {formatWon(unsecured.costs)}</p>}
        {wage && wage.top !== undefined && wage.other !== undefined &&
          <p>최우선 임금 등 {formatWon(wage.top)} · 그 밖의 근로관계채권 {formatWon(wage.other)} · 지연손해금 {formatWon(wage.delay ?? 0n)}</p>}
        {mortgage && <p>
          {mortgage.collateral !== undefined && '담보 범위 내 채권액 ' + formatWon(mortgage.collateral)}
          {mortgage.recognized !== undefined && ' · 신청 범위 반영액 ' + formatWon(mortgage.recognized)}
          {detail?.claim.facts.mortgageType?.value === 'maximum' && maximum && /^\d+$/.test(maximum) && ' · 채권최고액 ' + formatWon(BigInt(maximum))}
          {detail?.claim.facts.mortgageType?.value === 'ordinary' && registeredPrincipal && /^\d+$/.test(registeredPrincipal) && ' · 등기 원금 ' + formatWon(BigInt(registeredPrincipal))}
          {mortgage.secured !== undefined && ' · 한도 적용 후 담보권액 ' + formatWon(mortgage.secured)}
        </p>}
        {mortgage?.fixedDate && <p>피담보채권 확정일 {mortgage.fixedDate} · {mortgage.fixedReason}</p>}
        {review.reported > review.admitted && <p>배당기준액에서 제외된 금액 {formatWon(review.reported-review.admitted)}</p>}
        <strong>배당기준액 {formatWon(review.admitted)}</strong>
        <ul className="mt-1 list-disc pl-4">{reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
      </div>
      <div className="space-y-2">
        <h4 className="font-bold">② 순위와 배당액 산정</h4>
        {rows && rows.length > 1 && <p>이 채권은 {rows.length}개 항목으로 나누어 배당합니다. 아래 합계에는 모든 항목이 포함됩니다.</p>}
        {rows?.map((part,i) => <div key={i} className={selected === part && rows.length > 1 ? 'bg-white py-1' : ''}>
          <RankBasis part={part} result={result}/>
        </div>)}
      </div>
    </>}
    <div className="space-y-1 border-t border-[#b9d9d7] pt-2">
      <h4 className="font-bold">③ 예상 수령액</h4>
      <p>예상 배당액 {paid === undefined ? '보류' : formatWon(paid)}</p>
      {paid !== undefined && received !== undefined && (incoming > 0n || adjustments.length > 0) && (
        <p>배당액 {formatWon(paid)}
          {incoming > 0n && ` + 대신 변제 수령분 ${formatWon(incoming)}`}
          {adjustments.map(([label, amount]) => ` − ${label} ${formatWon(amount)}`)}
          <strong> = {formatWon(received)}</strong>
        </p>
      )}
      {received !== undefined && <strong className="text-[#0d5c59]">{review.name} 예상 총수령액 {formatWon(received)}</strong>}
    </div>
  </section>;
}
