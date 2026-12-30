import React, { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';
import { formatShortVND, formatVND } from '../lib/parser';

export function DonutCard({
  title,
  subtitle,
  color,
  softBg,
  initials,
  income,
  expense,
  savings,
  savingsRate,
  isDark,
  onClick,
}: {
  title: string;
  subtitle: string;
  color: string;
  softBg: string;
  initials: string;
  income: number;
  expense: number;
  savings: number;
  savingsRate: number;
  isDark: boolean;
  onClick: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();
    const hasData = income > 0 || expense > 0;
    chartRef.current = new Chart(canvasRef.current, {
      type: 'doughnut',
      data: {
        labels: hasData ? ['Còn lại', 'Đã chi tiêu'] : ['Chưa có dữ liệu'],
        datasets: [
          {
            data: hasData ? [Math.max(0, savings), expense] : [1],
            backgroundColor: hasData ? [color, isDark ? '#27272a' : '#e2e8f0'] : [isDark ? '#27272a' : '#e2e8f0'],
            borderWidth: 0,
            borderRadius: hasData ? 8 : 0,
            hoverOffset: 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '78%',
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: hasData,
            callbacks: {
              label: (ctx) => `${ctx.label}: ${formatVND(Number(ctx.raw) || 0)}`,
            },
          },
        },
      },
    });
    return () => chartRef.current?.destroy();
  }, [income, expense, savings, color, isDark]);

  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left w-full bg-white dark:bg-zinc-900 rounded-3xl p-4 border border-slate-200/70 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:shadow-md transition-all cursor-pointer flex flex-col"
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
            style={{ backgroundColor: softBg, color }}
          >
            {initials}
          </span>
          <div className="min-w-0">
            <h3 className="font-semibold text-sm text-slate-900 dark:text-zinc-100 truncate">{title}</h3>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">{subtitle}</p>
          </div>
        </div>
        <span
          className="px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums shrink-0"
          style={{ backgroundColor: softBg, color }}
        >
          {savingsRate}%
        </span>
      </div>

      <div className="relative h-36 w-full my-2">
        <canvas ref={canvasRef} />
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[10px] font-medium text-slate-400 dark:text-zinc-500">Tiết kiệm</span>
          <span
            className="text-sm font-bold tabular-nums mt-0.5"
            style={{ color: savings >= 0 ? color : '#e11d48' }}
          >
            {savingsRate}%
          </span>
        </div>
      </div>

      <div className="mt-auto pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-1.5 text-xs tabular-nums">
        <div className="flex justify-between">
          <span className="text-slate-500 dark:text-zinc-400">Thu nhập</span>
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">{formatVND(income)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500 dark:text-zinc-400">Chi tiêu</span>
          <span className="font-semibold text-rose-600 dark:text-rose-400">{formatVND(expense)}</span>
        </div>
        <div className="flex justify-between pt-1.5 border-t border-dashed border-slate-200 dark:border-zinc-800">
          <span className="font-medium text-slate-700 dark:text-zinc-300">Còn lại</span>
          <span className="font-bold" style={{ color: savings >= 0 ? color : '#e11d48' }}>
            {formatVND(savings)}
          </span>
        </div>
      </div>
    </button>
  );
}

export function CategoryExpenseDonut({
  items,
  isDark,
}: {
  items: { label: string; value: number; color: string }[];
  isDark: boolean;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    if (chartRef.current) chartRef.current.destroy();
    const hasData = items.length > 0;
    chartRef.current = new Chart(ref.current, {
      type: 'doughnut',
      data: {
        labels: hasData ? items.map((i) => i.label) : ['Chưa có chi tiêu'],
        datasets: [
          {
            data: hasData ? items.map((i) => i.value) : [1],
            backgroundColor: hasData ? items.map((i) => i.color) : [isDark ? '#27272a' : '#e2e8f0'],
            borderWidth: 2,
            borderColor: isDark ? '#18181b' : '#ffffff',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '66%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: isDark ? '#a1a1aa' : '#64748b',
              boxWidth: 10,
              boxHeight: 10,
              usePointStyle: true,
              font: { size: 11 },
            },
          },
          tooltip: {
            enabled: hasData,
            callbacks: {
              label: (ctx) => `${ctx.label}: ${formatVND(Number(ctx.raw) || 0)}`,
            },
          },
        },
      },
    });
    return () => chartRef.current?.destroy();
  }, [items, isDark]);

  return (
    <div className="relative h-64">
      <canvas ref={ref} />
    </div>
  );
}

export function SixMonthBarChart({
  labels,
  income,
  expense,
  isDark,
}: {
  labels: string[];
  income: number[];
  expense: number[];
  isDark: boolean;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    if (chartRef.current) chartRef.current.destroy();
    const tick = isDark ? '#a1a1aa' : '#64748b';
    const grid = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)';
    chartRef.current = new Chart(ref.current, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'Tổng thu', data: income, backgroundColor: '#10b981', borderRadius: 6, maxBarThickness: 28 },
          { label: 'Tổng chi', data: expense, backgroundColor: '#f43f5e', borderRadius: 6, maxBarThickness: 28 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { grid: { display: false }, ticks: { color: tick, font: { size: 11 } } },
          y: { grid: { color: grid }, ticks: { color: tick, font: { size: 11 }, callback: (v) => formatShortVND(Number(v)) } },
        },
        plugins: {
          legend: { labels: { color: tick, boxWidth: 10, usePointStyle: true } },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${formatVND(Number(c.raw))}` } },
        },
      },
    });
    return () => chartRef.current?.destroy();
  }, [labels, income, expense, isDark]);

  return (
    <div className="relative h-60">
      <canvas ref={ref} />
    </div>
  );
}

export function SavingsLineChart({
  labels,
  savings,
  isDark,
}: {
  labels: string[];
  savings: number[];
  isDark: boolean;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    if (chartRef.current) chartRef.current.destroy();
    const tick = isDark ? '#a1a1aa' : '#64748b';
    const grid = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)';
    chartRef.current = new Chart(ref.current, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Tiết kiệm ròng',
            data: savings,
            borderColor: '#059669',
            backgroundColor: 'rgba(16,185,129,0.12)',
            fill: true,
            tension: 0.38,
            pointRadius: 4,
            pointBackgroundColor: '#059669',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { grid: { display: false }, ticks: { color: tick, font: { size: 11 } } },
          y: { grid: { color: grid }, ticks: { color: tick, font: { size: 11 }, callback: (v) => formatShortVND(Number(v)) } },
        },
        plugins: {
          legend: { labels: { color: tick, boxWidth: 10, usePointStyle: true } },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${formatVND(Number(c.raw))}` } },
        },
      },
    });
    return () => chartRef.current?.destroy();
  }, [labels, savings, isDark]);

  return (
    <div className="relative h-56">
      <canvas ref={ref} />
    </div>
  );
}
EOF
