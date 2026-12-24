import { useId, useState } from 'react';
import type { AuctionCaseV2, AuctionClaimV2, DistributionPool, DistributionPoolLink, DistributionPools } from '@/lib/auction-distribution-v2';
import { resolvePoolFunds } from '@/lib/auction/pool-funds';
import { formatWon } from '@/lib/auction-distribution';
import { money } from '@/lib/unsecured-review';
import { Field, SelectField, inputClass, secondaryButton } from './IntakeFields';

const grid = 'grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-3';
const panel = 'min-w-0 space-y-2 rounded border border-[#dce2e8] bg-[#f8fafb] p-2.5';

export function PoolFields({ data, change, onSyncTotals }: {
  data: AuctionCaseV2;
  change: (config?: DistributionPools) => void;
  onSyncTotals?: (totals: { salePrice: string; otherProceeds: string; enforcementCost: string }) => void;
}) {
  const modeId = useId();
  const [editingRecipients, setEditingRecipients] = useState<Record<string, boolean>>({});
  const config = data.distributionPools;
  if (!config) return <button className={secondaryButton} type="button" onClick={() =>
    change({ mode: 'ratio', pools: [createPool(1, data.ownerName), createPool(2, data.ownerName)] })}>+ 매각물건별 배당 설정</button>;
  const caseHasOther = (money(data.otherProceeds.trim() || '0') ?? 0n) > 0n;
  const showOtherProceeds =
    caseHasOther ||
    config.pools.some((p) => {
      const v = p.otherProceeds.trim();
      return v !== '' && v !== '0';
    });
  const linkedClaimsByPool = new Map<string, string[]>();
  for (const creditor of data.creditors) {
    const label = creditor.name.trim() || '채권자';
    for (const claim of creditor.claims) {
      for (const link of claim.poolLinks ?? []) {
        const list = linkedClaimsByPool.get(link.poolId) ?? [];
        list.push(label);
        linkedClaimsByPool.set(link.poolId, list);
      }
    }
  }
  const resolved = resolvePoolFunds(data);
  const manualSummary = (() => {
    if (config.mode !== 'manual') return undefined;
    let sale = 0n;
    let other = 0n;
    let cost = 0n;
    for (const pool of config.pools) {
      const s = money(pool.salePrice.trim());
      const o = money(pool.otherProceeds.trim() || '0');
      const c = money(pool.enforcementCost.trim() || '0');
      if (s === undefined || o === undefined || c === undefined) return undefined;
      sale += s;
      other += o;
      cost += c;
    }
    if (sale <= 0n) return undefined;
    const differs =
      String(sale) !== (data.salePrice.trim() || '0') ||
      String(other) !== (data.otherProceeds.trim() || '0') ||
      String(cost) !== (data.enforcementCost.trim() || '0');
    return { sale, other, cost, available: sale + other - cost, differs };
  })();

  function update(id: string, patch: Partial<DistributionPool>) {
    change({ ...config!, pools: config!.pools.map(pool => pool.id === id ? { ...pool, ...patch } : pool) });
  }

  const rowGridClass =
    config.mode === 'ratio'
      ? showOtherProceeds
        ? 'sm:grid-cols-[minmax(92px,0.8fr)_minmax(130px,1fr)_minmax(120px,1fr)_minmax(125px,0.9fr)_28px]'
        : 'sm:grid-cols-[minmax(96px,0.9fr)_minmax(140px,1.2fr)_minmax(130px,1fr)_28px]'
      : showOtherProceeds
        ? 'sm:grid-cols-[minmax(84px,0.7fr)_minmax(116px,1fr)_minmax(106px,0.9fr)_minmax(110px,0.9fr)_minmax(115px,0.9fr)_28px]'
        : 'sm:grid-cols-[minmax(92px,0.8fr)_minmax(130px,1fr)_minmax(120px,1fr)_minmax(125px,0.9fr)_28px]';

  return <section id="distribution-pools" className="min-w-0 overflow-hidden rounded-[4px] border border-[#cbd5e1] bg-white" aria-labelledby="distribution-pools-heading">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dce2e8] bg-[#f4f6f8] px-2.5 py-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h3 id="distribution-pools-heading" className="whitespace-nowrap text-[13px] font-bold text-[#17365d]">매각물건별 배당</h3>
        <span className="rounded-full bg-[#e2f2f1] px-1.5 py-0.5 text-[11px] font-semibold text-[#0d5c59]">{config.pools.length}건</span>
        <div className="min-w-0" data-field-label="매각·배분 방식">
          <label htmlFor={modeId} className="sr-only">매각·배분 방식</label>
          <select
            id={modeId}
            data-fact-control="true"
            className={`${inputClass} !w-auto max-w-full !text-[13px]`}
            value={config.mode}
            onChange={event => change({ ...config, mode: event.target.value as DistributionPools['mode'] })}
          >
            <option value="ratio">일괄매각 · 감정가 비율 안분</option>
            <option value="manual">개별매각 · 물건별 금액 입력</option>
          </select>
        </div>
      </div>
      <div className="ml-auto flex flex-wrap gap-1.5">
        <button className={secondaryButton} type="button" disabled={config.pools.length >= 20}
          onClick={() => change({ ...config, pools: [...config.pools, createPool(nextPoolIndex(config.pools), data.ownerName)] })}>+ 물건 추가</button>
        <button className={secondaryButton} type="button" onClick={() => {
          if (window.confirm('매각물건별 배당 설정과 채권별 물건 연결을 해제하고 사건 전체로 계산할까요?')) change(undefined);
        }}>물건별 배당 해제</button>
      </div>
    </div>
    <p className="border-b border-[#dce2e8] bg-[#fafbfc] px-2.5 py-1 text-[11px] leading-4 text-[#4b6086]">
      {config.mode === 'ratio'
        ? `동일 저감률 일괄매각은 감정가격 비율과 최저매각가격 비율이 같습니다. 물건별로 저감률·재감정이 다르면 확정 최저매각가격을 입력하세요.${
            showOtherProceeds ? ' 기타 재원을 모두 비우면 사건 전체 기타 배당재원도 비율로 자동 안분됩니다.' : ''
          }`
        : '권리관계가 같은 부동산(예: 목록 2~4)은 하나의 물건 묶음으로 입력하고, 권리관계가 다른 물건만 나누어 입력하세요. 당해세를 빼기 전 금액으로 입력하며 기타 재원·집행비용 빈칸은 0원으로 계산합니다.'}
    </p>
    <div className="overflow-x-auto">
    <div className="min-w-full w-fit">
    <div className={`hidden items-center gap-2 border-b border-[#dce2e8] bg-[#f3f5f7] px-2.5 py-1 text-[11px] font-semibold text-[#4b6086] sm:grid ${rowGridClass}`}>
      <span className="pl-1">물건명</span>
      {config.mode === 'ratio' ? (
        <>
          <span className="pl-1">감정가격 (원)</span>
          {showOtherProceeds && <span className="pl-1">기타 재원 (원)</span>}
        </>
      ) : (
        <>
          <span className="pl-1">매각대금 (원)</span>
          {showOtherProceeds && <span className="pl-1">기타 재원 (원)</span>}
          <span className="pl-1">집행비용 (원)</span>
        </>
      )}
      <span>잉여금 귀속</span>
      <span aria-hidden="true" />
    </div>
    <div className="divide-y divide-[#e6ebf0]">
      {config.pools.map((pool, index) => {
        const linkedNames = linkedClaimsByPool.get(pool.id) ?? [];
        const preview =
          linkedNames.length > 3
            ? `${linkedNames.slice(0, 3).join(', ')} 외 ${linkedNames.length - 3}`
            : linkedNames.join(', ');
        const showRecipientInputs = !!editingRecipients[pool.id];
        const recipientDisplay = pool.recipient.trim() || '미입력';
        const roleDisplay = pool.recipientRole.trim();
        const poolDisplayName = pool.label || '물건 ' + (index + 1);
        const deleteDisabled = config.pools.length <= 2 || linkedNames.length > 0;
        const deleteTitle =
          linkedNames.length > 0
            ? `연결된 채권 ${linkedNames.length}건(${preview}) 해제 후 삭제 가능`
            : config.pools.length <= 2
              ? '최소 2개 물건이 필요합니다'
              : '삭제';
        return <fieldset key={pool.id} className="min-w-0 px-2.5 py-1 transition-colors hover:bg-[#f9fbfc]">
          <legend className="sr-only">{poolDisplayName}</legend>
          <div className={`pool-data-row grid min-w-0 grid-cols-1 items-start gap-2 sm:items-center ${rowGridClass}`}>
            <Field label="물건명" placeholder="예) 물건 1, 목록 2~4" value={pool.label} maxLength={80} onChange={label => update(pool.id, { label })} />
            {config.mode === 'ratio' ? (
              <>
                <Field label="감정가격 (비율 기준)" type="money" value={pool.ratio}
                  onChange={ratio => update(pool.id, { ratio })} />
                {showOtherProceeds && (
                  <Field label="기타 재원 (선택 · 비우면 비율 안분)" type="money" value={pool.otherProceeds}
                    onChange={otherProceeds => update(pool.id, { otherProceeds })} />
                )}
              </>
            ) : (
              <>
                <Field label="매각대금" type="money" value={pool.salePrice} onChange={salePrice => update(pool.id, { salePrice })} />
                {showOtherProceeds && (
                  <Field label="기타 재원 (선택)" type="money" value={pool.otherProceeds}
                    onChange={otherProceeds => update(pool.id, { otherProceeds })} />
                )}
                <Field label="집행비용 (선택)" type="money" value={pool.enforcementCost}
                  onChange={enforcementCost => update(pool.id, { enforcementCost })} />
              </>
            )}
            <div className="flex min-w-0 items-center justify-between gap-2 pt-0.5 sm:contents">
              <div className="flex min-w-0 flex-1 items-center justify-between gap-1 text-[11px] text-[#4b6086] sm:min-h-[29px] sm:flex-none">
                <span className="flex min-w-0 items-center gap-1.5 truncate" title={roleDisplay ? `${recipientDisplay} (${roleDisplay})` : recipientDisplay}>
                  <span className="shrink-0 font-medium text-[#4b6086] sm:hidden">잉여금 귀속</span>
                  <strong className={pool.recipient.trim() ? 'truncate font-medium text-[#17365d]' : 'truncate font-medium text-amber-800'}>
                    {recipientDisplay}
                  </strong>
                  {roleDisplay ? <span className="shrink-0 text-[#64748b]">({roleDisplay})</span> : null}
                </span>
                <button
                  type="button"
                  aria-label="귀속자 변경"
                  className="shrink-0 whitespace-nowrap text-[11px] text-[#137975] underline sm:!min-h-0"
                  onClick={() =>
                    setEditingRecipients(prev => ({ ...prev, [pool.id]: !showRecipientInputs }))
                  }
                >
                  {showRecipientInputs ? '접기' : '변경'}
                </button>
              </div>
              <div className="flex shrink-0 items-center justify-end sm:min-h-[29px]">
                <button
                  type="button"
                  aria-label={poolDisplayName + ' 삭제'}
                  title={deleteTitle}
                  disabled={deleteDisabled}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[3px] border border-transparent text-sm leading-none text-[#64748b] hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-30 sm:!min-h-0"
                  onClick={() => {
                    if (window.confirm('이 매각물건을 삭제할까요?'))
                      change({ ...config, pools: config.pools.filter(item => item.id !== pool.id) });
                  }}
                >
                  ×
                </button>
              </div>
            </div>
          </div>
          {showRecipientInputs && (
            <div className="mt-1.5 grid min-w-0 grid-cols-1 gap-2 rounded-[3px] border border-[#dce2e8] bg-[#f8fafb] px-2.5 py-2 sm:grid-cols-3">
              <SelectField
                label="소유 구분"
                value={pool.ownerType ?? ''}
                options={[
                  { value: '', label: '자동 (채무자와 비교)' },
                  { value: 'debtor', label: '채무자 소유' },
                  { value: 'guarantor', label: '물상보증인 소유' },
                ]}
                onChange={(val) => {
                  const nextType = val as DistributionPool['ownerType'];
                  const role = pool.recipientRole.trim();
                  const rec = pool.recipient.trim();
                  const debtor = data.debtorName.trim();
                  if (nextType === 'guarantor') {
                    update(pool.id, {
                      ownerType: 'guarantor',
                      recipientRole: !role || role === '소유자' ? '물상보증인' : pool.recipientRole,
                      recipient: debtor && rec === debtor ? '' : pool.recipient,
                    });
                  } else if (nextType === 'debtor') {
                    update(pool.id, {
                      ownerType: 'debtor',
                      recipientRole: !role || role === '물상보증인' ? '소유자' : pool.recipientRole,
                      recipient: !rec && debtor ? debtor : pool.recipient,
                    });
                  } else {
                    update(pool.id, { ownerType: '' });
                  }
                }}
              />
              <Field label="잉여금 귀속자" maxLength={200} value={pool.recipient} onChange={recipient => update(pool.id, { recipient })} />
              <Field label="귀속자 표시 (선택)" placeholder="예) 소유자, 물상보증인" maxLength={80} value={pool.recipientRole}
                onChange={recipientRole => update(pool.id, { recipientRole })} />
            </div>
          )}
        </fieldset>;
      })}
    </div>
    </div>
    </div>
    {manualSummary && (
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs ${
          manualSummary.differs
            ? 'border-amber-200 bg-amber-50 text-amber-950'
            : 'border-[#b9d9d7] bg-[#f1f9f8] text-[#0d5c59]'
        }`}
      >
        <span>
          <strong>물건 합계:</strong> 대금 {formatWon(manualSummary.sale)}
          {manualSummary.other > 0n ? ` + 기타 ${formatWon(manualSummary.other)}` : ''} − 비용 {formatWon(manualSummary.cost)} ={' '}
          <strong>배당 가능액 {formatWon(manualSummary.available)}</strong>
        </span>
        {manualSummary.differs && onSyncTotals && (
          <button
            type="button"
            className={secondaryButton}
            onClick={() =>
              onSyncTotals({
                salePrice: String(manualSummary.sale),
                otherProceeds: String(manualSummary.other),
                enforcementCost: String(manualSummary.cost),
              })
            }
          >
            물건별 합계로 전체 배당재원 맞추기
          </button>
        )}
      </div>
    )}
    {resolved.issue && (
      <p className="border-t border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900" role="status">
        {resolved.issue}
      </p>
    )}
  </section>;
}

export function nextPoolIndex(pools: readonly DistributionPool[]): number {
  const used = new Set(pools.map((p) => p.label.trim()));
  let n = 1;
  while (used.has('물건 ' + n)) n++;
  return n;
}

function createPool(index: number, ownerName = ''): DistributionPool {
  const owner = ownerName.trim();
  return {
    id: crypto.randomUUID(), label: '물건 ' + index, ratio: '', salePrice: '',
    otherProceeds: '', enforcementCost: '', recipient: owner, recipientRole: owner ? '소유자' : '',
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
  const isProvisional = claim.kind === 'provisional';
  const multiple = isMortgage || isTax || claim.kind === 'publicCharge' || claim.kind === 'wage' || isProvisional || claim.kind === 'general';
  function setLinks(poolLinks: DistributionPoolLink[]) {
    change({ poolLinks, poolTaxMode: isPropertyTax && poolLinks.length > 1 ? claim.poolTaxMode : undefined });
  }
  function edit(poolId: string, patch: Partial<DistributionPoolLink>) {
    setLinks(links.map(link => link.poolId === poolId ? { ...link, ...patch } : link));
  }
  function selectAll() {
    const existing = new Map(links.map(link => [link.poolId, link]));
    setLinks(config.pools.map(pool => existing.get(pool.id) ?? { poolId: pool.id }));
  }
  function clearAll() {
    if (links.some(link => link.registrationDate || link.registrationReceipt) &&
        !window.confirm('물건 연결과 물건별 등기 정보를 모두 해제할까요?')) return;
    setLinks([]);
  }
  return <fieldset className={panel} data-field-label="배당 대상 물건">
    <legend className="px-1 text-xs font-bold text-[#17365d]">배당 대상 물건</legend>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-[11px] font-medium text-[#4b6086]">
        {multiple
          ? isMortgage
            ? '복수 선택 가능 (공동저당)'
            : isPropertyTax
              ? '복수 선택 가능 (당해세 안분)'
              : '복수 선택 가능 (여러 물건 공통 참가 · 잔여 재원 비율 안분)'
          : '1개 선택'}
      </p>
      {multiple && (
        <div className="flex gap-1.5">
          {links.length < config.pools.length && (
            <button type="button" className={secondaryButton} onClick={selectAll}>전체 물건 선택</button>
          )}
          {links.length > 0 && (
            <button type="button" className={secondaryButton} onClick={clearAll}>선택 해제</button>
          )}
        </div>
      )}
    </div>
    <div className="flex flex-wrap gap-2">
      {config.pools.map(pool => {
        const link = links.find(item => item.poolId === pool.id);
        const selected = !!link;
        return <label
          key={pool.id}
          className={`inline-flex min-h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-[4px] border px-2.5 py-1 text-xs transition-colors focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-[#137975] md:min-h-7 ${
            selected
              ? 'border-[#137975] bg-[#e2f2f1] font-semibold text-[#0d5c59]'
              : 'border-[#bdc6d0] bg-white font-normal text-[#4b6086] hover:border-[#4b6086] hover:text-[#17365d]'
          }`}
        >
          <input className="sr-only" type={multiple ? 'checkbox' : 'radio'} name={multiple ? undefined : 'claim-pool-' + claim.id}
            checked={selected} onChange={event => {
              if (!multiple) return setLinks([{ poolId: pool.id }]);
              if (!event.target.checked && (link?.registrationDate || link?.registrationReceipt) &&
                  !window.confirm('이 물건 연결과 물건별 등기 정보를 삭제할까요?')) return;
              setLinks(event.target.checked ? [...links, { poolId: pool.id }] : links.filter(item => item.poolId !== pool.id));
            }} />
          <span aria-hidden="true" className={`inline-flex w-3 justify-center text-[11px] leading-none ${selected ? 'text-[#0d5c59]' : 'text-[#94a3b8]'}`}>
            {selected ? '✓' : '·'}
          </span>
          <span className="break-words">{pool.label || '이름 미입력'}</span>
        </label>;
      })}
    </div>
    {!links.length && <p className="text-xs text-amber-900">이 채권이 배당받는 물건을 선택하세요.</p>}
    {isPropertyTax && links.length > 1 && <>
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
    {isTax && !isPropertyTax && links.length > 1 && (
      <p className="text-xs leading-5 text-[#4b6086]">
        일반 조세(비당해세)로 여러 물건에 공통 참가하며 선순위 공제 후 잔여 재원 비율로 자동 안분합니다.
      </p>
    )}
    {isProvisional && links.length > 1 && (
      <div className="space-y-1.5">
        <p className="text-xs text-[#4b6086]">물건별 가압류 등기일 (동일하면 생략)</p>
        {links.map(link => (
          <div key={link.poolId} className={grid}>
            <strong className="self-center text-xs">{config.pools.find(pool => pool.id === link.poolId)?.label}</strong>
            <Field label="물건별 가압류 등기일" type="date" value={link.registrationDate ?? ''}
              onChange={registrationDate => edit(link.poolId, { registrationDate })} />
            <Field label="물건별 등기 접수번호 (선택)" value={link.registrationReceipt ?? ''} maxLength={100}
              onChange={registrationReceipt => edit(link.poolId, { registrationReceipt })} />
          </div>
        ))}
      </div>
    )}
    {isMortgage && links.length > 1 && <>
      <p className="text-xs leading-5">전체 담보 채권액은 한 번 입력하고, 각 물건의 등기 정보는 아래에 입력하세요.
        담보권 상세에서 공동저당 여부를 ‘예’로 확인하세요.</p>
      {links.map(link => <div key={link.poolId} className={grid}>
        <strong className="self-center text-xs">{config.pools.find(pool => pool.id === link.poolId)?.label}</strong>
        <Field label="물건별 설정등기일" type="date" value={link.registrationDate ?? ''}
          onChange={registrationDate => edit(link.poolId, { registrationDate })} />
        <Field label="물건별 등기 접수번호" value={link.registrationReceipt ?? ''} maxLength={100}
          onChange={registrationReceipt => edit(link.poolId, { registrationReceipt })} />
      </div>)}
      <label className="flex items-start gap-2 text-xs leading-5">
        <input type="checkbox" className="mt-1" checked={!!config.jointConfirmed} onChange={event => confirm(event.target.checked)} />
        공동담보 전부가 이번에 동시에 배당되며, 선행 배당·제3취득자·물건별 담보 한도 차이가 없음을 확인했습니다.
      </label>
    </>}
  </fieldset>;
}
