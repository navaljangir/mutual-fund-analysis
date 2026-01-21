/**
 * Server Entry Point
 */

import 'dotenv/config';

import app from './app.js';
import config from './config/index.js';
import logger from './utils/logger.js';
import { initializeAll, shutdownAll } from './initializers/index.js';

const PORT = config.server.port;

/**
 * Start the server
 */
async function startServer() {
    try {
        // Initialize all dependencies (database, redis)
        await initializeAll();

        // Start HTTP server
        const server = app.listen(PORT, () => {
            logger.info(`Server started`, {
                port: PORT,
                env: config.server.env,
                nodeVersion: process.version
            });
        });

        // Graceful shutdown handlers
        const shutdown = async (signal) => {
            logger.info(`Received ${signal}, starting graceful shutdown...`);

            // Stop accepting new connections
            server.close(async () => {
                logger.info('HTTP server closed');

                try {
                    await shutdownAll();
                    logger.info('Graceful shutdown complete');
                    process.exit(0);
                } catch (error) {
                    logger.error('Error during shutdown', { error: error.message });
                    process.exit(1);
                }
            });

            // Force shutdown after 30 seconds
            setTimeout(() => {
                logger.error('Forced shutdown after timeout');
                process.exit(1);
            }, 30000);
        };

        process.on('SIGTERM', () => shutdown('SIGTERM'));
        process.on('SIGINT', () => shutdown('SIGINT'));

        // Handle uncaught exceptions
        process.on('uncaughtException', (error) => {
            logger.error('Uncaught exception', {
                error: error.message,
                stack: error.stack
            });
            process.exit(1);
        });

        // Handle unhandled promise rejections
        process.on('unhandledRejection', (reason, promise) => {
            logger.error('Unhandled rejection', {
                reason: reason?.message || reason,
                stack: reason?.stack
            });
        });

    } catch (error) {
        logger.error('Failed to start server', {
            error: error.message,
            stack: error.stack
        });
        process.exit(1);
    }
}

// Start the server
startServer();
