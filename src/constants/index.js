/**
 * Application-wide constants
 */

// HTTP Status Codes
export const HTTP_STATUS = {
    OK: 200,
    CREATED: 201,
    NO_CONTENT: 204,
    BAD_REQUEST: 400,
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    CONFLICT: 409,
    UNPROCESSABLE_ENTITY: 422,
    TOO_MANY_REQUESTS: 429,
    INTERNAL_SERVER_ERROR: 500,
    BAD_GATEWAY: 502,
    SERVICE_UNAVAILABLE: 503
};

// Error Codes
export const ERROR_CODES = {
    // Fund errors
    FUND_NOT_FOUND: { code: 'FUND_001', status: HTTP_STATUS.NOT_FOUND, message: 'Fund not found' },
    FUND_INACTIVE: { code: 'FUND_002', status: HTTP_STATUS.BAD_REQUEST, message: 'Fund is inactive' },

    // Analytics errors
    INVALID_WINDOW: { code: 'ANALYTICS_001', status: HTTP_STATUS.BAD_REQUEST, message: 'Invalid window parameter. Use 1Y, 3Y, 5Y, or 10Y' },
    INSUFFICIENT_DATA: { code: 'ANALYTICS_002', status: HTTP_STATUS.UNPROCESSABLE_ENTITY, message: 'Insufficient NAV data for calculation' },
    ANALYTICS_NOT_COMPUTED: { code: 'ANALYTICS_003', status: HTTP_STATUS.NOT_FOUND, message: 'Analytics not yet computed for this fund' },

    // Sync errors
    RATE_LIMITED: { code: 'SYNC_001', status: HTTP_STATUS.TOO_MANY_REQUESTS, message: 'Rate limit exceeded' },
    SYNC_IN_PROGRESS: { code: 'SYNC_002', status: HTTP_STATUS.CONFLICT, message: 'Sync already in progress' },
    SYNC_FAILED: { code: 'SYNC_003', status: HTTP_STATUS.INTERNAL_SERVER_ERROR, message: 'Sync operation failed' },

    // External API errors
    EXTERNAL_API_ERROR: { code: 'EXT_001', status: HTTP_STATUS.BAD_GATEWAY, message: 'External API error' },
    EXTERNAL_API_TIMEOUT: { code: 'EXT_002', status: HTTP_STATUS.BAD_GATEWAY, message: 'External API timeout' },

    // Validation errors
    VALIDATION_ERROR: { code: 'VAL_001', status: HTTP_STATUS.BAD_REQUEST, message: 'Validation error' },
    INVALID_SCHEME_CODE: { code: 'VAL_002', status: HTTP_STATUS.BAD_REQUEST, message: 'Invalid scheme code format' },

    // Internal errors
    INTERNAL_ERROR: { code: 'INT_001', status: HTTP_STATUS.INTERNAL_SERVER_ERROR, message: 'An unexpected error occurred' },
    DATABASE_ERROR: { code: 'INT_002', status: HTTP_STATUS.INTERNAL_SERVER_ERROR, message: 'Database operation failed' },
    CACHE_ERROR: { code: 'INT_003', status: HTTP_STATUS.INTERNAL_SERVER_ERROR, message: 'Cache operation failed' }
};

// AMC (Asset Management Company) List - 5 AMCs
export const AMC_LIST = {
    HDFC: {
        code: 'HDFC',
        name: 'HDFC Asset Management Company Limited',
        shortName: 'HDFC AMC'
    },
    ICICI: {
        code: 'ICICI',
        name: 'ICICI Prudential Asset Management Company Limited',
        shortName: 'ICICI Prudential'
    },
    SBI: {
        code: 'SBI',
        name: 'SBI Funds Management Limited',
        shortName: 'SBI MF'
    },
    AXIS: {
        code: 'AXIS',
        name: 'Axis Asset Management Company Limited',
        shortName: 'Axis MF'
    },
    KOTAK: {
        code: 'KOTAK',
        name: 'Kotak Mahindra Asset Management Company Limited',
        shortName: 'Kotak MF'
    }
};

// Fund Categories - 2 categories
export const CATEGORIES = {
    EQUITY: {
        code: 'EQUITY',
        name: 'Equity',
        description: 'Equity mutual funds investing primarily in stocks'
    },
    DEBT: {
        code: 'DEBT',
        name: 'Debt',
        description: 'Debt mutual funds investing primarily in fixed income securities'
    }
};

// Analytics Windows
export const ANALYTICS_WINDOWS = {
    '1Y': { years: 1, label: '1 Year', minDataDays: 365 },
    '3Y': { years: 3, label: '3 Years', minDataDays: 1095 },
    '5Y': { years: 5, label: '5 Years', minDataDays: 1825 },
    '10Y': { years: 10, label: '10 Years', minDataDays: 3650 }
};

// Valid window values for validation
export const VALID_WINDOWS = Object.keys(ANALYTICS_WINDOWS);

// Sync Status
export const SYNC_STATUS = {
    PENDING: 'pending',
    IN_PROGRESS: 'in_progress',
    COMPLETED: 'completed',
    FAILED: 'failed'
};

// Sync Types
export const SYNC_TYPES = {
    BACKFILL: 'backfill',
    INCREMENTAL: 'incremental'
};

// Rate Limiter Windows
export const RATE_LIMIT_WINDOWS = {
    SECOND: { name: 'second', windowMs: 1000 },
    MINUTE: { name: 'minute', windowMs: 60000 },
    HOUR: { name: 'hour', windowMs: 3600000 }
};

// Cache Key Prefixes
export const CACHE_KEYS = {
    FUNDS_LIST: 'funds:list',
    FUNDS_BY_AMC: 'funds:list:amc',
    FUNDS_BY_CATEGORY: 'funds:list:category',
    FUND_DETAILS: 'fund',
    FUND_NAV_LATEST: 'nav:latest',
    FUND_ANALYTICS: 'analytics',
    RANKING: 'ranking',
    LOCK: 'lock',
    RATE_LIMIT: 'ratelimit:mfapi'
};

// Ranking Sort Options
export const RANKING_SORT_BY = {
    CAGR: 'cagr_median',
    ROLLING_RETURN: 'rolling_return_median',
    MAX_DRAWDOWN: 'max_drawdown',
    RISK_ADJUSTED: 'risk_adjusted'
};

// Date/Time Constants
export const DATE_CONSTANTS = {
    IST_TIMEZONE: 'Asia/Kolkata',
    NAV_DATE_FORMAT: 'dd-MM-yyyy',
    DB_DATE_FORMAT: 'yyyy-MM-dd',
    MAX_LOOKBACK_DAYS: 10,
    DAYS_PER_YEAR: 365.25
};

// Retryable HTTP status codes and errors
export const RETRYABLE_ERRORS = {
    STATUS_CODES: [429, 500, 502, 503, 504],
    ERROR_CODES: ['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND']
};

// Pagination defaults
export const PAGINATION = {
    DEFAULT_LIMIT: 20,
    MAX_LIMIT: 100
};
