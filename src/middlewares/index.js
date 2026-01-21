/**
 * Middlewares Index
 */

import { AppError, NotFoundError, ValidationError, asyncWrapper, errorHandler, notFoundHandler } from './errorHandler.js';
import { validate, schemas } from './validator.js';
import { createRateLimiter, strictRateLimiter, standardRateLimiter, syncRateLimiter, perSchemeRateLimiter } from './rateLimiter.js';
import requestLogger from './requestLogger.js';

export {
    // Error handling
    AppError,
    NotFoundError,
    ValidationError,
    asyncWrapper,
    errorHandler,
    notFoundHandler,

    // Validation
    validate,
    schemas,

    // Rate limiting
    createRateLimiter,
    strictRateLimiter,
    standardRateLimiter,
    syncRateLimiter,
    perSchemeRateLimiter,

    // Logging
    requestLogger
};
