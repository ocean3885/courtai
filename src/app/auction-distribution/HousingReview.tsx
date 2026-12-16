import { housingComparisons, estimateHousing, suggestRegion, type HousingRule } from '@/lib/housing-priority';
import { missingFields } from '@/lib/auction-intake';
import { claimKinds, type AuctionCaseV2 } from '@/lib/auction-distribution-v2';
import { Field, SelectField, won, secondaryButton } from './IntakeFields';

export default function HousingReview({
  data,
  rules,
  update,
  jump,
}: {
  data: AuctionCaseV2;
  rules: HousingRule[];
  jump: (id: string, index: number, label: string) => void;
  update: (
    key: 'priorityDate' | 'priorityRegion' | 'housingValue' | 'manualDeposit' | 'manualLimit' | 'manualSource',
    value: string,
  ) => void;
}) {
  const claims = data.creditors.flatMap((c) => c.claims);
  if (!claims.some((c) => c.kind === 'housingTenant')) return null;
  const comparisons = housingComparisons(data, rules);
  const dates = [...new Set(comparisons.map((c) => c.lien.date).filter(Boolean))];
  const selectedDate = data.priorityDate || (data.priorityRegion !== 'manual' && dates.length === 1 ? dates[0] : '');
  const result = estimateHousing({ ...data, priorityDate: selectedDate }, rules);
  const { terms, cap, pending, excluded, rows, sum, total } = result;
  const suggested = suggestRegion(data.location);
  const manual = data.priorityRegion === 'manual';
  return (
    <section
      id="housing"
      className="scroll-mt-48 space-y-4 rounded-xl border border-teal-200 bg-teal-50 p-5 text-sm leading-6 text-slate-800"
    >
      <h2 className="text-lg font-bold text-teal-950">주택임차인 최우선변제 예상액</h2>
      <p>
        같은 주택의 임차인을 대상으로 담보권별로 검토합니다. 기본값은 자동 검토입니다. 직접 포함·제외는 선택일 모의 계산에만
        적용됩니다. 보증금은 증액·연체 차임 등을 검토한 금액을 입력하세요. 금액 내역은 자동 가감하지 않습니다.
      </p>
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="검토할 담보권 설정일" type="date" value={selectedDate} onChange={(v) => update('priorityDate', v)} />
        <SelectField
          label="적용 지역 및 기준"
          value={data.priorityRegion || ''}
          options={[
            { value: '', label: suggested ? '소재지 추정 · ' + suggested + '지역' : '지역 직접 선택 필요' },
            { value: '1', label: '1 · 서울특별시' },
            { value: '2', label: '2 · 과밀억제권역(서울 제외) 등' },
            { value: '3', label: '3 · 광역시 일부 등' },
            { value: '4', label: '4 · 그 밖의 지역' },
            { value: 'manual', label: '미등록 기준 직접 입력 (이 사건만)' },
          ]}
          onChange={(v) => {
            if (v === 'manual' && !data.priorityDate && selectedDate) update('priorityDate', selectedDate);
            update('priorityRegion', v);
          }}
        />
        <div>
          {' '}
          <Field
            label="주택가액 (대지 포함)"
            type="money"
            value={data.housingValue || ''}
            onChange={(v) => update('housingValue', v)}
          />
          {data.salePrice && data.housingValue !== data.salePrice && (
            <button
              type="button"
              className="text-xs text-blue-700 underline"
              onClick={() => update('housingValue', data.salePrice)}
            >
              매각대금 {won(BigInt(data.salePrice))} 가져오기
            </button>
          )}
        </div>
      </div>
      {dates.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          입력된 설정등기일
          {dates.map((date) => (
            <button key={date} type="button" className={secondaryButton} onClick={() => update('priorityDate', date)}>
              {date}
            </button>
          ))}
        </div>
      )}
      {manual && (
        <div className="grid gap-3 md:grid-cols-3">
          <Field
            label="보증금 상한"
            type="money"
            value={data.manualDeposit || ''}
            onChange={(v) => update('manualDeposit', v)}
          />
          <Field
            label="최우선변제 한도"
            type="money"
            value={data.manualLimit || ''}
            onChange={(v) => update('manualLimit', v)}
          />
          <Field label="적용 시행일·지역·근거" value={data.manualSource || ''} onChange={(v) => update('manualSource', v)} />
          <p className="md:col-span-3">
            직접 입력 시에도 주택가액 50% 한도, 가정공동생활 합산 및 비례 안분 규칙을 적용합니다. 해당 규칙이 같은 경우에만
            사용하세요.
          </p>
        </div>
      )}
      <h3 className="font-semibold">선택일 모의 계산</h3>
      {manual && (
        <p className="text-amber-900">
          담보권별 자동 검토에 적용하려면 해당 설정일을 지정하세요. 설정일을 바꿀 때 직접 입력한 금액과 근거를 다시
          확인하세요.
        </p>
      )}
      <div className="space-y-2 rounded-lg bg-white p-4" aria-live="polite">
        {terms ? (
          <>
            <p>{terms.label}</p>
            <p className="font-semibold">
              보증금 {won(terms.deposit)} 이하 · 최우선변제 최대 {won(terms.limit)}
            </p>
            <p>
              주택가액의 {terms.ratio / 100}% 한도 · {cap === undefined ? '주택가액을 입력하세요.' : won(cap)}
            </p>
          </>
        ) : (
          <p className="text-amber-900">
            {manual
              ? '근거와 두 금액을 입력하세요. 한도는 보증금 상한 이하여야 합니다.'
              : !rules.length
                ? '기준을 불러오지 못했습니다. 직접 입력할 수 있습니다.'
                : !selectedDate
                  ? '담보권 설정일을 입력하거나 기준을 직접 입력하세요.'
                  : !rules.some((r) => r.date <= selectedDate)
                    ? '해당 날짜의 기준이 없습니다. 미등록 기준 직접 입력을 선택하세요.'
                    : '소재지의 법정 지역 구분을 선택하세요.'}
          </p>
        )}

        {claims.some((c) => c.kind === 'housingTenant' && c.facts.priorityIncluded?.value) && (
          <p className="text-amber-900">
            직접 지정한 포함·제외를 적용 중입니다. 아래 담보권별 자동 검토와 다를 수 있습니다.
          </p>
        )}
        {pending.length > 0 && (
          <div className="text-amber-900">
            안분 전 확인할 임차인 · {pending.join(', ')}
            {(!data.firstRegistrationDate || !data.demandDeadline) && (
              <p>사건과 부동산의 경매 일정에서 첫 경매개시결정 등기일과 배당요구 종기를 입력하세요.</p>
            )}
            {data.creditors.map((c) =>
              c.claims.map(
                (claim, j) =>
                  claim.kind === 'housingTenant' &&
                  missingFields(claim, data).map((label) => (
                    <button
                      type="button"
                      className="block underline"
                      key={JSON.stringify([c.id, claim.id, label])}
                      onClick={() => jump(c.id, j, label)}
                    >
                      {c.name || '이름 미입력'} · 권리 {j + 1} · {label} 확인하기 →
                    </button>
                  )),
              ),
            )}
          </div>
        )}
        {excluded.length > 0 && <p>계산 제외 · {excluded.join(', ')}</p>}
        {rows && (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-right tabular-nums">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="py-2 text-left">임차인 / 가정</th>
                  <th>보증금</th>
                  <th>소액 기준</th>
                  <th>안분 전</th>
                  <th>예상액</th>
                  <th>잔여 보증금</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i} className="border-b">
                    <td className="py-2 text-left">{row.names.join(' + ')}</td>
                    <td>{won(row.deposit)}</td>
                    <td>{row.eligible ? '충족' : '초과'}</td>
                    <td>{won(row.base)}</td>
                    <td className="font-bold text-teal-800">{row.amount === undefined ? '대기' : won(row.amount)}</td>
                    <td>{row.amount === undefined ? '대기' : won(row.deposit - row.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {total !== undefined && (
              <p className="mt-3 text-right font-bold">
                {cap !== undefined && sum > cap && '비례 안분 (원 미만 버림) · '}예상 합계 {won(total)}
              </p>
            )}
          </div>
        )}
      </div>
      {comparisons.length > 0 && (
        <div className="space-y-3">
          <h3 className="font-bold">담보권별 자동 검토</h3>
          <p>
            각 설정일에 대한 개별 비교입니다. 담보권별 금액을 합산하지 마세요. 직접 입력한 법령은 지정한 날짜에만 적용합니다.
          </p>
          {comparisons.map(({ lien, terms, rows, groups }) => (
            <section key={lien.key} className="space-y-2 rounded-lg border border-teal-200 bg-white p-4">
              <h4 className="font-semibold">
                {lien.name} · {claimKinds[lien.claim.kind]} · {lien.date || '설정일 미입력'}
              </h4>
              <p className="text-xs text-slate-600">
                {terms
                  ? terms.label + ' · 상한 ' + won(terms.deposit) + ' / 한도 ' + won(terms.limit)
                  : '등기일과 지역 또는 미등록 기준을 확인하세요.'}
              </p>
              {rows.map((row) => (
                <div key={row.key} className="border-t border-slate-200 pt-2">
                  <strong>{row.name}</strong>
                  <dl className="grid gap-2 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-slate-500">최우선변제 예상액</dt>
                      <dd className="font-semibold text-teal-800">
                        {row.amount === undefined ? '검토 필요' : won(row.amount)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">잔여 보증금</dt>
                      <dd>{row.balance === undefined ? '산정 대기' : won(row.balance)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">잔여분 순위 비교</dt>
                      <dd>{row.priority}</dd>
                    </div>
                  </dl>
                  <p className="text-xs leading-5 text-slate-600">
                    소액 · {row.reason} / 잔여분 · {row.review.rankDate || '기준일 미확인'} · {row.review.residual.reason}
                  </p>
                </div>
              ))}
              {groups
                ?.filter((g) => g.members.length > 1)
                .map((g) => (
                  <p className="text-xs" key={g.members.join(',')}>
                    {g.names.join(' + ')} · 가정 합산 예상액 {g.amount === undefined ? '산정 대기' : won(g.amount)}
                  </p>
                ))}
            </section>
          ))}
        </div>
      )}
      <p className="text-xs leading-5">
        미확인 입력도 포함한 모의 계산입니다. 등록된 판본 중 설정일 당시 가장 최근 기준을 사용하므로 후속 개정과 소재지
        구분을 확인하세요. 최종 배당표에는 자동 반영하지 않습니다.
      </p>
    </section>
  );
}
