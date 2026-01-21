/**
 * Jest Configuration for ES Modules
 */

export default {
    // Disable transformation - let Node.js handle ES modules natively
    transform: {},

    // Test environment
    testEnvironment: 'node',

    // Test file patterns
    testMatch: [
        '**/tests/**/*.test.js'
    ],

    // Setup file to run before tests
    setupFilesAfterEnv: ['./tests/setup.js'],

    // Module file extensions
    moduleFileExtensions: ['js', 'json', 'node'],

    // Verbose output
    verbose: true,

    // Coverage configuration
    collectCoverageFrom: [
        'src/**/*.js',
        '!src/**/*.test.js'
    ],

    // Coverage thresholds (lower for now, increase as more tests added)
    coverageThreshold: {
        global: {
            branches: 10,
            functions: 10,
            lines: 10,
            statements: 10
        }
    },

    // Test timeout
    testTimeout: 30000,

    // Clear mocks between tests
    clearMocks: true,

    // Force exit after tests complete
    forceExit: true,

    // Detect open handles
    detectOpenHandles: true
};
