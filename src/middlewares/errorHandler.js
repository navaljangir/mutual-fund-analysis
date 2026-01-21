/**
 * Global Error Handler Middleware
 */

import logger from '../utils/logger.js';
import { error as formatError } from '../utils/responseFormatter.js';
import { HTTP_STATUS, ERROR_CODES } from '../constants/index.js';

/**
 * Application Error class for operational errors
 */
export class AppError extends Error {
    constructor(message, statusCode, errorCode, details = null) {
        super(message);
        this.statusCode = statusCode;
        this.errorCode = errorCode;
        this.details = details;
        this.isOperational = true;

        Error.captureStackTrace(this, this.constructor);
    }

    static fromErrorCode(errorCodeObj, details = null) {
        return new AppError(
            errorCodeObj.message,
            errorCodeObj.status,
            errorCodeObj.code,
            details
        );
    }
}

/**
 * Not Found Error
 */
export class NotFoundError extends AppError {
    constructor(resource = 'Resource') {
        super(`${resource} not found`, HTTP_STATUS.NOT_FOUND, 'NOT_FOUND');
    }
}

/**
 * Validation Error
 */
export class ValidationError extends AppError {
    constructor(message, details = null) {
        super(message, HTTP_STATUS.BAD_REQUEST, ERROR_CODES.VALIDATION_ERROR.code, details);
    }
}

/**
 * Async wrapper to catch errors in async route handlers
 */
export function asyncWrapper(fn) {
    return (req, res, next) => {
        Promise.resolve(fn(req, res, next)).catch(next);
    };
}

/**
 * Global error handler middleware
 */
export function errorHandler(err, req, res, next) {
    // Log the error
    logger.error('Request error', {
        error: err.message,
        stack: err.stack,
        path: req.path,
        method: req.method,
        body: req.body,
        query: req.query,
        params: req.params
    });

    // Handle operational errors (expected errors)
    if (err.isOperational) {
        return res.status(err.statusCode).json(
            formatError(err.errorCode, err.message, err.details)
        );
    }

    // Handle Joi validation errors
    if (err.isJoi || err.name === 'ValidationError') {
        const details = err.details?.map(d => ({
            field: d.path?.join('.'),
            message: d.message
        }));

        return res.status(HTTP_STATUS.BAD_REQUEST).json(
            formatError(
                ERROR_CODES.VALIDATION_ERROR.code,
                'Validation failed',
                details || err.message
            )
        );
    }

    // Handle database errors
    if (err.code && err.code.startsWith('23')) {
        // PostgreSQL constraint violations
        return res.status(HTTP_STATUS.BAD_REQUEST).json(
            formatError(
                ERROR_CODES.DATABASE_ERROR.code,
                'Database constraint violation',
                { pgCode: err.code }
            )
        );
    }

    // Handle Redis errors
    if (err.name === 'ReplyError' || err.name === 'AbortError') {
        return res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
            formatError(ERROR_CODES.CACHE_ERROR.code, ERROR_CODES.CACHE_ERROR.message)
        );
    }

    // Unknown error - don't leak details in production
    const isProd = process.env.NODE_ENV === 'production';

    return res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
        formatError(
            ERROR_CODES.INTERNAL_ERROR.code,
            isProd ? ERROR_CODES.INTERNAL_ERROR.message : err.message,
            isProd ? null : { stack: err.stack }
        )
    );
}

/**
 * 404 handler for unmatched routes
 */
export function notFoundHandler(req, res) {
    res.status(HTTP_STATUS.NOT_FOUND).json(
        formatError('NOT_FOUND', `Route ${req.method} ${req.path} not found`)
    );
}
