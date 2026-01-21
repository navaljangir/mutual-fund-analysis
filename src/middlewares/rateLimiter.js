/**
 * API Rate Limiter Middleware
 * Rate limits incoming requests to our API (not external API calls)
 */

import redisDao from '../dao/redis.dao.js';
import config from '../config/index.js';
import logger from '../utils/logger.js';
import { error as formatError } from '../utils/responseFormatter.js';
import { HTTP_STATUS } from '../constants/index.js';

/**
 * Create rate limiter middleware
 * @param {Object} options - Rate limiter options
 * @returns {Function} - Express middleware
 */
export function createRateLimiter(options = {}) {
    const {
        windowMs = config.apiRateLimit.windowMs,
        maxRequests = config.apiRateLimit.maxRequests,
        keyPrefix = 'api:ratelimit',
        keyGenerator = (req) => req.ip,
        skipFailedRequests = false,
        skipSuccessfulRequests = false,
        handler = null
    } = options;

    return async (req, res, next) => {
        try {
            const key = `${keyPrefix}:${keyGenerator(req)}`;
            const now = Date.now();
            const windowStart = Math.floor(now / windowMs) * windowMs;
            const windowKey = `${key}:${windowStart}`;

            // Get current count
            const countStr = await redisDao.get(windowKey);
            const count = parseInt(countStr || '0', 10);

            // Set rate limit headers
            res.setHeader('X-RateLimit-Limit', maxRequests);
            res.setHeader('X-RateLimit-Remaining', Math.max(0, maxRequests - count - 1));
            res.setHeader('X-RateLimit-Reset', Math.ceil((windowStart + windowMs) / 1000));

            if (count >= maxRequests) {
                const retryAfter = Math.ceil((windowStart + windowMs - now) / 1000);
                res.setHeader('Retry-After', retryAfter);

                logger.warn('API rate limit exceeded', {
                    ip: req.ip,
                    path: req.path,
                    count,
                    limit: maxRequests
                });

                if (handler) {
                    return handler(req, res, next);
                }

                return res.status(HTTP_STATUS.TOO_MANY_REQUESTS).json(
                    formatError(
                        'RATE_LIMITED',
                        'Too many requests, please try again later',
                        { retryAfter }
                    )
                );
            }

            // Increment counter with expiry (atomic)
            const ttlSeconds = Math.ceil(windowMs / 1000) + 1;
            await redisDao.incrWithExpiry(windowKey, ttlSeconds);

            // Track successful/failed requests if configured
            if (skipFailedRequests || skipSuccessfulRequests) {
                res.on('finish', async () => {
                    const shouldSkip =
                        (skipFailedRequests && res.statusCode >= 400) ||
                        (skipSuccessfulRequests && res.statusCode < 400);

                    if (shouldSkip) {
                        await redisDao.decr(windowKey);
                    }
                });
            }

            next();
        } catch (error) {
            logger.error('Rate limiter error', { error: error.message });
            // Fail open - allow request if rate limiter fails
            next();
        }
    };
}

/**
 * Strict rate limiter for sensitive endpoints
 */
export const strictRateLimiter = createRateLimiter({
    windowMs: 60000,    // 1 minute
    maxRequests: 10,    // 10 requests per minute
    keyPrefix: 'api:ratelimit:strict'
});

/**
 * Standard rate limiter for general endpoints
 */
export const standardRateLimiter = createRateLimiter();

/**
 * Sync rate limiter for backfill-all (very strict)
 * Only 1 backfill-all request per 5 minutes per IP
 */
export const syncRateLimiter = createRateLimiter({
    windowMs: 300000,   // 5 minutes
    maxRequests: 1,     // 1 sync per 5 minutes
    keyPrefix: 'api:ratelimit:sync'
});

/**
 * Per-scheme rate limiter for single fund operations
 * Allows backfilling different funds, but limits same fund to 1 per 5 mins
 */
export const perSchemeRateLimiter = createRateLimiter({
    windowMs: 300000,   // 5 minutes
    maxRequests: 1,     // 1 request per scheme per 5 minutes
    keyPrefix: 'api:ratelimit:scheme',
    keyGenerator: (req) => `${req.ip}:${req.params.code || 'unknown'}`
});
