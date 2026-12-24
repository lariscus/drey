/**
 * The companion core's four interfaces (ADR-0118) — the only thing a module imports
 * besides its own folder (ESLint, `eslint.config.mjs`): the tool loop and the context assembler, which
 * live in `shared/llm/` because Drey's main process and the engine both run them (C0a, C0b), and the
 * memory store and the consent gate of this package.
 */
export { assemble, runToolLoop } from '../../../../shared/llm';
export type {
  AssembledPrompt,
  Assembly,
  AssemblyManifest,
  ContextBudget,
  ContextLayer,
  ContextLayers,
  ToolLoopOptions,
  ToolLoopPort,
} from '../../../../shared/llm';
export type { AgeingLine, CardLine, ConfirmOutcome, FactSource, JournalFact, LineUse, MemoryCard, MemoryLayer, MemoryStore, ProposedLine } from './memory-store';
export type { CardState, ConsentCard, ConsentGate, ConsentKind, ConsentRunResult, DecideOutcome, ProposeOutcome } from './consent-gate';
