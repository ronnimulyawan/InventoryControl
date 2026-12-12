// src/lib/forecasting.ts
// Advanced Forecasting Engine: Exponential Smoothing (SES) and Days of Supply (DOS)

import type { LedgerEntry } from './db';

export interface SESForecastResult {
  forecastDaily: number;
  forecast30d: number;
  alpha: number;
  model: 'SES';
}

/**
 * Calculates Exponential Smoothing (SES) forecast from ledger entries.
 *
 * SES formula: S_t = alpha * Y_t + (1 - alpha) * S_{t-1}
 *
 * @param ledgerEntries - Array of ledger entries with qtyIn and timestamp
 * @param alpha - Smoothing parameter (0 < alpha <= 1), default 0.3 (good for intermittent demand)
 * @param periods - Number of periods to forecast ahead, default 1
 * @returns Forecast result with daily and 30-day forecasts
 */
const SES_WINDOW_DAYS = 90;
const MS_PER_DAY = 86400000;

function jakartaDateStr(input: Date | string): string {
  const d = input instanceof Date ? input : new Date(input);
  if (isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function dateOnlyMs(s: string): number {
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function calculateExponentialSmoothingForecast(
  ledgerEntries: LedgerEntry[],
  alpha: number = 0.3,
  periods: number = 1
): SESForecastResult {
  // Validate alpha
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha > 1) {
    throw new Error('Alpha must be between 0 and 1 (exclusive of 0)');
  }

  // Aggregate outbound demand by CALENDAR DAY (Asia/Jakarta) over the
  // trailing 90 days, including zero-demand days. (Treating each ledger
  // transaction as a "day" badly distorts the daily forecast.)
  const endMs = dateOnlyMs(jakartaDateStr(new Date()));
  const startMs = endMs - (SES_WINDOW_DAYS - 1) * MS_PER_DAY;

  const daily = new Map<string, number>();
  for (const entry of ledgerEntries) {
    if (entry.qtyIn >= 0 || !entry.timestamp) continue;
    const t = new Date(entry.timestamp).getTime();
    if (!Number.isFinite(t)) continue;
    const day = jakartaDateStr(new Date(t));
    const dayMs = dateOnlyMs(day);
    if (isNaN(dayMs) || dayMs < startMs || dayMs > endMs) continue;
    daily.set(day, (daily.get(day) || 0) + Math.abs(entry.qtyIn));
  }

  const series: number[] = [];
  for (let ms = startMs; ms <= endMs; ms += MS_PER_DAY) {
    const key = new Date(ms).toISOString().slice(0, 10);
    series.push(daily.get(key) || 0);
  }

  // SES over daily totals (flat forecast = final level).
  let S = series[0] ?? 0;
  for (let i = 1; i < series.length; i++) {
    S = alpha * series[i] + (1 - alpha) * S;
  }

  const forecastDaily = S;
  const forecast30d = forecastDaily * 30 * periods;

  return {
    forecastDaily: Number(forecastDaily.toFixed(4)),
    forecast30d: Number(forecast30d.toFixed(4)),
    alpha,
    model: 'SES',
  };
}

/**
 * Calculates Days of Supply (DOS) from current stock and daily forecast.
 *
 * @param currentStock - Current available stock quantity
 * @param forecastDaily - Daily demand forecast
 * @returns Days of supply rounded to 1 decimal place, or 999 if forecastDaily <= 0
 */
export function calculateDaysOfSupply(currentStock: number, forecastDaily: number): number {
  if (forecastDaily <= 0) {
    return 999; // Effectively infinite supply
  }

  const dos = currentStock / forecastDaily;
  return Math.round(dos * 10) / 10; // Round to 1 decimal place
}