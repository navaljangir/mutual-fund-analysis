/**
 * Sync Service - Data sync orchestration
 */

import fundDao from '../dao/fund.dao.js';
import navDao from '../dao/nav.dao.js';
import syncStateDao from '../dao/syncState.dao.js';
import analyticsService from './analyticsService.js';
import * as cacheService from './cacheService.js';
import { getMfApiClient } from '../external/index.js';
import { getRedis } from '../initializers/redis.js';
import { formatForDb } from '../utils/dateUtils.js';
import logger from '../utils/logger.js';
import { formatSyncStatus } from '../utils/responseFormatter.js';
import { ERROR_CODES, SYNC_STATUS, SYNC_TYPES } from '../constants/index.js';

class SyncService {
    constructor() {
        this.mfApiClient = null;
    }

    /**
     * Initialize the sync service
     */
    async initialize() {
        const redis = getRedis();
        this.mfApiClient = getMfApiClient(redis);

        // Reset any stale in-progress syncs
        await syncStateDao.resetStaleSyncs(60);
    }

    /**
     * Get sync status for all schemes
     * @returns {Promise<Array>}
     */
    async getSyncStatus() {
        const states = await syncStateDao.findAllLatest();
        return states.map(formatSyncStatus);
    }

    /**
     * Get sync status for a specific scheme
     * @param {string} schemeCode - Scheme code
     * @returns {Promise<Object>}
     */
    async getSyncStatusByScheme(schemeCode) {
        const state = await syncStateDao.findLatestByScheme(schemeCode);
        return state ? formatSyncStatus(state) : null;
    }

    /**
     * Check if sync is currently in progress
     * @returns {Promise<boolean>}
     */
    async isSyncInProgress() {
        return syncStateDao.isAnySyncInProgress();
    }

    /**
     * Trigger sync for all funds
     * @param {Object} options - Sync options
     * @returns {Promise<Object>}
     */
    async triggerSync(options = {}) {
        const { force = false } = options;

        // Check if sync is already in progress
        if (!force && await this.isSyncInProgress()) {
            const error = new Error(ERROR_CODES.SYNC_IN_PROGRESS.message);
            error.errorCode = ERROR_CODES.SYNC_IN_PROGRESS.code;
            error.statusCode = ERROR_CODES.SYNC_IN_PROGRESS.status;
            throw error;
        }

        const schemeCodes = await fundDao.getAllSchemeCodes(true);

        logger.info('Starting sync for all funds', { count: schemeCodes.length });

        const results = {
            total: schemeCodes.length,
            success: 0,
            failed: 0,
            schemes: []
        };

        for (const schemeCode of schemeCodes) {
            try {
                await this.syncScheme(schemeCode);
                results.success++;
                results.schemes.push({ schemeCode, status: 'success' });
            } catch (error) {
                results.failed++;
                results.schemes.push({ schemeCode, status: 'failed', error: error.message });
                logger.error('Sync failed for scheme', { schemeCode, error: error.message });
            }
        }

        // Recompute analytics after sync
        if (results.success > 0) {
            logger.info('Recomputing analytics after sync');
            await analyticsService.computeAllFundsAnalytics();
        }

        logger.info('Sync completed', results);
        return results;
    }

    /**
     * Sync a single scheme (incremental)
     * @param {string} schemeCode - Scheme code
     * @returns {Promise<Object>}
     */
    async syncScheme(schemeCode) {
        if (!this.mfApiClient) {
            await this.initialize();
        }

        const syncState = await syncStateDao.startSync(schemeCode, SYNC_TYPES.INCREMENTAL);

        try {
            // Fetch data from MFAPI
            const schemeData = await this.mfApiClient.fetchScheme(schemeCode);

            if (!schemeData || !schemeData.navHistory || schemeData.navHistory.length === 0) {
                throw new Error('No NAV data received');
            }

            // Get last synced date
            const lastSyncedDate = await navDao.getLastSyncedDate(schemeCode);

            // Filter new NAV records
            let navRecords = schemeData.navHistory;
            if (lastSyncedDate) {
                const lastDate = new Date(lastSyncedDate);
                navRecords = navRecords.filter(n => n.date > lastDate);
            }

            // Insert new NAV records
            if (navRecords.length > 0) {
                const records = navRecords.map(n => ({
                    date: formatForDb(n.date),
                    nav: n.nav
                }));

                await navDao.bulkUpsertNav(schemeCode, records);
            }

            // Update fund metadata
            await fundDao.upsertFund({
                scheme_code: schemeCode,
                scheme_name: schemeData.schemeName,
                amc: this.extractAmc(schemeData.fundHouse),
                category: this.extractCategory(schemeData.schemeCategory),
                is_active: true
            });

            // Get latest NAV date
            const latestNav = navRecords.length > 0 ? navRecords[0] : null;
            const syncedDate = latestNav ? formatForDb(latestNav.date) : lastSyncedDate;

            // Complete sync
            await syncStateDao.completeSync(syncState.id, syncedDate);

            // Invalidate cache
            await cacheService.invalidateFundCache(schemeCode);

            logger.info('Scheme synced', {
                schemeCode,
                newRecords: navRecords.length,
                latestDate: syncedDate
            });

            return {
                schemeCode,
                newRecords: navRecords.length,
                latestDate: syncedDate
            };
        } catch (error) {
            await syncStateDao.failSync(syncState.id, error.message);
            throw error;
        }
    }

    /**
     * Backfill historical data for a scheme
     * @param {string} schemeCode - Scheme code
     * @returns {Promise<Object>}
     */
    async backfillScheme(schemeCode) {
        if (!this.mfApiClient) {
            await this.initialize();
        }

        const syncState = await syncStateDao.startSync(schemeCode, SYNC_TYPES.BACKFILL);

        try {
            // Fetch all historical data from MFAPI
            const schemeData = await this.mfApiClient.fetchScheme(schemeCode);

            if (!schemeData || !schemeData.navHistory || schemeData.navHistory.length === 0) {
                throw new Error('No NAV data received');
            }

            // Insert all NAV records
            const records = schemeData.navHistory.map(n => ({
                date: formatForDb(n.date),
                nav: n.nav
            }));

            const insertedCount = await navDao.bulkUpsertNav(schemeCode, records);

            // Update fund metadata
            await fundDao.upsertFund({
                scheme_code: schemeCode,
                scheme_name: schemeData.schemeName,
                amc: this.extractAmc(schemeData.fundHouse),
                category: this.extractCategory(schemeData.schemeCategory),
                is_active: true
            });

            // Get date range
            const sortedRecords = [...records].sort((a, b) => new Date(a.date) - new Date(b.date));
            const earliestDate = sortedRecords[0].date;
            const latestDate = sortedRecords[sortedRecords.length - 1].date;

            // Complete sync
            await syncStateDao.completeSync(syncState.id, latestDate);

            // Invalidate cache
            await cacheService.invalidateFundCache(schemeCode);

            logger.info('Scheme backfilled', {
                schemeCode,
                totalRecords: insertedCount,
                dateRange: { from: earliestDate, to: latestDate }
            });

            return {
                schemeCode,
                totalRecords: insertedCount,
                dateRange: { from: earliestDate, to: latestDate }
            };
        } catch (error) {
            await syncStateDao.failSync(syncState.id, error.message);
            throw error;
        }
    }

    /**
     * Backfill all schemes
     * @returns {Promise<Object>}
     */
    async backfillAll() {
        const schemeCodes = await fundDao.getAllSchemeCodes(true);

        const results = {
            total: schemeCodes.length,
            success: 0,
            failed: 0,
            schemes: []
        };

        for (const schemeCode of schemeCodes) {
            try {
                const result = await this.backfillScheme(schemeCode);
                results.success++;
                results.schemes.push({ schemeCode, status: 'success', ...result });
            } catch (error) {
                results.failed++;
                results.schemes.push({ schemeCode, status: 'failed', error: error.message });
            }
        }

        // Compute analytics after backfill
        if (results.success > 0) {
            logger.info('Computing analytics after backfill');
            await analyticsService.computeAllFundsAnalytics();
        }

        return results;
    }

    /**
     * Extract AMC from fund house name
     */
    extractAmc(fundHouse) {
        if (!fundHouse) return 'UNKNOWN';

        const amcMapping = {
            'HDFC': 'HDFC',
            'ICICI': 'ICICI',
            'SBI': 'SBI',
            'Axis': 'AXIS',
            'Kotak': 'KOTAK'
        };

        for (const [key, value] of Object.entries(amcMapping)) {
            if (fundHouse.toLowerCase().includes(key.toLowerCase())) {
                return value;
            }
        }

        return 'OTHER';
    }

    /**
     * Extract category from scheme category
     */
    extractCategory(schemeCategory) {
        if (!schemeCategory) return 'OTHER';

        const categoryLower = schemeCategory.toLowerCase();

        if (categoryLower.includes('equity') || categoryLower.includes('stock')) {
            return 'EQUITY';
        }

        if (categoryLower.includes('debt') || categoryLower.includes('bond') ||
            categoryLower.includes('income') || categoryLower.includes('gilt')) {
            return 'DEBT';
        }

        return 'OTHER';
    }

    /**
     * Get rate limit status
     */
    async getRateLimitStatus() {
        if (!this.mfApiClient) {
            await this.initialize();
        }
        return this.mfApiClient.getRateLimitStatus();
    }
}

export default new SyncService();
