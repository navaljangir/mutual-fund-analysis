/**
 * Base DAO with common database operations
 */

import { query, transaction } from '../initializers/database.js';

class BaseDao {
    constructor(tableName) {
        this.tableName = tableName;
    }

    async query(sql, params = []) {
        return query(sql, params);
    }

    async transaction(callback) {
        return transaction(callback);
    }

    async findAll(options = {}) {
        const { limit = 100, offset = 0, orderBy = 'id', order = 'ASC' } = options;

        const result = await this.query(`
            SELECT * FROM ${this.tableName}
            ORDER BY ${orderBy} ${order}
            LIMIT $1 OFFSET $2
        `, [limit, offset]);

        return result.rows;
    }

    async findById(id) {
        const result = await this.query(`
            SELECT * FROM ${this.tableName}
            WHERE id = $1
        `, [id]);

        return result.rows[0] || null;
    }

    async findOne(conditions) {
        const keys = Object.keys(conditions);
        const values = Object.values(conditions);
        const whereClause = keys.map((key, i) => `${key} = $${i + 1}`).join(' AND ');

        const result = await this.query(`
            SELECT * FROM ${this.tableName}
            WHERE ${whereClause}
            LIMIT 1
        `, values);

        return result.rows[0] || null;
    }

    async findBy(conditions, options = {}) {
        const { limit = 100, offset = 0, orderBy = 'id', order = 'ASC' } = options;
        const keys = Object.keys(conditions);
        const values = Object.values(conditions);
        const whereClause = keys.map((key, i) => `${key} = $${i + 1}`).join(' AND ');

        const result = await this.query(`
            SELECT * FROM ${this.tableName}
            WHERE ${whereClause}
            ORDER BY ${orderBy} ${order}
            LIMIT $${keys.length + 1} OFFSET $${keys.length + 2}
        `, [...values, limit, offset]);

        return result.rows;
    }

    async count(conditions = null) {
        let sql = `SELECT COUNT(*) as count FROM ${this.tableName}`;
        let params = [];

        if (conditions) {
            const keys = Object.keys(conditions);
            const values = Object.values(conditions);
            const whereClause = keys.map((key, i) => `${key} = $${i + 1}`).join(' AND ');
            sql += ` WHERE ${whereClause}`;
            params = values;
        }

        const result = await this.query(sql, params);
        return parseInt(result.rows[0].count, 10);
    }

    async insert(data) {
        const keys = Object.keys(data);
        const values = Object.values(data);
        const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');

        const result = await this.query(`
            INSERT INTO ${this.tableName} (${keys.join(', ')})
            VALUES (${placeholders})
            RETURNING *
        `, values);

        return result.rows[0];
    }

    async insertMany(records) {
        if (!records || records.length === 0) return [];

        const keys = Object.keys(records[0]);
        const values = [];
        const placeholders = [];

        records.forEach((record, recordIndex) => {
            const rowPlaceholders = keys.map((_, keyIndex) => {
                values.push(record[keys[keyIndex]]);
                return `$${recordIndex * keys.length + keyIndex + 1}`;
            });
            placeholders.push(`(${rowPlaceholders.join(', ')})`);
        });

        const result = await this.query(`
            INSERT INTO ${this.tableName} (${keys.join(', ')})
            VALUES ${placeholders.join(', ')}
            RETURNING *
        `, values);

        return result.rows;
    }

    async update(id, data) {
        const keys = Object.keys(data);
        const values = Object.values(data);
        const setClause = keys.map((key, i) => `${key} = $${i + 1}`).join(', ');

        const result = await this.query(`
            UPDATE ${this.tableName}
            SET ${setClause}
            WHERE id = $${keys.length + 1}
            RETURNING *
        `, [...values, id]);

        return result.rows[0];
    }

    async delete(id) {
        const result = await this.query(`
            DELETE FROM ${this.tableName}
            WHERE id = $1
            RETURNING *
        `, [id]);

        return result.rows[0];
    }

    async upsert(data, conflictColumn, updateColumns = null) {
        const keys = Object.keys(data);
        const values = Object.values(data);
        const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');

        const columnsToUpdate = updateColumns || keys.filter(k => k !== conflictColumn);
        const updateClause = columnsToUpdate
            .map(col => `${col} = EXCLUDED.${col}`)
            .join(', ');

        const result = await this.query(`
            INSERT INTO ${this.tableName} (${keys.join(', ')})
            VALUES (${placeholders})
            ON CONFLICT (${conflictColumn})
            DO UPDATE SET ${updateClause}
            RETURNING *
        `, values);

        return result.rows[0];
    }
}

export default BaseDao;
