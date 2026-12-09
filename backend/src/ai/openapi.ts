/** OpenAPI 3.1 document generated from the operation registry. */
import config from '../config/env';
import { APP_VERSION } from '../lib/version';
import { API_VERSION, FieldDoc, OPERATIONS } from './operations';
import { SCOPES } from './scopes';

const schemaOf = (f: FieldDoc): Record<string, unknown> => ({
  type: f.type,
  description: f.description,
  ...(f.enum ? { enum: f.enum } : {}),
  ...(f.type === 'array' ? { items: { type: f.items ?? 'string' } } : {}),
});

export function buildOpenApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of OPERATIONS) {
    const p = `/api/v1/ai${op.path.replace(/:(\w+)/g, '{$1}')}`;
    const bodyFields = op.fields.filter((f) => f.in === 'body');
    const parameters: unknown[] = op.fields
      .filter((f) => f.in !== 'body')
      .map((f) => ({ name: f.name, in: f.in, required: f.in === 'path' ? true : !!f.required, description: f.description, schema: schemaOf(f) }));
    if (op.idempotency !== 'none') {
      parameters.push({
        name: 'Idempotency-Key',
        in: 'header',
        required: op.idempotency === 'required',
        description: 'Unique value per intended change (e.g. a UUID). Retrying with the same key replays the first response.',
        schema: { type: 'string', minLength: 8, maxLength: 255 },
      });
    }
    paths[p] = paths[p] ?? {};
    paths[p][op.method] = {
      operationId: op.id,
      summary: op.summary,
      description:
        op.description +
        (op.scope ? `\n\nRequired scope: \`${op.scope}\`.` : '\n\nAny valid key.') +
        (op.confirmation ? `\n\nAgent guidance: ${op.confirmation}` : ''),
      'x-required-scope': op.scope,
      ...(op.confirmation ? { 'x-confirmation': op.confirmation } : {}),
      security: [{ apiKey: [] }],
      parameters,
      ...(bodyFields.length
        ? {
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: Object.fromEntries(bodyFields.map((f) => [f.name, schemaOf(f)])),
                    required: bodyFields.filter((f) => f.required).map((f) => f.name),
                  },
                },
              },
            },
          }
        : {}),
      responses: {
        '200': { description: 'Success', content: { 'application/json': { schema: { $ref: '#/components/schemas/Success' } } } },
        ...(op.method === 'post' ? { '201': { description: 'Created', content: { 'application/json': { schema: { $ref: '#/components/schemas/Success' } } } } } : {}),
        '400': { $ref: '#/components/responses/Error' },
        '401': { $ref: '#/components/responses/Error' },
        '403': { $ref: '#/components/responses/Error' },
        '404': { $ref: '#/components/responses/Error' },
        '409': { $ref: '#/components/responses/Error' },
        '429': { $ref: '#/components/responses/Error' },
      },
    };
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'SCHEMACKOZO E-Commerce Manager — AI Integration API',
      version: `${API_VERSION} (application ${APP_VERSION})`,
      description:
        'Authenticated API for AI agents managing a self-hosted store. Every response is real data from the store database. ' +
        'Errors use stable codes: UNAUTHENTICATED, INSUFFICIENT_PERMISSION, NOT_FOUND, VALIDATION_FAILED, CONFLICT, INVALID_TRANSITION, INSUFFICIENT_STOCK, RATE_LIMITED, INTERNAL_ERROR.',
    },
    servers: [{ url: config.http.publicApiUrl ?? '/' }],
    components: {
      securitySchemes: {
        apiKey: { type: 'http', scheme: 'bearer', bearerFormat: 'skz_<prefix>_<secret>', description: 'Created in the dashboard under AI Integration. X-API-Key header is also accepted.' },
      },
      schemas: {
        Success: {
          type: 'object',
          required: ['success', 'data', 'meta'],
          properties: {
            success: { const: true },
            data: {},
            meta: { type: 'object', properties: { requestId: { type: 'string' }, pagination: { $ref: '#/components/schemas/Pagination' } } },
          },
        },
        Pagination: {
          type: 'object',
          properties: { page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer' }, pages: { type: 'integer' } },
        },
        Error: {
          type: 'object',
          required: ['success', 'error', 'meta'],
          properties: {
            success: { const: false },
            error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} } },
            meta: { type: 'object', properties: { requestId: { type: 'string' } } },
          },
        },
      },
      responses: { Error: { description: 'Error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } } },
    },
    'x-scopes': SCOPES,
    paths,
  };
}
