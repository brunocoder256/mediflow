import { describe, expect, it } from 'vitest';
import { PLANS, annualPrice, formatPlanPrice, getPlan, planAnnualPrice } from '../plans';

describe('plan pricing', () => {
  it('uses the updated monthly prices', () => {
    expect(PLANS.map((plan) => plan.price)).toEqual([40000, 70000, 200000]);
  });

  it('calculates annual prices as 12 monthly payments', () => {
    expect(annualPrice(40000)).toBe(480000);
    expect(annualPrice(70000)).toBe(840000);
    expect(annualPrice(200000)).toBe(2400000);
    expect(planAnnualPrice('enterprise')).toBe(2400000);
  });

  it('formats monthly and annual prices in UGX', () => {
    expect(formatPlanPrice(getPlan('starter').price)).toBe('UGX 40,000');
    expect(formatPlanPrice(planAnnualPrice('pro'))).toBe('UGX 840,000');
  });
});
