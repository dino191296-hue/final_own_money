import React from 'react';
import {
  Utensils, Home, ShoppingBasket, ShoppingBag, Pill, Sparkles, Car,
  Film, Heart, MoreHorizontal, Briefcase, Award, Tag, PlusCircle,
  ArrowLeftRight
} from 'lucide-react';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  utensils: Utensils,
  home: Home,
  'shopping-basket': ShoppingBasket,
  'shopping-bag': ShoppingBag,
  pill: Pill,
  sparkles: Sparkles,
  car: Car,
  film: Film,
  heart: Heart,
  'more-horizontal': MoreHorizontal,
  briefcase: Briefcase,
  award: Award,
  tag: Tag,
  'plus-circle': PlusCircle,
  'arrow-left-right': ArrowLeftRight,
};

export function CategoryIcon({
  name,
  color = '#64748b',
  size = 'md',
}: {
  name?: string;
  color?: string;
  size?: 'sm' | 'md';
}) {
  const Icon = (name && ICON_MAP[name]) || Tag;
  const boxCls = size === 'sm' ? 'w-7 h-7 rounded-lg' : 'w-10 h-10 rounded-2xl';
  const iconCls = size === 'sm' ? 'w-3.5 h-3.5' : 'w-5 h-5';
  return (
    <span
      className={`${boxCls} inline-flex items-center justify-center shrink-0`}
      style={{ backgroundColor: `${color}1A`, color }}
    >
      <Icon className={iconCls} />
    </span>
  );
}

export const CATEGORY_COLOR_SWATCHES = [
  '#059669', '#10b981', '#0ea5e9', '#3b82f6', '#6366f1',
  '#8b5cf6', '#ec4899', '#f43f5e', '#f97316', '#eab308', '#64748b'
];
