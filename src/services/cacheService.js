/**
 * Cache Service with Stale-While-Revalidate (SWR) Pattern
 * Ensures <200ms response time for cached data
 */

import redisDao from '../dao/redis.dao.js';
import config from '../config/index.js';
import logger from '../utils/logger.js';
import { CACHE_KEYS } from '../constants/index.js';

/**
 * Sleep utility
 */
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Get data with SWR pattern
 * Serves stale data while refreshing in background for <200ms response
 *
 * @param {string} key - Cache key
 * @param {Object} swrConfig - SWR configuration { staleAfterMs, expireAfterMs }
 * @param {Function} fetchFn - Async function to fetch fresh data
 * @returns {Promise<any>} - Cached or fresh data
 */
export async function getWithSWR(key, swrConfig, fetchFn) {
    const now = Date.now();

    try {
        const entry = await redisDao.getSwrEntry(key);

        if (entry && now < entry.expireAt) {
            // Data is usable
            if (now > entry.staleAt) {
                // Stale - trigger background refresh (don't await)
                setImmediate(() => {
                    refreshCache(key, swrConfig, fetchFn).catch(err => {
                        logger.warn('Background cache refresh failed', { key, error: err.message });
                    });
                });
            }
            return entry.data;
        }

        // Cache miss or expired - fetch synchronously
        return await refreshCache(key, swrConfig, fetchFn);
    } catch (error) {
        logger.error('SWR cache error', { key, error: error.message });
        // Fallback to direct fetch on cache error
        return fetchFn();
    }
}

/**
 * Refresh cache with lock to prevent stampede
 *
 * @param {string} key - Cache key
 * @param {Object} swrConfig - SWR configuration
 * @param {Function} fetchFn - Fetch function
 * @returns {Promise<any>} - Fresh data
 */
export async function refreshCache(key, swrConfig, fetchFn) {
    const lockKey = `${CACHE_KEYS.LOCK}:${key}`;

    // Try to acquire lock (prevent cache stampede)
    const lockAcquired = await redisDao.acquireLock(lockKey, 30);

    if (!lockAcquired) {
        // Another process is fetching, wait briefly and retry from cache
        await sleep(100);
        const entry = await redisDao.getSwrEntry(key);

        if (entry) {
            return entry.data;
        }

        // Still no cache, fetch anyway
        return fetchFn();
    }

    try {
        const data = await fetchFn();
        await redisDao.setSwrEntry(key, data, swrConfig.staleAfterMs, swrConfig.expireAfterMs);
        return data;
    } finally {
        await redisDao.releaseLock(lockKey);
    }
}

/**
 * Simple cache get (without SWR)
 *
 * @param {string} key - Cache key
 * @returns {Promise<any|null>} - Cached data or null
 */
export async function get(key) {
    try {
        return await redisDao.getJson(key);
    } catch (error) {
        logger.error('Cache get error', { key, error: error.message });
        return null;
    }
}

/**
 * Simple cache set
 *
 * @param {string} key - Cache key
 * @param {any} data - Data to cache
 * @param {number} ttlSeconds - TTL in seconds
 * @returns {Promise<boolean>} - Success status
 */
export async function set(key, data, ttlSeconds) {
    try {
        await redisDao.setexJson(key, ttlSeconds, data);
        return true;
    } catch (error) {
        logger.error('Cache set error', { key, error: error.message });
        return false;
    }
}

/**
 * Delete cache key
 *
 * @param {string} key - Cache key
 * @returns {Promise<boolean>} - Success status
 */
export async function del(key) {
    try {
        await redisDao.del(key);
        return true;
    } catch (error) {
        logger.error('Cache delete error', { key, error: error.message });
        return false;
    }
}

/**
 * Delete cache keys by pattern
 *
 * @param {string} pattern - Key pattern (e.g., 'fund:*')
 * @returns {Promise<number>} - Number of deleted keys
 */
export async function deletePattern(pattern) {
    try {
        return await redisDao.deleteByPattern(pattern);
    } catch (error) {
        logger.error('Cache pattern delete error', { pattern, error: error.message });
        return 0;
    }
}

/**
 * Build cache key for fund list
 *
 * @param {Object} filters - Filter options
 * @returns {string} - Cache key
 */
export function buildFundListKey(filters = {}) {
    const { amc, category } = filters;

    if (amc) {
        return `${CACHE_KEYS.FUNDS_BY_AMC}:${amc}`;
    }
    if (category) {
        return `${CACHE_KEYS.FUNDS_BY_CATEGORY}:${category}`;
    }
    return CACHE_KEYS.FUNDS_LIST;
}

/**
 * Build cache key for fund details
 *
 * @param {string} schemeCode - Scheme code
 * @returns {string} - Cache key
 */
export function buildFundDetailKey(schemeCode) {
    return `${CACHE_KEYS.FUND_DETAILS}:${schemeCode}`;
}

/**
 * Build cache key for latest NAV
 *
 * @param {string} schemeCode - Scheme code
 * @returns {string} - Cache key
 */
export function buildLatestNavKey(schemeCode) {
    return `${CACHE_KEYS.FUND_DETAILS}:${schemeCode}:${CACHE_KEYS.FUND_NAV_LATEST}`;
}

/**
 * Build cache key for analytics
 *
 * @param {string} schemeCode - Scheme code
 * @param {string} window - Analytics window
 * @returns {string} - Cache key
 */
export function buildAnalyticsKey(schemeCode, window) {
    return `${CACHE_KEYS.FUND_DETAILS}:${schemeCode}:${CACHE_KEYS.FUND_ANALYTICS}:${window}`;
}

/**
 * Build cache key for rankings
 *
 * @param {string} category - Fund category
 * @param {string} window - Analytics window
 * @param {string} sortBy - Sort field
 * @returns {string} - Cache key
 */
export function buildRankingKey(category, window, sortBy) {
    return `${CACHE_KEYS.RANKING}:${category}:${window}:${sortBy}`;
}

/**
 * Invalidate fund-related caches
 *
 * @param {string} schemeCode - Scheme code
 */
export async function invalidateFundCache(schemeCode) {
    await deletePattern(`${CACHE_KEYS.FUND_DETAILS}:${schemeCode}:*`);
    await del(buildFundDetailKey(schemeCode));
    // Also invalidate list caches as fund data changed
    await deletePattern(`${CACHE_KEYS.FUNDS_LIST}*`);
    await deletePattern(`${CACHE_KEYS.FUNDS_BY_AMC}:*`);
    await deletePattern(`${CACHE_KEYS.FUNDS_BY_CATEGORY}:*`);
}

/**
 * Invalidate analytics caches
 *
 * @param {string} schemeCode - Scheme code (optional, if null invalidates all)
 */
export async function invalidateAnalyticsCache(schemeCode = null) {
    if (schemeCode) {
        await deletePattern(`${CACHE_KEYS.FUND_DETAILS}:${schemeCode}:${CACHE_KEYS.FUND_ANALYTICS}:*`);
    } else {
        await deletePattern(`*:${CACHE_KEYS.FUND_ANALYTICS}:*`);
    }
    // Also invalidate rankings
    await deletePattern(`${CACHE_KEYS.RANKING}:*`);
}

/**
 * Get SWR config for fund list
 */
export function getFundListSwrConfig() {
    return {
        staleAfterMs: config.cache.swr.fundListStaleMs,
        expireAfterMs: config.cache.swr.fundListExpireMs
    };
}

/**
 * Get SWR config for analytics
 */
export function getAnalyticsSwrConfig() {
    return {
        staleAfterMs: config.cache.swr.analyticsStaleMs,
        expireAfterMs: config.cache.swr.analyticsExpireMs
    };
}

/**
 * Get SWR config for latest NAV
 */
export function getLatestNavSwrConfig() {
    return {
        staleAfterMs: config.cache.swr.latestNavStaleMs,
        expireAfterMs: config.cache.swr.latestNavExpireMs
    };
}
