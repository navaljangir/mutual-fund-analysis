#!/usr/bin/env node

/**
 * Scheme Discovery Script
 * Discovers mutual fund schemes from MFAPI and optionally adds them to the database
 *
 * Usage: node scripts/discover-schemes.js [options]
 */

import 'dotenv/config';

import axios from 'axios';
import { initializeAll, shutdownAll } from '../src/initializers/index.js';
import fundDao from '../src/dao/fund.dao.js';
import logger from '../src/utils/logger.js';
import config from '../src/config/index.js';
import { AMC_LIST, CATEGORIES } from '../src/constants/index.js';

// Parse command line arguments
const args = process.argv.slice(2);
const options = {
    search: null,
    amc: null,
    limit: 10,
    save: false,
    list: false
};

for (let i = 0; i < args.length; i++) {
    if (args[i] === '--search' && args[i + 1]) {
        options.search = args[i + 1];
        i++;
    } else if (args[i] === '--amc' && args[i + 1]) {
        options.amc = args[i + 1].toUpperCase();
        i++;
    } else if (args[i] === '--limit' && args[i + 1]) {
        options.limit = parseInt(args[i + 1], 10);
        i++;
    } else if (args[i] === '--save') {
        options.save = true;
    } else if (args[i] === '--list') {
        options.list = true;
    } else if (args[i] === '--help') {
        console.log(`
Mutual Fund Scheme Discovery Script

Usage:
  node scripts/discover-schemes.js --search <query>   Search for schemes
  node scripts/discover-schemes.js --list             List supported AMCs
  node scripts/discover-schemes.js --help             Show this help

Options:
  --search <query>   Search schemes by name
  --amc <code>       Filter by AMC (HDFC, ICICI, SBI, AXIS, KOTAK)
  --limit <n>        Limit results (default: 10)
  --save             Save discovered schemes to database

Examples:
  node scripts/discover-schemes.js --search "HDFC equity" --limit 5
  node scripts/discover-schemes.js --amc HDFC --save
  node scripts/discover-schemes.js --list
`);
        process.exit(0);
    }
}

// AMC keywords for filtering
const amcKeywords = {
    HDFC: ['hdfc'],
    ICICI: ['icici', 'prudential'],
    SBI: ['sbi'],
    AXIS: ['axis'],
    KOTAK: ['kotak']
};

// Category keywords
const categoryKeywords = {
    EQUITY: ['equity', 'stock', 'large cap', 'mid cap', 'small cap', 'flexi', 'multi cap', 'index', 'elss'],
    DEBT: ['debt', 'bond', 'income', 'gilt', 'liquid', 'money market', 'short term', 'ultra short', 'overnight']
};

function identifyAmc(schemeName) {
    const nameLower = schemeName.toLowerCase();
    for (const [amc, keywords] of Object.entries(amcKeywords)) {
        if (keywords.some(k => nameLower.includes(k))) {
            return amc;
        }
    }
    return 'OTHER';
}

function identifyCategory(schemeName) {
    const nameLower = schemeName.toLowerCase();
    for (const [category, keywords] of Object.entries(categoryKeywords)) {
        if (keywords.some(k => nameLower.includes(k))) {
            return category;
        }
    }
    return 'OTHER';
}

async function fetchAllSchemes() {
    console.log('Fetching schemes from MFAPI...');
    const response = await axios.get(`${config.mfapi.baseUrl}/`);
    return response.data || [];
}

async function searchSchemes(query) {
    console.log(`Searching for: ${query}`);
    const response = await axios.get(`${config.mfapi.baseUrl}/search`, {
        params: { q: query }
    });
    return response.data || [];
}

async function main() {
    try {
        if (options.list) {
            console.log('\nSupported AMCs:');
            for (const [code, info] of Object.entries(AMC_LIST)) {
                console.log(`  ${code}: ${info.name}`);
            }
            console.log('\nCategories:');
            for (const [code, info] of Object.entries(CATEGORIES)) {
                console.log(`  ${code}: ${info.description}`);
            }
            return;
        }

        let schemes = [];

        if (options.search) {
            schemes = await searchSchemes(options.search);
        } else if (options.amc) {
            // Fetch all and filter by AMC
            const allSchemes = await fetchAllSchemes();
            const amcLower = options.amc.toLowerCase();
            schemes = allSchemes.filter(s => {
                const nameLower = s.schemeName?.toLowerCase() || '';
                return amcKeywords[options.amc]?.some(k => nameLower.includes(k));
            });
        } else {
            console.log('No search query specified. Use --search <query> or --amc <code>');
            console.log('Run with --help for usage information.');
            return;
        }

        if (schemes.length === 0) {
            console.log('No schemes found.');
            return;
        }

        // Limit results
        const limitedSchemes = schemes.slice(0, options.limit);

        console.log(`\nFound ${schemes.length} schemes (showing ${limitedSchemes.length}):\n`);

        const formattedSchemes = limitedSchemes.map(s => ({
            schemeCode: s.schemeCode?.toString(),
            schemeName: s.schemeName,
            amc: identifyAmc(s.schemeName || ''),
            category: identifyCategory(s.schemeName || '')
        }));

        // Display results
        formattedSchemes.forEach((s, i) => {
            console.log(`${i + 1}. [${s.schemeCode}] ${s.schemeName}`);
            console.log(`   AMC: ${s.amc}, Category: ${s.category}\n`);
        });

        // Save to database if requested
        if (options.save) {
            console.log('Saving schemes to database...');
            await initializeAll();

            let saved = 0;
            for (const scheme of formattedSchemes) {
                try {
                    await fundDao.upsertFund({
                        scheme_code: scheme.schemeCode,
                        scheme_name: scheme.schemeName,
                        amc: scheme.amc,
                        category: scheme.category,
                        is_active: true
                    });
                    saved++;
                    console.log(`  Saved: ${scheme.schemeCode}`);
                } catch (error) {
                    console.error(`  Failed to save ${scheme.schemeCode}: ${error.message}`);
                }
            }

            console.log(`\nSaved ${saved} schemes to database.`);
            await shutdownAll();
        }

    } catch (error) {
        console.error('Error:', error.message);
        logger.error('Discover script error', { error: error.message });
        process.exit(1);
    }
}

main();
