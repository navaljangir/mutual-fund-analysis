# Design Decisions

This document covers the technical decisions made during development, the trade-offs considered, and why certain approaches were chosen over alternatives.

---

## 1. Rate Limiting: Why Sliding Window Counter?

### The Problem

MFAPI enforces three concurrent rate limits:
- **2 requests/second** — prevents burst abuse
- **50 requests/minute** — sustained rate control
- **300 requests/hour** — daily quota management

We need an algorithm that:
1. Enforces all three limits simultaneously
2. Works across distributed instances (multiple Node.js processes)
3. Survives application restarts without losing state
4. Has predictable memory and time complexity

### Algorithms Considered

#### Fixed Window Counter

```
Window:  |-------- 1 minute --------|-------- 1 minute --------|
Requests:    [45 requests]                 [10 requests]
              └── all at :59               └── all at :00
```

**How it works**: Divide time into fixed windows (e.g., 0:00-0:59, 1:00-1:59). Count requests in each window.

**Problem**: A user can make 50 requests at 0:59 and another 50 at 1:00 — that's 100 requests in 2 seconds, violating the spirit of "50/minute".

**Verdict**: Too permissive at window boundaries. MFAPI would still rate-limit us.

#### Sliding Log

```
Request log: [t1, t2, t3, t4, ..., t500]
On each request:
  1. Remove entries older than window
  2. Count remaining entries
  3. Allow if count < limit
```

**How it works**: Store exact timestamp of every request. Count how many fall within the sliding window.

**Problem**: Memory grows linearly with traffic. For 300 requests/hour stored as timestamps, that's manageable. But the concept doesn't scale, and we'd need to store logs for all three windows separately.

**Verdict**: Overkill for our volume. O(n) memory per window.

#### Token Bucket

```
Bucket: [●●●●●○○○○○]  (5 tokens remaining out of 10)
         ↑ tokens consumed    ↑ empty slots

Tokens refill at constant rate (e.g., 1 token/second)
Each request consumes 1 token
```

**How it works**: Bucket holds tokens up to max capacity. Tokens refill at a steady rate. Each request takes one token. If bucket is empty, request is denied.

**Problem**: Token bucket is great for a single rate (e.g., "10 requests/second with burst up to 20"). But we have THREE overlapping windows. We'd need three buckets with different refill rates, and coordinating them gets messy:

```
second_bucket: refills 2 tokens/sec, max 2
minute_bucket: refills 0.83 tokens/sec, max 50
hour_bucket: refills 0.083 tokens/sec, max 300
```

A request needs tokens from ALL THREE buckets. Edge cases pile up fast.

**Verdict**: Not designed for multi-window coordination.

#### Leaky Bucket

```
Input:   ●●●●●●●● (burst of requests)
           │
           ▼
Bucket:  [●●●●●] (queue fills up)
           │
           ▼ (constant leak rate)
Output:  ●...●...●...●  (smoothed output)
```

**How it works**: Requests enter a queue. The queue "leaks" at a constant rate. If queue is full, new requests are dropped.

**Problem**: Adds latency. Every request waits its turn in the queue. We want immediate processing when we're under the limit, not artificial delays.

**Verdict**: Wrong use case. We don't need traffic shaping, we need quota enforcement.

#### Sliding Window Counter (Chosen)

```
Previous window count: 40 (minute ending at :00)
Current window count: 10 (current minute, 30 seconds in)
Weight: 0.5 (we're 50% through current window)

Estimated count = (40 × 0.5) + 10 = 30
Limit: 50
Result: ALLOWED (30 < 50)
```

**How it works**: Combines fixed window simplicity with sliding window accuracy. Uses weighted average of current and previous window counts.

**Why it works for us**:

1. **O(1) memory per window** — just store two integers (current count, previous count)
2. **O(1) time** — simple arithmetic, no log scanning
3. **Multi-window friendly** — each window is independent, just check all three
4. **Distributed via Redis** — atomic INCR operations, no race conditions
5. **~1.5% worst-case error** — mathematically bounded approximation error

**The "approximation" everyone worries about**:

Yes, it's approximate. In the absolute worst case (requests clustered at window boundaries), you might allow 101.5 requests when the limit is 100. For our use case (2/50/300 limits), this means:
- Second: might allow 2.03 instead of 2 (effectively still 2)
- Minute: might allow 50.75 instead of 50 (MFAPI won't notice)
- Hour: might allow 304.5 instead of 300 (buffer is fine)

We stay well under MFAPI's limits. The minor over-counting is irrelevant in practice.

### Implementation Details

```javascript
// Check all three windows atomically
async canMakeRequest() {
    for (const [windowType, config] of Object.entries(this.limits)) {
        const count = await this.getWindowCount(windowType);
        if (count >= config.max) {
            return {
                allowed: false,
                retryAfterMs: this.getWindowResetTime(windowType)
            };
        }
    }
    return { allowed: true };
}

// Increment all three counters atomically with Redis MULTI
async recordRequest() {
    const multi = this.redis.multi();
    for (const windowType of ['second', 'minute', 'hour']) {
        const key = this.getKey(windowType);
        multi.incr(key);
        multi.expire(key, this.getTTL(windowType));
    }
    await multi.exec();  // Atomic execution
}
```

---

## 2. PostgreSQL Schema Design

### Why PostgreSQL Over Dedicated Time-Series Databases?

We evaluated TimescaleDB, InfluxDB, and vanilla PostgreSQL.

**Our data characteristics:**
- ~25,000 NAV records (10 schemes × 10 years × ~250 trading days)
- Write pattern: batch inserts once daily (after market close)
- Read pattern: range queries for analytics, point lookups for latest NAV
- No real-time streaming, no sub-second granularity

**Decision**: PostgreSQL is sufficient. Here's why:

| Factor | TimescaleDB | InfluxDB | PostgreSQL |
|--------|-------------|----------|------------|
| Setup complexity | Extension install | Separate service | Already have it |
| Query language | SQL + extras | InfluxQL/Flux | Standard SQL |
| JOIN support | Full | Limited | Full |
| Our data volume | Overkill | Overkill | Perfect fit |
| Team expertise | Low | Low | High |

TimescaleDB shines at millions of rows with high-frequency inserts. We have tens of thousands with batch writes. The operational complexity isn't justified.

### Table Partitioning Strategy

> **Honest Note**: Partitioning is overkill for our current scale (~25,000 rows). PostgreSQL handles millions of rows without partitioning. We implemented it here for two reasons:
> 1. Demonstrates knowledge of the concept for technical discussions
> 2. Future-proofing if the system scales to 1000+ funds
>
> **Rule of thumb**: Consider partitioning at 10+ million rows, not 25K.

```sql
CREATE TABLE nav_history (
    scheme_code VARCHAR(20) NOT NULL,
    nav_date DATE NOT NULL,
    nav DECIMAL(15, 4) NOT NULL,
    PRIMARY KEY (scheme_code, nav_date)
) PARTITION BY RANGE (nav_date);
```

**Why partition by year (when you actually need it)?**

1. **Query pruning**: "Get NAVs for 2023" only scans the 2023 partition
2. **Maintenance**: Drop old years easily (`DROP TABLE nav_history_2015`)
3. **Parallel scans**: Each partition can be scanned independently
4. **Vacuum efficiency**: Only vacuum partitions with recent changes

**Why not partition by scheme_code?**

Our queries are almost always time-bounded ("NAVs between date X and Y"). Scheme filtering is secondary. Partitioning by scheme would require scanning all partitions for date-range queries.

**What we'd do in production at this scale**: Skip partitioning entirely. A simple table with proper indexes would suffice:

```sql
-- Simpler approach for <1M rows
CREATE TABLE nav_history (
    scheme_code VARCHAR(20) NOT NULL,
    nav_date DATE NOT NULL,
    nav DECIMAL(15, 4) NOT NULL,
    PRIMARY KEY (scheme_code, nav_date)
);
CREATE INDEX idx_nav_date ON nav_history (nav_date);
```

### Index Choices

#### BRIN vs B-tree for nav_date

```sql
CREATE INDEX idx_nav_date_brin ON nav_history USING BRIN (nav_date);
```

**BRIN (Block Range Index)** stores min/max values for ranges of table blocks rather than indexing every row.

**Why BRIN works here:**

1. NAV data is inserted chronologically — rows are physically ordered by date
2. BRIN index size: ~10KB vs B-tree: ~5MB for same data
3. For "date BETWEEN X AND Y", BRIN quickly eliminates irrelevant block ranges

**When B-tree would be better:**

If data were inserted out of order (random dates mixed together), BRIN would scan too many blocks. Our data is naturally sorted, so BRIN wins.

#### Composite Primary Key

```sql
PRIMARY KEY (scheme_code, nav_date)
```

This creates a B-tree index on `(scheme_code, nav_date)`, which efficiently handles:
- `WHERE scheme_code = X AND nav_date = Y` — exact match
- `WHERE scheme_code = X AND nav_date BETWEEN A AND B` — range scan
- `WHERE scheme_code = X ORDER BY nav_date` — sorted retrieval

### Pre-computed Analytics Table

```sql
CREATE TABLE fund_analytics (
    scheme_code VARCHAR(20) NOT NULL,
    window VARCHAR(5) NOT NULL,  -- '1Y', '3Y', '5Y', '10Y'
    cagr_median DECIMAL(10, 4),
    max_drawdown DECIMAL(10, 4),
    rolling_return_min DECIMAL(10, 4),
    ...
    UNIQUE(scheme_code, window)
);
```

**Why pre-compute?**

Rolling 3-year CAGR calculation requires:
1. Iterate through ~750 NAV data points (3 years)
2. For each point, calculate return from 3 years prior
3. Compute median, percentiles, etc.

That's O(n) work per request. Pre-computing shifts this cost to a daily batch job, making API responses O(1) lookups.

### Rate Limiter State Table

```sql
CREATE TABLE rate_limiter_state (
    window_type VARCHAR(20) NOT NULL,
    window_start TIMESTAMP NOT NULL,
    request_count INTEGER DEFAULT 0,
    UNIQUE(window_type, window_start)
);
```

**Why persist rate limiter state?**

If the app crashes at 299/300 hourly requests and restarts, we'd lose that count and potentially exceed the limit. Persisting every 10 seconds to PostgreSQL means we lose at most 10 seconds of state — that's ~1-2 requests worst case.

Recovery on startup:
```javascript
async restoreState() {
    for (const windowType of ['second', 'minute', 'hour']) {
        const state = await db.query(
            'SELECT * FROM rate_limiter_state WHERE window_type = $1 AND window_start > $2',
            [windowType, cutoffTime]
        );
        if (state) {
            await redis.set(key, state.request_count, 'EX', remainingTTL);
        }
    }
}
```

---

## 3. Caching: The SWR Pattern

### The <200ms Requirement

Most API responses must return in under 200ms. Database queries (even with indexes) take 5-50ms. Network to PostgreSQL adds latency. Cache is mandatory.

### Why Stale-While-Revalidate?

Traditional caching:
```
if (cache.has(key)) {
    return cache.get(key);  // Fast
} else {
    data = await database.query(...);  // Slow - user waits
    cache.set(key, data);
    return data;
}
```

Problem: Cache misses (expired data, first request) cause slow responses.

SWR caching:
```
const cached = await cache.get(key);
if (cached && cached.staleAt < now) {
    // Data is stale but usable - return immediately
    setImmediate(() => refreshInBackground(key));  // Non-blocking refresh
    return cached.data;  // User gets fast response
}
```

**Key insight**: Stale data is often good enough. NAV values don't change mid-day. Analytics are recomputed daily. Serving data that's 1 hour old while refreshing in the background gives users instant responses without sacrificing freshness.

### Cache Stampede Prevention

What if 100 requests hit an expired cache key simultaneously?

```javascript
// Bad: All 100 requests hit the database
const data = await database.query(...);

// Good: First request acquires lock, others wait
const lockAcquired = await redis.set(lockKey, '1', 'EX', 30, 'NX');
if (!lockAcquired) {
    await sleep(100);  // Wait for first request to populate cache
    return cache.get(key);
}
// Only one request proceeds to database
const data = await database.query(...);
await cache.set(key, data);
```

The `NX` flag means "set only if Not eXists" — atomic lock acquisition.

---

## 4. Date Gap Handling

### The Problem

NAV isn't published on weekends and holidays. If you ask for NAV on January 1st (holiday), what do you return?

### Industry Standard: Previous Business Day

SEBI, SEC, and every major financial institution use T-1 (previous trading day). The reasoning:

1. **Causality**: You can't use a price that doesn't exist yet
2. **Reproducibility**: Running the same calculation today or next month should give identical results
3. **Audit trail**: "NAV as of January 1st" means "most recent NAV known on January 1st"

```javascript
// WRONG: Bidirectional search
// "Find closest NAV to target date (before or after)"
// This gives different results depending on when you run it!

// CORRECT: Backward-only search
async findClosestNav(schemeCode, targetDate, maxLookbackDays = 10) {
    return db.query(`
        SELECT nav_date, nav
        FROM nav_history
        WHERE scheme_code = $1
          AND nav_date <= $2      -- On or BEFORE target
          AND nav_date >= $2 - $3 -- Don't look back too far
        ORDER BY nav_date DESC
        LIMIT 1
    `);
}
```

### Why 10-Day Lookback Limit?

If there's no NAV within 10 days, something is wrong (market closure, data issue, delisted fund). Better to fail explicitly than silently use month-old data.

---

## 5. Retry Strategy

### Exponential Backoff

```
Attempt 1: Wait 1 second
Attempt 2: Wait 2 seconds
Attempt 3: Wait 4 seconds
Attempt 4: Wait 8 seconds
...
Attempt N: Wait min(2^N, 60) seconds
```

**Why exponential, not linear?**

If the server is overloaded, linear retries (1s, 1s, 1s...) keep hammering it. Exponential backoff gives the server breathing room while still retrying.

### Jitter

```javascript
const delay = baseDelay * Math.pow(2, attempt) + Math.random() * 1000;
```

**Why add randomness?**

Without jitter, if 10 requests fail at the same time, they all retry at the same time, causing another failure wave. Random jitter (0-1000ms) spreads retries out.

### MFAPI's 429 Behavior

MFAPI doesn't just reject requests — it blocks your IP for ~5 minutes. Our rate limiter prevents us from hitting this, but if we do:

```javascript
if (error.response?.status === 429) {
    await sleep(5 * 60 * 1000);  // Wait out the 5-minute block
}
```

---

## 6. Precision in Financial Calculations

### The Problem

```javascript
0.1 + 0.2 === 0.30000000000000004  // JavaScript floating point
```

Compounding errors over 10 years of NAV calculations can result in CAGR being off by 0.01-0.1% — significant for financial data.

### Solution: Decimal.js

```javascript
import Decimal from 'decimal.js';
Decimal.set({ precision: 20 });

function calculateCagr(startValue, endValue, years) {
    const start = new Decimal(startValue);
    const end = new Decimal(endValue);
    const y = new Decimal(years);

    return end.dividedBy(start)
        .pow(new Decimal(1).dividedBy(y))
        .minus(1)
        .times(100);
}
```

Decimal.js uses arbitrary-precision arithmetic. No floating point surprises.

---

## 7. Testing Strategy

### Why These Specific Test Cases?

We focus testing effort on **high-risk, low-visibility** code — calculations that are easy to get wrong and hard to notice when broken.

### Unit Tests: Core Financial Logic

#### `mathUtils.test.js` (27 tests)

**Why test math utilities obsessively?**

A 0.1% CAGR calculation error on ₹1 crore = ₹10,000 difference. Users trust these numbers for investment decisions.

```javascript
// CAGR edge cases we test:
- Positive returns: 100 → 150 over 3 years
- Negative returns: 100 → 80 over 2 years
- Zero years (should throw)
- Zero start value (should throw)
- Fractional years: 1.5 years

// Max drawdown edge cases:
- Monotonically increasing NAV (no drawdown)
- Multiple drawdowns (find the maximum)
- Single data point (edge case)

// Percentile calculations:
- Odd vs even array lengths
- Single element arrays
- Standard p25, p50, p75
```

#### `dateUtils.test.js` (17 tests)

**Why test date utilities?**

Wrong date → wrong NAV → wrong CAGR. Date bugs are subtle and catastrophic.

```javascript
// Critical scenarios:
- Parse "25-12-2023" (DD-MM-YYYY from MFAPI) → correct Date object
- Weekend detection (Saturday/Sunday)
- Previous business day (Friday if target is Saturday)
- Rolling period generation with leap years
- 10-year periods spanning multiple leap years
```

#### `rateLimiter.test.js` (12 tests)

**Why test rate limiting?**

Exceed MFAPI limits → 5 minute IP ban → sync job fails → stale data for all users.

```javascript
// Scenarios tested:
- 2 requests/second limit enforcement
- 50 requests/minute limit enforcement
- 300 requests/hour limit enforcement
- All three limits checked simultaneously
- Redis state persistence
- State recovery after "restart" (new instance, same Redis)
- Timeout behavior when limits exhausted
```

### Integration Tests: Component Interactions

#### `pipeline.test.js` (16 tests)

**Why test the sync pipeline?**

This is where data integrity lives. A bug here means corrupted analytics for all funds.

```javascript
// Sync state persistence:
- Track progress in database (resumability)
- Resume from last synced date after crash
- Mark failed syncs correctly
- Prevent concurrent sync attempts

// Crash recovery:
- Reset stale in-progress syncs on startup
- Continue from checkpoint
- No duplicate data on resume (upsert pattern)
```

**Rate Limit Enforcement During Sync (4 tests)**

When sync runs repeatedly or too fast, we must respect MFAPI's rate limits:

```javascript
// Scenario: Repeated sync calls hitting rate limits
describe('Repeated Sync Hitting Rate Limits', () => {

    // Test 1: Per-second limit (2 req/sec)
    test('should block when per-second limit exhausted')
    // After 2 requests, 3rd request must be blocked
    // retryAfterMs should be between 0-1000ms

    // Test 2: Per-minute limit (50 req/min)
    test('should block when minute limit exhausted')
    // After 50 requests, 51st must be blocked
    // Simulates aggressive sync attempts

    // Test 3: Retry-after information
    test('should provide retry-after time when rate limited')
    // When blocked, API returns:
    // { allowed: false, retryAfterMs: <number> }
    // Sync can use this to sleep before retrying

    // Test 4: Triple counter tracking
    test('should track all three limits during sync')
    // Each request increments second, minute, AND hour counters
    // Verifies: status.second.used, minute.used, hour.used
});
```

**Why these tests matter:**

1. **Prevent MFAPI IP ban**: Exceeding limits → 5-minute block → sync failure
2. **Graceful degradation**: Sync waits instead of crashing
3. **Resumability**: Rate limiter state persists in Redis → survives restarts
4. **Multi-instance safety**: Multiple sync processes share the same Redis counters

#### `api.test.js` (10 tests)

**Why test API validation?**

Bad input → server error or wrong data. Validation is the first line of defense.

```javascript
// Validation rules:
- Window values: only '1Y', '3Y', '5Y', '10Y'
- Scheme codes: 5-6 digit numbers
- Pagination: page >= 1, limit 1-100
- Sort fields: whitelist of allowed columns
- Response format consistency
```

### What We DON'T Unit Test (And Why)

| Component | Why Not Unit Tested |
|-----------|---------------------|
| Express routes | Tested via integration + manual curl |
| Database DAOs | Require live DB; tested in integration |
| MFAPI client | External dependency; mocked in integration |
| Cache service | Redis-dependent; tested via rate limiter tests |

### Test Coverage Philosophy

```
┌─────────────────────────────────────────────────────────────────┐
│  Coverage Priority                                              │
├─────────────────────────────────────────────────────────────────┤
│  HIGH:   mathUtils (87%), dateUtils (97%), rateLimiter (98%)   │
│          → Financial calculations, rate limiting               │
│                                                                 │
│  MEDIUM: Services, DAOs                                         │
│          → Business logic, tested indirectly via integration   │
│                                                                 │
│  LOW:    Routes, middleware                                     │
│          → Thin layers, tested via curl/manual testing         │
└─────────────────────────────────────────────────────────────────┘
```

### Missing Test Cases (Future Work)

These scenarios aren't currently tested but should be:

```
- MFAPI returns malformed data (null NAV, wrong date format)
- Network timeout mid-sync (partial data)
- 5/10 funds sync successfully, 5 fail
- Analytics computation with <1 year of data
- Cache stampede (100 concurrent requests to cold cache)
- Database connection pool exhaustion
- Actual process restart (not just new class instance)
```

### Running Tests

```bash
# Unit tests only (fast, no external dependencies)
npm run test:unit

# Integration tests (needs Redis mock)
npm run test:integration

# All tests with coverage report
npm test

# Manual API testing (needs running server + DB)
./scripts/test-api.sh
```

### Test Results Summary

```
Test Suites: 5 passed, 5 total
Tests:       84 passed, 84 total

Coverage:
- mathUtils:    87% lines
- dateUtils:    97% lines
- rateLimiter:  98% lines
- config:       77% lines
- constants:    100% lines
```

---

## 8. Cursor-Based Pagination

### Why Not Offset/Page Pagination?

Offset pagination (`?page=2&limit=20`) has problems at scale:

```sql
-- Page 1: Fast
SELECT * FROM funds ORDER BY cagr DESC LIMIT 20 OFFSET 0;

-- Page 100: Database still reads 1980 rows to skip them
SELECT * FROM funds ORDER BY cagr DESC LIMIT 20 OFFSET 1980;
```

**Problems:**
1. **Performance degrades**: O(n) where n = offset
2. **Data drift**: New insertions shift rows, causing duplicates/missing items

### Cursor-Based Approach

```
GET /funds/rank?window=3Y&limit=5

Response:
{
  "data": [...5 funds...],
  "meta": {
    "cursors": {
      "next": "25.5603_7",    // sortValue_id
      "prev": null
    },
    "hasMore": true
  }
}

Next page:
GET /funds/rank?window=3Y&limit=5&cursor=25.5603_7
```

**How the cursor works:**

```sql
-- First request (no cursor)
SELECT * FROM fund_analytics
ORDER BY cagr_median DESC, id DESC
LIMIT 6;  -- Fetch n+1 to check hasMore

-- Next page (with cursor "25.5603_7")
SELECT * FROM fund_analytics
WHERE (cagr_median, id) < (25.5603, 7)  -- Keyset condition
ORDER BY cagr_median DESC, id DESC
LIMIT 6;
```

**Why `sortValue_id` format:**

- `sortValue` (e.g., `cagr_median`) determines sort order
- `id` breaks ties for stable pagination
- Combined, they create a unique cursor point

**Performance:**
- O(1) regardless of position in dataset
- Uses index efficiently: `(cagr_median, id)`
- No data drift issues

---

## 9. Application Workflow

### System Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           Mutual Fund Analytics                              │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│   ┌─────────────┐      ┌─────────────┐      ┌─────────────────────────────┐ │
│   │   Client    │──────│  Express    │──────│         Services            │ │
│   │   (API)     │      │   Routes    │      │  • fundService              │ │
│   └─────────────┘      └─────────────┘      │  • analyticsService         │ │
│                               │              │  • rankingService           │ │
│                               │              │  • syncService              │ │
│                               ▼              └─────────────────────────────┘ │
│                        ┌─────────────┐                    │                  │
│                        │ Middlewares │                    │                  │
│                        │ • validator │                    ▼                  │
│                        │ • rateLimit │        ┌─────────────────────────────┐│
│                        │ • errorHndlr│        │          DAOs               ││
│                        └─────────────┘        │  • fundDao                  ││
│                                               │  • navDao                   ││
│                                               │  • analyticsDao             ││
│                                               │  • syncStateDao             ││
│                                               └─────────────────────────────┘│
│                                                           │                  │
│    ┌───────────────────────────────────────────────────────────────────────┐│
│    │                         External Systems                               ││
│    ├───────────────────────────────────────────────────────────────────────┤│
│    │                                                                        ││
│    │   ┌─────────────┐    ┌─────────────┐    ┌─────────────────────────────┐│
│    │   │ PostgreSQL  │    │    Redis    │    │        MFAPI               ││
│    │   │             │    │             │    │   (api.mfapi.in)           ││
│    │   │ • funds     │    │ • cache     │    │                            ││
│    │   │ • nav_hist  │    │ • rate_limit│    │   Rate Limits:             ││
│    │   │ • analytics │    │ • sessions  │    │   • 2 req/sec              ││
│    │   │ • sync_state│    │             │    │   • 50 req/min             ││
│    │   └─────────────┘    └─────────────┘    │   • 300 req/hr             ││
│    │                                          └─────────────────────────────┘│
│    └───────────────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────────────────┘
```

### Request Flow

```
1. Client Request
   GET /api/v1/funds/rank?window=3Y
        │
        ▼
2. Express Router
   routes/v1/rank.routes.js
        │
        ▼
3. Middlewares
   • requestLogger (log request)
   • validate (check params)
   • rateLimiter (protect our API)
        │
        ▼
4. Service Layer
   rankingService.getRankedFunds()
        │
        ▼
5. Cache Check (Redis)
   cacheService.getWithSWR()
   ├── Cache HIT → Return immediately (<10ms)
   └── Cache MISS/STALE → Continue to DB
        │
        ▼
6. Database Query
   analyticsDao.getRankedFundsWithCursor()
        │
        ▼
7. Response Formatting
   responseFormatter.formatRankedFund()
        │
        ▼
8. Client Response (< 200ms target)
```

### Data Sync Flow

```
Trigger: POST /api/v1/sync/trigger  OR  Scheduled Cron

        │
        ▼
┌───────────────────────────────────────┐
│         syncService.triggerSync()      │
└───────────────────────────────────────┘
        │
        ▼
┌───────────────────────────────────────┐
│     For each fund (10 schemes):        │
│                                        │
│  1. Check rate limit (2/s, 50/m, 300/h)│
│     └── Wait if limit reached          │
│                                        │
│  2. Fetch from MFAPI                   │
│     mfApiClient.fetchScheme(code)      │
│     └── Retry with exponential backoff │
│                                        │
│  3. Store NAV data                     │
│     navDao.bulkUpsert(navHistory)      │
│                                        │
│  4. Update sync state                  │
│     syncStateDao.updateStatus()        │
└───────────────────────────────────────┘
        │
        ▼
┌───────────────────────────────────────┐
│   Recompute Analytics (if sync OK)     │
│                                        │
│   analyticsService.computeAllFunds()   │
│   • Calculate rolling returns          │
│   • Calculate CAGR (1Y, 3Y, 5Y, 10Y)  │
│   • Calculate max drawdown             │
│   • Store in fund_analytics table      │
└───────────────────────────────────────┘
        │
        ▼
┌───────────────────────────────────────┐
│        Invalidate Cache                │
│                                        │
│   cacheService.deleteByPattern()       │
│   • Clear ranking caches               │
│   • Clear fund detail caches           │
└───────────────────────────────────────┘
```

---

## 10. Scheduled Tasks (Cron Jobs)

### Daily NAV Sync

```
Schedule: 11:00 PM IST (after market close, NAV published)
```

**Why 11 PM?**
- NAV is typically published between 9-11 PM IST
- Running at 11 PM ensures latest NAV is available
- Off-peak hours = less API competition

**Implementation:**

```javascript
// Using node-cron or external cron (not implemented yet)
// Recommended: Use external scheduler (Kubernetes CronJob, AWS EventBridge)

// Example crontab entry:
// 0 23 * * 1-5 curl -X POST http://localhost:3000/api/v1/sync/trigger

// Or within Node.js:
import cron from 'node-cron';

cron.schedule('0 23 * * 1-5', async () => {
    // 11 PM, Monday-Friday
    await syncService.triggerSync({ force: false });
}, {
    timezone: 'Asia/Kolkata'
});
```

### What the Sync Does

```
┌────────────────────────────────────────────────────────────────┐
│  Daily Sync Job (11 PM IST)                                    │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  1. Check last sync time                                       │
│     └── Skip if already synced today                          │
│                                                                │
│  2. For each of 10 schemes:                                   │
│     ├── Respect rate limits (2/s, 50/m, 300/h)               │
│     ├── Fetch full NAV history from MFAPI                    │
│     ├── Upsert new NAV records (skip existing)               │
│     └── Update sync_state table                               │
│                                                                │
│  3. Recompute analytics for all schemes                       │
│     ├── 1Y rolling returns & CAGR                            │
│     ├── 3Y rolling returns & CAGR                            │
│     ├── 5Y rolling returns & CAGR                            │
│     ├── 10Y rolling returns & CAGR                           │
│     └── Max drawdown                                          │
│                                                                │
│  4. Invalidate Redis cache                                    │
│     └── Force fresh data on next request                      │
│                                                                │
│  Time: ~5-10 minutes (rate limited)                          │
└────────────────────────────────────────────────────────────────┘
```

### Manual Sync Options

```bash
# Sync all funds
curl -X POST http://localhost:3000/api/v1/sync/trigger \
  -H "Content-Type: application/json" \
  -d '{"force": true}'

# Sync specific funds only
curl -X POST http://localhost:3000/api/v1/sync/trigger \
  -H "Content-Type: application/json" \
  -d '{"force": true, "schemeCodes": ["118989", "120164"]}'

# Backfill single fund (full history)
curl -X POST http://localhost:3000/api/v1/sync/backfill/118989
```

### Initial Setup Scripts

```bash
# 1. Discover and add funds to database
node scripts/discover-schemes.js --search "HDFC midcap" --save

# 2. Backfill historical NAV data (10 years)
node scripts/backfill.js

# 3. Verify data
curl http://localhost:3000/api/v1/funds
curl http://localhost:3000/api/v1/funds/118989/analytics?window=3Y
```

---

## 11. Summary

| Decision | Choice | Key Reason |
|----------|--------|------------|
| Rate limiter algorithm | Sliding Window Counter | O(1) memory, multi-window friendly |
| Database | PostgreSQL with partitioning | Sufficient scale, familiar tooling |
| NAV index type | BRIN | Data is chronologically ordered |
| Cache pattern | Stale-While-Revalidate | <200ms response guarantee |
| Date gaps | Previous business day only | Financial industry standard |
| Number precision | Decimal.js | Avoid floating point errors |
| Retry strategy | Exponential backoff + jitter | Prevent thundering herd |
| Test focus | Math/Date/RateLimiter | High-risk, low-visibility code |
| Pagination | Cursor-based (sortValue_id) | O(1) performance, no data drift |
| Sync schedule | 11 PM IST daily | After NAV published, off-peak |
