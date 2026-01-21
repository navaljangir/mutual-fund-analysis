/**
 * Ranking Service - Fund ranking logic
 */

import analyticsDao from '../dao/analytics.dao.js';
import fundDao from '../dao/fund.dao.js';
import * as cacheService from './cacheService.js';
import config from '../config/index.js';
import logger from '../utils/logger.js';
import { formatRankedFund } from '../utils/responseFormatter.js';
import { ERROR_CODES, VALID_WINDOWS, RANKING_SORT_BY, CATEGORIES } from '../constants/index.js';

class RankingService {
    /**
     * Get ranked funds with cursor-based pagination
     * @param {Object} options - Ranking options
     * @returns {Promise<{funds: Array, cursors: Object, hasMore: boolean}>}
     */
    async getRankedFunds(options = {}) {
        const {
            category,
            window = '3Y',
            sortBy = 'cagr_median',
            order = 'DESC',
            limit = 20,
            cursor = null
        } = options;

        // Validate window
        if (!VALID_WINDOWS.includes(window)) {
            const error = new Error(ERROR_CODES.INVALID_WINDOW.message);
            error.errorCode = ERROR_CODES.INVALID_WINDOW.code;
            error.statusCode = ERROR_CODES.INVALID_WINDOW.status;
            throw error;
        }

        // Validate category if provided
        if (category && !Object.keys(CATEGORIES).includes(category.toUpperCase())) {
            const error = new Error('Invalid category');
            error.errorCode = 'VAL_003';
            error.statusCode = 400;
            throw error;
        }

        // Validate sortBy
        const validSortFields = Object.values(RANKING_SORT_BY);
        if (!validSortFields.includes(sortBy)) {
            const error = new Error(`Invalid sort field. Use: ${validSortFields.join(', ')}`);
            error.errorCode = 'VAL_004';
            error.statusCode = 400;
            throw error;
        }

        const cacheKey = cacheService.buildRankingKey(category || 'all', window, sortBy);

        const fetchFn = async () => {
            return analyticsDao.getRankedFundsWithCursor({
                window,
                category: category ? category.toUpperCase() : null,
                sortBy,
                order,
                limit,
                cursor
            });
        };

        // Cache key includes cursor for uniqueness
        const cursorKey = cursor ? `:c${cursor}` : ':first';
        const result = await cacheService.getWithSWR(
            `${cacheKey}:l${limit}:o${order}${cursorKey}`,
            cacheService.getAnalyticsSwrConfig(),
            fetchFn
        );

        // Format funds (we don't have global rank with cursor, just position in result)
        const formattedFunds = result.rows.map((fund, index) => {
            return formatRankedFund(fund, index + 1);
        });

        return {
            funds: formattedFunds,
            cursors: result.cursors,
            hasMore: result.hasMore
        };
    }

    /**
     * Get top performers
     * @param {Object} options - Options
     * @returns {Promise<Array>}
     */
    async getTopPerformers(options = {}) {
        const { category, window = '3Y', limit = 10 } = options;

        const result = await this.getRankedFunds({
            category,
            window,
            sortBy: 'cagr_median',
            order: 'DESC',
            limit,
            page: 1
        });

        return result.funds;
    }

    /**
     * Get lowest drawdown funds
     * @param {Object} options - Options
     * @returns {Promise<Array>}
     */
    async getLowestDrawdown(options = {}) {
        const { category, window = '3Y', limit = 10 } = options;

        const result = await this.getRankedFunds({
            category,
            window,
            sortBy: 'max_drawdown',
            order: 'ASC',  // Lower drawdown is better
            limit,
            page: 1
        });

        return result.funds;
    }

    /**
     * Compare multiple funds
     * @param {string[]} schemeCodes - Array of scheme codes
     * @param {string} window - Analytics window
     * @returns {Promise<Array>}
     */
    async compareFunds(schemeCodes, window = '3Y') {
        if (!VALID_WINDOWS.includes(window)) {
            const error = new Error(ERROR_CODES.INVALID_WINDOW.message);
            error.errorCode = ERROR_CODES.INVALID_WINDOW.code;
            error.statusCode = ERROR_CODES.INVALID_WINDOW.status;
            throw error;
        }

        const results = await Promise.all(
            schemeCodes.map(async (schemeCode) => {
                try {
                    const analytics = await analyticsDao.findBySchemeAndWindow(schemeCode, window);
                    if (!analytics) {
                        return {
                            schemeCode,
                            error: 'Analytics not available'
                        };
                    }
                    return formatRankedFund(analytics, 0);
                } catch (error) {
                    return {
                        schemeCode,
                        error: error.message
                    };
                }
            })
        );

        // Sort by CAGR median descending and assign ranks
        const validResults = results.filter(r => !r.error);
        validResults.sort((a, b) => b.metrics.cagrMedian - a.metrics.cagrMedian);
        validResults.forEach((result, index) => {
            result.rank = index + 1;
        });

        // Add back the errored results
        const erroredResults = results.filter(r => r.error);

        return [...validResults, ...erroredResults];
    }

    /**
     * Get fund rank within category
     * @param {string} schemeCode - Scheme code
     * @param {string} window - Analytics window
     * @returns {Promise<Object>}
     */
    async getFundRank(schemeCode, window = '3Y') {
        if (!VALID_WINDOWS.includes(window)) {
            const error = new Error(ERROR_CODES.INVALID_WINDOW.message);
            error.errorCode = ERROR_CODES.INVALID_WINDOW.code;
            error.statusCode = ERROR_CODES.INVALID_WINDOW.status;
            throw error;
        }

        // Get fund's category first
        const fund = await fundDao.findBySchemeCode(schemeCode);

        if (!fund) {
            const error = new Error(ERROR_CODES.FUND_NOT_FOUND.message);
            error.errorCode = ERROR_CODES.FUND_NOT_FOUND.code;
            error.statusCode = ERROR_CODES.FUND_NOT_FOUND.status;
            throw error;
        }

        // Get all funds in category ranked
        const allInCategory = await analyticsDao.getRankedFunds({
            window,
            category: fund.category,
            sortBy: 'cagr_median',
            order: 'DESC',
            limit: 1000,
            offset: 0
        });

        const totalInCategory = allInCategory.length;
        const fundIndex = allInCategory.findIndex(f => f.scheme_code === schemeCode);

        if (fundIndex === -1) {
            const error = new Error(ERROR_CODES.ANALYTICS_NOT_COMPUTED.message);
            error.errorCode = ERROR_CODES.ANALYTICS_NOT_COMPUTED.code;
            error.statusCode = ERROR_CODES.ANALYTICS_NOT_COMPUTED.status;
            throw error;
        }

        const fundAnalytics = allInCategory[fundIndex];

        return {
            schemeCode,
            schemeName: fundAnalytics.scheme_name,
            category: fund.category,
            window,
            rank: fundIndex + 1,
            totalInCategory,
            percentile: Math.round(((totalInCategory - fundIndex) / totalInCategory) * 100),
            metrics: {
                cagrMedian: parseFloat(fundAnalytics.cagr_median),
                rollingReturnMedian: parseFloat(fundAnalytics.rolling_return_median),
                maxDrawdown: parseFloat(fundAnalytics.max_drawdown)
            }
        };
    }
}

export default new RankingService();
