import type { Category, Transaction, TransactionType } from '../types/database';

export interface ParsedItem {
  tempId: string;
  description: string;
  amount: number;
  type: TransactionType;
  categoryId: string;
  date: string; // YYYY-MM-DD
  needsConfirm: boolean;
  ambiguousNote: string;
  isDuplicate: boolean;
  sourceText: string;
}

const BUILTIN_KEYWORDS: Record<string, string> = {
  'ăn sáng': 'Ăn uống',
  'ăn trưa': 'Ăn uống',
  'ăn tối': 'Ăn uống',
  'ăn vặt': 'Ăn uống',
  'cà phê': 'Ăn uống',
  'cafe': 'Ăn uống',
  'trà sữa': 'Ăn uống',
  'phở': 'Ăn uống',
  'bún': 'Ăn uống',
  'cơm': 'Ăn uống',
  'lẩu': 'Ăn uống',
  'tiền nhà': 'Tiền nhà',
  'thuê nhà': 'Tiền nhà',
  'tiền điện': 'Tiền nhà',
  'tiền nước': 'Tiền nhà',
  'internet': 'Tiền nhà',
  'wifi': 'Tiền nhà',
  'đi chợ': 'Tiền ăn và thực phẩm',
  'siêu thị': 'Tiền ăn và thực phẩm',
  'thực phẩm': 'Tiền ăn và thực phẩm',
  'mua rau': 'Tiền ăn và thực phẩm',
  'mua thịt': 'Tiền ăn và thực phẩm',
  'trái cây': 'Tiền ăn và thực phẩm',
  'sữa': 'Tiền ăn và thực phẩm',
  'mua sắm': 'Mua sắm',
  'quần áo': 'Mua sắm',
  'giày dép': 'Mua sắm',
  'shopee': 'Mua sắm',
  'lazada': 'Mua sắm',
  'mỹ phẩm': 'Mua sắm',
  'mua thuốc': 'Thuốc men, y tế',
  'thuốc': 'Thuốc men, y tế',
  'khám bệnh': 'Thuốc men, y tế',
  'bệnh viện': 'Thuốc men, y tế',
  'vitamin': 'Thuốc men, y tế',
  'mừng cưới': 'Tiền phát sinh',
  'đám cưới': 'Tiền phát sinh',
  'sinh nhật': 'Tiền phát sinh',
  'sửa xe': 'Tiền phát sinh',
  'xăng': 'Đi lại',
  'đổ xăng': 'Đi lại',
  'grab': 'Đi lại',
  'taxi': 'Đi lại',
  'gửi xe': 'Đi lại',
  'xem phim': 'Giải trí',
  'netflix': 'Giải trí',
  'du lịch': 'Giải trí',
  'biếu bố mẹ': 'Gia đình',
  'gửi về quê': 'Gia đình',
  'học phí': 'Gia đình',
  'lương': 'Tiền lương',
  'thưởng': 'Tiền thưởng',
  'bán đồ cũ': 'Bán đồ cũ',
  'thanh lý': 'Bán đồ cũ',
  'chuyển cho vợ': 'Chuyển tiền nội bộ',
  'chuyển cho chồng': 'Chuyển tiền nội bộ',
  'gửi vợ': 'Chuyển tiền nội bộ',
  'gửi chồng': 'Chuyển tiền nội bộ',
};

export function parseVietnameseAmount(rawText: string) {
  const text = rawText.toLowerCase().trim();

  const trieuMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(triệu|tr|củ)(?:\s*(\d+))?/i);
  if (trieuMatch) {
    const base = parseFloat(trieuMatch[1].replace(',', '.'));
    let total = Math.round(base * 1_000_000);
    if (trieuMatch[3]) {
      const extra = trieuMatch[3];
      total += extra.length <= 3 ? parseInt(extra, 10) * 1_000 : parseInt(extra, 10);
    }
    return { amount: total, matched: trieuMatch[0], ambiguous: false };
  }

  const nghinMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(nghìn|ngàn|k|ng)\b/i);
  if (nghinMatch) {
    const base = parseFloat(nghinMatch[1].replace(',', '.'));
    return { amount: Math.round(base * 1_000), matched: nghinMatch[0], ambiguous: false };
  }

  const fullSepMatch = text.match(/\b(\d{1,3}(?:[.,]\d{3})+)(?:\s*(?:đ|đồng|vnd|vnđ))?\b/i);
  if (fullSepMatch) {
    return { amount: parseInt(fullSepMatch[1].replace(/[.,]/g, ''), 10), matched: fullSepMatch[0], ambiguous: false };
  }

  const plainVndMatch = text.match(/\b(\d{4,})\s*(?:đ|đồng|vnd|vnđ)?\b/i);
  if (plainVndMatch) {
    return { amount: parseInt(plainVndMatch[1], 10), matched: plainVndMatch[0], ambiguous: false };
  }

  const bareMatch = text.match(/\b(\d{1,3})\b/);
  if (bareMatch) {
    return { amount: parseInt(bareMatch[1], 10) * 1_000, matched: bareMatch[0], ambiguous: true };
  }

  return { amount: 0, matched: '', ambiguous: true };
}

export function extractKeyword(description: string) {
  return description
    .toLowerCase()
    .trim()
    .replace(/[.,!?;:"'()]/g, '')
    .split(/\s+/)
    .slice(0, 3)
    .join(' ');
}

export function parseChatMessage(
  input: string,
  categories: Category[],
  existingTransactions: Transaction[] = [],
  defaultDate?: string
): ParsedItem[] {
  const cleaned = input.replace(/[.!?;]+$/g, '');
  const chunks = cleaned
    .split(/(?:,(?!\d{1,2}\s*(?:triệu|tr|k|nghìn|ngàn))|\n|;|\s+và\s+)/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const today = defaultDate || new Date().toISOString().slice(0, 10);

  const findCat = (name: string) =>
    categories.find((c) => c.name.toLowerCase() === name.toLowerCase());

  return chunks.map((chunk, idx) => {
    const amt = parseVietnameseAmount(chunk);
    let desc = amt.matched ? chunk.replace(amt.matched, '').replace(/[:\-–]+$/g, '').trim() : chunk;
    desc = desc.replace(/^(hôm nay|sáng nay|trưa nay|tối nay|mới|vừa)\s+/i, '').trim() || 'Giao dịch';
    desc = desc.charAt(0).toUpperCase() + desc.slice(1);
    const lower = desc.toLowerCase();

    let matchedCat: Category | undefined;
    // 1. User-learned keywords stored in Supabase
    for (const c of categories) {
      if ((c.learned_keywords || []).some((kw) => kw && lower.includes(kw.toLowerCase()))) {
        matchedCat = c;
        break;
      }
    }
    // 2. Built-in Vietnamese keywords
    if (!matchedCat) {
      const sortedKeys = Object.keys(BUILTIN_KEYWORDS).sort((a, b) => b.length - a.length);
      for (const kw of sortedKeys) {
        if (lower.includes(kw)) {
          matchedCat = findCat(BUILTIN_KEYWORDS[kw]);
          if (matchedCat) break;
        }
      }
    }
    // 3. Fallbacks
    if (!matchedCat) {
      if (/lương|thưởng|bán |thu nhập|hoàn tiền|lãi /.test(lower)) {
        matchedCat = findCat('Thu nhập khác') || categories.find((c) => c.type === 'income');
      } else {
        matchedCat = findCat('Khác') || categories.find((c) => c.type === 'expense');
      }
    }

    const isDuplicate =
      amt.amount > 0 &&
      existingTransactions.some(
        (tx) =>
          tx.status !== 'deleted' &&
          Math.round(Number(tx.amount)) === Math.round(amt.amount) &&
          tx.description.trim().toLowerCase() === desc.trim().toLowerCase() &&
          tx.occurred_at.slice(0, 10) === today
      );

    return {
      tempId: `tmp_${Date.now()}_${idx}`,
      description: desc,
      amount: amt.amount,
      type: (matchedCat?.type || 'expense') as TransactionType,
      categoryId: matchedCat?.id || categories[0]?.id || '',
      date: today,
      needsConfirm: amt.ambiguous || amt.amount <= 0,
      ambiguousNote:
        amt.amount <= 0
          ? 'Chưa rõ số tiền — vui lòng nhập tay.'
          : amt.ambiguous
          ? 'Thiếu đơn vị — tạm hiểu theo nghìn đồng.'
          : '',
      isDuplicate,
      sourceText: chunk,
    };
  });
}

export function formatVND(amount: number) {
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(amount) || 0))} ₫`;
}

export function formatShortVND(amount: number) {
  const n = Math.round(Number(amount) || 0);
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 1).replace('.', ',')} tr`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}k`;
  return `${n} ₫`;
}
