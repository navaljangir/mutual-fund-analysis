/**
 * Triple Rate Limiter for MFAPI
 * Enforces three concurrent limits:
 * - 2 requests/second
 * - 50 requests/minute
 * - 300 requests/hour
 *
 * Uses Redis DAO for all Redis operations
 */

import redisDao from '../../dao/redis.dao.js';
import config from '../../config/index.js';
import logger from '../../utils/logger.js';
import { RATE_LIMIT_WINDOWS } from '../../constants/index.js';

class TripleRateLimiter {
    constructor(redisClient = null) {
        // Support both modes:
        // 1. With redisClient (for tests using ioredis-mock)
        // 2. Without redisClient (uses redisDao singleton)
        this.redis = redisClient;
        this.useDirectRedis = !!redisClient;
        this.keyPrefix = 'ratelimit:mfapi';

        this.limits = {
            second: { max: config.rateLimit.second, windowMs: RATE_LIMIT_WINDOWS.SECOND.windowMs },
            minute: { max: config.rateLimit.minute, windowMs: RATE_LIMIT_WINDOWS.MINUTE.windowMs },
            hour: { max: config.rateLimit.hour, windowMs: RATE_LIMIT_WINDOWS.HOUR.windowMs }
        };
    }

    /**
     * Get the Redis key for a window type
     */
    getKey(windowType) {
        return `${this.keyPrefix}:${windowType}`;
    }

    /**
     * Get the current window start time for a given window type
     */
    getWindowStart(windowType) {
        const now = Date.now();
        return Math.floor(now / this.limits[windowType].windowMs) * this.limits[windowType].windowMs;
    }

    /**
     * Build window key for a specific window type
     */
    getWindowKey(windowType) {
        const key = this.getKey(windowType);
        const windowStart = this.getWindowStart(windowType);
        return `${key}:${windowStart}`;
    }

    /**
     * Check if a request can be made without exceeding any limit
     * @returns {Promise<{allowed: boolean, retryAfterMs: number, limitInfo: Object}>}
     */
    async canMakeRequest() {
        const now = Date.now();
        const results = {};
        let allowed = true;
        let retryAfterMs = 0;

        // Get all counts
        const windowKeys = Object.keys(this.limits).map(wt => this.getWindowKey(wt));
        const counts = await this._getMultipleCounters(windowKeys);

        let i = 0;
        for (const [windowType, limitConfig] of Object.entries(this.limits)) {
            const count = counts[i++];
            const windowStart = this.getWindowStart(windowType);

            results[windowType] = {
                count,
                limit: limitConfig.max,
                remaining: Math.max(0, limitConfig.max - count),
                windowStart,
                windowMs: limitConfig.windowMs
            };

            if (count >= limitConfig.max) {
                allowed = false;
                const windowEnd = windowStart + limitConfig.windowMs;
                const waitMs = windowEnd - now;
                retryAfterMs = Math.max(retryAfterMs, waitMs);
            }
        }

        return {
            allowed,
            retryAfterMs,
            limitInfo: results
        };
    }

    /**
     * Record a request (increment counters for all windows)
     * Uses Redis MULTI for atomicity
     */
    async recordRequest() {
        const counters = Object.entries(this.limits).map(([windowType, limitConfig]) => ({
            key: this.getWindowKey(windowType),
            ttlSeconds: Math.ceil(limitConfig.windowMs / 1000) + 1
        }));

        await this._incrMultipleWithExpiry(counters);
    }

    /**
     * Get multiple counter values (abstracted for testing)
     */
    async _getMultipleCounters(keys) {
        if (this.useDirectRedis) {
            // Direct Redis mode (for tests)
            const results = [];
            for (const key of keys) {
                const val = await this.redis.get(key);
                results.push(parseInt(val || '0', 10));
            }
            return results;
        }
        return redisDao.getMultipleCounters(keys);
    }

    /**
     * Increment multiple counters with expiry (abstracted for testing)
     */
    async _incrMultipleWithExpiry(counters) {
        if (this.useDirectRedis) {
            // Direct Redis mode (for tests)
            const multi = this.redis.multi();
            for (const { key, ttlSeconds } of counters) {
                multi.incr(key);
                multi.expire(key, ttlSeconds);
            }
            return multi.exec();
        }
        return redisDao.incrMultipleWithExpiry(counters);
    }

    /**
     * Wait until a request can be made (blocking)
     * @param {number} maxWaitMs - Maximum time to wait
     * @returns {Promise<boolean>} - True if request can be made, false if timeout
     */
    async waitForSlot(maxWaitMs = 60000) {
        const startTime = Date.now();

        while (Date.now() - startTime < maxWaitMs) {
            const { allowed, retryAfterMs } = await this.canMakeRequest();

            if (allowed) {
                return true;
            }

            // Wait for the shortest window to reset (with small buffer)
            const waitTime = Math.min(retryAfterMs + 100, maxWaitMs - (Date.now() - startTime));

            if (waitTime <= 0) {
                return false;
            }

            logger.debug('Rate limited, waiting for slot', { waitTime, retryAfterMs });
            await this.sleep(waitTime);
        }

        return false;
    }

    /**
     * Get current rate limit status (for monitoring/debugging)
     */
    async getStatus() {
        const status = {};

        // Get all counts
        const windowKeys = Object.keys(this.limits).map(wt => this.getWindowKey(wt));
        const counts = await this._getMultipleCounters(windowKeys);

        let i = 0;
        for (const [windowType, limitConfig] of Object.entries(this.limits)) {
            const count = counts[i++];
            const windowStart = this.getWindowStart(windowType);

            status[windowType] = {
                used: count,
                limit: limitConfig.max,
                remaining: Math.max(0, limitConfig.max - count),
                windowResetMs: windowStart + limitConfig.windowMs - Date.now()
            };
        }

        return status;
    }

    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

export default TripleRateLimiter;
