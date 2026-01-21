/**
 * Analytics Routes
 * GET /funds/:code/analytics - Get analytics for a fund
 */

import express from 'express';
import analyticsService from '../../services/analyticsService.js';
import { asyncWrapper, validate, schemas } from '../../middlewares/index.js';
import { success } from '../../utils/responseFormatter.js';

const router = express.Router();

/**
 * GET /funds/:code/analytics
 * Get pre-computed analytics for a fund
 * Query params: window (required - 1Y, 3Y, 5Y, 10Y)
 */
router.get('/:code/analytics',
    validate(schemas.getFundAnalytics),
    asyncWrapper(async (req, res) => {
        const { code } = req.params;
        const { window } = req.query;

        const analytics = await analyticsService.getAnalytics(code, window);
        res.json(success(analytics));
    })
);

/**
 * GET /funds/:code/analytics/all
 * Get all available analytics for a fund
 */
router.get('/:code/analytics/all',
    validate(schemas.getFundByCode),
    asyncWrapper(async (req, res) => {
        const { code } = req.params;

        const analytics = await analyticsService.getAllAnalytics(code);
        res.json(success(analytics));
    })
);

/**
 * POST /funds/:code/analytics/compute
 * Trigger analytics computation for a fund (admin endpoint)
 */
router.post('/:code/analytics/compute',
    validate(schemas.getFundAnalytics),
    asyncWrapper(async (req, res) => {
        const { code } = req.params;
        const { window } = req.query;

        const analytics = await analyticsService.computeAnalytics(code, window);
        res.json(success(analytics, { message: 'Analytics computed successfully' }));
    })
);

export default router;
