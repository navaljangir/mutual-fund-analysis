/**
 * MFAPI HTTP Client
 * Fetches mutual fund data from mfapi.in
 */

import axios from 'axios';
import config from '../../config/index.js';
import logger from '../../utils/logger.js';
import { parseNavDate } from '../../utils/dateUtils.js';
import { withRetry } from './retryHandler.js';
import TripleRateLimiter from './rateLimiter.js';

class MfApiClient {
    constructor(redisClient) {
        this.baseUrl = config.mfapi.baseUrl;
        this.timeout = config.mfapi.timeout;
        this.rateLimiter = new TripleRateLimiter(redisClient);

        this.httpClient = axios.create({
            baseURL: this.baseUrl,
            timeout: this.timeout,
            headers: {
                'Accept': 'application/json',
                'User-Agent': 'MutualFundAnalytics/1.0'
            }
        });

        // Request interceptor for logging
        this.httpClient.interceptors.request.use(
            (requestConfig) => {
                logger.debug('MFAPI request', {
                    url: requestConfig.url,
                    method: requestConfig.method
                });
                return requestConfig;
            },
            (error) => Promise.reject(error)
        );

        // Response interceptor for logging
        this.httpClient.interceptors.response.use(
            (response) => {
                logger.debug('MFAPI response', {
                    url: response.config.url,
                    status: response.status
                });
                return response;
            },
            (error) => {
                logger.error('MFAPI error', {
                    url: error.config?.url,
                    status: error.response?.status,
                    message: error.message
                });
                return Promise.reject(error);
            }
        );
    }

    /**
     * Make a rate-limited request with retry
     * @param {Function} requestFn - Function that makes the actual request
     * @param {Object} context - Context for logging
     * @returns {Promise<any>}
     */
    async makeRateLimitedRequest(requestFn, context = {}) {
        // Wait for rate limit slot
        const hasSlot = await this.rateLimiter.waitForSlot();
        if (!hasSlot) {
            throw new Error('Rate limit timeout - could not acquire slot');
        }

        // Record the request before making it
        await this.rateLimiter.recordRequest();

        // Make the request with retry
        return withRetry(requestFn, { context });
    }

    /**
     * Fetch scheme details including full NAV history
     * @param {string} schemeCode - The mutual fund scheme code
     * @returns {Promise<Object>} - Scheme data with NAV history
     */
    async fetchScheme(schemeCode) {
        const response = await this.makeRateLimitedRequest(
            () => this.httpClient.get(`/${schemeCode}`),
            { operation: 'fetchScheme', schemeCode }
        );

        const data = response.data;

        if (!data || data.status === 'ERROR') {
            throw new Error(`Scheme not found: ${schemeCode}`);
        }

        return this.transformSchemeData(data);
    }

    /**
     * Fetch latest NAV only (still uses full API but extracts latest)
     * @param {string} schemeCode - The mutual fund scheme code
     * @returns {Promise<Object>} - Latest NAV data
     */
    async fetchLatestNav(schemeCode) {
        const schemeData = await this.fetchScheme(schemeCode);

        if (!schemeData.navHistory || schemeData.navHistory.length === 0) {
            return null;
        }

        // NAV history is returned in descending order (latest first)
        return {
            schemeCode,
            schemeName: schemeData.schemeName,
            nav: schemeData.navHistory[0].nav,
            date: schemeData.navHistory[0].date
        };
    }

    /**
     * Fetch all available schemes (for discovery)
     * Note: This is a heavy endpoint, use sparingly
     * @returns {Promise<Array>} - List of all schemes
     */
    async fetchAllSchemes() {
        const response = await this.makeRateLimitedRequest(
            () => this.httpClient.get('/'),
            { operation: 'fetchAllSchemes' }
        );

        return response.data || [];
    }

    /**
     * Search schemes by name
     * @param {string} query - Search query
     * @returns {Promise<Array>} - Matching schemes
     */
    async searchSchemes(query) {
        const response = await this.makeRateLimitedRequest(
            () => this.httpClient.get(`/search`, { params: { q: query } }),
            { operation: 'searchSchemes', query }
        );

        return response.data || [];
    }

    /**
     * Transform raw API response to internal format
     * @param {Object} data - Raw API response
     * @returns {Object} - Transformed data
     */
    transformSchemeData(data) {
        const navHistory = (data.data || []).map(item => ({
            date: parseNavDate(item.date),
            nav: parseFloat(item.nav),
            rawDate: item.date
        }));

        // Sort by date descending (most recent first)
        navHistory.sort((a, b) => b.date - a.date);

        return {
            schemeCode: data.meta?.scheme_code?.toString(),
            schemeName: data.meta?.scheme_name,
            fundHouse: data.meta?.fund_house,
            schemeType: data.meta?.scheme_type,
            schemeCategory: data.meta?.scheme_category,
            navHistory
        };
    }

    /**
     * Get rate limiter status (for monitoring)
     */
    async getRateLimitStatus() {
        return this.rateLimiter.getStatus();
    }
}

// Singleton instance
let clientInstance = null;

/**
 * Get or create the MFAPI client instance
 * @param {Object} redisClient - Redis client
 * @returns {MfApiClient}
 */
export function getMfApiClient(redisClient) {
    if (!clientInstance) {
        clientInstance = new MfApiClient(redisClient);
    }
    return clientInstance;
}

/**
 * Reset the client instance (for testing)
 */
export function resetClient() {
    clientInstance = null;
}

export { MfApiClient };
