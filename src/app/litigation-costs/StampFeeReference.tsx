import type { ClaimExpansion, Level, Stage } from './caseInput';
import { appealCounterFilingValue } from './appealCounter';
import { expansionStampEstimate, stampFeeEstimate, stampScopeValue, summedStampScopeValues, type StampScope } from './stampCosts';

const won = (value: bigint) => `${value.toLocaleString('ko-KR')}원`;
const referenceBox = 'space-y-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700';
const calculationLines = 'space-y-0.5 break-words tabular-nums';

function StampPaperLine({ value, estimate, label = '서면 제출' }: {
  value: bigint; estimate: ReturnType<typeof stampFeeEstimate>; label?: string;
}) {
  const { amount, rate, addition, multiplier, adjustment } = estimate;
  const base = `${won(value)} × ${Number(rate) / 100}%${addition > 0n ? ` + ${won(addition)}` : ''}`;
  const formula = multiplier === 10n ? base : `(${base}) × ${Number(multiplier) / 10}`;
  return <p>{label} · {formula} {adjustment ? '→' : '='} <strong>{won(amount)}</strong>{adjustment && ` (${adjustment})`}</p>;
}

function StampElectronicLine({ paper, electronicAmount, electronicTruncated }: {
  paper: bigint; electronicAmount: bigint; electronicTruncated: boolean;
}) {
  return <p>전자소송 · {won(paper)} × 0.9 {electronicTruncated ? '→' : '='} <strong>{won(electronicAmount)}</strong>{electronicTruncated && ' (100원 미만 버림)'}</p>;
}

export function StampFeeReference({ stage, level, scopes }: { stage: Stage; level: Level; scopes: StampScope[] }) {
  const summed = summedStampScopeValues(stage, level, scopes);
  const rows = summed ? [{
    key: '합산', value: summed.total, isCounter: false,
    heading: <>합산 소가 · 본소 {won(summed.main)} + 반소 {won(summed.counter)} = <strong>{won(summed.total)}</strong></>,
  }] : scopes.flatMap(scope => {
    const value = stampScopeValue(scope, stage);
    if (value === null || value <= 0n) return [];
    const heading = scope.appealPart ? `${scope.claim} ${scope.appealPart} 불복분` : scope.claim;
    return [{ key: scope.key, value, isCounter: scope.claim === '반소', heading }];
  });
  if (!rows.length) return null;

  return <div className={referenceBox}>
    <p className="font-semibold text-slate-800">소가 기준 인지액 (참고)</p>
    {rows.map(({ key, value, heading }) => {
      const estimate = stampFeeEstimate(value, level);
      return <div key={key} className={calculationLines}>
        {level !== '1심' && <p className="font-medium">{heading}</p>}
        <StampPaperLine value={value} estimate={estimate} />
        <StampElectronicLine paper={estimate.amount} electronicAmount={estimate.electronicAmount} electronicTruncated={estimate.electronicTruncated} />
      </div>;
    })}
    {rows.some(row => row.isCounter) && <p className="text-slate-600">본소와 목적이 같은 반소장의 차액은 반영하지 않습니다.</p>}
  </div>;
}

export function CounterFilingStampFeeReference({ stage }: { stage: Stage }) {
  const value = appealCounterFilingValue(stage);
  if (value === null || value <= 0n) return null;
  const estimate = stampFeeEstimate(value, '항소심');
  return <div className={referenceBox}>
    <p className="font-semibold text-slate-800">소가 기준 인지액 (참고)</p>
    <div className={calculationLines}>
      <p className="font-medium">신규 반소 제기</p>
      <StampPaperLine value={value} estimate={estimate} />
      <StampElectronicLine paper={estimate.amount} electronicAmount={estimate.electronicAmount} electronicTruncated={estimate.electronicTruncated} />
    </div>
    <p className="text-slate-600">본소와 목적이 같은 반소장의 차액은 반영하지 않습니다.</p>
  </div>;
}

export function ExpansionStampFeeReference({ expansion }: { expansion: ClaimExpansion }) {
  const estimate = expansionStampEstimate(expansion);
  return <div className={referenceBox} aria-live="polite">
    <p className="font-semibold text-slate-800">{expansion.claim} 청구확장 인지대 차액 계산 (참고)</p>
    {estimate ? <div className={calculationLines}>
      {estimate.beforeFee
        ? <StampPaperLine label="변경 전 기준" value={estimate.beforeValue} estimate={estimate.beforeFee} />
        : <p>변경 전 기준 · 소가 0원 → <strong>0원</strong></p>}
      <StampPaperLine label="변경 후 기준" value={estimate.afterValue} estimate={estimate.afterFee} />
      <p>서면 제출 · {won(estimate.afterFee.amount)} − {won(estimate.beforeFee?.amount ?? 0n)} = <strong>{won(estimate.paper)}</strong></p>
      <StampElectronicLine paper={estimate.paper} electronicAmount={estimate.electronicAmount} electronicTruncated={estimate.electronicTruncated} />
      <p className="text-slate-600">변경 전·후 소가 기준 참고액입니다. 실제로 납부한 금액은 납부액에 입력하세요.</p>
    </div> : <p>청구확장의 변경 전·후 청구액을 확인하세요.</p>}
  </div>;
}
