/**
 * Redis Connection Initializer
 */

import Redis from 'ioredis';
import config from '../config/index.js';
import logger from '../utils/logger.js';

let redis = null;

/**
 * Initialize Redis connection
 */
export async function initRedis() {
    if (redis) {
        return redis;
    }

    redis = new Redis(config.redis.url, {
        maxRetriesPerRequest: 3,
        retryDelayOnFailover: 100,
        enableReadyCheck: true,
        lazyConnect: false
    });

    redis.on('connect', () => {
        logger.info('Redis connecting...');
    });

    redis.on('ready', () => {
        logger.info('Redis connected and ready', {
            host: config.redis.host,
            port: config.redis.port
        });
    });

    redis.on('error', (err) => {
        logger.error('Redis error', { error: err.message });
    });

    redis.on('close', () => {
        logger.warn('Redis connection closed');
    });

    redis.on('reconnecting', () => {
        logger.info('Redis reconnecting...');
    });

    await new Promise((resolve, reject) => {
        if (redis.status === 'ready') {
            resolve();
        } else {
            redis.once('ready', resolve);
            redis.once('error', reject);
        }
    });

    return redis;
}

/**
 * Get the Redis client
 */
export function getRedis() {
    if (!redis) {
        throw new Error('Redis not initialized. Call initRedis() first.');
    }
    return redis;
}

/**
 * Close Redis connection
 */
export async function closeRedis() {
    if (redis) {
        await redis.quit();
        redis = null;
        logger.info('Redis connection closed');
    }
}

/**
 * Delete keys matching a pattern using SCAN (non-blocking)
 */
export async function deleteByPattern(pattern) {
    const client = getRedis();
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

    return deletedCount;
}
