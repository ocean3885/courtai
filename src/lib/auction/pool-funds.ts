import { apportionWon } from '../apportion-won';
import type { AuctionCaseV2 } from '../auction-distribution-v2';
import { money } from '../unsecured-review';
import { distributionFund } from './claims';

export const sumPoolAmounts = (values: bigint[]) => values.reduce((total, value) => total + value, 0n);

export function resolvePoolFunds(data: AuctionCaseV2) {
  const config = data.distributionPools;
  if (!config || config.pools.length < 2) return { issue: '매각물건을 두 개 이상 등록하세요.' };
  if (config.pools.some(pool => !pool.label.trim()) ||
      new Set(config.pools.map(pool => pool.label.trim())).size !== config.pools.length)
    return { issue: '물건명을 각각 다르게 입력하세요.' };
  const fund = distributionFund(data);
  if (fund.available === undefined || !money(data.salePrice)) return { issue: fund.reason ?? '사건 매각대금을 입력하세요.' };
  // ID resolves equal fractions consistently when users reorder the display.
  const pools = [...config.pools].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const weights = pools.map(pool => money(pool.ratio) ?? 0n);
  if (config.mode === 'ratio' && weights.some(weight => weight === 0n))
    return { issue: '각 물건의 감정가격(또는 법원 확정 최저매각가격)을 입력하세요.' };
  const split = (total: bigint) => apportionWon(total, weights.map(weight => total * weight));
  const sales = config.mode === 'ratio' ? split(BigInt(data.salePrice)) : pools.map(pool => money(pool.salePrice));
  const costs = config.mode === 'ratio' ? split(fund.cost) : pools.map(pool => money(pool.enforcementCost.trim() || '0'));
  const hasExplicitOther = pools.some(pool => pool.otherProceeds.trim() !== '');
  const others = config.mode === 'ratio' && !hasExplicitOther
    ? split(BigInt(data.otherProceeds || '0'))
    : pools.map(pool => money(pool.otherProceeds.trim() || '0'));
  if (sales.some(value => value === undefined) || costs.some(value => value === undefined) ||
      others.some(value => value === undefined))
    return { issue: '물건별 매각대금·기타 재원·집행비용을 확인하세요. 해당 없는 금액은 0원을 입력하세요.' };
  const amounts = pools.map((pool, index) => {
    const sale = sales[index]!, other = others[index]!, cost = costs[index]!;
    return { pool, sale, other, cost, available: sale + other - cost };
  });
  if (sumPoolAmounts(amounts.map(item => item.sale)) !== BigInt(data.salePrice) ||
      sumPoolAmounts(amounts.map(item => item.other)) !== BigInt(data.otherProceeds) ||
      sumPoolAmounts(amounts.map(item => item.cost)) !== fund.cost)
    return { issue: '물건별 매각대금·기타 재원·집행비용의 항목별 합계를 사건 금액과 맞추세요.' };
  if (amounts.some(item => item.available < 0n))
    return { issue: '배당 가능액이 음수인 물건의 집행비용을 확인하세요.' };
  return { amounts: config.pools.map(pool => amounts.find(item => item.pool.id === pool.id)!) };
}
