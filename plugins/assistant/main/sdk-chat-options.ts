import type { MainChatOptions } from '../../../shared/plugin-api';
import type { ChatCallOptions } from './chat-engine';

/**
 * The chat engine's call options as `ctx.llm` takes them — one mapping for `chat` and `toolSpecs` (req-581).
 * Every option the engine names is handed on: one left out here is lost without a type error (the engine builds
 * its options with spreads). D-309: `vaultToolsAuthor` was.
 */
export function sdkChatOptions(options: ChatCallOptions): MainChatOptions {
  return {
    taskId: options?.taskId,
    ...(options?.away === true ? { away: true as const } : {}),
    ...(options?.vaultTools !== undefined ? { vaultTools: options.vaultTools } : {}),
    ...(options?.vaultToolsScope !== undefined ? { vaultToolsScope: options.vaultToolsScope } : {}),
    ...(options?.vaultToolsFiles !== undefined ? { vaultToolsFiles: options.vaultToolsFiles } : {}),
    // A change he asked for in a conversation is written at once.
    ...(options?.vaultToolsChanges !== undefined ? { vaultToolsChanges: options.vaultToolsChanges } : {}),
    // ADR-0176: the one place this call may write by the owner's press.
    ...(options?.vaultToolsErrand !== undefined ? { vaultToolsErrand: options.vaultToolsErrand } : {}),
    ...(options?.vaultToolsExclude !== undefined ? { vaultToolsExclude: options.vaultToolsExclude } : {}),
    // req-698: a review pass signs its comments and suggestions with its profile.
    ...(options?.vaultToolsPictures !== undefined ? { vaultToolsPictures: options.vaultToolsPictures } : {}),
    ...(options?.vaultToolsAuthor !== undefined ? { vaultToolsAuthor: options.vaultToolsAuthor } : {}),
    ...(options?.onVaultChange !== undefined ? { onVaultChange: options.onVaultChange } : {}),
    ...(options?.externalTools !== undefined ? { externalTools: options.externalTools } : {}),
    ...(options?.webTabs !== undefined ? { webTabs: options.webTabs } : {}),
    ...(options?.askForPicture !== undefined ? { askForPicture: options.askForPicture } : {}),
    // The conversation binding: the host's word that a call let through a Private folder, and the external calls' vet.
    ...(options?.vaultToolsReadPrivate !== undefined ? { vaultToolsReadPrivate: options.vaultToolsReadPrivate } : {}),
    ...(options?.vaultToolsWorkedIn !== undefined ? { vaultToolsWorkedIn: options.vaultToolsWorkedIn } : {}),
    ...(options?.vaultToolsBound !== undefined ? { vaultToolsBound: options.vaultToolsBound } : {}),
    // ADR-0152: what the conversation read of text from others, before this call and in it.
    ...(options?.vaultToolsForeign !== undefined ? { vaultToolsForeign: options.vaultToolsForeign } : {}),
    ...(options?.vaultToolsReadForeign !== undefined ? { vaultToolsReadForeign: options.vaultToolsReadForeign } : {}),
    ...(options?.vetExternalCall !== undefined ? { vetExternalCall: options.vetExternalCall } : {}),
    ...(options?.repoTools !== undefined ? { repoTools: options.repoTools } : {}),
    ...(options?.guides === true ? { guides: true as const } : {}),
    ...(options?.abilities !== undefined ? { abilities: options.abilities } : {}),
    ...(options?.toolGroups !== undefined ? { toolGroups: options.toolGroups } : {}),
    ...(options?.tools !== undefined ? { tools: options.tools } : {}),
    ...(options?.guidedTools !== undefined ? { guidedTools: options.guidedTools } : {}),
    ...(options?.onToolCall !== undefined ? { onToolCall: options.onToolCall } : {}),
    ...(options?.maxToolRounds !== undefined ? { maxToolRounds: options.maxToolRounds } : {}),
    ...(options?.sessionRef !== undefined ? { sessionRef: options.sessionRef } : {}),
    ...(options?.attachments !== undefined ? { attachments: options.attachments } : {}),
    ...(options?.onDelta !== undefined ? { onDelta: options.onDelta } : {}),
    ...(options?.onReasoning !== undefined ? { onReasoning: options.onReasoning } : {}),
    ...(options?.maxOutputTokens !== undefined ? { maxOutputTokens: options.maxOutputTokens } : {}),
    ...(options?.effort !== undefined ? { effort: options.effort } : {}),
    ...(options?.onToolEvent !== undefined ? { onToolEvent: options.onToolEvent } : {}),
    // req-349's breakpoints: the engine asks for them on every chat call; the mapping dropped the flag before req-581.
    ...(options?.promptCache === true ? { promptCache: true } : {}),
  };
}
