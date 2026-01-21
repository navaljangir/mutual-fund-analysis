# Mutual Fund Analytics

A high-performance analytics backend for Indian mutual fund NAV data. Ingests data from [MFAPI](https://www.mfapi.in/), computes performance metrics (CAGR, rolling returns, max drawdown), and serves fast ranking/analytics queries.

## Features

- **10 Schemes** across 5 AMCs (HDFC, ICICI, SBI, Axis, Kotak) in 2 categories (Midcap, Small Cap)
- **10-Year Historical Data** with daily NAV tracking
- **Pre-computed Analytics** - 1Y, 3Y, 5Y, 10Y rolling returns & CAGR
- **Smart Rate Limiting** - Triple window (2/sec, 50/min, 300/hr) to respect MFAPI limits
- **< 200ms API Response** - SWR caching pattern with Redis
- **Cursor-based Pagination** - Stable, performant pagination for large datasets

---

## Quick Start

### Prerequisites

- Node.js 20+
- Docker & Docker Compose

### 1. Start Infrastructure

```bash
# Start PostgreSQL + Redis
docker compose -f docker-compose.dev.yml up -d

# Verify containers are healthy
docker compose -f docker-compose.dev.yml ps
```

### 2. Install & Run

```bash
# Install dependencies
npm install

# Start the server
npm run dev
```

### 3. Initialize Data

```bash
# Discover and add schemes to database
node scripts/discover-schemes.js

# Backfill historical NAV data (respects rate limits)
node scripts/backfill.js
```

### 4. Verify

```bash
# List all funds
curl http://localhost:3000/api/v1/funds

# Get fund analytics
curl "http://localhost:3000/api/v1/funds/118989/analytics?window=3Y"

# Get rankings
curl "http://localhost:3000/api/v1/funds/rank?window=3Y&category=midcap"
```

---

## API Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /api/v1/health` | Health check |
| `GET /api/v1/funds` | List all funds with latest NAV |
| `GET /api/v1/funds/:code` | Fund details |
| `GET /api/v1/funds/:code/analytics?window=` | Analytics (1Y/3Y/5Y/10Y) |
| `GET /api/v1/funds/rank?window=&category=` | Ranked funds by performance |
| `POST /api/v1/sync/trigger` | Trigger manual sync |
| `GET /api/v1/sync/status` | Sync status |
| `POST /api/v1/sync/backfill/:code` | Backfill single fund |

---

## Project Structure

```
mutual-fund-analytics/
├── src/
│   ├── config/
│   │   ├── index.js              # Central config loader
│   │   ├── database.js           # PostgreSQL config
│   │   ├── redis.js              # Redis config
│   │   └── constants.js          # App constants
│   │
│   ├── initializers/
│   │   ├── index.js              # Bootstrap all initializers
│   │   ├── database.js           # DB connection pool
│   │   ├── redis.js              # Redis connection
│   │   └── scheduler.js          # Cron jobs
│   │
│   ├── routes/
│   │   └── v1/
│   │       ├── index.js          # v1 router
│   │       ├── funds.routes.js   # /funds endpoints
│   │       ├── analytics.routes.js
│   │       ├── rank.routes.js
│   │       └── sync.routes.js
│   │
│   ├── middlewares/
│   │   ├── errorHandler.js       # Global error handler
│   │   ├── asyncWrapper.js       # Async error wrapper
│   │   ├── validator.js          # Request validation (Joi)
│   │   ├── rateLimiter.js        # API rate limiting
│   │   └── requestLogger.js      # Request logging
│   │
│   ├── services/
│   │   ├── fundService.js        # Fund listing & details
│   │   ├── analyticsService.js   # Analytics computation
│   │   ├── rankingService.js     # Fund ranking
│   │   ├── syncService.js        # Data sync orchestration
│   │   └── cacheService.js       # SWR cache abstraction
│   │
│   ├── dao/
│   │   ├── base.dao.js           # Base DAO with common methods
│   │   ├── fund.dao.js           # Fund CRUD
│   │   ├── nav.dao.js            # NAV data operations
│   │   ├── analytics.dao.js      # Pre-computed analytics
│   │   ├── syncState.dao.js      # Sync state persistence
│   │   └── redis.dao.js          # Centralized Redis operations
│   │
│   ├── external/
│   │   └── mfapi/
│   │       ├── client.js         # MFAPI HTTP client
│   │       ├── rateLimiter.js    # Triple rate limiter (2/s, 50/m, 300/h)
│   │       └── retryHandler.js   # Exponential backoff
│   │
│   ├── utils/
│   │   ├── dateUtils.js          # Date handling (IST, business days)
│   │   ├── mathUtils.js          # CAGR, drawdown, percentiles
│   │   ├── logger.js             # Winston logger
│   │   └── responseFormatter.js  # API response formatting
│   │
│   ├── constants/
│   │   ├── index.js
│   │   ├── amcList.js            # 5 AMCs config
│   │   ├── categories.js         # 2 categories
│   │   └── httpStatus.js         # HTTP status codes
│   │
│   ├── app.js                    # Express app setup
│   └── server.js                 # Entry point
│
├── migrations/
│   └── 001_initial_schema.sql    # Database schema with partitioning
│
├── scripts/
│   ├── discover-schemes.js       # Scheme discovery
│   ├── backfill.js               # Historical data backfill
│   └── test-api.sh               # API test script
│
├── tests/
│   ├── unit/                     # Unit tests
│   └── integration/              # Integration tests
│
├── docker-compose.yml            # Full stack (App + DB + Redis)
├── docker-compose.dev.yml        # Dev mode (DB + Redis only)
├── Dockerfile                    # Multi-stage production build
└── DESIGN_DECISIONS.md           # Technical deep-dive
```

---

## Environment Variables

```bash
# Database
DATABASE_URL=postgresql://mfadmin:mfpassword@localhost:5432/mutual_fund_analytics

# Redis
REDIS_URL=redis://localhost:6379

# MFAPI
MFAPI_BASE_URL=https://api.mfapi.in/mf
MFAPI_TIMEOUT=30000

# Server
PORT=3000
NODE_ENV=development

# Rate Limiting
RATE_LIMIT_SECOND=2
RATE_LIMIT_MINUTE=50
RATE_LIMIT_HOUR=300
```

See [.env.example](.env.example) for full configuration.

---

## Docker

### Development (DB + Redis only)

```bash
docker compose -f docker-compose.dev.yml up -d
npm run dev
```

### Production (Full Stack)

```bash
docker compose up -d
```

---

## Testing

```bash
# Run all tests
npm test

# Unit tests only
npm run test:unit

# Integration tests
npm run test:integration

# Manual API tests
./scripts/test-api.sh
```

---

## Technical Documentation

For detailed technical decisions, trade-offs, and implementation details, see:

### [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md)

Covers:
- Rate limiting algorithm (Sliding Window Counter)
- Database schema design & partitioning
- SWR caching pattern for <200ms responses
- Date gap handling (financial industry standard)
- Retry strategy with exponential backoff
- Cursor-based pagination
- Test coverage strategy

---

## License

MIT
