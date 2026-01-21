/**
 * Date Utilities for NAV calculations
 * Handles IST timezone and date gap finding (previous business day approach)
 */

import { format, subYears, subDays, differenceInDays } from 'date-fns';
import { zonedTimeToUtc, utcToZonedTime } from 'date-fns-tz';
import { DATE_CONSTANTS } from '../constants/index.js';

const { IST_TIMEZONE, NAV_DATE_FORMAT, DB_DATE_FORMAT, MAX_LOOKBACK_DAYS, DAYS_PER_YEAR } = DATE_CONSTANTS;

/**
 * Parse NAV date string from MFAPI (DD-MM-YYYY format)
 */
export function parseNavDate(dateStr) {
    const [day, month, year] = dateStr.split('-').map(Number);
    const istDate = new Date(year, month - 1, day);
    return zonedTimeToUtc(istDate, IST_TIMEZONE);
}

/**
 * Format date for database storage (YYYY-MM-DD)
 */
export function formatForDb(date) {
    return format(date, DB_DATE_FORMAT);
}

/**
 * Format date for display (DD-MM-YYYY)
 */
export function formatForDisplay(date) {
    return format(date, NAV_DATE_FORMAT);
}

/**
 * Get current date in IST timezone
 */
export function getCurrentIstDate() {
    return utcToZonedTime(new Date(), IST_TIMEZONE);
}

/**
 * Calculate the start date for a given period (N years ago)
 */
export function getStartDateForPeriod(endDate, years) {
    return subYears(endDate, years);
}

/**
 * Calculate difference in days between two dates
 */
export function daysBetween(startDate, endDate) {
    return differenceInDays(endDate, startDate);
}

/**
 * Calculate actual years between two dates (accounting for leap years)
 */
export function yearsBetween(startDate, endDate) {
    const days = daysBetween(startDate, endDate);
    return days / DAYS_PER_YEAR;
}

/**
 * Generate array of dates for lookback search
 */
export function getLookbackDates(targetDate, maxDays = MAX_LOOKBACK_DAYS) {
    const dates = [];
    for (let i = 0; i <= maxDays; i++) {
        dates.push(subDays(targetDate, i));
    }
    return dates;
}

/**
 * Check if date is a weekend (Saturday or Sunday)
 */
export function isWeekend(date) {
    const day = date.getDay();
    return day === 0 || day === 6;
}

/**
 * Get the previous business day (skipping weekends)
 */
export function getPreviousBusinessDay(date) {
    let result = subDays(date, 1);
    while (isWeekend(result)) {
        result = subDays(result, 1);
    }
    return result;
}

/**
 * Generate rolling period start dates
 */
export function generateRollingPeriods(dataStartDate, dataEndDate, periodYears, stepDays = 30) {
    const periods = [];
    const periodDays = Math.round(periodYears * DAYS_PER_YEAR);

    let endDate = new Date(dataEndDate);

    while (true) {
        const startDate = subDays(endDate, periodDays);

        if (startDate < dataStartDate) {
            break;
        }

        periods.push({
            startDate: new Date(startDate),
            endDate: new Date(endDate)
        });

        endDate = subDays(endDate, stepDays);
    }

    return periods;
}

export { IST_TIMEZONE, MAX_LOOKBACK_DAYS, DAYS_PER_YEAR };
