/**
 * Redis DAO - Centralized Redis operations
 * Similar to database DAOs but for Redis commands
 */

import { getRedis } from '../initializers/redis.js';
import logger from '../utils/logger.js';

class RedisDao {
    /**
     * Get the Redis client
     */
    getClient() {
        return getRedis();
    }

    // ==================== Basic Operations ====================

    /**
     * GET - Get value by key
     * @param {string} key - Redis key
     * @returns {Promise<string|null>}
     */
    async get(key) {
        try {
            return await this.getClient().get(key);
        } catch (error) {
            logger.error('Redis GET error', { key, error: error.message });
            throw error;
        }
    }

    /**
     * GET with JSON parse
     * @param {string} key - Redis key
     * @returns {Promise<any|null>}
     */
    async getJson(key) {
        const value = await this.get(key);
        return value ? JSON.parse(value) : null;
    }

    /**
     * SET - Set value with optional expiry
     * @param {string} key - Redis key
     * @param {string} value - Value to set
     * @param {Object} options - { ex: seconds, px: milliseconds, nx: boolean, xx: boolean }
     * @returns {Promise<string|null>}
     */
    async set(key, value, options = {}) {
        try {
            const args = [key, value];

            if (options.ex) {
                args.push('EX', options.ex);
            } else if (options.px) {
                args.push('PX', options.px);
            }

            if (options.nx) {
                args.push('NX');
            } else if (options.xx) {
                args.push('XX');
            }

            return await this.getClient().set(...args);
        } catch (error) {
            logger.error('Redis SET error', { key, error: error.message });
            throw error;
        }
    }

    /**
     * SET with JSON stringify
     * @param {string} key - Redis key
     * @param {any} value - Value to set (will be JSON stringified)
     * @param {Object} options - { ex: seconds, px: milliseconds, nx: boolean, xx: boolean }
     * @returns {Promise<string|null>}
     */
    async setJson(key, value, options = {}) {
        return this.set(key, JSON.stringify(value), options);
    }

    /**
     * SETEX - Set with expiry in seconds
     * @param {string} key - Redis key
     * @param {number} seconds - TTL in seconds
     * @param {string} value - Value to set
     * @returns {Promise<string>}
     */
    async setex(key, seconds, value) {
        try {
            return await this.getClient().setex(key, seconds, value);
        } catch (error) {
            logger.error('Redis SETEX error', { key, seconds, error: error.message });
            throw error;
        }
    }

    /**
     * SETEX with JSON stringify
     * @param {string} key - Redis key
     * @param {number} seconds - TTL in seconds
     * @param {any} value - Value to set (will be JSON stringified)
     * @returns {Promise<string>}
     */
    async setexJson(key, seconds, value) {
        return this.setex(key, seconds, JSON.stringify(value));
    }

    /**
     * DEL - Delete one or more keys
     * @param {...string} keys - Keys to delete
     * @returns {Promise<number>} - Number of keys deleted
     */
    async del(...keys) {
        try {
            return await this.getClient().del(...keys);
        } catch (error) {
            logger.error('Redis DEL error', { keys, error: error.message });
            throw error;
        }
    }

    /**
     * EXISTS - Check if key exists
     * @param {string} key - Redis key
     * @returns {Promise<number>} - 1 if exists, 0 if not
     */
    async exists(key) {
        try {
            return await this.getClient().exists(key);
        } catch (error) {
            logger.error('Redis EXISTS error', { key, error: error.message });
            throw error;
        }
    }

    /**
     * EXPIRE - Set TTL on existing key
     * @param {string} key - Redis key
     * @param {number} seconds - TTL in seconds
     * @returns {Promise<number>} - 1 if set, 0 if key doesn't exist
     */
    async expire(key, seconds) {
        try {
            return await this.getClient().expire(key, seconds);
        } catch (error) {
            logger.error('Redis EXPIRE error', { key, seconds, error: error.message });
            throw error;
        }
    }

    /**
     * TTL - Get remaining TTL
     * @param {string} key - Redis key
     * @returns {Promise<number>} - TTL in seconds, -1 if no expiry, -2 if not exists
     */
    async ttl(key) {
        try {
            return await this.getClient().ttl(key);
        } catch (error) {
            logger.error('Redis TTL error', { key, error: error.message });
            throw error;
        }
    }

    // ==================== Counter Operations ====================

    /**
     * INCR - Increment by 1
     * @param {string} key - Redis key
     * @returns {Promise<number>} - New value
     */
    async incr(key) {
        try {
            return await this.getClient().incr(key);
        } catch (error) {
            logger.error('Redis INCR error', { key, error: error.message });
            throw error;
        }
    }

    /**
     * INCRBY - Increment by amount
     * @param {string} key - Redis key
     * @param {number} amount - Amount to increment
     * @returns {Promise<number>} - New value
     */
    async incrby(key, amount) {
        try {
            return await this.getClient().incrby(key, amount);
        } catch (error) {
            logger.error('Redis INCRBY error', { key, amount, error: error.message });
            throw error;
        }
    }

    /**
     * DECR - Decrement by 1
     * @param {string} key - Redis key
     * @returns {Promise<number>} - New value
     */
    async decr(key) {
        try {
            return await this.getClient().decr(key);
        } catch (error) {
            logger.error('Redis DECR error', { key, error: error.message });
            throw error;
        }
    }

    // ==================== Atomic Operations ====================

    /**
     * Acquire a lock (using SET NX)
     * @param {string} lockKey - Lock key
     * @param {number} ttlSeconds - Lock TTL
     * @returns {Promise<boolean>} - True if lock acquired
     */
    async acquireLock(lockKey, ttlSeconds = 30) {
        const result = await this.set(lockKey, '1', { ex: ttlSeconds, nx: true });
        return result === 'OK';
    }

    /**
     * Release a lock
     * @param {string} lockKey - Lock key
     * @returns {Promise<number>}
     */
    async releaseLock(lockKey) {
        return this.del(lockKey);
    }

    /**
     * Increment counter with expiry (atomic)
     * Used for rate limiting
     * @param {string} key - Counter key
     * @param {number} ttlSeconds - TTL in seconds
     * @returns {Promise<number>} - New counter value
     */
    async incrWithExpiry(key, ttlSeconds) {
        const multi = this.getClient().multi();
        multi.incr(key);
        multi.expire(key, ttlSeconds);
        const results = await multi.exec();
        return results[0][1]; // Return the INCR result
    }

    // ==================== Multi/Transaction ====================

    /**
     * Execute multiple commands atomically
     * @param {Function} callback - Function that receives pipeline and adds commands
     * @returns {Promise<Array>} - Array of results
     */
    async multi(callback) {
        const pipeline = this.getClient().multi();
        callback(pipeline);
        return await pipeline.exec();
    }

    /**
     * Increment multiple counters with expiry (for rate limiting)
     * @param {Array<{key: string, ttlSeconds: number}>} counters - Counters to increment
     * @returns {Promise<Array>}
     */
    async incrMultipleWithExpiry(counters) {
        return this.multi((pipeline) => {
            for (const { key, ttlSeconds } of counters) {
                pipeline.incr(key);
                pipeline.expire(key, ttlSeconds);
            }
        });
    }

    /**
     * Get multiple counters
     * @param {Array<string>} keys - Keys to get
     * @returns {Promise<Array<number>>} - Counter values
     */
    async getMultipleCounters(keys) {
        const results = await this.multi((pipeline) => {
            for (const key of keys) {
                pipeline.get(key);
            }
        });
        return results.map(([err, val]) => parseInt(val || '0', 10));
    }

    // ==================== Pattern Operations ====================

    /**
     * Delete keys by pattern using SCAN (non-blocking)
     * @param {string} pattern - Key pattern (e.g., 'cache:*')
     * @returns {Promise<number>} - Number of deleted keys
     */
    async deleteByPattern(pattern) {
        const client = this.getClient();
        let cursor = '0';
        let deletedCount = 0;

        do {
            const [newCursor, keys] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
            cursor = newCursor;

            if (keys.length > 0) {
                await client.del(...keys);
                deletedCount += keys.length;
            }
        } while (cursor !== '0');

        logger.debug('Redis deleteByPattern', { pattern, deletedCount });
        return deletedCount;
    }

    /**
     * Find keys by pattern using SCAN
     * @param {string} pattern - Key pattern
     * @returns {Promise<Array<string>>} - Matching keys
     */
    async keys(pattern) {
        const client = this.getClient();
        let cursor = '0';
        const allKeys = [];

        do {
            const [newCursor, keys] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
            cursor = newCursor;
            allKeys.push(...keys);
        } while (cursor !== '0');

        return allKeys;
    }

    // ==================== Cache Helpers ====================

    /**
     * Get or set with callback (cache-aside pattern)
     * @param {string} key - Cache key
     * @param {number} ttlSeconds - TTL in seconds
     * @param {Function} fetchFn - Function to fetch data if not cached
     * @returns {Promise<any>}
     */
    async getOrSet(key, ttlSeconds, fetchFn) {
        const cached = await this.getJson(key);
        if (cached !== null) {
            return cached;
        }

        const data = await fetchFn();
        await this.setexJson(key, ttlSeconds, data);
        return data;
    }

    /**
     * Get with SWR entry format (used by cacheService)
     * @param {string} key - Cache key
     * @returns {Promise<{data: any, staleAt: number, expireAt: number}|null>}
     */
    async getSwrEntry(key) {
        return this.getJson(key);
    }

    /**
     * Set SWR entry
     * @param {string} key - Cache key
     * @param {any} data - Data to cache
     * @param {number} staleAfterMs - Stale after milliseconds
     * @param {number} expireAfterMs - Expire after milliseconds
     * @returns {Promise<string>}
     */
    async setSwrEntry(key, data, staleAfterMs, expireAfterMs) {
        const now = Date.now();
        const entry = {
            data,
            fetchedAt: now,
            staleAt: now + staleAfterMs,
            expireAt: now + expireAfterMs
        };
        const ttlSeconds = Math.ceil(expireAfterMs / 1000);
        return this.setexJson(key, ttlSeconds, entry);
    }
}

export default new RedisDao();
