-- Migration: 001_create_tables
-- Description: Create initial database schema for mutual fund analytics

-- Fund metadata
CREATE TABLE IF NOT EXISTS funds (
    id SERIAL PRIMARY KEY,
    scheme_code VARCHAR(20) UNIQUE NOT NULL,
    scheme_name VARCHAR(255) NOT NULL,
    amc VARCHAR(100) NOT NULL,
    category VARCHAR(100) NOT NULL,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_funds_amc ON funds(amc);
CREATE INDEX IF NOT EXISTS idx_funds_category ON funds(category);
CREATE INDEX IF NOT EXISTS idx_funds_active ON funds(is_active);

-- NAV history (partitioned by year for scale)
CREATE TABLE IF NOT EXISTS nav_history (
    id BIGSERIAL,
    scheme_code VARCHAR(20) NOT NULL,
    nav_date DATE NOT NULL,
    nav DECIMAL(15, 4) NOT NULL,
    created_at TIMESTAMP DEFAULT NOW(),
    PRIMARY KEY (scheme_code, nav_date)
) PARTITION BY RANGE (nav_date);

-- Create partitions for each year (2016-2026)
CREATE TABLE IF NOT EXISTS nav_history_2016 PARTITION OF nav_history
    FOR VALUES FROM ('2016-01-01') TO ('2017-01-01');

CREATE TABLE IF NOT EXISTS nav_history_2017 PARTITION OF nav_history
    FOR VALUES FROM ('2017-01-01') TO ('2018-01-01');

CREATE TABLE IF NOT EXISTS nav_history_2018 PARTITION OF nav_history
    FOR VALUES FROM ('2018-01-01') TO ('2019-01-01');

CREATE TABLE IF NOT EXISTS nav_history_2019 PARTITION OF nav_history
    FOR VALUES FROM ('2019-01-01') TO ('2020-01-01');

CREATE TABLE IF NOT EXISTS nav_history_2020 PARTITION OF nav_history
    FOR VALUES FROM ('2020-01-01') TO ('2021-01-01');

CREATE TABLE IF NOT EXISTS nav_history_2021 PARTITION OF nav_history
    FOR VALUES FROM ('2021-01-01') TO ('2022-01-01');

CREATE TABLE IF NOT EXISTS nav_history_2022 PARTITION OF nav_history
    FOR VALUES FROM ('2022-01-01') TO ('2023-01-01');

CREATE TABLE IF NOT EXISTS nav_history_2023 PARTITION OF nav_history
    FOR VALUES FROM ('2023-01-01') TO ('2024-01-01');

CREATE TABLE IF NOT EXISTS nav_history_2024 PARTITION OF nav_history
    FOR VALUES FROM ('2024-01-01') TO ('2025-01-01');

CREATE TABLE IF NOT EXISTS nav_history_2025 PARTITION OF nav_history
    FOR VALUES FROM ('2025-01-01') TO ('2026-01-01');

CREATE TABLE IF NOT EXISTS nav_history_2026 PARTITION OF nav_history
    FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');

-- BRIN index for time-range queries (efficient for sorted data)
CREATE INDEX IF NOT EXISTS idx_nav_date_brin ON nav_history USING BRIN (nav_date);
CREATE INDEX IF NOT EXISTS idx_nav_scheme_code ON nav_history (scheme_code);

-- Pre-computed analytics
CREATE TABLE IF NOT EXISTS fund_analytics (
    id SERIAL PRIMARY KEY,
    scheme_code VARCHAR(20) NOT NULL,
    window VARCHAR(5) NOT NULL, -- 1Y, 3Y, 5Y, 10Y
    data_start_date DATE,
    data_end_date DATE,
    nav_data_points INTEGER,
    rolling_periods_analyzed INTEGER,
    rolling_return_min DECIMAL(10, 4),
    rolling_return_max DECIMAL(10, 4),
    rolling_return_median DECIMAL(10, 4),
    rolling_return_p25 DECIMAL(10, 4),
    rolling_return_p75 DECIMAL(10, 4),
    max_drawdown DECIMAL(10, 4),
    cagr_min DECIMAL(10, 4),
    cagr_max DECIMAL(10, 4),
    cagr_median DECIMAL(10, 4),
    computed_at TIMESTAMP DEFAULT NOW(),
    UNIQUE(scheme_code, window)
);

CREATE INDEX IF NOT EXISTS idx_analytics_scheme ON fund_analytics(scheme_code);
CREATE INDEX IF NOT EXISTS idx_analytics_window ON fund_analytics(window);

-- Sync state for resumability
CREATE TABLE IF NOT EXISTS sync_state (
    id SERIAL PRIMARY KEY,
    scheme_code VARCHAR(20),
    sync_type VARCHAR(20) NOT NULL, -- 'backfill' | 'incremental'
    last_synced_date DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'pending', -- 'pending' | 'in_progress' | 'completed' | 'failed'
    error_message TEXT,
    started_at TIMESTAMP,
    completed_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sync_state_scheme ON sync_state(scheme_code);
CREATE INDEX IF NOT EXISTS idx_sync_state_status ON sync_state(status);

-- Rate limiter state (for persistence across restarts)
CREATE TABLE IF NOT EXISTS rate_limiter_state (
    id SERIAL PRIMARY KEY,
    window_type VARCHAR(20) NOT NULL, -- 'second' | 'minute' | 'hour'
    window_start TIMESTAMP NOT NULL,
    request_count INTEGER DEFAULT 0,
    updated_at TIMESTAMP DEFAULT NOW(),
    UNIQUE(window_type, window_start)
);

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Triggers for updated_at
DROP TRIGGER IF EXISTS update_funds_updated_at ON funds;
CREATE TRIGGER update_funds_updated_at
    BEFORE UPDATE ON funds
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_sync_state_updated_at ON sync_state;
CREATE TRIGGER update_sync_state_updated_at
    BEFORE UPDATE ON sync_state
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_rate_limiter_updated_at ON rate_limiter_state;
CREATE TRIGGER update_rate_limiter_updated_at
    BEFORE UPDATE ON rate_limiter_state
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();
