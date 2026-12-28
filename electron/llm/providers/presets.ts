/**
 * Provider construction: which client serves which config id, and the
 * factory the app bootstraps the router from (ADR-0047). A remaining
 * provider (`copilot-cli`) registers itself here as its milestone
 * lands; until then its id stays unrouted and
 * `LlmRouter.pick()` rejects with an actionable message instead of
 * pretending.
 */
import { app } from 'electron';
import * as path from 'node:path';
import type { AppConfig } from '../../../shared/app-config';
import { connectionOf } from '../../../shared/config/provider-keys';
import { ConnectionSource, LlmClient } from '../llm-client';
import { LlmDebugLog } from '../llm-debug-log';
import { AnthropicMessagesProvider } from './anthropic-messages';
import { ClaudeCodeCliProvider } from './claude-code-cli';
import { OpenAiCompatProvider } from './openai-compat';

/**
 * One client instance per implemented provider id, built once and reused
 * for every call (the clients are stateless beyond the config/debug
 * references; provider switching happens in the router, not here).
 */
export function buildClients(config: { get(): AppConfig }, debug: LlmDebugLog): Map<string, LlmClient> {
  const connection: ConnectionSource = { get: () => ({ llm: connectionOf(config.get().llm) }) };
  const clients: LlmClient[] = [
    new OpenAiCompatProvider('lmstudio', connection, debug),
    new OpenAiCompatProvider('openai-compat', connection, debug),
    new OpenAiCompatProvider('openrouter', connection, debug),
    new AnthropicMessagesProvider('anthropic', connection, debug),
    new AnthropicMessagesProvider('zai-glm', connection, debug),
    new ClaudeCodeCliProvider(config, () => path.join(app.getPath('userData'), 'cli-chats', 'claude-code')),
  ];
  return new Map(clients.map((client) => [client.id, client]));
}
