import type { Level, Stage } from './caseInput';
import { stampFeeEstimate, stampScopeValue, type StampScope } from './stampCosts';

const won = (value: bigint) => `${value.toLocaleString('ko-KR')}원`;

export function StampFeeReference({ stage, level, scopes }: { stage: Stage; level: Level; scopes: StampScope[] }) {
  const rows = scopes.flatMap(scope => {
    const value = stampScopeValue(scope, stage);
    if (value === null || value <= 0n) return [];
    const { amount, electronicAmount, electronicTruncated, rate, addition, multiplier, adjustment } = stampFeeEstimate(value, level);
    const base = `${won(value)} × ${Number(rate) / 100}%${addition > 0n ? ` + ${won(addition)}` : ''}`;
    const formula = multiplier === 10n ? base : `(${base}) × ${Number(multiplier) / 10}`;
    return [{ scope, amount, electronicAmount, electronicTruncated, formula, adjustment }];
  });
  if (!rows.length) return null;
  const hasCounter = rows.some(({ scope }) => scope.claim === '반소');

  return <div className="space-y-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
    <p className="font-semibold text-slate-800">소가 기준 인지액 (참고)</p>
    {rows.map(({ scope, amount, electronicAmount, electronicTruncated, formula, adjustment }) => <div key={scope.key} className="space-y-0.5 break-words tabular-nums">
      {level === '항소심' && <p className="font-medium">{scope.claim}{scope.appealPart && ` ${scope.appealPart} 불복분`}</p>}
      <p>서면 제출 · {formula} {adjustment ? '→' : '='} <strong>{won(amount)}</strong>{adjustment && ` (${adjustment})`}</p>
      <p>전자소송 · {won(amount)} × 0.9 {electronicTruncated ? '→' : '='} <strong>{won(electronicAmount)}</strong>{electronicTruncated && ' (100원 미만 버림)'}</p>
    </div>)}
    {hasCounter && <p className="text-slate-600">본소와 목적이 같은 반소장의 차액은 반영하지 않습니다.</p>}
  </div>;
}
