/**
 * Date Utils Unit Tests
 *
 * Tests for:
 * - NAV date parsing (DD-MM-YYYY from MFAPI)
 * - Date gap handling (previous business day approach)
 * - Rolling period generation
 */

import {
    parseNavDate,
    formatForDb,
    formatForDisplay,
    getStartDateForPeriod,
    daysBetween,
    yearsBetween,
    getLookbackDates,
    isWeekend,
    getPreviousBusinessDay,
    generateRollingPeriods
} from '../../src/utils/dateUtils.js';

describe('NAV Date Parsing', () => {
    test('should parse DD-MM-YYYY format from MFAPI', () => {
        const date = parseNavDate('15-01-2024');
        expect(date.getFullYear()).toBe(2024);
        expect(date.getMonth()).toBe(0); // January = 0
        expect(date.getDate()).toBe(15);
    });

    test('should handle different dates correctly', () => {
        const date = parseNavDate('31-12-2023');
        expect(date.getFullYear()).toBe(2023);
        expect(date.getMonth()).toBe(11); // December = 11
        expect(date.getDate()).toBe(31);
    });
});

describe('Date Formatting', () => {
    test('should format for database (YYYY-MM-DD)', () => {
        const date = new Date(2024, 0, 15); // Jan 15, 2024
        expect(formatForDb(date)).toBe('2024-01-15');
    });

    test('should format for display (DD-MM-YYYY)', () => {
        const date = new Date(2024, 0, 15);
        expect(formatForDisplay(date)).toBe('15-01-2024');
    });
});

describe('Period Calculations', () => {
    test('should calculate start date for N years ago', () => {
        const endDate = new Date(2024, 0, 15); // Jan 15, 2024
        const startDate = getStartDateForPeriod(endDate, 3);

        expect(startDate.getFullYear()).toBe(2021);
        expect(startDate.getMonth()).toBe(0);
        expect(startDate.getDate()).toBe(15);
    });

    test('should calculate days between dates', () => {
        const start = new Date(2024, 0, 1);
        const end = new Date(2024, 0, 31);
        expect(daysBetween(start, end)).toBe(30);
    });

    test('should calculate years between dates (accounting for leap years)', () => {
        const start = new Date(2021, 0, 1);
        const end = new Date(2024, 0, 1);
        const years = yearsBetween(start, end);
        expect(years).toBeCloseTo(3, 1);
    });
});

describe('Date Gap Handling', () => {
    test('should generate lookback dates for NAV search', () => {
        const targetDate = new Date(2024, 0, 15);
        const dates = getLookbackDates(targetDate, 5);

        expect(dates.length).toBe(6); // 0 to 5 inclusive
        expect(dates[0].getDate()).toBe(15);
        expect(dates[5].getDate()).toBe(10);
    });

    test('should identify weekends correctly', () => {
        // Saturday, January 13, 2024
        const saturday = new Date(2024, 0, 13);
        // Sunday, January 14, 2024
        const sunday = new Date(2024, 0, 14);
        // Monday, January 15, 2024
        const monday = new Date(2024, 0, 15);

        expect(isWeekend(saturday)).toBe(true);
        expect(isWeekend(sunday)).toBe(true);
        expect(isWeekend(monday)).toBe(false);
    });

    test('should get previous business day (skip weekends)', () => {
        // Monday Jan 15, 2024
        const monday = new Date(2024, 0, 15);
        const prevDay = getPreviousBusinessDay(monday);

        // Should be Friday Jan 12
        expect(prevDay.getDate()).toBe(12);
        expect(prevDay.getDay()).toBe(5); // Friday
    });

    test('should handle consecutive weekends', () => {
        // Saturday Jan 13, 2024
        const saturday = new Date(2024, 0, 13);
        const prevDay = getPreviousBusinessDay(saturday);

        // Should be Friday Jan 12
        expect(prevDay.getDate()).toBe(12);
    });
});

describe('Rolling Period Generation', () => {
    test('should generate rolling periods for 3Y window', () => {
        const dataStartDate = new Date(2020, 0, 1);
        const dataEndDate = new Date(2024, 0, 1);

        const periods = generateRollingPeriods(dataStartDate, dataEndDate, 3, 30);

        expect(periods.length).toBeGreaterThan(0);

        // Each period should be ~3 years apart (1096 days accounting for leap years)
        const firstPeriod = periods[0];
        const periodLength = daysBetween(firstPeriod.startDate, firstPeriod.endDate);
        // DAYS_PER_YEAR = 365.25, so 3Y = Math.round(3 * 365.25) = 1096
        expect(periodLength).toBeCloseTo(1096, 1);
    });

    test('should step by specified days', () => {
        const dataStartDate = new Date(2020, 0, 1);
        const dataEndDate = new Date(2024, 0, 1);

        const periods = generateRollingPeriods(dataStartDate, dataEndDate, 1, 30);

        // Check step between consecutive periods
        if (periods.length >= 2) {
            const gap = daysBetween(periods[1].endDate, periods[0].endDate);
            expect(gap).toBe(30);
        }
    });

    test('should return empty array if insufficient data', () => {
        const dataStartDate = new Date(2023, 0, 1);
        const dataEndDate = new Date(2023, 6, 1); // Only 6 months

        const periods = generateRollingPeriods(dataStartDate, dataEndDate, 1);
        expect(periods.length).toBe(0);
    });

    test('should handle 10Y rolling periods', () => {
        // Need more than 10 years of data to generate 10Y periods
        // DAYS_PER_YEAR = 365.25, so 10Y = 3653 days
        const dataStartDate = new Date(2013, 0, 1); // 11 years of data
        const dataEndDate = new Date(2024, 0, 1);

        const periods = generateRollingPeriods(dataStartDate, dataEndDate, 10, 30);

        // Should have at least one 10Y period
        expect(periods.length).toBeGreaterThan(0);
    });
});

describe('Financial Industry Standard: Previous Day Only', () => {
    /**
     * CRITICAL: NAV lookups should ONLY look backward, never forward.
     * This is the financial industry standard (SEBI, global).
     *
     * Why? NAV is published end-of-day. At calculation time,
     * future NAVs don't exist. Using T-1 ensures consistency.
     */

    test('getLookbackDates should only generate past dates', () => {
        const targetDate = new Date(2024, 0, 15);
        const dates = getLookbackDates(targetDate, 10);

        // All dates should be on or before target
        for (const date of dates) {
            expect(date.getTime()).toBeLessThanOrEqual(targetDate.getTime());
        }
    });

    test('should never look forward for NAV', () => {
        // This is a design principle test
        const targetDate = new Date(2024, 0, 15);
        const lookbackDates = getLookbackDates(targetDate, 5);

        // No date should be after target
        const futureDate = lookbackDates.find(d => d > targetDate);
        expect(futureDate).toBeUndefined();
    });
});
