export type MemberRole = 'husband' | 'wife';
export type TransactionType = 'income' | 'expense' | 'transfer' | 'adjustment';

export interface Family {
  id: string;
  name: string;
  invite_code: string;
  monthly_savings_goal?: number;
  created_by?: string;
}

export interface FamilyMember {
  id: string;
  family_id: string;
  user_id: string;
  member_role: MemberRole;
  joined_at: string;
}

export interface Category {
  id: string;
  family_id: string;
  name: string;
  type: 'income' | 'expense' | 'transfer';
  icon: string;
  color: string;
  is_default: boolean;
  learned_keywords: string[];
}

export interface Transaction {
  id: string;
  family_id: string;
  user_id: string;
  recipient_user_id?: string | null;
  category_id: string;
  type: TransactionType;
  description: string;
  /** BIGINT integer VNĐ — never use floating point */
  amount: number;
  occurred_at: string;
  status: 'confirmed' | 'pending' | 'deleted';
  source_text?: string | null;
  client_request_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TransactionHistory {
  id: string;
  transaction_id: string;
  family_id: string;
  changed_by: string;
  action: 'create' | 'update' | 'delete';
  old_values?: Record<string, any> | null;
  new_values?: Record<string, any> | null;
  changed_at: string;
}

export interface Budget {
  id: string;
  family_id: string;
  category_id: string;
  budget_year: number;
  budget_month: number;
  limit_amount: number;
  created_at?: string;
}

export interface RecurringTransaction {
  id: string;
  family_id: string;
  user_id: string;
  category_id: string;
  type: 'income' | 'expense' | 'transfer';
  description: string;
  amount: number;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  day_of_month?: number | null;
  is_active: boolean;
  next_run_date: string;
  created_at?: string;
}
