'use client';

import { useState } from 'react';
import { claimKinds, type ClaimKindV2 } from '@/lib/auction-distribution-v2';
import type { ClaimRow as Row } from '@/lib/auction/claims';
import type { TaxRule } from '@/lib/tax-review';
import { formatWon as won } from '@/lib/auction-distribution';

import { guides } from '@/lib/auction/guides';
import {
  active,
  baseline,
  categories,
  catalogLabel,
  entryId,
  firstDate,
  keyLabel,
  previousDay,
  type Entry,
} from '@/lib/auction/standards';
import { monthlyRentMultiplier } from '@/lib/auction/standards/commercial';
import { substitutionFrom, taxGroups } from '@/lib/auction/standards/tax';

export function CalculationInfo({
  kind,
  row,
  id,
  items,
  expanded,
  showSources = false,
}: {
  expanded?: boolean;
  showSources?: boolean;
  kind: ClaimKindV2;
  row?: Row;
  id?: string;
  items?: TaxRule[];
}) {
  const g = guides[kind];
  const title = (
    <>
      {claimKinds[kind]} · {g ? '계산 기준' : '자동 계산 미지원'}
      {showSources && g && ` v${g.version}`}
    </>
  );
  const content = (
    <>
      {g ? (
        <>
          {showSources && <p className="my-1.5 text-xs text-[#4b6086]">
            {/^\d/.test(g.basis) && '배당 길라잡이 '}
            {g.basis}
          </p>}
          <GuideFields showSources={showSources} kind={kind} items={items} />
        </>
      ) : (
        <p className="mt-1.5 text-[#4b6086]">입력과 저장만 지원합니다. 이 권리가 포함되면 전체 예상 배당표를 보류합니다.</p>
      )}
      {row && (
        <div className="mt-2 border-t border-[#dce2e8] pt-2">
          <strong className="text-[#0d5c59]">현재 입력에 적용한 판단</strong>
          {row.tax?.total !== undefined && row.tax.limit !== undefined && (
            <p>
              인정 대상 {won(row.tax.total)} · 청구 한도 {won(row.tax.limit)}
            </p>
          )}
          {row.tax?.rule && (
            <p>
              세목 기준 {row.tax.rule.revision} · {row.tax.item} ·{' '}
              {row.tax.rule.property ? '당해세 가능 세목' : '비당해세 세목'}
            </p>
          )}
          {row.parts.map((p, i) => (
            <p key={i}>
              {p.status === 'excluded'
                ? '제외'
                : p.status === 'review' || p.settlement === 'review'
                  ? '검토 필요'
                  : '참가 후보'}{' '}
              {p.rankDate} {p.amount !== undefined && won(p.amount)} · {p.reason}
            </p>
          ))}
        </div>
      )}
    </>
  );
  const style = "my-2 scroll-mt-40 break-keep rounded border border-[#dce2e8] bg-white px-3 py-2 text-[13px] leading-5 text-[#17365d]";
  if (expanded) {
    return (
      <section id={id} className={style}>
        <h4 className="font-bold text-[#0d5c59]">{title}</h4>
        {content}
      </section>
    );
  }
  return (
    <details id={id} className={style}>
      <summary className="cursor-pointer font-semibold">{title}</summary>
      {content}
    </details>
  );
}

// The admin view retains the full citations.
const mortgageNotes = [
  '예시 · 한도 적용 전 피담보채권액이 1억 3,000만원이고 신청 범위가 1억 5,000만원이어도 채권최고액이 1억 2,000만원이면 담보권 인정액은 최대 1억 2,000만원입니다.',
  '근저당권은 확정 후 추가 대출 잔액을 원금에서 빼고 약정이자·지연손해금·위약금을 더합니다. 직접 신청한 경우 신청일, 타인이 신청한 경우 매각대금 완납일을 기준으로 별도 확정 사유를 확인하세요.',
  '신청 범위를 반영한 금액과 채권최고액 중 작은 금액을 적용합니다. 최고액 초과분은 신청 범위를 제한하기 전의 담보채권액으로 계산하며 자동 합산하지 않습니다.',
  '일반 저당권은 등기 원금 범위와 지연배상 1년분 한도를 적용합니다. 위약금과 이자는 입력한 인정액을 사용합니다.',
  '일부 청구는 신청 원금과 명시한 부대채권만 포함합니다. 총액을 특정했다면 최초 신청액이 한도입니다. 종기 내 제출 자료의 적법성도 확인하세요.',
];

function GuideFields({ kind, items, showSources = false }: {
  kind: ClaimKindV2;
  items?: TaxRule[];
  showSources?: boolean;
}) {
  const g = guides[kind];
  if (!g) return null;
  return (
    <div>
      <dl className="divide-y divide-[#e7edf2]">
        {Object.entries({ '참가 요건': g.entry, '금액 산정': g.amount, '배당 순위': g.order, '확인 사항': g.check }).map(
          ([k, v]) => (
            <div className="grid gap-1 py-2 sm:grid-cols-[5rem_1fr] sm:gap-3" key={k}>
              <dt className="font-semibold text-[#4b6086]">{k}</dt>
              <dd>{v}</dd>
            </div>
          ),
        )}
      </dl>
      {(!showSources && kind === 'mortgage' ? mortgageNotes : g.notes)?.map((note) => (
        <p className="mt-2 text-xs leading-5 text-[#4b6086]" key={note}>
          {note}
        </p>
      ))}
      {!!items?.length && (
        <div className="mt-2 border-t border-[#dce2e8] pt-2">
          <p>
            당해세 가능 세목 ·{' '}
            {items
              .filter((r) => r.property)
              .map((r) => r.item)
              .join(', ') || '없음'}
          </p>
          <p>
            비당해세 세목 ·{' '}
            {items
              .filter((r) => !r.property)
              .map((r) => r.item)
              .join(', ') || '없음'}
          </p>
          <p className="text-xs text-[#4b6086]">
            당해세 가능 세목도 해당 매각 부동산에 부과된 금액만 당해세로 분류합니다.
          </p>
        </div>
      )}
    </div>
  );
}

const groups: { title: string; kinds: ClaimKindV2[] }[] = [
  { title: '일반·가압류', kinds: ['general', 'provisional'] },
  { title: '저당권·담보가등기·질권·전세권', kinds: ['mortgage', 'securityRegistration', 'pledgeSubrogation', 'jeonse'] },
  { title: '주택·상가 임차인', kinds: ['housingTenant', 'commercialTenant'] },
  { title: '임금·퇴직급여', kinds: ['wage'] },
  { title: '세금·공과금', kinds: ['nationalTax', 'localTax', 'publicCharge'] },
];

const unsupported = (Object.keys(claimKinds) as ClaimKindV2[]).filter((kind) => !guides[kind]);

function formatShortWon(amount: bigint): string {
  if (amount === 0n || amount % 10000n !== 0n) return won(amount);
  const man = amount / 10000n;
  const eok = man / 10000n;
  const remMan = man % 10000n;
  if (eok > 0n && remMan > 0n) return `${eok.toLocaleString('ko-KR')}억 ${remMan.toLocaleString('ko-KR')}만`;
  if (eok > 0n) return `${eok.toLocaleString('ko-KR')}억`;
  return `${remMan.toLocaleString('ko-KR')}만`;
}

function revisionValue(e: Entry) {
  if (e.kind === 'region') return '주택 ' + e.housing + '지역 · 상가 ' + e.commercial + '지역';
  if (e.kind === 'nationalTax' || e.kind === 'localTax')
    return e.classification === 'candidate' ? '당해세 후보' : '일반조세';
  return [e.threshold, e.limit, e.scope]
    .filter(Boolean)
    .map((v) => formatShortWon(BigInt(v)))
    .join(' / ');
}

export function CalculationGuide({
  rules,
  defaultShowRevisions = false,
}: {
  rules: TaxRule[];
  defaultShowRevisions?: boolean;
}) {
  const [showRevisions, setShowRevisions] = useState(defaultShowRevisions);
  const housingRows = baseline.entries.filter((r) => r.kind === 'housing');
  const commercialRows = baseline.entries
    .filter((r) => r.kind === 'commercial')
    .sort((a, b) => Number(a.key) - Number(b.key));
  const currentRegions = baseline.entries.filter((r) => r.kind === 'region' && !r.until);
  const priorRegions = baseline.entries.filter((r) => r.kind === 'region' && Boolean(r.until));
  const regionNamesFor = (field: 'housing' | 'commercial', band: string) =>
    currentRegions
      .filter((r) => r[field] === band)
      .map((r) => keyLabel(r))
      .join(' · ');

  const housingPeriods = [
    ...new Map(housingRows.map((r) => [`${r.since}~${r.until}`, { since: r.since, until: r.until }])).values(),
  ].sort((a, b) => (a.since < b.since ? 1 : -1));
  const housingBands = ['1', '2', '3', '4'];

  const priorRegionGroups = new Map<string, string[]>();
  for (const r of priorRegions) {
    const names = priorRegionGroups.get(r.housing) ?? [];
    names.push(keyLabel(r));
    priorRegionGroups.set(r.housing, names);
  }
  const priorCutoff = priorRegions[0]?.until;
  const priorNote =
    priorCutoff && priorRegionGroups.size > 0
      ? `${priorCutoff} 이전 주택 급지: ${[...priorRegionGroups.entries()]
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([band, names]) => `${names.join('·')} 제${band}지역`)
          .join(', ')}`
      : '';

  const datedEntries = baseline.entries.filter((e) => e.since !== firstDate);
  const revisionDates = [
    ...new Set([...datedEntries.map((e) => e.since), ...Object.values(substitutionFrom)]),
  ].sort().reverse();
  const navItems: [string, string][] = [
    ['전체 요약', 'auction-guide-0'],
    ...groups.map(({ title }, index): [string, string] => [title, `auction-guide-${index + 1}`]),
    ['보호 기준표', 'auction-guide-standards'],
  ];

  return (
    <div className="break-keep text-[14px] leading-6 text-[#17365d]">
      <div className="sticky top-0 z-10 flex flex-wrap gap-1 border-b border-[#dce2e8] bg-white px-3 py-2">
        {navItems.map(([label, targetId]) => (
          <button
            key={targetId}
            type="button"
            onClick={() => document.getElementById(targetId)?.scrollIntoView({ block: 'start' })}
            className="grow rounded bg-[#edf3f7] px-2 py-1 text-[13px] font-semibold hover:bg-[#dce9f2] focus-visible:outline-[#0d5c59]"
          >
            {label}
          </button>
        ))}
      </div>
      <div className="px-4 pb-6 sm:px-6">
        <section id="auction-guide-0" className="scroll-mt-32 pt-4 sm:scroll-mt-24">
          <h4 className="rounded-md bg-[#eaf6f3] px-4 py-3 text-base font-bold text-[#0d5c59]">
            배당재원 = 매각대금 + 기타 재원 − 집행비용
          </h4>
          <p className="mt-3">
            <strong>배당액과 수령액</strong> · 배당액에서 공탁금과 다른 사람에게 지급하는 금액을 빼고,
            대신 변제로 받는 금액을 더하면 이 채권의 예상 총수령액입니다.
          </p>
          <dl className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="font-bold">안분 후 남는 금액</dt>
              <dd>소수점 아래 값이 큰 순서로 1원씩 배분합니다. 값이 같으면 계산 목록 순서를 따릅니다.</dd>
            </div>
            <div>
              <dt className="font-bold">저장한 사건</dt>
              <dd>사건을 다시 열면 현재 기준으로 배당액을 다시 계산합니다.</dd>
            </div>
          </dl>
          <div className="mt-3 border-l-2 border-amber-500 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
            <strong>자동 계산 미지원</strong> · {unsupported.map((kind) => claimKinds[kind]).join(', ')}
            <p>해당 권리는 개별 법리·특약 검토가 필요해 자동 배당표 작성 대상에서 제외됩니다. 기존 저장 사건에 포함된 경우 전체 예상 배당표 작성을 보류합니다.</p>
            <p className="mt-1 text-xs text-amber-900">
              참고 · 주택·상가 임차권등기(임차권등기명령 및 민법 제621조 등기 포함)는 주택임차인·상가건물임차인의 ‘임차권등기일’로 입력합니다. 그 외 일반 부동산 등기 임차권은 우선변제권이 없어 매수인 인수 여부 또는 일반채권(집행권원)으로 검토합니다.
            </p>
          </div>
        </section>
        {groups.map(({ title, kinds }, index) => (
          <section key={title} id={`auction-guide-${index + 1}`} className="scroll-mt-32 pt-6 sm:scroll-mt-24">
            <h4 className="border-b-2 border-[#17365d] pb-2 text-base font-bold">{title}</h4>
            <div className="divide-y divide-[#dce2e8]">
              {kinds.map((kind) => (
                <article key={kind} className="py-4 md:grid md:grid-cols-[10rem_1fr] md:gap-5">
                  <h5 className="pt-1.5 text-[15px] font-bold text-[#0d5c59]">{claimKinds[kind]}</h5>
                  <GuideFields kind={kind} items={rules.filter((rule) => rule.kind === kind)} />
                </article>
              ))}
            </div>
          </section>
        ))}

        <section id="auction-guide-standards" className="scroll-mt-32 space-y-5 pt-6 sm:scroll-mt-24">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#17365d] pb-2">
            <h4 className="text-base font-bold">보호 기준표</h4>
            <span className="rounded-[3px] border border-[#b9d9d7] bg-[#e2f2f1] px-2 py-0.5 text-xs font-semibold text-[#0d5c59]">
              {catalogLabel(baseline)}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h5 className="text-[14px] font-bold text-[#0d5c59]">주택 보호 기준</h5>
              <span className="text-xs text-[#4b6086]">표기: 소액 상한 / 최우선변제 한도</span>
            </div>
            <div className="overflow-x-auto rounded-[4px] border border-[#dce2e8]">
              <table className="w-full min-w-[640px] text-left text-[13px] tabular-nums" aria-label="주택 보호 기준">
                <thead className="bg-[#f4f6f8] text-[#17365d]">
                  <tr>
                    <th className="w-[34%] px-3 py-2 font-semibold">권역 (해당 지역)</th>
                    {housingPeriods.map((period) => (
                      <th
                        key={period.since}
                        className={`px-3 py-2 text-right font-semibold whitespace-nowrap ${
                          !period.until ? 'bg-[#e2f2f1]/60 text-[#0d5c59]' : ''
                        }`}
                      >
                        {period.since} ~ {period.until || '현재'}
                        {!period.until && (
                          <span className="ml-1.5 rounded-[2px] bg-[#137975] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            현행
                          </span>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e7edf2]">
                  {housingBands.map((band) => (
                    <tr key={band}>
                      <th scope="row" className="px-3 py-2 align-top">
                        <span className="font-semibold text-[#17365d]">제{band}지역</span>
                        <span className="mt-0.5 block text-xs font-normal leading-4 text-[#4b6086]">
                          {regionNamesFor('housing', band)}
                        </span>
                      </th>
                      {housingPeriods.map((period) => {
                        const row = housingRows.find((r) => r.key === band && r.since === period.since);
                        return (
                          <td
                            key={period.since}
                            className={`px-3 py-2 text-right align-middle whitespace-nowrap ${
                              !period.until ? 'bg-[#e2f2f1]/35 font-semibold text-[#0d5c59]' : 'text-[#17365d]'
                            }`}
                          >
                            {row
                              ? `${formatShortWon(BigInt(row.threshold))} / ${formatShortWon(BigInt(row.limit))}`
                              : '—'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs leading-5 text-[#4b6086]">
              {[priorNote, housingRows[0]?.law ? `근거: ${housingRows[0].law}` : ''].filter(Boolean).join(' · ')}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h5 className="text-[14px] font-bold text-[#0d5c59]">상가 보호 기준</h5>
              <span className="text-xs text-[#4b6086]">
                {commercialRows[0]?.since} 시행 · 환산보증금 = 보증금 + 월 차임 × {String(monthlyRentMultiplier)}
              </span>
            </div>
            <div className="overflow-x-auto rounded-[4px] border border-[#dce2e8]">
              <table className="w-full min-w-[580px] text-left text-[13px] tabular-nums" aria-label="상가 보호 기준">
                <thead className="bg-[#f4f6f8] text-[#17365d]">
                  <tr>
                    <th className="w-[46%] px-3 py-2 font-semibold">권역 (해당 지역)</th>
                    <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">환산보증금 적용 상한</th>
                    <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">소액 상한</th>
                    <th className="px-3 py-2 text-right font-semibold whitespace-nowrap text-[#0d5c59]">최우선변제 한도</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e7edf2]">
                  {commercialRows.map((row) => (
                    <tr key={entryId(row)}>
                      <th scope="row" className="px-3 py-2 align-top">
                        <span className="font-semibold text-[#17365d]">제{row.key}지역</span>
                        <span className="mt-0.5 block text-xs font-normal leading-4 text-[#4b6086]">
                          {regionNamesFor('commercial', row.key)}
                        </span>
                      </th>
                      <td className="px-3 py-2 text-right align-middle whitespace-nowrap">
                        {row.scope ? formatShortWon(BigInt(row.scope)) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right align-middle whitespace-nowrap">
                        {formatShortWon(BigInt(row.threshold))}
                      </td>
                      <td className="px-3 py-2 text-right align-middle whitespace-nowrap font-semibold text-[#0d5c59]">
                        {formatShortWon(BigInt(row.limit))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {commercialRows[0]?.law && (
              <p className="text-xs leading-5 text-[#4b6086]">근거: {commercialRows[0].law}</p>
            )}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <div className="space-y-1 rounded-[4px] border border-[#dce2e8] bg-[#f8fafc] px-3.5 py-2.5 text-xs leading-5 text-[#4b6086]">
              <p className="font-semibold text-[#17365d]">당해세 → 주택보증금 대신 변제 특례</p>
              <p>
                주택 임차인의 확정일자(또는 주거용 전세권 설정등기일)보다 법정기일이 늦은 당해세 배당액에 한해, 미변제 보증금 한도 내에서 임차인이 대신 변제받습니다.
              </p>
              <p className="tabular-nums text-[#17365d]">
                적용 기준 (매각허가결정일): 국세 <strong className="text-[#0d5c59]">{substitutionFrom.nationalTax}</strong> 이후 · 지방세{' '}
                <strong className="text-[#0d5c59]">{substitutionFrom.localTax}</strong> 이후
              </p>
            </div>
            <div className="space-y-1 rounded-[4px] border border-[#dce2e8] bg-[#f8fafc] px-3.5 py-2.5 text-xs leading-5 text-[#4b6086]">
              <p className="font-semibold text-[#17365d]">세목 선택 안내</p>
              <p>
                당해세 후보 — 국세: {taxGroups.nationalTax.candidates.join('·')} / 지방세:{' '}
                {taxGroups.localTax.candidates.join('·')}
              </p>
              <p>
                목록에 없는 세부 세목(등록면허세·지방소비세 등)은 해당 일반 세목(일반 국세·일반 지방세)을 선택해 입력하세요.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              aria-expanded={showRevisions}
              onClick={() => setShowRevisions((v) => !v)}
              className="rounded-[4px] border border-[#dce2e8] bg-white px-3 py-1.5 text-xs font-semibold text-[#137975] hover:bg-[#f1f9f8]"
            >
              {showRevisions ? '시행일별 세부 개정 이력 접기 ▴' : '시행일별 세부 개정 이력 보기 ▾'}
            </button>
            {showRevisions && (
              <div className="space-y-2">
                <p className="text-xs text-[#4b6086]">
                  금액은 소액 상한 / 최우선변제 한도 / 상가 적용 상한 순입니다. 최초 수록일 이전 기준은 별도 확인이 필요합니다.
                </p>
                {revisionDates.map((date) => {
                  const items = datedEntries.filter((e) => e.since === date);
                  const categoryTitles = [...new Set(items.map((e) => categories[e.kind]))];
                  const subLabels = Object.entries(substitutionFrom)
                    .filter(([, from]) => from === date)
                    .map(
                      ([k]) =>
                        `${k === 'nationalTax' ? '국세' : '지방세'} 당해세 → 주택보증금 대신 변제 특례 적용 시작 (매각허가결정일 기준)`,
                    );
                  const header = [date, ...categoryTitles, ...subLabels].filter(Boolean).join(' · ');
                  return (
                    <div key={date} className="rounded-[4px] border border-[#dce2e8] bg-[#f8fafc] px-3 py-2 text-xs leading-5">
                      <p className="font-semibold text-[#17365d]">{header}</p>
                      {items.map((e) => {
                        const before = baseline.entries.find(
                          (r) => r.kind === e.kind && r.key === e.key && active(r, previousDay(date)),
                        );
                        return (
                          <p key={entryId(e)} className="mt-1 text-[#4b6086] tabular-nums">
                            {categories[e.kind]} · {keyLabel(e)} · {before ? `${revisionValue(before)} → ` : '최초 수록 · '}
                            {revisionValue(e)}
                          </p>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
