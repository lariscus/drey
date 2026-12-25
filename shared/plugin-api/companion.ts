/**
 * The companion-layers seam of the main process (SDK 1.96, req-581;
 * ADR-0118; the plugin rule of ADR-0044).
 *
 * The companion — Pia — belongs to the tickets plugin: her identity, the owner's prompt, her
 * memory, her focus, her journal and her open works live in the tickets vault, which only that
 * plugin reaches. A conversation about notes runs in another plugin (the assistant). The two
 * never import each other, so the host is the broker: the plugin that holds the companion
 * registers one provider (`ctx.companion.registerLayers`), the plugin that runs the conversation
 * reads it (`ctx.companion.layersProvider()`) and builds each turn on the layers through the one
 * context assembler (`shared/llm` `assemble`) — never on a prompt builder of its own.
 *
 * The same shape as the section-search and task seams: one provider, replaced by a later
 * registration, gone with the plugin's deactivation.
 */
import type { ToolSpec } from '../llm';

/** One layer of the companion's always block, as the context assembler takes it. */
export interface CompanionLayer {
  /** A stable name (`persona`, `owner`, `focus`, `memory`, `journal`, `topics` …): the turn manifest's key. `owner` is what the
   * owner wrote for whoever writes for him: it says nothing about the companion, because it also reaches a role that is not hers. */
  readonly id: string;
  /** Where it sits in the prompt: who the companion is, or what she knows. */
  readonly group: 'identity' | 'standing';
  readonly text: string;
  /**
   * The tool this layer's text names (the journal's index line names `journal_read`). A prompt
   * names a tool only when it is attached to the call (ADR-0071), so the layer rides only a call
   * that offers tools.
   */
  readonly tool?: string;
}

/** What one call of `propose` answers. */
export type CompanionProposal = { readonly ok: true } | { readonly ok: false; readonly error: string };

/** The turn a companion's layers and tools are read for; it runs on the model of the Assistant's connection. */
export interface CompanionTurnView {
  /**
   * SDK 1.189 (ADR-0141): called when a tool of this turn (`journal_read`) let through a note of a *Private* folder —
   * the caller binds its conversation to connections allowed to read Private. SDK 1.204: what it returns is awaited
   * before the tool answers; a rejection keeps the note's text back.
   */
  readonly readPrivate?: () => unknown;
}

/**
 * What a plugin registers so that another plugin's conversation can run on
 * the companion's layers.
 */
export interface CompanionLayersProvider {
  /**
   * The companion's layers for one turn, in prompt order (identity first,
   * then what she knows), read fresh on every call. Null when the plugin is
   * active without a companion to offer (the tickets plugin before its
   * setup names a vault): the caller then runs on its own, without layers
   * and without the tools below. A part that cannot be read is left out,
   * never a rejection — a turn does not fail over one layer.
   */
  layers(view?: CompanionTurnView): Promise<readonly CompanionLayer[] | null>;
  /**
   * Puts one proposed memory line on the companion's one standing memory
   * card, with where it came from as the owner reads it there. Nothing
   * reaches the memory file before the owner keeps the line.
   */
  propose(line: string, source: string): Promise<CompanionProposal>;
  /** The tools the layers name (the journal's index line names `journal_read`); offered beside the call's own. */
  readonly tools: readonly ToolSpec[];
  /** Runs one of {@link tools}. The result text goes back to the model; a failure starts with `Error:` (ADR-0071). */
  call(name: string, args: Readonly<Record<string, unknown>>, view?: CompanionTurnView): Promise<string>;
  /**
   * The files the assistant's vault tools may read and never change while
   * the companion is offered — her memory file, vault-relative. Empty while
   * the provider offers no companion.
   */
  readOnlyPaths(): readonly string[];
}
