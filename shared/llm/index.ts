/**
 * `shared/llm` — the LLM / Actions code that crosses the IPC boundary: the
 * Actions model and resolver, the document-rewrite apply helpers, the
 * OpenAI-style chat message shape and JSON extraction, the classifier
 * prompt/parse pair, and the debug-log shaping.
 *
 * This barrel is the module's only public surface. Import from
 * `shared/llm`, never from a file inside it — the boundary is enforced by
 * ESLint (`no-restricted-imports`), see `eslint.config.mjs`. Internal
 * files import their siblings directly.
 */

export type { ActionResultKind, AskOutcome } from './ask-outcome';
export { AWAY_ASKS } from './away';

export type {
  AnthropicReplayBlock,
  ChatAttachment,
  ChatMessage,
  ChatToolCall,
  LlmCapabilities,
  LlmChatResult,
  LlmModelListing,
  LlmUsage,
  PluginModelRow,
  ToolCallEvent,
  ToolParameters,
  ToolSpec,
} from './llm';
export { TOOL_RESULT_HEAD_MAX, extractJsonObject, parseJsonObject } from './llm';
export { EFFORT_LEVELS, isEffortLevel, type EffortLevel, type EffortUse } from './effort';
export { RefusedParameters, type AskedParameters, type ParameterReply, type ParameterSender } from './refused-parameters';
export { anthropicCounters, usageOfBody } from './stream-usage';

export type { ToolArgsCheck } from './tool-args';
export { checkToolArgs } from './tool-args';

export type { TextToolCalls } from './text-tool-calls';
export { parseTextToolCalls } from './text-tool-calls';

export type {
  AnthropicBlock,
  AnthropicMessage,
  AnthropicToolsWire,
  OpenAiContentPart,
  OpenAiToolWire,
} from './adapters';
export {
  buildOpenAiUserContent,
  flattenMessages,
  ownerTurnIndex,
  toAnthropicMessages,
  toAnthropicToolUse,
  toAnthropicTools,
  toOpenAiTools,
} from './adapters';

export type { LlmDebugEntry } from './llm-debug';
export {
  DEBUG_BODY_LIMIT,
  maskAuthorizationHeader,
  maskSecret,
  toCurl,
  truncate,
} from './llm-debug';

export type { AssembledReply, StreamSink } from './stream-assembly';
export { createAnthropicEventSink, createOpenAiChunkSink } from './stream-assembly';
export type { StreamFailureKind } from './stream-failure';
export { StreamFailure, reportedError } from './stream-failure';
export { modelFetch, ModelRedirectError } from './model-fetch';
export { nodeDispatcher, untimedFetch, type Dispatcher } from './untimed-fetch';

export type { ModelReply, RequestRound, ToolLoopOptions, ToolLoopPort, ToolMode } from './tool-loop';
export { CLOSING_NOTE, DEFAULT_TOOL_ROUNDS, addUsage, resultHeadOf, runToolCall, runToolLoop, toChatToolCall } from './tool-loop';

export type { AssembledPrompt, Assembly, AssemblyManifest, ContextBudget, ContextLayer, ContextLayers, HistoryTurn, LayerFigure, LayerGroup, PromptBudget } from './context-assembler';
export { assemble, budgetOf } from './context-assembler';
export { CHARS_PER_TOKEN, estimateTokens } from './context-tokens';
export type { ClearedAnswer, ContextRoom } from './loop-room';
export { againOf } from './short-results';
export { LearnedWindows, windowExceeded } from './learned-window';
export type { ToolAnswer } from './tool-pictures';
export { PICTURES_NOTE, PICTURE_TOKENS, answerPictures, answerText } from './tool-pictures';
export { partialOf, withPartial } from './partial-result';
export type { UntrustedSource } from './untrusted-block';
export { TOOL_RESULT_MAX_CHARS, capResult, resultCharsFor } from './result-cap';
export { cutText, cutWithBlocks } from './cut-with-blocks';
export { untrustedBlock, untrustedResult } from './untrusted-block';
export type { ManifestUsage, ManifestView, ProgramContext, TurnManifest } from './turn-manifest';
export { calledToolsOf, manifestFor, manifestLine, manifestUsageOf, manifestViewOf, parseManifestLines, programContextOf } from './turn-manifest';
export type { ModelPrice, TurnTokens } from './model-prices';
export { MODEL_PRICES, priceKeyOf, turnCostOf } from './model-prices';
export { CONTEXT_FULL } from './llm';
