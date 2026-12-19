import type { Creditor, RepaymentPlan } from '@/app/case-input/types';
import type { CreditorTotal, RepaymentScheduleRow } from './repayment-plan-service';

export type CalculationCreditor = Pick<Creditor, 'id' | 'number' | 'name' | 'principal'> & Partial<Creditor>;
export type CalculationPlan = Partial<RepaymentPlan>;

function amount(value: unknown): number {
  const number = Number(value ?? 0);
  if (!Number.isSafeInteger(number) || number < 0) throw new Error('금액은 0 이상의 안전한 정수여야 합니다.');
  return number;
}

// 월단위 라이프니츠 수치표 (누적 계수, Index: 월 0~70)
export const LEIBNIZ_CUMULATIVE = [
  0,
  0.99585062, 1.98756908, 2.97517253, 3.95867804, 4.93810261,
  5.91346318, 6.88477661, 7.85205970, 8.81532916, 9.77460165,
  10.72989376, 11.68122200, 12.62860283, 13.57205261, 14.51158766,
  15.44722422, 16.37897848, 17.30686654, 18.23090443, 19.15110815,
  20.06749359, 20.98007661, 21.88887297, 22.79389839, 23.69516853,
  24.59269895, 25.48650517, 26.37660266, 27.26300680, 28.14573291,
  29.02479626, 29.90021205, 30.77199540, 31.64016139, 32.50472504,
  33.36570128, 34.22310501, 35.07695105, 35.92725416, 36.77402904,
  37.61729033, 38.45705261, 39.29333040, 40.12613816, 40.95549028,
  41.78140111, 42.60388492, 43.42295594, 44.23862832, 45.05091617,
  45.85983353, 46.66539439, 47.46761267, 48.26650224, 49.06207692,
  49.85435046, 50.64333656, 51.42904885, 52.21150093, 52.99070632,
  53.76667850, 54.53943087, 55.30897680, 56.07532959, 56.83850250,
  57.59850871, 58.35536137, 59.10907357, 59.85965832, 60.60712862,
];

export function getCumulativeLeibniz(month: number): number {
  if (month <= 0) return 0;
  if (month < LEIBNIZ_CUMULATIVE.length) {
    return LEIBNIZ_CUMULATIVE[month];
  }
  const r = 0.05 / 12;
  const val = (1 - Math.pow(1 + r, -month)) / r;
  return Math.round(val * 100000000) / 100000000;
}

export function calculatePresentValue(
  schedule: RepaymentScheduleRow[],
  hasSeizedReserves: boolean,
): {
  savingPeriodMonths: number;
  inputPeriodMonths: number;
  savingAmountA: number;
  inputAmountB: number;
  presentValue: number;
} {
  const repaymentCount = schedule.length;
  const savingPeriodMonths = hasSeizedReserves ? Math.min(1, repaymentCount) : Math.min(3, repaymentCount);
  const savingAmountA = schedule.slice(0, savingPeriodMonths).reduce((sum, row) => sum + row.total, 0);
  const inputPeriodMonths = repaymentCount - savingPeriodMonths;
  const inputAmountB = Math.floor(
    schedule
      .slice(savingPeriodMonths)
      .reduce((sum, row) => sum + row.total * (getCumulativeLeibniz(row.round) - getCumulativeLeibniz(row.round - 1)), 0),
  );
  return {
    savingPeriodMonths,
    inputPeriodMonths,
    savingAmountA,
    inputAmountB,
    presentValue: savingAmountA + inputAmountB,
  };
}

export function creditorBaseDebt(c: CalculationCreditor): number {
  if (c.isSecured) {
    if (!c.securedData) throw new Error('별제권부 채권의 상세 정보가 필요합니다.');
    return amount(c.securedData.unrepayableAmount);
  }
  if (c.isPreferential) return amount(amount(c.principal) + amount(c.interest));
  return amount(c.principal);
}

export function getRepaymentCount(plan: CalculationPlan): number {
  const months = plan.repaymentPeriod?.months ?? 36;
  if (!Number.isInteger(months) || months < 1 || months > 120) {
    throw new Error('변제기간은 1~120개월이어야 합니다.');
  }
  if (plan.repaymentCount && plan.repaymentCount !== months) {
    throw new Error('변제 횟수와 변제기간이 일치해야 합니다.');
  }
  return months;
}

export function flattenCreditors(input: CalculationCreditor[]): CalculationCreditor[] {
  return input.flatMap(c => {
    const subs = c.subrogatedList?.length ? c.subrogatedList :
      (c.isSubrogated && c.subrogationData ? [c.subrogationData] : []);
    return [c, ...subs.map(sub => ({ ...sub, isSecured: false, isPreferential: false }))];
  });
}

/** Allocate once per round, preserving original debt ratios and limiting every payment to the balance. */
export function calculateSchedule(
  creditors: CalculationCreditor[], budgets: number[]
): { schedule: RepaymentScheduleRow[]; creditorTotals: CreditorTotal[] } {
  const balances = new Map<string, number>();
  const totals = new Map<string, CreditorTotal>();
  for (const c of creditors) {
    if (!c.id || balances.has(c.id)) throw new Error('채권자 ID는 중복될 수 없습니다.');
    const debt = creditorBaseDebt(c);
    balances.set(c.id, debt);
    totals.set(c.id, { creditorId: c.id, creditorNumber: c.number, creditorName: c.name,
      totalDebt: debt, totalPayment: 0, repaymentRate: 0 });
  }
  if (!Number.isSafeInteger([...balances.values()].reduce((a, b) => a + b, 0))) {
    throw new Error('총 채권액이 계산 가능한 범위를 초과했습니다.');
  }
  function distribute(group: CalculationCreditor[], budget: number, payments: Record<string, number>): number {
    let remaining = Math.min(budget, group.reduce((sum, c) => sum + balances.get(c.id)!, 0));
    const initial = remaining;
    while (remaining > 0) {
      const active = group.filter(c => balances.get(c.id)! > 0);
      if (!active.length) break;
      const weight = active.reduce((sum, c) => sum + totals.get(c.id)!.totalDebt, 0);
      const pool = remaining;
      let allocated = 0;
      for (const c of active) {
        const share = Math.min(balances.get(c.id)!, Number(BigInt(pool) * BigInt(totals.get(c.id)!.totalDebt) / BigInt(weight)));
        balances.set(c.id, balances.get(c.id)! - share);
        payments[c.id] = (payments[c.id] || 0) + share;
        allocated += share;
      }
      remaining -= allocated;
      // Resolve integer remainders in a stable order, giving the last creditor first priority.
      for (const c of [...active].reverse()) {
        if (remaining <= 0) break;
        if (balances.get(c.id)! > 0) {
          balances.set(c.id, balances.get(c.id)! - 1);
          payments[c.id] = (payments[c.id] || 0) + 1;
          remaining--;
        }
      }
    }
    return initial;
  }
  const schedule = budgets.map((value, index) => {
    const budget = amount(value);
    const payments: Record<string, number> = Object.create(null);
    const priorityPaid = distribute(creditors.filter(c => c.isPreferential), budget, payments);
    distribute(creditors.filter(c => !c.isPreferential), budget - priorityPaid, payments);
    for (const [id, payment] of Object.entries(payments)) totals.get(id)!.totalPayment += payment;
    return { round: index + 1, payments, total: Object.values(payments).reduce((a, b) => a + b, 0) };
  });
  for (const total of totals.values()) {
    total.repaymentRate = total.totalDebt ? total.totalPayment / total.totalDebt * 100 : 0;
  }
  return { schedule, creditorTotals: [...totals.values()] };
}

export function calculateRepayment(creditors: CalculationCreditor[], plan: CalculationPlan) {
  const count = getRepaymentCount(plan);
  const monthly = amount(plan.monthlyActualAvailableIncome);
  const total = amount(monthly * count);
  const seized = plan.seizedReservesStatus === 'yes' ? amount(plan.seizedReservesAmount) : 0;
  if (seized > total || (seized > 0 && count === 1 && seized !== total)) {
    throw new Error('압류적립금과 변제기간이 총 변제재원에 맞지 않습니다.');
  }
  const budgets = seized > 0 ? [seized, ...Array.from({ length: count - 1 }, (_, i) => {
    const rest = total - seized;
    // Integer distribution preserves the exact total instead of rounding every month upward.
    return Math.floor(rest / (count - 1)) + (i < rest % (count - 1) ? 1 : 0);
  })] : Array(count).fill(monthly);
  return calculateSchedule(flattenCreditors(creditors), budgets);
}
