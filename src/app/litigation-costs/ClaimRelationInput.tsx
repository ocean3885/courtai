'use client';

import { isApplicantSideParty, type ClaimRelation, type Party, type Stage } from './caseInput';
import { button, Field, Pick } from './formControls';
import { claimRelationIssue } from './relationValues';

export function ClaimRelationInput({ stage, parties, label, change, changeScope }: {
  stage: Stage;
  parties: Party[];
  label: (party: Party) => string;
  changeScope: (enabled: boolean) => void;
  change: (rows: ClaimRelation[]) => void;
}) {
  const rows = stage.claimRelations ?? [];
  const plaintiffs = parties.filter(p => isApplicantSideParty(p) === (stage.mainValueTarget === '신청인측'));
  const defendants = parties.filter(p => !plaintiffs.includes(p));
  const canAdd = Boolean(stage.mainValueTarget && plaintiffs.length && defendants.length);
  const issue = rows.length ? claimRelationIssue(stage, parties) : '';
  const names = Object.fromEntries(plaintiffs.map(p => [p.id, label(p)]));

  function update(id: string, patch: Partial<ClaimRelation>) {
    change(rows.map(row => row.id === id ? { ...row, ...patch } : row));
  }

  return (
    <fieldset className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <legend className="px-1 text-sm font-semibold text-slate-900">본소 청구 관계별 소가 · 비용 안분용</legend>
      {stage.counter ? <p className="text-sm text-slate-700">본소만 있는 사건에 적용하는 안분 기준입니다. 반소를 해제하면 다시 적용됩니다.</p> :
      <p className="text-xs leading-relaxed text-slate-600">
        공동 변호사보수 귀속과 상대방 비용 배분에 사용할 소가를 입력하세요. 원고 또는 피고를 여러 명 선택하면 공통 청구 한 건으로 기록합니다.
        피고별 청구는 행을 각각 추가하세요. 변호사보수 한도에는 1심 전체 소가를 사용합니다.
      </p>}
      {!stage.counter && (rows.length > 0 || stage.allocateToClaimOpponents) && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={stage.allocateToClaimOpponents ?? false}
          onChange={e => changeScope(e.currentTarget.checked)} />
        1심 본안비용을 각 지출자의 청구 상대방에게만 배분
      </label>}
      {!canAdd && <p className="text-sm text-slate-700">1심 원고 측과 양쪽 참여 당사자를 먼저 선택하세요.</p>}
      {rows.map((row, i) => (
        <fieldset key={row.id} className="grid items-start gap-3 rounded-md border border-slate-200 bg-white p-3 md:grid-cols-3">
          <legend className="px-1 text-xs font-semibold text-slate-700">청구 관계 {i + 1}</legend>
          <Pick label="원고" value={row.plaintiffId} options={plaintiffs.map(p => p.id)} names={names}
            change={plaintiffId => update(row.id, { plaintiffId, additionalPlaintiffIds: plaintiffId ? row.additionalPlaintiffIds?.filter(id => id !== plaintiffId) : undefined })} />
          {!!row.plaintiffId && plaintiffs.length > 1 && <fieldset className="min-w-0">
            <legend className="text-sm font-medium">같은 청구의 공동 원고</legend>
            {plaintiffs.filter(p => p.id !== row.plaintiffId).map(p => <label key={p.id} className="mr-3 inline-flex items-center gap-2">
              <input type="checkbox" checked={row.additionalPlaintiffIds?.includes(p.id) ?? false}
                onChange={e => update(row.id, { additionalPlaintiffIds: e.currentTarget.checked
                  ? [...(row.additionalPlaintiffIds ?? []), p.id] : row.additionalPlaintiffIds?.filter(id => id !== p.id) })} />
              {label(p)}
            </label>)}
          </fieldset>}
          <fieldset className="min-w-0">
            <legend className="text-sm font-medium text-slate-800">상대 피고</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {defendants.map(p => <label key={p.id} className="inline-flex min-h-9 items-center gap-2 rounded border border-slate-200 px-2 text-sm">
                <input type="checkbox" checked={row.defendantIds.includes(p.id)}
                  onChange={e => update(row.id, { defendantIds: e.currentTarget.checked
                    ? [...row.defendantIds, p.id] : row.defendantIds.filter(id => id !== p.id) })} />
                {label(p)}
              </label>)}
            </div>
          </fieldset>
          <div className="space-y-2">
            <Field label="안분 기준 소가 (원)" value={row.amount} claimValue change={amount => update(row.id, { amount })} />
            <button type="button" className={button} aria-label={`청구 관계 ${i + 1} 삭제`}
              onClick={() => change(rows.filter(r => r.id !== row.id))}>삭제</button>
          </div>
        </fieldset>
      ))}
      {issue && <p role="status" className="text-xs text-amber-800">{issue}</p>}
      {!stage.counter && <button type="button" className={button} disabled={!canAdd || rows.length >= 500}
        onClick={() => change([...rows, { id: crypto.randomUUID(), plaintiffId: plaintiffs.length === 1 ? plaintiffs[0].id : '',
          defendantIds: defendants.length === 1 ? [defendants[0].id] : [], amount: '' }])}>+ 청구 관계 추가</button>}
    </fieldset>
  );
}
