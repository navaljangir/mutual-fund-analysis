/**
 * Retry Handler with Exponential Backoff
 * Handles transient failures and rate limiting responses
 */

import config from '../../config/index.js';
import logger from '../../utils/logger.js';
import { RETRYABLE_ERRORS } from '../../constants/index.js';

/**
 * Check if an error is retryable
 * @param {Error} error - The error to check
 * @returns {boolean}
 */
export function isRetryable(error) {
    // Check HTTP status codes
    if (error.response && RETRYABLE_ERRORS.STATUS_CODES.includes(error.response.status)) {
        return true;
    }

    // Check error codes (network errors)
    if (error.code && RETRYABLE_ERRORS.ERROR_CODES.includes(error.code)) {
        return true;
    }

    return false;
}

/**
 * Calculate delay with exponential backoff and jitter
 * @param {number} attempt - Current attempt number (0-indexed)
 * @param {number} baseDelay - Base delay in ms
 * @param {number} maxDelay - Maximum delay in ms
 * @returns {number} - Delay in milliseconds
 */
export function calculateDelay(attempt, baseDelay = config.retry.baseDelayMs, maxDelay = config.retry.maxDelayMs) {
    // Exponential backoff: baseDelay * 2^attempt
    const exponentialDelay = baseDelay * Math.pow(2, attempt);

    // Add jitter (random 0-1000ms) to prevent thundering herd
    const jitter = Math.random() * 1000;

    // Cap at max delay
    return Math.min(exponentialDelay + jitter, maxDelay);
}

/**
 * Sleep for specified milliseconds
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise<void>}
 */
export function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Execute a function with retry logic
 * @param {Function} fn - Async function to execute
 * @param {Object} options - Retry options
 * @returns {Promise<any>} - Result of the function
 */
export async function withRetry(fn, options = {}) {
    const {
        maxRetries = config.retry.maxRetries,
        baseDelayMs = config.retry.baseDelayMs,
        maxDelayMs = config.retry.maxDelayMs,
        onRetry = null,
        context = {}
    } = options;

    let lastError;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            return await fn();
        } catch (error) {
            lastError = error;

            // Check if error is retryable
            if (!isRetryable(error)) {
                logger.error('Non-retryable error', {
                    ...context,
                    error: error.message,
                    attempt
                });
                throw error;
            }

            // Check if we've exhausted retries
            if (attempt === maxRetries) {
                logger.error('Max retries exceeded', {
                    ...context,
                    error: error.message,
                    attempts: attempt + 1
                });
                throw error;
            }

            // Special handling for 429 (rate limited by external API)
            let delay;
            if (error.response && error.response.status === 429) {
                // MFAPI blocks for ~5 minutes on rate limit
                delay = config.retry.rateLimitBlockMs;
                logger.warn('Rate limited by MFAPI, waiting for block to expire', {
                    ...context,
                    delay,
                    attempt
                });
            } else {
                delay = calculateDelay(attempt, baseDelayMs, maxDelayMs);
                logger.warn('Retrying after error', {
                    ...context,
                    error: error.message,
                    delay,
                    attempt,
                    nextAttempt: attempt + 1
                });
            }

            // Call onRetry callback if provided
            if (onRetry) {
                await onRetry(error, attempt, delay);
            }

            await sleep(delay);
        }
    }

    throw lastError;
}

/**
 * Create a retry-wrapped version of a function
 * @param {Function} fn - Function to wrap
 * @param {Object} defaultOptions - Default retry options
 * @returns {Function} - Wrapped function with retry logic
 */
export function createRetryWrapper(fn, defaultOptions = {}) {
    return async (...args) => {
        return withRetry(() => fn(...args), defaultOptions);
    };
}
