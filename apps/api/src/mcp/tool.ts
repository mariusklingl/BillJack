// What an MCP tool of BillJack is: a name, a description for the model, the scope it needs, its
// input (a schema from the contract) and what it does – always through `api`, which calls the
// public API with the caller's own token. A tool never touches the database or a service: it can
// do exactly what the same token could do over HTTP, nothing more.
import type { TokenScope } from '@billjack/contracts';
import type { ForwardedCall } from '../kernel/index.ts';
import type { z } from 'zod';

/** The answer of one API call, as the tool sees it. */
export type ApiAnswer =
  | { readonly ok: true; readonly status: number; readonly body: unknown }
  | {
      readonly ok: false;
      readonly status: number;
      readonly error: {
        readonly code: string;
        readonly message: string;
        readonly details?: unknown;
      };
    };

export type Api = (call: ForwardedCall) => Promise<ApiAnswer>;

/** What a tool hands back: data, or the error of the call that failed. */
export type ToolOutcome =
  | { readonly ok: true; readonly data: unknown }
  | {
      readonly ok: false;
      readonly error: Extract<ApiAnswer, { ok: false }>['error'] & { status: number };
    };

interface ToolMeta {
  /** snake_case, `<area>_<verb>`. */
  readonly name: string;
  readonly title: string;
  /** For the model: what the tool does, what it needs, what it cannot do. */
  readonly description: string;
  readonly scope: TokenScope;
  /** Reads only; nothing changes. */
  readonly readOnly: boolean;
  /** Cannot be undone (finalizing). */
  readonly destructive?: boolean;
}

export interface ToolSpec<Input extends z.ZodType> extends ToolMeta {
  readonly input: Input;
  run(input: z.output<Input>, api: Api): Promise<ToolOutcome>;
}

/** A tool as the server registers it. */
export interface McpTool extends ToolMeta {
  readonly input: z.ZodType;
  /** Parses `input` with the tool's schema (again – the SDK did it once), then runs it. */
  run(input: unknown, api: Api): Promise<ToolOutcome>;
}

export function defineTool<Input extends z.ZodType>(spec: ToolSpec<Input>): McpTool {
  return {
    name: spec.name,
    title: spec.title,
    description: spec.description,
    scope: spec.scope,
    readOnly: spec.readOnly,
    ...(spec.destructive === undefined ? {} : { destructive: spec.destructive }),
    input: spec.input,
    run: (input, api) => spec.run(spec.input.parse(input), api),
  };
}

/** One API call as the outcome of a tool. */
export async function single(api: Api, call: ForwardedCall): Promise<ToolOutcome> {
  const answer = await api(call);
  return answer.ok
    ? { ok: true, data: answer.body }
    : { ok: false, error: { ...answer.error, status: answer.status } };
}

/** Path segment for an ID the input schema already checked. */
export const segment = (id: string): string => encodeURIComponent(id);

/** A parsed query object (flat, scalar values) as query parameters. */
export function queryOf(input: object): Record<string, string | number | boolean | undefined> {
  const query: Record<string, string | number | boolean | undefined> = {};
  for (const [name, value] of Object.entries(input)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      query[name] = value;
    }
  }
  return query;
}
