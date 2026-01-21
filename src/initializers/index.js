/**
 * Bootstrap all initializers
 */

import { initDatabase, closeDatabase } from './database.js';
import { initRedis, closeRedis } from './redis.js';
import logger from '../utils/logger.js';

/**
 * Initialize all application dependencies
 */
export async function initializeAll() {
    logger.info('Initializing application dependencies...');

    try {
        await initDatabase();
        await initRedis();
        logger.info('All dependencies initialized successfully');
    } catch (error) {
        logger.error('Failed to initialize dependencies', { error: error.message });
        throw error;
    }
}

/**
 * Graceful shutdown - close all connections
 */
export async function shutdownAll() {
    logger.info('Shutting down application...');

    try {
        await closeRedis();
        await closeDatabase();
        logger.info('Graceful shutdown completed');
    } catch (error) {
        logger.error('Error during shutdown', { error: error.message });
        throw error;
    }
}
