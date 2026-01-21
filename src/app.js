/**
 * Express Application Setup
 */

import express from 'express';
import helmet from 'helmet';
import compression from 'compression';

import routes from './routes/index.js';
import { errorHandler, notFoundHandler, requestLogger, standardRateLimiter } from './middlewares/index.js';

// Create Express app
const app = express();

// Security middleware
app.use(helmet());

// Compression
app.use(compression());

// Body parsing
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Request logging
app.use(requestLogger);

// API rate limiting
app.use('/api', standardRateLimiter);

// Mount API routes
app.use('/api', routes);

// Root endpoint
app.get('/', (req, res) => {
    res.json({
        name: 'Mutual Fund Analytics API',
        version: '1.0.0',
        docs: '/api/v1/health',
        endpoints: {
            funds: '/api/v1/funds',
            analytics: '/api/v1/funds/:code/analytics',
            rankings: '/api/v1/funds/rank',
            sync: '/api/v1/sync'
        }
    });
});

// 404 handler
app.use(notFoundHandler);

// Global error handler
app.use(errorHandler);

export default app;
