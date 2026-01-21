/**
 * Ranking Routes
 * GET /funds/rank - Get ranked funds
 */

import express from 'express';
import rankingService from '../../services/rankingService.js';
import { asyncWrapper, validate, schemas } from '../../middlewares/index.js';
import { success, paginated } from '../../utils/responseFormatter.js';

const router = express.Router();

/**
 * GET /funds/rank
 * Get ranked funds by performance metrics with cursor-based pagination
 * Query params: category, window (required), sort_by, order, cursor, limit
 */
router.get('/rank',
    validate(schemas.getRankedFunds),
    asyncWrapper(async (req, res) => {
        const { category, window, sort_by, order, cursor, limit } = req.query;

        const result = await rankingService.getRankedFunds({
            category,
            window,
            sortBy: sort_by,
            order,
            cursor,
            limit: parseInt(limit, 10) || 20
        });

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
 * GET /funds/top-performers
 * Get top performing funds
 * Query params: category, window, limit
 */
router.get('/top-performers',
    asyncWrapper(async (req, res) => {
        const { category, window = '3Y', limit = 10 } = req.query;

        const funds = await rankingService.getTopPerformers({
            category,
            window,
            limit: parseInt(limit, 10)
        });

        res.json(success(funds));
    })
);

/**
 * GET /funds/lowest-drawdown
 * Get funds with lowest drawdown
 * Query params: category, window, limit
 */
router.get('/lowest-drawdown',
    asyncWrapper(async (req, res) => {
        const { category, window = '3Y', limit = 10 } = req.query;

        const funds = await rankingService.getLowestDrawdown({
            category,
            window,
            limit: parseInt(limit, 10)
        });

        res.json(success(funds));
    })
);

/**
 * GET /funds/:code/rank
 * Get fund's rank within its category
 * Query params: window
 */
router.get('/:code/rank',
    validate(schemas.getFundRank),
    asyncWrapper(async (req, res) => {
        const { code } = req.params;
        const { window } = req.query;

        const rank = await rankingService.getFundRank(code, window);
        res.json(success(rank));
    })
);

/**
 * POST /funds/compare
 * Compare multiple funds
 * Body: { schemeCodes: string[], window: string }
 */
router.post('/compare',
    asyncWrapper(async (req, res) => {
        const { schemeCodes, window = '3Y' } = req.body;

        if (!schemeCodes || !Array.isArray(schemeCodes) || schemeCodes.length === 0) {
            const error = new Error('schemeCodes must be a non-empty array');
            error.statusCode = 400;
            error.errorCode = 'VALIDATION_ERROR';
            throw error;
        }

        if (schemeCodes.length > 10) {
            const error = new Error('Maximum 10 funds can be compared at once');
            error.statusCode = 400;
            error.errorCode = 'VALIDATION_ERROR';
            throw error;
        }

        const comparison = await rankingService.compareFunds(schemeCodes, window);
        res.json(success(comparison));
    })
);

export default router;
