import { useState } from 'react';
import { claimFields, type AuctionCaseV2, type AuctionClaimV2, type ClaimEvent, type Fact } from '@/lib/auction-distribution-v2';
import { formatWon } from '@/lib/auction-distribution';
import { reviewWage } from '@/lib/wage-review';
import { FactField, Field, SelectField, secondaryButton } from './IntakeFields';
import { invalidAmount } from './inputGuide';

const group = 'grid min-w-0 gap-3 sm:grid-cols-2';
const panel = 'min-w-0 space-y-3 border-t border-[#dce2e8] pt-3';
const hint = 'text-xs leading-5 text-[#4b6086]';
const toggle = 'flex min-h-10 items-center gap-2 text-sm font-medium';
const agencyKeys = ['subrogatedAmount', 'subrogatedBy', 'agencyProof', 'paymentDate'];
const delayKeys = ['delayDamages', 'delayTitle'];
const registrationKeys = ['registrationDate', 'faceAmount', 'paymentProof'];
const amount = (n?: bigint) => n === undefined ? '금액 확인 필요' : formatWon(n);

export function WageFields({ data, claim, prepared, assessment, optionalDemand, update, change, addWorker }: {
  data: AuctionCaseV2;
  claim: AuctionClaimV2;
  prepared: AuctionClaimV2;
  assessment?: ReturnType<typeof reviewWage>;
  optionalDemand: boolean;
  update: (key: string, patch: Partial<Fact>) => void;
  change: (patch: Partial<AuctionClaimV2>) => void;
  addWorker: () => void;
}) {
  const value = (key: string) => claim.facts[key]?.value ?? '';
  const paymentEvents = claim.events.filter(e => e.kind === 'subrogation');
  const hasData = (keys: string[]) => keys.some(key => !!value(key) && value(key) !== '0');
  const [agencyOpen, setAgencyOpen] = useState(() => hasData(agencyKeys) || !!paymentEvents.length);
  const [delayOpen, setDelayOpen] = useState(() => hasData(delayKeys));
  const registered = claim.participationRoute === 'registration';
  const { top, principal, other, agency, delay } = assessment ?? reviewWage(data, prepared);
  const owner = data.ownerName.trim();
  const employer = value('employerName').trim();
  const paymentTotal = paymentEvents.some(e => invalidAmount(e.amount)) ? undefined
    : paymentEvents.reduce((sum,e) => sum + BigInt(e.amount || 0), 0n);
  const field = (key: string) => {
    const definition = claimFields.wage.find(f => f.key === key)!;
    return <FactField definition={definition} fact={claim.facts[key]} onChange={patch => update(key, patch)} />;
  };

  function clearGroup(keys: string[], prompt: string, patch: Partial<AuctionClaimV2> = {}) {
    if ((hasData(keys) || (keys === agencyKeys && paymentEvents.length)) && !window.confirm(prompt)) return false;
    const facts = { ...claim.facts };
    for (const key of keys) delete facts[key];
    change({ ...patch, facts });
    return true;
  }
  function editPayment(id: string, patch: Partial<ClaimEvent>) {
    change({ events: claim.events.map(e => e.id === id ? { ...e, ...patch } : e) });
  }

  return (
    <div className="space-y-4 text-sm" data-wage-form="">
      <section className="space-y-2">
        <h4 className="font-bold">1. 사업주 정보</h4>
        <div className={group}>
          <div className="min-w-0 space-y-1">
            {field('employerName')}
            {owner ? <button type="button" className="max-w-full text-left text-xs text-[#137975] underline"
              onClick={() => {
                if (!employer || employer === owner || window.confirm('사업주명을 현재 소유자 이름으로 변경할까요?'))
                  update('employerName', {value:owner, source:'현재 소유자 이름 불러오기'});
              }}>현재 소유자 이름 사용 · {owner}</button>
              : <p className={hint}>사건정보에 현재 소유자를 입력하면 이름을 불러올 수 있습니다.</p>}
          </div>
          {field('employerProperty')}
        </div>
        {owner && employer && owner !== employer && <p className="text-xs text-amber-900">현재 소유자와 사업주 이름이 다릅니다. 동일인 여부와 소유 관계를 확인하세요.</p>}
      </section>

      <section className={panel}>
        <h4 className="font-bold">2. 배당 참가 근거</h4>
        <div className={group}>
          <SelectField label="배당 참가 경로" value={claim.participationRoute || 'demand'}
            options={[{value:'demand',label:'배당요구'}, {value:'registration',label:'개시결정 등기 전 임금 가압류'}]}
            onChange={v => {
              if (v === 'registration') change({participationRoute:'registration'});
              else clearGroup(registrationKeys, '선행 가압류의 등기일·청구액·지급 증빙을 지우고 배당요구로 바꿀까요?', {participationRoute:'demand'});
            }} />
          <Field type="date" label={optionalDemand ? '배당요구일 (선택)' : '배당요구일'} value={claim.demandDate}
            onChange={demandDate => change({demandDate})} />
        </div>
        {registered && <>
          <div className={group}>{field('registrationDate')}{field('faceAmount')}</div>
          {field('paymentProof')}
          <p className={hint}>개시결정 등기 전 가압류가 확인되면 실제 배당요구를 한 경우에만 요구일을 입력하세요. 지급 증빙이 없으면 공탁으로 검토합니다.</p>
          {(agencyOpen || delayOpen) && <p className="text-amber-900">선행 가압류에 대지급금이나 지연손해금이 있으면 별도 배당요구 범위를 검토해야 합니다.</p>}
        </>}
        <p className={hint}>배당요구 종기 {data.demandDeadline || '미입력'}
          {claim.demandDate && data.demandDeadline && (claim.demandDate > data.demandDeadline ? ' · 종기 후 요구' : ' · 종기 내 요구')}
        </p>
      </section>

      <section className={panel} data-field-label="임금채권 원금">
        <h4 className="font-bold">3. 임금채권 금액</h4>
        <p className={hint}>증빙에서 확인한 대지급금 지급 전 전체 금액을 구분해 입력하세요. 빈칸은 0원으로 계산합니다.</p>
        <div className="space-y-2 rounded border border-[#b9d9d7] bg-[#f1f9f8] p-3">
          <strong>최우선변제 대상</strong>
          <div className="grid gap-2 md:grid-cols-3">
            {field('lastThreeMonths')}{field('lastThreeYearsRetirement')}{field('injuryCompensation')}
          </div>
          <p className="text-right font-bold text-[#0d5c59]">최우선변제 대상 합계 {amount(top)}</p>
        </div>
        <div className={group}>
          <div>{field('otherWages')}<p className={hint}>일반 우선변제 대상입니다. 위에 입력한 금액은 제외하세요.</p></div>
          <strong className="self-center text-right">임금채권 원금 합계 {amount(principal)}</strong>
        </div>
        {principal === 0n && <p className="text-xs text-amber-900">임금·퇴직급여·재해보상금 등 원금 항목을 하나 이상 입력하세요.</p>}

        <div className="rounded border border-[#dce2e8] px-3">
          <label className={toggle}>
            <input type="checkbox" checked={agencyOpen} onChange={e => {
              if (e.target.checked) {
                setAgencyOpen(true);
                if (!value('subrogatedBy')) update('subrogatedBy', {value:'근로복지공단'});
              } else if (clearGroup(agencyKeys, '대지급금 입력과 시점별 대위변제 내역을 모두 삭제할까요?',
                {events:claim.events.filter(item => item.kind !== 'subrogation')})) setAgencyOpen(false);
            }} />근로복지공단 대지급금 있음
          </label>
          {agencyOpen && <div className="space-y-2 pb-3">
            <p className={hint}>최우선변제 대상액에 이미 포함된 금액입니다. 공단을 별도 채권자로 중복 등록하지 마세요.</p>
            <div className={group}>{field('subrogatedAmount')}{field('subrogatedBy')}{field('paymentDate')}{field('agencyProof')}</div>
            {value('subrogatedBy') && !value('subrogatedBy').replace(/\s/g, '').startsWith('근로복지공단') &&
              <p className="text-xs text-amber-900">현재 근로복지공단 대지급금만 자동 계산합니다.</p>}
            {agency === 0n && <p className="text-xs text-amber-900">지급액을 입력해야 공단 대위분이 반영됩니다.</p>}
            {agency !== undefined && agency > 0n && top !== undefined && (
              agency > top ? <p role="alert" className="text-amber-900">지급액이 최우선변제 대상액을 {amount(agency-top)} 초과했습니다.</p> :
              <div className="rounded bg-[#f1f9f8] p-2 text-[13px] leading-6">
                <strong>대지급금 반영 후 원금 구분</strong>
                <p>근로자 최우선 잔액 {amount(top-agency)} · 공단 대위채권 {amount(agency)}</p>
                <p>근로자 잔여 원금 {principal === undefined || other === undefined ? '확인 필요' : amount(principal-agency)} (일반 우선분 포함)</p>
                <p className={hint}>실제 배당액은 배당재원과 순위에 따라 달라집니다.</p>
              </div>
            )}
            <details open={paymentEvents.length > 0}>
              <summary className="cursor-pointer text-[13px]">시점별 대위변제 내역 (선택) · {paymentEvents.length}건</summary>
              <p className={hint}>지급액과 대조하는 자료입니다. 입력한 내역은 원금에 더하지 않습니다.</p>
              {paymentEvents.map((event,i) => <div key={event.id} className={group + ' my-2 rounded bg-[#f4f6f8] p-2'}>
                <Field label="지급일" type="date" value={event.date} onChange={date => editPayment(event.id,{date})} />
                <Field label="회차별 지급액" type="money" value={event.amount} onChange={v => editPayment(event.id,{amount:v})} />
                <Field label="내용" type="memo" value={event.note} onChange={note => editPayment(event.id,{note})} />
                <Field label="출처" value={event.source} onChange={source => editPayment(event.id,{source})} />
                <button type="button" className={secondaryButton} onClick={() =>
                  change({events:claim.events.filter(item => item.id !== event.id)})}>{i+1}회차 삭제</button>
              </div>)}
              {paymentEvents.length > 0 && <p className={hint}>내역 합계 {amount(paymentTotal)}
                {paymentTotal !== undefined && paymentTotal !== agency && <strong className="ml-2 text-amber-900">대지급금 지급액과 일치하지 않습니다.</strong>}
              </p>}
              <button className={secondaryButton} type="button" disabled={claim.events.length >= 100} onClick={() =>
                change({events:[...claim.events, {id:crypto.randomUUID(),kind:'subrogation',amount:'',date:'',note:'',source:''}]})}>
                + 대위변제 내역 추가
              </button>
            </details>
          </div>}
        </div>
        <div className="rounded border border-[#dce2e8] px-3">
          <label className={toggle}>
            <input type="checkbox" checked={delayOpen} onChange={e => {
              if (e.target.checked) setDelayOpen(true);
              else if (clearGroup(delayKeys, '지연손해금과 집행권원 확인 내용을 삭제할까요?')) setDelayOpen(false);
            }} />지연손해금 청구 있음
          </label>
          {delayOpen && <div className="space-y-2 pb-3">
            <div className={group}>{field('delayDamages')}{field('delayTitle')}</div>
            <p className={hint}>{delay === 0n ? '금액을 입력해야 반영됩니다.' : value('delayTitle') === 'no'
              ? '일반채권 참가 근거가 없어 지연손해금은 제외됩니다.' : '참가 요건을 충족하면 일반채권으로 안분합니다.'}</p>
          </div>}
        </div>
      </section>

      <section className={panel}>
        <h4 className="font-bold">4. 증빙자료 확인</h4>
        <div className={group}>
          <Field label="증빙 종류" maxLength={200} suggestions={['체불 임금등·사업주 확인서','확정판결','지급명령','급여명세서']}
            placeholder="목록 선택 또는 직접 입력" value={claim.evidenceType} onChange={evidenceType => change({evidenceType})} />
          <Field label="증빙 제출일" type="date" value={claim.evidenceSubmittedDate} onChange={evidenceSubmittedDate => change({evidenceSubmittedDate})} />
        </div>
        {field('workerProof')}
        <details open={!!(claim.evidenceDate || value('hireDate') || value('retirementDate') || value('employerOwnerRelation'))}>
          <summary className="cursor-pointer text-[13px]">추가 증빙 및 근무기간 (선택)</summary>
          <div className="mt-2 grid gap-2 md:grid-cols-3">
            <Field label="증빙 작성일" type="date" value={claim.evidenceDate} onChange={evidenceDate => change({evidenceDate})} />
            {field('hireDate')}{field('retirementDate')}
            {value('employerOwnerRelation') && field('employerOwnerRelation')}
          </div>
          <p className={hint}>근무기간으로 우선변제 금액을 자동 산정하지 않습니다. 사업주와 소유자의 관계는 아래 검토 메모에 기록하세요.</p>
        </details>
      </section>
      <div className="flex flex-wrap items-center gap-2 border-t border-[#dce2e8] pt-3">
        <button type="button" className={secondaryButton} disabled={!employer} onClick={addWorker}>+ 동일 사업주 근로자 추가</button>
        <p className={hint}>사업주명과 매각재산 소유 확인만 이어받습니다.</p>
      </div>
    </div>
  );
}
