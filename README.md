# OurMoney v2 — Tối giản sang trọng (iOS / Apple Wallet)

## Các nâng cấp chính
- Giao diện minimalist luxury (bo góc lớn, hairline borders, `tabular-nums`, floating glass bottom nav, avatar Chồng/Vợ, skeleton shimmer, bottom-sheet modal, dark obsidian mode).
- Đầy đủ 29 tính năng đã chọn (bỏ nút ẩn/hiện tiền A-2).
- **Không cần xác thực email** (tắt `Confirm email` trên Supabase Auth).
- **Giới hạn cứng tối đa 2 thành viên / gia đình**: nếu người tạo chọn Chồng, người tham gia bằng mã mời tự động thành Vợ (và ngược lại); người thứ 3 bị chặn cả ở UI lẫn Database Trigger.
- Bộ icon PWA sắc nét (`public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`) + `manifest.json`.

## Các bước cập nhật (2 phút)
1. **Supabase SQL Editor:** Chạy file `supabase/migrations/002_upgrade_constraints.sql` để bật mục tiêu tiết kiệm, giới hạn 2 thành viên, RPC `get_family_join_info` & `join_family_by_code`, và cấp đủ quyền `GRANT`.
2. **Tắt xác thực email trên Supabase:** Vào **Authentication → Sign In / Providers → Email** → tắt công tắc **Confirm email** → **Save**.
3. **GitHub → Vercel:** Chép toàn bộ file bên trong thư mục `ourmoney-fullstack/` đè ra ngoài thư mục gốc repo GitHub của bạn rồi push — Vercel sẽ tự động build bản v2!
