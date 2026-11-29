import { endpointCategories } from './endpointCatalog.ts';

// OpenAPI 3.1 dibangkitkan dari katalog endpoint (bawaan + kustom aktif).
export function buildOpenApi(serverUrl = 'https://seikaone.my.id') {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const cat of endpointCategories()) for (const e of cat.endpoints) {
    const path = e.path;
    const query = e.params.filter((p) => p.in === 'query');
    const bodyParams = e.params.filter((p) => p.in === 'body');
    const op: Record<string, unknown> = {
      summary: e.description,
      tags: [cat.id],
      security: [{ ApiKey: [] }],
      ...(query.length ? { parameters: query.map((p) => ({ name: p.name, in: 'query', required: !!p.required, schema: { type: 'string' } })) } : {}),
      ...(bodyParams.length
        ? { requestBody: { required: true, content: { 'application/json': { schema: {
            type: 'object',
            properties: Object.fromEntries(bodyParams.map((p) => [p.name, { type: 'string' }])),
            required: bodyParams.filter((p) => p.required).map((p) => p.name),
          } } } } }
        : {}),
      responses: { 200: { description: 'OK', content: { 'application/json': { example: e.sample } } }, 400: { description: 'Input tidak valid' }, 401: { description: 'API_KEY_REQUIRED / INVALID_API_KEY' }, 429: { description: 'RATE_LIMITED / DAILY_LIMIT' } },
    };
    (paths[path] ??= {})[e.method.toLowerCase()] = op;
  }
  return { openapi: '3.1.0', info: { title: 'Seika One', version: '1.0.0' }, servers: [{ url: serverUrl }], components: { securitySchemes: { ApiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' } } }, paths };
}
