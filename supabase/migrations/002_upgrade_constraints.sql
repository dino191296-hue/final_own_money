-- =============================================================================
-- OURMONEY — MIGRATION 002 (NÂNG CẤP RÀNG BUỘC 2 THÀNH VIÊN & MỤC TIÊU TIẾT KIỆM)
-- Chạy script này trong Supabase SQL Editor (an toàn khi chạy nhiều lần)
-- =============================================================================

-- 1. Thêm cột mục tiêu tiết kiệm hàng tháng vào bảng families
ALTER TABLE public.families
  ADD COLUMN IF NOT EXISTS monthly_savings_goal BIGINT NOT NULL DEFAULT 10000000;

-- 2. Cấp đầy đủ quyền cho vai trò authenticated (tránh lỗi 42501)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON ALL SEQUENCES TO authenticated;

-- 3. Cho phép cập nhật tên gia đình & mục tiêu tiết kiệm cho thành viên gia đình
DROP POLICY IF EXISTS "families_update_member" ON public.families;
CREATE POLICY "families_update_member" ON public.families
  FOR UPDATE TO authenticated
  USING (public.is_family_member(id))
  WITH CHECK (public.is_family_member(id));

-- 4. Ràng buộc cứng: MỖI GIA ĐÌNH TỐI ĐA 2 THÀNH VIÊN (1 CHỒNG + 1 VỢ)
CREATE OR REPLACE FUNCTION public.enforce_max_two_family_members()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_count INT;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM public.family_members
  WHERE family_id = NEW.family_id;

  IF v_count >= 2 THEN
    RAISE EXCEPTION 'Gia đình đã đủ tối đa 2 thành viên (Chồng và Vợ), không thể tham gia thêm.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.family_members
    WHERE family_id = NEW.family_id AND member_role = NEW.member_role
  ) THEN
    RAISE EXCEPTION 'Vai trò % trong gia đình này đã có người đảm nhận.', NEW.member_role;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_max_two_members ON public.family_members;
CREATE TRIGGER trg_max_two_members
  BEFORE INSERT ON public.family_members
  FOR EACH ROW EXECUTE FUNCTION public.enforce_max_two_family_members();

-- 5. Hàm kiểm tra mã mời gia đình & trả về vai trò bắt buộc còn trống
CREATE OR REPLACE FUNCTION public.get_family_join_info(p_invite_code TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_fam public.families%ROWTYPE;
  v_count INT;
  v_existing_role TEXT;
  v_required_role TEXT;
BEGIN
  SELECT * INTO v_fam
  FROM public.families
  WHERE UPPER(invite_code) = UPPER(TRIM(p_invite_code))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', FALSE, 'message', 'Không tìm thấy mã gia đình này.');
  END IF;

  SELECT COUNT(*), MIN(member_role) INTO v_count, v_existing_role
  FROM public.family_members
  WHERE family_id = v_fam.id;

  IF v_count >= 2 THEN
    RETURN jsonb_build_object(
      'found', TRUE,
      'full', TRUE,
      'family_name', v_fam.name,
      'member_count', v_count,
      'message', 'Gia đình đã đủ tối đa 2 thành viên (Chồng và Vợ), không thể tham gia thêm.'
    );
  END IF;

  IF v_existing_role = 'husband' THEN
    v_required_role := 'wife';
  ELSE
    v_required_role := 'husband';
  END IF;

  RETURN jsonb_build_object(
    'found', TRUE,
    'full', FALSE,
    'family_id', v_fam.id,
    'family_name', v_fam.name,
    'member_count', v_count,
    'existing_role', v_existing_role,
    'required_role', v_required_role
  );
END;
$$;

-- 6. Hàm tham gia gia đình tự động gán vai trò còn lại (Chồng <-> Vợ)
CREATE OR REPLACE FUNCTION public.join_family_by_code(p_invite_code TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_fam public.families%ROWTYPE;
  v_count INT;
  v_existing_role TEXT;
  v_assigned_role TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Bạn cần đăng nhập trước khi tham gia gia đình.';
  END IF;

  SELECT * INTO v_fam
  FROM public.families
  WHERE UPPER(invite_code) = UPPER(TRIM(p_invite_code))
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy gia đình với mã mời này.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.family_members
    WHERE family_id = v_fam.id AND user_id = v_uid
  ) THEN
    RETURN jsonb_build_object('family_id', v_fam.id, 'name', v_fam.name, 'invite_code', v_fam.invite_code, 'assigned_role', (SELECT member_role FROM public.family_members WHERE family_id = v_fam.id AND user_id = v_uid));
  END IF;

  SELECT COUNT(*), MIN(member_role) INTO v_count, v_existing_role
  FROM public.family_members
  WHERE family_id = v_fam.id;

  IF v_count >= 2 THEN
    RAISE EXCEPTION 'Gia đình đã đủ tối đa 2 thành viên (Chồng và Vợ), không thể tham gia thêm.';
  END IF;

  IF v_existing_role = 'husband' THEN
    v_assigned_role := 'wife';
  ELSIF v_existing_role = 'wife' THEN
    v_assigned_role := 'husband';
  ELSE
    v_assigned_role := 'wife';
  END IF;

  INSERT INTO public.family_members (family_id, user_id, member_role)
  VALUES (v_fam.id, v_uid, v_assigned_role);

  UPDATE public.users SET role_label = v_assigned_role, updated_at = NOW()
  WHERE id = v_uid;

  RETURN jsonb_build_object(
    'family_id', v_fam.id,
    'name', v_fam.name,
    'invite_code', v_fam.invite_code,
    'monthly_savings_goal', v_fam.monthly_savings_goal,
    'assigned_role', v_assigned_role
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_family_join_info(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_family_by_code(TEXT) TO authenticated;

-- 7. Cập nhật policy users đảm bảo insert/update/select hoạt động trơn tru
DROP POLICY IF EXISTS "users_insert_self" ON public.users;
CREATE POLICY "users_insert_self" ON public.users
  FOR INSERT TO authenticated WITH CHECK (id = auth.uid());

-- 8. Bật Realtime cho budgets và recurring_transactions (an toàn nếu đã bật)
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.budgets;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.recurring_transactions;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
