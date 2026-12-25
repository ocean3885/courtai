import { Fragment, useId, useState } from 'react';
import { ClaimBasis } from './ClaimBasis';
import { Analysis } from './Analysis';
import type { AuctionCaseV2 } from '@/lib/auction-distribution-v2';
import { distributionEntries, surplusNotice } from './distributionEntries';
import { formatWon } from '@/lib/auction-distribution';
import { resolvePoolOwnerType } from '@/lib/auction/multi-pool';
import type { AuctionReview } from '@/lib/auction/review';

const tableStyle = 'ad-table whitespace-nowrap text-right tabular-nums';

export function DistributionReport({ data, result, showDraft, edit, navigate, recipient, nested = false, sharedKeys }: {
  recipient?: { name: string; role: string };
  data: AuctionCaseV2;
  result: AuctionReview;
  showDraft: boolean;
  edit?: (index: number, claimKey: string) => void;
  navigate?: (step: number) => void;
  nested?: boolean;
  sharedKeys?: ReadonlySet<string>;
}) {
  const [opened, setOpened] = useState<string>();
  const prefix = useId();
  const { issues, reviews, comparisons, draft, available } = result;
  const byKey = new Map(reviews.map(r => [r.key, r]));

  if (result.pools && draft) {
    const originalIndexes = new Map(reviews.map(review => [review.key, review.creditorIndex]));
    const positivePayouts = (draft.payouts ?? []).filter(p => p.amount > 0n);
    const depositMap = new Map<string, bigint>();
    for (const row of draft.rows) {
      if (row.settlement === 'deposit' && row.paid > 0n) {
        depositMap.set(row.name, (depositMap.get(row.name) ?? 0n) + row.paid);
      }
    }
    const depositItems = Array.from(depositMap.entries()).map(([name, amount]) => ({ name, amount }));
    const checksumDiff = result.proceeds - result.cost - (draft.payout ?? 0n) - (draft.deposit ?? 0n) - draft.remainder;
    const saleModeLabel = data.distributionPools?.mode === 'ratio' ? '일괄매각' : '개별매각';

    return <div className="space-y-3">
      <section className="rounded-[4px] border border-[#b9d9d7] bg-[#f1f9f8] p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-bold text-[#17365d]">물건별 배당 · 사건 합계</h2>
            <span className="rounded-[3px] border border-[#b9d9d7] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0d5c59]">
              {saleModeLabel}
            </span>
          </div>
          <span className="rounded-[3px] border border-[#b9d9d7] bg-[#e2f2f1] px-2.5 py-0.5 text-xs font-semibold text-[#0d5c59]">
            검산 완료 · 원 단위
          </span>
        </div>
        <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ['배당 가능액', available],
            ['예상 지급액', draft.payout ?? 0n],
            ['예상 공탁액', draft.deposit ?? 0n],
            ['잉여금', draft.remainder],
          ].map(([label, amount]) => <div key={String(label)}>
            <dt className="text-xs text-[#4b6086]">{label}</dt>
            <dd className="break-words text-base font-bold text-[#0d5c59] tabular-nums">{formatWon(amount as bigint)}</dd>
          </div>)}
        </dl>
        <p className="mt-2 border-t border-[#b9d9d7]/80 pt-1.5 text-xs text-[#4b6086]">
          총 재원 {formatWon(result.proceeds)} (집행비용 {formatWon(result.cost)} 공제) · 물건 {result.pools.length}개 · 검산 차액 {formatWon(checksumDiff)}
        </p>
        {(result.sharedTaxes?.length ? result.sharedTaxes : result.sharedTax ? [result.sharedTax] : []).map((tax, idx) => (
          <p key={'key' in tax ? String(tax.key) : idx} className="mt-1.5 break-words text-xs text-[#17365d]">
            물건별 배분 대상 당해세 · {tax.name} · <strong>{formatWon(tax.total)}</strong>
          </p>
        ))}
        {(positivePayouts.length > 0 || depositItems.length > 0) && <details className="mt-2 text-xs">
          <summary className="cursor-pointer font-medium text-[#17365d]">
            {depositItems.length > 0 ? '채권자별 실제 수령 · 공탁 예정액' : '채권자별 실제 수령 예정액'}
          </summary>
          <ul className="mt-1 space-y-1">
            {positivePayouts.map(p => (
              <li key={`pay-${p.name}`}>
                {p.name}
                {depositItems.length > 0 && (
                  <span className="ml-1 rounded-[2px] border border-[#b9d9d7] bg-[#e2f2f1] px-1 text-[10px] font-semibold text-[#0d5c59]">지급</span>
                )}
                {' · '}{formatWon(p.amount)}
              </li>
            ))}
            {depositItems.map(d => (
              <li key={`dep-${d.name}`}>
                {d.name}
                <span className="ml-1 rounded-[2px] border border-amber-300 bg-amber-100 px-1 text-[10px] font-semibold text-amber-900">공탁</span>
                {' · '}{formatWon(d.amount)}
              </li>
            ))}
          </ul>
        </details>}
      </section>
      {result.pools.map(pool => {
        const poolConfig = data.distributionPools?.pools.find(p => p.id === pool.id);
        const ownerType = poolConfig ? resolvePoolOwnerType(poolConfig, data) : undefined;
        const ownerBadge = ownerType === 'debtor' ? '채무자 소유' : ownerType === 'guarantor' ? '물상보증인 소유' : null;
        const poolDraft = pool.result.draft;
        const sharedKeySet = new Set(pool.sharedAllocations?.map(s => s.key) ?? []);
        const hasPoolMeta = Boolean(
          pool.result.taxAllocations?.length ||
          pool.result.taxAllocation ||
          pool.joints?.length ||
          pool.joint ||
          pool.sharedAllocations?.length,
        );
        return <details key={pool.id} open className="min-w-0 space-y-2 rounded-[4px] border border-[#dce2e8] bg-white p-3">
          <summary className="cursor-pointer break-words text-sm font-bold text-[#17365d]">
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 align-middle">
              <span>{pool.label}</span>
              {ownerBadge && (
                <span className={`rounded-[2px] border px-1.5 py-0.5 text-[11px] font-semibold ${
                  ownerType === 'debtor'
                    ? 'border-[#b9d9d7] bg-[#e2f2f1] text-[#0d5c59]'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}>
                  {ownerBadge}
                </span>
              )}
              <span className="font-semibold text-[#0d5c59] tabular-nums">배당 가능액 {formatWon(pool.result.available)}</span>
              {poolDraft && (
                <span className="text-xs font-normal text-[#4b6086] tabular-nums">
                  (지급 {formatWon(poolDraft.payout ?? 0n)}
                  {(poolDraft.deposit ?? 0n) > 0n ? ` · 공탁 ${formatWon(poolDraft.deposit ?? 0n)}` : ''}
                  {poolDraft.remainder > 0n ? ` · 잉여 ${formatWon(poolDraft.remainder)}` : ''})
                </span>
              )}
            </span>
          </summary>
          {hasPoolMeta && (
            <div className="space-y-0.5 rounded-[3px] border border-[#dce2e8] bg-[#f8fafc] px-2.5 py-1.5 text-xs text-[#4b6086]">
              {pool.result.taxAllocations?.length === 1 && (
                <p>이 물건의 당해세 부담액 {formatWon(pool.result.taxAllocations[0].amount)}</p>
              )}
              {(pool.result.taxAllocations?.length ?? 0) > 1 && pool.result.taxAllocations!.map(tax => (
                <p key={tax.key}>{tax.name || '당해세'} 당해세 부담액 {formatWon(tax.amount)}</p>
              ))}
              {!pool.result.taxAllocations?.length && pool.result.taxAllocation && (
                <p>이 물건의 당해세 부담액 {formatWon(pool.result.taxAllocation.amount)}</p>
              )}
              {pool.joints?.length === 1 && (() => {
                const j = pool.joints[0];
                const basisLabel =
                  j.basis === 'debtorFirst'
                    ? ' · 채무자 소유 우선 충당 (93다25417)'
                    : j.basis === 'guarantorRemainder'
                      ? j.allocation === 0n
                        ? ' · 채무자 소유 물건에서 전액 충당 (93다25417)'
                        : ' · 물상보증인 부족분 충당 (93다25417)'
                      : '';
                return (
                  <p>
                    선순위 공제 후 경매대가 {formatWon(j.capacity)} · 공동저당 할당액 {formatWon(j.allocation)}{basisLabel}
                  </p>
                );
              })()}
              {(pool.joints?.length ?? 0) > 1 && pool.joints!.map(j => {
                const basisLabel =
                  j.basis === 'debtorFirst'
                    ? ' · 채무자 소유 우선 충당 (93다25417)'
                    : j.basis === 'guarantorRemainder'
                      ? j.allocation === 0n
                        ? ' · 채무자 소유 물건에서 전액 충당 (93다25417)'
                        : ' · 물상보증인 부족분 충당 (93다25417)'
                      : '';
                return (
                  <p key={j.key}>
                    {j.name} · 선순위 공제 후 경매대가 {formatWon(j.capacity)} · 공동저당 할당액 {formatWon(j.allocation)}{basisLabel}
                  </p>
                );
              })}
              {!pool.joints?.length && pool.joint && (
                <p>선순위 공제 후 경매대가 {formatWon(pool.joint.capacity)} · 공동저당 할당액 {formatWon(pool.joint.allocation)}</p>
              )}
              {pool.sharedAllocations?.map(s => (
                <p key={s.key + ':' + s.kind}>
                  {s.kind === 'firstWage' ? '최우선 임금' : '공통 참가'} · {s.name} · 이 물건 배정 {formatWon(s.allocated)} (배당 {formatWon(s.paid)} / 전체 {formatWon(s.total)})
                </p>
              ))}
            </div>
          )}
          <DistributionReport
            nested
            sharedKeys={sharedKeySet}
            data={pool.input}
            result={pool.result}
            showDraft={showDraft}
            recipient={pool.recipient}
            edit={edit ? (index, key) => edit(originalIndexes.get(key) ?? index, key) : undefined}
            navigate={navigate}
          />
        </details>;
      })}
      {data.distributionNotes?.trim() && (
        <div className="rounded-[4px] border border-amber-200 bg-amber-50/70 p-3 text-xs leading-5 text-amber-950">
          <p className="font-semibold">배당표 각주 · 통지 사항 (배당표 보충 명세 별지 출력)</p>
          <p className="mt-1 whitespace-pre-wrap">{data.distributionNotes}</p>
        </div>
      )}
      <p className="text-xs leading-5 text-[#4b6086]">
        이 재원에 대한 검토용 초안입니다. 신청 범위와 당해세 해당 여부는 입력 자료에 따릅니다. {data.rules ? '지역·시기별 보호 한도와 경과규정, 조정 근거를 확인한 후 사용하세요.' : '기존 형식에서는 순환배당·압류선착 조정·당해세 대신 변제는 지원하지 않습니다.'}
      </p>
    </div>;
  }

  const entries = showDraft && draft ? distributionEntries(data, result, recipient, sharedKeys) : undefined;
  const surpluses = entries?.surpluses ?? [];
  const pending = reviews.filter(r => r.issues.length).length;
  const excluded = reviews.filter(r => r.excluded).length;
  const alertItems = reviews.flatMap(r =>
    r.reasons
      .filter(s => /공탁|제외|미산입|1\/2/.test(s))
      .map(s => ({ key: `${r.key}:${s}`, text: `${r.name} · ${s}` })),
  );

  return <section className="space-y-3 text-[13px]">
    {!nested && (
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#4b6086] pb-1.5">
        <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#17365d]">
          <span aria-hidden="true" className="text-[#137975]">▪</span>
          {showDraft ? '배당표 초안' : '배당 참가 자격과 채권액'}
        </h2>
        {showDraft && draft
          ? <span className="rounded-[3px] border border-[#b9d9d7] bg-[#e2f2f1] px-2.5 py-0.5 text-xs font-semibold text-[#0d5c59]">검산 완료 · 원 단위</span>
          : <p className="text-xs text-[#4b6086]">참가 {reviews.length - pending - excluded}건 · 검토 {pending}건 · 제외 {excluded}건</p>}
      </div>
    )}
    {showDraft && draft && !nested && (
      <div className="space-y-1.5">
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {[
            ['배당 가능액', available],
            ['채권자 예상 지급액', draft.payout ?? draft.distributed],
            ['예상 공탁액', draft.deposit ?? 0n],
            [recipient ? '잉여금(예상)' : '소유자 잉여금(예상)', draft.remainder],
          ].map(([label, amount]) => (
            <div key={String(label)} className="rounded-[4px] border border-[#b9d9d7] bg-[#e2f2f1]/60 px-3 py-2">
              <p className="text-xs font-medium text-[#4b6086]">{label}</p>
              <p className="mt-0.5 text-base font-bold text-[#0d5c59] tabular-nums">{formatWon(amount as bigint)}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-[#4b6086]">
          총 재원 {formatWon(result.proceeds)} (집행비용 {formatWon(result.cost)} 공제) · 배당 가능액 {formatWon(available)} = 채권자 배당액 {formatWon(draft.distributed)} + {recipient ? '재원별 잉여금' : '소유자 잉여금'} {formatWon(draft.remainder)}{excluded > 0 ? ` · 제외 ${excluded}건` : ''}
        </p>
      </div>
    )}
    {showDraft && draft && nested && (
      <p className="rounded-[3px] border border-[#dce2e8] bg-[#f4f6f8] px-2.5 py-1 text-xs text-[#4b6086]">
        총 재원 {formatWon(result.proceeds)} · 집행비용 {formatWon(result.cost)} · 지급 {formatWon(draft.payout ?? draft.distributed)} · 공탁 {formatWon(draft.deposit ?? 0n)} · 잉여 {formatWon(draft.remainder)}{excluded > 0 ? ` · 제외 ${excluded}건` : ''}
      </p>
    )}
    {!draft && <div role="alert" className="rounded-[4px] border border-amber-200 bg-amber-50 p-3.5 leading-6 text-amber-950">
      <strong>{issues.some(message => message.includes('검산 실패'))
        ? '계산 결과가 일치하지 않아 배당표 작성을 보류했습니다.'
        : '검토를 마치면 배당표를 작성할 수 있습니다.'}</strong>
      <ul className="mt-1 list-inside list-disc text-[13px]">
        {issues.map((message,i) => <li key={i}>{message}</li>)}
        {!!pending && <li>권리 {pending}건의 입력과 확인 상태를 검토하세요.</li>}
      </ul>
      {navigate && (
        <div className="mt-2.5 flex gap-3 font-semibold text-[#137975] underline">
          <button type="button" onClick={() => navigate(0)}>사건정보 수정</button>
          <button type="button" onClick={() => navigate(1)}>채권 입력으로 이동</button>
        </div>
      )}
    </div>}
    {showDraft && draft && entries ? <Analysis key={data.rules?.sample || data.caseNumber} data={data} result={result} draft={draft}>
      <p className="text-xs text-[#4b6086]">채권자명을 선택하면 채권액 산정, 배당순위와 예상 수령액을 확인할 수 있습니다.</p>
      <div className="overflow-x-auto rounded-[4px] border border-[#dce2e8] [container-type:inline-size]">
        <table className={tableStyle} aria-label="배당표 초안">
          <thead><tr><th className="text-left">순위</th><th className="text-left">채권자</th><th className="text-left">배당이유</th><th className="text-left">기준일</th>
          {['신고액','배당기준액','배당액','잔여액','배당비율','미배당액'].map(s => <th className="text-right" key={s}>{s}</th>)}</tr></thead>
          <tbody>{entries.creditors.map(({row, original, reason, reported, balance, percent},i) => {
            const review = byKey.get(row.claimKey ?? '');
            const key = JSON.stringify([row.claimKey,i]);
            const expanded = opened === key;
            const id = prefix + '-claim-' + i;
            const isZeroPaid = row.paid === 0n;
            return <Fragment key={key}><tr className={isZeroPaid ? 'bg-[#f8fafc] text-[#64748b]' : undefined}>
            <td className="text-left">{row.priority}</td>
            <td className={'text-left font-semibold ' + (isZeroPaid ? 'text-[#64748b]' : 'text-[#17365d]')}>
              {review ? <button type="button" className={'flex items-center gap-1 text-left underline underline-offset-2 ' + (isZeroPaid ? 'text-[#475569]' : 'text-[#137975]')}
                aria-label={row.name + ' ' + row.priority + '순위 ' + row.label + ' 계산 근거'} aria-expanded={expanded}
                aria-controls={expanded ? id : undefined} onClick={() => setOpened(expanded ? undefined : key)}>
                <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>{row.name}
              </button> : row.name}
            </td>
            <td className="max-w-[18rem] whitespace-pre-line break-all text-left">
              {reason}
              {(row.kind === 'propertyTax' || row.kind === 'tax') &&
                <span className="block text-xs text-[#4b6086]">{row.label}</span>}
              {row.settlement==='deposit'?' · 공탁':''}{row.derivativeKind && row.derivativeName ? ` · ${row.derivativeKind === 'pledge' ? '질권' : row.derivativeKind === 'fullSubrogation' ? '전부대위' : '일부대위'}: ${row.derivativeName}` : ''}
            </td>
            <td className="text-left">{row.date || '—'}</td>
            <td className="text-right">{reported === undefined ? '—' : formatWon(reported)}</td>
            <td className="text-right">{formatWon(row.claim)}</td>
            <td className={'text-right ' + (isZeroPaid ? 'font-medium text-[#64748b]' : 'font-bold text-[#0d5c59]')}>
              {isZeroPaid && (
                <span className="mr-1 rounded-[2px] border border-[#cbd5e1] bg-[#f1f5f9] px-1 py-0.5 text-[10px] font-medium text-[#64748b]">미배당</span>
              )}
              {formatWon(row.paid)}
            </td>
            <td className="text-right">{formatWon(balance)}</td>
            <td className="text-right">{percent}</td>
            <td className="text-right">{formatWon(row.unpaid)}</td>
          </tr>
          {expanded && review && <tr id={id}><td colSpan={10} className="whitespace-normal text-left">
            <div className="sticky left-2 w-[calc(100cqw-1.25rem)] max-w-full space-y-2 [overflow-wrap:anywhere]">
              <ClaimBasis result={result} review={review} date={data.rules?.date} expanded invalid={false} selected={original}/>
              {edit && <button type="button" className="text-[#137975] underline" onClick={() => edit(review.creditorIndex,review.key)}>이 채권 수정</button>}
            </div>
          </td></tr>}
          </Fragment>;
          })}</tbody>
          <tfoot><tr><td colSpan={5} className="text-left">{surpluses.length ? '채권자 소계' : '합계'}</td>
            <td className="text-right">{formatWon(entries.creditors.reduce((sum,{row}) => sum + row.claim, 0n))}</td>
            <td className="text-right">{formatWon(draft.distributed)}</td><td>{formatWon(draft.remainder)}</td><td></td>
            <td className="text-right">{formatWon(entries.creditors.reduce((sum,{row}) => sum + row.unpaid, 0n))}</td>
          </tr>
          {surpluses.map((s, idx) => <tr key={`surplus-${idx}`}>
            <td className="text-left">{s.priority}</td><td className="text-left">{s.name}</td>
            <td className="whitespace-pre-line text-left">{s.reason}</td><td colSpan={3}></td>
            <td>{formatWon(s.amount)}</td><td>{formatWon(s.balance)}</td><td>{s.percent}</td><td></td>
          </tr>)}
          {surpluses.length > 0 && <tr><td colSpan={6} className="text-left">합계</td><td>{formatWon(available)}</td><td>{formatWon(0n)}</td><td colSpan={2}></td></tr>}
          </tfoot>
        </table>
      </div>
      {draft.remainder > 0n && (
        <p className="text-xs leading-5 text-[#4b6086]">
          {recipient ? '잉여금은 이 재원에 지정된 귀속자에게 표시합니다.' : surplusNotice}
        </p>
      )}
      {!nested && data.distributionNotes?.trim() && (
        <div className="rounded-[4px] border border-amber-200 bg-amber-50/70 p-3 text-xs leading-5 text-amber-950">
          <p className="font-semibold">배당표 각주 · 통지 사항 (배당표 보충 명세 별지 출력)</p>
          <p className="mt-1 whitespace-pre-wrap">{data.distributionNotes}</p>
        </div>
      )}
      {entries.creditors.some(e => e.original.derivativeKind === 'pledge' && e.row.claimKey !== e.original.claimKey) && (
        <p className="text-xs leading-5 text-[#4b6086]">
          원 근저당권의 배당액을 질권자와 근저당권자에게 나누어 표시했습니다. 표의 순위는 수령 순서이며 원래 담보권 순위는 계산 근거에서 확인할 수 있습니다.
        </p>
      )}
      {draft.rows.some(row => row.substitute) && <p className="text-xs leading-5 text-[#4b6086]">
        당해세 대신 변제액은 수령인 명의로 따로 표시하고 나머지 보증금에서 차감했습니다. 원래 신고액은 계산 근거에서 확인할 수 있습니다.
      </p>}
      <p className="text-xs leading-5 text-[#4b6086]">배당비율과 미배당액은 한도 등을 반영한 배당기준액으로 계산합니다. 한 권리가 여러 순위로 나뉘거나 신고액이 미확인인 경우 —로 표시합니다. 원 미만 잔액은 소수점 잔여분이 큰 순서, 같으면 계산 목록 순서로 배정합니다. 지급·공탁 및 매수인 인수 여부는 별도로 확인하세요.</p>
      {alertItems.length > 0 && (
        <ul className="space-y-1 border-l-2 border-amber-500 pl-3 text-xs text-amber-900">
          {alertItems.map(item => <li key={item.key}>{item.text}</li>)}
        </ul>
      )}
      <details className="rounded border border-[#dce2e8] bg-white px-3 py-2">
        <summary className="cursor-pointer font-semibold text-[#17365d]">채권별 참가 근거 및 입력 수정</summary>
        <div className="mt-2 divide-y divide-[#dce2e8]">
          {reviews.map(r => {
            const parts = draft.rows.filter(p => p.claimKey === r.key);
            const linked = draft.rows.some(p => p.derivativeClaimKey === r.key);
            const automatic = r.entry.registered && !r.entry.application && !r.excluded;
            return <article key={r.key} className="py-2 leading-6">
              <div className="flex flex-wrap justify-between gap-x-3 font-semibold text-[#17365d]">
                {edit ? (
                  <button type="button" className="text-left text-[#137975] underline" onClick={() => edit(r.creditorIndex,r.key)}>
                    {r.name} · {r.title}
                  </button>
                ) : (
                  <span>{r.name} · {r.title}</span>
                )}
                <span className="flex flex-wrap items-center gap-x-2 text-xs font-normal text-[#4b6086] tabular-nums">
                  <span>신고 {formatWon(r.reported)} · 인정 {formatWon(r.admitted)}</span>
                  <strong className={r.excluded ? 'text-[#4b6086]' : 'text-[#0d5c59]'}>
                    {r.excluded ? '배당 제외' : parts.length ? '배당 참가' : '원 담보권 배당액에서 분배'}
                  </strong>
                </span>
              </div>
              <p>{automatic && '당연배당 · '}{[r.entry.basis,r.entry.explanation,
                r.entry.optional && r.entry.record.endsWith('미입력') ? '' : r.entry.record].filter(Boolean).join(' · ')}</p>
              {r.excluded && <p className="text-amber-900">{r.reasons[0]}</p>}
              {linked && <ClaimBasis result={result} review={r} expanded invalid={false}/>}
            </article>;
          })}
        </div>
      </details>
    </Analysis> : <>
      <div className="divide-y divide-[#dce2e8] rounded-[4px] border border-[#dce2e8] bg-white">
        {reviews.map((r,i) => <article key={i} className="grid gap-3 px-3.5 py-3 lg:grid-cols-[1.1fr_2fr_1fr]">
          <div>
            {edit ? (
              <button type="button" className="text-left font-bold text-[#137975] underline underline-offset-4" onClick={() => edit(r.creditorIndex, r.key)}>{r.name} 수정</button>
            ) : (
              <span className="font-bold text-[#17365d]">{r.name}</span>
            )}
            <p className="mt-0.5 text-xs text-[#4b6086]">{r.title}</p>
          </div>
          <div className="space-y-1">
            <strong className={r.issues.length ? 'text-amber-800' : r.excluded ? 'text-[#4b6086]' : 'text-[#0d5c59]'}>
              {r.issues.length ? '검토 필요' : r.excluded ? '배당 제외' : '배당 참가'}</strong>
            <p className="text-xs text-[#17365d]">
              {r.entry.registered && !r.entry.application && !r.issues.length && !r.excluded && '당연배당 · '}
              {[r.entry.basis,r.entry.explanation].filter(Boolean).join(' · ')}
            </p>
            {r.issues.map((s,j) => <p key={j} className="text-xs text-amber-900">{s}</p>)}
            {r.reasons.map(s => <p key={s} className="text-xs text-[#4b6086]">{s}</p>)}
          </div>
          <div className="lg:text-right tabular-nums"><p className="text-xs text-[#4b6086]">신고 {formatWon(r.reported)}</p><p className="mt-0.5 font-bold text-[#17365d]">{r.title.includes('질권·대위권') && !r.issues.length && !r.excluded ? '원 담보권 배당액 분배' : <>인정 {r.issues.length ? '보류' : formatWon(r.admitted)}</>}</p></div>
        </article>)}
      </div>
      <p className="text-xs leading-5 text-[#4b6086]">민사집행법 제148조의 참가 경로를 기준으로 검토합니다. 신고액은 원금·이자·비용 합계이며 임차권은 연체차임 공제 후 금액, 조세·공과금은 상세 금액을 사용합니다.</p>
    </>}
    {(!data.rules || !draft || !showDraft) && !!comparisons.length && <details className="rounded-[4px] border border-[#dce2e8] bg-white p-3">
      <summary className="cursor-pointer font-semibold text-[#17365d]">권리별 순위 비교 근거 · {comparisons.length}건</summary>
      <div className="mt-2.5 max-h-96 overflow-auto">{comparisons.slice(0,300).map((c,i) =>
        <div key={i} className="border-t border-[#dce2e8] py-2.5">
          <p>{c.left} <b className="text-[#137975]">{c.order === 0 ? '＝' : c.order < 0 ? '＞' : '＜'}</b> {c.right}</p>
          <p className="mt-1 text-xs text-[#4b6086]">{c.reason}</p>
        </div>)}</div>
      {comparisons.length > 300 && <p className="text-xs text-[#4b6086]">처음 300건을 표시합니다.</p>}
    </details>}
    {!nested && (
      <p className="text-xs leading-5 text-[#4b6086]">{recipient ? '이 재원에 대한 검토용 초안입니다.' : '단일 재단에 대한 검토용 초안입니다.'} 신청 범위와 당해세 해당 여부는 입력 자료에 따릅니다. {data.rules ? '지역·시기별 보호 한도와 경과규정, 조정 근거를 확인한 후 사용하세요.' : '기존 형식에서는 순환배당·압류선착 조정·당해세 대신 변제는 지원하지 않습니다.'}</p>
    )}
  </section>;
}
