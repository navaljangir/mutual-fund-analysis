/**
 * Analytics DAO - Operations for fund_analytics table
 * Note: "window" is a reserved keyword in PostgreSQL, so it's quoted in queries
 */

import BaseDao from './base.dao.js';

class AnalyticsDao extends BaseDao {
    constructor() {
        super('fund_analytics');
    }

    async findBySchemeAndWindow(schemeCode, windowParam) {
        const result = await this.query(`
            SELECT * FROM fund_analytics
            WHERE scheme_code = $1 AND "window" = $2
        `, [schemeCode, windowParam]);

        return result.rows[0] || null;
    }

    async findByScheme(schemeCode) {
        const result = await this.query(`
            SELECT * FROM fund_analytics
            WHERE scheme_code = $1
            ORDER BY
                CASE "window"
                    WHEN '1Y' THEN 1
                    WHEN '3Y' THEN 2
                    WHEN '5Y' THEN 3
                    WHEN '10Y' THEN 4
                END
        `, [schemeCode]);

        return result.rows;
    }

    async findByWindow(windowParam, filters = {}) {
        const { category } = filters;

        let sql = `
            SELECT a.*, f.scheme_name, f.amc, f.category
            FROM fund_analytics a
            JOIN funds f ON a.scheme_code = f.scheme_code
            WHERE a."window" = $1 AND f.is_active = true
        `;

        const params = [windowParam];

        if (category) {
            sql += ` AND f.category = $2`;
            params.push(category);
        }

        sql += ` ORDER BY a.cagr_median DESC`;

        const result = await this.query(sql, params);
        return result.rows;
    }

    async upsertAnalytics(analyticsData) {
        const {
            scheme_code,
            window: windowParam,
            data_start_date,
            data_end_date,
            nav_data_points,
            rolling_periods_analyzed,
            rolling_return_min,
            rolling_return_max,
            rolling_return_median,
            rolling_return_p25,
            rolling_return_p75,
            max_drawdown,
            cagr_min,
            cagr_max,
            cagr_median
        } = analyticsData;

        const result = await this.query(`
            INSERT INTO fund_analytics (
                scheme_code, "window", data_start_date, data_end_date,
                nav_data_points, rolling_periods_analyzed,
                rolling_return_min, rolling_return_max, rolling_return_median,
                rolling_return_p25, rolling_return_p75,
                max_drawdown, cagr_min, cagr_max, cagr_median,
                computed_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NOW())
            ON CONFLICT (scheme_code, "window")
            DO UPDATE SET
                data_start_date = EXCLUDED.data_start_date,
                data_end_date = EXCLUDED.data_end_date,
                nav_data_points = EXCLUDED.nav_data_points,
                rolling_periods_analyzed = EXCLUDED.rolling_periods_analyzed,
                rolling_return_min = EXCLUDED.rolling_return_min,
                rolling_return_max = EXCLUDED.rolling_return_max,
                rolling_return_median = EXCLUDED.rolling_return_median,
                rolling_return_p25 = EXCLUDED.rolling_return_p25,
                rolling_return_p75 = EXCLUDED.rolling_return_p75,
                max_drawdown = EXCLUDED.max_drawdown,
                cagr_min = EXCLUDED.cagr_min,
                cagr_max = EXCLUDED.cagr_max,
                cagr_median = EXCLUDED.cagr_median,
                computed_at = NOW()
            RETURNING *
        `, [
            scheme_code, windowParam, data_start_date, data_end_date,
            nav_data_points, rolling_periods_analyzed,
            rolling_return_min, rolling_return_max, rolling_return_median,
            rolling_return_p25, rolling_return_p75,
            max_drawdown, cagr_min, cagr_max, cagr_median
        ]);

        return result.rows[0];
    }

    async getRankedFunds(options = {}) {
        const {
            window: windowParam = '3Y',
            category = null,
            sortBy = 'cagr_median',
            order = 'DESC',
            limit = 20,
            offset = 0
        } = options;

        let sql = `
            SELECT
                a.*,
                f.scheme_name,
                f.amc,
                f.category,
                RANK() OVER (ORDER BY a.${sortBy} ${order}) as rank
            FROM fund_analytics a
            JOIN funds f ON a.scheme_code = f.scheme_code
            WHERE a."window" = $1 AND f.is_active = true
        `;

        const params = [windowParam];
        let paramIndex = 2;

        if (category) {
            sql += ` AND f.category = $${paramIndex++}`;
            params.push(category);
        }

        sql += ` ORDER BY a.${sortBy} ${order}`;
        sql += ` LIMIT $${paramIndex++} OFFSET $${paramIndex}`;
        params.push(limit, offset);

        const result = await this.query(sql, params);
        return result.rows;
    }

    /**
     * Get ranked funds with cursor-based pagination
     * Cursor format: "sortValue_id" (e.g., "25.5_123")
     */
    async getRankedFundsWithCursor(options = {}) {
        const {
            window: windowParam = '3Y',
            category = null,
            sortBy = 'cagr_median',
            order = 'DESC',
            limit = 20,
            cursor = null
        } = options;

        const isDesc = order.toUpperCase() === 'DESC';
        const comparison = isDesc ? '<' : '>';

        let sql = `
            SELECT
                a.id,
                a.scheme_code,
                a.${sortBy},
                a.cagr_median,
                a.cagr_min,
                a.cagr_max,
                a.rolling_return_median,
                a.rolling_return_min,
                a.rolling_return_max,
                a.max_drawdown,
                a.computed_at,
                f.scheme_name,
                f.amc,
                f.category
            FROM fund_analytics a
            JOIN funds f ON a.scheme_code = f.scheme_code
            WHERE a."window" = $1 AND f.is_active = true
        `;

        const params = [windowParam];
        let paramIndex = 2;

        if (category) {
            sql += ` AND f.category = $${paramIndex++}`;
            params.push(category);
        }

        // Apply cursor condition
        if (cursor) {
            const [cursorValue, cursorId] = cursor.split('_');
            sql += ` AND (a.${sortBy}, a.id) ${comparison} ($${paramIndex++}, $${paramIndex++})`;
            params.push(parseFloat(cursorValue), parseInt(cursorId, 10));
        }

        // Order by sort field and id for stable ordering
        sql += ` ORDER BY a.${sortBy} ${order}, a.id ${order}`;
        sql += ` LIMIT $${paramIndex}`;
        params.push(limit + 1); // Fetch one extra to check hasMore

        const result = await this.query(sql, params);
        const rows = result.rows;

        // Check if there are more results
        const hasMore = rows.length > limit;
        if (hasMore) {
            rows.pop(); // Remove the extra row
        }

        // Build next cursor from last item
        let nextCursor = null;
        if (hasMore && rows.length > 0) {
            const lastRow = rows[rows.length - 1];
            nextCursor = `${lastRow[sortBy]}_${lastRow.id}`;
        }

        // Build prev cursor from first item
        let prevCursor = null;
        if (cursor && rows.length > 0) {
            const firstRow = rows[0];
            prevCursor = `${firstRow[sortBy]}_${firstRow.id}`;
        }

        return {
            rows,
            cursors: {
                next: nextCursor,
                prev: prevCursor
            },
            hasMore
        };
    }

    async countRankedFunds(options = {}) {
        const { window: windowParam = '3Y', category = null } = options;

        let sql = `
            SELECT COUNT(*) as count
            FROM fund_analytics a
            JOIN funds f ON a.scheme_code = f.scheme_code
            WHERE a."window" = $1 AND f.is_active = true
        `;

        const params = [windowParam];

        if (category) {
            sql += ` AND f.category = $2`;
            params.push(category);
        }

        const result = await this.query(sql, params);
        return parseInt(result.rows[0].count, 10);
    }

    async deleteByScheme(schemeCode) {
        const result = await this.query(`
            DELETE FROM fund_analytics
            WHERE scheme_code = $1
        `, [schemeCode]);

        return result.rowCount;
    }

    async getLastComputedTime(schemeCode) {
        const result = await this.query(`
            SELECT MAX(computed_at) as last_computed
            FROM fund_analytics
            WHERE scheme_code = $1
        `, [schemeCode]);

        return result.rows[0]?.last_computed || null;
    }
}

export default new AnalyticsDao();
