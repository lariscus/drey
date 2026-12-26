/**
 * req-684 (concept D20, D29; board `req-684-one-door.html` frame 3): the Assistant's one way to start
 * building — the tool `build`. The model calls it when the owner asks for building ("build it", "implement
 * this"), for the attached concept, a note he names, or a plain order in words. It starts the analysis at
 * once, with no card and no question, because the analysis changes nothing; the transcript shows one line
 * with the ticket. The work itself is the desk's: the renderer's hand-over seam runs the bar's very Build
 * ({@link BuildRelay} carries the call there and its outcome back). Attached only while a crew exists.
 */
import type { ToolSpec } from '../../../shared/llm';
import type { ChatBuildMeta } from '../shared/chat-note.js';
import { WindowCalls } from './window-calls.js';

export const BUILD_TOOL_NAME = 'build';

export const BUILD_SPEC: ToolSpec = {
  name: BUILD_TOOL_NAME,
  description:
    'Start building. Call it when the owner asks to build or implement something: the attached note, a note they name, or a plain order in their own words. ' +
    'It hands the work to the crew and starts the analysis at once; the analysis only reads and ends in proposed tickets the owner accepts, so do not ask first and do not do the work yourself. ' +
    'Leave both fields out to build the attached note. Its answer says what started or why nothing did; tell the owner that in one sentence.',
  parameters: {
    type: 'object',
    properties: {
      note: { type: 'string', description: 'A note to build, vault-relative with its extension (concepts/nuts.md), when it is not the attached one.' },
      order: { type: 'string', description: "A plain order with no note: what to build, in the owner's words, complete." },
    },
  },
};

/** What the tool hands to the desk: a note (in the attached note's vault, or the active one), or an order. */
export type BuildRequest =
  | { readonly kind: 'note'; readonly vaultId: string | null; readonly path: string }
  | { readonly kind: 'order'; readonly text: string };

/** What the desk answered: the analysis' ticket, or the sentence that says why nothing started. */
export type BuildOutcome =
  | { readonly ok: true; readonly ticket: string; readonly started: boolean }
  | { readonly ok: false; readonly sentence: string };

const MAX_ORDER_CHARS = 8000;

/** The request of one call; a string is the `Error: …` the model reads (ADR-0071). */
export function buildRequestOf(argsJson: string, attached: { readonly vaultId: string | null; readonly path: string } | null): BuildRequest | string {
  let args: { note?: unknown; order?: unknown };
  try {
    args = (JSON.parse(argsJson === '' ? '{}' : argsJson) ?? {}) as { note?: unknown; order?: unknown };
  } catch {
    return 'Error: the arguments are not JSON. Nothing was started.';
  }
  const order = typeof args.order === 'string' ? args.order.trim() : '';
  const named = typeof args.note === 'string' ? args.note.trim().replaceAll('\\', '/') : '';
  if (named !== '') {
    if (/^([A-Za-z]:|\/|~)/.test(named) || named.split('/').includes('..')) {
      return 'Error: "note" is relative to its vault: never absolute, never "..". Nothing was started.';
    }
    return { kind: 'note', vaultId: attached?.vaultId ?? null, path: named };
  }
  if (order !== '') {
    return order.length > MAX_ORDER_CHARS ? `Error: "order" is at most ${MAX_ORDER_CHARS} characters. Nothing was started.` : { kind: 'order', text: order };
  }
  if (attached === null) {
    return 'Error: no note is attached: name the note in "note", or give the order in "order". Nothing was started.';
  }
  return { kind: 'note', vaultId: attached.vaultId, path: attached.path };
}

const fileOf = (path: string): string => path.split('/').pop() ?? path;

/** The tool's answer to the model. */
export function buildResultText(request: BuildRequest, outcome: BuildOutcome): string {
  if (!outcome.ok) {
    return `Error: ${outcome.sentence} Nothing was started.`;
  }
  const what = request.kind === 'note' ? `the analysis of ${fileOf(request.path)}` : 'the analysis of the order';
  return outcome.started
    ? `Started ${what}: ${outcome.ticket}. It only reads; its result is a plan of proposed tickets that waits on ${outcome.ticket} for the owner to accept. The transcript already shows the ticket.`
    : `${outcome.ticket} was created for ${what}, but the analysis did not start; ${outcome.ticket} says why.`;
}

/** What the transcript's line keeps of a build that started (`ChatTurnMeta.build`). */
export function buildMetaOf(request: BuildRequest, outcome: Extract<BuildOutcome, { ok: true }>): ChatBuildMeta {
  return { ticket: outcome.ticket, ...(request.kind === 'note' ? { note: fileOf(request.path) } : {}) };
}

/** A call on its way to the desk: `id` is what the answer names. */
export interface BuildCall {
  readonly id: string;
  readonly request: BuildRequest;
}

/**
 * Carries a `build` call to the renderer and its outcome back. The desk may ask the owner on the way (the
 * guarded save's conflict), so a call waits as long as its turn does, and Stop ends it.
 */
export class BuildRelay {
  private readonly calls = new WindowCalls<BuildOutcome>('build', { ok: false, sentence: 'The window was reloaded before it answered; the work may have started, so look before you ask again.' });

  constructor(private readonly send: (call: BuildCall) => void) {}

  request(request: BuildRequest, signal?: AbortSignal): Promise<BuildOutcome> {
    return this.calls.ask((id) => this.send({ id, request }), signal);
  }

  /** The renderer started over and has forgotten every call. */
  windowStarted(): void {
    this.calls.windowStarted();
  }

  /** The renderer's answer; junk reads as a refusal, an unknown id is dropped. */
  settle(payload: unknown): void {
    const shape = (payload ?? {}) as { id?: unknown; outcome?: { ok?: unknown; ticket?: unknown; started?: unknown; sentence?: unknown } };
    const resolve = this.calls.take(shape.id);
    if (resolve === undefined) {
      return;
    }
    const outcome = shape.outcome;
    if (outcome?.ok === true && typeof outcome.ticket === 'string' && outcome.ticket !== '') {
      resolve({ ok: true, ticket: outcome.ticket, started: outcome.started !== false });
    } else {
      resolve({ ok: false, sentence: typeof outcome?.sentence === 'string' && outcome.sentence.trim() !== '' ? outcome.sentence : 'The build did not answer.' });
    }
  }
}
