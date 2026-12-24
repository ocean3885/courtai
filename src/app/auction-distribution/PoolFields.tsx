import type { AuctionCaseV2, AuctionClaimV2, DistributionPool, DistributionPoolLink, DistributionPools } from '@/lib/auction-distribution-v2';
import { resolvePoolFunds } from '@/lib/auction/pool-funds';
import { formatWon } from '@/lib/auction-distribution';
import { Field, SelectField, secondaryButton } from './IntakeFields';

const grid = 'grid min-w-0 gap-2.5 sm:grid-cols-2 lg:grid-cols-3';
const panel = 'min-w-0 space-y-2.5 rounded border border-[#dce2e8] bg-[#f8fafb] p-3';

export function PoolFields({ data, change }: {
  data: AuctionCaseV2;
  change: (config?: DistributionPools) => void;
}) {
  const config = data.distributionPools;
  if (!config) return <button className={secondaryButton} type="button" onClick={() =>
    change({ mode: 'manual', pools: [createPool(1), createPool(2)] })}>+ 물건별 배당재원 설정</button>;
  const linked = new Set(data.creditors.flatMap(creditor => creditor.claims.flatMap(claim =>
    claim.poolLinks?.map(link => link.poolId) ?? [])));
  const resolved = resolvePoolFunds(data);

  function update(id: string, patch: Partial<DistributionPool>) {
    change({ ...config!, pools: config!.pools.map(pool => pool.id === id ? { ...pool, ...patch } : pool) });
  }

  return <section id="distribution-pools" className={panel} aria-labelledby="distribution-pools-heading">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 id="distribution-pools-heading" className="text-sm font-bold">물건별 배당재원</h3>
      <div className="flex flex-wrap gap-2">
        <button className={secondaryButton} type="button" disabled={config.pools.length >= 20}
          onClick={() => change({ ...config, pools: [...config.pools, createPool(config.pools.length + 1)] })}>재원 추가</button>
        <button className={secondaryButton} type="button" onClick={() => {
          if (window.confirm('물건별 배당 설정과 채권별 재원 연결을 지우고 사건 전체로 계산할까요?')) change(undefined);
        }}>단일 재원으로 변경</button>
      </div>
    </div>
    <div className="max-w-md">
      <SelectField label="대금·비용 배분 방식" value={config.mode}
        options={[{ value: 'manual', label: '확정된 물건별 금액 입력' }, { value: 'ratio', label: '법원 확정 최저매각가격 비율로 안분' }]}
        onChange={mode => change({ ...config, mode: mode as DistributionPools['mode'] })} />
    </div>
    <p className="text-xs leading-5">당해세를 빼기 전 금액으로 입력하고, 당해세 채권은 실제 부담할 재원에 연결하세요.
      기타 배당재원은 재원별로 확인한 금액을 입력하세요. 없는 금액은 0원입니다.</p>
    {config.pools.map((pool, index) => {
      const amounts = resolved.amounts?.find(item => item.pool.id === pool.id);
      return <fieldset key={pool.id} className="min-w-0 rounded border border-[#dce2e8] bg-white p-2.5">
        <legend className="max-w-full break-words px-1 text-xs font-semibold">{pool.label || '재원 ' + (index + 1)}</legend>
        <div className={grid}>
          <Field label="물건 또는 목록 묶음" value={pool.label} maxLength={80} onChange={label => update(pool.id, { label })} />
          {config.mode === 'ratio' ? <Field label="최저매각가격 기준값 (같은 단위의 정수)" type="money" value={pool.ratio}
            onChange={ratio => update(pool.id, { ratio })} /> : <>
            <Field label="배정 매각대금" type="money" value={pool.salePrice} onChange={salePrice => update(pool.id, { salePrice })} />
            <Field label="부담 집행비용" type="money" value={pool.enforcementCost}
              onChange={enforcementCost => update(pool.id, { enforcementCost })} />
          </>}
          <Field label="배정 기타 배당재원" type="money" value={pool.otherProceeds}
            onChange={otherProceeds => update(pool.id, { otherProceeds })} />
          <Field label="잉여금 귀속자" maxLength={200} value={pool.recipient} onChange={recipient => update(pool.id, { recipient })} />
          <Field label="귀속자 자격" placeholder="예) 신청인, 소유자" maxLength={80} value={pool.recipientRole}
            onChange={recipientRole => update(pool.id, { recipientRole })} />
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>{amounts && <>대금 {formatWon(amounts.sale)} · 비용 {formatWon(amounts.cost)} · <strong>배당 가능액 {formatWon(amounts.available)}</strong></>}</div>
          {linked.has(pool.id) ? <span>연결된 채권을 해제하면 재원을 삭제할 수 있습니다.</span> :
            <button type="button" className={secondaryButton} disabled={config.pools.length <= 2} onClick={() => {
              if (window.confirm('이 배당재원을 삭제할까요?'))
                change({ ...config, pools: config.pools.filter(item => item.id !== pool.id) });
            }}>이 재원 삭제</button>}
        </div>
      </fieldset>;
    })}
    {resolved.issue && <p className="text-xs text-amber-900" role="status">{resolved.issue}</p>}
  </section>;
}

function createPool(index: number): DistributionPool {
  return {
    id: crypto.randomUUID(), label: '목록 ' + index, ratio: '', salePrice: '',
    otherProceeds: '', enforcementCost: '', recipient: '', recipientRole: '',
  };
}

export function PoolLinks({ config, claim, change, confirm }: {
  config: DistributionPools;
  claim: AuctionClaimV2;
  change: (patch: Pick<AuctionClaimV2, 'poolLinks' | 'poolTaxMode'>) => void;
  confirm: (checked: boolean) => void;
}) {
  const links = claim.poolLinks ?? [];
  const isMortgage = claim.kind === 'mortgage';
  const isTax = claim.kind === 'localTax' || claim.kind === 'nationalTax';
  const isPropertyTax = isTax && claim.facts.propertyTax?.status === 'verified' && claim.facts.propertyTax.value === 'yes';
  const multiple = isMortgage || isPropertyTax || isTax && links.length > 1;
  function setLinks(poolLinks: DistributionPoolLink[]) {
    change({ poolLinks, poolTaxMode: poolLinks.length > 1 ? claim.poolTaxMode : undefined });
  }
  function edit(poolId: string, patch: Partial<DistributionPoolLink>) {
    setLinks(links.map(link => link.poolId === poolId ? { ...link, ...patch } : link));
  }
  return <fieldset className={panel} data-field-label="참가 배당재원">
    <legend className="px-1 text-xs font-bold">참가 배당재원</legend>
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {config.pools.map(pool => {
        const link = links.find(item => item.poolId === pool.id);
        return <label key={pool.id} className="flex min-h-8 max-w-full items-center gap-2 text-xs md:min-h-7">
          <input type={multiple ? 'checkbox' : 'radio'} name={multiple ? undefined : 'claim-pool-' + claim.id}
            checked={!!link} onChange={event => {
              if (!multiple) return setLinks([{ poolId: pool.id }]);
              if (!event.target.checked && (link?.registrationDate || link?.registrationReceipt) &&
                  !window.confirm('이 재원 연결과 재원별 등기 정보를 삭제할까요?')) return;
              setLinks(event.target.checked ? [...links, { poolId: pool.id }] : links.filter(item => item.poolId !== pool.id));
            }} />
          <span className="break-words">{pool.label || '이름 미입력'}</span>
        </label>;
      })}
    </div>
    {!links.length && <p className="text-xs text-amber-900">이 채권이 배당받는 재원을 선택하세요.</p>}
    {isTax && links.length > 1 && <>
      {!isPropertyTax && <p className="text-xs text-amber-900">당해세 여부를 확인하거나 참가 재원을 한 곳만 선택하세요.</p>}
      <div className="max-w-md">
        <SelectField label="당해세 배분 방식" value={claim.poolTaxMode ?? ''}
          options={[{ value: '', label: '선택' }, { value: 'ratio', label: '물건별 배당 가능액 비율로 안분' }, { value: 'manual', label: '확정된 물건별 부담액 직접 입력' }]}
          onChange={value => change({ poolLinks: links, poolTaxMode: value === 'ratio' || value === 'manual' ? value : undefined })} />
      </div>
      <p className="text-xs leading-5">본세와 가산금은 아래 항목에 사건 전체 금액으로 한 번 입력하세요.
        비율로 안분하면 물건별 매각대금과 기타 재원에서 집행비용을 뺀 금액을 기준으로 계산합니다.</p>
      {claim.poolTaxMode === 'manual' && <div className={grid}>
        {config.pools.filter(pool => links.some(link => link.poolId === pool.id)).map(pool =>
          <Field key={pool.id} label={(pool.label || '이름 미입력') + ' 당해세 부담액'} type="money"
            value={links.find(link => link.poolId === pool.id)?.taxShare ?? ''}
            onChange={taxShare => edit(pool.id, { taxShare })} />)}
      </div>}
    </>}
    {isMortgage && links.length > 1 && <>
      <p className="text-xs leading-5">전체 담보 채권액은 한 번 입력하고, 각 재원의 등기 정보는 아래에 입력하세요.
        담보권 상세에서 공동저당 여부를 ‘예’로 확인하세요.</p>
      {links.map(link => <div key={link.poolId} className={grid}>
        <strong className="self-center text-xs">{config.pools.find(pool => pool.id === link.poolId)?.label}</strong>
        <Field label="재원별 설정등기일" type="date" value={link.registrationDate ?? ''}
          onChange={registrationDate => edit(link.poolId, { registrationDate })} />
        <Field label="재원별 등기 접수번호" value={link.registrationReceipt ?? ''} maxLength={100}
          onChange={registrationReceipt => edit(link.poolId, { registrationReceipt })} />
      </div>)}
      <label className="flex items-start gap-2 text-xs leading-5">
        <input type="checkbox" className="mt-1" checked={!!config.jointConfirmed} onChange={event => confirm(event.target.checked)} />
        동일 채무자 소유의 공동담보 전부가 이번에 동시에 배당되며, 물상보증인 소유·선행 배당·재원별 담보 한도 차이가 없음을 확인했습니다.
      </label>
    </>}
  </fieldset>;
}
