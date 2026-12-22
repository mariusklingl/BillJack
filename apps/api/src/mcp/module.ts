// `/api/v1/mcp` – the MCP endpoint (Streamable HTTP, stateless, JSON answers). Only API tokens;
// every token with `read` reaches it, each tool then needs its own scope (`toolsFor`). There is no
// event stream to open and no session to end: GET and DELETE answer 405, as the MCP transport
// specifies for a server without them.
import { Hono } from 'hono';
import { access, defineModule, type AppEnv } from '../kernel/index.ts';
import { MCP_TOOLS } from './registry.ts';
import { handleMcpRequest } from './server.ts';
import type { McpTool } from './tool.ts';

const viaToken = access({ kind: 'token', scope: 'read' });

const methodNotAllowed = (): Response =>
  new Response(null, { status: 405, headers: { Allow: 'POST' } });

export function mcpRoutes(tools: readonly McpTool[] = MCP_TOOLS) {
  return new Hono<AppEnv>()
    .post('/', viaToken, (c) => handleMcpRequest(c, tools))
    .get('/', viaToken, methodNotAllowed)
    .delete('/', viaToken, methodNotAllowed);
}

export const mcpModule = defineModule({ name: 'mcp', routes: mcpRoutes() });
