/**
 * Test Fixtures - Sample NAV Data
 *
 * Used for testing analytics calculations with known expected outputs
 */

// Sample NAV history for scheme 119598 (Axis Midcap Fund)
export const sampleNavHistory = [
    { nav_date: '2021-01-04', nav: 45.23 },
    { nav_date: '2021-01-05', nav: 45.67 },
    { nav_date: '2021-01-06', nav: 46.12 },
    { nav_date: '2021-01-07', nav: 45.89 },
    { nav_date: '2021-01-08', nav: 46.34 },
    // ... more data points
    { nav_date: '2024-01-02', nav: 78.12 },
    { nav_date: '2024-01-03', nav: 78.45 },
    { nav_date: '2024-01-04', nav: 77.89 },
    { nav_date: '2024-01-05', nav: 78.23 }
];

// NAV history with a significant drawdown event
export const drawdownNavHistory = [
    { nav_date: '2020-01-01', nav: 100.00 },
    { nav_date: '2020-01-15', nav: 105.00 },
    { nav_date: '2020-02-01', nav: 110.00 },  // Peak
    { nav_date: '2020-02-15', nav: 95.00 },
    { nav_date: '2020-03-01', nav: 85.00 },
    { nav_date: '2020-03-15', nav: 74.69 },   // Trough: 32.1% drawdown from peak
    { nav_date: '2020-04-01', nav: 80.00 },
    { nav_date: '2020-04-15', nav: 88.00 },
    { nav_date: '2020-05-01', nav: 95.00 },
    { nav_date: '2020-06-01', nav: 108.00 },
    { nav_date: '2020-07-01', nav: 112.00 }   // New peak
];

// Expected drawdown result for above data
export const expectedDrawdownResult = {
    maxDrawdownPercent: 32.1,  // (110 - 74.69) / 110 * 100
    peakDate: '2020-02-01',
    troughDate: '2020-03-15'
};

// 3-Year NAV data for CAGR calculation
export const threeYearNavData = {
    startDate: '2021-01-04',
    startNav: 45.23,
    endDate: '2024-01-04',
    endNav: 78.45,
    // Expected CAGR: (78.45/45.23)^(1/3) - 1 = 20.1%
    expectedCagr: 20.1
};

// Rolling returns sample (for statistics verification)
export const rollingReturns = [
    8.2, 10.5, 12.3, 14.1, 15.7,
    17.2, 18.9, 20.1, 21.5, 22.3,
    24.1, 25.8, 27.2, 28.9, 32.1,
    35.6, 38.2, 41.5, 44.3, 48.5
];

// Expected statistics for above returns
export const expectedRollingStats = {
    min: 8.2,
    max: 48.5,
    median: 22.9,  // Average of 22.3 and 24.1
    p25: 15.4,     // Approximate
    p75: 34.6,     // Approximate
    count: 20
};

// Sample fund metadata
export const sampleFunds = [
    {
        scheme_code: '119598',
        scheme_name: 'Axis Midcap Fund - Direct Plan - Growth',
        amc: 'AXIS',
        category: 'EQUITY',
        is_active: true
    },
    {
        scheme_code: '120503',
        scheme_name: 'HDFC Mid-Cap Opportunities Fund - Direct Plan - Growth',
        amc: 'HDFC',
        category: 'EQUITY',
        is_active: true
    },
    {
        scheme_code: '118989',
        scheme_name: 'Kotak Emerging Equity Fund - Direct - Growth',
        amc: 'KOTAK',
        category: 'EQUITY',
        is_active: true
    }
];

// Sample analytics response (matching expected output format from requirements)
export const sampleAnalyticsResponse = {
    fund_code: '119598',
    fund_name: 'Axis Midcap Fund - Direct Plan - Growth',
    category: 'Equity: Mid Cap',
    amc: 'Axis Mutual Fund',
    window: '3Y',
    data_availability: {
        start_date: '2016-01-15',
        end_date: '2026-01-06',
        total_days: 3644,
        nav_data_points: 2513
    },
    rolling_periods_analyzed: 731,
    rolling_returns: {
        min: 8.2,
        max: 48.5,
        median: 22.3,
        p25: 15.7,
        p75: 28.9
    },
    max_drawdown: -32.1,
    cagr: {
        min: 9.5,
        max: 45.2,
        median: 21.8
    },
    computed_at: '2026-01-06T02:30:15Z'
};

// Sample ranking response (matching expected output format)
export const sampleRankingResponse = {
    category: 'Equity: Mid Cap',
    window: '3Y',
    sorted_by: 'median_return',
    total_funds: 28,
    showing: 10,
    funds: [
        {
            rank: 1,
            fund_code: '119598',
            fund_name: 'Axis Midcap Fund - Direct Plan - Growth',
            amc: 'Axis Mutual Fund',
            median_return_3y: 22.3,
            max_drawdown_3y: -32.1,
            current_nav: 78.45,
            last_updated: '2026-01-06'
        },
        {
            rank: 2,
            fund_code: '118989',
            fund_name: 'Kotak Emerging Equity Fund - Direct - Growth',
            amc: 'Kotak Mahindra Mutual Fund',
            median_return_3y: 21.8,
            max_drawdown_3y: -29.5,
            current_nav: 92.31,
            last_updated: '2026-01-06'
        }
    ]
};

// MFAPI response format (for mocking external API)
export const mfapiResponse = {
    meta: {
        fund_house: 'Axis Asset Management Company Limited',
        scheme_type: 'Open Ended Schemes',
        scheme_category: 'Equity Scheme - Mid Cap Fund',
        scheme_code: 119598,
        scheme_name: 'Axis Midcap Fund - Direct Plan - Growth'
    },
    data: [
        { date: '06-01-2026', nav: '78.4500' },
        { date: '03-01-2026', nav: '78.2300' },
        { date: '02-01-2026', nav: '77.8900' },
        // ... historical data in DD-MM-YYYY format, descending order
        { date: '04-01-2021', nav: '45.2300' }
    ],
    status: 'SUCCESS'
};
