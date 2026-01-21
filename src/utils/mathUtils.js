/**
 * Math Utilities for Financial Calculations
 * Uses decimal.js for precision in financial calculations
 */

import Decimal from 'decimal.js';

// Configure decimal precision for financial calculations
Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

/**
 * Calculate CAGR (Compound Annual Growth Rate)
 */
export function calculateCagr(startValue, endValue, years) {
    if (years <= 0) {
        throw new Error('Years must be positive');
    }

    const start = new Decimal(startValue);
    const end = new Decimal(endValue);

    if (start.isZero() || start.isNegative()) {
        throw new Error('Start value must be positive');
    }

    const cagr = end.dividedBy(start)
        .pow(new Decimal(1).dividedBy(years))
        .minus(1);

    return cagr.times(100).toNumber();
}

/**
 * Calculate absolute return
 */
export function calculateAbsoluteReturn(startValue, endValue) {
    const start = new Decimal(startValue);
    const end = new Decimal(endValue);

    if (start.isZero() || start.isNegative()) {
        throw new Error('Start value must be positive');
    }

    return end.minus(start).dividedBy(start).times(100).toNumber();
}

/**
 * Calculate Max Drawdown from NAV history
 */
export function calculateMaxDrawdown(navHistory) {
    if (!navHistory || navHistory.length < 2) {
        return {
            maxDrawdown: 0,
            maxDrawdownPercent: 0,
            peakDate: null,
            troughDate: null
        };
    }

    const sorted = [...navHistory].sort((a, b) =>
        new Date(a.nav_date) - new Date(b.nav_date)
    );

    let peak = new Decimal(sorted[0].nav);
    let peakDate = sorted[0].nav_date;
    let maxDrawdown = new Decimal(0);
    let maxDrawdownPeakDate = sorted[0].nav_date;
    let maxDrawdownTroughDate = sorted[0].nav_date;

    for (const point of sorted) {
        const nav = new Decimal(point.nav);

        if (nav.greaterThan(peak)) {
            peak = nav;
            peakDate = point.nav_date;
        } else {
            const drawdown = peak.minus(nav).dividedBy(peak);

            if (drawdown.greaterThan(maxDrawdown)) {
                maxDrawdown = drawdown;
                maxDrawdownPeakDate = peakDate;
                maxDrawdownTroughDate = point.nav_date;
            }
        }
    }

    return {
        maxDrawdown: maxDrawdown.toNumber(),
        maxDrawdownPercent: maxDrawdown.times(100).toNumber(),
        peakDate: maxDrawdownPeakDate,
        troughDate: maxDrawdownTroughDate
    };
}

/**
 * Calculate percentile from sorted array
 */
export function calculatePercentile(sortedArray, percentile) {
    if (!sortedArray || sortedArray.length === 0) {
        return null;
    }

    if (sortedArray.length === 1) {
        return sortedArray[0];
    }

    const index = (percentile / 100) * (sortedArray.length - 1);
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    const weight = index - lower;

    if (lower === upper) {
        return sortedArray[lower];
    }

    return new Decimal(sortedArray[lower])
        .times(1 - weight)
        .plus(new Decimal(sortedArray[upper]).times(weight))
        .toNumber();
}

/**
 * Calculate median from array
 */
export function calculateMedian(array) {
    if (!array || array.length === 0) {
        return null;
    }

    const sorted = [...array].sort((a, b) => a - b);
    return calculatePercentile(sorted, 50);
}

/**
 * Calculate rolling return statistics
 */
export function calculateRollingStats(returns) {
    if (!returns || returns.length === 0) {
        return {
            min: null,
            max: null,
            median: null,
            p25: null,
            p75: null,
            count: 0
        };
    }

    const sorted = [...returns].sort((a, b) => a - b);

    return {
        min: sorted[0],
        max: sorted[sorted.length - 1],
        median: calculatePercentile(sorted, 50),
        p25: calculatePercentile(sorted, 25),
        p75: calculatePercentile(sorted, 75),
        count: sorted.length
    };
}

/**
 * Calculate standard deviation
 */
export function calculateStdDev(values) {
    if (!values || values.length < 2) {
        return 0;
    }

    const mean = values.reduce((sum, val) => sum + val, 0) / values.length;
    const squaredDiffs = values.map(val => Math.pow(val - mean, 2));
    const variance = squaredDiffs.reduce((sum, val) => sum + val, 0) / (values.length - 1);

    return Math.sqrt(variance);
}

/**
 * Calculate Sharpe-like ratio (simplified risk-adjusted return)
 */
export function calculateRiskAdjustedReturn(annualizedReturn, stdDev, riskFreeRate = 6) {
    if (stdDev === 0) {
        return 0;
    }

    return (annualizedReturn - riskFreeRate) / stdDev;
}

/**
 * Round to specified decimal places
 */
export function round(value, decimals = 4) {
    return new Decimal(value).toDecimalPlaces(decimals).toNumber();
}

export { Decimal };
