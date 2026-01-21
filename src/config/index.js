/**
 * Central configuration loader
 * Loads and validates all environment variables
 */

import dotenv from 'dotenv';
dotenv.config();

const config = {
    // Server
    server: {
        port: parseInt(process.env.PORT, 10) || 3000,
        env: process.env.NODE_ENV || 'development',
        isDev: process.env.NODE_ENV === 'development',
        isProd: process.env.NODE_ENV === 'production'
    },

    // Database (PostgreSQL)
    database: {
        url: process.env.DATABASE_URL,
        host: process.env.DB_HOST || 'localhost',
        port: parseInt(process.env.DB_PORT, 10) || 5432,
        name: process.env.DB_NAME || 'mutual_fund_analytics',
        user: process.env.DB_USER || 'mfadmin',
        password: process.env.DB_PASSWORD || 'mfpassword',
        pool: {
            min: parseInt(process.env.DB_POOL_MIN, 10) || 2,
            max: parseInt(process.env.DB_POOL_MAX, 10) || 10,
            idleTimeoutMs: parseInt(process.env.DB_IDLE_TIMEOUT, 10) || 30000
        }
    },

    // Redis
    redis: {
        url: process.env.REDIS_URL || 'redis://localhost:6379',
        host: process.env.REDIS_HOST || 'localhost',
        port: parseInt(process.env.REDIS_PORT, 10) || 6379,
        password: process.env.REDIS_PASSWORD || undefined,
        db: parseInt(process.env.REDIS_DB, 10) || 0
    },

    // MFAPI External Service
    mfapi: {
        baseUrl: process.env.MFAPI_BASE_URL || 'https://api.mfapi.in/mf',
        timeout: parseInt(process.env.MFAPI_TIMEOUT, 10) || 30000
    },

    // Rate Limiting (for MFAPI calls)
    rateLimit: {
        second: parseInt(process.env.RATE_LIMIT_SECOND, 10) || 2,
        minute: parseInt(process.env.RATE_LIMIT_MINUTE, 10) || 50,
        hour: parseInt(process.env.RATE_LIMIT_HOUR, 10) || 300,
        persistIntervalMs: 10000
    },

    // Retry Configuration
    retry: {
        maxRetries: parseInt(process.env.RETRY_MAX_ATTEMPTS, 10) || 5,
        baseDelayMs: parseInt(process.env.RETRY_BASE_DELAY, 10) || 1000,
        maxDelayMs: parseInt(process.env.RETRY_MAX_DELAY, 10) || 60000,
        rateLimitBlockMs: 5 * 60 * 1000
    },

    // Cache TTLs (in seconds)
    cache: {
        ttl: {
            fundList: parseInt(process.env.CACHE_TTL_FUND_LIST, 10) || 3600,
            fundDetails: parseInt(process.env.CACHE_TTL_FUND_DETAILS, 10) || 300,
            analytics: parseInt(process.env.CACHE_TTL_ANALYTICS, 10) || 3600,
            rankings: parseInt(process.env.CACHE_TTL_RANKINGS, 10) || 3600,
            latestNav: parseInt(process.env.CACHE_TTL_LATEST_NAV, 10) || 1800
        },
        swr: {
            fundListStaleMs: parseInt(process.env.SWR_STALE_FUND_LIST, 10) * 1000 || 21600000,
            fundListExpireMs: 86400000,
            analyticsStaleMs: parseInt(process.env.SWR_STALE_ANALYTICS, 10) * 1000 || 3600000,
            analyticsExpireMs: 90000000,
            latestNavStaleMs: 1800000,
            latestNavExpireMs: 86400000
        }
    },

    // Sync Configuration
    sync: {
        cronSchedule: process.env.SYNC_CRON || '0 23 * * *',
        batchSize: parseInt(process.env.SYNC_BATCH_SIZE, 10) || 10,
        concurrency: parseInt(process.env.SYNC_CONCURRENCY, 10) || 1
    },

    // Logging
    logging: {
        level: process.env.LOG_LEVEL || 'info',
        format: process.env.LOG_FORMAT || 'json'
    },

    // API Rate Limiting (for our own API)
    apiRateLimit: {
        windowMs: parseInt(process.env.API_RATE_LIMIT_WINDOW, 10) || 60000,
        maxRequests: parseInt(process.env.API_RATE_LIMIT_MAX, 10) || 100
    }
};

/**
 * Validate required configuration
 */
function validateConfig() {
    const required = [
        { key: 'database.url', value: config.database.url, fallback: true },
        { key: 'mfapi.baseUrl', value: config.mfapi.baseUrl }
    ];

    const errors = [];

    for (const { key, value, fallback } of required) {
        if (!value && !fallback) {
            errors.push(`Missing required config: ${key}`);
        }
    }

    if (!config.database.url) {
        config.database.url = `postgresql://${config.database.user}:${config.database.password}@${config.database.host}:${config.database.port}/${config.database.name}`;
    }

    if (errors.length > 0) {
        throw new Error(`Configuration errors:\n${errors.join('\n')}`);
    }

    return true;
}

validateConfig();

export default config;
