#!/usr/bin/env node

/**
 * Manual Backfill Script
 * Usage: node scripts/backfill.js [--scheme <code>] [--all]
 */

import 'dotenv/config';

import { initializeAll, shutdownAll } from '../src/initializers/index.js';
import syncService from '../src/services/syncService.js';
import analyticsService from '../src/services/analyticsService.js';
import fundDao from '../src/dao/fund.dao.js';
import logger from '../src/utils/logger.js';

// Parse command line arguments
const args = process.argv.slice(2);
const options = {
    scheme: null,
    all: false,
    computeAnalytics: true
};

for (let i = 0; i < args.length; i++) {
    if (args[i] === '--scheme' && args[i + 1]) {
        options.scheme = args[i + 1];
        i++;
    } else if (args[i] === '--all') {
        options.all = true;
    } else if (args[i] === '--no-analytics') {
        options.computeAnalytics = false;
    } else if (args[i] === '--help') {
        console.log(`
Mutual Fund Backfill Script

Usage:
  node scripts/backfill.js --scheme <code>   Backfill a specific scheme
  node scripts/backfill.js --all             Backfill all schemes
  node scripts/backfill.js --help            Show this help

Options:
  --scheme <code>    Scheme code to backfill (6-digit number)
  --all              Backfill all active schemes
  --no-analytics     Skip analytics computation after backfill

Examples:
  node scripts/backfill.js --scheme 120503
  node scripts/backfill.js --all
`);
        process.exit(0);
    }
}

async function main() {
    console.log('Starting backfill process...\n');

    try {
        // Initialize dependencies
        await initializeAll();
        await syncService.initialize();

        if (options.scheme) {
            // Backfill single scheme
            console.log(`Backfilling scheme: ${options.scheme}`);
            const result = await syncService.backfillScheme(options.scheme);
            console.log('Backfill result:', result);

            if (options.computeAnalytics) {
                console.log('\nComputing analytics...');
                const analytics = await analyticsService.computeAllAnalytics(options.scheme);
                console.log(`Computed ${analytics.length} analytics windows`);
            }
        } else if (options.all) {
            // Backfill all schemes
            const schemeCodes = await fundDao.getAllSchemeCodes(true);

            if (schemeCodes.length === 0) {
                console.log('No schemes found. Add schemes to the database first.');
                console.log('Use scripts/discover-schemes.js to discover and add schemes.');
                return;
            }

            console.log(`Backfilling ${schemeCodes.length} schemes...\n`);

            let success = 0;
            let failed = 0;

            for (const schemeCode of schemeCodes) {
                try {
                    console.log(`[${success + failed + 1}/${schemeCodes.length}] Backfilling ${schemeCode}...`);
                    const result = await syncService.backfillScheme(schemeCode);
                    console.log(`  -> ${result.totalRecords} records (${result.dateRange.from} to ${result.dateRange.to})`);
                    success++;
                } catch (error) {
                    console.error(`  -> Failed: ${error.message}`);
                    failed++;
                }
            }

            console.log(`\nBackfill complete: ${success} succeeded, ${failed} failed`);

            if (options.computeAnalytics && success > 0) {
                console.log('\nComputing analytics for all funds...');
                const analyticsResult = await analyticsService.computeAllFundsAnalytics();
                console.log(`Analytics: ${analyticsResult.success} succeeded, ${analyticsResult.failed} failed`);
            }
        } else {
            console.log('No scheme specified. Use --scheme <code> or --all');
            console.log('Run with --help for usage information.');
        }
    } catch (error) {
        console.error('Backfill failed:', error.message);
        logger.error('Backfill script error', { error: error.message, stack: error.stack });
        process.exit(1);
    } finally {
        await shutdownAll();
    }
}

main();
