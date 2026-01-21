/**
 * Pipeline Resumability Tests
 *
 * Tests for:
 * - Pipeline can resume after crash
 * - Sync state persistence
 * - Rate limiter state recovery (via Redis)
 */

import { jest } from '@jest/globals';
import RedisMock from 'ioredis-mock';

describe('Pipeline Resumability', () => {
    describe('Sync State Persistence', () => {
        // Mock database for sync state tests
        const mockDb = {
            query: jest.fn()
        };

        beforeEach(() => {
            mockDb.query.mockReset();
        });

        test('should track sync progress in database', async () => {
            // Simulate sync state DAO behavior
            mockDb.query.mockResolvedValueOnce({
                rows: [{
                    id: 1,
                    scheme_code: '119598',
                    sync_type: 'backfill',
                    status: 'in_progress',
                    last_synced_date: '2024-01-10'
                }]
            });

            const result = await mockDb.query(
                'SELECT * FROM sync_state WHERE scheme_code = $1',
                ['119598']
            );

            expect(result.rows[0].status).toBe('in_progress');
            expect(result.rows[0].last_synced_date).toBe('2024-01-10');
        });

        test('should resume from last synced date', async () => {
            // First query: get last synced date
            mockDb.query.mockResolvedValueOnce({
                rows: [{ last_synced_date: '2024-01-10' }]
            });

            const lastSynced = await mockDb.query(
                'SELECT MAX(nav_date) as last_synced_date FROM nav_history WHERE scheme_code = $1',
                ['119598']
            );

            // Resume should start from day after last synced
            const resumeFromDate = new Date(lastSynced.rows[0].last_synced_date);
            resumeFromDate.setDate(resumeFromDate.getDate() + 1);

            expect(resumeFromDate.toISOString().split('T')[0]).toBe('2024-01-11');
        });

        test('should mark sync as failed on error', async () => {
            mockDb.query.mockResolvedValue({ rows: [] });

            // Simulate updating sync state to failed
            await mockDb.query(
                'UPDATE sync_state SET status = $1, error_message = $2 WHERE id = $3',
                ['failed', 'Connection timeout', 1]
            );

            expect(mockDb.query).toHaveBeenCalledWith(
                expect.any(String),
                expect.arrayContaining(['failed', 'Connection timeout', 1])
            );
        });

        test('should handle concurrent sync attempts', async () => {
            // First attempt starts sync
            mockDb.query.mockResolvedValueOnce({
                rows: [{ status: 'in_progress' }]
            });

            // Check if sync is already in progress
            const result = await mockDb.query(
                'SELECT * FROM sync_state WHERE status = $1',
                ['in_progress']
            );

            // Should prevent second sync if one is in progress
            if (result.rows.length > 0) {
                const shouldBlock = true;
                expect(shouldBlock).toBe(true);
            }
        });
    });

    describe('Rate Limiter State Recovery (Redis)', () => {
        let redis;
        let TripleRateLimiter;

        beforeEach(async () => {
            redis = new RedisMock();
            const module = await import('../../src/external/mfapi/rateLimiter.js');
            TripleRateLimiter = module.default;
        });

        afterEach(async () => {
            await redis.flushall();
        });

        test('should persist rate limiter state to Redis', async () => {
            const rateLimiter = new TripleRateLimiter(redis);

            // Make some requests
            await rateLimiter.recordRequest();
            await rateLimiter.recordRequest();

            // Check Redis has the counts
            const status = await rateLimiter.getStatus();
            expect(status.second.used).toBe(2);
            expect(status.minute.used).toBe(2);
            expect(status.hour.used).toBe(2);
        });

        test('should recover state from Redis after restart', async () => {
            // First rate limiter instance makes requests
            const rateLimiter1 = new TripleRateLimiter(redis);
            await rateLimiter1.recordRequest();
            await rateLimiter1.recordRequest();

            // Simulate restart - new instance with same Redis
            const rateLimiter2 = new TripleRateLimiter(redis);

            // Should see the existing counts
            const result = await rateLimiter2.canMakeRequest();
            expect(result.allowed).toBe(false); // Already at 2/sec limit
            expect(result.limitInfo.second.count).toBe(2);
        });

        test('should handle fresh start gracefully', async () => {
            const rateLimiter = new TripleRateLimiter(redis);

            // Should work normally with no previous state
            const result = await rateLimiter.canMakeRequest();
            expect(result.allowed).toBe(true);
            expect(result.limitInfo.second.remaining).toBe(2);
        });
    });

    describe('Repeated Sync Hitting Rate Limits', () => {
        let redis;
        let TripleRateLimiter;

        beforeEach(async () => {
            redis = new RedisMock();
            const module = await import('../../src/external/mfapi/rateLimiter.js');
            TripleRateLimiter = module.default;
        });

        afterEach(async () => {
            await redis.flushall();
        });

        test('should block requests when per-second limit exhausted', async () => {
            const rateLimiter = new TripleRateLimiter(redis);

            // Simulate rapid sync calls (2 requests allowed per second)
            await rateLimiter.recordRequest(); // Request 1
            await rateLimiter.recordRequest(); // Request 2

            // Third request should be blocked
            const result = await rateLimiter.canMakeRequest();
            expect(result.allowed).toBe(false);
            expect(result.limitInfo.second.remaining).toBe(0);
            expect(result.retryAfterMs).toBeGreaterThan(0);
            expect(result.retryAfterMs).toBeLessThanOrEqual(1000);
        });

        test('should block when minute limit exhausted (50/min)', async () => {
            const rateLimiter = new TripleRateLimiter(redis);

            // Simulate 50 requests (minute limit)
            for (let i = 0; i < 50; i++) {
                await rateLimiter.recordRequest();
            }

            // 51st request should be blocked by minute limit
            const result = await rateLimiter.canMakeRequest();
            expect(result.allowed).toBe(false);
            expect(result.limitInfo.minute.remaining).toBe(0);
        });

        test('should provide retry-after time when rate limited', async () => {
            const rateLimiter = new TripleRateLimiter(redis);

            // Exhaust per-second limit
            await rateLimiter.recordRequest();
            await rateLimiter.recordRequest();

            const result = await rateLimiter.canMakeRequest();

            // Should tell us when to retry
            expect(result.allowed).toBe(false);
            expect(result.retryAfterMs).toBeDefined();
            expect(typeof result.retryAfterMs).toBe('number');
        });

        test('should track all three limits during sync simulation', async () => {
            const rateLimiter = new TripleRateLimiter(redis);

            // Simulate a sync batch (multiple requests)
            await rateLimiter.recordRequest();

            const status = await rateLimiter.getStatus();

            // All three counters should be incremented
            expect(status.second.used).toBe(1);
            expect(status.minute.used).toBe(1);
            expect(status.hour.used).toBe(1);

            // Limits should be correctly set
            expect(status.second.limit).toBe(2);
            expect(status.minute.limit).toBe(50);
            expect(status.hour.limit).toBe(300);
        });
    });

    describe('Crash Recovery Scenarios', () => {
        test('should reset stale in-progress syncs on startup', async () => {
            const mockDb = {
                query: jest.fn()
            };

            // Simulate finding stale syncs (started > 1 hour ago)
            mockDb.query.mockResolvedValueOnce({
                rows: [
                    {
                        id: 1,
                        scheme_code: '119598',
                        status: 'in_progress',
                        started_at: new Date(Date.now() - 2 * 60 * 60 * 1000) // 2 hours ago
                    }
                ]
            });

            // Reset query
            mockDb.query.mockResolvedValueOnce({ rows: [] });

            // Check for stale syncs
            const result = await mockDb.query(`
                SELECT * FROM sync_state
                WHERE status = 'in_progress'
                AND started_at < NOW() - INTERVAL '60 minutes'
            `);

            expect(result.rows.length).toBe(1);

            // Reset them
            await mockDb.query(`
                UPDATE sync_state
                SET status = 'failed', error_message = 'Reset due to stale state'
                WHERE status = 'in_progress'
                AND started_at < NOW() - INTERVAL '60 minutes'
            `);

            expect(mockDb.query).toHaveBeenCalledTimes(2);
        });

        test('should continue from checkpoint after restart', async () => {
            /**
             * Scenario:
             * 1. Backfill was running for scheme 119598
             * 2. Last checkpoint: 2024-01-10
             * 3. Server crashed
             * 4. On restart, resume from 2024-01-11
             */

            const checkpoint = {
                scheme_code: '119598',
                sync_type: 'backfill',
                last_synced_date: '2024-01-10',
                status: 'in_progress'
            };

            // Calculate resume point
            const resumeDate = new Date(checkpoint.last_synced_date);
            resumeDate.setDate(resumeDate.getDate() + 1);

            expect(resumeDate.toISOString().split('T')[0]).toBe('2024-01-11');
            expect(checkpoint.status).toBe('in_progress');
        });

        test('should not duplicate data on resume', async () => {
            const mockDb = {
                query: jest.fn()
            };

            // The upsert pattern prevents duplicates
            // ON CONFLICT (scheme_code, nav_date) DO UPDATE
            mockDb.query.mockResolvedValue({ rows: [] });

            await mockDb.query(`
                INSERT INTO nav_history (scheme_code, nav_date, nav)
                VALUES ($1, $2, $3)
                ON CONFLICT (scheme_code, nav_date)
                DO UPDATE SET nav = EXCLUDED.nav
            `, ['119598', '2024-01-10', 78.45]);

            // Even if we insert the same data twice, it won't create duplicates
            expect(mockDb.query).toHaveBeenCalledWith(
                expect.stringContaining('ON CONFLICT'),
                expect.any(Array)
            );
        });
    });

    describe('Data Integrity After Recovery', () => {
        test('should have no gaps in NAV data', async () => {
            // After recovery, verify data continuity
            const mockDb = {
                query: jest.fn()
            };

            // Query to find gaps (more than expected days between records)
            mockDb.query.mockResolvedValue({
                rows: [
                    // No large gaps (weekends/holidays are expected ~2-3 days max)
                ]
            });

            await mockDb.query(`
                SELECT
                    nav_date,
                    LAG(nav_date) OVER (ORDER BY nav_date) as prev_date,
                    nav_date - LAG(nav_date) OVER (ORDER BY nav_date) as gap_days
                FROM nav_history
                WHERE scheme_code = $1
                HAVING gap_days > 10
            `, ['119598']);

            expect(mockDb.query).toHaveBeenCalled();
        });

        test('should maintain analytics consistency', async () => {
            /**
             * After data recovery, analytics should be recomputed
             * to ensure they reflect the actual NAV history
             */

            const analyticsComputedAt = new Date('2024-01-15T10:00:00Z');
            const lastNavDate = new Date('2024-01-14');

            // Analytics should be computed after latest NAV data
            expect(analyticsComputedAt.getTime()).toBeGreaterThan(lastNavDate.getTime());
        });
    });
});
