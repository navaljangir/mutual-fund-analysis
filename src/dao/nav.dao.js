/**
 * NAV DAO - Operations for nav_history table
 */

import BaseDao from './base.dao.js';
import logger from '../utils/logger.js';
import { formatForDb } from '../utils/dateUtils.js';

class NavDao extends BaseDao {
    constructor() {
        super('nav_history');
    }

    async findBySchemeAndDate(schemeCode, date) {
        const dateStr = typeof date === 'string' ? date : formatForDb(date);

        const result = await this.query(`
            SELECT * FROM nav_history
            WHERE scheme_code = $1 AND nav_date = $2
        `, [schemeCode, dateStr]);

        return result.rows[0] || null;
    }

    async findClosestNav(schemeCode, targetDate, maxLookbackDays = 10) {
        const targetStr = typeof targetDate === 'string' ? targetDate : formatForDb(targetDate);

        const result = await this.query(`
            SELECT nav_date, nav
            FROM nav_history
            WHERE scheme_code = $1
              AND nav_date <= $2
              AND nav_date >= $2::date - $3
            ORDER BY nav_date DESC
            LIMIT 1
        `, [schemeCode, targetStr, maxLookbackDays]);

        return result.rows[0] || null;
    }

    async getNavHistory(schemeCode, startDate, endDate) {
        const startStr = typeof startDate === 'string' ? startDate : formatForDb(startDate);
        const endStr = typeof endDate === 'string' ? endDate : formatForDb(endDate);

        const result = await this.query(`
            SELECT nav_date, nav
            FROM nav_history
            WHERE scheme_code = $1
              AND nav_date >= $2
              AND nav_date <= $3
            ORDER BY nav_date ASC
        `, [schemeCode, startStr, endStr]);

        return result.rows;
    }

    async getFullNavHistory(schemeCode, limit = 3650) {
        const result = await this.query(`
            SELECT nav_date, nav
            FROM nav_history
            WHERE scheme_code = $1
            ORDER BY nav_date ASC
            LIMIT $2
        `, [schemeCode, limit]);

        return result.rows;
    }

    async getLatestNav(schemeCode) {
        const result = await this.query(`
            SELECT nav_date, nav
            FROM nav_history
            WHERE scheme_code = $1
            ORDER BY nav_date DESC
            LIMIT 1
        `, [schemeCode]);

        return result.rows[0] || null;
    }

    async getEarliestNav(schemeCode) {
        const result = await this.query(`
            SELECT nav_date, nav
            FROM nav_history
            WHERE scheme_code = $1
            ORDER BY nav_date ASC
            LIMIT 1
        `, [schemeCode]);

        return result.rows[0] || null;
    }

    async getDataBounds(schemeCode) {
        const result = await this.query(`
            SELECT
                MIN(nav_date) as start_date,
                MAX(nav_date) as end_date,
                COUNT(*) as data_points
            FROM nav_history
            WHERE scheme_code = $1
        `, [schemeCode]);

        return result.rows[0];
    }

    async upsertNav(schemeCode, date, nav) {
        const dateStr = typeof date === 'string' ? date : formatForDb(date);

        const result = await this.query(`
            INSERT INTO nav_history (scheme_code, nav_date, nav)
            VALUES ($1, $2, $3)
            ON CONFLICT (scheme_code, nav_date)
            DO UPDATE SET nav = EXCLUDED.nav
            RETURNING *
        `, [schemeCode, dateStr, nav]);

        return result.rows[0];
    }

    async bulkUpsertNav(schemeCode, navRecords) {
        if (!navRecords || navRecords.length === 0) return 0;

        const batchSize = 1000;
        let totalInserted = 0;

        for (let i = 0; i < navRecords.length; i += batchSize) {
            const batch = navRecords.slice(i, i + batchSize);

            const values = [];
            const placeholders = [];

            batch.forEach((record, index) => {
                const dateStr = typeof record.date === 'string' ? record.date : formatForDb(record.date);
                const offset = index * 3;
                placeholders.push(`($${offset + 1}, $${offset + 2}, $${offset + 3})`);
                values.push(schemeCode, dateStr, record.nav);
            });

            await this.query(`
                INSERT INTO nav_history (scheme_code, nav_date, nav)
                VALUES ${placeholders.join(', ')}
                ON CONFLICT (scheme_code, nav_date)
                DO UPDATE SET nav = EXCLUDED.nav
            `, values);

            totalInserted += batch.length;
        }

        logger.info('Bulk NAV upsert completed', { schemeCode, totalRecords: totalInserted });
        return totalInserted;
    }

    async countByScheme(schemeCode) {
        const result = await this.query(`
            SELECT COUNT(*) as count
            FROM nav_history
            WHERE scheme_code = $1
        `, [schemeCode]);

        return parseInt(result.rows[0].count, 10);
    }

    async deleteByScheme(schemeCode) {
        const result = await this.query(`
            DELETE FROM nav_history
            WHERE scheme_code = $1
        `, [schemeCode]);

        return result.rowCount;
    }

    async getLastSyncedDate(schemeCode) {
        const latest = await this.getLatestNav(schemeCode);
        return latest ? latest.nav_date : null;
    }
}

export default new NavDao();
