/**
 * The Assistant's `open` (ADR-0224): what the owner asks to see stands open at once, in the window he wrote in. It is the
 * one tool that acts on his screen, so it is there only in an answer to a message of his own from a window of Drey.
 * Drey's own kinds are found and opened by that window, those of a plugin by its ability.
 */
import type { ToolSpec } from '../../../shared/llm';
import type { AbilityDone, AbilityOpenRequest, AbilityRequest, PluginAbilities } from '../../../shared/plugin-api';
import { DREY_OPENS, type DreyOpens } from '../../../shared/plugin-api/places';
import type { AskRequest } from '../shared/ask.js';
import { OPEN_TOOL_NAME, openedText, type OpenCall, type OpenVerdict } from '../shared/open.js';
import { WindowCalls } from './window-calls.js';

/** Whether he wrote or pressed it himself. Words a plugin put into a chat of its own accord are not known to be typed. */
export const isHisOwn = ({ typed, answers, again, goOn }: Pick<AskRequest, 'typed' | 'answers' | 'again' | 'goOn'>): boolean => typed !== undefined || (answers ?? []).length > 0 || again === true || goOn === true;

const isDreys = (kind: string): kind is DreyOpens => (DREY_OPENS as readonly string[]).includes(kind);

export interface OpenPorts {
  readonly abilities: Pick<PluginAbilities, 'openers' | 'openNamed'>;
  readonly window: Pick<OpenRelay, 'open'>;
  readonly workspaceId: () => Promise<string | null>;
  /** The line's words, for the row of the call. */
  readonly line: (name: string) => string;
}

/** What an answer needs beside the call. */
export interface OpenTurn {
  readonly windowId: number;
  readonly request: Omit<AbilityRequest, 'workspaceId'>;
  /** Told of what a plugin opened: its row stands on a page outside Drey as well. */
  readonly onDone: (done: AbilityDone) => void;
}

export class Opener {
  constructor(private readonly ports: OpenPorts) {}

  spec(): ToolSpec {
    const others = this.ports.abilities.openers();
    return {
      name: OPEN_TOOL_NAME,
      description:
        "Opens something in the owner's window at once. Use it when he asks to see, show or open something, and for nothing he did not ask for. " +
        'Names by kind: file: a file of his workspace, by its path or file name; chat: an earlier chat with you, by words of its title; panel, view, settings (a page of the settings): its title' +
        `${others.map(({ kind, names }) => `; ${kind}: ${names}`).join('')}. If there is none, the answer says why, for panel, view and settings with the titles there are.`,
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: [...DREY_OPENS, ...others.map(({ kind }) => kind)] },
          name: { type: 'string' },
          heading: { type: 'string', description: 'Only for a note: the heading to show.' },
        },
        required: ['kind', 'name'],
      },
    };
  }

  async run(argsJson: string, turn: OpenTurn): Promise<string> {
    const asked = askOf(argsJson);
    if (typeof asked === 'string') {
      return asked;
    }
    if (isDreys(asked.kind)) {
      const verdict = await this.ports.window.open(turn.windowId, { ...asked, kind: asked.kind }, turn.request.signal);
      return verdict.ok ? openedText(verdict.title, verdict.noHeading === true) : `Error: ${verdict.why} Nothing was opened.`;
    }
    const request: AbilityOpenRequest = { ...turn.request, workspaceId: await this.ports.workspaceId(), kind: asked.kind, name: asked.name, windowId: turn.windowId };
    const opened = await this.ports.abilities.openNamed(request);
    if ('why' in opened) {
      return `Error: ${opened.why} Nothing was opened.`;
    }
    turn.onDone({ ability: opened.ability, title: this.ports.line(opened.title), files: [] });
    return openedText(opened.title, false);
  }
}

interface Asked {
  readonly kind: string;
  readonly name: string;
  readonly heading?: string;
}

function askOf(argsJson: string): Asked | string {
  let args: Record<string, unknown>;
  try {
    args = (JSON.parse(argsJson === '' ? '{}' : argsJson) ?? {}) as Record<string, unknown>;
  } catch {
    return 'Error: the arguments are not JSON. Nothing was opened.';
  }
  const text = (key: string): string => (typeof args[key] === 'string' ? args[key].trim() : '');
  const [kind, name, heading] = [text('kind'), text('name'), text('heading')];
  if (kind === '' || name === '') {
    return 'Error: give the kind and the name of what to open. Nothing was opened.';
  }
  return { kind, name, ...(heading === '' ? {} : { heading }) };
}

/** Carries a call to the window he wrote in and its verdict back; Stop ends the wait. */
export class OpenRelay {
  private readonly calls = new WindowCalls<OpenVerdict>('open', { ok: false, why: 'The window was reloaded before it answered.' });

  constructor(private readonly send: (windowId: number, call: OpenCall) => void) {}

  open(windowId: number, call: Omit<OpenCall, 'id'>, signal?: AbortSignal): Promise<OpenVerdict> {
    return this.calls.ask((id) => this.send(windowId, { ...call, id }), signal);
  }

  windowStarted(): void {
    this.calls.windowStarted();
  }

  /** The window's answer; junk reads as a refusal, an unknown id is dropped. */
  settle(payload: unknown): void {
    const { id, verdict } = (payload ?? {}) as { id?: unknown; verdict?: { ok?: unknown; title?: unknown; noHeading?: unknown; why?: unknown } };
    this.calls.take(id)?.(
      verdict?.ok === true && typeof verdict.title === 'string'
        ? { ok: true, title: verdict.title, ...(verdict.noHeading === true ? { noHeading: true as const } : {}) }
        : { ok: false, why: typeof verdict?.why === 'string' ? verdict.why : 'The window did not answer.' },
    );
  }
}
