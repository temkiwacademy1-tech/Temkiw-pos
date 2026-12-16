import type { TableState } from '../types.ts';

export function getElapsedMs(table: TableState, now: number): number {
  if (table.status === 'running' && table.startedAt !== null) {
    return Math.max(0, table.accumulatedMs + (now - table.startedAt));
  }
  return Math.max(0, table.accumulatedMs);
}

export function calculateTableFee(
  durationMs: number,
  hourlyRate: number,
  minimumMinutes = 0,
  roundingStepBaht = 1
): number {
  if (!Number.isFinite(durationMs) || !Number.isFinite(hourlyRate) || durationMs <= 0 || hourlyRate <= 0) {
    return 0;
  }
  const elapsedMinutes = durationMs / 60000;
  const safeMin = Number.isFinite(minimumMinutes) && minimumMinutes > 0 ? minimumMinutes : 0;
  const billableMinutes = safeMin > 0 ? Math.max(elapsedMinutes, safeMin) : elapsedMinutes;
  const rawFee = (billableMinutes / 60) * hourlyRate;
  const step = Number.isFinite(roundingStepBaht) && roundingStepBaht > 1 ? roundingStepBaht : 1;
  if (step === 1) {
    return Math.max(1, Math.round(rawFee));
  }
  return Math.max(step, Math.ceil(rawFee / step) * step);
}

export function formatDurationHms(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((n) => String(n).padStart(2, '0')).join(':');
}

export function formatDurationThai(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const totalMinutes = Math.max(1, Math.round(safeMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) {
    return `${hours} ชม. ${minutes} นาที`;
  }
  if (hours > 0) {
    return `${hours} ชม.`;
  }
  return `${minutes} นาที`;
}

export function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatCurrencyInt(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('th-TH', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatDateTimeThai(epochMs: number): string {
  const safeMs = Number.isFinite(epochMs) && epochMs > 0 ? epochMs : Date.now();
  return new Intl.DateTimeFormat('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(safeMs));
}

export function formatTimeShort(epochMs: number): string {
  const safeMs = Number.isFinite(epochMs) && epochMs > 0 ? epochMs : Date.now();
  return new Intl.DateTimeFormat('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(safeMs));
}
