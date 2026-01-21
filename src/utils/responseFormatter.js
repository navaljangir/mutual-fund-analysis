/**
 * API Response Formatting Utilities
 */

/**
 * Format success response
 */
export function success(data, meta = null) {
    const response = {
        success: true,
        data
    };

    if (meta) {
        response.meta = meta;
    }

    return response;
}

/**
 * Format paginated success response
 */
export function paginated(data, pagination) {
    return {
        success: true,
        data,
        meta: {
            pagination: {
                page: pagination.page,
                limit: pagination.limit,
                total: pagination.total,
                totalPages: Math.ceil(pagination.total / pagination.limit),
                hasNext: pagination.page * pagination.limit < pagination.total,
                hasPrev: pagination.page > 1
            }
        }
    };
}

/**
 * Format error response
 */
export function error(code, message, details = null) {
    const response = {
        success: false,
        error: {
            code,
            message
        }
    };

    if (details) {
        response.error.details = details;
    }

    return response;
}

/**
 * Format fund data for API response
 */
export function formatFund(fund) {
    return {
        schemeCode: fund.scheme_code,
        schemeName: fund.scheme_name,
        amc: fund.amc,
        category: fund.category,
        isActive: fund.is_active,
        latestNav: fund.latest_nav ? {
            date: fund.nav_date,
            value: parseFloat(fund.latest_nav)
        } : null,
        updatedAt: fund.updated_at
    };
}

/**
 * Format analytics data for API response
 */
export function formatAnalytics(analytics) {
    return {
        schemeCode: analytics.scheme_code,
        window: analytics.window,
        period: {
            dataStartDate: analytics.data_start_date,
            dataEndDate: analytics.data_end_date,
            navDataPoints: analytics.nav_data_points,
            rollingPeriodsAnalyzed: analytics.rolling_periods_analyzed
        },
        rollingReturns: {
            min: parseFloat(analytics.rolling_return_min),
            max: parseFloat(analytics.rolling_return_max),
            median: parseFloat(analytics.rolling_return_median),
            p25: parseFloat(analytics.rolling_return_p25),
            p75: parseFloat(analytics.rolling_return_p75)
        },
        cagr: {
            min: parseFloat(analytics.cagr_min),
            max: parseFloat(analytics.cagr_max),
            median: parseFloat(analytics.cagr_median)
        },
        maxDrawdown: parseFloat(analytics.max_drawdown),
        computedAt: analytics.computed_at
    };
}

/**
 * Format ranked fund for API response
 */
export function formatRankedFund(fund, rank) {
    return {
        rank,
        schemeCode: fund.scheme_code,
        schemeName: fund.scheme_name,
        amc: fund.amc,
        category: fund.category,
        metrics: {
            cagrMedian: parseFloat(fund.cagr_median),
            rollingReturnMedian: parseFloat(fund.rolling_return_median),
            maxDrawdown: parseFloat(fund.max_drawdown)
        }
    };
}

/**
 * Format sync status for API response
 */
export function formatSyncStatus(syncState) {
    return {
        schemeCode: syncState.scheme_code,
        syncType: syncState.sync_type,
        status: syncState.status,
        lastSyncedDate: syncState.last_synced_date,
        errorMessage: syncState.error_message,
        startedAt: syncState.started_at,
        completedAt: syncState.completed_at,
        updatedAt: syncState.updated_at
    };
}
