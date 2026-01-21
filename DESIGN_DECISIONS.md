# Design Decisions

Technical decisions and trade-offs for the Mutual Fund Analytics backend.

---

## 1. Rate Limiting: Sliding Window Counter

**Problem**: MFAPI enforces three limits simultaneously: 2/sec, 50/min, 300/hr.

**Why Sliding Window Counter?**
- O(1) memory (just two integers per window)
- Multi-window friendly (check all three independently)
- Distributed via Redis atomic operations
- ~1.5% worst-case approximation error (acceptable for our limits)

**Rejected alternatives**:
- *Fixed Window*: Allows burst at window boundaries
- *Token Bucket*: Complex with three overlapping windows
- *Sliding Log*: O(n) memory, overkill for our volume

```javascript
async canMakeRequest() {
    for (const [window, config] of Object.entries(this.limits)) {
        if (await this.getWindowCount(window) >= config.max) {
            return { allowed: false, retryAfterMs: this.getResetTime(window) };
        }
    }
    return { allowed: true };
}
```

---

## 2. Database: PostgreSQL

**Why not TimescaleDB/InfluxDB?**

| Factor | TimescaleDB | InfluxDB | PostgreSQL |
|--------|-------------|----------|------------|
| Our volume (~25K rows) | Overkill | Overkill | Perfect fit |
| Setup | Extension | Separate service | Already have it |
| JOINs | Full | Limited | Full |

**Schema highlights**:
- `nav_history` partitioned by year (future-proofing for 1000+ funds)
- BRIN index on `nav_date` (data is chronologically ordered, 10KB vs 5MB B-tree)
- Composite PK `(scheme_code, nav_date)` for efficient range queries
- Pre-computed `fund_analytics` table for O(1) API lookups

---

## 3. Caching: Stale-While-Revalidate (SWR)

**Problem**: API responses must be <200ms. DB queries take 5-50ms.

**SWR Pattern**:
```
Cache HIT (fresh)  → Return immediately
Cache HIT (stale)  → Return immediately + refresh in background
Cache MISS         → Fetch from DB, populate cache
```

**Why SWR?** NAV doesn't change mid-day. Serving 1-hour-old data while refreshing in background gives instant responses without sacrificing freshness.

**Cache stampede prevention**: Redis `SET key value EX 30 NX` for atomic lock acquisition.

---

## 4. Date Gap Handling

**Problem**: NAV isn't published on weekends/holidays.

**Solution**: Always use **previous business day** (T-1).

This is the financial industry standard (SEBI, SEC). Reasons:
1. Future NAVs don't exist at calculation time
2. Calculations are reproducible regardless of when run
3. 10-day max lookback — fail explicitly if no data found

```javascript
// CORRECT: Backward-only search
WHERE nav_date <= $targetDate AND nav_date >= $targetDate - 10
ORDER BY nav_date DESC LIMIT 1
```

---

## 5. Financial Precision: Decimal.js

**Problem**: `0.1 + 0.2 === 0.30000000000000004` in JavaScript.

**Solution**: Use `decimal.js` for all CAGR/return calculations.

```javascript
const cagr = endValue.dividedBy(startValue)
    .pow(new Decimal(1).dividedBy(years))
    .minus(1);
```

---

## 6. Retry Strategy

**Exponential backoff with jitter**:
```
Attempt 1: 1s, Attempt 2: 2s, Attempt 3: 4s ... max 60s
+ random jitter (0-1000ms) to prevent thundering herd
```

**MFAPI 429 handling**: If rate limited, wait 5 minutes (IP block duration).

---

## 7. Cursor-Based Pagination

**Problem with offset**: `OFFSET 1980` still reads 1980 rows to skip them.

**Cursor approach**: `WHERE (cagr, id) < (25.56, 7) ORDER BY cagr DESC`
- O(1) performance regardless of position
- No data drift from concurrent inserts
- Cursor format: `sortValue_id` (e.g., `25.5603_7`)

---

## 8. Testing Strategy

**Focus**: High-risk, low-visibility code.

| Priority | Component | Coverage |
|----------|-----------|----------|
| HIGH | mathUtils, dateUtils, rateLimiter | 87-98% |
| MEDIUM | Services, DAOs | Integration tests |
| LOW | Routes, middleware | Manual + curl |

**Why obsessive math testing?** A 0.1% CAGR error on ₹1 crore = ₹10,000 difference.

---

## 9. Sync Schedule

**Daily at 11 PM IST** (after NAV published ~9-11 PM).

Flow: Fetch MFAPI → Upsert NAVs → Recompute analytics → Invalidate cache

---

## Summary

| Decision | Choice | Key Reason |
|----------|--------|------------|
| Rate limiter | Sliding Window Counter | O(1), multi-window friendly |
| Database | PostgreSQL + BRIN index | Sufficient scale, familiar |
| Cache | SWR pattern | <200ms guarantee |
| Date gaps | Previous business day | Financial standard |
| Precision | Decimal.js | Avoid float errors |
| Retry | Exponential backoff + jitter | Prevent thundering herd |
| Pagination | Cursor-based | O(1), no data drift |
| Sync | 11 PM IST daily | After NAV published |
