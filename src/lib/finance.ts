import type { Transaction } from '../types/database';

export interface PeriodSummary {
  income: number;
  expense: number;
  savings: number;
  savingsRate: number;
  transferIn: number;
  transferOut: number;
}

/**
 * Tính toán tổng hợp tài chính chính xác bằng số nguyên VNĐ.
 * Quy tắc:
 * - Bảng chung là tổng hợp từ Chồng + Vợ, không cộng trùng.
 * - Giao dịch type === 'transfer' giữa hai vợ chồng KHÔNG tính là thu/chi gia đình.
 */
export function computePeriodSummary(
  transactions: Transaction[],
  scope: 'family' | string
): PeriodSummary {
  let income = 0;
  let expense = 0;
  let transferIn = 0;
  let transferOut = 0;

  for (const tx of transactions) {
    if (tx.status === 'deleted') continue;
    const amt = Math.round(Number(tx.amount) || 0);

    if (tx.type === 'income') {
      if (scope === 'family' || tx.user_id === scope) income += amt;
    } else if (tx.type === 'expense') {
      if (scope === 'family' || tx.user_id === scope) expense += amt;
    } else if (tx.type === 'transfer' && scope !== 'family') {
      if (tx.user_id === scope) transferOut += amt;
      if (tx.recipient_user_id === scope) transferIn += amt;
    }
  }

  const savings = income - expense;
  const savingsRate = income > 0 ? Math.round((savings / income) * 1000) / 10 : 0;

  return { income, expense, savings, savingsRate, transferIn, transferOut };
}
