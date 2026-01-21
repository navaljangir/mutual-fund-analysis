/**
 * Fund Routes
 * GET /funds - List funds with filters
 * GET /funds/:code - Get fund details
 */

import express from 'express';
import fundService from '../../services/fundService.js';
import { asyncWrapper, validate, schemas } from '../../middlewares/index.js';
import { success, paginated } from '../../utils/responseFormatter.js';

const router = express.Router();

/**
 * GET /funds
 * List all funds with optional filters (cursor-based pagination)
 * Query params: amc, category, cursor, limit
 */
router.get('/',
    validate(schemas.getFunds),
    asyncWrapper(async (req, res) => {
        const { amc, category, cursor, limit } = req.query;

        const result = await fundService.getFunds(
            { amc, category },
            { cursor, limit: parseInt(limit, 10) || 20 }
        );

        res.json({
            success: true,
            data: result.funds,
            meta: {
                cursors: result.cursors,
                hasMore: result.hasMore,
                limit: parseInt(limit, 10) || 20
            }
        });
    })
);

/**
 * GET /funds/:code
 * Get fund details by scheme code
 */
router.get('/:code',
    validate(schemas.getFundByCode),
    asyncWrapper(async (req, res) => {
        const { code } = req.params;
        const fund = await fundService.getFundByCode(code);
        res.json(success(fund));
    })
);

export default router;
