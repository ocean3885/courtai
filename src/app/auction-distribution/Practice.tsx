import { useMemo } from 'react';
import { formatWon } from '@/lib/auction-distribution';
import { lessonNumber, lessonOrder, exampleNames, type Example } from '@/lib/auction/rules';
import { practice } from '@/lib/auction/examples';
import { reviewDistribution, type AuctionReview } from '@/lib/auction/review';
import { prepareCaseForReview } from '@/lib/auction/prepare';

const lessons: Record<Example, [string, string]> = {
  101: ['먼저 등기한 은행이 얼마를 받을까요?', '1억원에서 선순위 신한은행에 7,000만원을 먼저 배당합니다. 우리은행은 채권 5,000만원 중 남은 3,000만원만 받습니다.'],
  102: ['같은 순위의 두 채권을 비율로 나눕니다.', '채권액 6,000만원과 4,000만원의 비율은 3 대 2입니다. 재원 6,000만원을 이 비율로 나누면 각각 3,600만원과 2,400만원입니다.'],
  103: ['대출 잔액이 채권최고액보다 크면 어떻게 될까요?', '피담보액 1억 3,000만원 중 최고액 1억 2,000만원까지만 담보권으로 배당합니다. 이 사례에서는 초과분의 별도 참가를 반영하지 않아 3,000만원이 남습니다.'],
  104: ['매각대금에서 비용과 채권을 차례로 뺍니다.', '1억원에서 집행비용 200만원을 빼면 재원은 9,800만원입니다. 담보권에 7,000만원을 배당하고 남은 2,800만원이 잉여금입니다.'],
  105: ['확정일자와 담보권 설정일을 비교합니다.', '임차인의 대항력과 확정일자 요건이 담보권 설정보다 먼저 갖춰졌습니다. 보증금 1억 6,000만원을 먼저 배당하고 은행에 4,000만원을 배당합니다.'],
  1: ['당해세부터 가압류까지 순서를 따라갑니다.', '재산세 300만원과 담보권 7,000만원을 먼저 배당합니다. 국세 500만원과 공과금 200만원을 배당하면 가압류 몫은 2,000만원입니다. 종기 후 추가 청구분은 제외됩니다.'],
  3: ['소액보증금 배당 뒤 남은 재원을 나눕니다.', '주택가액 5,000만원의 절반인 2,500만원을 임차인에게 배당합니다. 국세 500만원을 뺀 2,000만원은 담보권과 가압류에 2 대 1로 나눕니다.'],
  108: ['두 임차인의 보호액 합계가 한도를 넘습니다.', '보증금은 각 3,000만원이지만 주택가액의 절반은 4,000만원입니다. 두 임차인이 2,000만원씩 나누고 은행은 나머지 4,000만원을 받습니다.'],
  109: ['월세를 보증금으로 환산하는 이유를 확인합니다.', '보증금 5,000만원에 월세 50만원의 100배를 더한 1억원으로 적용 범위를 판단합니다. 실제 배당 대상은 보증금 5,000만원이며 은행에 3,000만원이 남습니다.'],
  110: ['매각으로 소멸하는 선순위 전세권을 살펴봅니다.', '종기 내 배당을 요구한 전세권의 설정일이 은행보다 앞섭니다. 전세금 5,000만원을 먼저 배당해 후순위 담보권에는 4,000만원이 남습니다.'],
  111: ['근로자 한 명의 채권이 두 순위로 나뉩니다.', '최우선 임금 600만원과 퇴직급여 300만원을 먼저 배당합니다. 은행에 4,000만원을 배당하고 일반 임금 600만원 중 100만원만 추가 지급합니다.'],
  112: ['배당액과 즉시 지급되는 금액을 구분합니다.', '각 채권에 1,000만원씩 배당합니다. 가압류권자는 지급 증빙이 없어 1,000만원을 공탁하므로 즉시 지급액은 일반채권자의 1,000만원뿐입니다.'],
  2: ['압류가 빠른 세무서의 부족액을 조정합니다.', '신한은행 1,300만원은 그대로 두고 먼저 압류한 세무서의 부족액 100만원을 지방세 몫에서 옮깁니다. 국세는 500만원, 지방세는 200만원입니다.'],
  6: ['선행 가압류의 몫이 보호되는 과정을 봅니다.', '선행 가압류가 안분받은 300만원은 후행 담보권이 흡수할 수 없습니다. 순위 조정 후 은행은 1,125만원, 국세는 75만원을 받습니다.'],
  '6b': ['앞뒤에 가압류가 있는 경우를 비교합니다.', '담보권과 국세에 각각 600만원이 배당됩니다. 최종 가압류 몫은 선행 281만 2,500원과 후행 18만 7,500원으로 나뉩니다.'],
  4: ['당해세 배당액이 임차인에게 넘어갑니다.', '임차인 배당액 800만원에 당해세 대신 변제 400만원을 더해 총 1,200만원을 받습니다. 세무서의 직접 수령액은 0원입니다.'],
  5: ['세 권리 사이에 우선관계가 순환합니다.', '세 권리를 먼저 안분한 뒤 각 우선관계에 따라 조정합니다. 공과금 50만원, 담보권 1,150만원, 국세 300만원으로 합계는 1,500만원입니다.'],
  7: ['소유권 이전 전후의 권리와 대위자를 확인합니다.', '소유권 이전 전에 설정된 담보권과 이후의 당해세를 비교합니다. 담보권 960만원, 당해세 140만원 외에 최우선임금 100만원은 대위자인 근로복지공단이 받습니다.'],
  119: ['증액분의 확정일자가 담보권보다 늦습니다.', '기존 보증금 1억 6,000만원을 먼저 배당하고 은행에 7,000만원을 배당합니다. 증액한 3,000만원은 새 확정일자가 늦어 배당받지 못합니다.'],
  120: ['같은 날 설정된 두 담보권의 순위를 정해 보세요.', '두 등기일이 같고 접수번호가 없어 배당표를 보류합니다. 채권별 등기 접수번호를 신한은행 101, 우리은행 102로 입력하면 각각 7,000만원과 3,000만원으로 계산됩니다.'],
  121: ['담보가등기권자도 저당권과 같은 순위로 배당합니다.', '선순위 담보가등기권자가 기한 내 채권신고를 마쳐 피담보채권액 6,000만원을 먼저 배당받고, 후순위 신한은행이 남은 4,000만원을 받습니다.'],
  122: ['매각으로 소멸하는 개시 전 임차권등기는 배당요구 없이도 참가합니다.', '기존 대항요건과 확정일자 순위를 유지한 채 개시결정 전 임차권등기명령이 경료되어 소액 4,800만원과 확정일자 잔액 3,200만원 합계 8,000만원을 먼저 배당하고, 은행에 2,000만원이 남습니다.'],
  123: ['일부대위 시 원 담보권자의 잔존 채권을 먼저 충당합니다.', '매각대금 8,000만원 중 원 담보권자 국민은행의 잔존 채권 6,000만원을 먼저 지급하고, 남은 2,000만원을 일부대위자 보증기관에 배분합니다.'],
};

export function LessonList({ active, busy, open }: { active?: Example; busy: boolean; open: (id: Example) => void }) {
  return (
    <div className="space-y-5 overflow-y-auto p-4 text-sm text-[#17365d]">
      <p>사례를 선택하면 연습 자료와 배당 결과가 열립니다. 입력값을 바꿔 원본과 비교해 보세요.</p>
      {['기초', '실무', '심화'].map((level, i) => (
        <section key={level}>
          <h4 className="mb-2 font-bold text-[#0d5c59]">{level} · {['배당 원리', '권리별 배당', '경합과 조정'][i]}</h4>
          <div className="grid gap-2 sm:grid-cols-2">
            {lessonOrder.slice([0,5,13][i], [5,13,lessonOrder.length][i]).map(id => {
              const data = practice(id);
              return (
                <button key={id} type="button" disabled={busy} aria-pressed={active === id} onClick={() => open(id)}
                  className="rounded border border-[#dce2e8] p-3 text-left hover:border-teal-600 aria-pressed:bg-teal-50">
                  <strong>{lessonNumber(id)} · {exampleNames[id]}</strong>
                  <span className="my-1 block break-keep text-[13px]">{lessons[id][0]}</span>
                  <span className="text-xs text-[#4b6086]">매각대금 {formatWon(BigInt(data.salePrice))} · 채권자 {data.creditors.length}명</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export function LessonReview({ id, result, reset, busy }: {
  id: Example; result: AuctionReview; reset: () => void; busy: boolean;
}) {
  const original = useMemo(() => reviewDistribution(prepareCaseForReview(practice(id))).draft, [id]);
  const current = result.draft;
  const names = new Set([...(original?.payouts ?? []), ...(current?.payouts ?? [])].map(p => p.name));
  const metrics = (draft: typeof original) => [
    ...Array.from(names, name => draft?.payouts?.find(p => p.name === name)?.amount ?? 0n),
    draft?.deposit ?? 0n, draft?.remainder ?? 0n,
  ];
  const before = metrics(original);
  const after = metrics(current);
  return (
    <section className="auction-no-print space-y-2 rounded border border-[#b9d9d7] bg-[#f1f9f8] p-4 text-sm leading-6 text-[#17365d]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>원본 해설 {lessonNumber(id)} · {exampleNames[id]}</strong>
        <button type="button" disabled={busy} className="rounded border border-teal-700 bg-white px-3 py-1 text-xs font-medium text-teal-800" onClick={reset}>원본 다시 불러오기</button>
      </div>
      <p className="break-keep">{lessons[id][1]}</p>
      {[121,122,123].includes(Number(id)) && <p className="text-xs text-[#4b6086]">
        연습용 가정 · {id === 123 ? '국민은행' : '신한은행'}이 2024-10-04에 해당 근저당권으로 원금 전액을 청구해 경매를 신청했습니다.
      </p>}
      <p className="text-xs text-[#4b6086]">수령인 이름별 지급액입니다. ① 사건·기준 설정이나 ② 채권자·권리 입력에서 조건을 바꾼 뒤 결과를 다시 확인하세요.</p>
      <table className="w-full table-fixed text-right text-[13px] tabular-nums">
        <thead><tr><th className="text-left">수령인·항목</th><th>원본</th><th>현재 입력</th></tr></thead>
        <tbody>{[...names, '공탁금', '잉여금'].map((name,i) => (
          <tr key={i} className="border-t border-[#d6e6e5] break-all">
            <th className="text-left font-normal">{name}</th>
            <td>{original ? formatWon(before[i]) : '보류'}</td>
            <td className={!!original !== !!current || before[i] !== after[i] ? 'font-bold text-teal-800' : ''}>
              {current ? formatWon(after[i]) : '보류'}
            </td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}
