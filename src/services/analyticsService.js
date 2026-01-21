/**
 * Analytics Service - Computes and retrieves fund analytics
 */

import navDao from '../dao/nav.dao.js';
import analyticsDao from '../dao/analytics.dao.js';
import fundDao from '../dao/fund.dao.js';
import * as cacheService from './cacheService.js';
import { formatForDb, yearsBetween, generateRollingPeriods } from '../utils/dateUtils.js';
import {
    calculateCagr,
    calculateMaxDrawdown,
    calculateRollingStats,
    round
} from '../utils/mathUtils.js';
import logger from '../utils/logger.js';
import { formatAnalytics } from '../utils/responseFormatter.js';
import { ERROR_CODES, ANALYTICS_WINDOWS, VALID_WINDOWS } from '../constants/index.js';

class AnalyticsService {
    /**
     * Get analytics for a fund and window
     * @param {string} schemeCode - Scheme code
     * @param {string} window - Analytics window (1Y, 3Y, 5Y, 10Y)
     * @returns {Promise<Object>}
     */
    async getAnalytics(schemeCode, window) {
        // Validate window
        if (!VALID_WINDOWS.includes(window)) {
            const error = new Error(ERROR_CODES.INVALID_WINDOW.message);
            error.errorCode = ERROR_CODES.INVALID_WINDOW.code;
            error.statusCode = ERROR_CODES.INVALID_WINDOW.status;
            throw error;
        }

        const cacheKey = cacheService.buildAnalyticsKey(schemeCode, window);

        const fetchFn = async () => {
            const analytics = await analyticsDao.findBySchemeAndWindow(schemeCode, window);

            if (!analytics) {
                // Check if fund exists
                const fund = await fundDao.findBySchemeCode(schemeCode);
                if (!fund) {
                    return { notFound: true, type: 'fund' };
                }
                return { notFound: true, type: 'analytics' };
            }

            return analytics;
        };

        const result = await cacheService.getWithSWR(
            cacheKey,
            cacheService.getAnalyticsSwrConfig(),
            fetchFn
        );

        if (result.notFound) {
            if (result.type === 'fund') {
                const error = new Error(ERROR_CODES.FUND_NOT_FOUND.message);
                error.errorCode = ERROR_CODES.FUND_NOT_FOUND.code;
                error.statusCode = ERROR_CODES.FUND_NOT_FOUND.status;
                throw error;
            } else {
                const error = new Error(ERROR_CODES.ANALYTICS_NOT_COMPUTED.message);
                error.errorCode = ERROR_CODES.ANALYTICS_NOT_COMPUTED.code;
                error.statusCode = ERROR_CODES.ANALYTICS_NOT_COMPUTED.status;
                throw error;
            }
        }

        return formatAnalytics(result);
    }

    /**
     * Get all analytics for a fund
     * @param {string} schemeCode - Scheme code
     * @returns {Promise<Object[]>}
     */
    async getAllAnalytics(schemeCode) {
        const analytics = await analyticsDao.findByScheme(schemeCode);

        if (analytics.length === 0) {
            const fund = await fundDao.findBySchemeCode(schemeCode);
            if (!fund) {
                const error = new Error(ERROR_CODES.FUND_NOT_FOUND.message);
                error.errorCode = ERROR_CODES.FUND_NOT_FOUND.code;
                error.statusCode = ERROR_CODES.FUND_NOT_FOUND.status;
                throw error;
            }
        }

        return analytics.map(formatAnalytics);
    }

    /**
     * Compute analytics for a fund and window
     * @param {string} schemeCode - Scheme code
     * @param {string} window - Analytics window
     * @returns {Promise<Object>}
     */
    async computeAnalytics(schemeCode, window) {
        if (!VALID_WINDOWS.includes(window)) {
            const error = new Error(ERROR_CODES.INVALID_WINDOW.message);
            error.errorCode = ERROR_CODES.INVALID_WINDOW.code;
            error.statusCode = ERROR_CODES.INVALID_WINDOW.status;
            throw error;
        }

        const windowConfig = ANALYTICS_WINDOWS[window];
        const periodYears = windowConfig.years;

        // Get data bounds
        const bounds = await navDao.getDataBounds(schemeCode);

        if (!bounds || !bounds.start_date || parseInt(bounds.data_points, 10) < windowConfig.minDataDays) {
            const error = new Error(ERROR_CODES.INSUFFICIENT_DATA.message);
            error.errorCode = ERROR_CODES.INSUFFICIENT_DATA.code;
            error.statusCode = ERROR_CODES.INSUFFICIENT_DATA.status;
            error.details = {
                required: windowConfig.minDataDays,
                available: parseInt(bounds?.data_points || 0, 10)
            };
            throw error;
        }

        // Get full NAV history
        const navHistory = await navDao.getFullNavHistory(schemeCode);

        if (navHistory.length < windowConfig.minDataDays) {
            const error = new Error(ERROR_CODES.INSUFFICIENT_DATA.message);
            error.errorCode = ERROR_CODES.INSUFFICIENT_DATA.code;
            error.statusCode = ERROR_CODES.INSUFFICIENT_DATA.status;
            throw error;
        }

        // Generate rolling periods
        const periods = generateRollingPeriods(
            new Date(bounds.start_date),
            new Date(bounds.end_date),
            periodYears,
            30 // Monthly rolling
        );

        if (periods.length === 0) {
            const error = new Error(ERROR_CODES.INSUFFICIENT_DATA.message);
            error.errorCode = ERROR_CODES.INSUFFICIENT_DATA.code;
            error.statusCode = ERROR_CODES.INSUFFICIENT_DATA.status;
            throw error;
        }

        // Create a map for quick NAV lookups
        const navMap = new Map();
        navHistory.forEach(n => {
            navMap.set(n.nav_date.toISOString().split('T')[0], parseFloat(n.nav));
        });

        // Calculate rolling returns
        const rollingReturns = [];
        const rollingCagrs = [];

        for (const period of periods) {
            const startNav = await this.findClosestNav(navMap, period.startDate, 10);
            const endNav = await this.findClosestNav(navMap, period.endDate, 10);

            if (startNav && endNav && startNav.nav > 0) {
                const actualYears = yearsBetween(startNav.date, endNav.date);

                if (actualYears > 0) {
                    try {
                        const cagr = calculateCagr(startNav.nav, endNav.nav, actualYears);
                        rollingCagrs.push(cagr);

                        const absoluteReturn = ((endNav.nav - startNav.nav) / startNav.nav) * 100;
                        rollingReturns.push(absoluteReturn);
                    } catch (e) {
                        // Skip invalid calculations
                    }
                }
            }
        }

        if (rollingCagrs.length === 0) {
            const error = new Error(ERROR_CODES.INSUFFICIENT_DATA.message);
            error.errorCode = ERROR_CODES.INSUFFICIENT_DATA.code;
            error.statusCode = ERROR_CODES.INSUFFICIENT_DATA.status;
            throw error;
        }

        // Calculate statistics
        const returnStats = calculateRollingStats(rollingReturns);
        const cagrStats = calculateRollingStats(rollingCagrs);

        // Calculate max drawdown
        const drawdownResult = calculateMaxDrawdown(navHistory);

        // Save analytics
        const analyticsData = {
            scheme_code: schemeCode,
            window,
            data_start_date: formatForDb(new Date(bounds.start_date)),
            data_end_date: formatForDb(new Date(bounds.end_date)),
            nav_data_points: parseInt(bounds.data_points, 10),
            rolling_periods_analyzed: periods.length,
            rolling_return_min: round(returnStats.min),
            rolling_return_max: round(returnStats.max),
            rolling_return_median: round(returnStats.median),
            rolling_return_p25: round(returnStats.p25),
            rolling_return_p75: round(returnStats.p75),
            max_drawdown: round(drawdownResult.maxDrawdownPercent),
            cagr_min: round(cagrStats.min),
            cagr_max: round(cagrStats.max),
            cagr_median: round(cagrStats.median)
        };

        const saved = await analyticsDao.upsertAnalytics(analyticsData);

        // Invalidate cache
        await cacheService.invalidateAnalyticsCache(schemeCode);

        logger.info('Analytics computed', { schemeCode, window, periods: periods.length });
        return formatAnalytics(saved);
    }

    /**
     * Find closest NAV from map (previous day approach)
     */
    async findClosestNav(navMap, targetDate, maxLookback) {
        for (let i = 0; i <= maxLookback; i++) {
            const checkDate = new Date(targetDate);
            checkDate.setDate(checkDate.getDate() - i);
            const dateStr = checkDate.toISOString().split('T')[0];

            const nav = navMap.get(dateStr);
            if (nav !== undefined) {
                return { date: checkDate, nav };
            }
        }
        return null;
    }

    /**
     * Compute analytics for all windows
     * @param {string} schemeCode - Scheme code
     * @returns {Promise<Object[]>}
     */
    async computeAllAnalytics(schemeCode) {
        const results = [];

        for (const window of VALID_WINDOWS) {
            try {
                const analytics = await this.computeAnalytics(schemeCode, window);
                results.push(analytics);
            } catch (error) {
                // Log but continue with other windows
                logger.warn('Failed to compute analytics for window', {
                    schemeCode,
                    window,
                    error: error.message
                });
            }
        }

        return results;
    }

    /**
     * Compute analytics for all funds
     * @returns {Promise<{success: number, failed: number}>}
     */
    async computeAllFundsAnalytics() {
        const schemeCodes = await fundDao.getAllSchemeCodes(true);
        let success = 0;
        let failed = 0;

        for (const schemeCode of schemeCodes) {
            try {
                await this.computeAllAnalytics(schemeCode);
                success++;
            } catch (error) {
                failed++;
                logger.error('Failed to compute analytics for fund', {
                    schemeCode,
                    error: error.message
                });
            }
        }

        // Invalidate all analytics caches
        await cacheService.invalidateAnalyticsCache();

        return { success, failed };
    }
}

export default new AnalyticsService();
