import type { CSSProperties } from 'react';

/**
 * Unified Civic Precision chart palette and Recharts tooltip styles.
 */
export const CHART_COLORS = {
  primary: '#1D4ED8',   // Civic Blue
  navy: '#0B192C',      // Deep Ink Navy
  teal: '#0F766E',      // Institutional Teal
  emerald: '#059669',   // Positive / Integral
  amber: '#D97706',     // Warning / Attention
  rose: '#DC2626',      // Critical / Alert
  slate: '#475569',     // Neutral Slate
  muted: '#94A3B8',     // Secondary Axis / Muted
} as const;

export const CHART_SERIES_PALETTE = [
  CHART_COLORS.primary,
  CHART_COLORS.teal,
  CHART_COLORS.amber,
  CHART_COLORS.navy,
  CHART_COLORS.emerald,
  CHART_COLORS.slate,
];

export const CHART_TOOLTIP_STYLE: CSSProperties = {
  backgroundColor: '#FFFFFF',
  borderColor: '#E2E8F0',
  borderRadius: '10px',
  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
  fontSize: '12px',
  color: '#0F172A',
  fontVariantNumeric: 'tabular-nums',
};
