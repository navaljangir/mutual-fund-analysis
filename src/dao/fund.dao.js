/**
 * Fund DAO - CRUD operations for funds table
 */

import BaseDao from './base.dao.js';

class FundDao extends BaseDao {
    constructor() {
        super('funds');
    }

    async findBySchemeCode(schemeCode) {
        const result = await this.query(`
            SELECT * FROM funds
            WHERE scheme_code = $1
        `, [schemeCode]);

        return result.rows[0] || null;
    }

    async findAllActive(options = {}) {
        const { limit = 100, offset = 0 } = options;

        const result = await this.query(`
            SELECT * FROM funds
            WHERE is_active = true
            ORDER BY scheme_name
            LIMIT $1 OFFSET $2
        `, [limit, offset]);

        return result.rows;
    }

    async findByAmc(amc, options = {}) {
        const { limit = 100, offset = 0, activeOnly = true } = options;

        let sql = `
            SELECT * FROM funds
            WHERE amc = $1
        `;

        if (activeOnly) {
            sql += ' AND is_active = true';
        }

        sql += ' ORDER BY scheme_name LIMIT $2 OFFSET $3';

        const result = await this.query(sql, [amc, limit, offset]);
        return result.rows;
    }

    async findByCategory(category, options = {}) {
        const { limit = 100, offset = 0, activeOnly = true } = options;

        let sql = `
            SELECT * FROM funds
            WHERE category = $1
        `;

        if (activeOnly) {
            sql += ' AND is_active = true';
        }

        sql += ' ORDER BY scheme_name LIMIT $2 OFFSET $3';

        const result = await this.query(sql, [category, limit, offset]);
        return result.rows;
    }

    async findByAmcAndCategory(amc, category, options = {}) {
        const { limit = 100, offset = 0, activeOnly = true } = options;

        let sql = `
            SELECT * FROM funds
            WHERE amc = $1 AND category = $2
        `;

        if (activeOnly) {
            sql += ' AND is_active = true';
        }

        sql += ' ORDER BY scheme_name LIMIT $3 OFFSET $4';

        const result = await this.query(sql, [amc, category, limit, offset]);
        return result.rows;
    }

    async findWithLatestNav(filters = {}, options = {}) {
        const { amc, category, activeOnly = true } = filters;
        const { limit = 100, offset = 0 } = options;

        let whereConditions = [];
        let params = [];
        let paramIndex = 1;

        if (activeOnly) {
            whereConditions.push('f.is_active = true');
        }

        if (amc) {
            whereConditions.push(`f.amc = $${paramIndex++}`);
            params.push(amc);
        }

        if (category) {
            whereConditions.push(`f.category = $${paramIndex++}`);
            params.push(category);
        }

        const whereClause = whereConditions.length > 0
            ? 'WHERE ' + whereConditions.join(' AND ')
            : '';

        params.push(limit, offset);

        const result = await this.query(`
            SELECT f.*,
                   n.nav as latest_nav,
                   n.nav_date
            FROM funds f
            LEFT JOIN LATERAL (
                SELECT nav, nav_date
                FROM nav_history
                WHERE scheme_code = f.scheme_code
                ORDER BY nav_date DESC
                LIMIT 1
            ) n ON true
            ${whereClause}
            ORDER BY f.scheme_name
            LIMIT $${paramIndex++} OFFSET $${paramIndex}
        `, params);

        return result.rows;
    }

    async countByFilters(filters = {}) {
        const { amc, category, activeOnly = true } = filters;

        let whereConditions = [];
        let params = [];
        let paramIndex = 1;

        if (activeOnly) {
            whereConditions.push('is_active = true');
        }

        if (amc) {
            whereConditions.push(`amc = $${paramIndex++}`);
            params.push(amc);
        }

        if (category) {
            whereConditions.push(`category = $${paramIndex++}`);
            params.push(category);
        }

        const whereClause = whereConditions.length > 0
            ? 'WHERE ' + whereConditions.join(' AND ')
            : '';

        const result = await this.query(`
            SELECT COUNT(*) as count FROM funds ${whereClause}
        `, params);

        return parseInt(result.rows[0].count, 10);
    }

    async upsertFund(fundData) {
        const { scheme_code, scheme_name, amc, category, is_active = true } = fundData;

        const result = await this.query(`
            INSERT INTO funds (scheme_code, scheme_name, amc, category, is_active)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (scheme_code)
            DO UPDATE SET
                scheme_name = EXCLUDED.scheme_name,
                amc = EXCLUDED.amc,
                category = EXCLUDED.category,
                is_active = EXCLUDED.is_active,
                updated_at = NOW()
            RETURNING *
        `, [scheme_code, scheme_name, amc, category, is_active]);

        return result.rows[0];
    }

    async deactivate(schemeCode) {
        const result = await this.query(`
            UPDATE funds
            SET is_active = false, updated_at = NOW()
            WHERE scheme_code = $1
            RETURNING *
        `, [schemeCode]);

        return result.rows[0];
    }

    async getAllSchemeCodes(activeOnly = true) {
        let sql = 'SELECT scheme_code FROM funds';
        if (activeOnly) {
            sql += ' WHERE is_active = true';
        }

        const result = await this.query(sql);
        return result.rows.map(row => row.scheme_code);
    }

    /**
     * Find funds with cursor-based pagination
     * Cursor format: fund ID (we use scheme_name for ordering, ID for cursor position)
     */
    async findWithLatestNavCursor(filters = {}, options = {}) {
        const { amc, category, activeOnly = true } = filters;
        const { limit = 20, cursor = null } = options;

        let whereConditions = [];
        let params = [];
        let paramIndex = 1;

        if (activeOnly) {
            whereConditions.push('f.is_active = true');
        }

        if (amc) {
            whereConditions.push(`f.amc = $${paramIndex++}`);
            params.push(amc);
        }

        if (category) {
            whereConditions.push(`f.category = $${paramIndex++}`);
            params.push(category);
        }

        // Handle cursor - get the scheme_name of the cursor fund to use in keyset
        if (cursor) {
            const cursorId = parseInt(cursor, 10);
            // Get cursor fund's scheme_name for keyset pagination
            const cursorFund = await this.query(
                'SELECT scheme_name, id FROM funds WHERE id = $1',
                [cursorId]
            );

            if (cursorFund.rows.length > 0) {
                const cursorName = cursorFund.rows[0].scheme_name;
                whereConditions.push(`(f.scheme_name, f.id) > ($${paramIndex++}, $${paramIndex++})`);
                params.push(cursorName, cursorId);
            }
        }

        const whereClause = whereConditions.length > 0
            ? 'WHERE ' + whereConditions.join(' AND ')
            : '';

        // Fetch one extra to check if there are more
        params.push(limit + 1);

        const result = await this.query(`
            SELECT f.id,
                   f.scheme_code,
                   f.scheme_name,
                   f.amc,
                   f.category,
                   f.is_active,
                   f.updated_at,
                   n.nav as latest_nav,
                   n.nav_date
            FROM funds f
            LEFT JOIN LATERAL (
                SELECT nav, nav_date
                FROM nav_history
                WHERE scheme_code = f.scheme_code
                ORDER BY nav_date DESC
                LIMIT 1
            ) n ON true
            ${whereClause}
            ORDER BY f.scheme_name ASC, f.id ASC
            LIMIT $${paramIndex}
        `, params);

        const rows = result.rows;
        const hasMore = rows.length > limit;

        // Remove the extra row if present
        if (hasMore) {
            rows.pop();
        }

        // Build cursor for next page
        let nextCursor = null;
        if (hasMore && rows.length > 0) {
            const lastRow = rows[rows.length - 1];
            nextCursor = String(lastRow.id);
        }

        return {
            rows,
            cursors: { next: nextCursor },
            hasMore
        };
    }
}

export default new FundDao();
