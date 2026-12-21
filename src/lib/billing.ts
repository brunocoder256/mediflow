export const BILLING_CYCLE_START = "2027-01-01T00:00:00.000Z";

const MS_PER_DAY = 86_400_000;

function toUTCDate(value: string | Date): Date {
  return value instanceof Date ? new Date(value.getTime()) : new Date(value);
}

function monthStartUTC(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function addMonthsUTC(date: Date, months: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
}

export function getFirstBillingDate(): Date {
  return new Date(BILLING_CYCLE_START);
}

export function getCurrentBillingDate(from: string | Date = new Date()): Date {
  const anchor = getFirstBillingDate();
  const boundary = monthStartUTC(toUTCDate(from));
  return boundary < anchor ? anchor : boundary;
}

export function getNextBillingDate(from: string | Date = new Date()): Date {
  const value = toUTCDate(from);
  if (value < getFirstBillingDate()) return getFirstBillingDate();
  return addMonthsUTC(getCurrentBillingDate(value), 1);
}

export function getTrialEndsAt(from: string | Date = new Date()): Date {
  return getNextBillingDate(from);
}

export function getPaidAccessEndsAt(months: number, from: string | Date = new Date()): Date {
  const cycles = Math.max(1, Math.floor(months));
  const current = getCurrentBillingDate(from);
  return addMonthsUTC(current, cycles);
}

export function daysUntil(date: string | Date, from: string | Date = new Date()): number {
  const target = toUTCDate(date).getTime();
  const start = toUTCDate(from).getTime();
  if (!Number.isFinite(target) || !Number.isFinite(start)) return 0;
  return Math.max(0, Math.ceil((target - start) / MS_PER_DAY));
}

export function formatBillingDate(date: string | Date | null | undefined): string {
  if (!date) return "—";
  const value = toUTCDate(date);
  if (Number.isNaN(value.getTime())) return "—";
  const day = String(value.getUTCDate()).padStart(2, "0");
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${value.getUTCFullYear()}`;
}
