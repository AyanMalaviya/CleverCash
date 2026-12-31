// src/components/AppIcon3D.tsx
import React, { useMemo } from 'react';
import { View, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme, IconTheme } from '../context/ThemeContext';
import { isCustomIcon } from '../utils/categoryIcon';
import { CategoryIcon } from './CategoryIcon';

export type Icon3DName =
  | 'bank'
  | 'cash'
  | 'wallet'
  | 'credit'
  | 'transfer'
  | 'add-account'
  | 'iou'
  | 'calendar'
  | 'filter'
  | 'tune'
  | 'bell'
  | 'check'
  | 'chart'
  | 'swap'
  | 'coins'
  | 'sparkles'
  | 'dashboard'
  | 'analytics'
  | 'groups'
  | 'categories'
  | 'schedules'
  | 'budget'
  | 'security'
  | 'help'
  | 'update'
  | 'settings'
  | 'backup'
  | 'trash'
  | 'delete'
  | 'google-drive'
  | 'google'
  | 'cloud-upload'
  | 'cloud-download'
  | 'cloud-sync'
  | 'sync'
  | 'folder'
  | 'export'
  | 'import'
  | 'history'
  | 'cloud'
  | 'lock'
  | 'shield'
  | 'alert';

export type Icon3DSize = 'xsmall' | 'small' | 'medium' | 'large' | 'xlarge' | number;
export type Icon3DShape = 'squircle' | 'circle' | 'pill';

interface Icon3DProps {
  name: Icon3DName | string;
  size?: Icon3DSize;
  shape?: Icon3DShape;
  showModalIndicator?: boolean;
  style?: StyleProp<ViewStyle>;
  customGradient?: readonly [string, string, ...string[]];
  customColor?: string;
  customIcon?: string;
  customGlyphColor?: string;
  overrideTheme?: IconTheme;
}

export function adjustHex(hex: string, amount: number): string {
  if (!hex || typeof hex !== 'string') return '#6366f1';
  let clean = hex.replace('#', '');
  if (clean.length === 3) {
    clean = clean.split('').map(c => c + c).join('');
  }
  if (clean.length !== 6) return hex;
  const num = parseInt(clean, 16);
  if (isNaN(num)) return hex;
  let r = (num >> 16) + amount;
  let g = ((num >> 8) & 0x00ff) + amount;
  let b = (num & 0x0000ff) + amount;
  r = Math.min(255, Math.max(0, r));
  g = Math.min(255, Math.max(0, g));
  b = Math.min(255, Math.max(0, b));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

const BASE_ICONS: Record<Icon3DName, string> = {
  bank: 'bank',
  cash: 'cash-multiple',
  wallet: 'wallet',
  credit: 'credit-card-chip',
  transfer: 'swap-horizontal-bold',
  'add-account': 'plus-circle-outline',
  iou: 'handshake',
  calendar: 'calendar-month',
  filter: 'tune-vertical-variant',
  tune: 'tune',
  bell: 'bell-ring',
  check: 'check-decagram',
  chart: 'chart-arc',
  swap: 'arrow-left-right-bold',
  coins: 'circle-multiple',
  sparkles: 'creation',
  dashboard: 'view-dashboard',
  analytics: 'chart-pie',
  groups: 'account-group',
  categories: 'shape',
  schedules: 'calendar-clock',
  budget: 'piggy-bank',
  security: 'shield-check',
  help: 'help-circle',
  update: 'cloud-download',
  settings: 'cog',
  backup: 'cloud-sync',
  trash: 'trash-can-outline',
  delete: 'trash-can-outline',
  'google-drive': 'google-drive',
  google: 'google',
  'cloud-upload': 'cloud-upload',
  'cloud-download': 'cloud-download',
  'cloud-sync': 'cloud-sync',
  sync: 'sync',
  folder: 'folder',
  export: 'database-export',
  import: 'database-import',
  history: 'history',
  cloud: 'cloud',
  lock: 'lock',
  shield: 'shield-check',
  alert: 'alert',
};

// ─── 1. VIBRANT 3D (CLASSIC RICH 3D WITH SPECULAR GLOSS) ─────────────
const CONFIGS_3D: Record<Icon3DName, { gradient: readonly [string, string, string]; shadowColor: string }> = {
  bank: { gradient: ['#3b82f6', '#1d4ed8', '#1e40af'] as const, shadowColor: '#2563eb' },
  cash: { gradient: ['#10b981', '#059669', '#047857'] as const, shadowColor: '#059669' },
  wallet: { gradient: ['#8b5cf6', '#6d28d9', '#5b21b6'] as const, shadowColor: '#7c3aed' },
  credit: { gradient: ['#fbbf24', '#f59e0b', '#d97706'] as const, shadowColor: '#f59e0b' },
  transfer: { gradient: ['#38bdf8', '#0284c7', '#0369a1'] as const, shadowColor: '#0284c7' },
  'add-account': { gradient: ['#2dd4bf', '#0d9488', '#115e59'] as const, shadowColor: '#0d9488' },
  iou: { gradient: ['#818cf8', '#6366f1', '#4338ca'] as const, shadowColor: '#6366f1' },
  calendar: { gradient: ['#fb7185', '#e11d48', '#be123c'] as const, shadowColor: '#e11d48' },
  filter: { gradient: ['#818cf8', '#6366f1', '#4338ca'] as const, shadowColor: '#6366f1' },
  tune: { gradient: ['#a78bfa', '#7c3aed', '#5b21b6'] as const, shadowColor: '#7c3aed' },
  bell: { gradient: ['#f43f5e', '#e11d48', '#9f1239'] as const, shadowColor: '#f43f5e' },
  check: { gradient: ['#34d399', '#059669', '#047857'] as const, shadowColor: '#059669' },
  chart: { gradient: ['#f472b6', '#db2777', '#9d174d'] as const, shadowColor: '#db2777' },
  swap: { gradient: ['#38bdf8', '#0284c7', '#075985'] as const, shadowColor: '#0284c7' },
  coins: { gradient: ['#facc15', '#eab308', '#ca8a04'] as const, shadowColor: '#eab308' },
  sparkles: { gradient: ['#f472b6', '#c084fc', '#818cf8'] as const, shadowColor: '#c084fc' },
  dashboard: { gradient: ['#818cf8', '#6366f1', '#4338ca'] as const, shadowColor: '#6366f1' },
  analytics: { gradient: ['#60a5fa', '#2563eb', '#1d4ed8'] as const, shadowColor: '#2563eb' },
  groups: { gradient: ['#fbbf24', '#f59e0b', '#d97706'] as const, shadowColor: '#f59e0b' },
  categories: { gradient: ['#c084fc', '#9333ea', '#6b21a8'] as const, shadowColor: '#9333ea' },
  schedules: { gradient: ['#f87171', '#ef4444', '#b91c1c'] as const, shadowColor: '#ef4444' },
  budget: { gradient: ['#2dd4bf', '#0d9488', '#0f766e'] as const, shadowColor: '#0d9488' },
  security: { gradient: ['#94a3b8', '#64748b', '#334155'] as const, shadowColor: '#64748b' },
  help: { gradient: ['#f472b6', '#ec4899', '#be185d'] as const, shadowColor: '#ec4899' },
  update: { gradient: ['#38bdf8', '#0284c7', '#0369a1'] as const, shadowColor: '#0284c7' },
  settings: { gradient: ['#818cf8', '#6366f1', '#4338ca'] as const, shadowColor: '#6366f1' },
  backup: { gradient: ['#0ea5e9', '#0284c7', '#0369a1'] as const, shadowColor: '#0284c7' },
  trash: { gradient: ['#f87171', '#ef4444', '#b91c1c'] as const, shadowColor: '#ef4444' },
  delete: { gradient: ['#f87171', '#ef4444', '#b91c1c'] as const, shadowColor: '#ef4444' },
  'google-drive': { gradient: ['#34a853', '#0f9d58', '#0b8043'] as const, shadowColor: '#0f9d58' },
  google: { gradient: ['#4285f4', '#1a73e8', '#174ea6'] as const, shadowColor: '#4285f4' },
  'cloud-upload': { gradient: ['#60a5fa', '#3b82f6', '#1d4ed8'] as const, shadowColor: '#2563eb' },
  'cloud-download': { gradient: ['#fbbf24', '#f59e0b', '#d97706'] as const, shadowColor: '#f59e0b' },
  'cloud-sync': { gradient: ['#38bdf8', '#0284c7', '#0369a1'] as const, shadowColor: '#0284c7' },
  sync: { gradient: ['#2dd4bf', '#0d9488', '#0f766e'] as const, shadowColor: '#0d9488' },
  folder: { gradient: ['#34d399', '#10b981', '#047857'] as const, shadowColor: '#10b981' },
  export: { gradient: ['#818cf8', '#6366f1', '#4338ca'] as const, shadowColor: '#6366f1' },
  import: { gradient: ['#34d399', '#10b981', '#059669'] as const, shadowColor: '#10b981' },
  history: { gradient: ['#fb923c', '#f97316', '#c2410c'] as const, shadowColor: '#f97316' },
  cloud: { gradient: ['#38bdf8', '#0284c7', '#0369a1'] as const, shadowColor: '#0284c7' },
  lock: { gradient: ['#a78bfa', '#7c3aed', '#5b21b6'] as const, shadowColor: '#7c3aed' },
  shield: { gradient: ['#34d399', '#059669', '#047857'] as const, shadowColor: '#059669' },
  alert: { gradient: ['#fbbf24', '#f59e0b', '#d97706'] as const, shadowColor: '#f59e0b' },
};

// ─── 2. MODERN CLEAN (THEME ANCHORED) ────────────────────────────────
const CONFIGS_MODERN: Record<Icon3DName, { gradient: readonly [string, string]; darkGradient: readonly [string, string]; shadowColor: string }> = {
  bank: { gradient: ['#2563eb', '#1d4ed8'] as const, darkGradient: ['#1d4ed8', '#172554'] as const, shadowColor: '#1d4ed8' },
  cash: { gradient: ['#10b981', '#059669'] as const, darkGradient: ['#059669', '#064e3b'] as const, shadowColor: '#059669' },
  wallet: { gradient: ['#7c3aed', '#6d28d9'] as const, darkGradient: ['#6d28d9', '#4c1d95'] as const, shadowColor: '#6d28d9' },
  credit: { gradient: ['#d97706', '#b45309'] as const, darkGradient: ['#b45309', '#78350f'] as const, shadowColor: '#b45309' },
  transfer: { gradient: ['#0284c7', '#0369a1'] as const, darkGradient: ['#0369a1', '#082f49'] as const, shadowColor: '#0369a1' },
  'add-account': { gradient: ['#7c3aed', '#6d28d9'] as const, darkGradient: ['#6d28d9', '#4c1d95'] as const, shadowColor: '#6d28d9' },
  iou: { gradient: ['#6366f1', '#4f46e5'] as const, darkGradient: ['#4f46e5', '#312e81'] as const, shadowColor: '#4f46e5' },
  calendar: { gradient: ['#e11d48', '#be123c'] as const, darkGradient: ['#be123c', '#881337'] as const, shadowColor: '#be123c' },
  filter: { gradient: ['#6366f1', '#4f46e5'] as const, darkGradient: ['#4f46e5', '#312e81'] as const, shadowColor: '#4f46e5' },
  tune: { gradient: ['#7c3aed', '#6d28d9'] as const, darkGradient: ['#6d28d9', '#4c1d95'] as const, shadowColor: '#6d28d9' },
  bell: { gradient: ['#e11d48', '#be123c'] as const, darkGradient: ['#be123c', '#881337'] as const, shadowColor: '#be123c' },
  check: { gradient: ['#10b981', '#059669'] as const, darkGradient: ['#059669', '#064e3b'] as const, shadowColor: '#059669' },
  chart: { gradient: ['#db2777', '#9d174d'] as const, darkGradient: ['#9d174d', '#700c31'] as const, shadowColor: '#db2777' },
  swap: { gradient: ['#0284c7', '#0369a1'] as const, darkGradient: ['#0369a1', '#082f49'] as const, shadowColor: '#0369a1' },
  coins: { gradient: ['#d97706', '#b45309'] as const, darkGradient: ['#b45309', '#78350f'] as const, shadowColor: '#b45309' },
  sparkles: { gradient: ['#9333ea', '#7e22ce'] as const, darkGradient: ['#7e22ce', '#581c87'] as const, shadowColor: '#9333ea' },
  dashboard: { gradient: ['#6366f1', '#4f46e5'] as const, darkGradient: ['#4f46e5', '#312e81'] as const, shadowColor: '#4f46e5' },
  analytics: { gradient: ['#2563eb', '#1d4ed8'] as const, darkGradient: ['#1d4ed8', '#172554'] as const, shadowColor: '#2563eb' },
  groups: { gradient: ['#d97706', '#b45309'] as const, darkGradient: ['#b45309', '#78350f'] as const, shadowColor: '#b45309' },
  categories: { gradient: ['#9333ea', '#7e22ce'] as const, darkGradient: ['#7e22ce', '#581c87'] as const, shadowColor: '#9333ea' },
  schedules: { gradient: ['#dc2626', '#b91c1c'] as const, darkGradient: ['#b91c1c', '#7f1d1d'] as const, shadowColor: '#dc2626' },
  budget: { gradient: ['#0d9488', '#0f766e'] as const, darkGradient: ['#0f766e', '#134e4a'] as const, shadowColor: '#0d9488' },
  security: { gradient: ['#64748b', '#475569'] as const, darkGradient: ['#475569', '#1e293b'] as const, shadowColor: '#64748b' },
  help: { gradient: ['#db2777', '#9d174d'] as const, darkGradient: ['#9d174d', '#700c31'] as const, shadowColor: '#db2777' },
  update: { gradient: ['#0284c7', '#0369a1'] as const, darkGradient: ['#0369a1', '#082f49'] as const, shadowColor: '#0284c7' },
  settings: { gradient: ['#6366f1', '#4f46e5'] as const, darkGradient: ['#4f46e5', '#312e81'] as const, shadowColor: '#4f46e5' },
  backup: { gradient: ['#0284c7', '#0369a1'] as const, darkGradient: ['#0369a1', '#082f49'] as const, shadowColor: '#0284c7' },
  trash: { gradient: ['#ef4444', '#dc2626'] as const, darkGradient: ['#dc2626', '#7f1d1d'] as const, shadowColor: '#dc2626' },
  delete: { gradient: ['#ef4444', '#dc2626'] as const, darkGradient: ['#dc2626', '#7f1d1d'] as const, shadowColor: '#dc2626' },
  'google-drive': { gradient: ['#0f9d58', '#0b8043'] as const, darkGradient: ['#0b8043', '#064e3b'] as const, shadowColor: '#0f9d58' },
  google: { gradient: ['#4285f4', '#1a73e8'] as const, darkGradient: ['#1a73e8', '#174ea6'] as const, shadowColor: '#4285f4' },
  'cloud-upload': { gradient: ['#3b82f6', '#2563eb'] as const, darkGradient: ['#2563eb', '#1e3a8a'] as const, shadowColor: '#2563eb' },
  'cloud-download': { gradient: ['#f59e0b', '#d97706'] as const, darkGradient: ['#d97706', '#92400e'] as const, shadowColor: '#d97706' },
  'cloud-sync': { gradient: ['#0284c7', '#0369a1'] as const, darkGradient: ['#0369a1', '#082f49'] as const, shadowColor: '#0369a1' },
  sync: { gradient: ['#0d9488', '#0f766e'] as const, darkGradient: ['#0f766e', '#134e4a'] as const, shadowColor: '#0d9488' },
  folder: { gradient: ['#10b981', '#059669'] as const, darkGradient: ['#059669', '#064e3b'] as const, shadowColor: '#059669' },
  export: { gradient: ['#6366f1', '#4f46e5'] as const, darkGradient: ['#4f46e5', '#312e81'] as const, shadowColor: '#4f46e5' },
  import: { gradient: ['#10b981', '#059669'] as const, darkGradient: ['#059669', '#064e3b'] as const, shadowColor: '#059669' },
  history: { gradient: ['#f97316', '#ea580c'] as const, darkGradient: ['#ea580c', '#9a3412'] as const, shadowColor: '#ea580c' },
  cloud: { gradient: ['#0284c7', '#0369a1'] as const, darkGradient: ['#0369a1', '#082f49'] as const, shadowColor: '#0369a1' },
  lock: { gradient: ['#7c3aed', '#6d28d9'] as const, darkGradient: ['#6d28d9', '#4c1d95'] as const, shadowColor: '#6d28d9' },
  shield: { gradient: ['#10b981', '#059669'] as const, darkGradient: ['#059669', '#064e3b'] as const, shadowColor: '#059669' },
  alert: { gradient: ['#f59e0b', '#d97706'] as const, darkGradient: ['#d97706', '#78350f'] as const, shadowColor: '#d97706' },
};

// ─── 3. MONOCHROME (BLACK & WHITE / NOIR) ───────────────────────────
const CONFIGS_MONOCHROME: {
  darkGradient: readonly [string, string];
  lightGradient: readonly [string, string];
  glyphColorDark: string;
  glyphColorLight: string;
} = {
  darkGradient: ['#1c1c1e', '#09090b'] as const,
  lightGradient: ['#27272a', '#18181b'] as const,
  glyphColorDark: '#ffffff',
  glyphColorLight: '#ffffff',
};

// ─── 4. NEON CYBER (ELECTRIC LUMINOUS) ───────────────────────────────
const CONFIGS_NEON: Record<Icon3DName, { gradient: readonly [string, string]; shadowColor: string }> = {
  bank: { gradient: ['#00f2fe', '#4facfe'] as const, shadowColor: '#00f2fe' },
  cash: { gradient: ['#00f5a0', '#00d9f5'] as const, shadowColor: '#00f5a0' },
  wallet: { gradient: ['#f72585', '#7209b7'] as const, shadowColor: '#f72585' },
  credit: { gradient: ['#ff9e00', '#ff5400'] as const, shadowColor: '#ff9e00' },
  transfer: { gradient: ['#00b4d8', '#0077b6'] as const, shadowColor: '#00b4d8' },
  'add-account': { gradient: ['#06d6a0', '#118ab2'] as const, shadowColor: '#06d6a0' },
  iou: { gradient: ['#7928ca', '#ff0080'] as const, shadowColor: '#ff0080' },
  calendar: { gradient: ['#ff0054', '#9e0059'] as const, shadowColor: '#ff0054' },
  filter: { gradient: ['#4cc9f0', '#4895ef'] as const, shadowColor: '#4cc9f0' },
  tune: { gradient: ['#b5179e', '#7209b7'] as const, shadowColor: '#b5179e' },
  bell: { gradient: ['#ff1744', '#d50000'] as const, shadowColor: '#ff1744' },
  check: { gradient: ['#00e676', '#00b0ff'] as const, shadowColor: '#00e676' },
  chart: { gradient: ['#ff007f', '#7928ca'] as const, shadowColor: '#ff007f' },
  swap: { gradient: ['#00f2fe', '#4facfe'] as const, shadowColor: '#00f2fe' },
  coins: { gradient: ['#ffd166', '#ff9e00'] as const, shadowColor: '#ffd166' },
  sparkles: { gradient: ['#ff007f', '#00f2fe'] as const, shadowColor: '#00f2fe' },
  dashboard: { gradient: ['#4361ee', '#3f37c9'] as const, shadowColor: '#4361ee' },
  analytics: { gradient: ['#4cc9f0', '#4895ef'] as const, shadowColor: '#4cc9f0' },
  groups: { gradient: ['#ffb703', '#fb8500'] as const, shadowColor: '#ffb703' },
  categories: { gradient: ['#f72585', '#b5179e'] as const, shadowColor: '#f72585' },
  schedules: { gradient: ['#ff0054', '#ff5400'] as const, shadowColor: '#ff0054' },
  budget: { gradient: ['#00f5a0', '#00b4d8'] as const, shadowColor: '#00f5a0' },
  security: { gradient: ['#4895ef', '#3f37c9'] as const, shadowColor: '#4895ef' },
  help: { gradient: ['#ff007f', '#7209b7'] as const, shadowColor: '#ff007f' },
  update: { gradient: ['#00f2fe', '#0077b6'] as const, shadowColor: '#00f2fe' },
  settings: { gradient: ['#4cc9f0', '#4361ee'] as const, shadowColor: '#4cc9f0' },
  backup: { gradient: ['#00f2fe', '#0077b6'] as const, shadowColor: '#00f2fe' },
  trash: { gradient: ['#ff0844', '#ffb199'] as const, shadowColor: '#ff0844' },
  delete: { gradient: ['#ff0844', '#ffb199'] as const, shadowColor: '#ff0844' },
  'google-drive': { gradient: ['#00f5a0', '#00d9f5'] as const, shadowColor: '#00f5a0' },
  google: { gradient: ['#00f2fe', '#4facfe'] as const, shadowColor: '#00f2fe' },
  'cloud-upload': { gradient: ['#00f2fe', '#4facfe'] as const, shadowColor: '#00f2fe' },
  'cloud-download': { gradient: ['#ffd166', '#ff9e00'] as const, shadowColor: '#ffd166' },
  'cloud-sync': { gradient: ['#00f2fe', '#0077b6'] as const, shadowColor: '#00f2fe' },
  sync: { gradient: ['#06d6a0', '#118ab2'] as const, shadowColor: '#06d6a0' },
  folder: { gradient: ['#00f5a0', '#00d9f5'] as const, shadowColor: '#00f5a0' },
  export: { gradient: ['#4361ee', '#3f37c9'] as const, shadowColor: '#4361ee' },
  import: { gradient: ['#00f5a0', '#00d9f5'] as const, shadowColor: '#00f5a0' },
  history: { gradient: ['#ff9e00', '#ff5400'] as const, shadowColor: '#ff9e00' },
  cloud: { gradient: ['#00f2fe', '#0077b6'] as const, shadowColor: '#00f2fe' },
  lock: { gradient: ['#b5179e', '#7209b7'] as const, shadowColor: '#b5179e' },
  shield: { gradient: ['#00e676', '#00b0ff'] as const, shadowColor: '#00e676' },
  alert: { gradient: ['#ffd166', '#ff9e00'] as const, shadowColor: '#ffd166' },
};

// ─── 5. PASTEL SOFT (CALMING AESTHETIC) ──────────────────────────────
const CONFIGS_PASTEL: Record<Icon3DName, { gradient: readonly [string, string]; glyphColor: string; shadowColor: string }> = {
  bank: { gradient: ['#bfdbfe', '#93c5fd'] as const, glyphColor: '#1e3a8a', shadowColor: '#93c5fd' },
  cash: { gradient: ['#bbf7d0', '#86efac'] as const, glyphColor: '#14532d', shadowColor: '#86efac' },
  wallet: { gradient: ['#e9d5ff', '#d8b4fe'] as const, glyphColor: '#581c87', shadowColor: '#d8b4fe' },
  credit: { gradient: ['#fed7aa', '#fdba74'] as const, glyphColor: '#7c2d12', shadowColor: '#fdba74' },
  transfer: { gradient: ['#bae6fd', '#7dd3fc'] as const, glyphColor: '#075985', shadowColor: '#7dd3fc' },
  'add-account': { gradient: ['#99f6e4', '#5eead4'] as const, glyphColor: '#134e4a', shadowColor: '#5eead4' },
  iou: { gradient: ['#c7d2fe', '#a5b4fc'] as const, glyphColor: '#312e81', shadowColor: '#a5b4fc' },
  calendar: { gradient: ['#fecdd3', '#fda4af'] as const, glyphColor: '#881337', shadowColor: '#fda4af' },
  filter: { gradient: ['#c7d2fe', '#a5b4fc'] as const, glyphColor: '#312e81', shadowColor: '#a5b4fc' },
  tune: { gradient: ['#ddd6fe', '#c4b5fd'] as const, glyphColor: '#4c1d95', shadowColor: '#c4b5fd' },
  bell: { gradient: ['#fecdd3', '#fb7185'] as const, glyphColor: '#881337', shadowColor: '#fb7185' },
  check: { gradient: ['#bbf7d0', '#86efac'] as const, glyphColor: '#14532d', shadowColor: '#86efac' },
  chart: { gradient: ['#fbcfe8', '#f472b6'] as const, glyphColor: '#831843', shadowColor: '#f472b6' },
  swap: { gradient: ['#bae6fd', '#7dd3fc'] as const, glyphColor: '#075985', shadowColor: '#7dd3fc' },
  coins: { gradient: ['#fef08a', '#fde047'] as const, glyphColor: '#713f12', shadowColor: '#fde047' },
  sparkles: { gradient: ['#fbcfe8', '#ddd6fe'] as const, glyphColor: '#581c87', shadowColor: '#ddd6fe' },
  dashboard: { gradient: ['#c7d2fe', '#a5b4fc'] as const, glyphColor: '#312e81', shadowColor: '#a5b4fc' },
  analytics: { gradient: ['#bfdbfe', '#93c5fd'] as const, glyphColor: '#1e3a8a', shadowColor: '#93c5fd' },
  groups: { gradient: ['#fed7aa', '#fdba74'] as const, glyphColor: '#7c2d12', shadowColor: '#fdba74' },
  categories: { gradient: ['#e9d5ff', '#d8b4fe'] as const, glyphColor: '#581c87', shadowColor: '#d8b4fe' },
  schedules: { gradient: ['#fecdd3', '#fda4af'] as const, glyphColor: '#881337', shadowColor: '#fda4af' },
  budget: { gradient: ['#99f6e4', '#5eead4'] as const, glyphColor: '#134e4a', shadowColor: '#5eead4' },
  security: { gradient: ['#e2e8f0', '#cbd5e1'] as const, glyphColor: '#334155', shadowColor: '#cbd5e1' },
  help: { gradient: ['#fbcfe8', '#f472b6'] as const, glyphColor: '#831843', shadowColor: '#f472b6' },
  update: { gradient: ['#bae6fd', '#7dd3fc'] as const, glyphColor: '#075985', shadowColor: '#7dd3fc' },
  settings: { gradient: ['#ddd6fe', '#c4b5fd'] as const, glyphColor: '#4c1d95', shadowColor: '#c4b5fd' },
  backup: { gradient: ['#bae6fd', '#7dd3fc'] as const, glyphColor: '#075985', shadowColor: '#7dd3fc' },
  trash: { gradient: ['#fecaca', '#fca5a5'] as const, glyphColor: '#991b1b', shadowColor: '#fca5a5' },
  delete: { gradient: ['#fecaca', '#fca5a5'] as const, glyphColor: '#991b1b', shadowColor: '#fca5a5' },
  'google-drive': { gradient: ['#bbf7d0', '#86efac'] as const, glyphColor: '#14532d', shadowColor: '#86efac' },
  google: { gradient: ['#bfdbfe', '#93c5fd'] as const, glyphColor: '#1e3a8a', shadowColor: '#93c5fd' },
  'cloud-upload': { gradient: ['#bfdbfe', '#93c5fd'] as const, glyphColor: '#1e3a8a', shadowColor: '#93c5fd' },
  'cloud-download': { gradient: ['#fed7aa', '#fdba74'] as const, glyphColor: '#7c2d12', shadowColor: '#fdba74' },
  'cloud-sync': { gradient: ['#bae6fd', '#7dd3fc'] as const, glyphColor: '#075985', shadowColor: '#7dd3fc' },
  sync: { gradient: ['#99f6e4', '#5eead4'] as const, glyphColor: '#134e4a', shadowColor: '#5eead4' },
  folder: { gradient: ['#bbf7d0', '#86efac'] as const, glyphColor: '#14532d', shadowColor: '#86efac' },
  export: { gradient: ['#c7d2fe', '#a5b4fc'] as const, glyphColor: '#312e81', shadowColor: '#a5b4fc' },
  import: { gradient: ['#bbf7d0', '#86efac'] as const, glyphColor: '#14532d', shadowColor: '#86efac' },
  history: { gradient: ['#fed7aa', '#fdba74'] as const, glyphColor: '#7c2d12', shadowColor: '#fdba74' },
  cloud: { gradient: ['#bae6fd', '#7dd3fc'] as const, glyphColor: '#075985', shadowColor: '#7dd3fc' },
  lock: { gradient: ['#ddd6fe', '#c4b5fd'] as const, glyphColor: '#4c1d95', shadowColor: '#c4b5fd' },
  shield: { gradient: ['#bbf7d0', '#86efac'] as const, glyphColor: '#14532d', shadowColor: '#86efac' },
  alert: { gradient: ['#fef08a', '#fde047'] as const, glyphColor: '#713f12', shadowColor: '#fde047' },
};

const getSizeDimension = (size: Icon3DSize): { dim: number; iconSize: number; radius: number } => {
  if (typeof size === 'number') {
    return { dim: size, iconSize: Math.round(size * 0.52), radius: Math.round(size * 0.28) };
  }
  switch (size) {
    case 'xsmall':
      return { dim: 22, iconSize: 13, radius: 6.5 };
    case 'small':
      return { dim: 28, iconSize: 16, radius: 8 };
    case 'medium':
      return { dim: 38, iconSize: 21, radius: 11 };
    case 'large':
      return { dim: 48, iconSize: 26, radius: 14 };
    case 'xlarge':
      return { dim: 58, iconSize: 32, radius: 16 };
    default:
      return { dim: 38, iconSize: 21, radius: 11 };
  }
};

export const AppIcon3D: React.FC<Icon3DProps> = React.memo(function AppIcon3D({
  name,
  size = 'medium',
  shape = 'squircle',
  showModalIndicator = false,
  style,
  customGradient,
  customColor,
  customIcon,
  customGlyphColor,
  overrideTheme,
}: Icon3DProps) {
  const { isDark, iconTheme: globalIconTheme } = useAppTheme();
  const activeTheme: IconTheme = overrideTheme || globalIconTheme || 'MODERN_CLEAN';

  const resolved = customIcon || BASE_ICONS[name as Icon3DName] || name;
  const iconName = ((resolved === 'trash' || resolved === 'delete') ? 'trash-can-outline' : (resolved || 'star')) as string;
  const glyphMap = (MaterialCommunityIcons as { glyphMap?: Record<string, unknown> })?.glyphMap;
  const usesCategoryFallback = isCustomIcon(iconName) || Boolean(glyphMap && !(iconName in glyphMap));
  const { dim, iconSize, radius } = useMemo(() => getSizeDimension(size), [size]);
  const borderRadius = shape === 'circle' ? dim / 2 : radius;

  // Compute theme gradient and styles
  const { gradientColors, shadowColor, glyphColor, is3DGlossy } = useMemo(() => {
    if (customGradient) {
      return {
        gradientColors: customGradient,
        shadowColor: isDark ? '#000000' : '#4f46e5',
        glyphColor: customGlyphColor || '#ffffff',
        is3DGlossy: activeTheme === 'VIBRANT_3D',
      };
    }

    if (customColor) {
      if (activeTheme === 'MONOCHROME') {
        return {
          gradientColors: isDark ? CONFIGS_MONOCHROME.darkGradient : CONFIGS_MONOCHROME.lightGradient,
          shadowColor: '#000000',
          glyphColor: customGlyphColor || (isDark ? CONFIGS_MONOCHROME.glyphColorDark : CONFIGS_MONOCHROME.glyphColorLight),
          is3DGlossy: false,
        };
      }
      if (activeTheme === 'VIBRANT_3D') {
        return {
          gradientColors: [adjustHex(customColor, 40), customColor, adjustHex(customColor, -40)] as const,
          shadowColor: customColor,
          glyphColor: customGlyphColor || '#ffffff',
          is3DGlossy: true,
        };
      }
      if (activeTheme === 'NEON_CYBER') {
        return {
          gradientColors: [adjustHex(customColor, 45), customColor] as const,
          shadowColor: customColor,
          glyphColor: customGlyphColor || '#ffffff',
          is3DGlossy: false,
        };
      }
      if (activeTheme === 'PASTEL_SOFT') {
        return {
          gradientColors: [adjustHex(customColor, 120), adjustHex(customColor, 90)] as const,
          shadowColor: adjustHex(customColor, 80),
          glyphColor: customGlyphColor || adjustHex(customColor, -65),
          is3DGlossy: false,
        };
      }
      // MODERN_CLEAN with customColor
      return {
        gradientColors: isDark
          ? [customColor, adjustHex(customColor, -50)] as const
          : [adjustHex(customColor, 15), adjustHex(customColor, -25)] as const,
        shadowColor: isDark ? '#000000' : customColor,
        glyphColor: customGlyphColor || '#ffffff',
        is3DGlossy: false,
      };
    }

    if (activeTheme === 'VIBRANT_3D') {
      const cfg = CONFIGS_3D[name as Icon3DName] || {
        gradient: ['#818cf8', '#6366f1', '#4338ca'] as const,
        shadowColor: '#6366f1',
      };
      return {
        gradientColors: cfg.gradient,
        shadowColor: cfg.shadowColor,
        glyphColor: customGlyphColor || '#ffffff',
        is3DGlossy: true,
      };
    }

    if (activeTheme === 'MONOCHROME') {
      return {
        gradientColors: isDark ? CONFIGS_MONOCHROME.darkGradient : CONFIGS_MONOCHROME.lightGradient,
        shadowColor: '#000000',
        glyphColor: customGlyphColor || (isDark ? CONFIGS_MONOCHROME.glyphColorDark : CONFIGS_MONOCHROME.glyphColorLight),
        is3DGlossy: false,
      };
    }

    if (activeTheme === 'NEON_CYBER') {
      const cfg = CONFIGS_NEON[name as Icon3DName] || {
        gradient: ['#00f2fe', '#4facfe'] as const,
        shadowColor: '#00f2fe',
      };
      return {
        gradientColors: cfg.gradient,
        shadowColor: cfg.shadowColor,
        glyphColor: customGlyphColor || '#ffffff',
        is3DGlossy: false,
      };
    }

    if (activeTheme === 'PASTEL_SOFT') {
      const cfg = CONFIGS_PASTEL[name as Icon3DName] || {
        gradient: ['#bfdbfe', '#93c5fd'] as const,
        glyphColor: '#1e3a8a',
        shadowColor: '#93c5fd',
      };
      return {
        gradientColors: cfg.gradient,
        shadowColor: cfg.shadowColor,
        glyphColor: customGlyphColor || cfg.glyphColor,
        is3DGlossy: false,
      };
    }

    // Default: MODERN_CLEAN
    const cfg = CONFIGS_MODERN[name as Icon3DName] || {
      gradient: ['#6366f1', '#4f46e5'] as const,
      darkGradient: ['#4f46e5', '#312e81'] as const,
      shadowColor: '#4f46e5',
    };
    return {
      gradientColors: isDark ? cfg.darkGradient : cfg.gradient,
      shadowColor: isDark ? '#000000' : cfg.shadowColor,
      glyphColor: customGlyphColor || '#ffffff',
      is3DGlossy: false,
    };
  }, [activeTheme, name, customGradient, customColor, customGlyphColor, isDark]);

  return (
    <View
      style={[
        styles.outerContainer,
        {
          width: dim,
          height: dim,
          borderRadius,
          shadowColor,
          shadowOpacity: is3DGlossy ? 0.32 : isDark ? 0.35 : 0.16,
          elevation: is3DGlossy ? 4 : 2,
        },
        style,
      ]}
    >
      <LinearGradient
        colors={gradientColors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.gradientBody,
          {
            borderRadius,
            borderColor:
              activeTheme === 'MONOCHROME'
                ? isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.15)'
                : isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.4)',
          },
        ]}
      >
        {/* Specular 3D Gloss Highlight for VIBRANT_3D */}
        {is3DGlossy && (
          <LinearGradient
            colors={['rgba(255, 255, 255, 0.55)', 'rgba(255, 255, 255, 0.05)']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={[
              styles.specularGloss,
              { borderTopLeftRadius: borderRadius - 1, borderTopRightRadius: borderRadius - 1 },
            ]}
          />
        )}

        {/* Ambient Bottom Depth Shadow for VIBRANT_3D */}
        {is3DGlossy && (
          <View
            style={[
              styles.bottomDepthShadow,
              { borderBottomLeftRadius: borderRadius - 1, borderBottomRightRadius: borderRadius - 1 },
            ]}
          />
        )}

        {/* Embossed Drop Shadow Glyph for VIBRANT_3D */}
        {is3DGlossy && !usesCategoryFallback && (
          <MaterialCommunityIcons
            name={iconName as any}
            size={iconSize}
            color="rgba(0, 0, 0, 0.35)"
            style={[styles.glyphLayer, { transform: [{ translateY: 1 }, { translateX: 0.5 }] }]}
          />
        )}

        {/* Primary Foreground Glyph (supports custom photo & legacy emoji icons safely) */}
        {usesCategoryFallback ? (
          <CategoryIcon
            icon={iconName}
            size={iconSize}
            color={glyphColor}
            fallback="tag-outline"
          />
        ) : (
          <MaterialCommunityIcons
            name={iconName as any}
            size={iconSize}
            color={glyphColor}
          />
        )}

        {/* Modal Indicator (Tiny diagonal arrow badge on bottom-right) */}
        {showModalIndicator && (
          <View style={styles.modalIndicatorBadge}>
            <MaterialCommunityIcons
              name="arrow-top-right"
              size={Math.max(8, Math.round(iconSize * 0.45))}
              color="#ffffff"
            />
          </View>
        )}
      </LinearGradient>
    </View>
  );
});

const styles = StyleSheet.create({
  outerContainer: {
    shadowOffset: { width: 0, height: 1.5 },
    shadowRadius: 3.5,
    elevation: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  gradientBody: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    overflow: 'hidden',
  },
  specularGloss: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '48%',
  },
  bottomDepthShadow: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '30%',
    backgroundColor: 'rgba(0, 0, 0, 0.15)',
  },
  glyphLayer: {
    position: 'absolute',
  },
  modalIndicatorBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    borderRadius: 5,
    padding: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default AppIcon3D;
