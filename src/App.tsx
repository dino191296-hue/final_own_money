import React, { useEffect, useMemo, useState } from 'react';
import {
  Wallet, PieChart, ListFilter, MessageSquarePlus, BarChart3, Settings,
  ChevronLeft, ChevronRight, Moon, Sun, Send, Trash2, Plus, LogOut, Copy,
  Pencil, Search, X, ArrowUpRight, ArrowDownRight, AlertTriangle, Download,
  History, Repeat, Target, CheckCircle2, Wifi, WifiOff, UserPlus, Sparkles
} from 'lucide-react';
import { isSupabaseConfigured, supabase, subscribeFamilyChanges } from './lib/supabase';
import { computePeriodSummary } from './lib/finance';
import { extractKeyword, formatShortVND, formatVND, parseChatMessage, type ParsedItem } from './lib/parser';
import { CategoryIcon, CATEGORY_COLOR_SWATCHES } from './lib/icons';
import {
  CategoryExpenseDonut,
  DonutCard,
  SavingsLineChart,
  SixMonthBarChart,
} from './components/Charts';
import type {
  Budget,
  Category,
  Family,
  MemberRole,
  RecurringTransaction,
  Transaction,
  TransactionHistory,
  TransactionType,
} from './types/database';

type NavTab = 'home' | 'transactions' | 'chat' | 'reports' | 'settings';
type Scope = 'family' | 'husband' | 'wife';

interface MemberProfile {
  user_id: string;
  member_role: MemberRole;
  full_name: string;
  email: string;
}

interface ChatBubble {
  id: string;
  role: 'user' | 'assistant';
  senderName?: string;
  senderRole?: MemberRole;
  text: string;
  time: string;
}

interface JoinPreview {
  found: boolean;
  full?: boolean;
  family_id?: string;
  family_name?: string;
  member_count?: number;
  existing_role?: MemberRole;
  required_role?: MemberRole;
  message?: string;
}

function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'OM-';
  for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function formatDateLabel(dateKey: string) {
  const today = new Date();
  const todayKey = today.toISOString().slice(0, 10);
  const yest = new Date(today);
  yest.setDate(yest.getDate() - 1);
  const yestKey = yest.toISOString().slice(0, 10);
  if (dateKey === todayKey) return 'Hôm nay';
  if (dateKey === yestKey) return 'Hôm qua';
  const [y, m, d] = dateKey.split('-');
  return `${d}/${m}/${y}`;
}

function initialsOf(name: string, fallback: string) {
  const clean = (name || '').trim();
  if (!clean) return fallback;
  const parts = clean.split(/\s+/);
  return parts[parts.length - 1].charAt(0).toUpperCase();
}

export default function App() {
  const now = new Date();
  const [dark, setDark] = useState(false);
  const [nav, setNav] = useState<NavTab>('home');
  const [scope, setScope] = useState<Scope>('family');
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' | 'warn' } | null>(null);

  // Network & Realtime status
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'connecting' | 'offline'>('connecting');

  // Auth & Onboarding state
  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [sessionUser, setSessionUser] = useState<any>(null);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [roleChoice, setRoleChoice] = useState<MemberRole>('husband');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [family, setFamily] = useState<Family | null>(null);
  const [members, setMembers] = useState<MemberProfile[]>([]);
  const [myRole, setMyRole] = useState<MemberRole>('husband');
  const [famNameInput, setFamNameInput] = useState('Gia đình nhỏ');
  const [inviteInput, setInviteInput] = useState('');
  const [joinPreview, setJoinPreview] = useState<JoinPreview | null>(null);
  const [onboardingError, setOnboardingError] = useState('');
  const [onboardingBusy, setOnboardingBusy] = useState(false);

  // Core data state
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [recurrings, setRecurrings] = useState<RecurringTransaction[]>([]);

  // Filters
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | TransactionType>('all');
  const [filterCat, setFilterCat] = useState('all');

  // Chat state
  const [chatText, setChatText] = useState('');
  const [chatLog, setChatLog] = useState<ChatBubble[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Chào hai vợ chồng! Nhắn tự nhiên bằng tiếng Việt để tách và phân loại giao dịch tự động. Ví dụ: "Ăn sáng 40k, cà phê 30k, mừng cưới 500 nghìn, mua thuốc 120k."',
      time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [pending, setPending] = useState<ParsedItem[]>([]);

  // Modals
  const [editingTx, setEditingTx] = useState<Partial<Transaction> | null>(null);
  const [txHistory, setTxHistory] = useState<TransactionHistory[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [editingCat, setEditingCat] = useState<Partial<Category> | null>(null);
  const [editingBudget, setEditingBudget] = useState<{ category_id: string; limit_amount: string } | null>(null);
  const [editingRec, setEditingRec] = useState<Partial<RecurringTransaction> | null>(null);

  // Settings edit inputs
  const [editMyName, setEditMyName] = useState('');
  const [editFamName, setEditFamName] = useState('');
  const [editSavingsGoal, setEditSavingsGoal] = useState('10000000');

  const notify = (msg: string, type: 'ok' | 'err' | 'warn' = 'ok') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 2800);
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Auth listener
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthLoading(false);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSessionUser(data.session?.user ?? null);
      setAuthLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_ev, session) => {
      setSessionUser(session?.user ?? null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  const loadFamilyData = async (famId: string) => {
    setDataLoading(true);
    try {
      const [catRes, txRes, memRes, budRes, recRes] = await Promise.all([
        supabase.from('categories').select('*').eq('family_id', famId).order('name'),
        supabase.from('transactions').select('*').eq('family_id', famId).neq('status', 'deleted').order('occurred_at', { ascending: false }),
        supabase.from('family_members').select('user_id, member_role, users(full_name, email)').eq('family_id', famId),
        supabase.from('budgets').select('*').eq('family_id', famId),
        supabase.from('recurring_transactions').select('*').eq('family_id', famId).order('created_at', { ascending: false }),
      ]);
      if (catRes.data) setCategories(catRes.data as Category[]);
      if (txRes.data) setTransactions(txRes.data as Transaction[]);
      if (budRes.data) setBudgets(budRes.data as Budget[]);
      if (recRes.data) setRecurrings(recRes.data as RecurringTransaction[]);
      if (memRes.data) {
        const mapped = memRes.data.map((m: any) => ({
          user_id: m.user_id,
          member_role: m.member_role as MemberRole,
          full_name: m.users?.full_name || (m.member_role === 'husband' ? 'Chồng' : 'Vợ'),
          email: m.users?.email || '',
        }));
        setMembers(mapped);
        const mine = mapped.find((m) => m.user_id === sessionUser?.id);
        if (mine) {
          setMyRole(mine.member_role);
          setEditMyName(mine.full_name);
        }
      }
      setSyncStatus(isOnline ? 'synced' : 'offline');
    } finally {
      setDataLoading(false);
    }
  };

  useEffect(() => {
    if (!sessionUser || !isSupabaseConfigured) {
      setFamily(null);
      return;
    }
    (async () => {
      const { data: fm } = await supabase
        .from('family_members')
        .select('family_id, member_role, families(id, name, invite_code, monthly_savings_goal)')
        .eq('user_id', sessionUser.id)
        .limit(1)
        .maybeSingle();

      if (fm && (fm as any).families) {
        const fam = (fm as any).families as Family;
        setFamily(fam);
        setEditFamName(fam.name);
        setEditSavingsGoal(String(fam.monthly_savings_goal || 10000000));
        setMyRole((fm as any).member_role);
        await loadFamilyData(fam.id);
      } else {
        setFamily(null);
      }
    })();
  }, [sessionUser]);

  useEffect(() => {
    if (!family?.id) return;
    return subscribeFamilyChanges(
      family.id,
      () => loadFamilyData(family.id),
      (status) => {
        if (!isOnline) setSyncStatus('offline');
        else if (status === 'SUBSCRIBED') setSyncStatus('synced');
        else setSyncStatus('connecting');
      }
    );
  }, [family?.id, isOnline]);

  // Derived profiles & stats
  const husbandMem = members.find((m) => m.member_role === 'husband');
  const wifeMem = members.find((m) => m.member_role === 'wife');
  const husbandId = husbandMem?.user_id || '';
  const wifeId = wifeMem?.user_id || '';
  const myName = members.find((m) => m.user_id === sessionUser?.id)?.full_name || (myRole === 'husband' ? 'Chồng' : 'Vợ');

  const getCat = (id: string) => categories.find((c) => c.id === id);
  const getMemberById = (uid: string) => members.find((m) => m.user_id === uid);

  const monthTxs = useMemo(
    () =>
      transactions.filter((t) => {
        const d = new Date(t.occurred_at);
        return d.getMonth() + 1 === month && d.getFullYear() === year;
      }),
    [transactions, month, year]
  );

  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonthTxs = useMemo(
    () =>
      transactions.filter((t) => {
        const d = new Date(t.occurred_at);
        return d.getMonth() + 1 === prevMonth && d.getFullYear() === prevYear;
      }),
    [transactions, prevMonth, prevYear]
  );

  const famSum = useMemo(() => computePeriodSummary(monthTxs, 'family'), [monthTxs]);
  const prevFamSum = useMemo(() => computePeriodSummary(prevMonthTxs, 'family'), [prevMonthTxs]);
  const husSum = useMemo(() => computePeriodSummary(monthTxs, husbandId || '__none__'), [monthTxs, husbandId]);
  const wifeSum = useMemo(() => computePeriodSummary(monthTxs, wifeId || '__none__'), [monthTxs, wifeId]);

  const cumulativeSavings = useMemo(() => {
    let total = 0;
    for (const tx of transactions) {
      if (tx.status === 'deleted') continue;
      const d = new Date(tx.occurred_at);
      if (d.getFullYear() < year || (d.getFullYear() === year && d.getMonth() + 1 <= month)) {
        const amt = Math.round(Number(tx.amount) || 0);
        if (tx.type === 'income') total += amt;
        else if (tx.type === 'expense') total -= amt;
      }
    }
    return total;
  }, [transactions, month, year]);

  const expenseBreakdown = useMemo(() => {
    const map = new Map<string, { category: Category; total: number; count: number }>();
    for (const tx of monthTxs) {
      if (tx.type !== 'expense') continue;
      const cat = getCat(tx.category_id);
      if (!cat) continue;
      const prev = map.get(cat.id) || { category: cat, total: 0, count: 0 };
      prev.total += Math.round(Number(tx.amount) || 0);
      prev.count += 1;
      map.set(cat.id, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [monthTxs, categories]);

  const sixMonthSeries = useMemo(() => {
    const labels: string[] = [];
    const income: number[] = [];
    const expense: number[] = [];
    const savings: number[] = [];
    for (let i = 5; i >= 0; i--) {
      let m = month - i;
      let y = year;
      while (m <= 0) { m += 12; y -= 1; }
      labels.push(`T${m}/${String(y).slice(2)}`);
      const list = transactions.filter((t) => {
        const d = new Date(t.occurred_at);
        return d.getMonth() + 1 === m && d.getFullYear() === y;
      });
      const s = computePeriodSummary(list, 'family');
      income.push(s.income);
      expense.push(s.expense);
      savings.push(s.savings);
    }
    return { labels, income, expense, savings };
  }, [transactions, month, year]);

  // Auth submit (no email verification prompt!)
  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      if (authMode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName.trim() || email.split('@')[0], role_label: roleChoice } },
        });
        if (error) throw error;
        if (data.session?.user) {
          await supabase.from('users').upsert(
            {
              id: data.session.user.id,
              email,
              full_name: fullName.trim() || email.split('@')[0],
              role_label: roleChoice,
            },
            { onConflict: 'id' }
          );
          notify('Tạo tài khoản thành công!');
        } else {
          // If Confirm Email toggle is still ON in Supabase dashboard, try signing in directly
          const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
          if (signInErr) {
            setAuthError('Tài khoản đã được tạo nhưng Supabase đang bật "Confirm email". Hãy tắt mục Confirm email trong Authentication → Sign In / Providers → Email để đăng nhập ngay không cần xác thực.');
          }
        }
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Không thể đăng nhập. Vui lòng kiểm tra lại email/mật khẩu.');
    } finally {
      setAuthBusy(false);
    }
  };

  const ensureUserProfile = async (role: MemberRole) => {
    if (!sessionUser) return;
    await supabase.from('users').upsert(
      {
        id: sessionUser.id,
        email: sessionUser.email,
        full_name: sessionUser.user_metadata?.full_name || sessionUser.email?.split('@')[0] || 'Thành viên',
        role_label: role,
      },
      { onConflict: 'id' }
    );
  };

  const handleCheckInviteCode = async () => {
    const code = inviteInput.trim().toUpperCase();
    if (!code) return;
    setOnboardingError('');
    setOnboardingBusy(true);
    try {
      const { data, error } = await supabase.rpc('get_family_join_info', { p_invite_code: code });
      if (!error && data) {
        setJoinPreview(data as JoinPreview);
        if ((data as JoinPreview).required_role) {
          setRoleChoice((data as JoinPreview).required_role!);
        }
      } else {
        // Fallback if migration 002 not run yet
        const { data: fam } = await supabase.from('families').select('*').eq('invite_code', code).maybeSingle();
        if (!fam) {
          setJoinPreview({ found: false, message: `Không tìm thấy gia đình có mã "${code}".` });
          return;
        }
        const { data: fms } = await supabase.from('family_members').select('member_role').eq('family_id', fam.id);
        const count = fms?.length || 0;
        if (count >= 2) {
          setJoinPreview({ found: true, full: true, family_name: fam.name, member_count: count, message: 'Gia đình đã đủ tối đa 2 thành viên (Chồng & Vợ).' });
          return;
        }
        const existingRole = (fms?.[0]?.member_role as MemberRole) || 'husband';
        const reqRole: MemberRole = existingRole === 'husband' ? 'wife' : 'husband';
        setRoleChoice(reqRole);
        setJoinPreview({ found: true, full: false, family_id: fam.id, family_name: fam.name, member_count: count, existing_role: existingRole, required_role: reqRole });
      }
    } finally {
      setOnboardingBusy(false);
    }
  };

  const handleCreateFamily = async () => {
    if (!sessionUser || onboardingBusy) return;
    setOnboardingError('');
    setOnboardingBusy(true);
    try {
      await ensureUserProfile(roleChoice);
      const code = generateInviteCode();
      const { data: fam, error } = await supabase
        .from('families')
        .insert({ name: famNameInput.trim() || 'Gia đình nhỏ', invite_code: code, created_by: sessionUser.id })
        .select()
        .single();
      if (error || !fam) {
        setOnboardingError('Lỗi tạo gia đình: ' + (error?.message || 'Không rõ nguyên nhân'));
        return;
      }
      const { error: fmErr } = await supabase.from('family_members').insert({
        family_id: fam.id,
        user_id: sessionUser.id,
        member_role: roleChoice,
      });
      if (fmErr) {
        setOnboardingError('Lỗi thêm thành viên: ' + fmErr.message);
        return;
      }
      await supabase.rpc('seed_default_categories', { p_family_id: fam.id });
      setFamily(fam as Family);
      setEditFamName(fam.name);
      await loadFamilyData(fam.id);
      notify(`Đã tạo gia đình! Mã mời: ${code}`);
    } catch (err: any) {
      setOnboardingError(err?.message || 'Có lỗi xảy ra.');
    } finally {
      setOnboardingBusy(false);
    }
  };

  const handleJoinFamily = async () => {
    const code = inviteInput.trim().toUpperCase();
    if (!code || !sessionUser || onboardingBusy) return;
    setOnboardingError('');
    setOnboardingBusy(true);
    try {
      // Use atomic SECURITY DEFINER RPC (strict 2-member cap + auto-opposite role)
      const { data: rpcData, error: rpcErr } = await supabase.rpc('join_family_by_code', { p_invite_code: code });
      if (!rpcErr && rpcData) {
        const fam: Family = {
          id: rpcData.family_id,
          name: rpcData.name,
          invite_code: rpcData.invite_code,
          monthly_savings_goal: rpcData.monthly_savings_goal || 10000000,
        };
        setMyRole(rpcData.assigned_role);
        setFamily(fam);
        setEditFamName(fam.name);
        await loadFamilyData(fam.id);
        notify(`Đã tham gia với vai trò ${rpcData.assigned_role === 'husband' ? 'Chồng' : 'Vợ'}!`);
        return;
      }
      if (rpcErr && rpcErr.message && !rpcErr.message.includes('Could not find the function')) {
        setOnboardingError(rpcErr.message);
        return;
      }
      // Fallback if migration 002 not applied yet
      const { data: fam } = await supabase.from('families').select('*').eq('invite_code', code).maybeSingle();
      if (!fam) { setOnboardingError(`Không tìm thấy gia đình có mã "${code}".`); return; }
      const { data: existing } = await supabase.from('family_members').select('member_role').eq('family_id', fam.id);
      if ((existing?.length || 0) >= 2) {
        setOnboardingError('Gia đình đã đủ tối đa 2 thành viên (Chồng & Vợ), không thể tham gia thêm.');
        return;
      }
      const existingRole = existing?.[0]?.member_role as MemberRole | undefined;
      const assignedRole: MemberRole = existingRole === 'husband' ? 'wife' : existingRole === 'wife' ? 'husband' : roleChoice;
      await ensureUserProfile(assignedRole);
      const { error: fmErr } = await supabase.from('family_members').insert({
        family_id: fam.id,
        user_id: sessionUser.id,
        member_role: assignedRole,
      });
      if (fmErr) { setOnboardingError(fmErr.message); return; }
      setMyRole(assignedRole);
      setFamily(fam as Family);
      await loadFamilyData(fam.id);
      notify(`Đã tham gia với vai trò ${assignedRole === 'husband' ? 'Chồng' : 'Vợ'}!`);
    } catch (err: any) {
      setOnboardingError(err?.message || 'Không thể tham gia gia đình.');
    } finally {
      setOnboardingBusy(false);
    }
  };

  // Learn keyword into Supabase categories.learned_keywords
  const persistLearnedKeyword = async (description: string, categoryId: string) => {
    const kw = extractKeyword(description);
    if (!kw || kw.length < 2) return;
    const cat = getCat(categoryId);
    if (!cat) return;
    const current = cat.learned_keywords || [];
    if (current.includes(kw)) return;
    const next = [...current, kw].slice(-40);
    await supabase.from('categories').update({ learned_keywords: next }).eq('id', categoryId);
    setCategories((prev) => prev.map((c) => (c.id === categoryId ? { ...c, learned_keywords: next } : c)));
  };

  const handleSavePending = async () => {
    if (!family || !sessionUser) return;
    if (pending.some((p) => !p.amount || p.amount <= 0)) {
      return notify('Có khoản chưa có số tiền hợp lệ (> 0 ₫).', 'warn');
    }
    const rows = pending.map((p, idx) => ({
      family_id: family.id,
      user_id: sessionUser.id,
      recipient_user_id: p.type === 'transfer' ? (myRole === 'husband' ? wifeId : husbandId) || null : null,
      category_id: p.categoryId,
      type: p.type,
      description: p.description.trim() || 'Giao dịch',
      amount: Math.round(Number(p.amount)),
      occurred_at: `${p.date}T${new Date().toTimeString().slice(0, 8)}`,
      status: 'confirmed',
      source_text: p.sourceText,
      client_request_id: `${Date.now()}_${idx}_${sessionUser.id.slice(0, 6)}`,
    }));

    const { error } = await supabase.from('transactions').insert(rows);
    if (error) return notify('Lỗi lưu dữ liệu: ' + error.message, 'err');

    // Persist learned keywords for both devices
    await Promise.all(pending.map((p) => persistLearnedKeyword(p.description, p.categoryId)));

    setChatLog((prev) => [
      ...prev,
      {
        id: `ok_${Date.now()}`,
        role: 'assistant',
        text: `Đã lưu ${rows.length} giao dịch và đồng bộ tức thì tới gia đình.`,
        time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
    setPending([]);
    await loadFamilyData(family.id);
    notify(`Đã lưu ${rows.length} giao dịch!`);
  };

  const openTransactionDetail = async (tx: Transaction) => {
    setEditingTx(tx);
    setTxHistory([]);
    setHistoryLoading(true);
    const { data } = await supabase
      .from('transaction_history')
      .select('*')
      .eq('transaction_id', tx.id)
      .order('changed_at', { ascending: false })
      .limit(10);
    if (data) setTxHistory(data as TransactionHistory[]);
    setHistoryLoading(false);
  };

  const handleSaveModalTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx || !family || !sessionUser) return;
    const amt = Math.round(Number(editingTx.amount) || 0);
    if (amt <= 0) return notify('Số tiền phải lớn hơn 0.', 'warn');

    const payload = {
      family_id: family.id,
      user_id: editingTx.user_id || sessionUser.id,
      recipient_user_id: editingTx.type === 'transfer' ? (myRole === 'husband' ? wifeId : husbandId) || null : null,
      category_id: editingTx.category_id || categories[0]?.id,
      type: editingTx.type || 'expense',
      description: (editingTx.description || '').trim(),
      amount: amt,
      occurred_at: editingTx.occurred_at
        ? editingTx.occurred_at.length === 10
          ? `${editingTx.occurred_at}T12:00:00`
          : editingTx.occurred_at
        : new Date().toISOString(),
      status: 'confirmed',
    };

    const res = editingTx.id
      ? await supabase.from('transactions').update(payload).eq('id', editingTx.id)
      : await supabase.from('transactions').insert(payload);

    if (res.error) return notify(res.error.message, 'err');
    await persistLearnedKeyword(payload.description, payload.category_id!);
    setEditingTx(null);
    await loadFamilyData(family.id);
    notify('Đã lưu giao dịch!');
  };

  const handleDeleteTx = async (id: string) => {
    const { error } = await supabase.from('transactions').delete().eq('id', id);
    if (error) return notify(error.message, 'err');
    setEditingTx(null);
    if (family) await loadFamilyData(family.id);
    notify('Đã xóa giao dịch.');
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCat || !family || !editingCat.name?.trim()) return;
    const payload = {
      family_id: family.id,
      name: editingCat.name.trim(),
      type: editingCat.type || 'expense',
      color: editingCat.color || '#0ea5e9',
      icon: editingCat.icon || 'tag',
    };
    const res = editingCat.id
      ? await supabase.from('categories').update({ name: payload.name, color: payload.color }).eq('id', editingCat.id)
      : await supabase.from('categories').insert(payload);
    if (res.error) return notify(res.error.message, 'err');
    setEditingCat(null);
    await loadFamilyData(family.id);
    notify(editingCat.id ? 'Đã cập nhật nhóm!' : 'Đã thêm nhóm mới!');
  };

  const handleDeleteCategory = async (cat: Category) => {
    if (cat.name === 'Khác') return notify('Không thể xóa nhóm mặc định "Khác".', 'warn');
    const fallback = categories.find((c) => c.name === 'Khác' && c.type === cat.type);
    if (fallback) {
      await supabase.from('transactions').update({ category_id: fallback.id }).eq('category_id', cat.id);
    }
    const { error } = await supabase.from('categories').delete().eq('id', cat.id);
    if (error) return notify(error.message, 'err');
    if (family) await loadFamilyData(family.id);
    notify('Đã xóa nhóm.');
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBudget || !family) return;
    const limit = Math.round(Number(editingBudget.limit_amount) || 0);
    if (limit <= 0) return notify('Hạn mức phải lớn hơn 0.', 'warn');
    const { error } = await supabase.from('budgets').upsert(
      {
        family_id: family.id,
        category_id: editingBudget.category_id,
        budget_year: year,
        budget_month: month,
        limit_amount: limit,
      },
      { onConflict: 'family_id,category_id,budget_year,budget_month' }
    );
    if (error) return notify(error.message, 'err');
    setEditingBudget(null);
    await loadFamilyData(family.id);
    notify('Đã lưu ngân sách!');
  };

  const handleSaveRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRec || !family || !sessionUser) return;
    const amt = Math.round(Number(editingRec.amount) || 0);
    if (!editingRec.description?.trim() || amt <= 0) return notify('Nhập đầy đủ tên và số tiền.', 'warn');
    const { error } = await supabase.from('recurring_transactions').insert({
      family_id: family.id,
      user_id: sessionUser.id,
      category_id: editingRec.category_id || categories[0]?.id,
      type: editingRec.type || 'expense',
      description: editingRec.description.trim(),
      amount: amt,
      frequency: 'monthly',
      day_of_month: Number(editingRec.day_of_month) || 5,
      is_active: true,
      next_run_date: `${year}-${String(month).padStart(2, '0')}-${String(Math.min(28, Number(editingRec.day_of_month) || 5)).padStart(2, '0')}`,
    });
    if (error) return notify(error.message, 'err');
    setEditingRec(null);
    await loadFamilyData(family.id);
    notify('Đã thêm khoản định kỳ!');
  };

  const applyRecurringNow = async (rec: RecurringTransaction) => {
    if (!family || !sessionUser) return;
    const day = String(Math.min(28, rec.day_of_month || now.getDate())).padStart(2, '0');
    const { error } = await supabase.from('transactions').insert({
      family_id: family.id,
      user_id: sessionUser.id,
      category_id: rec.category_id,
      type: rec.type,
      description: rec.description,
      amount: Math.round(Number(rec.amount)),
      occurred_at: `${year}-${String(month).padStart(2, '0')}-${day}T09:00:00`,
      status: 'confirmed',
    });
    if (error) return notify(error.message, 'err');
    await loadFamilyData(family.id);
    notify(`Đã ghi nhận "${rec.description}" vào tháng ${month}!`);
  };

  const handleSaveSettingsProfile = async () => {
    if (!family || !sessionUser) return;
    const goal = Math.max(0, Math.round(Number(editSavingsGoal) || 0));
    await Promise.all([
      supabase.from('users').update({ full_name: editMyName.trim() || myName }).eq('id', sessionUser.id),
      supabase.from('families').update({ name: editFamName.trim() || family.name, monthly_savings_goal: goal }).eq('id', family.id),
    ]);
    setFamily({ ...family, name: editFamName.trim() || family.name, monthly_savings_goal: goal });
    await loadFamilyData(family.id);
    notify('Đã lưu cài đặt gia đình!');
  };

  const handleExportCSV = () => {
    const header = ['Ngay', 'NguoiTao', 'Loai', 'DanhMuc', 'NoiDung', 'SoTienVND'];
    const rows = transactions.map((t) => [
      t.occurred_at.slice(0, 10),
      getMemberById(t.user_id)?.member_role === 'husband' ? 'Chong' : 'Vo',
      t.type,
      `"${(getCat(t.category_id)?.name || 'Khac').replace(/"/g, '""')}"`,
      `"${t.description.replace(/"/g, '""')}"`,
      Math.round(Number(t.amount)),
    ].join(','));
    const blob = new Blob(['\uFEFF' + [header.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ourmoney-${year}-${month}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Đã tải file CSV!');
  };

  // Filtered & grouped transactions by date
  const filteredTxs = useMemo(
    () =>
      monthTxs.filter((t) => {
        if (scope === 'husband' && t.user_id !== husbandId && t.recipient_user_id !== husbandId) return false;
        if (scope === 'wife' && t.user_id !== wifeId && t.recipient_user_id !== wifeId) return false;
        if (filterType !== 'all' && t.type !== filterType) return false;
        if (filterCat !== 'all' && t.category_id !== filterCat) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          if (!t.description.toLowerCase().includes(q) && !(getCat(t.category_id)?.name || '').toLowerCase().includes(q)) return false;
        }
        return true;
      }),
    [monthTxs, scope, husbandId, wifeId, filterType, filterCat, search, categories]
  );

  const groupedByDate = useMemo(() => {
    const map = new Map<string, { dateKey: string; items: Transaction[]; income: number; expense: number }>();
    for (const tx of filteredTxs) {
      const key = tx.occurred_at.slice(0, 10);
      const grp = map.get(key) || { dateKey: key, items: [], income: 0, expense: 0 };
      grp.items.push(tx);
      if (tx.type === 'income') grp.income += Math.round(Number(tx.amount));
      if (tx.type === 'expense') grp.expense += Math.round(Number(tx.amount));
      map.set(key, grp);
    }
    return Array.from(map.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [filteredTxs]);

  // Missing env check
  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#f6f7f9]">
        <div className="max-w-md w-full bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-3">
          <h1 className="text-xl font-bold text-emerald-600">OurMoney</h1>
          <p className="text-sm text-slate-600">
            Thiếu biến môi trường <code>VITE_SUPABASE_URL</code> hoặc <code>VITE_SUPABASE_ANON_KEY</code> trên Vercel. Hãy bổ sung rồi bấm <b>Redeploy</b>.
          </p>
        </div>
      </div>
    );
  }

  // Skeleton loading screen
  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f6f7f9] dark:bg-[#09090b] p-6 max-w-md mx-auto space-y-4">
        <div className="h-12 w-40 rounded-2xl skeleton" />
        <div className="h-36 rounded-3xl skeleton" />
        <div className="h-44 rounded-3xl skeleton" />
      </div>
    );
  }

  // Auth screen (no email confirmation needed)
  if (!sessionUser) {
    return (
      <div className="min-h-screen flex items-center justify-center p-5 bg-[#f6f7f9] dark:bg-[#09090b]">
        {toast && (
          <div className="fixed top-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-slate-900 text-white text-xs font-medium shadow-lg">
            {toast.msg}
          </div>
        )}
        <div className="w-full max-w-sm bg-white dark:bg-zinc-900 rounded-[28px] p-7 border border-slate-200/70 dark:border-zinc-800 shadow-[0_8px_30px_rgba(0,0,0,0.04)] space-y-6">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 mx-auto rounded-[18px] bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-lg shadow-emerald-600/20">
              <Wallet className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">OurMoney</h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400">Tài chính tối giản dành riêng cho hai vợ chồng</p>
          </div>

          <div className="grid grid-cols-2 p-1 bg-slate-100 dark:bg-zinc-800 rounded-2xl text-xs font-semibold">
            <button type="button" onClick={() => { setAuthMode('login'); setAuthError(''); }} className={`py-2.5 rounded-xl transition ${authMode === 'login' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'}`}>
              Đăng nhập
            </button>
            <button type="button" onClick={() => { setAuthMode('signup'); setAuthError(''); }} className={`py-2.5 rounded-xl transition ${authMode === 'signup' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'}`}>
              Đăng ký
            </button>
          </div>

          <form onSubmit={handleAuth} className="space-y-3">
            {authMode === 'signup' && (
              <>
                <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Tên hiển thị (VD: Minh / Lan)" className="w-full h-12 px-4 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200/80 dark:border-zinc-700 text-sm outline-none focus:ring-2 focus:ring-emerald-500/40" />
                <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
                  <button type="button" onClick={() => setRoleChoice('husband')} className={`h-11 rounded-2xl border transition ${roleChoice === 'husband' ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300' : 'border-slate-200 dark:border-zinc-700 text-slate-500'}`}>
                    Tôi là Chồng
                  </button>
                  <button type="button" onClick={() => setRoleChoice('wife')} className={`h-11 rounded-2xl border transition ${roleChoice === 'wife' ? 'border-pink-500 bg-pink-50 text-pink-700 dark:bg-pink-950/40 dark:text-pink-300' : 'border-slate-200 dark:border-zinc-700 text-slate-500'}`}>
                    Tôi là Vợ
                  </button>
                </div>
              </>
            )}
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="w-full h-12 px-4 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200/80 dark:border-zinc-700 text-sm outline-none focus:ring-2 focus:ring-emerald-500/40" />
            <input required type="password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mật khẩu (tối thiểu 6 ký tự)" className="w-full h-12 px-4 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200/80 dark:border-zinc-700 text-sm outline-none focus:ring-2 focus:ring-emerald-500/40" />
            {authError && <p className="text-xs text-rose-600 bg-rose-50 dark:bg-rose-950/40 p-3 rounded-xl">{authError}</p>}
            <button type="submit" disabled={authBusy} className="w-full h-12 rounded-2xl bg-slate-900 dark:bg-emerald-600 text-white font-semibold text-sm hover:opacity-95 transition disabled:opacity-60">
              {authBusy ? 'Đang xử lý...' : authMode === 'login' ? 'Vào OurMoney' : 'Tạo tài khoản ngay'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Family Onboarding (Max 2 members + Auto-opposite role!)
  if (!family) {
    return (
      <div className="min-h-screen flex items-center justify-center p-5 bg-[#f6f7f9] dark:bg-[#09090b]">
        <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-[28px] p-6 border border-slate-200/70 dark:border-zinc-800 shadow-[0_8px_30px_rgba(0,0,0,0.04)] space-y-5">
          <div className="space-y-1">
            <h2 className="text-xl font-bold tracking-tight">Liên kết gia đình</h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">Mỗi gia đình giới hạn tối đa <b>2 thành viên</b> (1 Chồng &amp; 1 Vợ).</p>
          </div>

          {onboardingError && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-medium">
              {onboardingError}
            </div>
          )}

          {/* Create New Family */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200/60 dark:border-zinc-700 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">1. Tạo gia đình mới</p>
            <input value={famNameInput} onChange={(e) => setFamNameInput(e.target.value)} placeholder="Tên gia đình (VD: Minh & Lan)" className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none" />
            <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
              <button type="button" onClick={() => setRoleChoice('husband')} className={`h-10 rounded-xl border transition ${roleChoice === 'husband' ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300' : 'border-slate-200 dark:border-zinc-700 text-slate-500'}`}>
                Tôi là Chồng
              </button>
              <button type="button" onClick={() => setRoleChoice('wife')} className={`h-10 rounded-xl border transition ${roleChoice === 'wife' ? 'border-pink-500 bg-pink-50 text-pink-700 dark:bg-pink-950/40 dark:text-pink-300' : 'border-slate-200 dark:border-zinc-700 text-slate-500'}`}>
                Tôi là Vợ
              </button>
            </div>
            <button type="button" disabled={onboardingBusy} onClick={handleCreateFamily} className="w-full h-11 rounded-xl bg-emerald-600 text-white font-semibold text-sm disabled:opacity-60">
              {onboardingBusy ? 'Đang xử lý...' : 'Tạo gia đình & lấy mã mời'}
            </button>
          </div>

          {/* Join Existing Family with Auto-Opposite Role */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200/60 dark:border-zinc-700 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">2. Tham gia bằng mã mời</p>
            <div className="flex gap-2">
              <input value={inviteInput} onChange={(e) => { setInviteInput(e.target.value.toUpperCase()); setJoinPreview(null); }} placeholder="VD: OM-8X4K" className="flex-1 h-11 px-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm uppercase font-mono outline-none" />
              <button type="button" disabled={onboardingBusy || !inviteInput.trim()} onClick={handleCheckInviteCode} className="px-3.5 h-11 rounded-xl border border-slate-300 dark:border-zinc-600 text-xs font-semibold hover:bg-white dark:hover:bg-zinc-800 disabled:opacity-50">
                Kiểm tra
              </button>
            </div>

            {joinPreview && !joinPreview.found && (
              <p className="text-xs text-rose-600">{joinPreview.message}</p>
            )}
            {joinPreview && joinPreview.found && joinPreview.full && (
              <p className="text-xs text-rose-600 bg-rose-50 dark:bg-rose-950/40 p-2.5 rounded-xl font-medium">
                {joinPreview.family_name}: {joinPreview.message}
              </p>
            )}
            {joinPreview && joinPreview.found && !joinPreview.full && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
                Tìm thấy <b>{joinPreview.family_name}</b> — gia đình đã có <b>{joinPreview.existing_role === 'husband' ? 'Chồng' : 'Vợ'}</b>, bạn sẽ tự động tham gia với vai trò <b>{joinPreview.required_role === 'husband' ? 'Chồng' : 'Vợ'}</b>.
              </div>
            )}

            <button
              type="button"
              disabled={onboardingBusy || Boolean(joinPreview?.full)}
              onClick={handleJoinFamily}
              className="w-full h-11 rounded-xl bg-slate-900 dark:bg-white dark:text-slate-900 text-white font-semibold text-sm disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <UserPlus className="w-4 h-4" />
              {onboardingBusy ? 'Đang xử lý...' : 'Tham gia gia đình'}
            </button>
          </div>

          <button type="button" onClick={() => supabase.auth.signOut()} className="w-full text-xs text-slate-500 hover:text-rose-600 py-1">
            Đăng xuất ({sessionUser.email})
          </button>
        </div>
      </div>
    );
  }

  const savingsGoal = family.monthly_savings_goal || 10000000;
  const goalPct = savingsGoal > 0 ? Math.min(100, Math.max(0, Math.round((famSum.savings / savingsGoal) * 100))) : 0;
  const momSavingsDiff = famSum.savings - prevFamSum.savings;
  const momIncomeDiff = famSum.income - prevFamSum.income;
  const momExpenseDiff = famSum.expense - prevFamSum.expense;

  const higherEarner = husSum.income === wifeSum.income ? 'Bằng nhau' : husSum.income > wifeSum.income ? husbandMem?.full_name || 'Chồng' : wifeMem?.full_name || 'Vợ';
  const higherSpender = husSum.expense === wifeSum.expense ? 'Bằng nhau' : husSum.expense > wifeSum.expense ? husbandMem?.full_name || 'Chồng' : wifeMem?.full_name || 'Vợ';
  const higherSaver = husSum.savings === wifeSum.savings ? 'Bằng nhau' : husSum.savings > wifeSum.savings ? husbandMem?.full_name || 'Chồng' : wifeMem?.full_name || 'Vợ';

  return (
    <div className="min-h-screen bg-[#f6f7f9] dark:bg-[#09090b] text-slate-900 dark:text-zinc-100 pb-28">
      {/* Toast */}
      {toast && (
        <div
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full text-xs font-semibold shadow-lg flex items-center gap-1.5 ${
            toast.type === 'err' ? 'bg-rose-600 text-white' : toast.type === 'warn' ? 'bg-amber-500 text-white' : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          {toast.msg}
        </div>
      )}

      {/* Minimalist Frosted Header */}
      <header className="sticky top-0 z-30 bg-[#f6f7f9]/85 dark:bg-[#09090b]/85 backdrop-blur-xl border-b border-slate-200/60 dark:border-zinc-800/80 px-4 py-3">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-[15px] font-bold tracking-tight truncate">OurMoney</h1>
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium ${
                    syncStatus === 'synced'
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                      : syncStatus === 'offline'
                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                      : 'bg-slate-200/70 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {syncStatus === 'offline' ? <WifiOff className="w-2.5 h-2.5" /> : <Wifi className="w-2.5 h-2.5" />}
                  {syncStatus === 'synced' ? 'Đã đồng bộ' : syncStatus === 'offline' ? 'Mất mạng' : 'Đang nối'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">{family.name}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`h-8 pl-1 pr-2.5 rounded-full inline-flex items-center gap-1.5 text-[11px] font-semibold border ${
                myRole === 'husband'
                  ? 'bg-blue-50/90 border-blue-200/70 text-blue-700 dark:bg-blue-950/40 dark:border-blue-800/70 dark:text-blue-300'
                  : 'bg-pink-50/90 border-pink-200/70 text-pink-700 dark:bg-pink-950/40 dark:border-pink-800/70 dark:text-pink-300'
              }`}
            >
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white ${
                  myRole === 'husband' ? 'bg-blue-600' : 'bg-pink-600'
                }`}
              >
                {initialsOf(myName, myRole === 'husband' ? 'C' : 'V')}
              </span>
              {myRole === 'husband' ? 'Chồng' : 'Vợ'}
            </span>
            <button
              type="button"
              onClick={() => setDark(!dark)}
              className="w-8 h-8 rounded-full border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 flex items-center justify-center text-slate-600 dark:text-zinc-300"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-4 space-y-5">
        {/* ================= HOME TAB ================= */}
        {nav === 'home' && (
          <>
            {/* Hero Family Card */}
            <div className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950 dark:from-zinc-900 dark:via-zinc-900 dark:to-emerald-950/80 text-white p-5 sm:p-6 shadow-[0_12px_36px_rgba(15,23,42,0.12)]">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => { if (month === 1) { setMonth(12); setYear(year - 1); } else setMonth(month - 1); }}
                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-sm font-semibold tracking-tight">Tháng {month}/{year}</span>
                  <button
                    type="button"
                    onClick={() => { if (month === 12) { setMonth(1); setYear(year + 1); } else setMonth(month + 1); }}
                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
                <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white/10 text-emerald-200 tabular-nums">
                  {members.length}/2 thành viên
                </span>
              </div>

              <p className="text-xs text-slate-300 font-medium">Số dư tiết kiệm tháng {month}</p>
              <div className="flex flex-wrap items-baseline gap-3 mt-1">
                <h2 className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums">{formatVND(famSum.savings)}</h2>
                {(prevFamSum.income > 0 || prevFamSum.expense > 0) && (
                  <span
                    className={`inline-flex items-center gap-0.5 text-xs font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                      momSavingsDiff >= 0 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {momSavingsDiff >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                    {formatShortVND(Math.abs(momSavingsDiff))} vs T{prevMonth}
                  </span>
                )}
              </div>

              {/* Savings Goal Bar */}
              <div className="mt-5 pt-4 border-t border-white/10 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 inline-flex items-center gap-1"><Target className="w-3.5 h-3.5 text-emerald-400" /> Mục tiêu tiết kiệm tháng</span>
                  <span className="font-semibold text-white tabular-nums">{goalPct}% / {formatShortVND(savingsGoal)}</span>
                </div>
                <div className="w-full h-2 rounded-full bg-white/15 overflow-hidden">
                  <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-300 transition-all duration-500" style={{ width: `${goalPct}%` }} />
                </div>
              </div>
            </div>

            {/* 3 Upgraded Donut Charts */}
            {dataLoading && transactions.length === 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[1, 2, 3].map((i) => <div key={i} className="h-72 rounded-3xl skeleton" />)}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <DonutCard
                  title="Tài chính chung"
                  subtitle="Tổng hợp hai vợ chồng"
                  color="#10b981"
                  softBg={dark ? 'rgba(16,185,129,0.14)' : '#ecfdf5'}
                  initials="C"
                  {...famSum}
                  isDark={dark}
                  onClick={() => { setScope('family'); setNav('transactions'); }}
                />
                <DonutCard
                  title={husbandMem?.full_name || 'Chồng'}
                  subtitle="Chuyển nội bộ tách riêng"
                  color="#3b82f6"
                  softBg={dark ? 'rgba(59,130,246,0.14)' : '#eff6ff'}
                  initials={initialsOf(husbandMem?.full_name || 'Chồng', 'C')}
                  {...husSum}
                  isDark={dark}
                  onClick={() => { setScope('husband'); setNav('transactions'); }}
                />
                <DonutCard
                  title={wifeMem?.full_name || 'Vợ'}
                  subtitle="Chuyển nội bộ tách riêng"
                  color="#ec4899"
                  softBg={dark ? 'rgba(236,72,153,0.14)' : '#fdf2f8'}
                  initials={initialsOf(wifeMem?.full_name || 'Vợ', 'V')}
                  {...wifeSum}
                  isDark={dark}
                  onClick={() => { setScope('wife'); setNav('transactions'); }}
                />
              </div>
            )}

            {/* Top Expense Categories & Recent 5 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white dark:bg-zinc-900 rounded-3xl p-5 border border-slate-200/70 dark:border-zinc-800 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-sm">Top chi tiêu tháng {month}</h3>
                  <button type="button" onClick={() => setNav('reports')} className="text-xs font-medium text-emerald-600 dark:text-emerald-400">Báo cáo</button>
                </div>
                {expenseBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">Chưa có khoản chi nào trong tháng này.</p>
                ) : (
                  <div className="space-y-3">
                    {expenseBreakdown.slice(0, 5).map(({ category, total }) => {
                      const pct = famSum.expense > 0 ? Math.round((total / famSum.expense) * 100) : 0;
                      const b = budgets.find((x) => x.category_id === category.id && x.budget_month === month && x.budget_year === year);
                      const overBudget = b && total > b.limit_amount;
                      return (
                        <button
                          key={category.id}
                          type="button"
                          onClick={() => { setScope('family'); setFilterCat(category.id); setFilterType('expense'); setNav('transactions'); }}
                          className="w-full text-left space-y-1.5 group"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="flex items-center gap-2 font-medium truncate">
                              <CategoryIcon name={category.icon} color={category.color} size="sm" />
                              <span className="truncate group-hover:underline">{category.name}</span>
                              {overBudget && <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-600 font-semibold">Vượt HM</span>}
                            </span>
                            <span className="font-semibold tabular-nums shrink-0">{formatVND(total)} <span className="text-slate-400 font-normal">({pct}%)</span></span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: overBudget ? '#e11d48' : category.color }} />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-zinc-900 rounded-3xl p-5 border border-slate-200/70 dark:border-zinc-800 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-sm">Giao dịch gần đây</h3>
                  <button type="button" onClick={() => { setScope('family'); setFilterCat('all'); setNav('transactions'); }} className="text-xs font-medium text-emerald-600 dark:text-emerald-400">Xem tất cả</button>
                </div>
                {monthTxs.length === 0 ? (
                  <div className="text-center py-6 space-y-2">
                    <p className="text-xs text-slate-400">Chưa có giao dịch nào.</p>
                    <button type="button" onClick={() => setNav('chat')} className="px-3.5 py-1.5 rounded-full bg-emerald-600 text-white text-xs font-semibold">
                      Nhập bằng chat ngay
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {monthTxs.slice(0, 5).map((tx) => {
                      const cat = getCat(tx.category_id);
                      const owner = getMemberById(tx.user_id);
                      return (
                        <button key={tx.id} type="button" onClick={() => openTransactionDetail(tx)} className="w-full text-left py-2.5 flex items-center justify-between gap-2.5 hover:opacity-80">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <CategoryIcon name={cat?.icon} color={cat?.color} size="sm" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">{tx.description}</p>
                              <p className="text-[11px] text-slate-400 truncate">{cat?.name || 'Khác'} • {owner?.member_role === 'wife' ? 'Vợ' : 'Chồng'} • {tx.occurred_at.slice(8, 10)}/{tx.occurred_at.slice(5, 7)}</p>
                            </div>
                          </div>
                          <span className={`text-xs font-bold tabular-nums shrink-0 ${tx.type === 'income' ? 'text-emerald-600' : tx.type === 'transfer' ? 'text-slate-400' : 'text-slate-900 dark:text-zinc-100'}`}>
                            {tx.type === 'income' ? '+' : tx.type === 'transfer' ? '⇄ ' : '-'}{formatVND(tx.amount)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* ================= TRANSACTIONS TAB ================= */}
        {nav === 'transactions' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex p-1 bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200/80 dark:border-zinc-800 text-xs font-semibold">
                {(['family', 'husband', 'wife'] as Scope[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setScope(s)}
                    className={`px-3.5 py-1.5 rounded-xl transition ${
                      scope === s
                        ? s === 'family' ? 'bg-emerald-600 text-white' : s === 'husband' ? 'bg-blue-600 text-white' : 'bg-pink-600 text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    {s === 'family' ? 'Chung' : s === 'husband' ? 'Chồng' : 'Vợ'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setEditingTx({ type: 'expense', description: '', amount: 0, category_id: categories.find((c) => c.type === 'expense')?.id, occurred_at: new Date().toISOString().slice(0, 10) })}
                className="px-3.5 py-2 rounded-full bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Thêm tay
              </button>
            </div>

            {/* Category Quick Filter Pills */}
            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setFilterCat('all')}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                  filterCat === 'all' ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900' : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300'
                }`}
              >
                Tất cả nhóm
              </button>
              {expenseBreakdown.map(({ category, total }) => (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => setFilterCat(filterCat === category.id ? 'all' : category.id)}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium border transition inline-flex items-center gap-1.5 tabular-nums ${
                    filterCat === category.id ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: category.color }} />
                  {category.name} • {formatShortVND(total)}
                </button>
              ))}
            </div>

            {/* Search & Type Filter */}
            <div className="flex gap-2 bg-white dark:bg-zinc-900 p-2.5 rounded-2xl border border-slate-200/70 dark:border-zinc-800">
              <div className="flex-1 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm giao dịch, danh mục..." className="w-full h-9 pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-zinc-800 text-sm outline-none" />
              </div>
              <select value={filterType} onChange={(e) => setFilterType(e.target.value as any)} className="h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-zinc-800 text-xs font-medium outline-none">
                <option value="all">Tất cả</option>
                <option value="income">Thu</option>
                <option value="expense">Chi</option>
                <option value="transfer">Nội bộ</option>
              </select>
            </div>

            {/* Grouped By Date List */}
            {groupedByDate.length === 0 ? (
              <div className="bg-white dark:bg-zinc-900 rounded-3xl p-10 text-center border border-slate-200/70 dark:border-zinc-800 space-y-3">
                <Sparkles className="w-8 h-8 mx-auto text-slate-300" />
                <p className="text-sm text-slate-500">Không có giao dịch nào phù hợp bộ lọc.</p>
                <button type="button" onClick={() => setNav('chat')} className="px-4 py-2 rounded-full bg-emerald-600 text-white text-xs font-semibold">
                  Nhập thu chi bằng chat
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {groupedByDate.map((grp) => (
                  <div key={grp.dateKey} className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200/70 dark:border-zinc-800 overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-zinc-800/40 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between text-[11px] font-semibold">
                      <span className="text-slate-600 dark:text-zinc-300">{formatDateLabel(grp.dateKey)}</span>
                      <div className="flex gap-3 tabular-nums">
                        {grp.income > 0 && <span className="text-emerald-600">+{formatShortVND(grp.income)}</span>}
                        {grp.expense > 0 && <span className="text-rose-600">-{formatShortVND(grp.expense)}</span>}
                      </div>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {grp.items.map((tx) => {
                        const cat = getCat(tx.category_id);
                        const owner = getMemberById(tx.user_id);
                        return (
                          <button key={tx.id} type="button" onClick={() => openTransactionDetail(tx)} className="w-full text-left px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 transition">
                            <div className="flex items-center gap-3 min-w-0">
                              <CategoryIcon name={cat?.icon} color={cat?.color} />
                              <div className="min-w-0">
                                <p className="text-sm font-semibold truncate">{tx.description}</p>
                                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                                  {cat?.name || 'Khác'} • <span className={owner?.member_role === 'wife' ? 'text-pink-600' : 'text-blue-600'}>{owner?.full_name || (owner?.member_role === 'wife' ? 'Vợ' : 'Chồng')}</span>
                                  {tx.type === 'transfer' ? ' • Nội bộ' : ''}
                                </p>
                              </div>
                            </div>
                            <span className={`text-sm font-bold tabular-nums shrink-0 ${tx.type === 'income' ? 'text-emerald-600' : tx.type === 'transfer' ? 'text-slate-400' : 'text-slate-900 dark:text-zinc-100'}`}>
                              {tx.type === 'income' ? '+' : tx.type === 'transfer' ? '⇄ ' : '-'}{formatVND(tx.amount)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================= CHAT INPUT TAB ================= */}
        {nav === 'chat' && (
          <div className="space-y-4">
            {/* Quick Suggestion Chips */}
            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
              {[
                'Ăn sáng 40k, cà phê 30k',
                'Đi chợ 250k, đổ xăng 70k',
                'Tiền lương 15tr, thưởng 3 triệu',
                'Mua thuốc 120 nghìn, mừng cưới 500k',
                'Chuyển cho vợ 5 triệu',
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setChatText(chip)}
                  className="shrink-0 px-3 py-1.5 rounded-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-[11px] font-medium text-slate-600 dark:text-zinc-300 hover:border-emerald-400 transition"
                >
                  {chip}
                </button>
              ))}
            </div>

            {/* Chat Feed */}
            <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200/70 dark:border-zinc-800 p-4 space-y-3 max-h-72 overflow-y-auto">
              {chatLog.map((m) => (
                <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[85%] px-4 py-2.5 rounded-2xl text-sm ${
                      m.role === 'user'
                        ? m.senderRole === 'wife'
                          ? 'bg-pink-600 text-white rounded-br-sm'
                          : 'bg-blue-600 text-white rounded-br-sm'
                        : 'bg-slate-100 dark:bg-zinc-800 text-slate-800 dark:text-zinc-100 rounded-bl-sm'
                    }`}
                  >
                    {m.role === 'user' && (
                      <p className="text-[10px] opacity-80 font-semibold mb-0.5">{m.senderName}</p>
                    )}
                    <p className="leading-relaxed">{m.text}</p>
                    <p className="text-[10px] opacity-60 text-right mt-1">{m.time}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Confirmation Table */}
            {pending.length > 0 && (
              <div className="bg-white dark:bg-zinc-900 rounded-3xl border-2 border-emerald-500/70 p-4 space-y-3 shadow-md">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-emerald-700 dark:text-emerald-400">Xác nhận trước khi lưu ({pending.length})</h3>
                    <p className="text-[11px] text-slate-500">Đổi nhóm chi tiêu để máy tự học cho cả hai vợ chồng.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setPending([
                        ...pending,
                        {
                          tempId: `tmp_${Date.now()}`,
                          description: 'Khoản mới',
                          amount: 0,
                          type: 'expense',
                          categoryId: categories.find((c) => c.type === 'expense')?.id || '',
                          date: new Date().toISOString().slice(0, 10),
                          needsConfirm: true,
                          ambiguousNote: 'Nhập số tiền chính xác.',
                          isDuplicate: false,
                          sourceText: 'Thêm tay',
                        },
                      ])
                    }
                    className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                  >
                    + Thêm dòng
                  </button>
                </div>

                <div className="space-y-3">
                  {pending.map((p, idx) => (
                    <div key={p.tempId} className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800/60 space-y-2">
                      {(p.needsConfirm || p.isDuplicate) && (
                        <div className="flex flex-wrap gap-1.5 text-[11px] font-medium">
                          {p.needsConfirm && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              <AlertTriangle className="w-3 h-3" /> {p.ambiguousNote}
                            </span>
                          )}
                          {p.isDuplicate && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                              <AlertTriangle className="w-3 h-3" /> Có thể trùng giao dịch hôm nay
                            </span>
                          )}
                        </div>
                      )}
                      <div className="grid grid-cols-12 gap-2 items-center">
                        <input value={p.description} onChange={(e) => { const next = [...pending]; next[idx].description = e.target.value; setPending(next); }} placeholder="Nội dung" className="col-span-12 sm:col-span-4 h-9 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs" />
                        <input type="number" min="0" value={p.amount} onChange={(e) => { const next = [...pending]; next[idx].amount = Math.max(0, Math.round(Number(e.target.value) || 0)); next[idx].needsConfirm = next[idx].amount <= 0; setPending(next); }} placeholder="Số tiền" className="col-span-6 sm:col-span-3 h-9 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold tabular-nums" />
                        <input type="date" value={p.date} onChange={(e) => { const next = [...pending]; next[idx].date = e.target.value; setPending(next); }} className="col-span-6 sm:col-span-2 h-9 px-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs" />
                        <select value={p.categoryId} onChange={(e) => { const next = [...pending]; next[idx].categoryId = e.target.value; const c = getCat(e.target.value); if (c) next[idx].type = c.type; setPending(next); }} className="col-span-10 sm:col-span-2 h-9 px-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs">
                          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                        <button type="button" onClick={() => setPending(pending.filter((_, i) => i !== idx))} className="col-span-2 sm:col-span-1 h-9 rounded-xl text-rose-500 hover:bg-rose-50 flex items-center justify-center">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" onClick={() => setPending([])} className="px-4 py-2 rounded-full text-xs font-semibold text-slate-500">Hủy</button>
                  <button type="button" onClick={handleSavePending} className="px-5 py-2 rounded-full text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700">
                    Xác nhận lưu ({pending.length})
                  </button>
                </div>
              </div>
            )}

            {/* Chat Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatText.trim()) return;
                const time = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
                setChatLog((prev) => [...prev, { id: `u_${Date.now()}`, role: 'user', senderName: myName, senderRole: myRole, text: chatText, time }]);
                setPending(parseChatMessage(chatText, categories, transactions, new Date().toISOString().slice(0, 10)));
                setChatText('');
              }}
              className="bg-white dark:bg-zinc-900 p-2.5 rounded-3xl border border-slate-200 dark:border-zinc-700 shadow-sm flex items-end gap-2"
            >
              <textarea value={chatText} onChange={(e) => setChatText(e.target.value)} rows={2} placeholder="Nhập thu chi tự nhiên bằng tiếng Việt..." className="flex-1 bg-transparent px-2.5 py-1.5 text-sm outline-none resize-none" />
              <button type="submit" className="h-10 px-4 rounded-2xl bg-emerald-600 text-white font-semibold text-xs inline-flex items-center gap-1.5 shrink-0">
                <Send className="w-3.5 h-3.5" /> Phân tích
              </button>
            </form>
          </div>
        )}

        {/* ================= REPORTS TAB ================= */}
        {nav === 'reports' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold tracking-tight">Báo cáo tháng {month}/{year}</h2>
                <p className="text-xs text-slate-500 tabular-nums">Tiết kiệm tích lũy: <b className="text-emerald-600">{formatVND(cumulativeSavings)}</b></p>
              </div>
              <button type="button" onClick={handleExportCSV} className="px-3.5 py-2 rounded-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs font-semibold inline-flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5" /> Xuất CSV
              </button>
            </div>

            {/* Comparison Table */}
            <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200/70 dark:border-zinc-800 overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead className="bg-slate-50 dark:bg-zinc-800/50 text-xs text-slate-500">
                  <tr>
                    <th className="p-3.5 text-left font-semibold">Chỉ tiêu</th>
                    <th className="p-3.5 text-right font-semibold text-blue-600">Chồng</th>
                    <th className="p-3.5 text-right font-semibold text-pink-600">Vợ</th>
                    <th className="p-3.5 text-right font-semibold text-emerald-600">Chung</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  <tr><td className="p-3.5">Tổng thu</td><td className="p-3.5 text-right">{formatVND(husSum.income)}</td><td className="p-3.5 text-right">{formatVND(wifeSum.income)}</td><td className="p-3.5 text-right font-bold text-emerald-600">{formatVND(famSum.income)}</td></tr>
                  <tr><td className="p-3.5">Tổng chi</td><td className="p-3.5 text-right">{formatVND(husSum.expense)}</td><td className="p-3.5 text-right">{formatVND(wifeSum.expense)}</td><td className="p-3.5 text-right font-bold text-rose-600">{formatVND(famSum.expense)}</td></tr>
                  <tr><td className="p-3.5">Tiết kiệm</td><td className="p-3.5 text-right">{formatVND(husSum.savings)}</td><td className="p-3.5 text-right">{formatVND(wifeSum.savings)}</td><td className="p-3.5 text-right font-bold">{formatVND(famSum.savings)}</td></tr>
                  <tr className="bg-slate-50/40 dark:bg-zinc-800/20"><td className="p-3.5">Tỷ lệ tiết kiệm</td><td className="p-3.5 text-right font-semibold text-blue-600">{husSum.savingsRate}%</td><td className="p-3.5 text-right font-semibold text-pink-600">{wifeSum.savingsRate}%</td><td className="p-3.5 text-right font-bold text-emerald-600">{famSum.savingsRate}%</td></tr>
                </tbody>
              </table>
            </div>

            {/* Insight Cards + MoM */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white dark:bg-zinc-900 p-4 rounded-2xl border border-slate-200/70 dark:border-zinc-800">
                <p className="text-[11px] text-slate-500">Thu nhập cao hơn</p>
                <p className="text-sm font-bold mt-1">{higherEarner}</p>
              </div>
              <div className="bg-white dark:bg-zinc-900 p-4 rounded-2xl border border-slate-200/70 dark:border-zinc-800">
                <p className="text-[11px] text-slate-500">Chi tiêu nhiều hơn</p>
                <p className="text-sm font-bold mt-1">{higherSpender}</p>
              </div>
              <div className="bg-white dark:bg-zinc-900 p-4 rounded-2xl border border-slate-200/70 dark:border-zinc-800">
                <p className="text-[11px] text-slate-500">Tiết kiệm tốt hơn</p>
                <p className="text-sm font-bold mt-1">{higherSaver}</p>
              </div>
              <div className="bg-white dark:bg-zinc-900 p-4 rounded-2xl border border-slate-200/70 dark:border-zinc-800">
                <p className="text-[11px] text-slate-500">Nhóm chi lớn nhất</p>
                <p className="text-sm font-bold mt-1 truncate">{expenseBreakdown[0]?.category.name || '—'}</p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs tabular-nums">
              {[
                { label: `Thu vs T${prevMonth}`, diff: momIncomeDiff, goodUp: true },
                { label: `Chi vs T${prevMonth}`, diff: momExpenseDiff, goodUp: false },
                { label: `Tiết kiệm vs T${prevMonth}`, diff: momSavingsDiff, goodUp: true },
              ].map((item) => {
                const positive = item.diff >= 0;
                const isGood = item.goodUp ? positive : !positive;
                return (
                  <div key={item.label} className="bg-white dark:bg-zinc-900 p-3 rounded-2xl border border-slate-200/70 dark:border-zinc-800">
                    <p className="text-[10px] text-slate-500">{item.label}</p>
                    <p className={`text-xs font-bold mt-1 inline-flex items-center gap-0.5 ${isGood ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {positive ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                      {formatShortVND(Math.abs(item.diff))}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Category Donut + Bar + Line Charts */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white dark:bg-zinc-900 p-5 rounded-3xl border border-slate-200/70 dark:border-zinc-800">
                <h3 className="text-sm font-semibold mb-3">Phân bổ chi tiêu tháng {month}</h3>
                <CategoryExpenseDonut
                  items={expenseBreakdown.map((e) => ({ label: e.category.name, value: e.total, color: e.category.color }))}
                  isDark={dark}
                />
              </div>
              <div className="bg-white dark:bg-zinc-900 p-5 rounded-3xl border border-slate-200/70 dark:border-zinc-800">
                <h3 className="text-sm font-semibold mb-3">Thu &amp; Chi 6 tháng gần nhất</h3>
                <SixMonthBarChart labels={sixMonthSeries.labels} income={sixMonthSeries.income} expense={sixMonthSeries.expense} isDark={dark} />
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 p-5 rounded-3xl border border-slate-200/70 dark:border-zinc-800">
              <h3 className="text-sm font-semibold mb-3">Xu hướng tiết kiệm ròng</h3>
              <SavingsLineChart labels={sixMonthSeries.labels} savings={sixMonthSeries.savings} isDark={dark} />
            </div>
          </div>
        )}

        {/* ================= SETTINGS TAB ================= */}
        {nav === 'settings' && (
          <div className="space-y-4">
            {/* Family Invite & Names */}
            <div className="bg-white dark:bg-zinc-900 p-5 rounded-3xl border border-slate-200/70 dark:border-zinc-800 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-slate-500">Mã mời gia đình ({members.length}/2 thành viên)</p>
                  <p className="text-xl font-mono font-bold tracking-widest text-emerald-600">{family.invite_code}</p>
                </div>
                <button type="button" onClick={() => { navigator.clipboard?.writeText(family.invite_code); notify('Đã sao chép mã mời!'); }} className="px-3.5 py-2 rounded-full border border-slate-200 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5">
                  <Copy className="w-3.5 h-3.5" /> Sao chép
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 dark:border-zinc-800">
                <div>
                  <label className="text-[11px] text-slate-500">Tên của bạn</label>
                  <input value={editMyName} onChange={(e) => setEditMyName(e.target.value)} className="w-full h-10 mt-1 px-3 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm" />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500">Tên gia đình</label>
                  <input value={editFamName} onChange={(e) => setEditFamName(e.target.value)} className="w-full h-10 mt-1 px-3 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm" />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500">Mục tiêu tiết kiệm / tháng</label>
                  <input type="number" value={editSavingsGoal} onChange={(e) => setEditSavingsGoal(e.target.value)} className="w-full h-10 mt-1 px-3 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm tabular-nums" />
                </div>
              </div>
              <button type="button" onClick={handleSaveSettingsProfile} className="px-4 py-2 rounded-full bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold">
                Lưu thông tin gia đình
              </button>
            </div>

            {/* Budgets */}
            <div className="bg-white dark:bg-zinc-900 p-5 rounded-3xl border border-slate-200/70 dark:border-zinc-800 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold inline-flex items-center gap-1.5"><Target className="w-4 h-4 text-emerald-600" /> Ngân sách tháng {month}</h3>
                <button type="button" onClick={() => setEditingBudget({ category_id: categories.find((c) => c.type === 'expense')?.id || '', limit_amount: '3000000' })} className="text-xs font-semibold text-emerald-600">+ Đặt hạn mức</button>
              </div>
              {budgets.filter((b) => b.budget_month === month && b.budget_year === year).length === 0 ? (
                <p className="text-xs text-slate-400">Chưa đặt ngân sách cho tháng này.</p>
              ) : (
                <div className="space-y-2.5">
                  {budgets.filter((b) => b.budget_month === month && b.budget_year === year).map((b) => {
                    const cat = getCat(b.category_id);
                    const spent = expenseBreakdown.find((e) => e.category.id === b.category_id)?.total || 0;
                    const pct = Math.min(100, Math.round((spent / b.limit_amount) * 100));
                    return (
                      <div key={b.id} className="space-y-1 text-xs tabular-nums">
                        <div className="flex justify-between">
                          <span className="font-medium">{cat?.name || 'Danh mục'}</span>
                          <span className={spent > b.limit_amount ? 'text-rose-600 font-bold' : 'text-slate-600 dark:text-zinc-300'}>{formatShortVND(spent)} / {formatShortVND(b.limit_amount)} ({pct}%)</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: spent > b.limit_amount ? '#e11d48' : '#10b981' }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Recurring Transactions */}
            <div className="bg-white dark:bg-zinc-900 p-5 rounded-3xl border border-slate-200/70 dark:border-zinc-800 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold inline-flex items-center gap-1.5"><Repeat className="w-4 h-4 text-emerald-600" /> Khoản thu chi định kỳ</h3>
                <button type="button" onClick={() => setEditingRec({ type: 'expense', description: '', amount: 0, day_of_month: 5, category_id: categories.find((c) => c.type === 'expense')?.id })} className="text-xs font-semibold text-emerald-600">+ Thêm mới</button>
              </div>
              {recurrings.length === 0 ? (
                <p className="text-xs text-slate-400">Chưa có khoản định kỳ (ví dụ: Tiền nhà, Lương, Internet).</p>
              ) : (
                <div className="space-y-2">
                  {recurrings.map((rec) => (
                    <div key={rec.id} className="flex items-center justify-between p-2.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/60 text-xs gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{rec.description}</p>
                        <p className="text-[11px] text-slate-500 tabular-nums">Ngày {rec.day_of_month || 1} hàng tháng • {formatVND(rec.amount)}</p>
                      </div>
                      <button type="button" onClick={() => applyRecurringNow(rec)} className="px-3 py-1.5 rounded-full bg-emerald-600 text-white font-semibold shrink-0">
                        Ghi tháng {month}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Category CRUD */}
            <div className="bg-white dark:bg-zinc-900 p-5 rounded-3xl border border-slate-200/70 dark:border-zinc-800 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Nhóm chi tiêu ({categories.filter((c) => c.type === 'expense').length})</h3>
                <button type="button" onClick={() => setEditingCat({ type: 'expense', name: '', color: '#0ea5e9', icon: 'tag' })} className="text-xs font-semibold text-emerald-600">+ Thêm nhóm</button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {categories.filter((c) => c.type === 'expense').map((c) => (
                  <div key={c.id} className="flex items-center justify-between p-2.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CategoryIcon name={c.icon} color={c.color} size="sm" />
                      <span className="text-xs font-medium truncate">{c.name}</span>
                    </div>
                    <div className="flex gap-1">
                      <button type="button" onClick={() => setEditingCat(c)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-zinc-700"><Pencil className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => handleDeleteCategory(c)} className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/40"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <button type="button" onClick={() => supabase.auth.signOut()} className="w-full h-12 rounded-2xl border border-rose-200 dark:border-rose-900 text-rose-600 font-semibold text-sm flex items-center justify-center gap-2 bg-white dark:bg-zinc-900">
              <LogOut className="w-4 h-4" /> Đăng xuất ({sessionUser.email})
            </button>
          </div>
        )}
      </main>

      {/* Bottom Sheet: Edit/Create Transaction + Audit History */}
      {editingTx && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center" onClick={(e) => { if (e.target === e.currentTarget) setEditingTx(null); }}>
          <form onSubmit={handleSaveModalTx} className="w-full sm:max-w-md bg-white dark:bg-zinc-900 rounded-t-[28px] sm:rounded-[28px] p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <div className="w-10 h-1 rounded-full bg-slate-200 dark:bg-zinc-700 mx-auto sm:hidden mb-1" />
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-base">{editingTx.id ? 'Chi tiết giao dịch' : 'Thêm giao dịch'}</h3>
              <button type="button" onClick={() => setEditingTx(null)} className="p-1"><X className="w-5 h-5" /></button>
            </div>
            <input required value={editingTx.description || ''} onChange={(e) => setEditingTx({ ...editingTx, description: e.target.value })} placeholder="Nội dung" className="w-full h-11 px-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <input required type="number" min="1" value={editingTx.amount || ''} onChange={(e) => setEditingTx({ ...editingTx, amount: Math.round(Number(e.target.value) || 0) })} placeholder="Số tiền VNĐ" className="h-11 px-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm font-bold tabular-nums" />
              <input type="date" value={(editingTx.occurred_at || '').slice(0, 10)} onChange={(e) => setEditingTx({ ...editingTx, occurred_at: e.target.value })} className="h-11 px-3 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={editingTx.type || 'expense'} onChange={(e) => setEditingTx({ ...editingTx, type: e.target.value as TransactionType })} className="h-11 px-3 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm">
                <option value="expense">Chi tiêu</option>
                <option value="income">Thu nhập</option>
                <option value="transfer">Chuyển nội bộ</option>
              </select>
              <select value={editingTx.category_id || ''} onChange={(e) => setEditingTx({ ...editingTx, category_id: e.target.value })} className="h-11 px-3 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm">
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>

            {editingTx.id && (
              <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2">
                <p className="text-xs font-semibold inline-flex items-center gap-1 text-slate-500"><History className="w-3.5 h-3.5" /> Lịch sử chỉnh sửa</p>
                {historyLoading ? (
                  <p className="text-[11px] text-slate-400">Đang tải lịch sử...</p>
                ) : txHistory.length === 0 ? (
                  <p className="text-[11px] text-slate-400">Chưa có nhật ký thay đổi.</p>
                ) : (
                  <div className="space-y-1.5 max-h-32 overflow-y-auto text-[11px]">
                    {txHistory.map((h) => (
                      <div key={h.id} className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-zinc-800/60 flex justify-between gap-2">
                        <span><b>{h.action === 'create' ? 'Tạo mới' : h.action === 'update' ? 'Chỉnh sửa' : 'Xóa'}</b> bởi {getMemberById(h.changed_by)?.full_name || 'Thành viên'}</span>
                        <span className="text-slate-400">{new Date(h.changed_at).toLocaleDateString('vi-VN')}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-between pt-2">
              {editingTx.id ? <button type="button" onClick={() => handleDeleteTx(editingTx.id!)} className="px-4 py-2 rounded-full text-xs font-semibold text-rose-600 hover:bg-rose-50">Xóa</button> : <span />}
              <button type="submit" className="px-6 py-2.5 rounded-full bg-emerald-600 text-white text-xs font-bold">Lưu thay đổi</button>
            </div>
          </form>
        </div>
      )}

      {/* Bottom Sheet: Category CRUD */}
      {editingCat && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center" onClick={(e) => { if (e.target === e.currentTarget) setEditingCat(null); }}>
          <form onSubmit={handleSaveCategory} className="w-full sm:max-w-sm bg-white dark:bg-zinc-900 rounded-t-[28px] sm:rounded-[28px] p-5 space-y-4">
            <h3 className="font-bold text-base">{editingCat.id ? 'Sửa nhóm chi tiêu' : 'Thêm nhóm chi tiêu'}</h3>
            <input required value={editingCat.name || ''} onChange={(e) => setEditingCat({ ...editingCat, name: e.target.value })} placeholder="Tên nhóm" className="w-full h-11 px-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm" />
            <div className="flex flex-wrap gap-2">
              {CATEGORY_COLOR_SWATCHES.map((col) => (
                <button key={col} type="button" onClick={() => setEditingCat({ ...editingCat, color: col })} className={`w-7 h-7 rounded-full transition ${editingCat.color === col ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white' : ''}`} style={{ backgroundColor: col }} />
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingCat(null)} className="px-4 py-2 text-xs font-semibold text-slate-500">Hủy</button>
              <button type="submit" className="px-5 py-2 rounded-full bg-emerald-600 text-white text-xs font-bold">Lưu</button>
            </div>
          </form>
        </div>
      )}

      {/* Bottom Sheet: Budget */}
      {editingBudget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center" onClick={(e) => { if (e.target === e.currentTarget) setEditingBudget(null); }}>
          <form onSubmit={handleSaveBudget} className="w-full sm:max-w-sm bg-white dark:bg-zinc-900 rounded-t-[28px] sm:rounded-[28px] p-5 space-y-3">
            <h3 className="font-bold text-base">Đặt hạn mức tháng {month}/{year}</h3>
            <select value={editingBudget.category_id} onChange={(e) => setEditingBudget({ ...editingBudget, category_id: e.target.value })} className="w-full h-11 px-3 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm">
              {categories.filter((c) => c.type === 'expense').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <input type="number" min="1000" value={editingBudget.limit_amount} onChange={(e) => setEditingBudget({ ...editingBudget, limit_amount: e.target.value })} placeholder="Hạn mức VNĐ" className="w-full h-11 px-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm font-bold tabular-nums" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingBudget(null)} className="px-4 py-2 text-xs font-semibold text-slate-500">Hủy</button>
              <button type="submit" className="px-5 py-2 rounded-full bg-emerald-600 text-white text-xs font-bold">Lưu</button>
            </div>
          </form>
        </div>
      )}

      {/* Bottom Sheet: Recurring */}
      {editingRec && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center" onClick={(e) => { if (e.target === e.currentTarget) setEditingRec(null); }}>
          <form onSubmit={handleSaveRecurring} className="w-full sm:max-w-sm bg-white dark:bg-zinc-900 rounded-t-[28px] sm:rounded-[28px] p-5 space-y-3">
            <h3 className="font-bold text-base">Thêm khoản định kỳ</h3>
            <input required value={editingRec.description || ''} onChange={(e) => setEditingRec({ ...editingRec, description: e.target.value })} placeholder="VD: Tiền thuê nhà" className="w-full h-11 px-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <input required type="number" min="1" value={editingRec.amount || ''} onChange={(e) => setEditingRec({ ...editingRec, amount: Math.round(Number(e.target.value) || 0) })} placeholder="Số tiền VNĐ" className="h-11 px-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm font-bold tabular-nums" />
              <input type="number" min="1" max="28" value={editingRec.day_of_month || 5} onChange={(e) => setEditingRec({ ...editingRec, day_of_month: Number(e.target.value) })} placeholder="Ngày trong tháng" className="h-11 px-3 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm" />
            </div>
            <select value={editingRec.category_id || ''} onChange={(e) => setEditingRec({ ...editingRec, category_id: e.target.value })} className="w-full h-11 px-3 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-sm">
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingRec(null)} className="px-4 py-2 text-xs font-semibold text-slate-500">Hủy</button>
              <button type="submit" className="px-5 py-2 rounded-full bg-emerald-600 text-white text-xs font-bold">Lưu</button>
            </div>
          </form>
        </div>
      )}

      {/* Floating Glass Bottom Navigation */}
      <nav className="fixed bottom-3 left-3 right-3 z-40 pb-safe pointer-events-none">
        <div className="max-w-md mx-auto bg-white/85 dark:bg-zinc-900/85 backdrop-blur-xl border border-slate-200/80 dark:border-zinc-800 rounded-[26px] shadow-[0_8px_32px_rgba(0,0,0,0.08)] grid grid-cols-5 h-16 px-1 pointer-events-auto">
          {[
            { id: 'home', label: 'Tổng quan', Icon: PieChart },
            { id: 'transactions', label: 'Giao dịch', Icon: ListFilter },
            { id: 'chat', label: 'Nhập nhanh', Icon: MessageSquarePlus, center: true },
            { id: 'reports', label: 'Báo cáo', Icon: BarChart3 },
            { id: 'settings', label: 'Cài đặt', Icon: Settings },
          ].map(({ id, label, Icon, center }) => (
            <button
              key={id}
              type="button"
              onClick={() => setNav(id as NavTab)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] transition ${
                center
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : nav === id
                  ? 'text-slate-900 dark:text-white font-semibold'
                  : 'text-slate-400 dark:text-zinc-500'
              }`}
            >
              {center ? (
                <span className="w-11 h-11 -mt-5 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-600/30 flex items-center justify-center border-4 border-[#f6f7f9] dark:border-[#09090b]">
                  <Icon className="w-5 h-5" />
                </span>
              ) : (
                <Icon className="w-5 h-5" />
              )}
              <span>{label}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
