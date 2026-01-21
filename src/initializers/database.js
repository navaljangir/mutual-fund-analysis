/**
 * PostgreSQL Database Connection Initializer
 */

import pg from 'pg';
import config from '../config/index.js';
import logger from '../utils/logger.js';

const { Pool } = pg;

let pool = null;

/**
 * Initialize database connection pool
 */
export async function initDatabase() {
    if (pool) {
        return pool;
    }

    pool = new Pool({
        connectionString: config.database.url,
        min: config.database.pool.min,
        max: config.database.pool.max,
        idleTimeoutMillis: config.database.pool.idleTimeoutMs
    });

    pool.on('error', (err) => {
        logger.error('Unexpected database pool error', { error: err.message });
    });

    try {
        const client = await pool.connect();
        const result = await client.query('SELECT NOW()');
        client.release();
        logger.info('Database connected successfully', {
            timestamp: result.rows[0].now,
            host: config.database.host,
            database: config.database.name
        });
    } catch (error) {
        logger.error('Database connection failed', { error: error.message });
        throw error;
    }

    return pool;
}

/**
 * Get the database pool
 */
export function getPool() {
    if (!pool) {
        throw new Error('Database not initialized. Call initDatabase() first.');
    }
    return pool;
}

/**
 * Execute a query
 */
export async function query(text, params) {
    const start = Date.now();
    try {
        const result = await getPool().query(text, params);
        const duration = Date.now() - start;

        if (duration > 1000) {
            logger.warn('Slow query detected', {
                text: text.substring(0, 100),
                duration,
                rows: result.rowCount
            });
        }

        return result;
    } catch (error) {
        logger.error('Query error', {
            text: text.substring(0, 100),
            error: error.message
        });
        throw error;
    }
}

/**
 * Get a client from the pool for transactions
 */
export async function getClient() {
    return getPool().connect();
}

/**
 * Execute a transaction
 */
export async function transaction(callback) {
    const client = await getClient();
    try {
        await client.query('BEGIN');
        const result = await callback(client);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

/**
 * Close database connection pool
 */
export async function closeDatabase() {
    if (pool) {
        await pool.end();
        pool = null;
        logger.info('Database connection pool closed');
    }
}
