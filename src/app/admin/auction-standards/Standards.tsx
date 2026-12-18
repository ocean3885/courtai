import { CalculationInfo } from '../../auction-distribution/CalculationInfo';
import { supportedClaimKinds } from '@/lib/auction/guides';
import { ruleVersion } from '@/lib/auction/rules';
import { Revisions, Verification } from './Reference';
import { baseline, categories, catalogLabel, entryId, firstDate, keyLabel, type Entry } from '@/lib/auction/standards';
import { monthlyRentMultiplier } from '@/lib/auction/standards/commercial';
import { substitutionFrom, taxGroups } from '@/lib/auction/standards/tax';

const won = (amount: string) => Number(amount).toLocaleString('ko-KR') + '원';

function details(row: Entry) {
  if (row.kind === 'region') return '주택 제' + row.housing + '지역 · 상가 제' + row.commercial + '지역';
  if (row.kind === 'housing' || row.kind === 'commercial') {
    return (
      '소액 상한 ' +
      won(row.threshold) +
      ' · 최우선변제 한도 ' +
      won(row.limit) +
      (row.scope ? ' · 적용 상한 ' + won(row.scope) : '')
    );
  }
  return row.classification === 'candidate' ? '당해세 후보 · 해당 재산 관련성 확인 필요' : '일반조세';
}

export default function Standards() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-5 text-sm text-slate-800">
      <header className="space-y-2">
        <h1 className="text-xl font-bold">{catalogLabel(baseline)}</h1>
        <p>
          계산과 사건 저장에 사용하는 기준입니다. 이 화면은 조회 전용이며, 개정 사항은 코드 검증과 배포를 거쳐 반영됩니다.
        </p>
        <p className="text-xs text-slate-600">{ruleVersion} · 프로그램 버전과 법령 시행일은 구분됩니다.</p>
      </header>
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#17365d]">채권별 계산 근거</h2>
        <div className="grid items-start gap-x-3 lg:grid-cols-2">
          {supportedClaimKinds.map((kind) => (
            <CalculationInfo showSources key={kind} kind={kind} />
          ))}
        </div>
      </section>
      <Revisions />
      <Verification />
      {Object.entries(categories).map(([kind, title]) => {
        const rows = baseline.entries.filter((row) => row.kind === kind);
        return (
          <section key={kind} className="space-y-2">
            <h2 className="text-base font-semibold text-[#17365d]">{title}</h2>
            {kind === 'commercial' && <p>환산보증금은 보증금에 월 차임의 {String(monthlyRentMultiplier)}배를 더합니다.</p>}
            {(kind === 'nationalTax' || kind === 'localTax') && (
              <p>
                주택보증금 대신 변제는 매각허가결정일이 {substitutionFrom[kind]} 이후인 경우부터 검토합니다. 초기 세목의
                시행일은 미기록 상태입니다.
              </p>
            )}
            <div className="overflow-x-auto rounded border border-slate-200">
              <table className="w-full min-w-[720px] text-left text-[13px]" aria-label={title}>
                <thead className="bg-slate-100">
                  <tr>
                    {['대상', '적용 기간', '계산 기준', '근거'].map((label) => (
                      <th key={label} className="p-3">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row) => (
                    <tr key={entryId(row)}>
                      <th scope="row" className="p-3 font-medium">
                        {keyLabel(row)}
                      </th>
                      <td className="p-3">
                        {row.since === firstDate ? '초기 기준' : row.since + '부터'}
                        {row.until && ' ' + row.until + '까지'}
                      </td>
                      <td className="p-3">{details(row)}</td>
                      <td className="p-3 text-slate-600">{row.law}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {(kind === 'nationalTax' || kind === 'localTax') && (
              <p className="text-xs text-amber-800">
                근거와 시행일 확인 전까지 자동 계산에서 제외한 세목 · {taxGroups[kind].pending.join(', ')}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
