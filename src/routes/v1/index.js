/**
 * V1 Router - Aggregates all v1 routes
 */

import express from 'express';
import fundsRoutes from './funds.routes.js';
import analyticsRoutes from './analytics.routes.js';
import rankRoutes from './rank.routes.js';
import syncRoutes from './sync.routes.js';

const router = express.Router();

// Mount routes
// Note: Order matters - more specific routes should come first

// Ranking routes (includes /funds/rank, /funds/top-performers, etc.)
router.use('/funds', rankRoutes);

// Analytics routes (includes /funds/:code/analytics)
router.use('/funds', analyticsRoutes);

// Fund routes (includes /funds, /funds/:code)
router.use('/funds', fundsRoutes);

// Sync routes
router.use('/sync', syncRoutes);

// Health check
router.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        version: 'v1'
    });
});

export default router;
