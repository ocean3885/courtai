import { useMemo } from 'react';
import { formatWon } from '@/lib/auction-distribution';
import { lessonNumber, lessonOrder, exampleNames, type Example } from '@/lib/auction/rules';
import { practice } from '@/lib/auction/examples';
import { reviewDistribution, type AuctionReview } from '@/lib/auction/review';
import { prepareCaseForReview } from '@/lib/auction/prepare';

type Lesson = { question: string; basis: string; calculation: string; outcome: string };

const lessons: Record<Exclude<Example, 5>, Lesson> & { 5: Pick<Lesson, "question" | "outcome"> } = {
  101: {
    question: '두 은행 중 어디가 먼저 배당받을까요?',
    basis: '신한은행의 근저당권 설정일은 2021년 1월 5일로 우리은행보다 1년 빠릅니다.',
    calculation: '1억원에서 신한은행 채권 7,000만원을 먼저 빼면 3,000만원이 남습니다.',
    outcome: '우리은행은 채권 5,000만원 중 3,000만원을 받고 2,000만원은 배당받지 못합니다.',
  },
  102: {
    question: '동순위 채권자는 똑같은 금액을 받을까요?',
    basis: '두 일반채권은 순위가 같아 채권액에 비례해 나눕니다. 갑 6,000만원과 을 4,000만원의 비율은 3 대 2입니다.',
    calculation: '재원 6,000만원을 5등분하면 한 몫은 1,200만원입니다.',
    outcome: '갑은 세 몫인 3,600만원, 을은 두 몫인 2,400만원을 받습니다.',
  },
  103: {
    question: '대출 잔액보다 채권최고액이 작으면 얼마까지 받을까요?',
    basis: '근저당권으로 우선변제받을 수 있는 범위는 채권최고액까지입니다. 이 사례에서 초과분은 별도 채권으로 참가하지 않았습니다.',
    calculation: '대출 잔액 1억 3,000만원 중 최고액 1억 2,000만원까지만 신한은행에 배당합니다.',
    outcome: '재원 1억 5,000만원에서 배당액을 빼면 잉여금은 3,000만원입니다.',
  },
  104: {
    question: '매각대금 중 얼마가 잉여금으로 남을까요?',
    basis: '잉여금은 배당재원에서 채권자에게 배당한 금액을 빼고 남은 돈입니다. 이 사례의 배당재원은 매각대금에서 집행비용을 먼저 뺀 금액입니다.',
    calculation: '매각대금 1억원 − 집행비용 200만원 = 배당재원 9,800만원',
    outcome: '신한은행에 7,000만원을 배당한 뒤 2,800만원이 남습니다.',
  },
  105: {
    question: '임차인과 은행 중 누구의 권리가 앞설까요?',
    basis: '임차인이 대항요건과 확정일자를 모두 갖춘 시점은 2022년 3월 2일입니다. 은행의 근저당권은 그 뒤인 2023년 1월 5일에 설정됐습니다.',
    calculation: '재원 2억원에서 임차보증금 1억 6,000만원을 먼저 배당합니다.',
    outcome: '은행은 채권 8,000만원 중 남은 4,000만원을 받습니다.',
  },
  1: {
    question: '다섯 채권자 가운데 가압류권자에게 얼마가 남을까요?',
    basis: '이 부동산에 부과된 재산세가 먼저입니다. 근저당권은 소득세 법정기일과 건강보험료 납부기한보다 앞서고, 소득세는 건강보험료보다 우선합니다.',
    calculation: '1억원에서 재산세 300만원과 은행 채권 7,000만원을 빼면 2,700만원입니다. 소득세 500만원과 건강보험료 200만원을 더 뺍니다.',
    outcome: '국민카드의 가압류 몫은 2,000만원입니다. 파주시가 배당요구 종기 후 교부청구한 추가 재산세는 이 배당에서 제외됩니다.',
  },
  3: {
    question: '소액임차인과 국세에 배당한 뒤, 은행과 선행 가압류권자는 남은 돈을 어떻게 나눌까요?',
    basis: '이 사례의 최우선변제 한도는 실제 배당할 금액 5,000만원의 절반입니다. 국세 법정기일과 근저당권 설정일이 같아 국세가 앞서고, 은행은 선행 가압류에 우선할 수 없습니다.',
    calculation: '임차인에게 2,500만원, 세무서에 500만원을 배당합니다. 남은 2,000만원을 은행과 가압류 채권액 비율인 2 대 1로 나눕니다.',
    outcome: '원 단위로 나누면 신한은행은 13,333,333원, 서울보증보험은 6,666,667원입니다.',
  },
  108: {
    question: '두 임차인의 최우선변제액 합계가 전체 한도를 넘으면 어떻게 나눌까요?',
    basis: '두 임차인의 보증금은 각각 3,000만원입니다. 두 사람에게 적용할 전체 한도는 실제 배당할 금액 8,000만원의 절반인 4,000만원입니다.',
    calculation: '보호 대상 금액이 같아 4,000만원을 절반씩 나눕니다.',
    outcome: '임차인 갑과 을은 각각 2,000만원을 받고, 은행은 나머지 4,000만원을 받습니다.',
  },
  109: {
    question: '환산보증금이 1억원이면 1억원을 배당받을까요?',
    basis: '환산보증금은 상가임대차 보호 범위를 판단할 때 씁니다. 이 사례에서는 상가 임차인의 우선변제권이 은행보다 앞섭니다.',
    calculation: '보증금 5,000만원 + 월세 50만원 × 100 = 환산보증금 1억원',
    outcome: '재원 8,000만원에서 실제 보증금 5,000만원을 임차인에게 배당하고 은행에 3,000만원을 배당합니다.',
  },
  110: {
    question: '선순위 전세권자가 배당요구를 하면 어떻게 될까요?',
    basis: '전세권자가 종기 안에 배당을 요구해 매각으로 전세권이 소멸합니다. 전세권 설정일은 2021년 1월 5일로 은행보다 1년 빠릅니다.',
    calculation: '재원 9,000만원에서 전세금 5,000만원을 먼저 배당합니다.',
    outcome: '은행은 채권 6,000만원 중 남은 4,000만원을 받습니다.',
  },
  111: {
    question: '같은 근로자의 임금을 왜 두 번에 나눠 배당할까요?',
    basis: '최우선변제 대상 임금과 퇴직급여는 근저당권에 앞섭니다. 나머지 일반 임금은 이 사례에서 은행 다음 순위입니다.',
    calculation: '5,000만원에서 최우선 임금 600만원과 퇴직급여 300만원을 지급하고 은행에 4,000만원을 배당하면 100만원이 남습니다.',
    outcome: '근로자는 일반 임금 600만원 중 100만원을 추가로 받아 총 1,000만원을 받습니다.',
  },
  112: {
    question: '배당액이 2,000만원인데 왜 1,000만원만 바로 지급될까요?',
    basis: '가압류권자는 배당에 참가하지만 이 사례에서는 지급에 필요한 증빙이 없어 그 몫을 공탁합니다.',
    calculation: '재원 2,000만원으로 일반채권과 가압류채권에 각각 1,000만원씩 전액 배당합니다.',
    outcome: '채권자 갑에게 즉시 지급할 금액은 1,000만원이고 가압류권자 몫 1,000만원은 공탁금입니다.',
  },
  2: {
    question: '먼저 압류한 세무서가 은행 몫도 가져갈까요?',
    basis: '법정기일과 담보권 설정일을 비교하면 지방세, 은행, 국세 순입니다. 국세가 지방세보다 먼저 압류했으므로 두 세금 사이에서만 부족액을 조정합니다.',
    calculation: '2,000만원을 지방세 300만원, 은행 1,300만원, 국세 400만원으로 배정합니다. 국세 청구액 500만원에 부족한 100만원을 지방세 몫에서 옮깁니다.',
    outcome: '국세 500만원, 지방세 200만원, 은행 1,300만원입니다. 후순위 가압류에 남는 금액은 없습니다.',
  },
  6: {
    question: '국세는 선행 가압류권자의 몫에서 얼마까지 받을 수 있을까요?',
    basis: '은행은 선행 가압류보다 앞설 수 없지만 국세보다 앞섭니다. 국세는 가압류에 우선합니다.',
    calculation: '재원 1,500만원을 채권액의 75%씩 나누면 가압류 375만원, 은행 900만원, 국세 225만원입니다. 은행은 국세 몫 225만원을, 국세는 처음 부족한 75만원을 가압류 몫에서 가져옵니다.',
    outcome: '가압류는 375만원 − 75만원 = 300만원입니다. 은행은 1,125만원, 국세는 75만원입니다.',
  },
  '6b': {
    question: '선행·후행 가압류가 함께 있으면 국세 부족액을 누가 부담할까요?',
    basis: '은행은 후행 가압류에만 우선합니다. 국세는 두 가압류 모두에 우선합니다.',
    calculation: '최초 안분액은 선행 가압류 375만원, 은행과 국세 각 450만원, 후행 가압류 225만원입니다. 은행은 후행 몫에서 150만원을 받습니다. 국세 부족액 150만원은 두 가압류의 채권액 비율 5 대 3으로 나눠 부담합니다.',
    outcome: '은행과 국세는 각 600만원입니다. 선행 가압류는 375만원에서 93만 7,500원을 뺀 281만 2,500원, 후행은 75만원에서 56만 2,500원을 뺀 18만 7,500원입니다.',
  },
  4: {
    question: '임차인의 배당액과 실제 수령액이 왜 다를까요?',
    basis: '임차인의 확정일자가 종합부동산세 법정기일보다 빠릅니다. 이 사례에서는 당해세 대신 변제 특례가 적용됩니다.',
    calculation: '4억원을 순위에 따라 조정하면 은행 3억 8,800만원, 임차인 800만원, 당해세 400만원입니다. 당해세 몫 400만원을 임차인에게 지급합니다.',
    outcome: '임차인은 800만원 + 400만원 = 1,200만원을 받습니다. 세무서의 직접 수령액은 0원입니다.',
  },
  5: {
    question: '건강보험공단이 은행보다 앞서는데 왜 50만원만 받을까요?',
    outcome: '공단은 은행 몫에서 50만원을 받지만, 처음 배정된 150만원은 모두 세무서로 넘어갑니다. 공단의 최종 배당액은 50만원입니다.',
  },
  7: {
    question: '소유자가 바뀌기 전에 설정된 담보권과 임금은 어떻게 배당할까요?',
    basis: '은행은 소유권 이전 전에 근저당권을 설정해 새 소유자의 임금채권보다 앞섭니다. 임금은 당해세에, 당해세는 은행에 우선합니다. 근로복지공단이 임금을 대신 지급해 근로자의 권리를 행사합니다.',
    calculation: '1,200만원을 은행 800만원, 당해세 160만원, 임금 240만원으로 안분합니다. 은행은 임금 몫에서 200만원, 당해세는 은행 몫에서 40만원, 임금은 당해세 몫에서 60만원을 받습니다.',
    outcome: '은행은 960만원, 당해세는 140만원입니다. 근로복지공단은 240만원 − 200만원 + 60만원 = 100만원을 받습니다.',
  },
  119: {
    question: '증액한 보증금도 처음 계약한 날의 순위를 유지할까요?',
    basis: '기존 보증금의 우선변제 기준일은 2022년 3월 2일입니다. 증액분의 확정일자는 2024년 1월 5일로 은행의 근저당권 설정일보다 1년 늦습니다.',
    calculation: '2억 3,000만원에서 기존 보증금 1억 6,000만원을 먼저 배당하면 7,000만원이 남습니다.',
    outcome: '은행 채권 8,000만원도 전액 충당되지 않아 후순위 증액분 3,000만원의 배당액은 0원입니다.',
  },
  120: {
    question: '두 근저당권을 같은 날 설정했다면 무엇을 확인해야 할까요?',
    basis: '두 근저당권의 설정등기일이 같으면 등기 접수번호로 선후를 확인합니다. 이 연습 입력에서는 접수번호를 비워 두었으므로 배당표 생성을 보류합니다.',
    calculation: '등기 접수번호를 신한은행 101, 우리은행 102로 입력해 보세요. 이 조건에서는 번호가 빠른 신한은행이 앞섭니다.',
    outcome: '접수번호를 위와 같이 입력하면 1억원 중 신한은행에 7,000만원, 우리은행에 나머지 3,000만원이 배당됩니다.',
  },
  121: {
    question: '담보가등기권자는 언제 은행보다 먼저 배당받을까요?',
    basis: '채권을 담보하기 위한 가등기이고 기한 내 채권신고를 마쳤습니다. 가등기일은 2021년 6월 1일로 은행의 근저당권 설정일인 2022년 3월 1일보다 빠릅니다.',
    calculation: '재원 1억원에서 담보가등기 채권 6,000만원을 먼저 배당합니다.',
    outcome: '은행은 채권 7,000만원 중 남은 4,000만원을 받습니다.',
  },
  122: {
    question: '배당요구를 하지 않은 임차인이 어떻게 배당받을까요?',
    basis: '첫 경매개시결정등기 전에 임차권등기명령에 따른 등기를 마쳤고 매각으로 소멸하므로 당연배당에 참가합니다. 등기까지 대항요건을 유지해 기존 순위가 보전됩니다.',
    calculation: '보증금 8,000만원 중 4,800만원을 최우선으로 배당합니다. 남은 3,200만원도 확정일자에 따른 순위가 은행보다 앞섭니다.',
    outcome: '임차인은 보증금 8,000만원 전액을 받고, 은행은 1억원에서 남은 2,000만원을 받습니다.',
  },
  123: {
    question: '보증기관이 대출 일부를 갚았다면 누구에게 먼저 지급할까요?',
    basis: '보증기관이 채무 일부를 대신 갚아 그 범위에서 은행의 권리를 행사하는 일부대위 사례입니다. 별도 우선 약정이 없어 국민은행에 남은 채권부터 충당합니다.',
    calculation: '원채권 1억원에서 보증기관이 갚은 4,000만원을 빼면 은행의 잔존 채권은 6,000만원입니다.',
    outcome: '근저당권의 배당액은 8,000만원입니다. 실제로는 국민은행에 6,000만원을 먼저 지급하고, 보증기관이 나머지 2,000만원을 받습니다.',
  },
  124: {
    question: '일반 저당권에서 등기되지 않은 약정이자는 배당받을 수 있을까요?',
    basis: '일반 저당권(자동차·건설기계 저당 포함)은 등기(등록)된 원금과 등기된 이자·위약금만 우선변제 대상입니다. 이 사례는 원금 1,000만원만 등록되고 약정이자 200만원은 미등기 상태입니다.',
    calculation: '신고액은 원금 1,300만원 + 이자 200만원이지만 우선변제 한도는 등기 원금 1,000만원입니다. 재원 1,500만원에서 1,000만원을 빼면 500만원이 남습니다.',
    outcome: '저당권자는 1,000만원(100%), 후순위 국민건강보험공단은 남은 500만원(62.5%)을 받으며 공과금 세부 내역은 보충 명세 별지에 출력됩니다.',
  },
  125: {
    question: '잉여금에 채권가압류 통지가 접수되면 배당표에 어떻게 남길까요?',
    basis: '가압류 대상은 소유자의 잉여금 반환청구권입니다. 이 예시에서는 잉여금 액수와 기존 채권의 배당순위를 유지하고, 실제 지급 전에 공탁 여부를 검토할 수 있도록 통지 내용을 각주에 기록합니다.',
    calculation: '9,000만원에서 근저당권 7,000만원과 신청채권자 1,000만원을 배당하면 소유자 잉여금은 1,000만원입니다.',
    outcome: '채무자겸소유자 잉여금 1,000만원은 그대로 계산되고, 서민금융진흥원 가압류 통지 메모는 배당표 초안과 보충 명세 별지·HWPX에 함께 출력됩니다.',
  },
  126: {
    question: '남은 잉여금을 한정상속인 2명에게 지분대로 나눌 수 있을까요?',
    basis: '단독 소유 재단의 채권자 배당을 마친 뒤 남은 잉여금은 지분 합계가 1(100%)인 복수 귀속자에게 원 단위로 분배할 수 있습니다.',
    calculation: '7,000만원에서 당해세 500만원과 근저당권 1,500만원을 빼면 잉여금은 5,000만원입니다. 이를 3/5과 2/5로 나눕니다.',
    outcome: '3순위 동순위로 한정상속인 갑 3,000만원(잔여 2,000만원), 한정상속인 을 2,000만원(잔여 0원)이 개별 열로 배당되며 미리보기·HWPX는 2쪽으로 자동 분할됩니다.',
  },
  127: {
    question: '같은 은행의 근저당권 4건은 배당표에 몇 개의 열로 표시될까요?',
    basis: '동일 채권자의 복수 근저당이라도 설정등기일·접수번호가 다르고 피담보원금이 중복되지 않으면 채권 식별번호 없이도 개별 등기 열로 배당합니다.',
    calculation: '2020.05.04. 제101호 9,000만원, 제102호 8,000만원을 전액 배당하면 8,000만원이 남아 2021.03.10. 등기에 8,000만원을 배당합니다.',
    outcome: '신한은행은 3개 등기 열에서 총 2억 5,000만원을 수령하고, 재원이 소진된 4번 등기(0원)는 배당표 본표와 HWPX에서 자동 제외됩니다.',
  },
  128: {
    question: '2025타경616의 근저당 4건과 당해세를 물건별로 어떻게 배당할까요?',
    basis: '법원 배당계획안 사례 10입니다. 근저당 4건은 같은 농협의 별도 계약입니다. 각 근저당을 해당 목록에 연결하고, 당해세 한 건은 네 목록에 연결합니다.',
    calculation: '각 물건의 매각대금과 이자에서 집행비용을 뺀 배당 가능액의 비율로 당해세 6,576,100원을 나눕니다. 각 재원에서 당해세 부담액을 공제한 뒤 해당 근저당에 배당합니다. 목록 3의 집행비용은 확인값이며, 목록 1·2·4의 집행비용은 역산한 가정값입니다. 절차 일자와 경매신청 범위도 시험 입력입니다.',
    outcome: '목록 1~4의 근저당 배당액은 각각 121,476,658원, 139,547,071원, 79,490,066원, 66,543,546원입니다. 목록 3의 당해세 부담액은 1,284,179원입니다.',
  },
  129: {
    question: '청산을 위한 형식적 경매에서 특정 목록에만 가압류가 걸려 있으면 배당금과 잉여금은 어떻게 나뉠까요?',
    basis: '목록 1에만 등기된 가압류는 목록 1의 배당재원에서만 배당받고, 지급 증빙(집행권원 등)이 확인되지 않아 공탁 대상으로 처리합니다. 참가 채권이 없는 그 밖의 목록 재원은 청산을 위한 형식적 경매의 지정 귀속자(신청인)에게 잉여금으로 배정합니다.',
    calculation: '목록 1은 매각대금 6,478,168원 + 매각대금이자 11,506원 − 집행비용 1,919,578원 = 배당 가능액 4,570,096원입니다. 당해세 20,210원을 먼저 배당하고 남은 4,549,886원을 가압류권자(청구액 27,669,386원, 배당비율 16.44%)에 배당합니다. 그 밖의 목록 6,767,832원은 참가 채권이 없어 전액 신청인 잉여금이 됩니다.',
    outcome: '목록 1에서 파주시에 20,210원을 지급하고 저축은행 몫 4,549,886원은 공탁합니다. 그 밖의 목록 6,767,832원은 별도 배당표에서 신청인 갑에게 1순위 잉여금(100%)으로 표시됩니다.',
  },
};

export function LessonList({ active, busy, open }: { active?: Example; busy: boolean; open: (id: Example) => void }) {
  const sections: [string, string, number, number][] = [
    ['기초', '배당 원리', 0, 5],
    ['실무', '권리별 배당', 5, 13],
    ['심화', '경합과 조정', 13, 23],
    ['확장', '최근 추가 사례', 23, lessonOrder.length],
  ];
  return (
    <div className="space-y-5 overflow-y-auto p-4 text-sm text-[#17365d]">
      <p>사례를 선택하면 연습 자료와 배당 결과가 열립니다. 입력값을 바꾸면 배당표에 반영됩니다.</p>
      {sections.map(([level, subtitle, start, end]) => (
        <section key={level}>
          <h4 className="mb-2 font-bold text-[#0d5c59]">{level} · {subtitle}</h4>
          <div className="grid gap-2 sm:grid-cols-2">
            {lessonOrder.slice(start, end).map(id => {
              const data = practice(id);
              const claimCount = data.creditors.reduce((sum, c) => sum + c.claims.length, 0);
              return (
                <button key={id} type="button" disabled={busy} aria-pressed={active === id} onClick={() => open(id)}
                  className="rounded border border-[#dce2e8] p-3 text-left hover:border-teal-600 aria-pressed:bg-teal-50">
                  <strong>{lessonNumber(id)} · {exampleNames[id]}</strong>
                  <span className="my-1 block break-keep text-[13px]">{lessons[id].question}</span>
                  <span className="text-xs text-[#4b6086]">
                    매각대금 {formatWon(BigInt(data.salePrice))} · 채권자 {data.creditors.length}명
                    {claimCount > data.creditors.length ? ` · 권리 ${claimCount}건` : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function CircularDistributionLesson({ draft }: { draft: NonNullable<AuctionReview['draft']> }) {
  const { rows, movements = [] } = draft;
  const amount = (value: bigint) => (value / 10000n).toLocaleString('ko-KR');
  return (
    <div className="space-y-3 break-keep">
      <div>
        <h4 className="font-bold">① 누구와 비교하느냐에 따라 순위가 달라집니다</h4>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>공단이 은행보다 앞섭니다.</strong> 건강보험료 납부기한(2020.10.05)이 근저당권 설정일(2020.12.05)보다 빠릅니다.</li>
          <li><strong>은행이 세무서보다 앞섭니다.</strong> 근저당권 설정일이 소득세 법정기일(2024.11.05)보다 빠릅니다. 이 비교에는 압류일을 쓰지 않습니다.</li>
          <li><strong>세무서가 공단보다 앞섭니다.</strong> 소득세는 국세이므로 건강보험료보다 우선합니다.</li>
        </ul>
      </div>
      <div>
        <h4 className="font-bold">② 채권액의 75%씩 먼저 나눕니다</h4>
        <p>세 채권자의 우선관계가 순환하므로 먼저 채권액에 비례해 나눕니다. 배당재원 1,500만원은 총채권액 2,000만원의 75%입니다. 이를 안분배당이라고 합니다.</p>
      </div>
      <div>
        <h4 className="font-bold">③ 처음 부족했던 금액만큼 후순위 몫에서 받습니다</h4>
        <p>이 조정을 흡수배당이라고 합니다. 공단은 채권 200만원 중 150만원을 배정받아 처음 부족한 금액이 50만원입니다. 세무서가 공단 몫 150만원을 흡수해도 공단이 은행 몫에서 받을 수 있는 한도는 50만원으로 유지됩니다.</p>
        <p className="mt-2 text-xs text-[#4b6086]">최초 안분액 ＋ 받은 금액 − 내준 금액 ＝ 최종 배당액 (단위 만원)</p>
        <ul className="mt-1 grid gap-2 lg:grid-cols-3">
          {rows.map((row, i) => {
            const received = movements.find(m => m.toRow === i);
            const given = movements.find(m => m.fromRow === i);
            if (!received || !given || row.initial === undefined) return null;
            return (
              <li key={row.claimKey} className="rounded border border-[#d6e6e5] bg-white p-2">
                <strong>{row.name}</strong> · 채권 {amount(row.claim)}만원
                <div className="text-xs leading-5">{rows[received.fromRow].name}에서 +{amount(received.amount)}<br />{rows[given.toRow].name}에 −{amount(given.amount)}</div>
                <div className="font-bold tabular-nums text-teal-800">{amount(row.initial)} + {amount(received.amount)} − {amount(given.amount)} = {amount(row.paid)}</div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

export function LessonReview({ id }: { id: Example }) {
  const circularDraft = useMemo(() => id === 5
    ? reviewDistribution(prepareCaseForReview(practice(id))).draft
    : undefined, [id]);
  const lesson = lessons[id];
  return (
    <section className="auction-no-print space-y-3 rounded border border-[#b9d9d7] bg-[#f1f9f8] p-4 text-sm leading-6 text-[#17365d]">
      <header>
        <p className="text-xs font-bold text-teal-800">원본 해설 {lessonNumber(id)} · {exampleNames[id]}</p>
        <h3 className="mt-1 break-keep text-base font-bold">{lesson.question}</h3>
      </header>
      {'basis' in lesson ? (
        <dl className="grid gap-x-4 gap-y-1 break-keep sm:grid-cols-[auto_1fr] sm:gap-y-2">
          <dt className="font-bold">판단 근거</dt>
          <dd>{lesson.basis}</dd>
          <dt className="mt-2 font-bold sm:mt-0">{id === 120 ? '입력 방법' : '계산 과정'}</dt>
          <dd>{lesson.calculation}</dd>
        </dl>
      ) : circularDraft && <CircularDistributionLesson draft={circularDraft} />}
      <p className="break-keep border-t border-[#b9d9d7] pt-2">
        <strong className="mr-2 text-teal-800">{id === 120 ? '입력 예시 결과' : '배당 결과'}</strong>
        {lesson.outcome}
      </p>
      {[121,122,123].includes(Number(id)) && <p className="text-xs text-[#4b6086]">
        연습용 가정 · {id === 123 ? '국민은행' : '신한은행'}이 2024-10-04에 해당 근저당권으로 원금 전액을 청구해 경매를 신청했습니다.
      </p>}
    </section>
  );
}
