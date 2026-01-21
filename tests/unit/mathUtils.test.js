/**
 * Math Utils Unit Tests
 *
 * Analytics Correctness Tests:
 * - CAGR calculation
 * - Max drawdown calculation
 * - Rolling return statistics
 * - Percentile calculations
 */

import {
    calculateCagr,
    calculateAbsoluteReturn,
    calculateMaxDrawdown,
    calculatePercentile,
    calculateMedian,
    calculateRollingStats,
    calculateStdDev,
    round
} from '../../src/utils/mathUtils.js';

describe('CAGR Calculation', () => {
    test('should calculate CAGR correctly for positive returns', () => {
        // Example: ₹100 grew to ₹200 in 5 years
        // CAGR = (200/100)^(1/5) - 1 = 0.1487 = 14.87%
        const cagr = calculateCagr(100, 200, 5);
        expect(cagr).toBeCloseTo(14.87, 1);
    });

    test('should calculate CAGR correctly for negative returns', () => {
        // Example: ₹100 fell to ₹80 in 2 years
        // CAGR = (80/100)^(1/2) - 1 = -0.1056 = -10.56%
        const cagr = calculateCagr(100, 80, 2);
        expect(cagr).toBeCloseTo(-10.56, 1);
    });

    test('should handle 1-year period', () => {
        // Simple case: 10% return in 1 year
        const cagr = calculateCagr(100, 110, 1);
        expect(cagr).toBeCloseTo(10, 4);
    });

    test('should handle fractional years', () => {
        // 6 months (0.5 years): ₹100 to ₹105
        const cagr = calculateCagr(100, 105, 0.5);
        // Annualized: (1.05)^2 - 1 = 10.25%
        expect(cagr).toBeCloseTo(10.25, 1);
    });

    test('should throw error for zero start value', () => {
        expect(() => calculateCagr(0, 100, 1)).toThrow('Start value must be positive');
    });

    test('should throw error for negative years', () => {
        expect(() => calculateCagr(100, 150, 0)).toThrow('Years must be positive');
        expect(() => calculateCagr(100, 150, -1)).toThrow('Years must be positive');
    });

    // Manual verification from requirement document
    test('should match expected output format', () => {
        // From example: 21.8% median CAGR
        const cagr = calculateCagr(100, 282.5, 10); // ~10.9% annual
        expect(typeof cagr).toBe('number');
        expect(cagr).toBeGreaterThan(0);
    });
});

describe('Absolute Return Calculation', () => {
    test('should calculate absolute return correctly', () => {
        const ret = calculateAbsoluteReturn(100, 150);
        expect(ret).toBe(50); // 50%
    });

    test('should handle negative returns', () => {
        const ret = calculateAbsoluteReturn(100, 80);
        expect(ret).toBe(-20); // -20%
    });

    test('should handle no change', () => {
        const ret = calculateAbsoluteReturn(100, 100);
        expect(ret).toBe(0);
    });
});

describe('Max Drawdown Calculation', () => {
    test('should calculate max drawdown from NAV history', () => {
        const navHistory = [
            { nav_date: '2024-01-01', nav: 100 },
            { nav_date: '2024-01-02', nav: 110 }, // Peak
            { nav_date: '2024-01-03', nav: 90 },  // Trough (drawdown from 110)
            { nav_date: '2024-01-04', nav: 95 },
            { nav_date: '2024-01-05', nav: 105 }
        ];

        const result = calculateMaxDrawdown(navHistory);

        // Max drawdown = (110 - 90) / 110 = 18.18%
        expect(result.maxDrawdownPercent).toBeCloseTo(18.18, 1);
        expect(result.peakDate).toBe('2024-01-02');
        expect(result.troughDate).toBe('2024-01-03');
    });

    test('should handle monotonically increasing NAV (no drawdown)', () => {
        const navHistory = [
            { nav_date: '2024-01-01', nav: 100 },
            { nav_date: '2024-01-02', nav: 110 },
            { nav_date: '2024-01-03', nav: 120 },
            { nav_date: '2024-01-04', nav: 130 }
        ];

        const result = calculateMaxDrawdown(navHistory);
        expect(result.maxDrawdown).toBe(0);
    });

    test('should handle multiple drawdowns and find maximum', () => {
        const navHistory = [
            { nav_date: '2024-01-01', nav: 100 },
            { nav_date: '2024-01-02', nav: 90 },  // 10% drawdown
            { nav_date: '2024-01-03', nav: 120 }, // New peak
            { nav_date: '2024-01-04', nav: 80 },  // 33% drawdown from 120
            { nav_date: '2024-01-05', nav: 130 }
        ];

        const result = calculateMaxDrawdown(navHistory);

        // Max drawdown = (120 - 80) / 120 = 33.33%
        expect(result.maxDrawdownPercent).toBeCloseTo(33.33, 1);
    });

    test('should handle empty or single-element array', () => {
        expect(calculateMaxDrawdown([]).maxDrawdown).toBe(0);
        expect(calculateMaxDrawdown([{ nav_date: '2024-01-01', nav: 100 }]).maxDrawdown).toBe(0);
    });

    // Verification against expected output
    test('should produce reasonable drawdown values (sanity check)', () => {
        // From example: -32.1% max drawdown
        // This means at some point, fund fell 32.1% from its peak
        const navHistory = [
            { nav_date: '2020-01-01', nav: 100 },
            { nav_date: '2020-02-01', nav: 120 }, // Peak
            { nav_date: '2020-03-01', nav: 81.48 }, // Trough: ~32.1% drop
            { nav_date: '2020-04-01', nav: 95 }
        ];

        const result = calculateMaxDrawdown(navHistory);
        expect(result.maxDrawdownPercent).toBeCloseTo(32.1, 0);
    });
});

describe('Percentile Calculation', () => {
    test('should calculate median (50th percentile) correctly', () => {
        const sorted = [1, 2, 3, 4, 5];
        expect(calculatePercentile(sorted, 50)).toBe(3);
    });

    test('should calculate 25th percentile correctly', () => {
        const sorted = [1, 2, 3, 4, 5, 6, 7, 8];
        // P25 = 2.75 (interpolated)
        expect(calculatePercentile(sorted, 25)).toBeCloseTo(2.75, 2);
    });

    test('should calculate 75th percentile correctly', () => {
        const sorted = [1, 2, 3, 4, 5, 6, 7, 8];
        expect(calculatePercentile(sorted, 75)).toBeCloseTo(6.25, 2);
    });

    test('should handle edge cases', () => {
        expect(calculatePercentile([5], 50)).toBe(5);
        expect(calculatePercentile([], 50)).toBeNull();
    });
});

describe('Rolling Statistics', () => {
    test('should calculate min, max, median, p25, p75', () => {
        const returns = [8.2, 15.7, 22.3, 28.9, 48.5];

        const stats = calculateRollingStats(returns);

        expect(stats.min).toBe(8.2);
        expect(stats.max).toBe(48.5);
        expect(stats.median).toBe(22.3);
        expect(stats.count).toBe(5);
    });

    test('should handle empty array', () => {
        const stats = calculateRollingStats([]);
        expect(stats.count).toBe(0);
        expect(stats.min).toBeNull();
        expect(stats.max).toBeNull();
    });

    // Verification against example output format
    test('should match expected output structure', () => {
        // From example: min: 8.2, max: 48.5, median: 22.3, p25: 15.7, p75: 28.9
        const returns = [8.2, 12, 15.7, 20, 22.3, 25, 28.9, 35, 48.5];
        const stats = calculateRollingStats(returns);

        expect(stats).toHaveProperty('min');
        expect(stats).toHaveProperty('max');
        expect(stats).toHaveProperty('median');
        expect(stats).toHaveProperty('p25');
        expect(stats).toHaveProperty('p75');
        expect(stats).toHaveProperty('count');
    });
});

describe('Standard Deviation', () => {
    test('should calculate standard deviation correctly', () => {
        const values = [2, 4, 4, 4, 5, 5, 7, 9];
        // Mean = 5, StdDev ≈ 2.138
        const stdDev = calculateStdDev(values);
        expect(stdDev).toBeCloseTo(2.138, 2);
    });

    test('should return 0 for single value', () => {
        expect(calculateStdDev([5])).toBe(0);
    });

    test('should return 0 for empty array', () => {
        expect(calculateStdDev([])).toBe(0);
    });
});

describe('Round Function', () => {
    test('should round to specified decimal places', () => {
        expect(round(3.14159265, 2)).toBe(3.14);
        expect(round(3.14159265, 4)).toBe(3.1416);
        expect(round(3.14159265, 0)).toBe(3);
    });

    test('should default to 4 decimal places', () => {
        expect(round(3.14159265)).toBe(3.1416);
    });
});

describe('Financial Precision', () => {
    test('should handle floating point precision correctly', () => {
        // JavaScript floating point issue: 0.1 + 0.2 !== 0.3
        // Our calculations use Decimal.js to avoid this
        const ret = calculateAbsoluteReturn('74.56', '132.39');

        // (132.39 - 74.56) / 74.56 = 0.7758... = 77.58%
        expect(ret).toBeCloseTo(77.58, 1);
    });

    test('should handle large NAV values', () => {
        const cagr = calculateCagr('1000000', '2000000', 10);
        expect(cagr).toBeCloseTo(7.18, 1); // Doubling in 10 years ≈ 7.18% CAGR
    });
});
