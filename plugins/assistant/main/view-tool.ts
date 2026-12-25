/**
 * req-746 (board *A view Pia defines*): the Assistant's `propose_view`. Pia
 * proposes a view -- a label, a layout in the resolver's description, one sentence for the card -- and the
 * host checks it (`api.ui.viewProposals`, SDK 1.125): refused, the model reads one plain sentence and no card
 * shows; accepted, sizes clamped, the turn keeps the proposal and the transcript draws its card, where the
 * owner keeps it as a view or discards it. She never changes a view that exists; there is no tool for that.
 *
 * What code can decide is decided here, not in the prompt: the lists she may name are handed in at call time
 * (the spec is built per call from the renderer's facts and the files of this conversation), a file she has
 * not seen is refused here, everything about panels, kinds, names, columns and sizes by the host.
 */
import type { ToolSpec } from '../../../shared/llm';
import type { ViewPlan, ViewProposalFacts, ViewProposalVerdict } from '../../../shared/plugin-api';
import type { ChatViewMeta } from '../shared/chat-note.js';
import { WindowCalls } from './window-calls.js';

export const PROPOSE_VIEW_TOOL_NAME = 'propose_view';

const MAX_LABEL_CHARS = 60;
const MAX_SENTENCE_CHARS = 300;

/** The tool as this call offers it: its lists and limits are the ones registered now, the files those she has seen. */
export function proposeViewSpec(facts: ViewProposalFacts, files: readonly string[]): ToolSpec {
  const panelIds = facts.panels.map((panel) => panel.id);
  const panels = facts.panels.map((panel) => `${panel.id} (${panel.title})`).join(', ');
  const side = facts.side.max === undefined ? `at least ${facts.side.min}` : `${facts.side.min} to ${facts.side.max}`;
  const bottom = facts.bottom.max === undefined ? `at least ${facts.bottom.min}` : `${facts.bottom.min} to ${facts.bottom.max}`;
  const region = (what: string): Record<string, unknown> => ({
    type: 'object',
    description: what,
    properties: {
      size: { type: 'integer', description: 'In px.' },
      panels: { type: 'array', items: { type: 'string', enum: panelIds }, description: 'Panel ids, in order.' },
    },
    required: ['size', 'panels'],
  });
  const tab: Record<string, unknown> = {
    file: { type: 'string', description: 'A vault file, vault-relative: one you read or found in this conversation.' },
    ...(facts.kinds.length > 0
      ? {
          kind: { type: 'string', enum: [...facts.kinds], description: 'A document kind, with its path.' },
          path: { type: 'string', description: "The document's key for its kind." },
        }
      : {}),
  };
  return {
    name: PROPOSE_VIEW_TOOL_NAME,
    description:
      'Propose a new view: a named layout of panels and documents. The owner sees it on a card and keeps it as a view or discards it; it never changes a view that exists. ' +
      `Panels: ${panels}. ` +
      `A side dock is ${side} px wide; the bottom dock ${bottom} px high, each of its panels at least ${facts.bottom.panelMin} px wide. ` +
      `Documents: at most ${facts.columns} columns beside docks of 320 and 360 px; a column's width is in twelfths of the area. ` +
      'A tab names a file you read or found in this conversation, or a document kind. ' +
      (files.length > 0 ? `Files you have seen so far: ${files.join(', ')}. ` : '') +
      (facts.kinds.length > 0 ? `Document kinds: ${facts.kinds.join(', ')}. ` : '') +
      'Sizes outside the limits are clamped; its answer says what the card shows, or in one sentence why nothing was shown.',
    parameters: {
      type: 'object',
      properties: {
        label: { type: 'string', description: "The view's name: short, not the name of a view that exists." },
        sentence: { type: 'string', description: 'One sentence for the card: what the view puts where.' },
        layout: {
          type: 'object',
          properties: {
            left: region('The left dock.'),
            right: region('The right dock.'),
            bottom: region('The bottom dock; its panels lie side by side.'),
            documents: {
              type: 'array',
              description: 'The columns of the document area, left to right.',
              items: {
                type: 'object',
                properties: {
                  tabs: { type: 'array', items: { type: 'object', properties: tab } },
                  width: { type: 'integer', description: 'In twelfths; absent for an equal share.' },
                },
                required: ['tabs'],
              },
            },
          },
        },
      },
      required: ['label', 'layout'],
    },
  };
}

/** What a call asks for, once its files are checked: what goes to the host, and her sentence for the card. */
export interface ViewAsk {
  readonly label: string;
  readonly layout: unknown;
  readonly sentence: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The vault files a layout's tabs name, as written. */
function filesOf(layout: unknown): string[] {
  const columns = isRecord(layout) && Array.isArray(layout['documents']) ? layout['documents'] : [];
  return columns.flatMap((column) => (isRecord(column) && Array.isArray(column['tabs']) ? column['tabs'] : [])).flatMap((tab) => (isRecord(tab) && typeof tab['file'] === 'string' ? [tab['file']] : []));
}

/** The request of one call; a string is the `Error: …` the model reads (ADR-0071) and no card is shown. */
export function viewAskOf(argsJson: string, seen: SeenFiles): ViewAsk | string {
  let args: { label?: unknown; layout?: unknown; sentence?: unknown };
  try {
    args = (JSON.parse(argsJson === '' ? '{}' : argsJson) ?? {}) as typeof args;
  } catch {
    return 'Error: the arguments are not JSON. No card was shown.';
  }
  const label = typeof args.label === 'string' ? args.label.trim() : '';
  if (label.length > MAX_LABEL_CHARS) {
    return `Error: the name is at most ${MAX_LABEL_CHARS} characters. No card was shown.`;
  }
  for (const file of filesOf(args.layout)) {
    const path = file.trim().replaceAll('\\', '/');
    if (/^([A-Za-z]:|\/|~)/.test(path) || path.split('/').includes('..') || path !== file) {
      return `Error: "${file}" is not a vault-relative path. No card was shown.`;
    }
    if (!seen.has(path)) {
      return `Error: "${file}" is not a file you read or found in this conversation; read it first, or leave it out. No card was shown.`;
    }
  }
  // The sentence rides the turn's meta comment: a `-->` in it would end the comment early.
  const sentence = typeof args.sentence === 'string' ? args.sentence.trim().slice(0, MAX_SENTENCE_CHARS).replaceAll('-->', '->') : '';
  return { label: typeof args.label === 'string' ? args.label : '', layout: args.layout, sentence };
}

/** The plan in a line, for the model: the sizes the card shows, after the clamp. */
export function planLine(plan: ViewPlan): string {
  const parts: string[] = [];
  for (const side of ['left', 'right', 'bottom'] as const) {
    const region = plan[side];
    if (region !== undefined) {
      parts.push(`${side} ${region.size} px (${region.panels.join(', ')})`);
    }
  }
  if (plan.columns.length > 0) {
    const widths = plan.columns.every((column) => column.width !== undefined) ? ` (${plan.columns.map((column) => column.width).join(' + ')} twelfths)` : '';
    parts.push(`${plan.columns.length} ${plan.columns.length === 1 ? 'column' : 'columns'}${widths}`);
  }
  return parts.length > 0 ? parts.join(', ') : 'the frame as it is';
}

/** The tool's answer to the model. */
export function viewResultText(verdict: ViewProposalVerdict): string {
  if (!verdict.ok) {
    return `Error: ${verdict.sentence} No card was shown.`;
  }
  return `The card shows the view "${verdict.label}": ${planLine(verdict.plan)}. The owner keeps it as a view or discards it there; tell him in one sentence what you proposed, without repeating the plan.`;
}

/** What the turn keeps of an accepted proposal (`ChatTurnMeta.view`): enough for the card, and for *Keep* to ask the host again. */
export function viewMetaOf(ask: ViewAsk, verdict: Extract<ViewProposalVerdict, { ok: true }>): ChatViewMeta {
  return { label: verdict.label, layout: verdict.layout, plan: verdict.plan, ...(ask.sentence !== '' ? { sentence: ask.sentence } : {}) };
}

/**
 * The files Pia has seen in this conversation: the attached note and files, the sections an older turn was
 * given (the removed Vault chip's), and every path a tool call named or a tool result returned -- this turn's calls as they start.
 * A file counts as seen when its vault-relative path appears in any of them.
 */
export class SeenFiles {
  private readonly texts: string[] = [];

  add(text: string | undefined | null): void {
    if (typeof text === 'string' && text !== '') {
      this.texts.push(text.replaceAll('\\\\', '/').replaceAll('\\', '/'));
    }
  }

  has(path: string): boolean {
    return this.texts.some((text) => contains(text, path));
  }

  /** The paths among `candidates` that were seen, for the spec's list. */
  list(candidates: Iterable<string>): string[] {
    return [...new Set(candidates)].filter((path) => this.has(path));
  }
}

/** True when `path` stands in `text` as a whole path: not the tail of a longer one, nor the head of one. */
function contains(text: string, path: string): boolean {
  for (let at = text.indexOf(path); at >= 0; at = text.indexOf(path, at + 1)) {
    const before = at === 0 ? '' : text[at - 1];
    const after = text[at + path.length] ?? '';
    if (!/[\w./-]/.test(before) && !/[\w/-]/.test(after) && !(after === '.' && /\w/.test(text[at + path.length + 1] ?? ''))) {
      return true;
    }
  }
  return false;
}

/** The vault-relative file paths that stand in a text, for the spec's list of files she may name. */
export function pathsIn(text: string): string[] {
  return [...text.replaceAll('\\\\', '/').replaceAll('\\', '/').matchAll(/(?<![\w./-])((?:[\w .-]+\/)*[\w .-]*\w\.[A-Za-z][\w]{0,7})(?![\w/-])/g)]
    .map((match) => match[1].trim())
    .filter((path) => path !== '' && !path.startsWith('.') && !/^https?:/.test(path));
}

/** A call on its way to the renderer: `id` is what the answer names. */
export interface ViewCall {
  readonly id: string;
  readonly proposal: { readonly label: string; readonly layout: unknown };
}

/** Carries a `propose_view` call to the renderer (the host checks it there) and the verdict back; Stop ends the wait. */
export class ViewRelay {
  private readonly calls = new WindowCalls<ViewProposalVerdict>('view', { ok: false, sentence: 'The window was reloaded before it answered.' });

  constructor(private readonly send: (call: ViewCall) => void) {}

  check(proposal: ViewCall['proposal'], signal?: AbortSignal): Promise<ViewProposalVerdict> {
    return this.calls.ask((id) => this.send({ id, proposal }), signal);
  }

  /** The renderer started over and has forgotten every call. */
  windowStarted(): void {
    this.calls.windowStarted();
  }

  /** The renderer's answer; junk reads as a refusal, an unknown id is dropped. */
  settle(payload: unknown): void {
    const shape = (payload ?? {}) as { id?: unknown; verdict?: { ok?: unknown; label?: unknown; layout?: unknown; plan?: unknown; sentence?: unknown } };
    const resolve = this.calls.take(shape.id);
    if (resolve === undefined) {
      return;
    }
    const verdict = shape.verdict;
    if (verdict?.ok === true && typeof verdict.label === 'string' && isRecord(verdict.plan) && Array.isArray(verdict.plan['columns'])) {
      resolve({ ok: true, label: verdict.label, layout: verdict.layout, plan: verdict.plan as unknown as ViewPlan });
    } else {
      resolve({ ok: false, sentence: typeof verdict?.sentence === 'string' && verdict.sentence.trim() !== '' ? verdict.sentence : 'The view could not be checked.' });
    }
  }
}
