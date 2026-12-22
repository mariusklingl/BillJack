// The OpenAPI document of the public API: every route an API token reaches,
// with the scope it needs and its inputs as JSON Schema – generated from the same Zod schemas of
// @billjack/contracts the routes validate with, so it cannot drift from what the API accepts.
//
// CONTRACT-GAP: response bodies are not described. The routes parse their answers inline
// (`schema.parse(…)` in the handler) and do not declare them, so there is nothing to read them
// from; docs/api.md points to the contract schemas instead.
import { errorResponseSchema, TOKEN_SCOPES } from '@billjack/contracts';
import { z } from 'zod';
import type { DescribedRoute } from '../../registry/registry.ts';
import type { InputDeclaration } from '../../http/validate.ts';

type JsonSchema = Record<string, unknown>;

function jsonSchemaOf(schema: z.ZodType): JsonSchema {
  try {
    const result = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as JsonSchema;
    const { $schema: _ignored, ...rest } = result;
    return rest;
  } catch {
    return {};
  }
}

function parametersOf(input: InputDeclaration, location: 'path' | 'query'): JsonSchema[] {
  const schema = jsonSchemaOf(input.schema);
  const properties = (schema['properties'] ?? {}) as Record<string, JsonSchema>;
  const required = new Set((schema['required'] ?? []) as string[]);
  return Object.entries(properties).map(([name, property]) => ({
    name,
    in: location,
    required: location === 'path' || required.has(name),
    schema: property,
    ...(typeof property['description'] === 'string'
      ? { description: property['description'] }
      : {}),
  }));
}

const BODY_TYPES: Partial<Record<InputDeclaration['target'], string>> = {
  json: 'application/json',
  form: 'multipart/form-data',
};

const toOpenApiPath = (path: string): string =>
  path.replace(/:([A-Za-z0-9_]+)(\{[^}]*\})?/g, (_match, name: string) => `{${name}}`);

const scopeOf = (route: DescribedRoute): string | undefined =>
  route.access.kind === 'token'
    ? route.access.scope
    : route.access.kind === 'workspace'
      ? route.access.token
      : undefined;

const errorResponse = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
});

export function buildOpenApiDocument(
  routes: readonly DescribedRoute[],
  serverUrl: string,
): JsonSchema {
  const paths: Record<string, Record<string, JsonSchema>> = {};
  for (const route of routes) {
    const scope = scopeOf(route);
    if (scope === undefined) continue;
    const parameters: JsonSchema[] = [];
    let requestBody: JsonSchema | undefined;
    for (const input of route.inputs) {
      if (input.target === 'param') parameters.push(...parametersOf(input, 'path'));
      else if (input.target === 'query') parameters.push(...parametersOf(input, 'query'));
      else {
        const type = BODY_TYPES[input.target];
        if (type) {
          requestBody = {
            required: true,
            content: { [type]: { schema: jsonSchemaOf(input.schema) } },
          };
        }
      }
    }
    const path = toOpenApiPath(route.path);
    paths[path] ??= {};
    paths[path][route.method.toLowerCase()] = {
      summary: `${route.method} ${path}`,
      description: `Needs an API token with the scope \`${scope}\`.`,
      'x-billjack-scope': scope,
      security: [{ apiToken: [] }],
      ...(parameters.length > 0 ? { parameters } : {}),
      ...(requestBody ? { requestBody } : {}),
      responses: {
        '2XX': { description: 'Success. Body as described in docs/api.md and the contract.' },
        '400': errorResponse('Invalid input (`VALIDATION_FAILED`, `details.issues`)'),
        '401': errorResponse('No valid token (missing, malformed, expired or revoked)'),
        '403': errorResponse('The token lacks the scope, or its user the permission'),
        '404': errorResponse('Not found in the workspace of the token'),
        '409': errorResponse('Conflict, e.g. a stale draft revision'),
        '422': errorResponse('A rule of the books was violated'),
        '429': errorResponse('Too many requests for this token'),
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'BillJack API',
      version: '1',
      description:
        'The public API of a BillJack instance. Authenticate with `Authorization: Bearer bj_…`. ' +
        `Scopes: ${TOKEN_SCOPES.join(', ')}. Amounts are integer cents.`,
    },
    servers: [{ url: serverUrl }],
    components: {
      securitySchemes: { apiToken: { type: 'http', scheme: 'bearer', bearerFormat: 'bj_…' } },
      schemas: { ErrorResponse: jsonSchemaOf(errorResponseSchema) },
    },
    paths,
  };
}
