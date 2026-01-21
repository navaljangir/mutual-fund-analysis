/**
 * Fund Service - Business logic for fund operations
 */

import fundDao from '../dao/fund.dao.js';
import navDao from '../dao/nav.dao.js';
import * as cacheService from './cacheService.js';
import config from '../config/index.js';
import logger from '../utils/logger.js';
import { formatFund } from '../utils/responseFormatter.js';
import { ERROR_CODES } from '../constants/index.js';

class FundService {
    /**
     * Get all funds with cursor-based pagination
     * @param {Object} filters - Filter options (amc, category)
     * @param {Object} pagination - Pagination options (limit, cursor)
     * @returns {Promise<{funds: Array, cursors: Object, hasMore: boolean}>}
     */
    async getFunds(filters = {}, pagination = {}) {
        const { limit = 20, cursor = null } = pagination;

        const cacheKey = cacheService.buildFundListKey(filters);
        const cursorKey = cursor ? `:c${cursor}` : '';

        // Try to get from cache with SWR
        const fetchFn = async () => {
            return fundDao.findWithLatestNavCursor(filters, { limit, cursor });
        };

        const result = await cacheService.getWithSWR(
            `${cacheKey}:l${limit}${cursorKey}`,
            cacheService.getFundListSwrConfig(),
            fetchFn
        );

        return {
            funds: result.rows.map(formatFund),
            cursors: result.cursors,
            hasMore: result.hasMore
        };
    }

    /**
     * Get fund by scheme code
     * @param {string} schemeCode - Scheme code
     * @returns {Promise<Object>}
     */
    async getFundByCode(schemeCode) {
        const cacheKey = cacheService.buildFundDetailKey(schemeCode);

        const fetchFn = async () => {
            const fund = await fundDao.findBySchemeCode(schemeCode);

            if (!fund) {
                return null;
            }

            // Get latest NAV
            const latestNav = await navDao.getLatestNav(schemeCode);

            return {
                ...fund,
                latest_nav: latestNav?.nav,
                nav_date: latestNav?.nav_date
            };
        };

        const fund = await cacheService.getWithSWR(
            cacheKey,
            {
                staleAfterMs: config.cache.ttl.fundDetails * 1000 / 2,
                expireAfterMs: config.cache.ttl.fundDetails * 1000
            },
            fetchFn
        );

        if (!fund) {
            const error = new Error(ERROR_CODES.FUND_NOT_FOUND.message);
            error.errorCode = ERROR_CODES.FUND_NOT_FOUND.code;
            error.statusCode = ERROR_CODES.FUND_NOT_FOUND.status;
            throw error;
        }

        return formatFund(fund);
    }

    /**
     * Get fund with NAV history
     * @param {string} schemeCode - Scheme code
     * @param {Date} startDate - Start date
     * @param {Date} endDate - End date
     * @returns {Promise<Object>}
     */
    async getFundWithNavHistory(schemeCode, startDate, endDate) {
        const fund = await fundDao.findBySchemeCode(schemeCode);

        if (!fund) {
            const error = new Error(ERROR_CODES.FUND_NOT_FOUND.message);
            error.errorCode = ERROR_CODES.FUND_NOT_FOUND.code;
            error.statusCode = ERROR_CODES.FUND_NOT_FOUND.status;
            throw error;
        }

        const navHistory = await navDao.getNavHistory(schemeCode, startDate, endDate);

        return {
            ...formatFund(fund),
            navHistory: navHistory.map(n => ({
                date: n.nav_date,
                nav: parseFloat(n.nav)
            }))
        };
    }

    /**
     * Create or update a fund
     * @param {Object} fundData - Fund data
     * @returns {Promise<Object>}
     */
    async upsertFund(fundData) {
        const fund = await fundDao.upsertFund(fundData);

        // Invalidate cache
        await cacheService.invalidateFundCache(fund.scheme_code);

        logger.info('Fund upserted', { schemeCode: fund.scheme_code });
        return formatFund(fund);
    }

    /**
     * Deactivate a fund
     * @param {string} schemeCode - Scheme code
     * @returns {Promise<Object>}
     */
    async deactivateFund(schemeCode) {
        const fund = await fundDao.deactivate(schemeCode);

        if (!fund) {
            const error = new Error(ERROR_CODES.FUND_NOT_FOUND.message);
            error.errorCode = ERROR_CODES.FUND_NOT_FOUND.code;
            error.statusCode = ERROR_CODES.FUND_NOT_FOUND.status;
            throw error;
        }

        // Invalidate cache
        await cacheService.invalidateFundCache(schemeCode);

        logger.info('Fund deactivated', { schemeCode });
        return formatFund(fund);
    }

    /**
     * Get all active scheme codes
     * @returns {Promise<string[]>}
     */
    async getAllSchemeCodes() {
        return fundDao.getAllSchemeCodes(true);
    }

    /**
     * Get latest NAV for a fund
     * @param {string} schemeCode - Scheme code
     * @returns {Promise<Object>}
     */
    async getLatestNav(schemeCode) {
        const cacheKey = cacheService.buildLatestNavKey(schemeCode);

        const fetchFn = async () => {
            const nav = await navDao.getLatestNav(schemeCode);
            return nav;
        };

        return cacheService.getWithSWR(
            cacheKey,
            cacheService.getLatestNavSwrConfig(),
            fetchFn
        );
    }

    /**
     * Get data bounds for a fund
     * @param {string} schemeCode - Scheme code
     * @returns {Promise<Object>}
     */
    async getDataBounds(schemeCode) {
        return navDao.getDataBounds(schemeCode);
    }
}

export default new FundService();
