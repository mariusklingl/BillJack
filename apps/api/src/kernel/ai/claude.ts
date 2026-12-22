// The Claude provider (Anthropic Messages API) through the official SDK. Everything the SDK could
// take from the environment is set explicitly – key, address, logging – so nothing of this process
// (ANTHROPIC_API_KEY, ANTHROPIC_BASE_URL, a signed-in profile) is ever used for a workspace, and
// the SDK never logs. Requests go through the pinned fetch (`kernel/net`): https only, the checked
// address only, no redirects, size and time limits.
//
// The model gets no tools. The answer is constrained by structured output (the SDK's schema
// procedure) and checked again against the same schema; `stop_reason` decides first, so a refused
// or cut-off answer is never read as data.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { AiFailureKind, AiModel } from '@billjack/contracts';
import { NetTargetError, type Lookup } from '../net/address.ts';
import { createPinnedFetch, OutgoingHttpError, type PinnedFetch } from '../net/pinned-fetch.ts';
import type { AiPolicy } from './policy.ts';
import {
  AiProviderError,
  type AiContentPart,
  type AiOutcome,
  type AiProvider,
  type AiProviderConfig,
  type AiRequest,
  type AiUsage,
} from './provider.ts';

export const ANTHROPIC_BASE_URL = 'https://api.anthropic.com';

/** A receipt answer is a few kilobytes; anything far larger is not an answer we want. */
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
/** Reading a multi-page PDF with thinking can take a while; the SDK retries once. */
const REQUEST_TIMEOUT_MS = 120_000;

export interface ClaudeProviderOptions extends AiProviderConfig {
  readonly policy: AiPolicy;
  /** Tests: resolve invented names. */
  readonly lookup?: Lookup;
  /** Tests: trust the certificate of a local TLS server. */
  readonly ca?: string;
  /** Tests: replace the transport entirely (the SDK's own test seam). */
  readonly fetch?: PinnedFetch;
  readonly timeoutMs?: number;
}

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}

function blockOf(part: AiContentPart): Anthropic.ContentBlockParam {
  switch (part.type) {
    case 'text':
      return { type: 'text', text: part.text };
    case 'document':
      return {
        type: 'document',
        source: { type: 'base64', media_type: part.mime, data: base64(part.bytes) },
      };
    case 'image':
      return {
        type: 'image',
        source: { type: 'base64', media_type: part.mime, data: base64(part.bytes) },
      };
  }
}

function usageOf(message: Anthropic.Message): AiUsage {
  return { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens };
}

function failureOfCause(cause: unknown): AiFailureKind {
  if (cause instanceof NetTargetError) return cause.kind;
  if (cause instanceof OutgoingHttpError) {
    if (cause.kind === 'response_too_large') return 'response_too_large';
    if (cause.kind === 'insecure_url') return 'host_not_allowed';
  }
  return 'unavailable';
}

/** Maps an SDK error to a kind; the text of the provider is dropped on purpose. */
export function failureOf(error: unknown): AiFailureKind {
  if (error instanceof AiProviderError) return error.kind;
  if (error instanceof Anthropic.APIConnectionTimeoutError) return 'timeout';
  if (error instanceof Anthropic.APIConnectionError) return failureOfCause(error.cause);
  if (error instanceof Anthropic.AuthenticationError) return 'auth_failed';
  if (error instanceof Anthropic.PermissionDeniedError) return 'permission_denied';
  if (error instanceof Anthropic.PaymentRequiredError) return 'permission_denied';
  if (error instanceof Anthropic.NotFoundError) return 'model_not_found';
  if (error instanceof Anthropic.RateLimitError) return 'rate_limited';
  if (error instanceof Anthropic.OverloadedError) return 'overloaded';
  if (error instanceof Anthropic.RequestTimeoutError) return 'timeout';
  if (error instanceof Anthropic.GatewayTimeoutError) return 'timeout';
  if (error instanceof Anthropic.InternalServerError) return 'unavailable';
  if (error instanceof Anthropic.BadRequestError) return 'bad_request';
  if (error instanceof Anthropic.UnprocessableEntityError) return 'bad_request';
  if (error instanceof Anthropic.ContentTooLargeError) return 'bad_request';
  if (error instanceof Anthropic.APIError) return 'unavailable';
  if (error instanceof NetTargetError) return error.kind;
  return 'unknown';
}

/** Reads the one text block of a structured answer and checks it against the schema. */
function interpret<Wire>(message: Anthropic.Message, request: AiRequest<Wire>): AiOutcome<Wire> {
  const usage = usageOf(message);
  switch (message.stop_reason) {
    case 'refusal':
      return { status: 'refused', usage };
    case 'max_tokens':
    case 'model_context_window_exceeded':
      return { status: 'truncated', usage };
    case 'end_turn':
    case 'stop_sequence':
      break;
    default:
      // tool_use, pause_turn, schema_enforcement_failed or anything new: no usable answer.
      return { status: 'invalid', usage };
  }
  const texts = message.content.filter((block) => block.type === 'text');
  const [text] = texts;
  if (texts.length !== 1 || text === undefined) return { status: 'invalid', usage };
  let raw: unknown;
  try {
    raw = JSON.parse(text.text);
  } catch {
    return { status: 'invalid', usage };
  }
  const parsed = request.output.safeParse(raw);
  return parsed.success
    ? { status: 'ok', value: parsed.data, usage }
    : { status: 'invalid', usage };
}

export function createClaudeProvider(options: ClaudeProviderOptions): AiProvider {
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const client = new Anthropic({
    apiKey: options.apiKey,
    authToken: null,
    baseURL: options.baseUrl ?? ANTHROPIC_BASE_URL,
    fetch:
      options.fetch ??
      createPinnedFetch({
        allowPrivateHosts: options.policy.allowPrivateHosts,
        maxResponseBytes: MAX_RESPONSE_BYTES,
        timeoutMs,
        ...(options.lookup ? { lookup: options.lookup } : {}),
        ...(options.ca ? { ca: options.ca } : {}),
      }),
    timeout: timeoutMs,
    maxRetries: 1,
    logLevel: 'off',
  });

  return {
    name: 'anthropic',
    async generate<Wire>(request: AiRequest<Wire>): Promise<AiOutcome<Wire>> {
      let message: Anthropic.Message;
      try {
        message = await client.messages.create({
          model: request.model,
          max_tokens: request.maxTokens,
          system: request.system,
          thinking: { type: 'adaptive' },
          output_config: { effort: request.effort, format: zodOutputFormat(request.output) },
          messages: [{ role: 'user', content: request.content.map(blockOf) }],
        });
      } catch (error) {
        throw new AiProviderError(failureOf(error));
      }
      return interpret(message, request);
    },
    async ping(model: AiModel): Promise<AiUsage> {
      try {
        const message = await client.messages.create({
          model,
          max_tokens: 64,
          output_config: { effort: 'low' },
          messages: [{ role: 'user', content: 'Antworte nur mit OK.' }],
        });
        if (message.stop_reason === 'refusal') throw new AiProviderError('refused');
        return usageOf(message);
      } catch (error) {
        throw new AiProviderError(failureOf(error));
      }
    },
  };
}
