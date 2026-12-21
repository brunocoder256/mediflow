import { describe, expect, it } from 'vitest';
import {
  daysUntil,
  formatBillingDate,
  getNextBillingDate,
  getPaidAccessEndsAt,
  getTrialEndsAt,
} from '../billing';

describe('billing cycle', () => {
  it('uses 01/01/2027 as the first billing date', () => {
    expect(formatBillingDate(getNextBillingDate('2026-12-20T10:00:00.000Z'))).toBe('01/01/2027');
    expect(formatBillingDate(getTrialEndsAt('2026-12-31T23:59:00.000Z'))).toBe('01/01/2027');
  });

  it('rolls to the next 1st of the month after the billing date', () => {
    expect(formatBillingDate(getNextBillingDate('2027-01-01T00:00:00.000Z'))).toBe('01/02/2027');
    expect(formatBillingDate(getNextBillingDate('2027-01-15T10:00:00.000Z'))).toBe('01/02/2027');
  });

  it('counts days remaining until the billing cycle', () => {
    expect(daysUntil('2027-01-01T00:00:00.000Z', '2026-12-20T12:00:00.000Z')).toBe(12);
    expect(daysUntil('2027-01-01T00:00:00.000Z', '2027-01-02T00:00:00.000Z')).toBe(0);
  });

  it('aligns paid access to the 1st of the month', () => {
    expect(formatBillingDate(getPaidAccessEndsAt(1, '2026-12-20T10:00:00.000Z'))).toBe('01/02/2027');
    expect(formatBillingDate(getPaidAccessEndsAt(12, '2026-12-20T10:00:00.000Z'))).toBe('01/01/2028');
  });

  it('formats billing dates as dd/mm/yyyy', () => {
    expect(formatBillingDate('2027-01-01T00:00:00.000Z')).toBe('01/01/2027');
    expect(formatBillingDate(null)).toBe('—');
  });
});
