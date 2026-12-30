-- =============================================================================
-- OURMONEY — POSTGRESQL / SUPABASE MIGRATION
-- Toàn bộ số tiền lưu kiểu BIGINT (VNĐ nguyên, tuyệt đối không dùng FLOAT)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. USERS (liên kết 1-1 với auth.users)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  avatar_url TEXT,
  role_label TEXT CHECK (role_label IN ('husband', 'wife')) DEFAULT 'husband',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. FAMILIES
CREATE TABLE IF NOT EXISTS public.families (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  invite_code TEXT UNIQUE NOT NULL,
  created_by UUID NOT NULL REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. FAMILY_MEMBERS (tối đa 2 thành viên chính: husband & wife)
CREATE TABLE IF NOT EXISTS public.family_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL CHECK (member_role IN ('husband', 'wife')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (family_id, user_id),
  UNIQUE (family_id, member_role)
);

-- 4. CATEGORIES (danh mục thu/chi/chuyển nội bộ + từ khóa học được)
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
  icon TEXT NOT NULL DEFAULT 'tag',
  color TEXT NOT NULL DEFAULT '#64748b',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  learned_keywords TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (family_id, name, type)
);

-- 5. TRANSACTIONS
CREATE TABLE IF NOT EXISTS public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id),
  recipient_user_id UUID REFERENCES public.users(id), -- dùng khi type = 'transfer'
  category_id UUID NOT NULL REFERENCES public.categories(id),
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer', 'adjustment')),
  description TEXT NOT NULL,
  amount BIGINT NOT NULL CHECK (amount > 0), -- VNĐ nguyên, không dùng dấu phẩy động
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL CHECK (status IN ('confirmed', 'pending', 'deleted')) DEFAULT 'confirmed',
  source_text TEXT, -- tin nhắn gốc từ khung chat
  client_request_id TEXT, -- chống nhập trùng khi mất mạng/retry
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT transfer_requires_recipient CHECK (
    (type <> 'transfer') OR (recipient_user_id IS NOT NULL AND recipient_user_id <> user_id)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_idempotency
  ON public.transactions(family_id, client_request_id)
  WHERE client_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tx_family_occurred ON public.transactions(family_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_tx_user_occurred ON public.transactions(user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_tx_category ON public.transactions(category_id);

-- 6. TRANSACTION_HISTORY (nhật ký chỉnh sửa / xóa)
CREATE TABLE IF NOT EXISTS public.transaction_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  changed_by UUID NOT NULL REFERENCES public.users(id),
  action TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete')),
  old_values JSONB,
  new_values JSONB,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tx_history_family ON public.transaction_history(family_id, changed_at DESC);

-- 7. MONTHLY_REPORTS (bảng tổng kết cuối tháng)
CREATE TABLE IF NOT EXISTS public.monthly_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  report_year INT NOT NULL,
  report_month INT NOT NULL CHECK (report_month BETWEEN 1 AND 12),
  husband_income BIGINT NOT NULL DEFAULT 0,
  husband_expense BIGINT NOT NULL DEFAULT 0,
  wife_income BIGINT NOT NULL DEFAULT 0,
  wife_expense BIGINT NOT NULL DEFAULT 0,
  total_income BIGINT NOT NULL DEFAULT 0,
  total_expense BIGINT NOT NULL DEFAULT 0,
  total_savings BIGINT NOT NULL DEFAULT 0,
  savings_rate_bps INT NOT NULL DEFAULT 0, -- basis points (vd: 4250 = 42.50%)
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (family_id, report_year, report_month)
);

-- 8. BUDGETS (ngân sách theo danh mục/tháng)
CREATE TABLE IF NOT EXISTS public.budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  budget_year INT NOT NULL,
  budget_month INT NOT NULL CHECK (budget_month BETWEEN 1 AND 12),
  limit_amount BIGINT NOT NULL CHECK (limit_amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (family_id, category_id, budget_year, budget_month)
);

-- 9. RECURRING_TRANSACTIONS (thu chi định kỳ)
CREATE TABLE IF NOT EXISTS public.recurring_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id),
  category_id UUID NOT NULL REFERENCES public.categories(id),
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
  description TEXT NOT NULL,
  amount BIGINT NOT NULL CHECK (amount > 0),
  frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
  day_of_month INT CHECK (day_of_month BETWEEN 1 AND 31),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  next_run_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- HELPER FUNCTION & RLS POLICIES
-- =============================================================================
CREATE OR REPLACE FUNCTION public.is_family_member(target_family_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.family_members fm
    WHERE fm.family_id = target_family_id AND fm.user_id = auth.uid()
  );
$$;

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_transactions ENABLE ROW LEVEL SECURITY;

-- Users: đọc chính mình & thành viên cùng gia đình
CREATE POLICY "users_select_family" ON public.users
  FOR SELECT USING (
    id = auth.uid() OR EXISTS (
      SELECT 1 FROM public.family_members fm1
      JOIN public.family_members fm2 ON fm1.family_id = fm2.family_id
      WHERE fm1.user_id = auth.uid() AND fm2.user_id = users.id
    )
  );
CREATE POLICY "users_update_self" ON public.users
  FOR UPDATE USING (id = auth.uid());

-- Families
CREATE POLICY "families_select_member" ON public.families
  FOR SELECT USING (public.is_family_member(id) OR created_by = auth.uid());
CREATE POLICY "families_insert_auth" ON public.families
  FOR INSERT WITH CHECK (created_by = auth.uid());

-- Family Members
CREATE POLICY "fm_select_member" ON public.family_members
  FOR SELECT USING (public.is_family_member(family_id) OR user_id = auth.uid());
CREATE POLICY "fm_insert_self" ON public.family_members
  FOR INSERT WITH CHECK (user_id = auth.uid());

-- Categories
CREATE POLICY "categories_rw_member" ON public.categories
  FOR ALL USING (public.is_family_member(family_id))
  WITH CHECK (public.is_family_member(family_id));

-- Transactions (chỉ thành viên gia đình mới được xem/sửa/xóa)
CREATE POLICY "transactions_rw_member" ON public.transactions
  FOR ALL USING (public.is_family_member(family_id))
  WITH CHECK (public.is_family_member(family_id));

-- History
CREATE POLICY "history_select_member" ON public.transaction_history
  FOR SELECT USING (public.is_family_member(family_id));

-- Monthly Reports / Budgets / Recurring
CREATE POLICY "reports_rw_member" ON public.monthly_reports
  FOR ALL USING (public.is_family_member(family_id))
  WITH CHECK (public.is_family_member(family_id));
CREATE POLICY "budgets_rw_member" ON public.budgets
  FOR ALL USING (public.is_family_member(family_id))
  WITH CHECK (public.is_family_member(family_id));
CREATE POLICY "recurring_rw_member" ON public.recurring_transactions
  FOR ALL USING (public.is_family_member(family_id))
  WITH CHECK (public.is_family_member(family_id));

-- =============================================================================
-- TRIGGERS: UPDATED_AT & AUDIT LOG
-- =============================================================================
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_tx_updated BEFORE UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE OR REPLACE FUNCTION public.log_transaction_change()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF (TG_OP = 'INSERT') THEN
    INSERT INTO public.transaction_history(transaction_id, family_id, changed_by, action, new_values)
    VALUES (NEW.id, NEW.family_id, COALESCE(auth.uid(), NEW.user_id), 'create', to_jsonb(NEW));
    RETURN NEW;
  ELSIF (TG_OP = 'UPDATE') THEN
    INSERT INTO public.transaction_history(transaction_id, family_id, changed_by, action, old_values, new_values)
    VALUES (NEW.id, NEW.family_id, COALESCE(auth.uid(), NEW.user_id), 'update', to_jsonb(OLD), to_jsonb(NEW));
    RETURN NEW;
  ELSIF (TG_OP = 'DELETE') THEN
    INSERT INTO public.transaction_history(transaction_id, family_id, changed_by, action, old_values)
    VALUES (OLD.id, OLD.family_id, COALESCE(auth.uid(), OLD.user_id), 'delete', to_jsonb(OLD));
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_tx_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.log_transaction_change();

-- =============================================================================
-- SEED 10 NHÓM CHI TIÊU + NHÓM THU NHẬP MẶC ĐỊNH
-- =============================================================================
CREATE OR REPLACE FUNCTION public.seed_default_categories(p_family_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  INSERT INTO public.categories (family_id, name, type, icon, color, is_default) VALUES
    (p_family_id, 'Ăn uống', 'expense', 'utensils', '#f97316', TRUE),
    (p_family_id, 'Tiền nhà', 'expense', 'home', '#6366f1', TRUE),
    (p_family_id, 'Tiền ăn và thực phẩm', 'expense', 'shopping-basket', '#10b981', TRUE),
    (p_family_id, 'Mua sắm', 'expense', 'shopping-bag', '#ec4899', TRUE),
    (p_family_id, 'Thuốc men, y tế', 'expense', 'pill', '#ef4444', TRUE),
    (p_family_id, 'Tiền phát sinh', 'expense', 'sparkles', '#eab308', TRUE),
    (p_family_id, 'Đi lại', 'expense', 'car', '#0ea5e9', TRUE),
    (p_family_id, 'Giải trí', 'expense', 'film', '#a855f7', TRUE),
    (p_family_id, 'Gia đình', 'expense', 'heart', '#f43f5e', TRUE),
    (p_family_id, 'Khác', 'expense', 'more-horizontal', '#64748b', TRUE),
    (p_family_id, 'Tiền lương', 'income', 'briefcase', '#059669', TRUE),
    (p_family_id, 'Tiền thưởng', 'income', 'award', '#0d9488', TRUE),
    (p_family_id, 'Bán đồ cũ', 'income', 'tag', '#0284c7', TRUE),
    (p_family_id, 'Thu nhập khác', 'income', 'plus-circle', '#4f46e5', TRUE),
    (p_family_id, 'Chuyển tiền nội bộ', 'transfer', 'arrow-left-right', '#64748b', TRUE)
  ON CONFLICT (family_id, name, type) DO NOTHING;
END;
$$;

-- Enable Supabase Realtime cho đồng bộ 2 điện thoại tức thì
ALTER PUBLICATION supabase_realtime ADD TABLE public.transactions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.categories;
ALTER PUBLICATION supabase_realtime ADD TABLE public.budgets;
