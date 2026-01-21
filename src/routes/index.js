/**
 * Route Aggregator
 */

import express from 'express';
import v1Routes from './v1/index.js';

const router = express.Router();

// Mount versioned routes
router.use('/v1', v1Routes);

// Root health check
router.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        service: 'mutual-fund-analytics'
    });
});

export default router;
