/**
 * Request Logger Middleware
 */

import logger from '../utils/logger.js';

/**
 * Request logging middleware
 */
export default function requestLogger(req, res, next) {
    const startTime = Date.now();

    // Log request
    logger.debug('Incoming request', {
        method: req.method,
        path: req.path,
        query: req.query,
        ip: req.ip
    });

    // Log response when finished
    res.on('finish', () => {
        const duration = Date.now() - startTime;

        const logData = {
            method: req.method,
            path: req.path,
            status: res.statusCode,
            duration: `${duration}ms`,
            ip: req.ip
        };

        // Warn for slow requests
        if (duration > 200) {
            logger.warn('Slow request', logData);
        } else if (res.statusCode >= 400) {
            logger.warn('Request error', logData);
        } else {
            logger.info('Request completed', logData);
        }
    });

    next();
}
