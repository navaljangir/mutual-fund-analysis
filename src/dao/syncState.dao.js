/**
 * Sync State DAO - Operations for sync_state table
 */

import BaseDao from './base.dao.js';
import logger from '../utils/logger.js';
import { SYNC_STATUS } from '../constants/index.js';

class SyncStateDao extends BaseDao {
    constructor() {
        super('sync_state');
    }

    async findBySchemeAndType(schemeCode, syncType) {
        const result = await this.query(`
            SELECT * FROM sync_state
            WHERE scheme_code = $1 AND sync_type = $2
            ORDER BY created_at DESC
            LIMIT 1
        `, [schemeCode, syncType]);

        return result.rows[0] || null;
    }

    async findLatestByScheme(schemeCode) {
        const result = await this.query(`
            SELECT * FROM sync_state
            WHERE scheme_code = $1
            ORDER BY updated_at DESC
            LIMIT 1
        `, [schemeCode]);

        return result.rows[0] || null;
    }

    async findAllLatest() {
        const result = await this.query(`
            SELECT DISTINCT ON (scheme_code) *
            FROM sync_state
            ORDER BY scheme_code, updated_at DESC
        `);

        return result.rows;
    }

    async findInProgress() {
        const result = await this.query(`
            SELECT * FROM sync_state
            WHERE status = $1
            ORDER BY started_at DESC
        `, [SYNC_STATUS.IN_PROGRESS]);

        return result.rows;
    }

    async isAnySyncInProgress() {
        const result = await this.query(`
            SELECT COUNT(*) as count FROM sync_state
            WHERE status = $1
        `, [SYNC_STATUS.IN_PROGRESS]);

        return parseInt(result.rows[0].count, 10) > 0;
    }

    async startSync(schemeCode, syncType) {
        const result = await this.query(`
            INSERT INTO sync_state (scheme_code, sync_type, status, started_at)
            VALUES ($1, $2, $3, NOW())
            RETURNING *
        `, [schemeCode, syncType, SYNC_STATUS.IN_PROGRESS]);

        logger.info('Sync started', { schemeCode, syncType });
        return result.rows[0];
    }

    async updateProgress(id, lastSyncedDate) {
        const result = await this.query(`
            UPDATE sync_state
            SET last_synced_date = $1, updated_at = NOW()
            WHERE id = $2
            RETURNING *
        `, [lastSyncedDate, id]);

        return result.rows[0];
    }

    async completeSync(id, lastSyncedDate) {
        const result = await this.query(`
            UPDATE sync_state
            SET status = $1, last_synced_date = $2, completed_at = NOW(), updated_at = NOW()
            WHERE id = $3
            RETURNING *
        `, [SYNC_STATUS.COMPLETED, lastSyncedDate, id]);

        logger.info('Sync completed', { id, lastSyncedDate });
        return result.rows[0];
    }

    async failSync(id, errorMessage) {
        const result = await this.query(`
            UPDATE sync_state
            SET status = $1, error_message = $2, updated_at = NOW()
            WHERE id = $3
            RETURNING *
        `, [SYNC_STATUS.FAILED, errorMessage, id]);

        logger.error('Sync failed', { id, errorMessage });
        return result.rows[0];
    }

    async resetStaleSyncs(staleMinutes = 60) {
        const result = await this.query(`
            UPDATE sync_state
            SET status = $1, error_message = 'Reset due to stale state', updated_at = NOW()
            WHERE status = $2
              AND started_at < NOW() - INTERVAL '${staleMinutes} minutes'
            RETURNING *
        `, [SYNC_STATUS.FAILED, SYNC_STATUS.IN_PROGRESS]);

        if (result.rows.length > 0) {
            logger.warn('Reset stale syncs', { count: result.rows.length });
        }

        return result.rows;
    }

    async getSummary() {
        const result = await this.query(`
            SELECT
                status,
                COUNT(*) as count,
                MAX(updated_at) as last_updated
            FROM (
                SELECT DISTINCT ON (scheme_code) *
                FROM sync_state
                ORDER BY scheme_code, updated_at DESC
            ) latest
            GROUP BY status
        `);

        return result.rows;
    }

    async getSchemesNeedingSync(staleDays = 1) {
        const result = await this.query(`
            SELECT f.scheme_code
            FROM funds f
            LEFT JOIN LATERAL (
                SELECT last_synced_date
                FROM sync_state
                WHERE scheme_code = f.scheme_code AND status = $1
                ORDER BY completed_at DESC
                LIMIT 1
            ) s ON true
            WHERE f.is_active = true
              AND (s.last_synced_date IS NULL OR s.last_synced_date < CURRENT_DATE - $2)
        `, [SYNC_STATUS.COMPLETED, staleDays]);

        return result.rows.map(r => r.scheme_code);
    }
}

export default new SyncStateDao();
