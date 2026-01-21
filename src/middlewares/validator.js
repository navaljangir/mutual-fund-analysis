/**
 * Request Validation Middleware
 * Uses Joi for schema validation
 */

import Joi from 'joi';
import { ValidationError } from './errorHandler.js';
import { VALID_WINDOWS, RANKING_SORT_BY, CATEGORIES, AMC_LIST, PAGINATION } from '../constants/index.js';

/**
 * Create a validation middleware from a Joi schema
 * @param {Object} schema - Joi schema object with query, body, params
 * @returns {Function} - Express middleware
 */
export function validate(schema) {
    return (req, res, next) => {
        const validationOptions = {
            abortEarly: false,
            allowUnknown: true,
            stripUnknown: true
        };

        const toValidate = {};

        if (schema.params) {
            toValidate.params = req.params;
        }
        if (schema.query) {
            toValidate.query = req.query;
        }
        if (schema.body) {
            toValidate.body = req.body;
        }

        const { error, value } = Joi.object(schema).validate(toValidate, validationOptions);

        if (error) {
            const details = error.details.map(d => ({
                field: d.path.join('.'),
                message: d.message.replace(/"/g, '')
            }));

            return next(new ValidationError('Validation failed', details));
        }

        // Replace request values with validated values
        if (value.params) req.params = value.params;
        if (value.query) req.query = value.query;
        if (value.body) req.body = value.body;

        next();
    };
}

// Common field schemas
export const schemeCodeSchema = Joi.string()
    .pattern(/^\d{6}$/)
    .required()
    .messages({
        'string.pattern.base': 'Scheme code must be a 6-digit number'
    });

export const windowSchema = Joi.string()
    .valid(...VALID_WINDOWS)
    .messages({
        'any.only': `Window must be one of: ${VALID_WINDOWS.join(', ')}`
    });

export const categorySchema = Joi.string()
    .valid(...Object.keys(CATEGORIES))
    .insensitive()
    .messages({
        'any.only': `Category must be one of: ${Object.keys(CATEGORIES).join(', ')}`
    });

export const amcSchema = Joi.string()
    .valid(...Object.keys(AMC_LIST))
    .insensitive()
    .messages({
        'any.only': `AMC must be one of: ${Object.keys(AMC_LIST).join(', ')}`
    });

export const sortBySchema = Joi.string()
    .valid(...Object.values(RANKING_SORT_BY))
    .messages({
        'any.only': `sort_by must be one of: ${Object.values(RANKING_SORT_BY).join(', ')}`
    });

export const paginationSchema = {
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(PAGINATION.MAX_LIMIT).default(PAGINATION.DEFAULT_LIMIT)
};

// Validation schemas for each route

export const schemas = {
    // GET /funds (cursor-based pagination)
    getFunds: {
        query: Joi.object({
            amc: amcSchema,
            category: categorySchema,
            cursor: Joi.string().pattern(/^\d+$/).optional().messages({
                'string.pattern.base': 'Cursor must be a numeric ID'
            }),
            limit: Joi.number().integer().min(1).max(PAGINATION.MAX_LIMIT).default(PAGINATION.DEFAULT_LIMIT)
        })
    },

    // GET /funds/:code
    getFundByCode: {
        params: Joi.object({
            code: schemeCodeSchema
        })
    },

    // GET /funds/:code/analytics
    getFundAnalytics: {
        params: Joi.object({
            code: schemeCodeSchema
        }),
        query: Joi.object({
            window: windowSchema.required()
        })
    },

    // GET /funds/rank (cursor-based pagination)
    getRankedFunds: {
        query: Joi.object({
            category: categorySchema,
            window: windowSchema.required(),
            sort_by: sortBySchema.default(RANKING_SORT_BY.CAGR),
            order: Joi.string().valid('ASC', 'DESC').default('DESC'),
            cursor: Joi.string().pattern(/^[\d.]+_\d+$/).optional().messages({
                'string.pattern.base': 'Cursor must be in format: sortValue_id (e.g., 25.5_123)'
            }),
            limit: Joi.number().integer().min(1).max(PAGINATION.MAX_LIMIT).default(PAGINATION.DEFAULT_LIMIT)
        })
    },

    // POST /sync/trigger
    triggerSync: {
        body: Joi.object({
            force: Joi.boolean().default(false),
            schemeCodes: Joi.array().items(
                Joi.string().pattern(/^\d{6}$/)
            ).optional()
        })
    },

    // GET /funds/:code/rank
    getFundRank: {
        params: Joi.object({
            code: schemeCodeSchema
        }),
        query: Joi.object({
            window: windowSchema.default('3Y')
        })
    },

    // POST /funds/:code/backfill
    backfillFund: {
        params: Joi.object({
            code: schemeCodeSchema
        })
    },

    // POST /funds
    createFund: {
        body: Joi.object({
            scheme_code: schemeCodeSchema,
            scheme_name: Joi.string().max(255).required(),
            amc: Joi.string().max(100).required(),
            category: categorySchema.required()
        })
    }
};
