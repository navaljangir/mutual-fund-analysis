/**
 * Rate Limiter Unit Tests
 *
 * Tests for:
 * - All three limits (2/s, 50/m, 300/h)
 * - Concurrent access
 * - Redis-based state management
 */

import RedisMock from 'ioredis-mock';
import TripleRateLimiter from '../../src/external/mfapi/rateLimiter.js';

describe('TripleRateLimiter', () => {
    let redis;
    let rateLimiter;

    beforeEach(() => {
        redis = new RedisMock();
        rateLimiter = new TripleRateLimiter(redis);
    });

    afterEach(async () => {
        await redis.flushall();
    });

    describe('Per-Second Limit (2 requests/second)', () => {
        test('should allow first 2 requests within a second', async () => {
            // First request
            const result1 = await rateLimiter.canMakeRequest();
            expect(result1.allowed).toBe(true);
            await rateLimiter.recordRequest();

            // Second request
            const result2 = await rateLimiter.canMakeRequest();
            expect(result2.allowed).toBe(true);
            await rateLimiter.recordRequest();

            // Third request should be blocked
            const result3 = await rateLimiter.canMakeRequest();
            expect(result3.allowed).toBe(false);
            expect(result3.retryAfterMs).toBeGreaterThan(0);
            expect(result3.retryAfterMs).toBeLessThanOrEqual(1000);
        });

        test('should provide correct remaining count', async () => {
            const result1 = await rateLimiter.canMakeRequest();
            expect(result1.limitInfo.second.remaining).toBe(2);

            await rateLimiter.recordRequest();
            const result2 = await rateLimiter.canMakeRequest();
            expect(result2.limitInfo.second.remaining).toBe(1);

            await rateLimiter.recordRequest();
            const result3 = await rateLimiter.canMakeRequest();
            expect(result3.limitInfo.second.remaining).toBe(0);
        });
    });

    describe('Per-Minute Limit (50 requests/minute)', () => {
        test('should track minute-level requests', async () => {
            // Make 2 requests (per-second limit)
            await rateLimiter.recordRequest();
            await rateLimiter.recordRequest();

            // Third request blocked by second limit
            const result = await rateLimiter.canMakeRequest();
            expect(result.allowed).toBe(false);

            // Minute count should be 2
            expect(result.limitInfo.minute.count).toBe(2);
            expect(result.limitInfo.minute.remaining).toBe(48);
        });

        test('should report minute limit info correctly', async () => {
            await rateLimiter.recordRequest();
            const result = await rateLimiter.canMakeRequest();

            expect(result.limitInfo.minute.limit).toBe(50);
            expect(result.limitInfo.minute.count).toBe(1);
            expect(result.limitInfo.minute.remaining).toBe(49);
        });
    });

    describe('Per-Hour Limit (300 requests/hour)', () => {
        test('should track hour-level requests', async () => {
            const result = await rateLimiter.canMakeRequest();
            expect(result.limitInfo.hour.limit).toBe(300);
            expect(result.limitInfo.hour.remaining).toBe(300);

            await rateLimiter.recordRequest();
            const result2 = await rateLimiter.canMakeRequest();
            expect(result2.limitInfo.hour.remaining).toBe(299);
        });
    });

    describe('Concurrent Limits Coordination', () => {
        test('should check ALL three limits before allowing', async () => {
            const result = await rateLimiter.canMakeRequest();

            // All three windows should be reported
            expect(result.limitInfo).toHaveProperty('second');
            expect(result.limitInfo).toHaveProperty('minute');
            expect(result.limitInfo).toHaveProperty('hour');
        });

        test('should block if ANY limit is exceeded', async () => {
            // Exhaust the per-second limit
            await rateLimiter.recordRequest();
            await rateLimiter.recordRequest();

            const result = await rateLimiter.canMakeRequest();
            expect(result.allowed).toBe(false);

            // Minute and hour limits should still have remaining
            expect(result.limitInfo.minute.remaining).toBe(48);
            expect(result.limitInfo.hour.remaining).toBe(298);
        });
    });

    describe('Atomic Operations', () => {
        test('should record requests atomically', async () => {
            // Simulate concurrent requests
            const promises = [];
            for (let i = 0; i < 5; i++) {
                promises.push(rateLimiter.recordRequest());
            }
            await Promise.all(promises);

            const result = await rateLimiter.canMakeRequest();
            expect(result.limitInfo.second.count).toBe(5);
            expect(result.limitInfo.minute.count).toBe(5);
            expect(result.limitInfo.hour.count).toBe(5);
        });
    });

    describe('Rate Limit Status', () => {
        test('should return correct status', async () => {
            await rateLimiter.recordRequest();

            const status = await rateLimiter.getStatus();

            expect(status.second.used).toBe(1);
            expect(status.second.limit).toBe(2);
            expect(status.second.remaining).toBe(1);
            expect(status.second.windowResetMs).toBeGreaterThan(0);

            expect(status.minute.used).toBe(1);
            expect(status.hour.used).toBe(1);
        });
    });

    describe('Wait for Slot', () => {
        test('should return true when slot is available', async () => {
            const hasSlot = await rateLimiter.waitForSlot(1000);
            expect(hasSlot).toBe(true);
        });

        test('should wait and return false on timeout', async () => {
            // Exhaust per-second limit
            await rateLimiter.recordRequest();
            await rateLimiter.recordRequest();

            // Try to wait with very short timeout
            const startTime = Date.now();
            const hasSlot = await rateLimiter.waitForSlot(100);
            const elapsed = Date.now() - startTime;

            expect(hasSlot).toBe(false);
            expect(elapsed).toBeGreaterThanOrEqual(90); // Allow some variance
        });
    });
});

describe('Rate Limiter Window Boundary', () => {
    let redis;
    let rateLimiter;

    beforeEach(() => {
        redis = new RedisMock();
        rateLimiter = new TripleRateLimiter(redis);
    });

    afterEach(async () => {
        await redis.flushall();
    });

    test('should correctly calculate window start times', () => {
        const now = Date.now();

        // Second window
        const secondWindowStart = rateLimiter.getWindowStart('second');
        expect(Math.floor(now / 1000) * 1000).toBe(secondWindowStart);

        // Minute window
        const minuteWindowStart = rateLimiter.getWindowStart('minute');
        expect(Math.floor(now / 60000) * 60000).toBe(minuteWindowStart);

        // Hour window
        const hourWindowStart = rateLimiter.getWindowStart('hour');
        expect(Math.floor(now / 3600000) * 3600000).toBe(hourWindowStart);
    });
});
