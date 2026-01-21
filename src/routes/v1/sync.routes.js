/**
 * Sync Routes
 * POST /sync/trigger - Trigger data sync
 * GET /sync/status - Get sync status
 */

import express from 'express';
import syncService from '../../services/syncService.js';
import { asyncWrapper, validate, schemas, syncRateLimiter, perSchemeRateLimiter } from '../../middlewares/index.js';
import { success } from '../../utils/responseFormatter.js';

const router = express.Router();

/**
 * POST /sync/trigger
 * Trigger data sync for all funds
 * Body: { force: boolean }
 */
router.post('/trigger',
    syncRateLimiter,
    validate(schemas.triggerSync),
    asyncWrapper(async (req, res) => {
        const { force } = req.body;

        const result = await syncService.triggerSync({ force });
        res.json(success(result, { message: 'Sync completed' }));
    })
);

/**
 * GET /sync/status
 * Get sync status for all schemes
 */
router.get('/status',
    asyncWrapper(async (req, res) => {
        const status = await syncService.getSyncStatus();
        res.json(success(status));
    })
);

/**
 * GET /sync/status/:code
 * Get sync status for a specific scheme
 */
router.get('/status/:code',
    validate(schemas.getFundByCode),
    asyncWrapper(async (req, res) => {
        const { code } = req.params;
        const status = await syncService.getSyncStatusByScheme(code);

        if (!status) {
            res.json(success(null, { message: 'No sync history for this scheme' }));
        } else {
            res.json(success(status));
        }
    })
);

/**
 * POST /sync/backfill/:code
 * Backfill historical data for a scheme
 */
router.post('/backfill/:code',
    perSchemeRateLimiter,
    validate(schemas.backfillFund),
    asyncWrapper(async (req, res) => {
        const { code } = req.params;
        const result = await syncService.backfillScheme(code);
        res.json(success(result, { message: 'Backfill completed' }));
    })
);

/**
 * POST /sync/backfill-all
 * Backfill all schemes
 */
router.post('/backfill-all',
    syncRateLimiter,
    asyncWrapper(async (req, res) => {
        const result = await syncService.backfillAll();
        res.json(success(result, { message: 'Backfill completed' }));
    })
);

/**
 * GET /sync/rate-limit
 * Get current rate limit status (for monitoring)
 */
router.get('/rate-limit',
    asyncWrapper(async (req, res) => {
        const status = await syncService.getRateLimitStatus();
        res.json(success(status));
    })
);

export default router;
